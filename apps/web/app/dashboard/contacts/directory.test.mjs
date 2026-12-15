import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {installDom,mount,flush,waitFor} from '../../../scripts/test-dom.mjs';
import {cards,filterRows} from './directory.mjs';

const win=installDom();
globalThis.FormData=win.FormData;
win.HTMLDialogElement.prototype.showModal ??= function(){this.open=true;};
win.HTMLDialogElement.prototype.close ??= function(){this.open=false;};
const calls=[];
mock.module(new URL('./actions.js',import.meta.url).href,{namedExports:{manageContacts:()=>{}}});
mock.module(new URL('./directory-actions.js',import.meta.url).href,{namedExports:{
  loadBook:async id=>({rows:Array.from({length:id==='a'?52:1},(_,i)=>({
    name:'Example '+i,email:id+i+'@example.invalid',editable:id==='a',
  }))}),
  changeContact:async (...args)=>{calls.push(args);return true;},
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
  await flush(()=>get('.book-person').click());
  assert.equal(get('dialog input').readOnly,true);
  assert.equal(!!get('dialog [type=submit]'),false);
  await flush(()=>get('dialog header button').click());
  await change('a');
  await flush(()=>get('.book-person').click());
  await flush(()=>{get('dialog input').value='Updated';get('dialog [type=submit]').click();});
  assert.deepEqual(calls[0],['a','update',{name:'Example 0',email:'a0@example.invalid'},{name:'Updated',email:'a0@example.invalid'}]);
});
