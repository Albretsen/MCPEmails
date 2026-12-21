import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {installDom,mount,flush,waitFor} from '../../../scripts/test-dom.mjs';
import {cards,filterRows} from './directory.mjs';

const win=installDom();
mock.module(new URL('../early-access.js',import.meta.url).href,{namedExports:{requestEarlyAccess:async()=>false}});
globalThis.FormData=win.FormData;
win.HTMLDialogElement.prototype.showModal ??= function(){this.open=true;};
win.HTMLDialogElement.prototype.close ??= function(){this.open=false;};
const calls=[],reads=[],permissions=[];
let failAt=-1, delayed;
mock.module(new URL('./actions.js',import.meta.url).href,{namedExports:{manageContacts:()=>{},saveBookAccess:async (...args)=>{permissions.push(args);return null;}}});
mock.module(new URL('./directory-actions.js',import.meta.url).href,{namedExports:{
  loadBooks:async ids=>ids.map(async id=>{reads.push(id);if(id==='slow')return delayed;return {rows:Array.from({length:id==='a'?52:1},(_,i)=>({
    name:'Example '+i,email:id+i+'@example.invalid',editable:id==='a',
  }))};}),
  changeContact:async (...args)=>{calls.push(args);return calls.length!==failAt;},
}});
const {default:Directory}=await import('./Directory.jsx');
const props={connections:[{id:'a',label:'Personal',editable:true,provider:'google'},{id:'b',label:'Team',provider:'graph'}],keys:[],providers:[]};
test('search and vCard export treat contact data as text',()=>{
  const row={book:'a',name:'Example, A\r\nEND:VCARD',email:'a@example.invalid',editable:false};
  assert.equal(filterRows([row],'EXAMple a@','a','read').length,1);
  assert.equal(filterRows([row],'','b','').length,0);
  assert.equal(cards([row]).split('\r\n').length,6);
  assert.match(cards([row]),/Example\\, A\\nEND:VCARD/);
});
test('selection covers all filtered rows, clears on filter change and protects read-only records',async t=>{
  const view=await mount(h(Directory,props));
  t.after(view.unmount);
  const root=view.container;
  const get=s=>root.querySelector(s);
  await waitFor(()=>!!get('.book-row'));
  assert.equal(root.querySelectorAll('.book-row').length,50);
  await flush(()=>get('.book-toolbar input').click());
  assert.match(get('.book-toolbar').textContent,/53 selected/);
  assert.equal(!!get('.book-danger'),false);
  const change=async value=>flush(()=>{
    const el=get('select');
    el.value=value;
    el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await change('a');
  assert.equal(get('.book-toolbar input').checked,false);
  await flush(()=>get('.book-toolbar input').click());
  assert.match(get('.book-toolbar').textContent,/52 selected/);
  await flush(()=>get('.book-danger').click());
  assert.equal(root.querySelectorAll('dialog li').length,52);
  assert.equal(calls.length,0);
  await flush(()=>get('dialog header button').click());
  await change('b');
  assert.equal(get('.page-header .book-primary'),null,'do not default to a different writable account');
  await flush(()=>get('.book-person').click());
  assert.equal(!!get('dialog .ct-read'),true);
  assert.equal(!!get('dialog [type=submit]'),false);
  await flush(()=>get('dialog header button').click());
  await change('a');
  await flush(()=>get('.book-person').click());
  await flush(()=>{get('dialog input').value='Updated';get('dialog [type=submit]').click();});
  assert.deepEqual(calls[0],['a','update',{name:'Example 0',email:'a0@example.invalid'},{name:'Updated',email:'a0@example.invalid'}]);
});

test('access autosaves only the current book and restores its mode on failure',async t=>{
  const book={...props.connections[1],canEnable:true,canReauthorize:true,revision:'revision',api_key_id:'key'};
  const view=await mount(h(Directory,{...props,connections:[book]}));
  t.after(view.unmount);
  const get=s=>view.container.querySelector(s);
  await waitFor(()=>!!get('.book-person'));
  const form=get('.book-access');
  assert.equal(form.querySelector(':checked').value,'read');
  assert.equal(!!form.querySelector('button'),false);
  await flush(()=>form.querySelector('[value=edit]').click());
  assert.deepEqual(permissions.at(-1),['b','revision','edit']);
  assert.ok(form.querySelector('[role=alert]'));
  assert.equal(form.querySelector(':checked').value,'read');
  await flush(()=>get('.book-person').click());
  assert.equal(!!get('dialog .book-access'),true);
  await flush(()=>get('dialog header button').click());
  await flush(()=>get('.page-header button').click());
  assert.equal(!!get('.book-account .book-access'),true);
  const reconnect=get('.book-account [value=reauthorize]');
  assert.equal(reconnect.getAttribute('aria-label'),'Reconnect address book · Team');
  assert.match(document.getElementById(reconnect.getAttribute('aria-describedby')).textContent,/same account/);
  assert.equal(reconnect.form.elements.book.value,book.id);
  assert.equal(reconnect.form.elements.revision.value,book.revision);
  assert.equal(!!get('details,dialog'),false);
  await view.update(h(Directory,{...props,connections:[{...book,revision:'v2',canEnable:false,canDisable:true,editable:true,writes:true}]}));
  assert.equal(get('.book-access :checked').value,'edit');
  await flush(()=>get('.book-access [value=read]').click());
  assert.deepEqual(permissions.at(-1),['b','v2','read']);
  assert.equal(get('.book-access :checked').value,'edit');
});

test('single deletion keeps other DOM nodes, page size, scroll and unrelated selections without a book reload',async t=>{
  const view=await mount(h(Directory,props));
  t.after(view.unmount);
  const get=s=>view.container.querySelector(s);
  await waitFor(()=>!!get('.book-more'));
  await flush(()=>get('.book-more').click());
  const readsBefore=reads.length;
  const remaining=get('[aria-label="a5@example.invalid · Personal"]');
  await flush(()=>remaining.click());
  get('main').scrollTop=440;
  await flush(()=>get('[aria-label="Delete a0@example.invalid"]').click());
  await flush(()=>get('dialog [type=submit]').click());
  assert.equal(reads.length,readsBefore);
  assert.equal(remaining.isConnected,true);
  assert.equal(remaining.checked,true);
  assert.equal(get('main').scrollTop,440);
  assert.equal(view.container.querySelectorAll('.book-row').length,52);
  assert.equal(!!get('[aria-label="Delete a0@example.invalid"]'),false);
});

test('a partial bulk failure removes only confirmed rows and preserves the rest',async t=>{
  const view=await mount(h(Directory,{...props,connections:[props.connections[0]]}));
  t.after(view.unmount);
  const get=s=>view.container.querySelector(s);
  await waitFor(()=>!!get('.book-row'));
  await flush(()=>get('.book-toolbar input').click());
  await flush(()=>get('.book-danger').click());
  failAt=calls.length+2;
  await flush(()=>get('dialog [type=submit]').click());
  assert.equal(!!get('dialog [role=alert]'),true);
  assert.equal(view.container.querySelectorAll('dialog li').length,51);
  assert.match(get('.book-toolbar').textContent,/51 selected/);
});

test('shows ready sources immediately and reports a failed source without losing rows',async t=>{
  let release;
  delayed=new Promise(resolve=>{release=resolve;});
  const view=await mount(h(Directory,{...props,connections:[{id:'slow',label:'Slow',provider:'graph'},props.connections[1]]}));
  t.after(view.unmount);
  const root=view.container;
  await waitFor(()=>!!root.querySelector('.book-row'));
  assert.equal(root.querySelector('.book-list').getAttribute('aria-busy'),'true');
  assert.equal(root.querySelector('.book-toolbar input').disabled,true);
  await flush(()=>release({rows:[],error:true}));
  await waitFor(()=>!!root.querySelector('[role=alert]'));
  assert.match(root.querySelector('[role=alert]').textContent,/Slow/);
  assert.equal(root.querySelectorAll('.book-row').length,1);
  assert.equal(root.querySelector('.book-toolbar input').disabled,false);
});

test('cancel returns focus to the contact that opened the dialog',async t=>{
  const view=await mount(h(Directory,props));
  t.after(view.unmount);
  const get=s=>view.container.querySelector(s);
  await waitFor(()=>!!get('.book-row'));
  const opener=get('.book-person');
  await flush(()=>{opener.focus();opener.click();});
  const cancel=get('dialog header button');
  await flush(()=>{cancel.focus();cancel.click();});
  assert.equal(document.activeElement===opener,true);
});

test('switching from edit to delete keeps keyboard focus on a safe action',async t=>{
  const view=await mount(h(Directory,props));
  t.after(view.unmount);
  const get=s=>view.container.querySelector(s);
  await waitFor(()=>!!get('.book-row'));
  await flush(()=>get('.book-person').click());
  const remove=get('dialog .book-danger');
  await flush(()=>{remove.focus();remove.click();});
  assert.equal(document.activeElement,get('dialog header button'));
  assert.equal(document.activeElement.getAttribute('aria-label'),'Cancel');
  assert.match(get('dialog h2').textContent,/Delete contact/);
});

test('each connected address book keeps its own access selection',async t=>{
  const connections=props.connections.map((book,i)=>({...book,writes:i===0,canDisable:i===0,canEnable:i===1}));
  const view=await mount(h(Directory,{...props,connections}));
  t.after(view.unmount);
  const root=view.container;
  await flush(()=>root.querySelector('.page-header button').click());
  const selected=()=>Array.from(root.querySelectorAll('.book-account input:checked'),input=>input.value);
  assert.deepEqual(selected(),['edit','read']);
  await flush(()=>root.querySelector('.book-account input[value=read]').click());
  assert.deepEqual(selected(),['edit','read']);
});

test('stale review and malformed import alerts give different recovery steps',async t=>{
  const view=await mount(h(Directory,{...props,status:'reviewUnavailable'}));
  t.after(view.unmount);
  const message=()=>view.container.querySelector('[role=alert]').textContent;
  assert.match(message(),/new proposal/);
  assert.match(message(),/account and workspace/);
  await view.update(h(Directory,{...props,status:'invalidVcf'}));
  assert.match(message(),/UTF-8 vCard/);
});

test('a multi-key import counts once, without merging unrelated books or ambiguous contacts',async()=>{
  const {directoryRows}=await import('./directory.mjs');
  const rows=[{name:'Eli',email:'a@example.invalid'},{name:'Eli',email:'b@example.invalid'}];
  const read={id:'a',group:'same',rows};
  const write={id:'b',group:'same',rows:rows.map(r=>({...r,editable:true}))};
  const other={id:'c',rows};
  assert.deepEqual(directoryRows([read,write,other],'',''),[...write.rows,...rows]);
  assert.deepEqual(directoryRows([read,write],'','read'),rows);
  assert.deepEqual(directoryRows([read,write],'a',''),rows);
  assert.deepEqual(directoryRows([{...read,error:true,rows:[]},write],'',''),write.rows);
});

test('a member without a personal workspace key sees the prerequisite before setup',async t=>{
  const empty={connections:[],keys:[],providers:['graph']};
  const view=await mount(h(Directory,empty));
  t.after(view.unmount);
  const root=view.container;
  assert.match(root.querySelector('.book-empty').textContent,/your own MCP key in this workspace/);
  assert.ok(root.querySelector('.book-empty a[href="/dashboard/keys"]'));
  assert.equal(root.querySelector('.book-empty button'),null);
  await view.update(h(Directory,{...empty,keys:[{id:'mine',label:'Mine'}]}));
  assert.match(root.querySelector('.book-empty button').textContent,/Add address book/);
});
