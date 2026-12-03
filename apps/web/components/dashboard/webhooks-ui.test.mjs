// ---------------------------------------------------------------------------
// The Webhooks panel on the API keys page: create (secret shown once), send a
// test, read the delivery log, re-enable a failing endpoint, delete, and what
// a member or a Free workspace is offered.
//
// Run with: npm run test:webhooks-ui
//
// Renders the REAL DashboardApp (real en messages) on the keys route. `fetch`
// is stubbed per URL and recorded.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
// The upgrade prompt renders a next/link. jsdom has no IntersectionObserver or
// `self`, which next/link needs to decide on prefetching (same shim as
// inbox-cap-offer-ui.test.mjs); an observer that never fires prefetches nothing.
globalThis.self ??= globalThis.window;
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { DashboardApp } = await import('./App.jsx');
const en = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default;
const W = en.webhooks;

const WS = 'ws-0001';
const SECRET = `whsec_${'ab'.repeat(32)}`;

function endpoint(id, extra = {}) {
  return {
    id, url: `https://hooks.example.com/${id}`, secretPrefix: 'whsec_abcdef', inboxIds: null, events: ['message.received'],
    payloadMode: 'ids', createdBy: 'u-me', createdAt: '2026-10-20T00:00:00.000Z', disabledAt: null, disabledReason: null,
    consecutiveFailures: 0, lastSuccessAt: null, ...extra,
  };
}

