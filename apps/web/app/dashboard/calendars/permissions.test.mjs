import {authorizationOptions} from '../provider-setup.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { davAccessCopy } from './dav-access-copy.mjs';
import { ownedKeys, renewableKeys, usableKeys, requestedGrants, mayReview, davAccessChange, validDavConfirmation } from './permissions.mjs';
import { googleScopes, davAccount } from './providers.mjs';
import { calendarCopy } from './copy.mjs';
import { davCalendars, googleCalendars, graphCalendars } from './discovery.mjs';

const accounts = [{id: 'personal'}, {id: 'shared', writable: false}, {id: 'new'}];
function choose(entries) {
  const form = new FormData();
  for (const [id, grant] of entries) {
    form.append('calendar_id', id);
    form.append('grant', grant);
  }
  return form;
}

test('calendar and contact setup only offers personal keys for this workspace, excluding directory clients', () => {
  const rows = [
    {id:'personal',workspace_id:'team',created_by:'alice',deleted_at:null,directory_grant:null},
    {id:'teammate',workspace_id:'team',created_by:'bob',deleted_at:null,directory_grant:null},
    {id:'elsewhere',workspace_id:'other',created_by:'alice',deleted_at:null,directory_grant:null},
    {id:'directory',workspace_id:'team',created_by:'alice',deleted_at:null,directory_grant:['inbox']},
    {id:'revoked',workspace_id:'team',created_by:'alice',deleted_at:'2026-12-12',directory_grant:null},
  ];
  const db = {
    from(table){assert.equal(table,'api_keys');return this;},
    select(){this.data = rows;return this;},
    eq(field,value){this.data = this.data.filter(row => row[field] === value);return this;},
    is(field,value){return this.eq(field,value);},
  };
  const {data} = ownedKeys(db,{workspace_id:'team',user_id:'alice'});
  assert.deepEqual(data.map(row => row.id),['personal']);
});

test('only active keys are usable, and calendar access is independent of mail scopes', () => {
  const rows = [
    { id: 'key', name: 'Chat', key_prefix: 'abcd', scopes: [] },
    { id: 'revoked', deleted_at: '2026-12-12' },
    { id: 'expired', expires_at: '2026-12-13' },
  ];
  const now = Date.parse('2026-12-14T00:00:00Z');
  assert.deepEqual(usableKeys(rows, true, now), [{ id: 'key', label: 'Chat', write: true }]);
  assert.equal(usableKeys(rows, false, now)[0].write, false);
});

test('replacing a grant never enables an omitted, newly discovered or read-only calendar', () => {
  const entries = [['shared', 'availability'], ['new', 'off'], ['personal', 'write']];
  assert.deepEqual(requestedGrants(choose(entries), accounts, true), { shared: 'availability', personal: 'write' });
  assert.equal(requestedGrants(choose(entries), accounts, false), null);
  for (const row of [['unknown', 'write'], ['shared', 'write'], ['personal', 'availability'], ['shared', 'malformed']]) {
    assert.equal(requestedGrants(choose([row, ...entries.slice(1)]), accounts, true), null);
  }
  assert.equal(requestedGrants(choose(entries.slice(1)), accounts, true), null);
  assert.deepEqual(requestedGrants(choose(accounts.map(c => [c.id,'off'])), accounts, true), {});
});

test('reviews require the bound key, current version and explicit write access', () => {
  const connection = { id: 'c', api_key_id: 'k', can_write: true, grant_revision: 'v', calendar_grants: {a: 'write', b: 'availability', c: 'read'} };
  const keys = [{id: 'k', write: true}];
  const plan = {reviewId: 'review', revision: 'v', args: {calendar_id: 'c:a'}};
  assert.equal(mayReview(connection, keys, plan, 'review'), true);
  assert.equal(mayReview(connection, keys, plan, 'other'), false);
  assert.equal(mayReview(connection, keys, {...plan, reviewId:undefined}, 'review'), false);
  for (const id of ['other:a','c:b','c:c','c:d','c:__proto__']) {
    assert.equal(mayReview(connection, keys, {...plan,args:{calendar_id:id}}, 'review'), false);
  }
  assert.equal(mayReview(connection, keys, {...plan,revision:'old'}, 'review'), false);
  assert.equal(mayReview({...connection,can_write:false}, keys, plan, 'review'), false);
  assert.equal(mayReview(connection, [], plan, 'review'), false);
  assert.equal(mayReview(connection, [{ id: 'k', write: false }], plan, 'review'), false);
});

