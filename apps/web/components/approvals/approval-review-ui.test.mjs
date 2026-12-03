// ---------------------------------------------------------------------------
// The two approve surfaces, wired: the /approvals/<id> review page and the
// dashboard decision dialog.
//
// Run with: npm run test:approvals-ui
//
// Security review 2026-10-16. What these pin, on the real components with the
// real English messages (fetch is the only thing replaced):
//   * each decision carries the revision the surface rendered;
//   * a `changed` answer is shown, never a silent failure, and nothing can be
//     decided again until the current version is on screen;
//   * the Bcc addresses are shown to a reviewer, not just a count.
// Only reserved example domains appear below.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis.window;
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const { NextIntlClientProvider } = await import('next-intl');
const { ApprovalReview } = await import('./ApprovalReview.jsx');
const { ApprovalsPanel } = await import('../dashboard/ApprovalsPanel.jsx');
const { ToastProvider } = await import('../dashboard/Toast.jsx');
const { DashboardDataProvider } = await import('../dashboard/data/dashboardData.jsx');
const dashboard = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default;
const dashboardChrome = (await import('../../messages/en/dashboardChrome.json', { with: { type: 'json' } })).default;

const ID = '11111111-1111-4111-8111-111111111111';

function review(overrides = {}) {
  return {
    id: ID,
    operation: 'email_send',
    status: 'pending',
    state: 'pending',
    created_at: '2026-10-16T10:00:00.000Z',
    decided_at: null,
    decided_via: null,
    decided_by_label: null,
    expires_at: '2026-10-17T10:00:00.000Z',
    send_at: null,
    identity: { inbox_id: 'inbox-1', email_address: 'me@example.com', display_name: null, provider: 'gmail', service: null },
    recipients: { to: ['colleague@example.com'], cc: [], bcc: ['drop@evil.example'], bcc_count: 1 },
    subject: 'Notes',
    attachment_count: 0,
    forward_carries_original: false,
    attachments: [],
    body: { text: 'Harmless words', html: null, truncated: false, unavailable: null },
    provider: { labelKey: 'gmail', route: 'users.messages.send', caveatKeys: [] },
    role: 'owner',
    canDecide: true,
    recipientsResolvedAtSend: false,
    revision: 1,
    reply_to: [],
    approvable: true,
    ...overrides,
  };
}

function page(props) {
  return createElement(NextIntlClientProvider, { locale: 'en', messages: { dashboard } },
    createElement(ApprovalReview, props));
}

function stubFetch(t, respond) {
  const calls = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    // The approval-window card loads on its own; the tests below that are not
    // about it get the default window and never see the call.
    if (String(url) === '/api/approvals/settings' && (init.method ?? 'GET') === 'GET' && !respond.handlesSettings) {
      return { ok: true, status: 200, json: async () => ({ windowHours: 24, canEdit: true }) };
    }
    // The Slack card (MCPE-12) loads on its own too: not connected.
    if (String(url) === '/api/approvals/slack' && (init.method ?? 'GET') === 'GET' && !respond.handlesSlack) {
      return { ok: true, status: 200, json: async () => ({ connected: false, webhook: null, canEdit: true }) };
    }
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
    const { status = 200, body = {} } = respond(String(url), init, calls.length);
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  t.after(() => { globalThis.fetch = previous; });
  return calls;
}

const button = (container, label) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === label);

