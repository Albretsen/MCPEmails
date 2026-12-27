import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { installDom, mount, flush } from '../../../scripts/test-dom.mjs';

const win = installDom();
win.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
win.HTMLDialogElement.prototype.close ??= function () { this.open = false; };

const calls = [];
const answers = {};
const spy = (name, answer) => async (...args) => { calls.push([name, args]); return answers[name] ?? answer; };
mock.module(new URL('./actions.js', import.meta.url).href, { namedExports: {
  connectWithKey: spy('connectWithKey', { status: 'errKey' }), startSignIn: spy('startSignIn', {}), saveAccount: spy('saveAccount', { status: 'saved' }),
  setAccess: spy('setAccess', { status: 'saved' }), setNewApps: spy('setNewApps', { status: 'saved' }),
  disconnect: spy('disconnect', { status: 'msgDisconnected' }), cancelScheduled: spy('cancelScheduled', { status: 'msgCancelled' }),
  loadNewsletters: spy('loadNewsletters', null),
} });
const { default: Panel } = await import('./Panel.jsx');

const account = {
  id: 'c1', platform: { key: 'mailchimp', name: 'Mailchimp' }, accountName: 'Harbour Lane Bakery', status: 'active', canSchedule: true,
  schedulingBlockedBy: null, timeZone: 'Europe/Oslo', look: { businessName: 'Harbour', postalAddress: '12 Lane', reason: '', logoUrl: null, color: null },
  lists: [{ id: 'l', name: 'Regulars', people: 1842, parts: [] }], overviewAt: null, newApps: true, access: {}, scheduledCount: 1,
};
const row = (id, status, more = {}) => ({
  id, requestId: 'r' + id, madeHere: true, status, platform: account.platform, subject: 'Subject ' + id, listName: 'Regulars', partName: null,
  people: 1842, sendAt: '2099-01-08T08:00:00Z', sentAt: null, decideBy: '2099-01-08T07:50:00Z', cancelUntil: '2099-01-08T07:55:00Z',
  note: null, totals: null, editUrl: null, updatedAt: '', ...more,
});
const platform = { id: 'brevo', name: 'Brevo', method: 'key', keyUrl: 'https://keys.example', tests: true };
const data = {
  workspaceId: 'w1', canManage: true, planAllows: true, scheduling: true, removals: false, platforms: [platform],
  accounts: [account], rows: [row('1', 'scheduled'), row('2', 'waiting_for_approval')], rowsFailed: false, apps: [{ id: 'k', name: 'Claude', label: 'Claude' }],
};
const buttons = (root) => [...root.querySelectorAll('button')].map((b) => b.textContent);
const press = (root, text) => flush(() => [...root.querySelectorAll('button')].find((b) => b.textContent === text).click());

test('a member can look, and has no button that changes anything', async (t) => {
  const view = await mount(h(Panel, { data: { ...data, canManage: false }, refresh: async () => {} }));
  t.after(view.unmount);
  assert.deepEqual(buttons(view.container), []);
  assert.equal(view.container.querySelectorAll('a[href^="/approvals/"]').length, 0);
  assert.match(view.container.textContent, /Only an owner or admin of this workspace/);
  assert.match(view.container.textContent, /Waiting for approval/);
});

test('owners review and cancel; cancelling asks first and names the newsletter', async (t) => {
  const view = await mount(h(Panel, { data, refresh: async () => {} }));
  t.after(view.unmount);
  const root = view.container;
  assert.equal(root.querySelector('tbody tr a').getAttribute('href'), '/newsletters/2');
  assert.equal(root.querySelector('a[href="/approvals/r2"]').textContent, 'Review');
  await press(root, 'Cancel');
  assert.equal(calls.length, 0);
  assert.match(root.querySelector('dialog').textContent, /"Subject 1" will not go out on .*2099.*/);
  await press(root, 'Cancel newsletter');
  assert.deepEqual(calls.pop(), ['cancelScheduled', ['w1', '1']]);
  assert.equal(root.querySelector('dialog'), null);
  assert.match(root.querySelector('[role="status"]').textContent, /List send cancelled. Draft saved./);
});

test('a small plan sees the page and the plans link, and can connect nothing', async (t) => {
  const view = await mount(h(Panel, { data: { ...data, planAllows: false, accounts: [], rows: [] }, refresh: async () => {} }));
  t.after(view.unmount);
  assert.ok(view.container.querySelector('a[href="/pricing#compare"]'));
  assert.equal([...view.container.querySelectorAll('button')].every((b) => b.disabled), true);
});