test('every language has the same calendar permission, provider and review fields', () => {
  const en = calendarCopy('en');
  for (const locale of ['es', 'fr', 'nb', 'de', 'zh']) {
    const copy = calendarCopy(locale);
    assert.deepEqual(Object.keys(copy), Object.keys(en));
    assert.deepEqual(Object.keys(copy.fields), Object.keys(en.fields));
    assert.notEqual(copy.availability, en.availability);
    assert.ok(copy.fields.conference && copy.fields.occurrence_id && copy.fields.join_url);
  }
});

test('Google discovery requests calendar-only scopes and respects owner and reader roles', async t => {
  assert.deepEqual(googleScopes(false).map(s => s.split('/').pop()), ['calendar.calendarlist.readonly', 'calendar.events.readonly']);
  assert.equal(googleScopes(true)[1], 'https://www.googleapis.com/auth/calendar.events');
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url.searchParams.get('minAccessRole'), 'reader');
    if (url.searchParams.get('pageToken') === 'more') return Response.json({items: [{id:'b',summary:'B',accessRole:'reader'}]});
    return Response.json({items:[{id:'a',summary:'A',primary:true,accessRole:'owner'}],nextPageToken:'more'});
  });
  const calendars = await googleCalendars('fixture');
  assert.equal(calendars.length, 2);
  assert.equal(calendars[0].primary, true);
  assert.equal(calendars[0].writable, true);
  assert.equal(calendars[1].writable, false);
});

test('Graph continuation cannot forward a token to another origin', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({value:[], '@odata.nextLink':'https://untrusted.example/'}));
  await assert.rejects(graphCalendars('fixture'));
  assert.equal(fetch.mock.callCount(), 1);
});

function credentials(provider, server, host = '') {
  const form = new FormData();
  form.set('dav_provider', provider);
  form.set('user', 'calendar@example.com');
  form.set('password', 'fixture');
  form.set('host', host);
  form.set('server_url', server);
  return davAccount(form);
}

test('CalDAV setup uses safe defaults, preserves Nextcloud prefixes and rejects non-HTTPS custom URLs', () => {
  assert.equal(credentials('icloud', '').host, 'caldav.icloud.com');
  assert.equal(credentials('zoho', '', 'calendar.zoho.eu').path, '/.well-known/caldav');
  assert.equal(credentials('caldav', '', 'cdav.migadu.com').path, '/');
  assert.equal(credentials('nextcloud', 'https://dav.example/subdir').path, '/subdir/remote.php/dav/');
  assert.equal(credentials('custom', 'https://dav.example').path, '/.well-known/caldav');
  assert.equal(credentials('caldav', '', 'untrusted.example'), null);
  for (const url of ['http://dav.example', 'https://user@dav.example', 'https://dav.example:8080', 'https://dav.example?foo=bar', 'https://dav.example/%2f']) {
    assert.equal(credentials('custom', url), null);
  }
});

function xml(body) {
  return new Response('<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response>' +
    body + '</d:response></d:multistatus>', {status:207});
}
test('iCloud discovery follows a verified Apple shard and keeps calendar IDs as paths', async () => {
  const urls = [];
  const calendars = await davCalendars(credentials('icloud', ''), async url => {
    urls.push(String(url));
    if (urls.length === 1) return xml('<d:current-user-principal><d:href>https://p32-caldav.icloud.com/u/</d:href></d:current-user-principal>');
    if (urls.length === 2) return xml('<c:calendar-home-set><d:href>/home/</d:href></c:calendar-home-set>');
    return xml('<d:href>/home/a/</d:href><d:displayname>Work</d:displayname><c:calendar/>');
  });
  assert.deepEqual(urls, ['https://caldav.icloud.com/', 'https://p32-caldav.icloud.com/u/', 'https://p32-caldav.icloud.com/home/']);
  assert.deepEqual(calendars, [{id:'/home/a/',name:'Work',writable:true}]);
});

