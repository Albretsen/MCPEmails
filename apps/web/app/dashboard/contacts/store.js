import { invalidateGrantListings } from '@/lib/mcp/card-listing';
import 'server-only';
import {grantRows,keySnapshot} from './key-selection.mjs';
import {authorizationOptions, canConnect} from '../provider-setup.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookAuthorizeEndpoint, outlookTokenEndpoint } from '@/lib/email-providers/outlook-oauth';
import { recordCalendarAudit, calendarAvailable, context, googleCallback, callback } from '../calendars/store';
import { parseVcf, MAX_VCF_BYTES } from '../../../../../supabase/functions/mcp-server/contacts/vcf.ts';
import { googleConnectionsClient } from '../../../../../supabase/functions/mcp-server/google-connections-client.ts';
import { consentOptions, reviewSummary, mayWrite, mayConnect, pendingMatches, scope, validGrant } from './policy.mjs';

import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';
import { accessChange, accountProof, mayReauthorize, upgradeOptions } from './access.mjs';
import { oauthToken } from '../../../../../supabase/functions/mcp-server/contacts/oauth-core.ts';

export const path = '/dashboard/contacts';
const cookie = provider => '__Host-contacts-' + provider;

export async function save(ctx, key, label, provider, credentials) {
  if (!ctx?.rollout.contact(provider) || !mayConnect(ctx, key, label, provider)) return false;
  if (credentials.write && !mayWrite(ctx,key,provider)) return false;
  // This opaque ID groups copies for display only. Authorization stays per key.
  const saved = key.includes(',') ? {...credentials,directoryGroup:randomBytes(16).toString('hex')} : credentials;
  const rows = grantRows(ctx,key,provider,label,credentials.write === true,
    () => encryptToken(JSON.stringify(saved)));
  if (!rows.length) return false;
  // One atomic insert. Each key retains independent revocation and review binding.
  const { error } = await ctx.db.from('address_book_connections').insert(rows);
  if (!error) {
    await invalidateGrantListings(ctx, rows.map(row => row.api_key_id));
    await recordCalendarAudit(ctx, 'address_book_connected');
  }
  return !error;
}

export async function consent(ctx, key, label, provider, requested = {}, replacement = null) {
  const options = consentOptions(provider, requested);
  if (!replacement && !await canConnect(ctx,'contacts',provider)) return null;
  if (!scope(provider,options) || (options.write && !mayWrite(ctx,key,provider))) return null;
  const google = provider === 'google';
  const client_id = google ? googleConnectionsClient(name => process.env[name])?.id : process.env.OUTLOOK_CLIENT_ID;
  if (!client_id || !ctx?.rollout.contact(provider) || !mayConnect(ctx, key, label, provider) || provider === 'carddav') return null;
  const state = (google ? 'gcontacts.' : 'contacts.') + randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  // Bind the exact set without growing the browser cookie per key.
  const target = key.includes(',') ? {snapshot:createHash('sha256').update(key).digest('hex')} : {key};
  const pending = { ...ctx.owner, state, verifier, provider, label, ...target, options, replacement, expires: Date.now() + 600000 };
  (await cookies()).set(cookie(provider), encryptToken(JSON.stringify(pending)), {
    secure: true, httpOnly: true, sameSite: 'lax', path: '/', maxAge: 600,
  });
  const endpoint = google ? 'https://accounts.google.com/o/oauth2/v2/auth' : outlookAuthorizeEndpoint();
  return endpoint + '?' + new URLSearchParams({
    state, client_id, redirect_uri: google ? googleCallback : callback, scope: scope(provider,options),
    response_type: 'code', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    ...authorizationOptions(provider),
  });
}

// The database trigger rotates grant_revision and cancels outstanding reviews.
// writes is the local permission. Preserve the existing provider scope when
// switching it off so reads and token refresh keep working.
async function updateAccess(ctx, book, write, credentials, reauthorize = false) {
  const patch = {writes:write};
  if (credentials) patch.secret = encryptToken(JSON.stringify(credentials));
  const {data} = await ctx.db.from('address_book_connections').update(patch)
    .match({...ctx.owner,id:book.id,provider:book.provider,api_key_id:book.api_key_id,
      grant_revision:book.grant_revision,writes:reauthorize ? write : !write}).select('id').maybeSingle();
  if (!data) return false;
  await invalidateGrantListings(ctx, [book.api_key_id]);
  await recordWorkspaceAuditEvent(ctx.db,{workspaceId:ctx.owner.workspace_id,actorUserId:ctx.owner.user_id,
    kind:'address_book_connected',details:{operation:reauthorize ? 'reauthorize' : 'change_access',writes:write}});
  return true;
}

export async function switchAccess(ctx,id,revision,mode) {
  if (!ctx?.operator) return null;
  const {data:book} = await ctx.db.from('address_book_connections')
    .select('id,provider,label,api_key_id,writes,grant_revision,secret').match(ctx.owner).eq('id',id).maybeSingle();
  if (!accessChange(ctx,book,revision,mode)) return null;
  if (mode === 'read') return await updateAccess(ctx,book,false) ? path+'?status=readOnly' : null;
  const credentials = JSON.parse(decryptToken(book.secret));
  const reauthorize = mode === 'reauthorize';
  if (reauthorize && book.writes && credentials.write !== true) return null;
  if (!reauthorize && (book.provider === 'carddav' || credentials.write === true)) {
    const patch = book.provider === 'carddav' ? {...credentials,write:true} : null;
    return await updateAccess(ctx,book,true,patch) ? path+'?status=editing' : null;
  }
  const options = upgradeOptions(credentials, !reauthorize || book.writes);
  if (book.provider === 'graph' && (credentials.subject || credentials.accountProof)) {
    const proof = credentials.subject ? {kind:'subject',id:credentials.subject} : credentials.accountProof;
    return consent(ctx,book.api_key_id,book.label,book.provider,options,
      {id,revision,directoryGroup:credentials.directoryGroup,proof,reauthorize});
  }
  const saveRotation = async refresh => {
    const secret = encryptToken(JSON.stringify({...credentials,refresh}));
    const {error} = await ctx.db.from('address_book_connections').update({secret})
      .match({...ctx.owner,id,secret:book.secret,grant_revision:revision}).select('id').single();
    if (error) throw new Error();
  };
  const token = await oauthToken(book.provider,credentials,saveRotation,fetch,
    {env:key=>process.env[key],endpoint:outlookTokenEndpoint()});
  const proof = await accountProof(book.provider,token);
  if (!proof) return null;
  return consent(ctx,book.api_key_id,book.label,book.provider,options,{id,revision,proof,reauthorize,directoryGroup:credentials.directoryGroup});
}

