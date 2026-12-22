// ---------------------------------------------------------------------------
// The no-approval dialogs show what each automation does, and send that back.
//
// Run with: npm run test:no-approval-ui
//
// Renders the real section. Only reserved example domains appear below.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis.window;

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { ToastProvider } = await import('./Toast.jsx');
const { NoApprovalRules } = await import('./NoApprovalRules.jsx');
const copy = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default.automations.noApproval;

const AUTO = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const INBOX = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002';
const KEY = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003';
const RULE = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000004';

const automation = {
  id: AUTO, name: 'Invoices', inbox_id: INBOX, api_key_id: KEY,
  filter: { subject: 'invoice', unread: false, future_field: { deep: 1 } },
  action: { type: 'forward', to: ['books@example.test'], note: 'For \u202Ethe books' },
  inboxes: { email_address: 'ops@example.test' },
};
const SHOWN = { filter: automation.filter, action: automation.action, inbox_id: INBOX, api_key_id: KEY };
const rule = (over = {}) => ({
  id: RULE, name: 'Books', recipients: ['books@example.test'], scope: 'chosen_automations', inbox_ids: null, daily_limit: 25,
  time_zone: 'UTC', verified_senders_only: true, enabled: true, automations: [{ id: AUTO, name: 'Invoices', voided: true }], ...over,
});

async function render(t, { rules, automations = [automation], refuse = null }) {
  const calls = [];
  let reloads = 0;
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: JSON.parse(init.body) });
    return { ok: !refuse, json: async () => (refuse ? { code: refuse } : {}) };
  };
  const view = await mount(createElement(AppLocaleProvider, null, createElement(ToastProvider, null,
    createElement(NoApprovalRules, { canManage: true, overview: { rules }, automations, onChanged: async () => { reloads += 1; } }))));
  t.after(async () => { await view.unmount(); globalThis.fetch = previous; });
  return { view, calls, reloads: () => reloads };
}

const dialog = () => document.querySelector('[role="dialog"]');
const button = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const click = (node) => flush(async () => { node.click(); });

test('confirming again shows the inbox, every condition, the addresses and the note, and sends what it showed', async (t) => {
  const { view, calls } = await render(t, { rules: [rule()] });
  await click(button(view.container, copy.reconfirm));
  const text = dialog().textContent;
  for (const wanted of ['ops@example.test', 'Subject contains: invoice', 'that is already read', 'future_field: {"deep":1}', 'books@example.test', copy.signatureNote]) {
    assert.ok(text.includes(wanted), wanted);
  }
  assert.ok(text.includes('For \uFFFDthe books') && !text.includes('\u202E'), 'a hidden character shows');
  await click(button(dialog(), copy.reconfirmButton));
  assert.equal(calls[0].url, `/api/no-approval-rules/${RULE}/confirm`);
  assert.deepEqual(calls[0].body, { automation_id: AUTO, shown: SHOWN });
  assert.equal(dialog(), null);
});

test('switching a rule on shows its automations and sends them', async (t) => {
  const { view, calls } = await render(t, { rules: [rule({ enabled: false, automations: [{ id: AUTO, name: 'Invoices', voided: false }] })] });
  await click(view.container.querySelector('input[type="checkbox"]'));
  assert.ok(dialog().textContent.includes('Subject contains: invoice'));
  await click(button(dialog(), copy.confirmButton));
  assert.deepEqual(calls[0].body.shown, { [AUTO]: SHOWN });
});

test('refused because it changed: the dialog closes, the lists reload, nothing is retried', async (t) => {
  const { view, calls, reloads } = await render(t, { rules: [rule()], refuse: 'automation_changed' });
  await click(button(view.container, copy.reconfirm));
  await click(button(dialog(), copy.reconfirmButton));
  assert.equal(dialog(), null);
  assert.equal(reloads(), 1);
  assert.equal(calls.length, 1);
  assert.ok(document.body.textContent.includes(copy.errors.automation_changed));
});

test('an automation the page does not have can not be confirmed', async (t) => {
  const { view } = await render(t, { rules: [rule()], automations: [] });
  await click(button(view.container, copy.reconfirm));
  assert.ok(dialog().textContent.includes(copy.shownUnavailable));
  assert.equal(button(dialog(), copy.reconfirmButton).disabled, true);
});