test('untrusted redirects and principal links are rejected before sending credentials', async () => {
  for (const target of ['https://p32-caldav.icloud.com.attacker.example/', 'http://caldav.icloud.com/', 'https://dav.example/']) {
    let calls = 0;
    await assert.rejects(davCalendars(credentials('icloud', ''), async () => {
      calls++;
      return new Response(null, {status: 302, headers: {location: target}});
    }));
    assert.equal(calls, 1);
  }
  await assert.rejects(davCalendars(credentials('custom', 'https://dav.example/'), async () =>
    xml('<d:current-user-principal><d:href>https://p32-caldav.icloud.com/</d:href></d:current-user-principal>')));
});

test('a Nextcloud username requires an explicit scheduling address', () => {
  const form = new FormData();
  form.set('dav_provider', 'nextcloud');
  form.set('user', 'demo');
  form.set('password', 'fixture');
  form.set('server_url', 'https://dav.example/');
  assert.equal(davAccount(form), null);
  form.set('email', 'demo@example.com');
  assert.equal(davAccount(form).email, 'demo@example.com');
  assert.equal(davAccount(form).user, 'demo');
  form.set('email', 'demo@example.com\r\nATTENDEE:example');
  assert.equal(davAccount(form), null);
  form.set('user', 'user:password');
  form.set('email', 'demo@example.com');
  assert.equal(davAccount(form), null);
});

test('batch setup isolates credentials, clears submitted passwords and continues after a failure', async () => {
  const { submitAccounts } = await import('./providers.mjs');
  const fields = ['one', 'two', 'three'].map((value, index) => {
    const password = {name:'password', value};
    return {
      elements: [{name:'user', value:value + '@example.com'}, password],
      dataset: {account:String(index + 5)}, querySelector: () => password,
    };
  });
  const seen = [];
  const results = [];
  const count = await submitAccounts(fields, 'selected', 'read', async form => {
    seen.push([...form.values()]);
    if (form.get('password') === 'two') throw new Error();
    return 'id';
  }, (id, ok) => results.push([id, ok]));
  assert.equal(count, 2);
  assert.deepEqual(results, [[5,true],[6,false],[7,true]]);
  assert.deepEqual(seen, ['one','two','three'].map(s => ['selected','read',s+'@example.com',s]));
  assert.ok(fields.every(f => f.querySelector().value === ''));
});

test('Fastmail uses CalDAV discovery and follows the same-origin calendar redirect', async () => {
  const urls = [];
  const calendars = await davCalendars(credentials('caldav', '', 'caldav.fastmail.com'), async (url, init) => {
    urls.push(String(url));
    assert.equal(init.method, 'PROPFIND');
    assert.equal(url.hostname, 'caldav.fastmail.com');
    if (urls.length === 1) return new Response(null, {status:301, headers:{location:'https://caldav.fastmail.com/dav/calendars'}});
    if (urls.length === 2) return xml('<d:current-user-principal><d:href>/dav/principals/user/fixture/</d:href></d:current-user-principal>');
    if (urls.length === 3) return xml('<c:calendar-home-set><d:href>/dav/calendars/user/fixture/</d:href></c:calendar-home-set>');
    return xml('<d:href>/dav/calendars/user/fixture/main/</d:href><d:displayname>Main</d:displayname><c:calendar/>');
  });
  assert.equal(urls[0], 'https://caldav.fastmail.com/.well-known/caldav');
  assert.equal(urls[1], 'https://caldav.fastmail.com/dav/calendars');
  assert.equal(calendars[0].id, '/dav/calendars/user/fixture/main/');
});

