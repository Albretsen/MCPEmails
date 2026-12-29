// ---------------------------------------------------------------------------
// The inbox settings side panel (InboxSettings.jsx), as a person uses it.
//
// Run with: npm run test:inbox-settings-panel-ui
//
// Renders the REAL dashboard against a stubbed fetch and asserts through the
// DOM and the requests:
//   - clicking an inbox opens the side panel on its first editable tab
//     (Sending), counts the open, and prefetches what its tabs need, so a tab
//     shows its data without a loading row;
//   - the panel uses the short copy, and the provider notes read as facts
//     (a neutral "Supported"), not a warning;
//   - Reconnect is the primary action only when the inbox needs it;
//   - the review choice saves on its own: only the two review fields, never
//     the signature, and its outcome is recorded;
//   - tabs record a view; Disconnect lives under Advanced; Escape closes.
// The legacy modal (rollback path) keeps its own suites.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

delete process.env.NEXT_PUBLIC_INBOX_SETTINGS_LEGACY;
installDom();

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { DashboardApp } = await import('./App.jsx');
const en = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default;
const S = en.inboxes.settings;

const WORKSPACE_ID = 'ws-0001';
const baseInbox = {
  id: 'ib-0001',
  label: 'home',
  address: 'home@icloud.example',
  provider: 'icloud',
  service: 'icloud',
  status: 'active',
  lastError: null,
  hasImap: true,
  imapSecurity: 'tls',
  connectionMode: 'both',
  calls: 3,
  createdAt: '2026-09-01T00:00:00.000Z',
  lastCallAt: null,
  draftEditorHidden: false,
  sendReviewMode: 'off',
  sendApprovalRequired: false,
  signatureHtml: '<p>Ada</p>',
  signatureText: 'Ada',
  signatureEnabled: true,
};

async function renderDashboard(t, { initialRoute = 'inboxes', inbox = baseInbox, inboxes = [inbox], userRole = 'owner', airDashboard = false, chatConfirmEnabled = true } = {}) {
  const requests = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ url: String(url), method, body });
    const json = (status, payload) => ({ ok: status < 400, status, json: async () => payload });
    const u = String(url);
    if (u.startsWith('/api/analytics/')) return json(204, {});
    if (u.endsWith('/send-as')) return json(200, { aliases: [{ id: 'al-1', email_address: 'alias@icloud.example', verified: true, code_pending: false }] });
    if (u.endsWith('/folders')) return json(200, { roles: [], folders: [] });
    if (method === 'PATCH' && u === `/api/inboxes/${inbox.id}`) {
      return json(200, {
        display_name: body.display_name || null,
        signature: { signature_html: inbox.signatureHtml, signature_text: inbox.signatureText, signature_enabled: true, signature_source: 'manual' },
        sendReviewMode: body.send_review_mode ?? inbox.sendReviewMode,
        sendApprovalRequired: body.send_approval_required ?? false,
      });
    }
    return json(200, {});
  };

  const view = await mount(createElement(AppLocaleProvider, null,
    createElement(DashboardApp, {
      airDashboard,
      storesAvailable: true,
      initialRoute,
      user: { displayName: 'Ada', email: 'ada@acme.com', initials: 'A', id: 'u-0001' },
      workspace: { id: WORKSPACE_ID, slug: 'acme', plan: 'pro', compedScale: null, displayName: 'Acme', isOwner: userRole === 'owner', chatConfirmEnabled },
      workspaces: [],
      activeWorkspaceId: WORKSPACE_ID,
      mcpUrl: 'https://mcpemails.com/api/mcp',
      userRole,
      planLimits: { inboxes: 10, members: 5 },
      stripePrices: {},
      overviewStats: {},
      activityFeed: [],
      inboxes,
      apiKeys: [],
      usageData: {},
      auditLog: [],
      members: [],
      pendingInvites: [],
    })));
  t.after(async () => {
    await view.unmount();
    globalThis.fetch = previous;
  });
  return { view, requests };
}

const events = (requests) => requests
  .filter((r) => r.url === '/api/analytics/inbox-settings-event')
  .map((r) => [r.body.event, r.body.setting, r.body.outcome].filter(Boolean).join(':'));

async function openPanel(view) {
  const row = view.container.querySelector('tr[role="button"], .mailbox-details');
  await flush(() => row.click());
  return waitFor(() => view.container.querySelector('.inbox-panel'), { message: 'panel open' });
}

