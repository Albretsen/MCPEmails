import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { installDom, mount, flush } from '../../../scripts/test-dom.mjs';
import { copy } from './copy.mjs';

const win = installDom();
const { default: Panel } = await import('./Panel.tsx');
const inboxes = [{ id: 'box', email: 'shop@example.invalid' }, { id: 'other', email: 'other@example.invalid' }];
const message = { id: 'm1', subject: 'Order <script>', from: 'sender@example.invalid', recipient: 'reply@example.invalid', sourceHash: 'bound' };
const grant = {
  id: '5e877c12-38f9-46bf-b4cf-3997ab5a7062', inboxId: 'box', agent: 'Test agent', reference: null, state: 'ready',
  createdAt: '2026-01-01T00:00:00Z', expiresAt: new Date(Date.now() + 900000).toISOString(),
};
const token = 'secret-for-this-test';
const buttons = root => [...root.querySelectorAll('button')];
const button = (root, label) => buttons(root).find(item => item.textContent === label);
const click = (root, label) => flush(() => button(root, label).click());
const select = (root, index, value) => flush(() => {
  const field = root.querySelectorAll('select')[index];
  field.value = value;
  field.dispatchEvent(new win.Event('change', { bubbles: true }));
});

async function setup(t, overrides = {}) {
  const requests = [];
  const calls = {
    list: () => ({ inboxes, jobs: [] }),
    messages: () => ({ messages: [message] }),
    create: () => ({ job: grant, token }),
    cancel: () => ({ job: { ...grant, state: 'canceled' } }),
    SendMessage: () => ({ result: { task: { id: grant.id, status: { state: 'TASK_STATE_COMPLETED' } } } }),
    ...overrides,
  };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const data = JSON.parse(init.body);
    requests.push({ url, init, data });
    const result = calls[data.action || data.method]();
    return Response.json(result, { status: result.error ? 409 : 200 });
  });
  const view = await mount(h(Panel));
  t.after(view.unmount);
  const root = view.container;
  await select(root, 0, inboxes[0].id);
  await select(root, 1, message.id);
  return { root, requests };
}

test('every localized page has the same controls and receipt states', () => {
  for (const words of Object.values(copy)) assert.deepEqual(Object.keys(words).sort(), Object.keys(copy.en).sort());
});

test('authorize a single selected message, then submit text with bearer authority only', async t => {
  const { root, requests } = await setup(t);
  assert.match(root.textContent, /reply@example.invalid/);
  assert.equal(root.querySelector('script'), null);
  assert.equal(requests.length, 2);
  await click(root, copy.en.grant);
  assert.deepEqual(requests.at(-1).data, { action: 'create', inboxId: 'box', messageId: 'm1', sourceHash: 'bound', agent: 'Test agent' });
  assert.equal(root.innerHTML.includes(token), false);
  assert.equal(root.querySelector('pre').textContent.includes('reply@example.invalid'), false);
  const example = root.querySelector('pre').textContent;
  assert.match(example, /printf .*\$A2A_TOKEN.*\| curl -sS -H @-/);
  assert.doesNotMatch(example.split('| curl')[1], /A2A_TOKEN/);
  const clipboard = [];
  Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: { writeText: async value => clipboard.push(value) } });
  await click(root, copy.en.secret);
  assert.deepEqual(clipboard, [token]);
  await click(root, copy.en.submit);
  const { url, init, data } = requests.at(-1);
  assert.equal(url, '/api/a2a');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.headers.Authorization, 'Bearer ' + token);
  assert.equal(init.headers['A2A-Version'], '1.0');
  assert.deepEqual(data.params.message.parts, [{ text: copy.en.sample }]);
  assert.equal(init.body.includes('example.invalid'), false);
  assert.equal(root.querySelector('[role="status"]').textContent, copy.en.completed);
  assert.equal(button(root, copy.en.submit), undefined);
  assert.equal(button(root, copy.en.secret), undefined);
  await click(root, copy.en.reset);
  assert.equal(root.querySelectorAll('select').length, 1);
});

test('switching mailbox clears authorization target and revocation removes the tester', async t => {
  const { root, requests } = await setup(t);
  await select(root, 0, 'other');
  assert.equal(button(root, copy.en.grant), undefined);
  await select(root, 0, 'box');
  await select(root, 1, message.id);
  await click(root, copy.en.grant);
  await click(root, copy.en.cancel);
  assert.deepEqual(requests.at(-1).data, { action: 'cancel', id: grant.id });
  assert.equal(root.querySelector('[role="status"]').textContent, copy.en.canceled);
  assert.equal(button(root, copy.en.secret), undefined);
  assert.equal(button(root, copy.en.submit), undefined);
});

test('a lost response blocks blind resubmission, then refresh reconciles with the owner record', async t => {
  const { root, requests } = await setup(t, {
    SendMessage: () => { throw new Error('timeout'); },
    list: () => ({ inboxes, jobs: [{ ...grant, state: 'completed' }] }),
  });
  await click(root, copy.en.grant);
  await click(root, copy.en.submit);
  assert.equal(root.querySelector('[role="alert"]').textContent, copy.en.check);
  assert.equal(button(root, copy.en.submit).disabled, true);
  await click(root, copy.en.refresh);
  assert.equal(root.querySelector('[role="status"]').textContent, copy.en.completed);
  assert.equal(requests.filter(request => request.url === '/api/a2a').length, 1);
});

test('a stale selection never reveals the bearer controls', async t => {
  const { root } = await setup(t, { create: () => ({ error: 'changed' }) });
  await click(root, copy.en.grant);
  assert.equal(root.querySelector('[role="alert"]').textContent, copy.en.changed);
  assert.equal(button(root, copy.en.secret), undefined);
});

test('untrusted subjects are isolated and identical messages are distinguishable by date', async t => {
  const { root } = await setup(t, {
    messages: () => ({ messages: [
      { ...message, subject: 'Order\u202ereference', date: '2026-04-12T12:44:22Z' },
      { ...message, id: 'm2', subject: 'Order\u202ereference', date: 'malformed' },
    ] }),
  });
  const choices = root.querySelectorAll('select')[1].options;
  assert.notEqual(choices[1].textContent, choices[2].textContent);
  assert.equal(root.textContent.includes('\u202e'), false);
  assert.equal(root.textContent.includes('Invalid Date'), false);
  assert.match(root.textContent, /Order reference/);
});
