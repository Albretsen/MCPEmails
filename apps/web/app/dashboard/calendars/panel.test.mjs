import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {installDom, mount, flush, waitFor} from '../../../scripts/test-dom.mjs';
import {setupProviders,canAddProvider,applyForAccess,canConnect} from '../provider-setup.mjs';
import {rolloutPolicy} from '../../../../../supabase/functions/mcp-server/calendar-rollout.ts';
import {connectionCopy} from './connection-copy.mjs';

const win=installDom();
win.HTMLDialogElement.prototype.showModal ??= function(){this.open=true;};
win.HTMLDialogElement.prototype.close ??= function(){this.open=false;};
const applications=[];
mock.module(new URL('../early-access.js',import.meta.url).href,{namedExports:{
  requestEarlyAccess:async product=>{applications.push(product);return applications.length>1;},
}});
const selections=[];
const noop = () => {};
const davPreparations = [], davConfirmations = [];
mock.module(new URL('./actions.js', import.meta.url).href, { namedExports: {
  manage:noop, startSignIn:async ()=>"https://consent.example.invalid", addDav:noop, saveSelection:async form=>{selections.push(form);return false;}, reconnectDav:noop,
  prepareDavAccess:async (...args) => { davPreparations.push(args); return {challenge:'test-challenge'}; },
  confirmDavAccess:async token => { davConfirmations.push(token); return {status:'davReadOnly'}; },
  loadCalendarLists:async requests => requests.map(r => r.id === 'expired' ? {status:'googleAuth'} : [{id:'one',name:'Team'}]),
}});
mock.module(new URL('../contacts/actions.js', import.meta.url).href, {namedExports:{manageContacts:noop,saveBookAccess:noop}});
const {default: Calendars} = await import('./Panel.jsx');
const {default: Contacts} = await import('../contacts/Panel.jsx');
const keys = [{id:'k',label:'My key',write:true}];
const connection = {account:'Work',provider:'graph',id:'c',api_key_id:'k',can_write:true,grant_revision:'v1',calendar_grants:{}};
const props = {keys, connections:[connection], providers:['graph','fastmail'], operator:true, writes:true};

test('staging shows disabled Google options and submits only an available provider', async t => {
  const setup=setupProviders(['google','graph']);
  assert.equal(canAddProvider('google'),false);
  assert.deepEqual(setup.providers,['graph']);
  const view=await mount(h(Calendars,{...props,...setup,connections:[]}));
  t.after(view.unmount);
  const root=view.container;
  const calendar=root.querySelector('button.google-preview:disabled');
  assert.match(calendar.textContent,/Google Calendar Coming early 2027/);
  await flush(()=>calendar.click());
  assert.ok(root.querySelector('button[value="graph"]:enabled'));
  assert.equal(root.querySelector('[name="access"]'),null);
  await view.update(h(Contacts,{keys,...setup,connections:[],view:'setup'}));
  const contact=root.querySelector('label.google-preview');
  assert.match(contact.textContent,/Google Contacts Coming early 2027/);
  assert.ok(contact.querySelector('input:disabled'));
  await flush(()=>contact.click());
  assert.deepEqual(new window.FormData(root.querySelector('form')).getAll('provider'),['graph']);
});

test('early access confirms the right service, supports cancellation and retries without submitting setup',async t=>{
  const setup=setupProviders(['google','graph']);
  const view=await mount(h(Calendars,{...props,...setup,connections:[]}));
  t.after(view.unmount);
  const root=view.container;
  const click=selector=>flush(()=>root.querySelector(selector).click());
  for(const product of ['Calendar','Contacts']){
    if(product==='Contacts')await view.update(h(Contacts,{keys,...setup,connections:[],view:'setup'}));
    const count=applications.length;
    await click('.early-apply');
    assert.equal(root.querySelector('dialog[open] h2').textContent,'Request early access to Google '+product+'?');
    await click('.early-dialog .btn-ghost');
    assert.equal(applications.length,count);
    assert.equal(root.querySelector('dialog[open]'),null);
    await click('.early-apply');
    await click('.early-dialog .btn-primary');
    if(product==='Calendar'){
      assert.ok(root.querySelector('dialog[open] [role=alert]'));
      await click('.early-dialog .btn-primary');
    }
    assert.equal(applications.at(-1),product.toLowerCase());
    assert.equal(root.querySelector('.early-apply,dialog[open]'),null);
    assert.match(root.querySelector('.google-offer').textContent,/Access requested/);
  }
});