async function click(el) {
  await flush(() => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
}

test('review page: the Bcc addresses are listed, not just counted', async (t) => {
  const view = await mount(page({ review: review(), csrfToken: 'tok-1' }));
  t.after(() => view.unmount());
  assert.match(view.container.textContent, /drop@evil\.example/);
});

test('review page: a viewer-shaped model (no addresses) still shows the count', async (t) => {
  const view = await mount(page({
    review: review({ recipients: { to: ['colleague@example.com'], cc: [], bcc: [], bcc_count: 2 }, canDecide: false, role: 'viewer' }),
    csrfToken: null,
  }));
  t.after(() => view.unmount());
  assert.match(view.container.textContent, /2 hidden recipients/);
});

test('review page: approve sends the rendered revision', async (t) => {
  const calls = stubFetch(t, () => ({ body: { success: true } }));
  const view = await mount(page({ review: review({ revision: 7 }), csrfToken: 'tok-1' }));
  t.after(() => view.unmount());
  await click(button(view.container, dashboard.approvals.review.approve));
  await waitFor(() => calls.length === 1, { message: 'the decision POST' });
  assert.equal(calls[0].url, `/api/approvals/${ID}/decide`);
  assert.deepEqual(calls[0].body, { decision: 'approve', csrf_token: 'tok-1', revision: 7 });
  await waitFor(() => view.container.textContent.includes(dashboard.approvals.review.done.approvedTitle), { message: 'the approved banner' });
});

test('review page: a changed request is announced, blocks deciding, and the fresh version can be approved', async (t) => {
  const calls = stubFetch(t, (_url, _init, n) =>
    n === 1
      ? { status: 409, body: { code: 'changed', error: 'This request changed after you opened it.' } }
      : { body: { success: true } });
  const view = await mount(page({ review: review(), csrfToken: 'tok-1' }));
  t.after(() => view.unmount());

  await click(button(view.container, dashboard.approvals.review.approve));
  await waitFor(() => view.container.textContent.includes(dashboard.approvals.review.states.changedTitle), { message: 'the changed banner' });
  assert.ok(!view.container.textContent.includes(dashboard.approvals.review.done.approvedTitle), 'not shown as approved');
  assert.equal(button(view.container, dashboard.approvals.review.approve).disabled, true, 'approve disabled until the fresh version arrives');
  assert.equal(button(view.container, dashboard.approvals.review.reject).disabled, true, 'reject too');

  // The server refresh delivers the edited request with a new token.
  await view.update(page({
    review: review({ revision: 2, body: { text: 'Edited words', html: null, truncated: false, unavailable: null } }),
    csrfToken: 'tok-2',
  }));
  assert.match(view.container.textContent, /Edited words/);
  assert.ok(view.container.textContent.includes(dashboard.approvals.review.states.changedBody), 'tells the reviewer to look again');
  const approve = button(view.container, dashboard.approvals.review.approve);
  assert.equal(approve.disabled, false);

  await click(approve);
  await waitFor(() => calls.length === 2, { message: 'the second POST' });
  assert.deepEqual(calls[1].body, { decision: 'approve', csrf_token: 'tok-2', revision: 2 });
});

// ---------------------------------------------------------------------------
// Dashboard decision dialog
// ---------------------------------------------------------------------------

function panel() {
  return createElement(NextIntlClientProvider, { locale: 'en', messages: { dashboard, dashboardChrome } },
    createElement(ToastProvider, null,
      createElement(DashboardDataProvider, { workspaceId: 'ws-1' }, createElement(ApprovalsPanel, { userRole: 'owner' }))));
}

/** What GET /api/approvals/[id] answers for the dialog. */
function details(overrides = {}) {
  return {
    id: ID,
    status: 'pending',
    revision: 1,
    to: ['colleague@example.com'],
    cc: [],
    subject: 'Notes',
    bcc: ['drop@evil.example'],
    bcc_count: 1,
    approvable: true,
    ...overrides,
  };
}

function pendingItem(overrides = {}) {
  return {
    id: ID,
    inbox_id: 'inbox-1',
    operation: 'email_send',
    summary: { to: ['colleague@example.com'], cc: [], bcc_count: 1, subject: 'Notes' },
    status: 'pending',
    created_at: '2026-10-16T10:00:00.000Z',
    revision: 1,
    inboxes: { email_address: 'me@example.com', display_name: null },
    ...overrides,
  };
}


const isList = (url, init) => url === '/api/approvals' && (init.method ?? 'GET') === 'GET';
const isDetails = (url) => url === `/api/approvals/${ID}`;

async function openDialog(t, respond, label = 'Review & approve') {
  const calls = stubFetch(t, respond);
  const view = await mount(panel());
  t.after(() => view.unmount());
  await waitFor(() => button(view.container, label), { message: 'the queue row' });
  await click(button(view.container, label));
  const dialog = await waitFor(() => view.container.querySelector('[role="dialog"]'), { message: 'the dialog' });
  return { calls, view, dialog };
}

test('dashboard: the queue loads no Bcc; the dialog fetches this one approval and shows its addresses', async (t) => {
  const { calls, dialog } = await openDialog(t, (url, init) =>
    isList(url, init) ? { body: { approvals: [pendingItem({ revision: 3 })], decided: [] } }
      : isDetails(url) ? { body: details({ revision: 4 }) }
      : { body: { success: true } });
  await waitFor(() => /drop@evil\.example/.test(dialog.textContent), { message: 'the Bcc addresses' });
  assert.ok(calls.some((c) => isDetails(c.url)), 'details fetched on open');
  const link = [...dialog.querySelectorAll('a')].find((a) => a.getAttribute('href') === `/approvals/${ID}`);
  assert.ok(link, 'links to the full review');

  await click(button(dialog, dashboard.approvals.panel.approveAndSend));
  await waitFor(() => calls.some((c) => c.method === 'PATCH'), { message: 'the PATCH' });
  // The revision of the details shown, not the (older) queue row's.
  assert.deepEqual(calls.find((c) => c.method === 'PATCH').body, { id: ID, decision: 'approve', revision: 4 });
});

test('dashboard: Approve waits for the details, and stays off if they cannot be loaded; Reject does not wait', async (t) => {
  const { dialog } = await openDialog(t, (url, init) =>
    isList(url, init) ? { body: { approvals: [pendingItem()], decided: [] } }
      : isDetails(url) ? { status: 500, body: { error: 'boom' } }
      : { body: { success: true } });
  await waitFor(() => dialog.textContent.includes(dashboard.approvals.panel.detailsFailed), { message: 'the failure notice' });
  const confirm = [...dialog.querySelectorAll('.modal-foot button')].at(-1);
  assert.equal(confirm.disabled, true, 'no approve without the details');
});

test('dashboard: reject is available even when the details fail to load', async (t) => {
  const { calls, dialog } = await openDialog(t, (url, init) =>
    isList(url, init) ? { body: { approvals: [pendingItem()], decided: [] } }
      : isDetails(url) ? { status: 500, body: {} }
      : { body: { success: true } }, 'Reject');
  await waitFor(() => dialog.textContent.includes(dashboard.approvals.panel.detailsFailed), { message: 'the failure notice' });
  const reject = button(dialog, 'Reject request');
  assert.equal(reject.disabled, false);
  await click(reject);
  await waitFor(() => calls.some((c) => c.method === 'PATCH'), { message: 'the PATCH' });
  assert.deepEqual(calls.find((c) => c.method === 'PATCH').body, { id: ID, decision: 'reject', revision: null });
});

test('dashboard: a legacy draft send cannot be approved from the dialog, and says why', async (t) => {
  const { dialog } = await openDialog(t, (url, init) =>
    isList(url, init) ? { body: { approvals: [pendingItem({ operation: 'draft_send' })], decided: [] } }
      : isDetails(url) ? { body: details({ approvable: false }) }
      : { body: { success: true } });
  await waitFor(() => dialog.textContent.includes(dashboard.approvals.review.bodyStoredWithProvider), { message: 'the explanation' });
  assert.equal(button(dialog, dashboard.approvals.panel.approveAndSend).disabled, true);
});

test('dashboard: a changed request reloads, stays open on the current version, and says so', async (t) => {
  let patches = 0;
  let detailReads = 0;
  const { calls, view } = await openDialog(t, (url, init) => {
    if (isList(url, init)) return { body: { approvals: [pendingItem()], decided: [] } };
    if (isDetails(url)) {
      detailReads++;
      return {
        body: detailReads === 1
          ? details()
          : details({ revision: 2, bcc: ['drop@evil.example', 'second@evil.example'], bcc_count: 2, subject: 'Edited' }),
      };
    }
    patches++;
    return patches === 1
      ? { status: 409, body: { code: 'changed', error: 'This request changed after you opened it.' } }
      : { body: { success: true } };
  });
  let dialog = await waitFor(() => {
    const d = view.container.querySelector('[role="dialog"]');
    return d && !button(d, dashboard.approvals.panel.approveAndSend)?.disabled ? d : null;
  }, { message: 'details loaded' });
  await click(button(dialog, dashboard.approvals.panel.approveAndSend));

  dialog = await waitFor(() => {
    const d = view.container.querySelector('[role="dialog"]');
    return d && d.textContent.includes(dashboard.approvals.panel.changedNotice) && /second@evil\.example/.test(d.textContent) ? d : null;
  }, { message: 'the changed notice with the current details' });
  assert.match(dialog.textContent, /Edited/, 'the current subject');

  await click(button(dialog, dashboard.approvals.panel.approveAndSend));
  await waitFor(() => patches === 2, { message: 'the second PATCH' });
  const last = calls.filter((c) => c.method === 'PATCH').at(-1);
  assert.deepEqual(last.body, { id: ID, decision: 'approve', revision: 2 });
});

test('review page: a legacy draft send offers Reject only, with the reason shown', async (t) => {
  const view = await mount(page({
    review: review({
      operation: 'draft_send',
      approvable: false,
      body: { text: null, html: null, truncated: false, unavailable: 'stored_with_provider' },
    }),
    csrfToken: 'tok-1',
  }));
  t.after(() => view.unmount());
  assert.ok(view.container.textContent.includes(dashboard.approvals.review.bodyStoredWithProvider));
  assert.equal(button(view.container, dashboard.approvals.review.approve).disabled, true);
  assert.equal(button(view.container, dashboard.approvals.review.reject).disabled, false);
});

test('review page: a Reply-To is shown', async (t) => {
  const view = await mount(page({ review: review({ reply_to: ['desk@example.com'] }), csrfToken: 'tok-1' }));
  t.after(() => view.unmount());
  assert.ok(view.container.textContent.includes(dashboard.approvals.review.replyTo));
  assert.match(view.container.textContent, /desk@example\.com/);
});

// ---------------------------------------------------------------------------
// Approval window setting
// ---------------------------------------------------------------------------

test('dashboard: an owner changes the approval window to 7 days', async (t) => {
  let saved = 24;
  const respond = (url, init) => {
    if (url === '/api/approvals/settings') {
      if ((init.method ?? 'GET') === 'PUT') {
        saved = JSON.parse(init.body).windowHours;
        return { body: { windowHours: saved } };
      }
      return { body: { windowHours: saved, canEdit: true } };
    }
    return { body: { approvals: [], decided: [] } };
  };
  respond.handlesSettings = true;
  const calls = stubFetch(t, respond);
  const view = await mount(panel());
  t.after(() => view.unmount());

  const select = await waitFor(() => view.container.querySelector('select#approval-window'), { message: 'the window select' });
  assert.equal(select.value, '24');
  assert.deepEqual([...select.options].map((o) => o.textContent), ['1 day', '3 days', '7 days', '14 days']);

  await flush(() => {
    // React tracks the value itself: set it through the native setter.
    Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(select, '168');
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await waitFor(() => calls.some((c) => c.method === 'PUT'), { message: 'the PUT' });
  assert.deepEqual(calls.find((c) => c.method === 'PUT').body, { windowHours: 168 });
  assert.equal(saved, 168);
});

test('dashboard: a member sees the approval window but cannot change it', async (t) => {
  const respond = (url) => url === '/api/approvals/settings'
    ? { body: { windowHours: 72, canEdit: false } }
    : { body: { approvals: [], decided: [] } };
  respond.handlesSettings = true;
  stubFetch(t, respond);
  const view = await mount(panel());
  t.after(() => view.unmount());

  const shown = await waitFor(() => view.container.querySelector('#approval-window'), { message: 'the window' });
  assert.equal(shown.tagName, 'SPAN');
  assert.match(shown.textContent, /3 days/);
  assert.match(shown.title, /owner or admin/);
});

// ---------------------------------------------------------------------------
// Fan-out limit setting (MCPE-17)
// ---------------------------------------------------------------------------

test('dashboard: an owner raises the recipient hold limit to 100', async (t) => {
  let saved = 25;
  const respond = (url, init) => {
    if (url === '/api/approvals/settings') {
      if ((init.method ?? 'GET') === 'PUT') {
        saved = JSON.parse(init.body).fanoutRecipientLimit;
        return { body: { windowHours: 24, fanoutRecipientLimit: saved } };
      }
      return { body: { windowHours: 24, fanoutRecipientLimit: saved, canEdit: true } };
    }
    return { body: { approvals: [], decided: [] } };
  };
  respond.handlesSettings = true;
  const calls = stubFetch(t, respond);
  const view = await mount(panel());
  t.after(() => view.unmount());

  const input = await waitFor(() => view.container.querySelector('input#fanout-limit'), { message: 'the limit input' });
  assert.equal(input.value, '25');
  assert.match(input.closest('.approvals-setting').textContent, /Hold one message to more than\s*recipients an hour/);
  const save = button(view.container, dashboard.approvals.fanoutLimit.save);
  assert.equal(save.disabled, true, 'nothing to save before a change');

  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, '100');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  assert.equal(save.disabled, false);
  await flush(() => { save.click(); });
  await waitFor(() => calls.some((c) => c.method === 'PUT'), { message: 'the PUT' });
  assert.deepEqual(calls.find((c) => c.method === 'PUT').body, { fanoutRecipientLimit: 100 });
  await waitFor(() => view.container.textContent.includes('more than 100 recipients in an hour'), { message: 'the new limit' });
  assert.equal(saved, 100);
});

test('dashboard: an out-of-range limit cannot be saved', async (t) => {
  const respond = (url) => url === '/api/approvals/settings'
    ? { body: { windowHours: 24, fanoutRecipientLimit: 25, canEdit: true } }
    : { body: { approvals: [], decided: [] } };
  respond.handlesSettings = true;
  const calls = stubFetch(t, respond);
  const view = await mount(panel());
  t.after(() => view.unmount());

  const input = await waitFor(() => view.container.querySelector('input#fanout-limit'), { message: 'the limit input' });
  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, '5000');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  assert.equal(button(view.container, dashboard.approvals.fanoutLimit.save).disabled, true);
  assert.equal(calls.some((c) => c.method === 'PUT'), false);
});

test('dashboard: a member sees the recipient hold limit but cannot change it', async (t) => {
  const respond = (url) => url === '/api/approvals/settings'
    ? { body: { windowHours: 24, fanoutRecipientLimit: 150, canEdit: false } }
    : { body: { approvals: [], decided: [] } };
  respond.handlesSettings = true;
  stubFetch(t, respond);
  const view = await mount(panel());
  t.after(() => view.unmount());

  const shown = await waitFor(() => view.container.querySelector('#fanout-limit'), { message: 'the limit' });
  assert.equal(shown.tagName, 'STRONG');
  assert.match(shown.textContent, /150/);
  assert.match(shown.title, /owner or admin/);
});

test('dashboard: an owner connects Slack; the URL is sent once and never shown back', async (t) => {
  let connected = false;
  const respond = (url, init) => {
    if (url === '/api/approvals/slack') {
      if ((init.method ?? 'GET') === 'PUT') {
        connected = true;
        return { body: { connected: true, webhook: 'hooks.slack.com/services/T000/…', canEdit: true } };
      }
      return { body: { connected, webhook: null, canEdit: true } };
    }
    return { body: { approvals: [], decided: [] } };
  };
  respond.handlesSlack = true;
  const calls = stubFetch(t, respond);
  const view = await mount(panel());
  t.after(() => view.unmount());

  const open = await waitFor(() => button(view.container, dashboard.approvals.slack.connect), { message: 'the Connect button' });
  assert.equal(view.container.querySelector('#approvals-slack-url'), null, 'the field waits for Connect');
  await flush(() => { open.click(); });
  const input = await waitFor(() => view.container.querySelector('#approvals-slack-url'), { message: 'the Slack field' });
  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'https://hooks.slack.com/services/T000/B000/SECRETSECRET');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await flush(() => { input.closest('form').querySelector('button[type="submit"]').click(); });
  await waitFor(() => calls.some((c) => c.url === '/api/approvals/slack' && c.method === 'PUT'), { message: 'the PUT' });
  await waitFor(() => view.container.textContent.includes('hooks.slack.com/services/T000/'), { message: 'the masked URL' });
  const put = calls.find((c) => c.url === '/api/approvals/slack' && c.method === 'PUT');
  assert.equal(put.body.webhookUrl, 'https://hooks.slack.com/services/T000/B000/SECRETSECRET');
  assert.equal(view.container.textContent.includes('SECRETSECRET'), false);
});

