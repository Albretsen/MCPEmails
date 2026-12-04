// ---------------------------------------------------------------------------
// Overview > "Welcome to <workspace>" checklist (MCPE-7): the WIRING.
//
// Run with: npm run test:welcome-checklist-ui
//
// lib/onboarding/welcome-checklist.test.ts proves the rules and
// app/api/onboarding/welcome/route.test.ts the route. This renders the real
// WelcomeChecklist in the real AppLocaleProvider with English messages, stubs
// only `fetch`, and checks what reaches the screen:
//   - nothing (and no request) for the owner; nothing when not eligible, for
//     another workspace, or when everything was done before the page loaded;
//   - step 1 lists company mailboxes, never the person's own, at their access;
//   - "Got it" and "I only need the shared mailboxes" tick their steps and
//     save; the next step opens;
//   - step 3 offers Claude and ChatGPT, opens the per-client guide, and ticks
//     by itself when the polled route reports the first call;
//   - "For the workspace" before connecting is applied to the new mailbox;
//   - a viewer has no mailbox step and a read-only badge;
//   - Dismiss hides it and saves;
//   - with the facts the dashboard page read on the server (`initialFacts`)
//     the card is in the server HTML (the first paint) and the mount makes no
//     request; a dismissed or ineligible person gets no card and no request;
//   - every locale has every key, without '<' or an em dash.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { WelcomeChecklist } = await import('./WelcomeChecklist.jsx');
const en = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default;
const W = en.welcome;

const ME = 'user-new';
const SHARED = { id: 'ib-shared', address: 'info@example.com', ownerUserId: 'user-boss', visibility: 'company', status: 'active' };
const MINE_COMPANY = { id: 'ib-mine-co', address: 'me-team@example.com', ownerUserId: ME, visibility: 'company', status: 'active' };

function facts(patch = {}) {
  return {
    eligible: true,
    workspaceId: 'ws-team',
    workspaceName: 'Acme',
    role: 'member',
    flags: {},
    aiConnected: false,
    firstCallAt: null,
    ...patch,
  };
}

