import test from 'node:test';
import assert from 'node:assert/strict';
import { CalendarConnectionError, connectionHealth, delegateLocked, healthFailure, msScope, renewDav, sharing } from './health.mjs';
import { healthCopy } from './health-copy.mjs';
import { graphCalendars, googleCalendars } from './discovery.mjs';

const delegate = 'room@example.com';
const connection = { can_write:true, calendar_grants:{a:'write'} };
const primary = {
  id:'a', name:'Work', canEdit:true, isDefaultCalendar:true, owner:{address:'work@example.com'},
  allowedOnlineMeetingProviders:['teamsForBusiness'],
};

test('shared calendar scopes require explicit Microsoft consent and a valid optional mailbox', () => {
  assert.equal(delegateLocked(connection),false);
  assert.equal(delegateLocked({calendar_grants:{['delegated:'+delegate]:'availability'}}),true);
  assert.equal(msScope(false), 'offline_access Calendars.Read');
  assert.equal(msScope(true), 'offline_access Calendars.ReadWrite');
  assert.equal(msScope(false,true), 'offline_access Calendars.Read.Shared');
  assert.equal(msScope(true,true), 'offline_access Calendars.ReadWrite.Shared');
  assert.deepEqual(sharing('google',true,delegate), {shared:false});
  assert.deepEqual(sharing('graph','true',delegate), {shared:false});
  assert.deepEqual(sharing('graph',true,' '), {shared:true});
  assert.deepEqual(sharing('graph',true,' ROOM@example.com '), {shared:true,delegate});
  for (const unsafe of ['wrong','../path@example.com', 'a@b.com\nx@b.com', {}, null]) {
    assert.equal(sharing('graph',true,unsafe),null);
  }
});

test('calendar discovery lists Teams metadata and looks up delegates only after consent', async t => {
  const urls = [];
  t.mock.method(globalThis,'fetch',async url => {
    urls.push(url.pathname);
    assert.equal(url.hostname,'graph.microsoft.com');
    assert.match(url.searchParams.get('$select'), /allowedOnlineMeetingProviders/);
    return Response.json(url.pathname.endsWith('/me/calendars') ? {value:[primary]} : {id:'b',name:'Room',canEdit:false});
  });
  const own = await graphCalendars('fixture',{delegate});
  assert.deepEqual(urls,['/v1.0/me/calendars']);
  assert.equal(own[0].owner,primary.owner.address);
  assert.equal(own[0].primary,true);
  const items = await graphCalendars('fixture',{shared:true,delegate});
  assert.equal(urls.at(-1),'/v1.0/users/room%40example.com/calendar');
  assert.deepEqual(items[1], {id:'delegated:'+delegate,name:'Room',owner:delegate,writable:false,delegated:true,primary:false,teams:false});
  assert.deepEqual(connectionHealth(connection,items,delegate), {status:'healthy',count:2,unavailable:0,teams:true,meet:false});
});

test('a missing or denied delegated calendar leaves personal calendars accessible', async t => {
  for (const status of [403,404]) {
    const fetch = t.mock.method(globalThis,'fetch',async url => url.pathname.endsWith('/me/calendars')
      ? Response.json({value:[primary]}) : new Response('private',{status}));
    const items = await graphCalendars('fixture',{shared:true,delegate});
    assert.equal(items.length,1);
    assert.equal(connectionHealth(connection,items,delegate).status,'delegateDenied');
    fetch.mock.restore();
  }
});

test('health compares calendar metadata with current grants and excludes event details', async t => {
  t.mock.method(globalThis,'fetch',async url => {
    assert.equal(url.pathname,'/calendar/v3/users/me/calendarList');
    return Response.json({items:[{id:'a',summary:'Sensitive',accessRole:'reader',
      conferenceProperties:{allowedConferenceSolutionTypes:['hangoutsMeet']}}]});
  });
  const items = await googleCalendars('fixture');
  assert.deepEqual(connectionHealth(connection,items), {status:'partial',count:1,unavailable:1,teams:false,meet:true});
  assert.equal(connectionHealth(connection,[]).status,'partial');
  assert.equal(connectionHealth({calendar_grants:{}},items).status,'unshared');
  assert.equal(connectionHealth({calendar_grants:{}},[]).status,'noCalendars');
});

test('health errors disclose only known recovery codes', async t => {
  for (const [status,code] of [[401,'expired'],[403,'permissionDenied'],[429,'rateLimited'],[503,'discoveryError']]) {
    const fetch = t.mock.method(globalThis,'fetch',async () => new Response('private',{status}));
    await assert.rejects(graphCalendars('fixture'), e => healthFailure(e) === code && !e.message.includes('private'));
    fetch.mock.restore();
  }
  assert.equal(healthFailure(new CalendarConnectionError('private')),'discoveryError');
  assert.equal(healthFailure({status:'expired'}),'discoveryError');
});

test('DAV reconnect only replaces the stored password, preserving the endpoint and identity', () => {
  const previous = {host:'dav.example.com',user:'demo',path:'/dav/',email:'demo@example.com',password:'before'};
  assert.deepEqual(renewDav(previous,'a b'),{...previous,password:'a b'});
  assert.equal(previous.password,'before');
  assert.equal(renewDav(previous,''),null);
  assert.equal(renewDav(previous,{host:'elsewhere.example.com'}),null);
  assert.equal(renewDav({...previous,host:'caldav.fastmail.com'},' ab cd ').password,'abcd');
});

test('calendar recovery copy is populated in each dashboard language', () => {
  for (const locale of ['en','nb','de','es','fr','zh']) {
    const copy = healthCopy(locale);
    assert.deepEqual(Object.keys(copy),Object.keys(healthCopy('en')));
    for (const [key,value] of Object.entries(copy)) assert.ok(value?.trim(),locale+' '+key);
    if (locale !== 'en') assert.notEqual(copy.check,healthCopy('en').check);
  }
});

test('fresh Microsoft discovery retries a transient rejection once and leaves other failures alone',async()=>{
  const {probeAfterConsent}=await import('./health.mjs');
  for (const [provider,status,error,count] of [
    ['graph','connected','expired',2],['graph','reconnected','expired',2],
    ['graph','connected','rateLimited',1],['google','connected','expired',1],['graph','saved','expired',1],
  ]) {
    let calls=0;
    const result=await probeAfterConsent(provider,status,async()=>++calls===1?{error:{status:error}}:{calendars:[]});
    assert.equal(calls,count);
    assert.equal(!!result.calendars,count===2);
  }
});