test('Fastmail display spaces are removed without changing regular mailbox passwords', () => {
  const form = new FormData();
  form.set('user', 'fixture@example.com');
  form.set('dav_provider', 'caldav');
  form.set('host', 'caldav.fastmail.com');
  const raw = 'abcd efgh ijkl mnop ';
  form.set('password', raw);
  assert.equal(davAccount(form).password, 'abcdefghijklmnop');
  form.set('host', 'cdav.migadu.com');
  assert.equal(davAccount(form).password, raw);
  form.set('host', 'caldav.fastmail.com');
  form.set('password', '   ');
  assert.equal(davAccount(form), null);
});

test('Google Calendar distinguishes a disabled API from denied access without exposing the response', async t => {
  const responses = [
    [{details:[{reason:'SERVICE_DISABLED'}]}, 'googleDisabled'],
    [{errors:[{reason:'accessNotConfigured'}]}, 'googleDisabled'],
    [{errors:[{reason:'forbidden'}]}, 'googleDenied'],
  ];
  let error;
  t.mock.method(globalThis, 'fetch', async () => Response.json({error}, {status:403}));
  for (const [body, status] of responses) {
    error = {...body, message:'private provider details'};
    await assert.rejects(googleCalendars('fixture'), e => e.status === status && e.message === status);
  }
});

test('Zoho setup and recovery remove app password separators only on recognized hosts', async () => {
  const { renewDav } = await import('./health.mjs');
  const form = new FormData();
  form.set('dav_provider','zoho');
  form.set('host','calendar.zoho.eu');
  form.set('user','demo@example.com');
  const raw = ' abcd\u00a0efgh\u200b ijkl ';
  form.set('password',raw);
  const initial = davAccount(form);
  assert.equal(initial.password,'abcdefghijkl');
  assert.equal(initial.path,'/.well-known/caldav');
  assert.equal(renewDav(initial,raw).password,initial.password);
  assert.equal(renewDav({...initial,host:'calendar.zoho.eu.example.com'},raw).password,raw);
  assert.equal(renewDav(initial,' \u200b '),null);
  form.set('password',' \u200b ');
  assert.equal(davAccount(form),null);
});

test('DAV reports only the failed discovery stage and sanitized status in every language', async () => {
  const { failureDetails } = await import('./health.mjs');
  const { connectionMessage, healthCopy } = await import('./health-copy.mjs');
  const account = credentials('zoho','','calendar.zoho.eu');
  const stages = ['davRoot','davPrincipal','davHome'];
  const avoid = 'sensitive-content';
  const cases = [[0,401,'expired'],[1,403,'permissionDenied'],[2,429,'rateLimited'],[1,207,'discoveryError'],
    [2,503,'discoveryError'],[2,null,'discoveryError']];
  for (const [index,http,status] of cases) {
    let step = 0;
    await assert.rejects(davCalendars(account, async () => {
      if (step++ === index) {
        if (!http) throw new Error(avoid);
        return new Response(avoid,{status:http});
      }
      if (step === 1) return xml('<d:current-user-principal><d:href>/private/</d:href></d:current-user-principal>');
      return xml('<c:calendar-home-set><d:href>/private/home/</d:href></c:calendar-home-set>');
    }), error => {
      const details = failureDetails(error);
      assert.deepEqual(details,{status,stage:stages[index],...(http && {http})});
      assert.ok(!JSON.stringify(error).includes(avoid));
      for (const locale of ['en','nb','fr','de','es','zh']) {
        const t = {...calendarCopy(locale),...healthCopy(locale)};
        const message = connectionMessage(t, details);
        assert.ok(message.includes(t[stages[index]]));
        if (http) assert.ok(message.includes('HTTP ' + http));
        assert.ok(!message.includes(avoid));
        if (http === 401) assert.ok(message.includes(t.davDenied));
        if (http === 207) assert.ok(message.includes(t.davResponse));
      }
      return true;
    });
  }
  const forged = {status:'expired',stage:'davRoot',http:401,message:avoid};
  assert.deepEqual(failureDetails(forged),{status:'discoveryError'});
});

