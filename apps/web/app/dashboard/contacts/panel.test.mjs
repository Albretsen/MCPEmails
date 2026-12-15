import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {installDom, mount, flush} from '../../../scripts/test-dom.mjs';
import {copy} from './copy.mjs';

installDom();
mock.module(new URL('./actions.js', import.meta.url).href, {namedExports:{manageContacts: () => {}}});
const {default: Contacts} = await import('./Panel.jsx');
const keys = [{id:'k',label:'My key'}];

test('a paused account keeps its disconnect button but hides connections and test prompts', async t => {
  const contacts = {keys,connections:[{id:'b',label:'Friends',provider:'graph',api_key_id:'k'}],providers:['graph']};
  const view = await mount(h(Contacts,contacts));
  t.after(view.unmount);
  const root = view.container;
  assert.equal(root.querySelector('[name="provider"]').value,'graph');
  assert.equal(root.querySelectorAll('[name="provider"] option').length,1);
  assert.equal(root.querySelector('blockquote').textContent,copy('en').contactsPrompt);
  assert.match(root.textContent,/6 connections.*50 matches/);
  assert.equal(root.querySelector('[name="write"]'), null);
  await view.update(h(Contacts,{...contacts,providers:[],connections:[{...contacts.connections[0],disabled:true}]}));
  assert.equal(root.querySelectorAll('[name="provider"], blockquote').length,0);
  assert.equal(root.querySelectorAll('[name="disconnect"]').length,1);
  assert.match(root.textContent,/Access is paused/);
});

test('CardDAV asks for an explicit server and clears credentials on server or key changes', async t => {
  const view = await mount(h(Contacts,{keys:[...keys,{id:'second',label:'Another key'}],providers:['carddav'],connections:[]}));
  t.after(view.unmount);
  const field = name => view.container.querySelector('[name="' + name + '"]');
  const select = (name,value) => flush(() => {
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('change',{bubbles:true}));
  });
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
  const view = await mount(h(Contacts,{keys:[{...keys[0],contactWrite:true},{id:'second',label:'Another key'}],
    providers:['graph','google','vcf'],connections:[]}));
  t.after(view.unmount);
  const field = name => view.container.querySelector('[name="' + name + '"]');
  const change = (name,value) => flush(() => {
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('change',{bubbles:true}));
  });
  await change('provider','graph');
  for (const name of ['write','directory','orgContacts','folders']) assert.equal(field(name).checked,false);
  field('write').checked = field('directory').checked = true;
  await change('key','second');
  assert.equal(field('write'),null);
  assert.equal(field('directory').checked,false);
  await change('key','k');
  await change('provider','vcf');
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