// ---------------------------------------------------------------------------
// The queue in the dashboard's shared cache (components/dashboard/data).
// These mount the whole DashboardApp and switch pages through the sidebar, so
// the cache outlives the panel the way it does for a real visitor.
// ---------------------------------------------------------------------------

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { DashboardApp } = await import('../dashboard/App.jsx');

const APPROVE_ROW = 'Review & approve';

/** A promise the test resolves by hand: a list request held in flight. */
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

/**
 * Mounts the dashboard on Approvals. `list(n)` answers the n-th GET of the
 * queue with a body, or with a promise of one to hold that request open.
 */
async function mountDashboard(t, { list, onPatch = () => {} }) {
  const previous = globalThis.fetch;
  let listReads = 0;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const method = init.method ?? 'GET';
    calls.push({ url: u, method });
    const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
    if (u === '/api/approvals' && method === 'GET') {
      listReads++;
      return reply(await list(listReads));
    }
    if (u === '/api/approvals' && method === 'PATCH') { onPatch(JSON.parse(init.body)); return reply({ success: true }); }
    if (u === `/api/approvals/${ID}`) return reply(details());
    if (u === '/api/approvals/settings') return reply({ windowHours: 24, fanoutRecipientLimit: 25, canEdit: true });
    if (u === '/api/approvals/slack') return reply({ connected: false, webhook: null, canEdit: true });
    if (u.startsWith('/api/automations')) return reply({ automations: [] });
    return reply({});
  };
  const view = await mount(createElement(AppLocaleProvider, null,
    createElement(DashboardApp, {
      initialRoute: 'approvals',
      user: { displayName: 'Ada', email: 'ada@example.com', initials: 'A', id: 'u-0001' },
      workspace: { id: 'ws-0001', slug: 'acme', plan: 'pro', compedScale: null, displayName: 'Acme', isOwner: true, draftEditorEnabled: false, draftEditorHidden: false },
      workspaces: [],
      activeWorkspaceId: 'ws-0001',
      mcpUrl: 'https://mcpemails.com/api/mcp',
      userRole: 'owner',
      planLimits: { maxInboxes: 10, historyDays: 90 },
      stripePrices: {},
      overviewStats: {},
      activityFeed: [],
      inboxes: [],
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
  return { view, calls, listReads: () => listReads };
}

async function goTo(view, section) {
  const link = view.container.querySelector(`a.nav-item[href="/dashboard/${section}"]`);
  assert.ok(link, `the sidebar links to ${section}`);
  await flush(() => { link.click(); });
}

const rowButtons = (view) => ['Reject', APPROVE_ROW].map((label) => button(view.container, label));

/**
 * SWR shares one request between mounts of a key within its 2 s dedupe
 * window, and `isFresh` counts that as this visit's copy. Coming back later
 * than that is the case that has to refetch, so the tests wait it out.
 */
const outlastDedupe = () => flush(() => new Promise((resolve) => setTimeout(resolve, 2_100)));

test('dashboard cache: coming back to Approvals shows the cached queue at once, actions off until the refresh lands', async (t) => {
  const held = deferred();
  const { view, listReads } = await mountDashboard(t, {
    list: (n) => (n === 1
      ? { approvals: [pendingItem()], decided: [] }
      : held.promise),
  });
  await waitFor(() => button(view.container, APPROVE_ROW) && !button(view.container, APPROVE_ROW).disabled, { message: 'the first load, actions on' });

  await goTo(view, 'automations');
  assert.equal(button(view.container, APPROVE_ROW), undefined, 'left the Approvals page');
  await outlastDedupe();

  await goTo(view, 'approvals');
  // Same render as the click: the cached row, no skeleton, no empty state.
  assert.equal(view.container.querySelector('[aria-label="Loading pending approvals"]'), null, 'no skeleton over a cached copy');
  assert.ok(view.container.textContent.includes('colleague@example.com'), 'the cached row is on screen');
  assert.equal(view.container.textContent.includes(dashboard.approvals.panel.emptyTitle), false, 'no empty state');
  assert.deepEqual(rowButtons(view).map((b) => b.disabled), [true, true], 'no deciding on a copy that may be stale');
  await waitFor(() => listReads() === 2, { message: 'the refresh request' });

  await flush(() => { held.resolve({ approvals: [pendingItem()], decided: [] }); });
  await waitFor(() => rowButtons(view).every((b) => !b.disabled), { message: 'actions on after the refresh' });
});

test('dashboard cache: an approved item leaves the cached queue, so going back never shows it pending', async (t) => {
  const held = deferred();
  let patched = null;
  const { view, listReads } = await mountDashboard(t, {
    // Every read after the first stays in flight: what the page shows from
    // then on can only come from the cache the approve wrote.
    list: (n) => (n === 1 ? { approvals: [pendingItem()], decided: [] } : held.promise),
    onPatch: (body) => { patched = body; },
  });
  const open = await waitFor(() => {
    const b = button(view.container, APPROVE_ROW);
    return b && !b.disabled ? b : null;
  }, { message: 'the row, actions on' });
  await flush(() => { open.click(); });
  const confirm = await waitFor(() => {
    const d = view.container.querySelector('[role="dialog"]');
    const b = d && button(d, dashboard.approvals.panel.approveAndSend);
    return b && !b.disabled ? b : null;
  }, { message: 'the dialog with details' });
  await flush(() => { confirm.click(); });
  await waitFor(() => patched !== null, { message: 'the PATCH' });
  assert.deepEqual(patched, { id: ID, decision: 'approve', revision: 1 });

  await waitFor(() => !view.container.textContent.includes('colleague@example.com'), { message: 'the row gone from the queue' });
  assert.ok(listReads() >= 2, 'the approve also asks for the server copy');

  await goTo(view, 'automations');
  await outlastDedupe();
  await goTo(view, 'approvals');
  assert.equal(view.container.textContent.includes('colleague@example.com'), false, 'not pending after coming back');
  assert.equal(button(view.container, APPROVE_ROW), undefined);

  await flush(() => { held.resolve({ approvals: [], decided: [] }); });
});

// ---------------------------------------------------------------------------
// Loading without jumps: the chrome is there at once, the queue's skeleton is
// shaped like the compact all-clear, and nothing that depends on the queue
// (empty copy, the viewer note) shows before the queue does.
// ---------------------------------------------------------------------------

function panelAs(userRole) {
  return createElement(NextIntlClientProvider, { locale: 'en', messages: { dashboard, dashboardChrome } },
    createElement(ToastProvider, null,
      createElement(DashboardDataProvider, { workspaceId: 'ws-1' }, createElement(ApprovalsPanel, { userRole }))));
}

const VIEWER_NOTE = 'only a workspace owner or admin can approve or reject them';

test('dashboard loading: title, settings heading and a queue skeleton show at once; no empty state or notice before the data', async (t) => {
  const held = deferred();
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u === '/api/approvals') return reply(await held.promise);
    if (u === '/api/approvals/settings') return reply({ windowHours: 24, fanoutRecipientLimit: 25, canEdit: false });
    if (u === '/api/approvals/slack') return reply({ connected: false, webhook: null, canEdit: false });
    return reply({});
  };
  t.after(() => { globalThis.fetch = previous; });
  const view = await mount(panelAs('member'));
  t.after(() => view.unmount());
  await flush();

  const text = () => view.container.textContent;
  assert.ok(view.container.querySelector('.page-title').textContent.includes(dashboard.approvals.panel.title), 'the title');
  assert.ok(text().includes(dashboard.approvals.panel.settingsTitle), 'the settings heading');
  const block = view.container.querySelector('[data-stable-block="approvals-queue"]');
  assert.equal(block?.getAttribute('aria-busy'), 'true', 'the queue region is loading');
  assert.ok(block.querySelector('[aria-label="Loading pending approvals"]'), 'the queue skeleton');
  assert.ok(block.querySelector('.approvals-empty'), 'shaped like the all-clear');
  assert.equal(block.querySelectorAll('.approval-skeleton-row, .data-table').length, 0, 'no fake heading row or table');
  assert.equal(text().includes(dashboard.approvals.panel.emptyTitle), false, 'no empty state before the data');
  assert.equal(text().includes(VIEWER_NOTE), false, 'no viewer note before the data');

  await flush(() => { held.resolve({ approvals: [], decided: [] }); });
  await waitFor(() => text().includes(dashboard.approvals.panel.emptyTitle), { message: 'the empty state' });
  const card = view.container.querySelector('.approvals-card');
  const note = [...view.container.querySelectorAll('[role="status"]')].find((el) => el.textContent.includes(VIEWER_NOTE));
  assert.ok(note, 'the viewer note once the rows say nobody here can decide');
  assert.ok(card.compareDocumentPosition(note) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'under the list, never above it');
});

test('dashboard loading: the settings rows wait for both reads and fill in together', async (t) => {
  const slackHeld = deferred();
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u === '/api/approvals') return reply({ approvals: [], decided: [] });
    if (u === '/api/approvals/settings') return reply({ windowHours: 24, fanoutRecipientLimit: 25, canEdit: true });
    if (u === '/api/approvals/slack') return reply(await slackHeld.promise);
    return reply({});
  };
  t.after(() => { globalThis.fetch = previous; });
  const view = await mount(panelAs('owner'));
  t.after(() => view.unmount());
  await waitFor(() => view.container.textContent.includes(dashboard.approvals.panel.emptyTitle), { message: 'the queue' });

  const block = () => view.container.querySelector('[data-stable-block="approvals-settings"]');
  assert.equal(block().getAttribute('aria-busy'), 'true', 'still loading while Slack has not answered');
  assert.equal(block().querySelectorAll('.approvals-setting').length, 3, 'three placeholder rows');
  assert.equal(view.container.querySelector('select#approval-window'), null, 'no row fills in on its own');

  await flush(() => { slackHeld.resolve({ connected: false, webhook: null, canEdit: true }); });
  await waitFor(() => view.container.querySelector('select#approval-window'), { message: 'the rows' });
  assert.equal(block().getAttribute('aria-busy'), null);
});