test('early access checks the active member, product and rollout on every use', async ()=>{
  const owner={user_id:'u',workspace_id:'w'};
  const rows=new Map();
  const db={from:()=>({
    insert:async data=>{
      const id=JSON.stringify(data);
      if(rows.has(id))return {error:{code:'23505'}};
      rows.set(id,{approved_at:null});
      return {};
    },
    select:()=>({match:data=>({maybeSingle:async()=>({data:rows.get(JSON.stringify(data))})})}),
  })};
  const ctx={owner,keys,db,operator:true,rollout:{calendar:()=>true,contact:()=>true}};
  assert.equal(await applyForAccess(ctx,'gmail'),false);
  assert.equal(await applyForAccess({...ctx,operator:false},'calendar'),false);
  assert.equal(await applyForAccess(ctx,'calendar'),true);
  assert.equal(await canConnect(ctx,'calendar','google'),false);
  rows.values().next().value.approved_at='today';
  assert.equal(await applyForAccess(ctx,'calendar'),true);
  assert.equal(await canConnect(ctx,'calendar','google'),true);
  assert.equal(await canConnect(ctx,'contacts','google'),false);
  assert.equal(await canConnect({...ctx,owner:{...owner,user_id:'b'}},'calendar','google'),false);
  assert.equal(await canConnect({...ctx,owner:{...owner,workspace_id:'b'}},'calendar','google'),false);
  assert.equal(await canConnect({...ctx,rollout:{calendar:()=>false}},'calendar','google'),false);
  assert.equal(await canConnect(null,'calendar','google'),false);
  const released={calendar:()=>true,contact:()=>true,googleApproved:true};
  assert.equal(await canConnect({...ctx,rollout:released},'contacts','google'),true);
  assert.equal(await canConnect({...ctx,rollout:{...released,contact:()=>false}},'contacts','google'),false);
  assert.equal(await canConnect(ctx,'calendar','graph'),true);
  assert.equal(rows.size,1);
});

test('production pilot offers Microsoft without Google on both setup screens', async t => {
  const policy = rolloutPolicy({
    enabled:true, workspace_ids:['w'], calendar_providers:['google','graph'], contact_providers:['google','graph'],
  }, 'w', true);
  const view = await mount(h(Calendars,{...props,connections:[],providers:policy.calendarProviders}));
  t.after(view.unmount);
  const root = view.container;
  assert.ok(root.querySelector('button[value="graph"]'));
  assert.doesNotMatch(root.textContent,/Google Calendar/i);
  await view.update(h(Contacts,{keys,connections:[],providers:policy.contactProviders,view:'setup'}));
  assert.equal(root.querySelector('[name="provider"]').value,'graph');
  assert.equal(root.querySelectorAll('[name="provider"]').length,1);
  assert.doesNotMatch(root.textContent,/Google Contacts/i);
});

test('setup respects provider gates and private calendars do not suggest a test until shared', async t => {
  const view = await mount(h(Calendars,props));
  t.after(view.unmount);
  const root = view.container;
  assert.equal(root.querySelectorAll('button[value="google"], blockquote').length,0);
  assert.equal(root.querySelectorAll('button[value="graph"]').length,1);
  assert.equal(root.querySelectorAll('.calendar-providers .calendar-brand').length,2);
  assert.doesNotMatch(root.textContent,/Check connection|Unchecked|Edit permissions|Select calendars/i);
  await flush(() => root.querySelector('[aria-controls="connect"]').click());
  await flush(() => root.querySelector('button[value="fastmail"]').click());
  await flush(() => root.querySelector('.calendar-setup .calendar-actions button[type="submit"] + button').click());
  assert.equal(root.querySelectorAll('[data-account]').length,2);
  await waitFor(() => root.querySelector('[name="grant"]'));
  assert.match(root.querySelector('article').textContent,/Team/);
  assert.equal(root.querySelector('[name="grant"]').value,'off');
  assert.equal(root.querySelectorAll('[name="grant"] option[value="write"]').length,1);
  const granted = {...connection,grant_revision:'v2',calendar_grants:{one:'availability',two:'read',three:'availability'}};
  await view.update(h(Calendars,{...props,connections:[granted]}));
  assert.equal(root.querySelectorAll('[data-account]').length,2);
  await waitFor(() => root.querySelector('[name="grant"]')?.value === 'availability');
  assert.equal(root.querySelector('[name="grant"]').selectedOptions[0].textContent,'See when I’m busy');
  assert.match(root.querySelector('article').textContent,/Some calendar permissions have changed/);
  const prompt = root.querySelector('blockquote');
  assert.equal(prompt.textContent,connectionCopy('en').prompt);
  await flush(() => prompt.parentElement.querySelector('button').click());
  assert.match(prompt.parentElement.textContent,/copy the prompt manually/);
});

test('paused provider keeps revocation and disconnect but hides setup, editing, renewals and chat prompts', async t => {
  const paused = {...connection,disabled:true,calendar_grants:{one:'write'}};
  const view = await mount(h(Calendars,{...props,connections:[paused],providers:[],writes:false}));
  t.after(view.unmount);
  const root = view.container;
  assert.match(root.textContent,/Access is paused/);
  await flush(() => root.querySelector('.calendar-repair summary').click());
  await waitFor(() => root.querySelector('[value="ask-disconnect"]'));
  assert.equal(root.querySelectorAll('[value="ask-revoke"]').length,1);
  assert.equal(root.querySelectorAll('.calendar-setup, blockquote, [value="configure"], [value="reconnect"], [value="upgrade"], [value="check"]').length,0);
});

