import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hosts, mayConnect, pendingMatches, scope, validGrant, consentOptions, mayWrite } from './policy.mjs';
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
  for (const locale of ['nb','es','fr','de','zh']) {
    assert.deepEqual(Object.keys(copy(locale)),Object.keys(copy('en')));
    assert.notEqual(copy(locale).title,copy('en').title);
  }
});

test('OAuth additions require explicit consent and each requested permission', () => {
  const token = {access_token:'test',refresh_token:'test'};
  const options = {write:true,directory:true,other:true,orgContacts:true,folders:true};
  assert.equal(scope('graph',options),'offline_access openid Contacts.ReadWrite User.ReadBasic.All OrgContact.Read.All');
  assert.equal(scope('google',options),['contacts','directory.readonly','contacts.other.readonly']
    .map(s=>'https://www.googleapis.com/auth/'+s).join(' '));
  // A new Google consent asks for saved contacts only, whatever was submitted.
  assert.deepEqual(consentOptions('google',options),{write:true});
  assert.equal(scope('google',consentOptions('google',{directory:true,other:true})),
    'https://www.googleapis.com/auth/contacts.readonly');
  assert.equal(consentOptions('graph',options),options);
  const writer={...ctx,keys:[{id:'key',contactWrite:true}],rollout:{contactWrites:true,contact:()=>true}};
  assert.equal(mayWrite(writer,'key','google'),true);
  writer.rollout.googleContactWrites=false;
  assert.equal(mayWrite(writer,'key','google'),false);
  assert.equal(mayWrite(writer,'key','graph'),true);
  for (const provider of ['google','graph']) {
    assert.equal(validGrant(provider,{...token,scope:scope(provider)},options),false);
    const granted = scope(provider,options).replace('offline_access openid ','');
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

test('changing access requires the current book revision and write authority, but revocation survives a pause',async()=>{
  const {accessChange,upgradeOptions}=await import('./access.mjs');
  const owner={...ctx,keys:[{id:'key',contactWrite:true}],rollout:{contactWrites:true,contact:()=>true}};
  const book={api_key_id:'key',grant_revision:'v',provider:'google',writes:false};
  for(const provider of ['graph','google','carddav']) assert.equal(accessChange(owner,{...book,provider},'v','edit'),true);
  for(const patch of [{api_key_id:'other'},{grant_revision:'old'},{provider:'vcf'},{writes:true}])
    assert.equal(accessChange(owner,{...book,...patch},'v','edit'),false);
  for(const patch of [{operator:false},{keys:[]},{rollout:{contactWrites:false}}])
    assert.equal(accessChange({...owner,...patch},book,'v','edit'),false);
  assert.equal(accessChange(ctx,{...book,writes:true},'v','read'),true);
  assert.deepEqual(upgradeOptions({directory:true,folders:true,refresh:'private'}),
    {directory:true,folders:true,write:true,other:false,orgContacts:false});
});

test('reconsent uses a provider identifier and fails closed on missing identity',async()=>{
  const {accountProof}=await import('./access.mjs');
  const send=value=>async (_url,opts)=>{
    assert.equal(opts.redirect,'error');
    assert.equal(opts.headers.authorization,'Bearer fixture');
    return Response.json(value);
  };
  for(const [provider,result,expected] of [
    ['google',{resourceName:'people/345'},{kind:'person',id:'people/345'}],
    ['google',{connections:[{resourceName:'people/c123'}]},{kind:'contact',id:'people/c123'}],
    ['graph',{value:[{parentFolderId:'folder'}]},{kind:'parent',id:'folder'}],
    ['graph',{value:[{id:'abc'}]},{kind:'folder',id:'abc'}],
  ]){
    assert.deepEqual(await accountProof(provider,'fixture',null,send(result)),expected);
    assert.equal(await accountProof(provider,'fixture',expected.kind,send({})),null);
  }
});

test('same-access consent requires the staging owner, live owned key and writable Google book',async()=>{
  const {accessChange,stagingReauthorizationKeys,upgradeOptions}=await import('./access.mjs');
  const env={APP_ENV:'staging',NEXT_PUBLIC_APP_ENV:'staging',NEXT_PUBLIC_APP_URL:'https://staging.mcpemails.com'};
  const keys=[{id:'key',contactWrite:true},{id:'expired',contactWrite:true,expires_at:new Date(1000).toISOString()}];
  const allowed=(patch={},role='owner',admin=true)=>stagingReauthorizationKeys({...env,...patch},role,admin,keys,1000);
  const owner={...ctx,keys,reauthorizeKeys:allowed(),rollout:{contactWrites:true,contact:()=>true}};
  const book={api_key_id:'key',grant_revision:'v',provider:'google',writes:true};
  const can=(c,b=book)=>accessChange(c,b,'v','reauthorize');
  assert.equal(can(owner),true);
  for(const reauthorizeKeys of [undefined,allowed({},'admin'),allowed({},'owner',false),
    allowed({APP_ENV:'production'}),allowed({NEXT_PUBLIC_APP_ENV:undefined}),
    allowed({NEXT_PUBLIC_APP_URL:'https://mcpemails.com'})])
    assert.equal(can({...owner,reauthorizeKeys}),false);
  for(const patch of [{operator:false},{keys:[{id:'key'}]},{rollout:{contactWrites:false}},
    {rollout:{contactWrites:true,contact:()=>false}}]) assert.equal(can({...owner,...patch}),false);
  for(const patch of [{provider:'carddav'},{writes:false},{grant_revision:'old'},{api_key_id:'expired'},{api_key_id:'other'}])
    assert.equal(can(owner,{...book,...patch}),false);
  for(const directory of [true,false]) for(const other of [true,false]){
    const previous={write:true,directory,other,refresh:'fixture'};
    assert.equal(scope('google',upgradeOptions(previous)),scope('google',previous));
  }
});

import {keySnapshot,selectedKeys,grantRows} from './key-selection.mjs';

test('all personal keys uses the consent-time set and preserves each grant boundary',()=>{
  const keys=[{id:'b',contactWrite:true},{id:'a',contactWrite:true}];
  const owner={...ctx,keys,rollout:{contactWrites:true,contact:()=>true}};
  const selection=keySnapshot(keys);
  const valid=c=>pendingMatches(c,{...pending,key:selection,options:{write:true}},'unique','google',999);
  assert.equal(valid(owner),true);
  assert.equal(valid({...owner,keys:[...keys].reverse()}),true);
  for(const changed of [[keys[0]],[...keys,{id:'c',contactWrite:true}],[keys[0],{id:'a',contactWrite:false}]]){
    assert.equal(valid({...owner,keys:changed}),false);
  }
  assert.deepEqual(selectedKeys(owner,'a,foreign'),[]);
  assert.deepEqual(selectedKeys({...owner,operator:false},selection),[]);
  assert.deepEqual(selectedKeys(owner,'a'),[keys[1]]);
  let count=0;
  const rows=grantRows(owner,selection,'graph','QA',true,()=>String(++count));
  assert.deepEqual(rows.map(r=>[r.api_key_id,r.user_id,r.workspace_id,r.secret]),[['b','u','w','1'],['a','u','w','2']]);
  assert.deepEqual(grantRows({...owner,keys:[keys[0]]},selection,'graph','QA',true,()=>''),[]);
});

test('empty Outlook books can bind an upgrade to the same Microsoft subject without reading contacts',async()=>{
  const {accountProof}=await import('./access.mjs');
  const send=sub=>async url=>{
    assert.equal(url,'https://graph.microsoft.com/oidc/userinfo');
    return Response.json({sub});
  };
  const before=await accountProof('graph','access',null,send('account-a'));
  assert.deepEqual(before,{kind:'subject',id:'account-a'});
  assert.deepEqual(await accountProof('graph','next',before.kind,send('account-a')),before);
  assert.notDeepEqual(await accountProof('graph','next',before.kind,send('account-b')),before);
  assert.equal(await accountProof('graph','next',before.kind,send(null)),null);
});

test('Outlook reconnect keeps read-only grants read-only, even while edits are paused', async()=>{
  const {accessChange,upgradeOptions}=await import('./access.mjs');
  const book={provider:'graph',api_key_id:'key',writes:false,grant_revision:'v'};
  const context={...ctx,rollout:{contactWrites:false,contact:p=>p==='graph'}};
  const can=(patch={},b=book)=>accessChange({...context,...patch},b,'v','reauthorize');
  assert.equal(can(),true);
  for (const patch of [{keys:[]},{operator:false},{rollout:{contact:()=>false}}]) assert.equal(can(patch),false);
  assert.equal(can({}, {...book,grant_revision:'old'}),false);
  const writable={...book,writes:true};
  assert.equal(can({},writable),false);
  assert.equal(can({keys:[{id:'key',contactWrite:true}],rollout:{...context.rollout,contactWrites:true}},writable),true);
  for(const write of [false,true]) {
    const options=upgradeOptions({write:true,folders:true,directory:true,orgContacts:true},write);
    assert.equal(options.folders,true);
    assert.equal(scope('graph',options),'offline_access openid '+(write?'Contacts.ReadWrite':'Contacts.Read')+' User.ReadBasic.All OrgContact.Read.All');
  }
});

test('a blank label uses the provider and the first available suffix',async()=>{
  const {defaultLabel}=await import('./policy.mjs');
  assert.equal(defaultLabel('google',[]),'Google Contacts');
  assert.equal(defaultLabel('google',[{label:'Google Contacts'},{label:'Google Contacts 2'}]),'Google Contacts 3');
});