test('an unreadable plan is not an upsell', async (t) => {
  const view = await mount(h(Panel, { data: { ...data, planAllows: null, accounts: [], rows: [] }, refresh: async () => {} }));
  t.after(view.unmount);
  assert.equal(view.container.querySelector('a[href="/pricing#compare"]'), null);
  assert.match(view.container.textContent, /could not check your plan/);
});

test('a wrong key shows the reason and keeps what was typed', async (t) => {
  const view = await mount(h(Panel, { data: { ...data, accounts: [], rows: [] }, refresh: async () => {} }));
  t.after(view.unmount);
  const root = view.container;
  await flush(() => root.querySelector('.nl-platforms button').click());
  const input = root.querySelector('dialog input[type="password"]');
  assert.equal(input.getAttribute('autocomplete'), 'off');
  await flush(() => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(input, 'typed');
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
  });
  await press(root, 'Connect');
  assert.equal(calls.at(-1)[0], 'connectWithKey');
  assert.equal(input.value, 'typed');
  assert.match(root.querySelector('dialog [role="alert"]').textContent, /did not accept/);
});

async function openConnect(t, over) {
  const view = await mount(h(Panel, { data: { ...data, rows: [], ...over }, refresh: async () => {} }));
  t.after(view.unmount);
  return view.container;
}
async function type(root, value) {
  const input = root.querySelector('dialog input[type="password"]');
  await flush(() => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
  });
}

test('a first connection says that every connected AI app may use it; a reconnect does not say it', async (t) => {
  const first = await openConnect(t, { accounts: [] });
  await flush(() => first.querySelector('.nl-platforms button').click());
  assert.match(first.querySelector('dialog').textContent, /All your connected AI apps can use it/);
  assert.match(first.querySelector('dialog').textContent, /read-only email access/);
  const again = await openConnect(t, { accounts: [{ ...account, platform: { key: 'brevo', name: 'Brevo' }, status: 'expired' }] });
  await press(again, 'Reconnect');
  assert.doesNotMatch(again.querySelector('dialog').textContent, /All AI apps you connected/);
});

test('reconnect sends which account it is, and another account\'s key is named', async (t) => {
  answers.connectWithKey = { status: 'errOtherAccount', detail: 'Harbour Lane Bakery' };
  t.after(() => { delete answers.connectWithKey; });
  const root = await openConnect(t, { accounts: [{ ...account, platform: { key: 'brevo', name: 'Brevo' }, status: 'expired' }] });
  await press(root, 'Reconnect');
  await type(root, 'typed');
  await press(root, 'Connect');
  assert.equal(calls.at(-1)[1][2].renew, 'c1');
  assert.equal(root.querySelector('dialog [role="alert"]').textContent, 'That key belongs to another Brevo account. Use a key from Harbour Lane Bakery.');
});

test('a cancel that met somebody else, or broke, says that it may still go out', async (t) => {
  t.after(() => { delete answers.cancelScheduled; });
  for (const status of ['errBeingChanged', 'errUnknownOutcome']) {
    answers.cancelScheduled = { status };
    const root = await openConnect(t, { rows: [row('1', 'scheduled')] });
    await press(root, 'Cancel');
    await press(root, 'Cancel newsletter');
    assert.match(root.querySelector('[role="status"]').textContent, /^It may still go out\./, status);
  }
});

test('a blocked provider cannot offer scheduling and newsletter permissions are explicit', async (t) => {
  const root = await openConnect(t, { accounts: [{ ...account, schedulingBlockedBy: 'platform_plan' }] });
  await press(root, 'Manage');
  const modal = root.querySelector('dialog');
  assert.match(modal.textContent, /read-only email access/);
  assert.match(modal.textContent, /Mailchimp plan has no scheduling/);
  assert.equal(modal.querySelector('select').disabled, true);
  assert.equal(modal.querySelector('select').value, 'drafts');
});

test('the dashboard puts provider, last update and test history next to a cancelled list send', async (t) => {
  const root = await openConnect(t, { rows: [row('c', 'cancelled', {
    listName: '', people: null, audienceUnknown: true, updatedAt: '2026-11-18T13:00:00Z', testAt: '2026-11-17T07:00:00Z',
  })] });
  const text = root.querySelector('tbody tr').textContent;
  assert.match(text, /Mailchimp/);
  assert.match(text, /List send cancelled/);
  assert.match(text, /Audience unknown/);
  assert.match(text, /Updated .*18 Nov 2026/);
  assert.match(text, /Test accepted .*17 Nov 2026/);
});