/** `reply(url, init)` answers GET /api/onboarding/welcome; everything is recorded. */
function stubFetch(t, reply) {
  const requests = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    requests.push({ url: String(url), method, body: init.body ? JSON.parse(init.body) : null });
    if (String(url) === '/api/onboarding/welcome' && method === 'GET') {
      return { ok: true, status: 200, json: async () => reply() };
    }
    if (String(url) === '/api/onboarding/welcome') return { ok: true, status: 200, json: async () => ({ ok: true }) };
    const vis = /^\/api\/inboxes\/([^/]+)\/visibility$/.exec(String(url));
    if (vis) return { ok: true, status: 200, json: async () => ({ visibility: JSON.parse(init.body).visibility }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  t.after(() => { globalThis.fetch = previous; });
  return requests;
}

function props(patch = {}) {
  return {
    workspaceId: 'ws-team',
    workspaceName: 'Acme',
    userRole: 'member',
    currentUserId: ME,
    inboxes: [SHARED],
    mcpUrl: 'https://mcp.example/mcp',
    ...patch,
  };
}

async function render(t, p = {}) {
  const view = await mount(createElement(AppLocaleProvider, null, createElement(WelcomeChecklist, props(p))));
  t.after(() => view.unmount());
  return view;
}

const card = (view) => view.container.querySelector('[data-welcome-checklist]');
const step = (view, id) => view.container.querySelector(`[data-step="${id}"]`);
const stepIds = (view) => [...view.container.querySelectorAll('[data-step]')].map((n) => n.getAttribute('data-step'));
const buttonByText = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const posts = (requests) => requests.filter((r) => r.method === 'POST').map((r) => r.body?.action);

test('every locale has every welcome key, without < or an em dash', async () => {
  const want = Object.keys(W).sort();
  for (const locale of ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'zh']) {
    const messages = (await import(`../../messages/${locale}/dashboard.json`, { with: { type: 'json' } })).default;
    assert.deepEqual(Object.keys(messages.welcome ?? {}).sort(), want, `${locale} has the same keys`);
    const text = JSON.stringify(messages.welcome);
    assert.equal(text.includes('<'), false, `${locale}: no literal <`);
    assert.equal(text.includes('—'), false, `${locale}: no em dash`);
    assert.equal(/MCP Emails|mcpemails(?!\.)/.test(text), false, `${locale}: MCPEmails, one word`);
    for (const key of ['title', 'accessDescSend', 'mailboxWorkspaceDesc', 'aiDesc']) {
      assert.equal(messages.welcome[key].includes('{workspace}'), true, `${locale}.${key} names the workspace`);
    }
  }
});

test('the owner sees nothing and nothing is fetched', async (t) => {
  const requests = stubFetch(t, () => facts());
  const view = await render(t, { userRole: 'owner' });
  await flush();
  assert.equal(requests.length, 0);
  assert.equal(!!card(view), false);
});

test('not eligible, or eligible for another workspace: nothing', async (t) => {
  let body = { eligible: false };
  const requests = stubFetch(t, () => body);
  const a = await render(t);
  await waitFor(() => requests.length > 0, { message: 'route called' });
  await flush();
  assert.equal(!!card(a), false);

  body = facts({ workspaceId: 'ws-other' });
  const b = await render(t);
  await waitFor(() => requests.length > 1, { message: 'route called again' });
  await flush();
  assert.equal(!!card(b), false);
});

test('everything already done when the page loads: nothing', async (t) => {
  const requests = stubFetch(t, () => facts({ flags: { accessSeen: true }, aiConnected: true, firstCallAt: '2026-12-01T10:00:00Z' }));
  const view = await render(t, { inboxes: [SHARED, MINE_COMPANY] });
  await waitFor(() => requests.length > 0, { message: 'route called' });
  await flush();
  assert.equal(!!card(view), false);
});

test('a member who already owns a mailbox here: shared mailboxes, then connect an app', async (t) => {
  const requests = stubFetch(t, () => facts());
  const visible = [];
  const view = await render(t, { inboxes: [SHARED, MINE_COMPANY], onVisibleChange: (v) => visible.push(v) });
  await waitFor(() => card(view), { message: 'card shown' });
  assert.equal(visible.at(-1), true, 'tells the page it is on screen');
  assert.equal(view.container.textContent.includes('Welcome to Acme'), true);
  assert.deepEqual(stepIds(view), ['access', 'mailbox', 'ai']);
  // Step 2 counts as done from the start: the member owns a mailbox here.
  assert.equal(view.container.querySelector('[data-welcome-progress]').textContent, '1 of 3 done');

  // Step 1: shared mailboxes only, at the member's access. Their own
  // company-wide mailbox is theirs (step 2), so it is not listed as shared.
  const shared = [...view.container.querySelectorAll('[data-shared-mailboxes] li')].map((n) => n.textContent);
  assert.equal(shared.length, 1);
  assert.equal(shared[0].startsWith('info@example.com'), true);
  assert.equal(shared[0].includes(en.members.access.canSend), true);

  await flush(() => buttonByText(step(view, 'access'), W.accessGotIt).click());
  assert.equal(step(view, 'access').getAttribute('data-done'), 'true');
  assert.deepEqual(posts(requests), ['access_seen']);

  // Step 2 is already done: the member owns a mailbox here.
  assert.equal(step(view, 'mailbox').getAttribute('data-done'), 'true');

  // Step 3 is open: Claude and ChatGPT first, more on request.
  const tiles = () => [...view.container.querySelectorAll('[data-welcome-client]')].map((n) => n.getAttribute('data-welcome-client'));
  assert.deepEqual(tiles(), ['claude', 'chatgpt']);
  await flush(() => buttonByText(step(view, 'ai'), W.aiOtherApps).click());
  assert.equal(tiles().length > 2, true);
  await flush(() => view.container.querySelector('[data-welcome-client="claude"]').click());
  const dialog = view.container.querySelector('[role="dialog"]');
  assert.equal(!!dialog, true, 'the per-client guide opens');
  assert.equal(dialog.textContent.includes('https://mcp.example/mcp'), true);
  assert.equal(step(view, 'ai').querySelector('[data-ai-status]').getAttribute('data-ai-status'), 'connect');
});

test('skipping the own mailbox saves and ticks the step', async (t) => {
  const requests = stubFetch(t, () => facts({ flags: { accessSeen: true } }));
  const view = await render(t);
  await waitFor(() => card(view), { message: 'card shown' });
  assert.equal(step(view, 'mailbox').getAttribute('data-state'), 'todo');
  await flush(() => view.container.querySelector('[data-skip-mailbox]').click());
  assert.equal(step(view, 'mailbox').getAttribute('data-state'), 'skipped');
  assert.equal(step(view, 'mailbox').getAttribute('data-done'), 'true');
  assert.deepEqual(posts(requests), ['skip_mailbox']);
  assert.equal(!!view.container.querySelector('[data-welcome-client="chatgpt"]'), true, 'step 3 opens next');
});

test('step 3 ticks by itself when the polled route reports the first call', async (t) => {
  let body = facts({ flags: { accessSeen: true, mailboxSkipped: true }, aiConnected: true });
  stubFetch(t, () => body);
  let firstCalls = 0;
  const view = await render(t, { pollMs: 10, pollMaxMs: 60_000, onFirstCall: () => { firstCalls += 1; } });
  await waitFor(() => card(view), { message: 'card shown' });
  assert.equal(step(view, 'ai').getAttribute('data-state'), 'waiting');
  assert.equal(view.container.querySelectorAll('[data-first-call-prompt]').length, 3, 'starter prompts while waiting');

  body = facts({ flags: { accessSeen: true, mailboxSkipped: true }, aiConnected: true, firstCallAt: '2026-12-01T10:00:00Z' });
  await waitFor(() => step(view, 'ai')?.getAttribute('data-done') === 'true', { message: 'first call landed' });
  assert.equal(card(view).getAttribute('data-all-done'), 'true');
  assert.equal(view.container.querySelector('[data-welcome-progress]').textContent, W.allDone);
  // The page is told, so the Overview's call counts are read again.
  assert.equal(firstCalls >= 1, true, 'onFirstCall fired');
});

test('step 1 lists only shared mailboxes a member can use: not pending, not parked', async (t) => {
  stubFetch(t, () => facts());
  const pending = { id: 'ib-pending', address: 'support@example.com', ownerUserId: 'user-boss', visibility: 'company', status: 'pending' };
  const parked = { id: 'ib-parked', address: 'old@example.com', ownerUserId: 'user-boss', visibility: 'company', status: 'active', parked: true };
  const view = await render(t, { inboxes: [SHARED, pending, parked] });
  await waitFor(() => card(view), { message: 'card shown' });
  const shared = [...view.container.querySelectorAll('[data-shared-mailboxes] li')].map((n) => n.textContent);
  assert.equal(shared.length, 1);
  assert.equal(shared[0].startsWith('info@example.com'), true);
});

test('"For the workspace" chosen before connecting is applied to the new mailbox', async (t) => {
  window.localStorage.clear();
  const requests = stubFetch(t, () => facts({ flags: { accessSeen: true } }));
  const connects = [];
  const changed = [];
  const base = { onConnect: (entry) => connects.push(entry), onVisibilityChanged: (id, v) => changed.push([id, v]) };
  const view = await mount(createElement(AppLocaleProvider, null, createElement(WelcomeChecklist, props(base))));
  t.after(() => view.unmount());
  await waitFor(() => card(view), { message: 'card shown' });

  await flush(() => view.container.querySelector('[data-visibility-option="company"] input').click());
  await flush(() => buttonByText(step(view, 'mailbox'), W.mailboxConnect).click());
  assert.deepEqual(connects, ['other']);

  // The connect finished: the new mailbox arrives private (the default).
  const fresh = { id: 'ib-new', address: 'me@example.com', ownerUserId: ME, visibility: 'private', status: 'active' };
  await view.update(createElement(AppLocaleProvider, null, createElement(WelcomeChecklist, props({ ...base, inboxes: [SHARED, fresh] }))));
  await waitFor(() => changed.length > 0, { message: 'visibility applied' });
  const patch = requests.find((r) => r.method === 'PATCH');
  assert.equal(patch.url, '/api/inboxes/ib-new/visibility');
  assert.deepEqual(patch.body, { visibility: 'company' });
  assert.deepEqual(changed, [['ib-new', 'company']]);
  assert.equal(window.localStorage.getItem('mcpe_welcome_visibility:ws-team'), null, 'applied once, then forgotten');
});

test('"Just for me" stores nothing and changes nothing', async (t) => {
  window.localStorage.clear();
  const requests = stubFetch(t, () => facts({ flags: { accessSeen: true } }));
  const view = await render(t, { onConnect: () => {} });
  await waitFor(() => card(view), { message: 'card shown' });
  await flush(() => buttonByText(step(view, 'mailbox'), W.mailboxConnect).click());
  assert.equal(window.localStorage.getItem('mcpe_welcome_visibility:ws-team'), null);
  assert.equal(requests.some((r) => r.method === 'PATCH'), false);
});

test('a viewer has no mailbox step and sees read access (per mailbox, MCPE-3)', async (t) => {
  stubFetch(t, () => facts({ role: 'viewer' }));
  const view = await render(t, { userRole: 'viewer', myInboxAccess: { [SHARED.id]: 'read' } });
  await waitFor(() => card(view), { message: 'card shown' });
  assert.deepEqual(stepIds(view), ['access', 'ai']);
  assert.equal(view.container.querySelector('[data-welcome-progress]').textContent, '0 of 2 done');
  assert.equal(view.container.querySelector('[data-shared-mailboxes]').textContent.includes(en.members.access.canRead), true);
});

test('Dismiss hides the card at once and saves', async (t) => {
  const requests = stubFetch(t, () => facts());
  const visible = [];
  const view = await render(t, { onVisibleChange: (v) => visible.push(v) });
  await waitFor(() => card(view), { message: 'card shown' });
  await flush(() => buttonByText(card(view), W.dismiss).click());
  assert.equal(!!card(view), false);
  assert.deepEqual(posts(requests), ['dismiss']);
  assert.equal(visible.at(-1), false);
});

// The facts the dashboard page read on the server (lib/onboarding/welcome-facts.ts).
test('server facts: the card is in the server HTML, so nothing moves after load, and no request is made', async (t) => {
  const requests = stubFetch(t, () => facts());
  const { renderToString } = await import('react-dom/server');
  const html = renderToString(createElement(AppLocaleProvider, null, createElement(WelcomeChecklist, props({ initialFacts: facts() }))));
  assert.equal(html.includes('data-welcome-checklist'), true, 'in the first paint');
  assert.equal(html.includes('Welcome to Acme'), true);

  const visible = [];
  const view = await render(t, { initialFacts: facts(), onVisibleChange: (v) => visible.push(v) });
  assert.equal(!!card(view), true, 'shown on the first render');
  assert.deepEqual(visible, [true], 'never reported hidden first');
  await flush();
  assert.equal(requests.filter((r) => r.method === 'GET').length, 0, 'no client fetch');
  assert.deepEqual(stepIds(view), ['access', 'mailbox', 'ai']);
});

test('server facts: dismissed or not eligible never shows, not even for a moment', async (t) => {
  const requests = stubFetch(t, () => facts());
  const { renderToString } = await import('react-dom/server');
  for (const initialFacts of [{ eligible: false }, null, facts({ workspaceId: 'ws-other' })]) {
    const html = renderToString(createElement(AppLocaleProvider, null, createElement(WelcomeChecklist, props({ initialFacts }))));
    assert.equal(html.includes('data-welcome-checklist'), false);
    const visible = [];
    const view = await render(t, { initialFacts, onVisibleChange: (v) => visible.push(v) });
    await flush();
    assert.equal(!!card(view), false);
    assert.equal(visible.includes(true), false);
  }
  assert.equal(requests.length, 0, 'the route is not asked again');
});

test('server facts: the AI step still polls and ticks by itself', async (t) => {
  let body = facts({ flags: { accessSeen: true, mailboxSkipped: true }, aiConnected: true });
  const requests = stubFetch(t, () => body);
  const view = await render(t, { initialFacts: body, pollMs: 10, pollMaxMs: 60_000 });
  assert.equal(step(view, 'ai').getAttribute('data-state'), 'waiting');
  body = facts({ flags: { accessSeen: true, mailboxSkipped: true }, aiConnected: true, firstCallAt: '2026-12-01T10:00:00Z' });
  await waitFor(() => step(view, 'ai')?.getAttribute('data-done') === 'true', { message: 'first call landed' });
  assert.equal(requests.some((r) => r.method === 'GET'), true, 'polled');
});