const tab = (view, name) => [...view.container.querySelectorAll('[role="tab"]')].find((b) => b.textContent === name);
const button = (root, name) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === name);

test('opening an inbox shows the side panel, counts it, and prefetches its tabs', async (t) => {
  const { view, requests } = await renderDashboard(t);
  const panel = await openPanel(view);

  assert.equal(view.container.querySelector('.modal'), null, 'not the legacy modal');
  assert.equal(panel.getAttribute('role'), 'dialog');
  assert.ok(panel.textContent.includes(baseInbox.address));
  await waitFor(() => events(requests).includes('panel_opened:success'), { message: 'open recorded' });
  await waitFor(() => requests.some((r) => r.method === 'GET' && r.url.endsWith('/send-as')), { message: 'Send As loaded on open' });
  // Advanced is not open, yet its folders are warmed in the background.
  await waitFor(() => requests.some((r) => r.method === 'GET' && r.url.endsWith('/folders')), { message: 'folders prefetched', timeout: 4000 });

  // It opens on Sending, editable at once.
  assert.equal(tab(view, S.tabSending).getAttribute('aria-selected'), 'true');
  assert.ok(panel.querySelector(`#sender-name-${baseInbox.id}`), 'sender name is an input right away');
  await waitFor(() => panel.textContent.includes('alias@icloud.example'), { message: 'alias shown' });

  // Short copy, not the modal's long help.
  assert.ok(panel.textContent.includes(S.short.sendAs));
  assert.ok(!panel.textContent.includes(en.inboxes.detail.sendAs.help));
  assert.ok(!panel.textContent.includes(en.inboxes.detail.senderName.help));

  // The provider notes: neutral and translated, never the old amber warning.
  assert.ok(panel.textContent.includes(S.compatSupported));
  assert.ok(!panel.textContent.includes('Compatible with differences'));

  // Another inbox's tab data was prefetched too: Advanced shows folders at once.
  await flush(() => tab(view, S.tabAdvanced).click());
  assert.ok(!panel.textContent.includes(en.inboxes.detail.folders.loading));
  await waitFor(() => events(requests).includes('tab_viewed:advanced:success'));
});

test('Reconnect is the primary action only when the inbox needs it', async (t) => {
  const healthy = await renderDashboard(t);
  let panel = await openPanel(healthy.view);
  assert.ok(!button(panel, en.inboxes.reconnect).className.includes('btn-primary'));

  const broken = await renderDashboard(t, { inbox: { ...baseInbox, id: 'ib-0002', status: 'error', lastError: 'Login failed' } });
  panel = await openPanel(broken.view);
  assert.ok(button(panel, en.inboxes.reconnect).className.includes('btn-primary'));
});

test('the review choice saves on its own, with only the review fields', async (t) => {
  const { view, requests } = await renderDashboard(t);
  const panel = await openPanel(view);
  await flush(() => tab(view, S.tabReview).click());

  const save = button(panel, S.saveReview);
  assert.equal(save.disabled, true, 'nothing to save yet');
  const option = panel.querySelector('input[name="send-review-mode"][value="dashboard"]');
  await flush(() => option.click());
  assert.ok(panel.textContent.includes(S.unsaved));
  assert.equal(panel.querySelectorAll('[data-phone-companion]').length, 0);
  await flush(() => button(panel, S.saveReview).click());
  await waitFor(() => panel.querySelector('[data-phone-companion="approval-setting"]'), { message: 'phone help after save' });

  const patch = await waitFor(() => requests.find((r) => r.method === 'PATCH'), { message: 'PATCH sent' });
  assert.deepEqual(patch.body, { send_review_mode: 'dashboard', send_approval_required: true });
  await waitFor(() => events(requests).includes('setting_saved:review_mode:success'), { message: 'save recorded' });
});