test('a DAV failure is never counted as a connection and clears the submitted password', async () => {
  const {submitAccounts} = await import('./providers.mjs');
  const password = {name:'password',value:'fixture'};
  const row = {dataset:{account:'1'},elements:[password],querySelector:()=>password};
  const result = {status:'expired',stage:'davRoot',http:401};
  const count = await submitAccounts([row],'key','read',async()=>result,(id,ok,failure)=>{
    assert.deepEqual([id,ok,failure],[1,false,result]);
  });
  assert.equal(count,0);
  assert.equal(password.value,'');
});

test('CalDAV access changes bind both steps to the active owner, key, account, mode and revision', () => {
  const ctx = {
    operator:true, owner:{workspace_id:'workspace',user_id:'user'},
    keys:[{id:'key',write:true}], rollout:{writes:true,calendar:() => true},
  };
  const c = {id:'id',account:'account',api_key_id:'key',grant_revision:'v1',provider:'caldav',can_write:false,calendar_grants:{one:'read'}};
  const pending = {...davAccessChange(ctx,c,'v1',true),expires:200};
  assert.equal(validDavConfirmation(ctx,c,pending,100),true);
  assert.equal(validDavConfirmation(ctx,c,pending,200),false);
  assert.equal(validDavConfirmation(ctx,c,{...pending,write:false},100),false);
  assert.equal(validDavConfirmation(ctx,c,{...pending,purpose:'other'},100),false);
  for (const change of [{operator:false},{keys:[]},{keys:[{id:'key',write:false}]},
    {owner:{...ctx.owner,user_id:'other'}},{owner:{...ctx.owner,workspace_id:'other'}},
    {rollout:{...ctx.rollout,writes:false}},{rollout:{...ctx.rollout,calendar:() => false}}]) {
    assert.equal(validDavConfirmation({...ctx,...change},c,pending,100),false);
  }
  for (const change of [{id:'other'},{account:'other'},{api_key_id:'other'},{provider:'google'},
    {grant_revision:'v2'},{can_write:true},{calendar_grants:{one:'write'}}]) {
    assert.equal(validDavConfirmation(ctx,{...c,...change},pending,100),false);
  }
  const enabled = {...c, can_write:true};
  assert.equal(davAccessChange(ctx,{...enabled,calendar_grants:{one:'write'}},'v1',false),null);
  assert.equal(davAccessChange(ctx,enabled,'v1',false).write,false);
  assert.equal(davAccessChange(ctx,c,'v1','write'),null);
  assert.deepEqual(c.calendar_grants,{one:'read'});
});

test('CalDAV access guidance is translated in every dashboard language', () => {
  for (const locale of ['nb','es','fr','de','zh']) {
    const labels = davAccessCopy(locale);
    assert.deepEqual(Object.keys(labels),Object.keys(davAccessCopy('en')));
    for (const value of Object.values(labels)) assert.ok(value.trim() && !/[<—]/.test(value));
    assert.notEqual(labels.up,davAccessCopy('en').up);
  }
});

test('calendar audit kinds have localized labels, match SQL and never carry a target or details', async () => {
  const { WORKSPACE_AUDIT_KINDS, workspaceAuditRow } = await import('../../../src/lib/workspace/audit-events.ts');
  const { readFileSync } = await import('node:fs');
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const migration = read('../../../../../supabase/migrations/20261214204100_calendar_audit.sql');
  const ui = read('../../../components/dashboard/AuditTeamChanges.jsx');
  const kinds = WORKSPACE_AUDIT_KINDS.filter(k => /^(calendar_|address_book_)/.test(k));
  assert.equal(kinds.length, 13);
  for (const kind of kinds) {
    assert.ok(migration.includes("'" + kind + "'") && ui.includes("'" + kind + "'"), kind);
    assert.deepEqual(workspaceAuditRow({workspaceId:'w', actorUserId:'u', kind}),
      {workspace_id:'w', actor_user_id:'u', kind, target:null, details:{}});
  }
  for (const locale of ['en','nb','es','fr','de','it','pt','ja','ko','zh']) {
    const labels = JSON.parse(read(`../../../messages/${locale}/dashboard.json`)).security.events.kinds;
    for (const kind of kinds) assert.ok(labels[kind], locale + ' ' + kind);
  }
});

