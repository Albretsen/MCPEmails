import {test, mock} from 'node:test';
import {registerHooks} from 'node:module';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {decryptToken} from '@/lib/crypto';
import {scope} from './policy.mjs';

// Next's server-only marker is supplied by the bundler in production.
registerHooks({resolve(specifier, ctx, next) {
  if (specifier === 'server-only') return {url:'data:text/javascript,export{}',shortCircuit:true};
  return next(specifier, ctx);
}});
const base = 'https://mcpemails.com';
const callback = base + '/auth/outlook/callback';
const googleCallback = base + '/auth/gmail/callback';
const stored = [], audits = [], jar = new Map();
const ctx = {
  owner: {workspace_id:'workspace',user_id:'user'}, operator:true,
  keys:[{id:'key',contactWrite:true}], rollout:{contactWrites:true,contact: () => true},
  db:{from(table) {
    assert.equal(table,'address_book_connections');
    return {insert(row) {stored.push(row); return {error:null};}};
  }},
};
mock.module(new URL('./context.js', import.meta.url).href, {namedExports:{
  supportedHost:true, context:() => ctx, callback, googleCallback,
  recordContactAudit:(_,kind) => audits.push(kind),
}});
mock.module('next/headers.js', {namedExports:{
  cookies:() => ({
    set:(key,value,options) => jar.set(key,{value,options}),
    get:key => jar.get(key),
  }),
  headers:() => new Headers(),
}});
const {consent} = await import('./store.js');
const gmail = await import('../../auth/gmail/callback/route.ts');
const outlook = await import('../../auth/outlook/callback/route.ts');

for (const provider of ['google','graph']) {
  test(provider + ' contact consent and callback isolate the mailbox flow and bind the consent options', async t => {
    const google = provider === 'google';
    const endpoint = google ? googleCallback : callback;
    const route = google ? gmail : outlook;
    const options = google ? {other:true,directory:true} : {orgContacts:true,folders:true,write:true};
    const env = {
      NEXT_PUBLIC_APP_URL:base, ENCRYPTION_KEY:'ab'.repeat(32),
      GMAIL_CLIENT_ID:'test', GMAIL_CLIENT_SECRET:'test',
      OUTLOOK_CLIENT_ID:'test', OUTLOOK_CLIENT_SECRET:'test',
    };
    const previous = {...process.env};
    Object.assign(process.env,env);
    t.after(() => {
      for (const key in env) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    });
    const auth = new URL(await consent(ctx,'key','Personal',provider,options));
    const state = auth.searchParams.get('state');
    assert.equal(auth.searchParams.get('redirect_uri'),endpoint);
    assert.equal(auth.searchParams.get('scope'),scope(provider,options));
    const cookie = '__Host-contacts-' + provider;
    assert.equal(jar.get(cookie).options.httpOnly,true);
    assert.equal(jar.get(cookie).options.secure,true);
    const verifier = JSON.parse(decryptToken(jar.get(cookie).value)).verifier;
    assert.equal(createHash('sha256').update(verifier).digest('base64url'),auth.searchParams.get('code_challenge'));
    const fetcher = t.mock.method(globalThis,'fetch',async (_,request) => {
      assert.equal(request.redirect,'error');
      assert.equal(request.body.get('code_verifier'),verifier);
      assert.equal(request.body.get('redirect_uri'),endpoint);
      return Response.json({access_token:'access', refresh_token:'refresh',scope:scope(provider,options)});
    });
    const call = nonce => route.GET({url:endpoint + '?state=' + nonce + '&code=code'});
    const prior = stored.length;
    const invalid = await call(state + 'extra');
    assert.equal(invalid.headers.get('location'),base + '/dashboard/contacts?status=error');
    assert.equal(stored.length,prior);
    assert.equal(fetcher.mock.calls.length,0);
    const result = await call(state);
    assert.equal(result.headers.get('location'),base + '/dashboard/contacts?status=connected');
    assert.equal(result.cookies.get(cookie).maxAge,0);
    assert.equal(fetcher.mock.calls.length,1);
    assert.equal(stored.length,prior + 1);
    const row = stored.at(-1);
    assert.equal(row.api_key_id,'key');
    assert.equal(row.provider,provider);
    assert.equal(row.writes,!!options.write);
    assert.deepEqual(JSON.parse(decryptToken(row.secret)), {...options, refresh:'refresh'});
    assert.equal(audits.at(-1),'address_book_connected');
  });
}
