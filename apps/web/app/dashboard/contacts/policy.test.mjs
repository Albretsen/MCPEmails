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
});

test('every CardDAV preset is a bare, canonical hostname', () => {
  assert.ok(hosts.length > 0);
  for (const host of hosts) {
    assert.equal(new URL('https://' + host).hostname, host);
    assert.match(host, /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/);
  }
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

test('OAuth additions require explicit consent and each requested permission', () => {
  const token = {access_token:'test',refresh_token:'test'};
  const options = {write:true,directory:true,other:true,orgContacts:true,folders:true};
  assert.equal(scope('graph',options),'offline_access Contacts.ReadWrite User.ReadBasic.All OrgContact.Read.All');
  assert.equal(scope('google',options),['contacts','directory.readonly','contacts.other.readonly']
    .map(s=>'https://www.googleapis.com/auth/'+s).join(' '));
  for (const provider of ['google','graph']) {
    assert.equal(validGrant(provider,{...token,scope:scope(provider)},options),false);
    const granted = scope(provider,options).replace('offline_access ','');
    assert.equal(validGrant(provider,{...token,scope:granted},options),true);
    for (const permission of granted.split(' ')) {
      assert.equal(validGrant(provider,{...token,scope:granted.replace(permission,'')},options),false);
    }
  }
});

test('contact review binds current authority, grant revision, connection, change and review ID', async () => {
  const {reviewSummary} = await import('./policy.mjs');
  const owner = {...ctx,rollout:{contactWrites:true,contact:p=>p==='graph'},keys:[{id:'key',contactWrite:true,label:'Agent'}]};
  const book = {writes:true,api_key_id:'key',id:'book',grant_revision:'v',provider:'graph',label:'Work'};
  const plan = {reviewId:'r',revision:'v',connectionId:'book',action:'delete',before:{name:'Test',email:'person@example.invalid'},target:{id:'private'}};
  const summary = reviewSummary(owner,book,plan,'r');
  assert.equal(summary.action,'delete');
  assert.equal(summary.target,undefined);
  for (const patch of [{reviewId:'wrong'},{revision:'old'},{connectionId:'other'},{action:'create'},{before:null}]) {
    assert.equal(reviewSummary(owner,book,{...plan,...patch},'r'),null);
  }
  for (const patch of [{writes:false},{provider:'vcf'},{api_key_id:'another'}]) {
    assert.equal(reviewSummary(owner,{...book,...patch},plan,'r'),null);
  }
  assert.equal(reviewSummary(ctx,book,plan,'r'),null);
  assert.equal(pendingMatches(owner,{...pending,options:{write:true}},'unique','google',999),false);
});

test('only active keys with explicit write scope can request editing during a write rollout', async () => {
  const {activeKeys} = await import('./policy.mjs');
  const key = {id:'k',name:'Agent',key_prefix:'prefix',scopes:['manage:contacts']};
  const rows = [
    key, {...key,id:'deleted',deleted_at:'2026-12-01'},
    {...key,id:'expired',expires_at:'2026-12-10'}, {...key,id:'bad-expiry',expires_at:'invalid'},
    {...key,id:'reader',scopes:['read:email']},
  ];
  const now = Date.parse('2026-12-15');
  assert.deepEqual(activeKeys(rows,true,now),[
    {id:'k',label:'Agent · prefix',contactWrite:true},
    {id:'reader',label:'Agent · prefix',contactWrite:false},
  ]);
  assert.equal(activeKeys(rows,false,now).some(k => k.contactWrite),false);
});