export async function contactCallback(request, provider) {
  if (!calendarAvailable) return new NextResponse(null,{status:404});
  const target = new URL(path, process.env.NEXT_PUBLIC_APP_URL);
  target.searchParams.set('status','error');
  const jar = await cookies();
  try {
    const params = new URL(request.url).searchParams;
    const ctx = await context();
    const code = params.get('code');
    const pending = JSON.parse(decryptToken(jar.get(cookie(provider))?.value));
    if (pending.snapshot) {
      if (!ctx || pending.replacement || ctx.keys.length < 2) throw new Error();
      pending.key = keySnapshot(ctx.keys);
      if (createHash('sha256').update(pending.key).digest('hex') !== pending.snapshot) throw new Error();
    }
    if (!ctx?.rollout.contact(provider) || !pendingMatches(ctx, pending, params.get('state'), provider)) throw new Error();
    if (!pending.replacement && !await canConnect(ctx,'contacts',provider)) throw new Error();
    const reauthorize = pending.replacement?.reauthorize === true;
    if (reauthorize && !mayReauthorize(ctx,provider,pending.key,pending.options?.write)) throw new Error();
    if (pending.replacement) target.searchParams.set('status',params.get('error') === 'access_denied' ? 'unchanged' : 'accessError');
    if (!code) throw new Error();
    const google = provider === 'google';
    const client = google ? googleConnectionsClient(name => process.env[name]) :
      {id:process.env.OUTLOOK_CLIENT_ID, secret:process.env.OUTLOOK_CLIENT_SECRET};
    if (!client) throw new Error();
    const response = await fetch(google ? 'https://oauth2.googleapis.com/token' : outlookTokenEndpoint(), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        code, code_verifier: pending.verifier, grant_type: 'authorization_code',
        redirect_uri: google ? googleCallback : callback,
        client_id: client.id,
        client_secret: client.secret,
        ...(google ? {} : {scope: scope(provider,pending.options)}),
      }),
    });
    if (!response.ok) throw new Error();
    const token = await response.json();
    if (!validGrant(provider,token,pending.options)) throw new Error();
    const credentials = {...pending.options,refresh:token.refresh_token};
    if (pending.replacement) {
      const {id,revision,proof,directoryGroup} = pending.replacement;
      if (directoryGroup) credentials.directoryGroup = directoryGroup;
      const current = await accountProof(provider,token.access_token,proof.kind);
      if (!current || current.kind !== proof.kind || current.id !== proof.id) throw new Error();
      if (!google) credentials.accountProof = current;
      const book = {id,provider,api_key_id:pending.key,grant_revision:revision};
      if (!await updateAccess(ctx,book,pending.options.write,credentials,reauthorize)) throw new Error();
      target.searchParams.set('status',reauthorize ? 'reauthorized' : 'editing');
    } else {
      if (!google) {
        // Save the proof while the token is live so expired credentials can
        // be replaced without trusting the account label or the new consent.
        credentials.accountProof = await accountProof(provider,token.access_token);
        if (!credentials.accountProof) throw new Error();
      }
      if (await save(ctx, pending.key, pending.label, provider, credentials)) {
        target.searchParams.set('status','connected');
      }
    }
  } catch {
    // Do not expose provider tokens or third-party response text.
  }
  const response = NextResponse.redirect(target);
  response.cookies.set(cookie(provider), '', { path:'/', secure:true, httpOnly:true, maxAge:0 });
  return response;
}

export async function importCards(ctx,key,label,file) {
  if (!file?.size || file.size > MAX_VCF_BYTES) return 'invalidVcf';
  let cards;
  try {
    const text = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    cards = parseVcf(text);
  } catch {
    return 'invalidVcf';
  }
  return await save(ctx,key,label,'vcf',{cards}).catch(()=>false) ? 'connected' : 'error';
}

export async function loadReview(ctx,id) {
  if (!ctx?.operator || !ctx.rollout.contactWrites || typeof id !== 'string' ||
      !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) return null;
  const {data} = await ctx.db.from('contact_reviews')
    .select('payload,connection_id,address_book_connections!inner(id,label,provider,api_key_id,writes,grant_revision)')
    .eq('id',id).eq('approved',false).gt('expires_at',new Date().toISOString())
    .eq('address_book_connections.workspace_id',ctx.owner.workspace_id)
    .eq('address_book_connections.user_id',ctx.owner.user_id).maybeSingle();
  if (!data) return null;
  try {
    const plan = JSON.parse(decryptToken(data.payload));
    const summary = reviewSummary(ctx,data.address_book_connections,plan,id);
    return summary && {summary, payload:data.payload, connection:data.connection_id};
  } catch {
    return null;
  }
}