test('read-only rollout offers no writes, and contacts select only enabled providers', async t => {
  const view = await mount(h(Calendars,{...props,providers:['custom'],writes:false,keys:[{...keys[0],write:false}],
    connections:[{...connection,can_write:false}],configure:'c',calendars:[{id:'one',name:'Home'}]}));
  t.after(view.unmount);
  const root = view.container;
  assert.equal(root.querySelectorAll('[value="upgrade"], option[value="write"], [name="shared"]').length,0);
  assert.equal(root.querySelectorAll('.calendar-providers button').length,2);
  await flush(()=>root.querySelector('.calendar-repair summary').click());
  await waitFor(()=>root.querySelector('[value="reconnect"]'));
  assert.equal(root.querySelectorAll('[value="upgrade"]').length,0);
  const contacts = {keys,connections:[{id:'b',label:'Friends',provider:'graph',api_key_id:'k'}],providers:['graph']};
  await view.update(h(Contacts,{...contacts,view:"setup"}));
  assert.equal(root.querySelector('[name="provider"]').value,'graph');
  assert.equal(root.querySelectorAll('[name="provider"]').length,1);
  await view.update(h(Contacts,{...contacts,view:'guide'}));
  assert.equal(root.querySelectorAll('details').length,0);
  assert.equal(root.querySelector('blockquote').textContent,connectionCopy('en').contactsPrompt);
  await view.update(h(Contacts,{...contacts,providers:[],connections:[{...contacts.connections[0],disabled:true}]}));
  assert.equal(root.querySelectorAll('[name="provider"], blockquote').length,0);
  assert.equal(root.querySelectorAll('[name="disconnect"]').length,1);
});

test('all dashboard locales provide complete setup and chat guidance', () => {
  for (const locale of ['nb','es','fr','de','zh']) {
    const labels = connectionCopy(locale);
    assert.deepEqual(Object.keys(labels),Object.keys(connectionCopy('en')));
    for (const value of Object.values(labels)) assert.ok(value.trim() && !/[<—]/.test(value));
    assert.notEqual(labels.prompt,connectionCopy('en').prompt);
  }
});

test('privacy guide follows available providers, workspace write status and the feature’s actual limits', async t => {
  const {guideCopy} = await import('./access-guide.mjs');
  const view = await mount(h(Calendars,props));
  t.after(view.unmount);
  const root = view.container;
  const guide = () => root.querySelector('#calendar-help') ?? root.querySelector('a[href="/dashboard/security"]').closest('details,.ct-guide');
  assert.match(guide().textContent,/provider the requested date range/);
  assert.match(guide().textContent,/account, calendar name and free or busy times/);
  assert.match(guide().textContent,/encrypts each proposal/);
  assert.match(guide().textContent,/10 minutes after creation, even if approved/);
  assert.match(guide().textContent,/every 5 minutes/);
  assert.match(guide().textContent,/12 calendars and 31 days/);
  assert.match(guide().textContent,/30\/min, 180\/h/);
  assert.match(guide().textContent,/10\/min, 60\/h/);
  assert.match(guide().textContent,/Microsoft Outlook · Fastmail/);
  assert.doesNotMatch(guide().textContent,/Google|iCloud/);
  assert.equal(guide().querySelectorAll('a[href="/dashboard/usage"]').length,1);
  await view.update(h(Calendars,{...props,writes:false}));
  assert.doesNotMatch(guide().textContent,/Proposals per key|encrypts each proposal/);
  await view.update(h(Contacts,{view:'guide',keys,providers:['carddav'],connections:[]}));
  assert.match(guide().textContent,/6 connections.*50 matches/);
  assert.match(guide().textContent,/CardDAV/);
  assert.doesNotMatch(guide().textContent,/Google|Outlook|Proposals per key|encrypts each proposal|calendar name/);
  for (const locale of ['nb','es','fr','de','zh']) {
    const labels = guideCopy(locale);
    assert.deepEqual(Object.keys(labels),Object.keys(guideCopy('en')));
    for (const value of Object.values(labels)) assert.ok(value.trim() && !/[<—]/.test(value));
    for (const key of ['summary','calendar','retention','writes','continued','calendarConsent','privacy','eventChanges']) assert.notEqual(labels[key],guideCopy('en')[key]);
    assert.match(labels.retention,/10 .*5/);
  }
});

test('CalDAV access needs two decisions and cannot be downgraded with a writable calendar', async t => {
  const c = {...connection,provider:'caldav',can_write:false};
  const view = await mount(h(Calendars,{...props,connections:[c]}));
  t.after(view.unmount);
  const root = view.container;
  const open = async () => {
    await flush(() => root.querySelector('.calendar-repair summary').click());
    await waitFor(() => root.querySelector('[value="ask-disconnect"]'));
  };
  await open();
  assert.equal(root.querySelectorAll('.calendar-repair [name="access"],[value="confirm-dav-access"]').length,0);
  await flush(() => root.querySelector('[value="ask-dav-access"]').click());
  assert.deepEqual(davPreparations,[['c','v1',true]]);
  assert.deepEqual(davConfirmations,[]);
  const confirm = root.querySelector('[value="confirm-dav-access"]');
  assert.match(root.querySelector('.calendar-repair').textContent,/Work · My key/);
  await flush(() => confirm.nextElementSibling.click());
  assert.deepEqual(davConfirmations,[]);
  await flush(() => root.querySelector('[value="ask-dav-access"]').click());
  await flush(() => root.querySelector('[value="confirm-dav-access"]').click());
  assert.deepEqual(davConfirmations,['test-challenge']);
  assert.match(root.querySelector('.calendar-repair [role="alert"]').textContent,/No editable calendar/);
  await view.update(h(Calendars,{...props,connections:[{...c,can_write:true,grant_revision:'v2',calendar_grants:{one:'write'}}]}));
  await open();
  assert.equal(root.querySelectorAll('[value="ask-dav-access"]').length,0);
  assert.match(root.querySelector('.calendar-repair').textContent,/Remove change permission/);
  await view.update(h(Calendars,{...props,connections:[{...c,can_write:true,grant_revision:'v3'}]}));
  await open();
  await flush(() => root.querySelector('[value="ask-dav-access"]').click());
  assert.deepEqual(davPreparations.at(-1),['c','v3',false]);
});