test('only an unrevoked refresh grant for this owner and workspace bridges access token expiry',async()=>{
  const now=Date.parse('2026-12-16T00:00:00Z');
  const owner={user_id:'person',workspace_id:'team'};
  const rows=['oauth','expired','revoked'].map(id=>({id,expires_at:'2026-12-15',deleted_at:id==='revoked'?'2026-12-14':null}));
  const db={
    from(table){assert.equal(table,'oauth_refresh_tokens');return this;},
    select(fields){assert.equal(fields,'api_key_id');return this;},
    match(filter){assert.deepEqual(filter,owner);return this;},
    in(field,ids){assert.equal(field,'api_key_id');assert.deepEqual(ids,['oauth','expired']);return this;},
    is(key,value){assert.equal(key,'revoked_at');assert.equal(value,null);return this;},
    gt(key,value){assert.equal(key,'expires_at');assert.equal(Date.parse(value),now);return {data:[{api_key_id:'oauth'}]};},
  };
  const renewable=await renewableKeys(db,owner,rows,now);
  assert.deepEqual(usableKeys(rows,true,now,renewable).map(k=>k.id),['oauth']);
  db.gt=()=>({error:true});
  assert.equal((await renewableKeys(db,owner,rows,now)).size,0);
  assert.equal((await renewableKeys(null,owner,[{id:'permanent'}],now)).size,0);
});

test('autosave preserves other permissions including accounts missing from discovery',()=>{
  const form=choose([['personal','write'],['new','off'],['shared','off']]);
  const before={hidden:'read',shared:'availability'};
  form.set('changed','personal');
  assert.deepEqual(requestedGrants(form,accounts,true,before),{...before,personal:'write'});
  form.set('changed','shared');
  assert.deepEqual(requestedGrants(form,accounts,true,before),{hidden:'read'});
  form.set('changed','hidden');
  assert.equal(requestedGrants(form,accounts,true,before),null);
});

test('hide technical key labels for one assistant and distinguish multiple connections',()=>{
  const key={id:'a',name:'OAuth: chatgpt.com',key_prefix:'1234'};
  assert.equal(usableKeys([key],true)[0].label,'chatgpt.com');
  assert.equal(usableKeys([key,{...key,id:'b',key_prefix:'5678'}],true)[0].label,'OAuth: chatgpt.com · 1234');
});

test('read-only connections can renew without enabling writes or crossing key boundaries', async () => {
  const {mayRequestConsent} = await import('./permissions.mjs');
  const keys = usableKeys([{id:'key'}], false);
  const c = {api_key_id:'key',provider:'graph',can_write:false};
  assert.equal(mayRequestConsent(c,keys,'reconnect'),true);
  assert.equal(mayRequestConsent({...c,provider:'google'},keys,'reconnect'),true);
  assert.equal(mayRequestConsent(c,keys,'shared'),true);
  assert.equal(mayRequestConsent(c,keys,'upgrade'),false);
  assert.equal(mayRequestConsent({...c,can_write:true},keys,'reconnect'),false);
  assert.equal(mayRequestConsent({...c,api_key_id:'wrong'},keys,'reconnect'),false);
  assert.equal(mayRequestConsent({...c,provider:'caldav'},keys,'reconnect'),false);
  assert.equal(mayRequestConsent(c,usableKeys([{id:'key'}],true),'upgrade'),true);
});

test('paused writes survive unrelated edits but cannot be added or restored by a form', () => {
  const existing = {personal:'write',shared:'read'};
  const form = choose([['personal','paused'],['shared','availability'],['new','off']]);
  assert.equal(requestedGrants(form,accounts,false,existing),null);
  form.set('changed','shared');
  assert.deepEqual(requestedGrants(form,accounts,false,existing),{personal:'write',shared:'availability'});
  form.set('changed','personal');
  assert.equal(requestedGrants(form,accounts,false,existing),null);
  for (const grant of ['off','read','availability','write']) {
    const update = choose([['personal',grant],['shared','read'],['new','off']]);
    update.set('changed','personal');
    assert.deepEqual(requestedGrants(update,accounts,false,existing), grant==='write' ? null :
      grant==='off' ? {shared:'read'} : {personal:grant,shared:'read'});
  }
});

