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

async function renderDashboard(t, { inbox = baseInbox, userRole = 'owner' } = {}) {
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
        signature: { signature_html: inbox.signatureHtml, signature_text: inbox.signatureText, signature_enabled: true, signature_source: 'manual' },
        sendReviewMode: body.send_review_mode ?? inbox.sendReviewMode,
        sendApprovalRequired: body.send_approval_required ?? false,
      });
    }
    return json(200, {});
  };

  const view = await mount(createElement(AppLocaleProvider, null,
    createElement(DashboardApp, {
      initialRoute: 'inboxes',
      user: { displayName: 'Ada', email: 'ada@acme.com', initials: 'A', id: 'u-0001' },
      workspace: { id: WORKSPACE_ID, slug: 'acme', plan: 'pro', compedScale: null, displayName: 'Acme', isOwner: userRole === 'owner', chatConfirmEnabled: true },
      workspaces: [],
      activeWorkspaceId: WORKSPACE_ID,
      mcpUrl: 'https://mcpemails.com/api/mcp',
      userRole,
      planLimits: { inboxes: 10, members: 5 },
      stripePrices: {},
      overviewStats: {},
      activityFeed: [],
      inboxes: [inbox],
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
  const row = view.container.querySelector('tr[role="button"]');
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
  await flush(() => button(panel, S.saveReview).click());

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