async function render(t, { list, userRole = 'owner', routes = {}, listPending = false }) {
  const requests = [];
  // Set `stub.listPending` to make later list GETs never answer.
  const stub = { listPending };
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const method = init.method ?? 'GET';
    requests.push({ url: u, method, body: init.body ? JSON.parse(init.body) : null });
    const handler = routes[`${method} ${u}`];
    if (handler) {
      const [status, body] = handler(init);
      return { ok: status < 400, status, json: async () => body };
    }
    if (method === 'GET' && u === '/api/webhook-endpoints') {
      if (stub.listPending) return new Promise(() => {});
      return { ok: true, status: 200, json: async () => list };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const view = await mount(createElement(AppLocaleProvider, null,
    createElement(DashboardApp, {
      initialRoute: 'keys',
      user: { displayName: 'Me', email: 'me@acme.test', initials: 'M', id: 'u-me' },
      workspace: { id: WS, slug: 'acme', plan: list.plan ?? 'solo', compedScale: null, displayName: 'Acme', isOwner: userRole === 'owner' },
      workspaces: [],
      activeWorkspaceId: WS,
      mcpUrl: 'https://mcpemails.com/api/mcp',
      userRole,
      planLimits: { inboxes: 10, members: 1 },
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
    globalThis.fetch = previousFetch;
  });
  await waitFor(() => view.container.querySelector('[data-testid="webhooks-panel"]') && requests.some((r) => r.url === '/api/webhook-endpoints'), { message: 'panel loaded' });
  await flush();
  return { ...view, requests, stub };
}

const navLink = (view, section) =>
  view.container.querySelector(`nav a[href="${section === 'overview' ? '/dashboard' : `/dashboard/${section}`}"]`);
const panel = (view) => view.container.querySelector('[data-testid="webhooks-panel"]');
const button = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === text) ?? null;
const buttonTexts = (root) => [...root.querySelectorAll('button')].map((b) => b.textContent.trim()).filter(Boolean);

function setInput(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

const PRO = (endpoints = []) => ({ endpoints, webhooksEnabled: true, plan: 'solo', canManage: true, maxEndpoints: 10 });

test('an owner on Pro creates a webhook and sees the secret once', async (t) => {
  const view = await render(t, {
    list: PRO(),
    routes: { 'POST /api/webhook-endpoints': () => [201, { ...endpoint('ep-new'), secret: SECRET }] },
  });
  assert.ok(panel(view).textContent.includes(W.empty));
  await flush(async () => { button(panel(view), W.add).click(); });
  setInput(view.container.querySelector('#webhook-url'), 'https://hooks.example.com/ep-new');
  await flush();
  await flush(async () => { button(panel(view), W.create).click(); });
  await waitFor(() => view.container.querySelector('[data-testid="webhook-secret"]'), { message: 'secret dialog' });

  const post = view.requests.find((r) => r.method === 'POST' && r.url === '/api/webhook-endpoints');
  assert.deepEqual(post.body, { url: 'https://hooks.example.com/ep-new', payloadMode: 'ids', inboxIds: null });
  assert.equal(view.container.querySelector('[data-testid="webhook-secret"]').textContent, SECRET);
  assert.ok(view.container.querySelector('[data-testid="webhook-row-ep-new"]'), 'the new row is listed');

  await flush(async () => { button(view.container.querySelector('[data-testid="webhook-secret-dialog"]'), W.done).click(); });
  assert.equal(view.container.querySelectorAll('[data-testid="webhook-secret-dialog"]').length, 0);
  assert.equal(view.container.textContent.includes(SECRET), false, 'the secret is gone after Done');
});

test('a refused URL shows the reason in one line and creates nothing', async (t) => {
  const view = await render(t, {
    list: PRO(),
    routes: { 'POST /api/webhook-endpoints': () => [400, { error: 'x', error_code: 'host_not_allowed' }] },
  });
  await flush(async () => { button(panel(view), W.add).click(); });
  setInput(view.container.querySelector('#webhook-url'), 'https://10.0.0.1/x');
  await flush();
  await flush(async () => { button(panel(view), W.create).click(); });
  const error = await waitFor(() => view.container.querySelector('[data-testid="webhook-form-error"]'), { message: 'form error' });
  assert.equal(error.textContent, W.errors.host_not_allowed);
  assert.equal(view.container.querySelectorAll('[data-testid="webhook-secret-dialog"]').length, 0);
});

test('send test reports the receiver\'s answer; the delivery log opens', async (t) => {
  const view = await render(t, {
    list: PRO([endpoint('ep-1')]),
    routes: {
      'POST /api/webhook-endpoints/ep-1/test': () => [200, { ok: true, status: 204, errorCode: null }],
      'GET /api/webhook-endpoints/ep-1/deliveries': () => [200, {
        deliveries: [{ id: 'd1', eventId: 'evt_1', eventType: 'ping', status: 'delivered', responseCode: 204, attempt: 1, createdAt: '2026-10-24T10:00:00.000Z', lastAttemptAt: '2026-10-24T10:00:00.000Z' }],
      }],
    },
  });
  const row = view.container.querySelector('[data-testid="webhook-row-ep-1"]');
  await flush(async () => { button(row, W.test).click(); });
  const note = await waitFor(() => row.querySelector('[data-testid="webhook-note"]'), { message: 'test note' });
  assert.equal(note.textContent, W.testOk.replace('{status}', '204'));

  await flush(async () => { button(row, W.deliveries).click(); });
  const log = await waitFor(() => view.container.querySelector('[data-testid="webhook-log"]'), { message: 'log' });
  assert.ok(log.textContent.includes('ping'));
  assert.ok(log.textContent.includes(`${W.resultDelivered} (HTTP 204)`));
});

test('a failing endpoint can be turned back on', async (t) => {
  const view = await render(t, {
    list: PRO([endpoint('ep-f', { disabledAt: '2026-10-24T00:00:00.000Z', disabledReason: 'failing' })]),
    routes: { 'PATCH /api/webhook-endpoints/ep-f': () => [200, endpoint('ep-f')] },
  });
  const row = () => view.container.querySelector('[data-testid="webhook-row-ep-f"]');
  assert.ok(row().textContent.includes(W.statusFailing));
  await flush(async () => { button(row(), W.turnOn).click(); });
  await waitFor(() => row().textContent.includes(W.statusActive), { message: 'active again' });
  const patch = view.requests.find((r) => r.method === 'PATCH');
  assert.deepEqual(patch.body, { enabled: true });
});

test('delete asks once more, then removes the row', async (t) => {
  const view = await render(t, {
    list: PRO([endpoint('ep-d')]),
    routes: { 'DELETE /api/webhook-endpoints/ep-d': () => [200, { deleted: true }] },
  });
  const row = view.container.querySelector('[data-testid="webhook-row-ep-d"]');
  await flush(async () => { button(row, W.delete).click(); });
  assert.ok(row.querySelector('[data-testid="webhook-delete-confirm"]'));
  assert.equal(view.requests.some((r) => r.method === 'DELETE'), false, 'the first click only asks');
  await flush(async () => { button(row.querySelector('[data-testid="webhook-delete-confirm"]'), W.delete).click(); });
  await waitFor(() => view.container.querySelectorAll('[data-testid="webhook-row-ep-d"]').length === 0, { message: 'row removed' });
});

test('a member sees the list and the log, and no button that changes anything', async (t) => {
  const view = await render(t, { userRole: 'member', list: { ...PRO([endpoint('ep-1')]), canManage: false } });
  const texts = buttonTexts(panel(view));
  assert.ok(texts.includes(W.deliveries));
  for (const text of [W.add, W.test, W.delete, W.turnOff, W.turnOn]) assert.equal(texts.includes(text), false, text);
  assert.ok(panel(view).textContent.includes(W.readOnly));
});

test('a Free workspace gets the upgrade prompt with the display name, never the plan id', async (t) => {
  const view = await render(t, {
    list: { endpoints: [endpoint('ep-old')], webhooksEnabled: false, plan: 'free', canManage: true, maxEndpoints: 10 },
  });
  const prompt = view.container.querySelector('[data-testid="webhooks-upgrade"]');
  assert.ok(prompt);
  assert.ok(prompt.textContent.includes(W.upgradeBody.replace('{plan}', 'Free')));
  assert.ok(prompt.textContent.includes(W.pausedNote));
  const texts = buttonTexts(panel(view));
  assert.equal(texts.includes(W.add), false);
  assert.equal(texts.includes(W.test), false);
  assert.ok(texts.includes(W.delete), 'a paused endpoint can still be deleted');
  assert.ok(view.container.querySelector('[data-testid="webhook-row-ep-old"]').textContent.includes(W.statusPaused));
});

test('when webhooks cover more inboxes than the watcher takes, the panel says how many are left out', async (t) => {
  const view = await render(t, { list: { ...PRO([endpoint('ep-1')]), maxWatchedInboxes: 25, coveredInboxes: 27 } });
  const note = view.container.querySelector('[data-testid="webhooks-inbox-cap"]');
  assert.ok(note);
  assert.ok(note.textContent.includes('25'));
  assert.ok(note.textContent.includes('2 inboxes'));
  const under = await render(t, { list: { ...PRO([endpoint('ep-2')]), maxWatchedInboxes: 25, coveredInboxes: 3 } });
  assert.equal(under.container.querySelectorAll('[data-testid="webhooks-inbox-cap"]').length, 0);
});

test('a Personal workspace prompt names the plan by its display name and never prints an internal id', async (t) => {
  const view = await render(t, { list: { endpoints: [], webhooksEnabled: false, plan: 'personal', canManage: true, maxEndpoints: 10 } });
  const prompt = view.container.querySelector('[data-testid="webhooks-upgrade"]');
  assert.ok(prompt.textContent.includes('Personal'));
  assert.equal(/\bsolo\b/.test(panel(view).textContent), false);
});

test('the first load shows a placeholder, never the empty line, until the list arrives', async (t) => {
  const view = await render(t, { list: PRO([]), listPending: true });
  const p = panel(view);
  assert.ok(p, 'panel rendered');
  assert.ok(p.querySelector('[data-testid="webhooks-loading"]'), 'placeholder while loading');
  assert.equal(p.textContent.includes(W.empty), false, 'no empty line before the data says so');
  assert.equal(button(p, W.add), null);
});

test('while loading, the card header is final: title, subtitle, and the Add button\'s place held invisibly', async (t) => {
  const view = await render(t, { list: PRO([]), listPending: true });
  const p = panel(view);
  const header = p.querySelector('.card-h');
  assert.ok(header.querySelector('.title').textContent.includes(W.title), 'the title');
  assert.ok(header.querySelector('.sub').textContent.includes(W.sub), 'the subtitle');
  const reserve = header.querySelector('[data-testid="webhooks-add-reserve"]');
  assert.ok(reserve, 'the Add button\'s place is held');
  assert.equal(reserve.tagName, 'SPAN', 'not a button: nothing to click or tab to');
  assert.equal(reserve.getAttribute('aria-hidden'), 'true');
  const block = p.querySelector('[data-stable-block="webhooks-list"]');
  assert.equal(block?.getAttribute('aria-busy'), 'true', 'only the list region is loading');
  for (const id of ['webhooks-upgrade', 'webhooks-inbox-cap', 'webhooks-table', 'webhooks-load-error']) {
    assert.equal(p.querySelectorAll(`[data-testid="${id}"]`).length, 0, `no ${id} before the data`);
  }
});

test('once loaded, the reserved place gives way: the real Add button for an owner, nothing for a member', async (t) => {
  const owner = await render(t, { list: PRO([]) });
  await waitFor(() => button(panel(owner), W.add), { message: 'the Add button' });
  assert.equal(panel(owner).querySelectorAll('[data-testid="webhooks-add-reserve"]').length, 0);
  assert.ok(panel(owner).textContent.includes(W.empty), 'the empty line once the data says so');

  const member = await render(t, { userRole: 'member', list: { ...PRO([]), canManage: false } });
  assert.equal(button(panel(member), W.add), null);
  assert.equal(panel(member).querySelectorAll('[data-testid="webhooks-add-reserve"]').length, 0);
});

test('coming back to the page shows the last list at once while it refreshes in the background', async (t) => {
  const view = await render(t, { list: PRO([endpoint('ep-1')]) });
  assert.ok(view.container.querySelector('[data-testid="webhook-row-ep-1"]'));

  // Leave for the Overview through the sidebar, inside the same dashboard.
  await flush(async () => { navLink(view, 'overview').click(); });
  assert.equal(panel(view), null, 'the keys page is gone');

  // Past the cache's two-second dedupe window, so coming back really refetches.
  await new Promise((resolve) => { setTimeout(resolve, 2_100); });
  // The refresh never answers from here on: anything on screen came from the cache.
  view.stub.listPending = true;
  const before = view.requests.filter((r) => r.method === 'GET' && r.url === '/api/webhook-endpoints').length;
  await flush(async () => { navLink(view, 'keys').click(); });
  assert.ok(panel(view), 'back on the keys page');
  assert.ok(view.container.querySelector('[data-testid="webhook-row-ep-1"]'), 'the cached row shows without waiting');
  assert.ok(button(panel(view), W.add), 'the add button shows without waiting');
  assert.equal(panel(view).querySelectorAll('[data-testid="webhooks-loading"]').length, 0, 'no placeholder over cached data');
  await waitFor(() => view.requests.filter((r) => r.method === 'GET' && r.url === '/api/webhook-endpoints').length > before, { message: 'it still refetches' });
});

test('a new webhook is still listed after leaving the page and coming back', async (t) => {
  const view = await render(t, {
    list: PRO(),
    routes: { 'POST /api/webhook-endpoints': () => [201, { ...endpoint('ep-new'), secret: SECRET }] },
  });
  await flush(async () => { button(panel(view), W.add).click(); });
  setInput(view.container.querySelector('#webhook-url'), 'https://hooks.example.com/ep-new');
  await flush();
  await flush(async () => { button(panel(view), W.create).click(); });
  await waitFor(() => view.container.querySelector('[data-testid="webhook-secret"]'), { message: 'secret dialog' });
  await flush(async () => { button(view.container.querySelector('[data-testid="webhook-secret-dialog"]'), W.done).click(); });

  view.stub.listPending = true;
  await flush(async () => { navLink(view, 'overview').click(); });
  await flush(async () => { navLink(view, 'keys').click(); });
  assert.ok(view.container.querySelector('[data-testid="webhook-row-ep-new"]'), 'the write-through kept the new row');
  assert.equal(view.container.textContent.includes(SECRET), false, 'the secret never goes into the cache');
});
