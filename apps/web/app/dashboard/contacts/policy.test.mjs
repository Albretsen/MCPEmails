import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hosts, mayConnect, pendingMatches, scope, validGrant } from './policy.mjs';
import { copy } from './copy.mjs';

const ctx = { owner:{workspace_id:'w',user_id:'u'}, operator:true, keys:[{id:'key'}] };
const pending = {...ctx.owner, key:'key', provider:'google', label:'Work', state:'unique', expires:1000};

test('address book authorization binds nonce, expiry, provider, member, key and workspace', () => {
  const valid = (p, c = ctx) => pendingMatches(c,p,'unique','google',999);
  assert.equal(valid(pending),true);
  for (const change of [{state:'other'}, {expires:999}, {workspace_id:'other'}, {user_id:'other'},
    {provider:'graph'}, {key:'other'}, {label:' '}, {label:'x'.repeat(81)}]) {
    assert.equal(valid({...pending,...change}),false);
  }
  assert.equal(valid(pending,{...ctx,operator:false}),false);
  assert.equal(valid(pending,null),false);
  assert.equal(mayConnect(ctx, 'key', 'Work', 'toString'),false);
  assert.equal(mayConnect(ctx, 'key', 'Work', 'carddav'),true);
  assert.equal(hosts.includes('https://example.org'),false);
});

test('independent contact grants require a refresh token and contact-specific read permission', () => {
  const token = {access_token:'fixture',refresh_token:'new'};
  for (const provider of ['graph','google']) {
    assert.equal(validGrant(provider,{...token,scope:scope(provider)}),true);
    assert.equal(validGrant(provider,{...token,scope:scope(provider),refresh_token:''}),false);
    assert.equal(validGrant(provider,{...token,scope:'Calendars.Read Mail.Read'}),false);
    assert.doesNotMatch(scope(provider),/calendar|mail|write/i);
  }
});

test('contacts screen provides the same labels for all supported locales', () => {
  for (const locale of ['nb','es','fr','de']) {
    assert.deepEqual(Object.keys(copy(locale)),Object.keys(copy('en')));
    assert.notEqual(copy(locale).title,copy('en').title);
  }
});