test('Outlook selects the account without forcing cumulative consent or a conflicting login hint',()=>{
  assert.deepEqual(authorizationOptions('graph'),{prompt:'select_account'});
  assert.deepEqual(authorizationOptions('graph','test@example.invalid'),{prompt:'select_account'});
  assert.deepEqual(authorizationOptions('google','test@example.invalid'),{
    prompt:'consent',access_type:'offline',login_hint:'test@example.invalid',
  });
});

test('a renewable but expired OAuth key does not precede live keys in setup',()=>{
  const rows=[{id:'old',expires_at:'2025-01-01'},{id:'current',expires_at:'2028-01-01'},{id:'static'}];
  const keys=usableKeys(rows,true,Date.parse('2026-01-01'),new Set(['old']));
  assert.deepEqual(keys.map(k=>k.id),['current','static','old']);
});

test('Microsoft read-only consent preserves only non-writable selections even while paused',async()=>{
  const {mayRequestConsent}=await import('./permissions.mjs');
  const c={provider:'graph',can_write:true,api_key_id:'mine',calendar_grants:{one:'availability',two:'read'}};
  const allowed=(patch={})=>mayRequestConsent({...c,...patch},[{id:'mine',write:false}],'downgrade');
  assert.equal(allowed(),true);
  for(const patch of [{calendar_grants:{one:'write'}},{calendar_grants:null},{api_key_id:'other'},
    {can_write:false},{provider:'google'},{provider:'caldav'}])assert.equal(allowed(patch),false);
});

test('calendar setup binds an exact workspace key set and checks write eligibility',async()=>{
  const {calendarTargets}=await import('./permissions.mjs');
  const keys=[{id:'b',write:true},{id:'a',write:true}];
  const ctx={operator:true,keys,rollout:{writes:true}};
  assert.deepEqual(calendarTargets(ctx,'a,b',true),keys);
  assert.deepEqual(calendarTargets(ctx,'a',false),[keys[1]]);
  assert.deepEqual(calendarTargets(ctx,'a,foreign',false),[]);
  assert.deepEqual(calendarTargets({...ctx,keys:[...keys,{id:'c'}]},'a,b',false),[]);
  assert.deepEqual(calendarTargets({...ctx,operator:false},'a,b',false),[]);
  assert.deepEqual(calendarTargets({...ctx,rollout:{writes:false}},'a,b',true),[]);
  assert.deepEqual(calendarTargets({...ctx,keys:[keys[0],{id:'a',write:false}]},'a,b',true),[]);
});

test('only a writable primary or a sole DAV calendar gets an initial grant',async()=>{
  const {initialGrants}=await import('./permissions.mjs');
  const primary={id:'p',primary:true,writable:true};
  const other={id:'s',writable:true};
  assert.deepEqual(initialGrants('google',[other,primary],true),{p:'write'});
  assert.deepEqual(initialGrants('google',[primary],false),{});
  assert.deepEqual(initialGrants('google',[],true),{});
  assert.deepEqual(initialGrants('graph',[{...primary,delegated:true}],true),{});
  assert.deepEqual(initialGrants('graph',[{...primary,writable:false}],true),{});
  assert.deepEqual(initialGrants('caldav',[primary,other],true),{});
  assert.deepEqual(initialGrants('caldav',[other],true),{s:'write'});
});

test('non-Google connections cannot request changes through Google rollout',async()=>{
  const {calendarTargets}=await import('./permissions.mjs');
  const ctx={keys:[{id:'k',write:true}],operator:true,rollout:{writes:true,googleOnly:true}};
  for (const provider of ['graph','caldav',undefined]) {
    assert.deepEqual(calendarTargets(ctx,'k',true,provider),[]);
    assert.deepEqual(calendarTargets(ctx,'k',false,provider),ctx.keys);
  }
  assert.deepEqual(calendarTargets(ctx,'k',true,'google'),ctx.keys);
});
