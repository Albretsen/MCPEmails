// ---------------------------------------------------------------------------
// Dashboard pages do not jump while their reads load.
//
// Run with: npm run test:dashboard-no-jank-ui
//
// Every GET is held open, so each page is frozen in its cold loading state,
// and the tests assert that what does not depend on the data is already in
// place: Settings' Job title and phone fields, the Workflows runs table head,
// the Security sessions card and its table head, the team-changes table head.
// None of them may show empty-state copy or a one-line "Loading" stand-in
// before the data says so.
//
// Renders the REAL DashboardApp inside the real AppLocaleProvider with the
// real English messages. `fetch` is the only stub.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

installDom();
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { DashboardApp } = await import('./App.jsx');
const en = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default;

const WORKSPACE_ID = 'ws-0001';

async function renderPending(t, { route, userRole = 'owner', taskView = false }) {
  const requests = [];
  const previousFetch = globalThis.fetch;
  // Every GET stays pending for the whole test: the cold first load.
  globalThis.fetch = (url, init = {}) => {
    requests.push({ url: String(url), method: init.method ?? 'GET' });
    return new Promise(() => {});
  };
  const view = await mount(createElement(AppLocaleProvider, null,
    createElement(DashboardApp, {
      initialRoute: route, taskView, airDashboard: taskView,
      user: { displayName: 'Ada', email: 'ada@acme.com', initials: 'A', id: 'u-0001' },
      workspace: { id: WORKSPACE_ID, slug: 'acme', plan: 'pro', displayName: 'Acme', isOwner: userRole === 'owner' },
      workspaces: [],
      activeWorkspaceId: WORKSPACE_ID,
      mcpUrl: 'https://mcpemails.com/api/mcp',
      userRole,
      planLimits: { inboxes: 10, members: 5 },
      stripePrices: {},
      overviewStats: {},
      activityFeed: [],
      inboxes: [],
      apiKeys: [],
      usageData: {},
      auditLog: { entries: [], total: 0, page: 0, pageSize: 25 },
      members: [],
      pendingInvites: [],
    })));
  await flush();
  t.after(async () => {
    await view.unmount();
    globalThis.fetch = previousFetch;
  });
  return { ...view, requests };
}

const headCells = (table) => [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());

test('Settings: Job title and phone are in the layout while the profile GET is pending', async (t) => {
  const view = await renderPending(t, { route: 'settings' });
  assert.ok(view.requests.some((r) => r.url === '/api/user/profile'), 'the profile is being read');

  const title = view.container.querySelector('#profile-signature-title');
  const phone = view.container.querySelector('#profile-signature-phone');
  assert.ok(title, 'the Job title field renders before the profile answers');
  assert.ok(phone, 'the phone field renders before the profile answers');
  assert.equal(title.disabled, true, 'not editable until the saved value is known');
  assert.equal(phone.disabled, true);
  assert.equal(title.value, '', 'no made-up value');
  assert.equal(phone.value, '');
  assert.match(view.container.textContent, new RegExp(en.settings.profile.signatureTitle));
  assert.match(view.container.textContent, new RegExp(en.settings.profile.signatureHint.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  // A shimmer marks the loading value; nothing replaces the fields.
  assert.ok(view.container.querySelector('[data-profile-signature-fields] .sk'), 'shimmer inside the pending fields');
});

test('Workflows: the runs table head renders while runs load, with no empty-state or loading line', async (t) => {
  const view = await renderPending(t, { route: 'workflows' });
  assert.ok(view.requests.some((r) => r.url.startsWith('/api/workflows/runs')), 'the runs are being read');

  const block = view.container.querySelector('[data-stable-block="workflows-runs"]');
  assert.ok(block, 'the runs region is a StableBlock');
  assert.equal(block.getAttribute('aria-busy'), 'true');
  const table = block.querySelector('table.tbl');
  assert.ok(table, 'a real table while loading');
  assert.deepEqual(headCells(table), ['Action', 'Inbox', 'Progress', 'Status', 'Started', '']);
  assert.ok(table.querySelectorAll('tbody tr').length > 0, 'shimmer rows under the head');
  assert.ok(table.querySelector('tbody .sk'), 'the rows are shimmer bars');

  const text = view.container.textContent;
  assert.match(text, /Large-work controls/, 'the card title never waits');
  assert.equal(text.includes('No large-work runs yet'), false, 'never the empty state before data');
  assert.equal(text.includes('Loading runs'), false, 'no one-line loading stand-in');
});

test('Security: the sessions card and its table head render while sessions load', async (t) => {
  const view = await renderPending(t, { route: 'security', userRole: 'owner' });
  assert.ok(view.requests.some((r) => r.url === '/api/security/sessions'), 'the sessions are being read');

  const text = view.container.textContent;
  assert.match(text, new RegExp(en.security.sessionsTitle), 'the sessions card header renders');
  assert.match(text, new RegExp(en.security.sessionsSub.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.equal(text.includes(en.security.noSessionsTitle), false, 'never the empty state before data');

  const sessions = view.container.querySelector('[data-stable-block="security-sessions"]');
  assert.ok(sessions, 'the sessions list is a StableBlock');
  assert.equal(sessions.getAttribute('aria-busy'), 'true');
  assert.deepEqual(
    headCells(sessions.querySelector('table')),
    [en.security.colDevice, en.security.colIp, en.security.colSignedIn, en.security.colLastActive, en.security.colStatus],
  );

  // Team changes (owner): same treatment, never the empty or loading line.
  const audit = view.container.querySelector('[data-stable-block="security-team-audit"]');
  assert.ok(audit, 'the team changes list is a StableBlock');
  assert.equal(headCells(audit.querySelector('table')).length, 4);
  assert.match(text, new RegExp(en.security.events.title));
  assert.equal(text.includes(en.security.events.empty), false, 'no empty line before data');
  assert.equal(text.includes(en.security.events.loading), false, 'no loading line');
});

test('Security: the SSO section is last, after every other card', async (t) => {
  process.env.NEXT_PUBLIC_SSO_ENABLED = 'true';
  t.after(() => { delete process.env.NEXT_PUBLIC_SSO_ENABLED; });
  const view = await renderPending(t, { route: 'security', userRole: 'owner' });
  const sso = view.container.querySelector('[data-stable-block="security-sso"]');
  assert.ok(sso, 'the SSO region renders (pending) for an owner');
  assert.equal(sso.textContent, '', 'no SSO card or loading line before /api/sso answers');
  assert.equal(sso.nextElementSibling, null, 'nothing comes after it, so it can never push content down');
});

test('mobile security separates audit and sessions without exposing administrator controls', async t => {
  const view = await renderPending(t, { route: 'security', userRole: 'member', taskView: true });
  const page = view.container.querySelector('[data-task-section]');
  assert.equal(page.dataset.taskSection, 'sessions');
  assert.equal(page.querySelector('[aria-controls="security-events"]'), null);
  const audit = page.querySelector('[aria-controls="security-calls"]');
  await flush(async () => audit.click());
  assert.equal(page.dataset.taskSection, 'calls');
  assert.equal(audit.getAttribute('aria-pressed'), 'true');
  await flush(async () => page.querySelector('[aria-controls="security-sessions"]').click());
  assert.equal(page.dataset.taskSection, 'sessions');
});