test('calendar privacy and invitation risks are visible at the decision point', async t => {
  const view = await mount(h(Calendars,{...props,configure:'c',calendars:[{id:'one',name:'Home'}]}));
  t.after(view.unmount);
  const selection = view.container.querySelector('[name="grant"]').closest('form');
  const field = selection.querySelector('select');
  assert.equal(selection.querySelectorAll('[type=submit]').length,0);
  await flush(() => {
    field.value = 'write';
    field.dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  assert.match(selection.textContent,/account, calendar name and free or busy times/);
  assert.match(selection.textContent,/Event titles and attendees stay hidden/);
  assert.equal(selections.at(-1).get('changed'),'one');
  assert.equal(selections.at(-1).get('grant'),'write');
  assert.equal(selections.at(-1).get('revision'),'v1');
  assert.ok(selection.querySelector('[role=alert]'));
  assert.equal(field.value,'off');
  assert.equal(selection.querySelectorAll('[type=submit]').length,0);
  const review = {connection:'c',id:'r',plan:{action:'update',calendar:'Home',args:{title:'Test'}}};
  await view.update(h(Calendars,{...props,review}));
  const form = view.container.querySelector('[value="approve"]').closest('form');
  assert.match(form.textContent,/this key can use your approval once for the change shown/i);
  assert.match(form.textContent,/provider receives the meeting details/);
  assert.match(form.textContent,/Removed guests may receive cancellations/);
});

test('CardDAV asks for an explicit server and clears credentials on server or key changes', async t => {
  const view = await mount(h(Contacts,{view:"setup",keys:[...keys,{id:'second',label:'Another key'}],providers:['carddav'],connections:[]}));
  t.after(view.unmount);
  const field = name => view.container.querySelector('[name="' + name + '"]');
  const select = (name,value) => flush(() => {
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  await select('key','k');
  assert.equal(field('host').value,'');
  assert.equal(field('password'),null);
  await select('host','contacts.icloud.com');
  assert.equal(field('user').type,'email');
  field('password').value = 'fixture';
  await select('host','nextcloud');
  assert.equal(field('server_url').required,true);
  assert.equal(field('user').type,'text');
  assert.equal(field('password').value,'');
  field('password').value = 'different';
  await select('key','second');
  assert.equal(field('host').value,'');
  assert.equal(field('password'),null);
});

test('address book opt-ins reset with the key and snapshot imports cannot request writes', async t => {
  const view = await mount(h(Contacts,{view:"setup",keys:[{...keys[0],contactWrite:true},{id:'second',label:'Another key'}],
    providers:['graph','google','vcf'],connections:[]}));
  t.after(view.unmount);
  const field = name => view.container.querySelector('[name="' + name + '"]');
  const change = (name,value) => flush(() => {
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  const choose=(name,value)=>flush(()=>view.container.querySelector('[name="'+name+'"][value="'+value+'"]').click());
  assert.equal(field('key').value,'');
  assert.equal(field('key').required,true);
  assert.equal(view.container.querySelector('button[type=submit]').disabled,true);
  await change('key','k');
  await choose('provider','graph');
  assert.equal(field('write'),null);
  for (const name of ['directory','orgContacts','folders']) assert.equal(field(name).checked,false);
  await choose('mode','edit');
  assert.equal(field('write').value,'on');
  field('directory').checked=true;
  assert.equal(field('key').lastElementChild.textContent,'All my keys');
  await change('key','k,second');
  assert.equal(field('key').value,'k,second');
  assert.match(view.container.textContent,/Future keys are excluded/);
  assert.equal(field('write'),null);
  assert.equal(field('directory').checked,false);
  await change('key','second');
  assert.equal(field('write'),null);
  assert.equal(field('directory').checked,false);
  await change('key','k');
  await choose('provider','vcf');
  assert.equal(field('write'),null);
  assert.equal(field('directory'),null);
  assert.equal(field('vcf').required,true);
  assert.match(view.container.textContent,/No sync/);
});

test('contact deletion review shows full impact and only submits a decision and review reference', async t => {
  const review = {action:'delete',label:'Work',provider:'google',key:'Agent',id:'review',
    before:{name:'Test Person',email:'fixture@example.invalid'}};
  const view = await mount(h(Contacts,{keys,connections:[],providers:['google'],review}));
  t.after(view.unmount);
  const form = view.container.querySelector('[name="review"]').closest('form');
  assert.match(form.textContent,/Deletion removes the entire contact/);
  assert.match(form.textContent,/fixture@example.invalid/);
  assert.match(form.textContent,/10 minutes/);
  assert.deepEqual(Array.from(form.elements,e=>e.value),['review','reject','approve']);
});

test('filtering permissions keeps every calendar in the submitted selection', async t => {
  const calendars = Array.from({length:6}, (_,i) => ({id:String(i),name:'Team '+i}));
  const view = await mount(h(Calendars,{...props,configure:'c',calendars,
    connections:[{...connection,calendar_grants:{0:'read',1:'availability'}}]}));
  t.after(view.unmount);
  const root = view.container;
  const input = root.querySelector('input[type=search]');
  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,'team 5');
    input.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  assert.equal(root.querySelectorAll('.calendar-grant:not([hidden])').length,1);
  const data = new window.FormData(input.form);
  assert.deepEqual(data.getAll('calendar_id'),calendars.map(c => c.id));
  assert.deepEqual(data.getAll('grant'),['read','availability','off','off','off','off']);
});

test('an account owner can open setup and reach a pending review without a chat link', async t => {
  const pending = [{id:'test-review',account:'Work',calendar:'Team',action:'update',keyLabel:'My key',expires:'2030-01-01T12:00:00Z'}];
  const view = await mount(h(Calendars,{...props,pending}));
  t.after(view.unmount);
  const root = view.container;
  const setup = root.querySelector('[aria-controls="connect"]');
  assert.equal(setup.getAttribute('aria-expanded'),'false');
  await flush(() => setup.click());
  assert.equal(root.querySelector('#connect').parentElement.hidden,false);
  const review = root.querySelector('.calendar-pending a');
  assert.equal(review.getAttribute('href'),'/dashboard/calendars?review=test-review');
  assert.match(review.textContent,/Team.*Work.*My key/);
  await view.update(h(Calendars,{...props,writes:false,pending}));
  assert.equal(root.querySelectorAll('.calendar-pending').length,0);
});

test('calendar requests share a bounded batch and keep provider failures separate', async () => {
  const {calendarBatch} = await import('./calendar-batch.mjs');
  const calls = [];
  const lookup = calendarBatch(async requests => {
    calls.push(requests.length);
    return requests.map(r => r.id === 2 ? {status:'expired'} : [r.id]);
  });
  assert.deepEqual(await Promise.all([0,1,2,3,4].map(i => lookup(i,'v'))),[[0],[1],{status:'expired'},[3],[4]]);
  assert.deepEqual(calls,[4,1]);
});

test('failed Google sign-in has an account-specific recovery action next to the error', async t => {
  const view = await mount(h(Calendars,{...props,connections:[{...connection,id:'expired',provider:'google'}]}));
  t.after(view.unmount);
  await waitFor(() => view.container.querySelector('.calendar-sign-in'));
  const form = view.container.querySelector('.calendar-sign-in');
  assert.equal(form.querySelector('[name=id]').value,'expired');
  assert.equal(form.querySelector('[name=revision]').value,'v1');
  assert.equal(form.querySelector('button').value,'reconnect');
});

test('calendar loading reserves account and access rows without exposing inactive controls', async t => {
  const {default: CalendarSkeleton, CalendarRows} = await import('./CalendarSkeleton.jsx');
  const view = await mount(h(CalendarSkeleton));
  t.after(view.unmount);
  const root = view.container;
  assert.equal(root.querySelector('main').getAttribute('aria-busy'),'true');
  assert.equal(root.querySelector('h1').textContent,'Calendars');
  assert.ok(root.querySelectorAll('article .calendar-identity .sk').length > 0);
  assert.ok(root.querySelectorAll('.calendar-grant .sk').length > 0);
  assert.equal(root.querySelectorAll('button,select,input').length,0);
  await view.update(h(CalendarRows,{count:0,label:'Calendars'}));
  assert.ok(root.querySelector('[role="status"][aria-label="Calendars"][aria-busy="true"]'));
  assert.equal(root.querySelectorAll('.calendar-grant').length,1);
  await view.update(h(CalendarRows,{count:3,label:'Calendars'}));
  assert.equal(root.querySelectorAll('.calendar-grant').length,3);
});

test('help and chat are confined to the header dialog, separate from connected accounts', async t => {
  const view = await mount(h(Calendars,{...props,connections:[{...connection,calendar_grants:{one:'read'}}]}));
  t.after(view.unmount);
  const root = view.container;
  assert.equal(root.querySelector('header button[aria-haspopup=dialog]').getAttribute('aria-controls'),'calendar-help');
  assert.equal(root.querySelector('dialog').open,false);
  assert.equal(root.querySelectorAll('.calendar-main > details, article .calendar-help').length,0);
  assert.equal(root.querySelectorAll('dialog blockquote').length,1);
  assert.equal(root.querySelectorAll('dialog summary').length,5);
  assert.equal(root.querySelectorAll('dialog details[open]').length,0);
  await view.update(h(Calendars,props));
  assert.equal(root.querySelectorAll('dialog blockquote').length,0);
});

test('review shows the scope of a Microsoft cancellation before approval', async t=>{
  const {default:Review}=await import('./Review.jsx');
  const {calendarCopy}=await import('./copy.mjs');
  const form=recurrence=>h(Review,{target:connection,locale:'en',keyLabel:'QA',t:calendarCopy('en'),
    review:{id:'request',plan:{calendar:'Team',action:'cancel',args:{},before:{title:'Meeting',recurrence}}}});
  const view=await mount(form({series_id:'master'}));
  t.after(view.unmount);
  const scope=()=>view.container.querySelector('[data-change-scope]').textContent;
  assert.equal(scope(),'Only this occurrence');
  assert.equal(view.container.querySelector('details').open,false);
  await view.update(form({pattern:{type:'daily'}}));
  assert.equal(scope(),'Entire series');
});

test('a Graph move compares old and new times in the same requested zone',async t=>{
  const {default:Review}=await import('./Review.jsx');
  const {calendarCopy}=await import('./copy.mjs');
  const plan={calendar:'Team',action:'reschedule',
    before:{start:'2027-02-16T09:00:00Z',end:'2027-02-16T09:30:00Z'},
    args:{start:'2027-02-16T11:00:00+01:00',end:'2027-02-16T11:30:00+01:00',time_zone:'Europe/Oslo'}};
  const view=await mount(h(Review,{target:connection,locale:'en',keyLabel:'QA',t:calendarCopy('en'),review:{id:'move',plan}}));
  t.after(view.unmount);
  const [before,after]=view.container.querySelectorAll('dl');
  assert.match(before.textContent,/10:00:00 AM GMT\+1/);
  assert.match(after.textContent,/11:00:00 AM GMT\+1/);
});

test('a cancellation shows the event in its own time zone',async t=>{
  const {default:Review}=await import('./Review.jsx');
  const {calendarCopy}=await import('./copy.mjs');
  const plan={calendar:'Demo',action:'cancel',args:{},
    before:{start:'2026-12-30T14:00:00Z',end:'2026-12-30T14:30:00Z',time_zone:'Europe/Oslo'}};
  const view=await mount(h(Review,{target:connection,locale:'en',keyLabel:'QA',t:calendarCopy('en'),review:{id:'cancel',plan}}));
  t.after(view.unmount);
  assert.match(view.container.querySelector('dl').textContent,/3:00:00 PM GMT\+1/);
});

test('one key needs no picker and refresh keeps its name while busy',async t=>{
  let finish;
  const refresh=()=>new Promise(resolve=>{finish=resolve;});
  const view=await mount(h(Calendars,{...props,refresh,connections:[]}));
  t.after(view.unmount);
  const root=view.container;
  await flush(()=>root.querySelector('[value=graph]').click());
  assert.equal(root.querySelector('select[name=key]'),null);
  assert.match(root.querySelector('.access-key').textContent,/My key/);
  await view.update(h(Calendars,{...props,refresh}));
  const button=root.querySelector('.access-refresh');
  await flush(()=>button.click());
  assert.equal(button.textContent,'Refresh');
  assert.equal(button.disabled,true);
  await flush(()=>finish());
  await waitFor(()=>!button.disabled);
  await view.update(h(Contacts,{keys,providers:['google'],connections:[],view:'setup'}));
  assert.equal(root.querySelector('select[name=key]'),null);
  assert.equal(root.querySelector('input[name=key]').value,'k');
});

test('hold disconnect cancels on release or leaving and submits exactly once after a full press',async t=>{
  const view=await mount(h(Contacts,{keys,providers:['graph'],connections:[
    {id:'book',label:'QA',provider:'graph',revision:'rev',api_key_id:'k'}]}));
  t.after(view.unmount);
  const target=view.container.querySelector('.access-hold');
  let submissions=0;
  target.form.addEventListener('submit',event=>{
    event.preventDefault();
    event.stopPropagation();
    assert.equal(event.submitter.value,'book');
    assert.equal(target.form.elements.revision.value,'rev');
    submissions++;
  });
  const fire=type=>target.dispatchEvent(new window.PointerEvent(type,{bubbles:true,isPrimary:true,button:0}));
  await flush(()=>fire('pointerdown'));
  assert.equal(target.dataset.holding,'true');
  await flush(()=>fire('pointerup'));
  assert.equal(target.dataset.holding,'false');
  await flush(()=>fire('pointerdown'));
  await flush(()=>fire('pointerout'));
  assert.equal(target.dataset.holding,'false');
  assert.equal(submissions,0);
  await flush(()=>fire('pointerdown'));
  await flush(()=>new Promise(resolve=>setTimeout(resolve,1050)));
  assert.equal(submissions,1);
  await flush(()=>fire('pointerup'));
  assert.equal(target.dataset.complete,'true');
  assert.equal(target.dataset.holding,'true');
  await flush(()=>target.click());
  assert.equal(submissions,1);
  assert.equal(view.container.querySelector('.ct-decision'),null);
});

test('calendar consent describes event access and only discloses changes when enabled',async t=>{
  const view=await mount(h(Calendars,{...props,providers:['google'],connections:[]}));
  t.after(view.unmount);
  const root=view.container;
  await flush(()=>root.querySelector('button[value="google"]').click());
  const setup=root.querySelector('.calendar-setup');
  const consent=setup.querySelector('.calendar-consent');
  assert.match(consent.querySelector('p').textContent,/Choose which calendars/);
  const privacy=consent.querySelector('details');
  assert.equal(privacy.open,false);
  assert.equal(privacy.querySelector('summary').textContent,'Access and privacy');
  await flush(()=>privacy.querySelector('summary').click());
  assert.equal(privacy.open,true);
  assert.match(privacy.textContent,/read events to calculate availability/);
  assert.match(privacy.textContent,/encrypted credentials for continued access/);
  assert.equal(setup.querySelector('[name=access]').value,'write');
  assert.equal(setup.querySelector('.calendar-check input').checked,true);
  const access=setup.querySelector('[name="access"]');
  for(const mode of ['write','read']){
    await flush(()=>{
      access.value=mode;
      access.dispatchEvent(new window.Event('change',{bubbles:true}));
    });
    assert.equal(setup.textContent.includes('Review each change here, then confirm in chat.'),mode==='write');
  }
});

test('contacts consent tracks selected extra sources and separates dashboard edits from chat review',async t=>{
  const view=await mount(h(Contacts,{view:'setup',keys:[{...keys[0],contactWrite:true}],providers:['google','graph'],connections:[]}));
  t.after(view.unmount);
  const root=view.container;
  const click=selector=>flush(()=>root.querySelector(selector).click());
  assert.match(root.textContent,/share matching names and email addresses/);
  assert.match(root.textContent,/encrypted credentials for continued access/);
  // Google asks for saved contacts only, so it offers no extra sources.
  assert.equal(root.querySelector('[name="directory"], [name="other"]'),null);
  assert.doesNotMatch(root.textContent,/Google Other Contacts|provider receives your query/);
  await click('[name="provider"][value="graph"]');
  assert.match(root.textContent,/provider receives your query/);
  assert.doesNotMatch(root.textContent,/Dashboard edits|additional sources you select/);
  await click('[name="mode"][value="edit"]');
  assert.match(root.textContent,/Dashboard edits directly create, change or delete/);
  assert.match(root.textContent,/requires approval here and confirmation in chat/);
  assert.match(root.textContent,/Deletion removes the entire contact/);
  await click('[name="directory"]');
  await click('[name="folders"]');
  assert.match(root.textContent,/additional sources you select are read-only/);
  const form=new window.FormData(root.querySelector('form'));
  for(const name of ['directory','folders','write'])assert.equal(form.get(name),'on');
  await click('[name="provider"][value="google"]');
  assert.doesNotMatch(root.textContent,/Google Other Contacts|Dashboard edits|additional sources you select/);
  await click('[name="provider"][value="graph"]');
  assert.equal(root.querySelector('[name="directory"]').checked,false);
});

test('calendar all keys is explicit, defaults to reviewed changes and invalidates stale selections',async t=>{
  const render=items=>h(Calendars,{...props,keys:items,providers:['google'],connections:[]});
  const items=[...keys,{id:'b',label:'Second',write:true}];
  const view=await mount(render(items));
  t.after(view.unmount);
  const root=view.container;
  await flush(()=>root.querySelector('button[value="google"]').click());
  const key=root.querySelector('[name=key]');
  assert.equal(key.value,'');
  assert.equal(key.lastElementChild.textContent,'All my keys');
  await flush(()=>{key.value='b,k';key.dispatchEvent(new win.Event('change',{bubbles:true}));});
  assert.equal(root.querySelector('[name=access]').value,'write');
  assert.match(root.textContent,/Future keys are excluded/);
  assert.doesNotMatch(root.textContent,/opens a new tab/);
  await view.update(render([...items,{id:'x',label:'New'}]));
  assert.equal(key.value,'');
  assert.equal(root.querySelector('fieldset .btn-primary').disabled,true);
});

test('address book reauthorization appears only with server permission and submits no editable options',async t=>{
  const book={id:'b',label:'Work',provider:'google',api_key_id:'k',writes:true,revision:'v'};
  const panel=canReauthorize=>h(Contacts,{keys,connections:[{...book,canReauthorize}],providers:[]});
  const view=await mount(panel(false));
  t.after(view.unmount);
  const button=()=>view.container.querySelector('button[value="reauthorize"]');
  assert.equal(button(),null);
  await view.update(panel(true));
  assert.match(button().textContent,/Reconnect address book/);
  assert.match(button().form.textContent,/cancels pending reviews/);
  assert.deepEqual([...button().form.elements].map(e=>[e.name,e.value]),
    [['book','b'],['revision','v'],['access','reauthorize']]);
});

test('Google cancellation shows the original all-day dates even when UTC starts the previous evening',async t=>{
  const {default:Review}=await import('./Review.jsx');
  const {calendarCopy}=await import('./copy.mjs');
  const plan={calendar:'Team',action:'cancel',args:{},before:{
    all_day:true,start:'2027-04-01T22:00:00Z',end:'2027-04-02T22:00:00Z',
    all_day_dates:{start:'2027-04-02',end:'2027-04-03'},
  }};
  const view=await mount(h(Review,{target:connection,locale:'en',keyLabel:'QA',t:calendarCopy('en'),review:{id:'cancel',plan}}));
  t.after(view.unmount);
  const summary=view.container.querySelector('dl').textContent;
  assert.match(summary,/2027-04-02/);
  assert.match(summary,/2027-04-03/);
  assert.doesNotMatch(summary,/Apr 1|GMT/);
});

test('write pause keeps discovery, per-calendar downgrades and revocation usable', async t => {
  const c = {...connection,calendar_grants:{one:'write'}};
  const view = await mount(h(Calendars,{...props,writes:false,keys:[{...keys[0],write:false}],
    connections:[c],configure:'c',calendars:[{id:'one',name:'Home'}]}));
  t.after(view.unmount);
  const root = view.container;
  const field = root.querySelector('[name=grant]');
  assert.equal(field.value,'paused');
  assert.match(field.selectedOptions[0].textContent,/Read only.*resumes/);
  assert.equal(field.disabled,false);
  assert.equal(field.querySelectorAll('[value=write]').length,0);
  await flush(() => {
    field.value = 'read';
    field.dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  assert.equal(selections.at(-1).get('grant'),'read');
  const summary = root.querySelector('.calendar-repair summary');
  await flush(()=>summary.click());
  await waitFor(()=>root.querySelector('[value="ask-revoke"]'));
  assert.equal(root.querySelectorAll('[value=reconnect], [value=upgrade]').length,0);
  await flush(()=>root.querySelector('[value="ask-revoke"]').click());
  const cancel = root.querySelector('.calendar-repair button[type=button]');
  assert.equal(document.activeElement===cancel,true);
  await flush(()=>cancel.click());
  assert.equal(document.activeElement===summary,true);
});

test('calendar help describes notification rules for the configured host',async()=>{
  const {guideCopy} = await import('./access-guide.mjs');
  for (const lang of ['en','nb','fr','es','de','zh']) {
    const production = guideCopy(lang,'https://mcpemails.com');
    assert.match(production.writes,/Outlook/);
    assert.notEqual(production.writes,guideCopy(lang,'https://staging.mcpemails.com').writes);
  }
});

test('calendar setup and unavailable reviews explain the account and workspace boundary',async t=>{
  const view=await mount(h(Calendars,{...props,keys:[],connections:[],status:'reviewUnavailable'}));
  t.after(view.unmount);
  assert.match(view.container.textContent,/account and workspace/);
  assert.match(view.container.querySelector('#connect').textContent,/your own MCP key in this workspace/);
  assert.ok(view.container.querySelector('#connect a[href="/dashboard/keys"]'));
  assert.equal(view.container.querySelector('#connect button[value="graph"]'),null);
});

test('Outlook settings offer read-only renewal during a pause only after removing all write grants',async t=>{
  const render=calendar_grants=>h(Calendars,{...props,writes:false,keys:[{...keys[0],write:false}],
    connections:[{...connection,calendar_grants}],configure:'c',calendars:[{id:'one',name:'Home'}]});
  const view=await mount(render({one:'write'}));
  t.after(view.unmount);
  const root=view.container;
  await flush(()=>root.querySelector('.calendar-repair summary').click());
  await waitFor(()=>root.querySelector('[value="ask-revoke"]'));
  assert.match(root.textContent,/Remove change permission/);
  assert.equal(root.querySelector('[value=downgrade]'),null);
  await view.update(render({one:'availability'}));
  const button=root.querySelector('[value=downgrade]');
  assert.match(button.textContent,/Switch to read only/);
  assert.equal(button.form.querySelector('[name=revision]').value,connection.grant_revision);
  assert.equal(root.querySelector('[value=upgrade]'),null);
});

test('calendar setup with multiple keys requires an explicit choice and never switches silently',async t=>{
  const second={id:'b',label:'Second'};
  const render=items=>h(Calendars,{...props,keys:items,connections:[],writes:false});
  const view=await mount(render([...keys,second]));
  t.after(view.unmount);
  const root=view.container;
  await flush(()=>root.querySelector('button[value="graph"]').click());
  const key=root.querySelector('select[name=key]');
  const signIn=root.querySelector('fieldset .btn-primary');
  assert.equal(key.value,'');
  assert.equal(signIn.disabled,true);
  assert.doesNotMatch(root.textContent,/Changes to events always/);
  await flush(()=>{key.value='b';key.dispatchEvent(new win.Event('change',{bubbles:true}));});
  assert.equal(signIn.disabled,false);
  assert.equal(root.querySelector('.access-key').textContent,'Second');
  await view.update(render(keys));
  assert.equal(key.value,'');
  assert.equal(signIn.disabled,true);
});

test('read-only rollout explains contact editing without asking for broader scopes',async t=>{
  const view=await mount(h(Contacts,{view:'setup',keys,providers:['graph'],connections:[],contactWrites:false}));
  t.after(view.unmount);
  assert.match(view.container.textContent,/Contact editing is unavailable/);
  assert.doesNotMatch(view.container.textContent,/manage:contacts/);
});

test('Google Contacts shows read only before key selection and never offers production edits',async t=>{
  const view=await mount(h(Contacts,{view:'setup',keys:[{...keys[0],contactWrite:true},{id:'other',label:'Other'}],
    providers:['google','graph'],connections:[],contactWrites:true,googleContactWrites:false}));
  t.after(view.unmount);
  const root=view.container;
  assert.match(root.textContent,/Read only/);
  assert.equal(root.querySelector('[name=label]').required,false);
  assert.match(root.textContent,/Name \(optional\)/);
  assert.equal(root.querySelector('[type=submit]').disabled,true);
  const key=root.querySelector('select[name=key]');
  await flush(()=>{key.value='k';key.dispatchEvent(new window.Event('change',{bubbles:true}));});
  assert.equal(root.querySelector('[name=mode],[name=write]'),null);
  assert.doesNotMatch(root.textContent,/manage:contacts/);
  await flush(()=>root.querySelector('[value=graph]').click());
  assert.ok(root.querySelector('[name=mode][value=edit]'));
});

test('Google event changes leave Outlook and CalDAV read-only in the public rollout',async t=>{
  const view=await mount(h(Calendars,{...props,connections:[],googleOnly:true,providers:['graph','google','fastmail']}));
  t.after(view.unmount);
  const root=view.container;
  for(const provider of ['graph','fastmail','google']){
    await flush(()=>root.querySelector('button[value="'+provider+'"]').click());
    const access=root.querySelector('select[name=access]');
    assert.equal(access.value,provider==='google'?'write':'read');
    assert.equal(access.disabled,provider!=='google');
    if(provider==='google')assert.match(root.textContent,/events without guests/);
    await flush(()=>root.querySelector('.calendar-setup button.btn-ghost').click());
  }
});