test('Disconnect is under Advanced, and Escape closes the panel', async (t) => {
  const { view } = await renderDashboard(t);
  const panel = await openPanel(view);
  assert.equal(button(panel, en.inboxes.detail.disconnect), undefined, 'not on the first tab');
  await flush(() => tab(view, S.tabAdvanced).click());
  assert.ok(button(panel, en.inboxes.detail.disconnect));

  await flush(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
  assert.equal(view.container.querySelector('.inbox-panel'), null);
});

async function typeName(panel, text) {
  const input = panel.querySelector('#sender-name-ib-0001');
  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

test('Air sending link opens a single inbox and name-only save leaves the imported signature alone', async (t) => {
  window.history.replaceState(null, '', '/dashboard/inboxes#sending');
  const { view, requests } = await renderDashboard(t, { airDashboard: true, inbox: { ...baseInbox, signatureSource: 'gmail_import' } });
  const panel = view.container.querySelector('.inbox-panel');
  assert.ok(panel);
  assert.ok(!button(panel, en.inboxes.detail.senderName.save));
  await typeName(panel, ' Ada   Smith ');
  assert.ok(panel.textContent.includes(S.unsaved));
  assert.ok(panel.querySelector('.mailbox-review').textContent.includes(en.approvals.mode.chat));
  await flush(() => panel.querySelector('.mailbox-review').click());
  assert.ok(panel.querySelector('[value="chat"]'));
  await flush(() => tab(view, S.tabSending).click());
  assert.equal(panel.querySelector('#sender-name-ib-0001').value, ' Ada   Smith ');
  await flush(() => button(panel, en.settings.profile.saveChanges).click());
  assert.deepEqual(requests.filter(r => r.method === 'PATCH').map(r => r.body), [{ display_name: 'Ada Smith' }]);
  assert.ok(view.container.querySelector('.mailbox-list').textContent.includes('Ada Smith'));
  assert.equal(button(panel, en.settings.profile.saveChanges).disabled, true);
});

test('Air saves a changed signature preference and sender together without changing review', async (t) => {
  const { view, requests } = await renderDashboard(t, { airDashboard: true });
  const panel = await openPanel(view);
  await typeName(panel, 'Ada');
  const select = panel.querySelector('select');
  await flush(() => {
    select.value = 'always';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await flush(() => button(panel, en.settings.profile.saveChanges).click());
  await waitFor(() => requests.some(r => r.method === 'PATCH'), { message: 'combined patch' });
  const patches = requests.filter(r => r.method === 'PATCH');
  assert.equal(patches.length, 1);
  assert.equal(patches[0].body.display_name, 'Ada');
  assert.equal(patches[0].body.signature_reply_mode, 'always');
  assert.ok(!('send_review_mode' in patches[0].body));
  assert.ok(view.container.querySelector('.mailbox-list').textContent.includes('Ada'));
});

test('Air sending link lets a viewer choose an inbox without exposing disabled chat rollout or save', async (t) => {
  window.history.replaceState(null, '', '/dashboard/inboxes#sending');
  const { view } = await renderDashboard(t, {
    airDashboard: true, userRole: 'viewer', chatConfirmEnabled: false,
    inboxes: [baseInbox, { ...baseInbox, id: 'ib-0002', address: 'other@example.com' }],
  });
  assert.equal(view.container.querySelector('.inbox-panel'), null);
  assert.equal(document.activeElement.textContent, S.chooseInbox);
  const panel = await openPanel(view);
  assert.ok(panel.querySelector('#sender-name-ib-0001').disabled);
  assert.ok(!panel.querySelector('.mailbox-save'));
  assert.ok(!panel.querySelector('.mailbox-review').textContent.includes(en.approvals.mode.chat));
  await flush(() => panel.querySelector('.mailbox-review').click());
  assert.ok(!panel.querySelector('[value="chat"]'));
  assert.ok(panel.querySelector('[value="off"]').disabled);
});

test('Air opens review for the selected mailbox and skips pending mailboxes', async t => {
  const { view } = await renderDashboard(t, {
    airDashboard: true,
    inboxes: [baseInbox, { ...baseInbox, id: 'ib-0002', address: 'other@example.com' },
      { ...baseInbox, id: 'ib-0003', status: 'pending' }],
  });
  const triggers = view.container.querySelectorAll('.mailbox-more');
  const menu = () => view.container.querySelector('.mailbox-menu');
  await flush(() => triggers[2].click());
  assert.ok(!menu().textContent.includes(en.approvals.mode.label));
  await flush(() => triggers[1].click());
  assert.equal(document.activeElement.textContent.trim(), en.approvals.mode.label);
  await flush(() => document.activeElement.click());
  const panel = view.container.querySelector('.inbox-panel');
  assert.ok(panel.textContent.includes('other@example.com'));
  assert.equal(tab(view, en.approvals.mode.label).getAttribute('aria-selected'), 'true');
  await flush(() => panel.querySelector('.inbox-panel-close').click());
  await openPanel(view);
  assert.equal(tab(view, S.tabSending).getAttribute('aria-selected'), 'true');
});

test('Air Settings keeps the theme switch in Appearance and omits the sending shortcut', async t => {
  window.history.replaceState(null, '', '/dashboard/settings#settings-appearance');
  const { view } = await renderDashboard(t, { airDashboard: true, initialRoute: 'settings' });
  assert.equal(view.container.querySelector('.preferences-header a'), null);
  const toggle = view.container.querySelector('#settings-appearance:not([hidden]) [role="switch"]');
  assert.ok(toggle);
  const before = toggle.getAttribute('aria-checked');
  await flush(() => toggle.click());
  assert.notEqual(toggle.getAttribute('aria-checked'), before);
  await flush(() => toggle.click());
});

test('Air mailbox menu supports keyboard navigation, dismissal and disconnect confirmation', async t => {
  const { view } = await renderDashboard(t, { airDashboard: true });
  const trigger = view.container.querySelector('.mailbox-more');
  const press = key => flush(() => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })));
  trigger.focus();
  await press('ArrowUp');
  assert.equal(document.activeElement.textContent.trim(), en.inboxes.detail.disconnect);
  await press('ArrowUp');
  assert.equal(document.activeElement.textContent.trim(), en.inboxes.checkConnection);
  await press('Escape');
  assert.equal(document.activeElement, trigger);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  await press('ArrowDown');
  await press('End');
  await flush(() => document.activeElement.click());
  assert.ok(view.container.querySelector('#disconnect-dialog-title'));
  assert.equal(view.container.querySelector('.mailbox-menu'), null);
});

test('Air viewers cannot check or disconnect mailboxes', async t => {
  const { view, requests } = await renderDashboard(t, { airDashboard: true, userRole: 'viewer' });
  await flush(() => view.container.querySelector('.mailbox-more').click());
  const menu = view.container.querySelector('.mailbox-menu');
  assert.ok(!menu.querySelector('.mailbox-remove'));
  const check = button(menu, en.inboxes.checkConnection);
  assert.equal(check.getAttribute('aria-disabled'), 'true');
  assert.equal(check.title, en.inboxes.viewerActionsNote);
  await flush(() => check.click());
  assert.ok(!requests.some(r => r.url.endsWith('/check')));
});

test('grouped review preserves inline and only saves an explicit card change', async t => {
  const inbox = { ...baseInbox, sendingRuleV2: true, sendReviewMode: 'inline', sendApprovalRequired: true };
  const { view, requests } = await renderDashboard(t, { inbox });
  const panel = await openPanel(view);
  await flush(() => tab(view, en.approvals.mode.rule).click());
  const radio = mode => panel.querySelector(`input[name="send-review-mode"][value="${mode}"]`);
  const card = () => panel.querySelector('.review-mode input[type=checkbox]');
  assert.equal(panel.querySelectorAll('input[name="send-review-mode"]').length, 3);
  assert.ok(card().checked && radio('dashboard').checked);
  await flush(() => radio('off').click());
  assert.equal(card(), null);
  await flush(() => radio('dashboard').click());
  assert.ok(card().checked && button(panel, S.saveReview).disabled);
  assert.ok(!requests.some(r => r.method === 'PATCH'));
  await flush(() => card().click());
  await flush(() => button(panel, S.saveReview).click());
  assert.deepEqual(requests.filter(r => r.method === 'PATCH').map(r => r.body),
    [{ send_review_mode: 'dashboard', send_approval_required: true }]);
});

test('paused chat remains visible for a saved policy without claiming enforcement', async t => {
  const inbox = { ...baseInbox, sendingRuleV2: true, sendReviewMode: 'chat' };
  const { view } = await renderDashboard(t, { inbox, chatConfirmEnabled: false });
  const panel = await openPanel(view);
  await flush(() => tab(view, en.approvals.mode.rule).click());
  assert.ok(panel.querySelector('input[value="chat"]').checked);
  assert.ok(panel.textContent.includes(en.approvals.mode.inactive));
});
