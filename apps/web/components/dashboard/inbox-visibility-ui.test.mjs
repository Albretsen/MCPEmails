// ---------------------------------------------------------------------------
// The Business privacy model on the Inboxes page (migration 20261111190000).
//
// Run with: npm run test:inbox-visibility-ui
//
//   - An owner/admin sees company mailboxes shared with chosen people they
//     are not on as metadata rows (address, who connected it, "Company-wide")
//     whose only action is Disconnect. Never anyone's personal mailbox.
//   - A company mailbox you can only read says "Can read" (MCPE-3).
//   - A member who connected a company mailbox cannot make it personal: only
//     owner and admins can (MCPE-4), so the control is not offered.
//   - The Private / Company-wide control appears in the inbox detail only for
//     an inbox the viewer connected. Switch on: on Business, or on any plan
//     when the workspace has more than one member. Switch off: only for a
//     private inbox in a workspace with more than one member.
//
// Renders the REAL dashboard with the real English messages; `fetch` is the
// only thing replaced. Only reserved example domains appear below.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

// These cases cover the legacy inbox detail modal, which stays as the rollback
// path (NEXT_PUBLIC_INBOX_SETTINGS_LEGACY=1) until the side panel release is
// settled. The panel has its own suite: inbox-settings-panel-ui.test.mjs.
process.env.NEXT_PUBLIC_INBOX_SETTINGS_LEGACY = '1';

installDom();
globalThis.self ??= globalThis.window;
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { DashboardApp } = await import('./App.jsx');
const dashboard = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default;
const V = dashboard.inboxes.visibility;

const WORKSPACE_ID = 'ws-0001';
const ME = 'u-0001';

function inbox(id, address, ownerUserId, visibility) {
  return {
    id,
    label: address.split('@')[0],
    address,
    provider: 'imap',
    service: 'imap',
    status: 'active',
    parked: false,
    lastError: null,
    hasImap: true,
    calls: 0,
    createdAt: '2026-09-01T00:00:00.000Z',
    lastCallAt: null,
    draftEditorHidden: false,
    sendReviewMode: 'off',
    sendApprovalRequired: false,
    ownerUserId,
    visibility,
  };
}

const MEMBERS = [
  { userId: ME, role: 'owner', email: 'ada@example.com' },
  { userId: 'u-0002', role: 'member', email: 'bob@example.com' },
];

async function render(t, { plan = 'pro', userRole = 'owner', members = MEMBERS, seatSwitch = false, hiddenInboxes = [], inboxes = [], myInboxAccess = {}, fetchImpl = null }) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl ?? (async () => ({ ok: true, status: 200, json: async () => ({}) }));
  const view = await mount(createElement(AppLocaleProvider, null,
    createElement(DashboardApp, {
      initialRoute: 'inboxes',
      user: { displayName: 'Ada', email: 'ada@example.com', initials: 'A', id: ME },
      workspace: {
        id: WORKSPACE_ID,
        slug: 'acme',
        plan,
        compedScale: null,
        displayName: 'Acme',
        isOwner: true,
        draftEditorEnabled: false,
        draftEditorHidden: false,
        hiddenInboxes,
        myInboxAccess,
        businessSeatPricing: seatSwitch,
      },
      workspaces: [],
      activeWorkspaceId: WORKSPACE_ID,
      mcpUrl: 'https://mcpemails.com/api/mcp',
      userRole,
      planLimits: { maxInboxes: null, historyDays: 30 },
      stripePrices: null,
      overviewStats: {},
      activityFeed: [],
      inboxes,
      apiKeys: [],
      usageData: {},
      auditLog: [],
      members,
      pendingInvites: [],
    })));
  t.after(async () => {
    await view.unmount();
    globalThis.fetch = previousFetch;
  });
  return view;
}

const text = view => view.container.textContent;
const HIDDEN = [{ id: 'ib-hidden', address: 'bob@example.com', label: 'bob', provider: 'imap', status: 'active', parked: false, ownerName: 'Bob' }];

test("owner/admin: a company mailbox they are not on is a metadata row with only Disconnect", async (t) => {
  const view = await render(t, { hiddenInboxes: HIDDEN, inboxes: [inbox('ib-1', 'ada@example.com', ME, 'private')] });
  assert.ok(text(view).includes(V.othersTitle));
  assert.ok(text(view).includes(V.othersNote));
  assert.equal(V.othersTitle.toLowerCase().includes('private'), false, 'never called someone\'s private mailbox');
  assert.ok(text(view).includes('bob@example.com'));
  assert.ok(text(view).includes(V.ownedBy.replace('{name}', 'Bob')));
  const section = [...view.container.querySelectorAll('.approvals-decided')].find(n => n.textContent.includes(V.othersTitle));
  const buttons = [...section.querySelectorAll('button')];
  assert.equal(buttons.length, 1, 'Disconnect is the only action');
  assert.equal(buttons[0].getAttribute('aria-label'), dashboard.inboxes.disconnectInbox);
  assert.ok(section.textContent.includes(V.company));
  assert.equal(section.textContent.includes(V.private), false);
});

test('a company mailbox I can only read says "Can read"; one I can send from does not', async (t) => {
  const view = await render(t, {
    userRole: 'member',
    inboxes: [inbox('ib-1', 'support@example.com', 'u-0002', 'company'), inbox('ib-2', 'info@example.com', 'u-0002', 'company')],
    myInboxAccess: { 'ib-1': 'read', 'ib-2': 'send' },
  });
  const rows = [...view.container.querySelectorAll('tr[role="button"]')];
  const row = (label) => rows.find(r => r.textContent.includes(label));
  assert.ok(row('support').querySelector('[data-access="read"]').textContent.includes(V.readOnly));
  assert.equal(row('info').querySelector('[data-access="read"]'), null);
});

test('a member who connected a company mailbox gets no control to make it personal', async (t) => {
  const view = await render(t, { userRole: 'member', inboxes: [inbox('ib-1', 'ada@example.com', ME, 'company')] });
  await openDetail(view, 'ada');
  assert.equal(visibilitySelect(view), null);
  await view.unmount();

  const mine = await render(t, { userRole: 'member', inboxes: [inbox('ib-1', 'ada@example.com', ME, 'private')] });
  await openDetail(mine, 'ada');
  assert.ok(visibilitySelect(mine), 'a personal one can still be handed to the company');
});

test('disconnecting a hidden inbox calls DELETE and drops the row', async (t) => {
  const calls = [];
  const view = await render(t, {
    hiddenInboxes: HIDDEN,
    fetchImpl: async (url, init) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    },
  });
  const section = [...view.container.querySelectorAll('.approvals-decided')].find(n => n.textContent.includes(V.othersTitle));
  section.querySelector('button').click();
  await flush();
  const confirm = [...view.container.querySelectorAll('.modal button')].find(b => /disconnect/i.test(b.textContent));
  confirm.click();
  await waitFor(() => calls.includes('DELETE /api/inboxes/ib-hidden'));
  await waitFor(() => !text(view).includes(V.othersTitle));
});

test('no hidden inboxes, no section', async (t) => {
  const view = await render(t, { inboxes: [inbox('ib-1', 'ada@example.com', ME, 'private')] });
  assert.equal(text(view).includes(V.othersTitle), false);
});

async function openDetail(view, label) {
  const row = [...view.container.querySelectorAll('tr[role="button"]')].find(r => r.textContent.includes(label));
  row.click();
  await flush();
}
const visibilitySelect = view => view.container.querySelector(`select[aria-label="${V.label}"]`);

test('the Private / Company-wide control shows for my own inbox on Business with more than one member', async (t) => {
  const view = await render(t, { seatSwitch: true, inboxes: [inbox('ib-1', 'ada@example.com', ME, 'private')] });
  await openDetail(view, 'ada');
  const select = visibilitySelect(view);
  assert.ok(select, 'control shown');
  assert.equal(select.value, 'private');
  assert.ok(text(view).includes(V.privateHint));
});

test('a downgraded workspace with members still gets the control', async (t) => {
  const view = await render(t, { plan: 'solo', inboxes: [inbox('ib-1', 'ada@example.com', ME, 'company')] });
  await openDetail(view, 'ada');
  assert.ok(visibilitySelect(view), 'more than one member, not Business');
});

test('the seat-pricing switch does not gate the control: Business with the switch off gets it', async (t) => {
  const company = await render(t, { inboxes: [inbox('ib-1', 'ada@example.com', ME, 'company')] });
  await openDetail(company, 'ada');
  assert.ok(visibilitySelect(company), 'company-wide, switch off');
  await company.unmount();

  const alone = await render(t, { members: [MEMBERS[0]], inboxes: [inbox('ib-1', 'ada@example.com', ME, 'company')] });
  await openDetail(alone, 'ada');
  assert.ok(visibilitySelect(alone), 'Business with one member: set it up before inviting anyone');
});

test('the control is hidden for an inbox someone else owns, and for a one-member workspace off Business', async (t) => {
  const others = await render(t, { inboxes: [inbox('ib-1', 'bob@example.com', 'u-0002', 'company')] });
  await openDetail(others, 'bob');
  assert.equal(visibilitySelect(others), null, 'not the owner');
  await others.unmount();

  const solo = await render(t, { plan: 'solo', seatSwitch: true, members: [MEMBERS[0]], inboxes: [inbox('ib-1', 'ada@example.com', ME, 'private')] });
  await openDetail(solo, 'ada');
  assert.equal(visibilitySelect(solo), null, 'not Business, one member');
});

test('each mailbox row says who can use it on Business, and nothing on a one-person plan', async (t) => {
  const view = await render(t, { inboxes: [inbox('ib-1', 'ada@example.com', ME, 'private'), inbox('ib-2', 'info@example.com', ME, 'company')] });
  const rows = [...view.container.querySelectorAll('tr[role="button"]')];
  const badge = (label) => rows.find(r => r.textContent.includes(label)).querySelector('[data-visibility]');
  assert.equal(badge('ada').dataset.visibility, 'private');
  assert.ok(badge('ada').textContent.includes(V.private));
  assert.equal(badge('info').dataset.visibility, 'company');
  assert.ok(badge('info').textContent.includes(V.company));
  await view.unmount();

  const solo = await render(t, { plan: 'solo', members: [MEMBERS[0]], inboxes: [inbox('ib-1', 'ada@example.com', ME, 'private')] });
  assert.equal(solo.container.querySelector('[data-visibility]'), null);
});

test('changing it PATCHes the visibility route; a refusal is one line and the value reverts', async (t) => {
  const calls = [];
  let answer = { ok: true, status: 200, json: async () => ({ visibility: 'company' }) };
  const view = await render(t, {
    seatSwitch: true,
    inboxes: [inbox('ib-1', 'ada@example.com', ME, 'private')],
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init?.method, body: init?.body });
      return answer;
    },
  });
  await openDetail(view, 'ada');
  const select = visibilitySelect(view);
  select.value = 'company';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  // The hint updates optimistically. The next change is ignored until
  // the first PATCH finishes and the select is enabled again.
  await waitFor(() => text(view).includes(V.companyHint) && visibilitySelect(view)?.disabled === false);
  const patch = calls.find(c => c.method === 'PATCH');
  assert.equal(patch.url, '/api/inboxes/ib-1/visibility');
  assert.deepEqual(JSON.parse(patch.body), { visibility: 'company' });

  answer = { ok: false, status: 403, json: async () => ({ error: 'no' }) };
  const again = visibilitySelect(view);
  again.value = 'private';
  again.dispatchEvent(new window.Event('change', { bubbles: true }));
  await waitFor(() => text(view).includes(V.saveError));
  assert.equal(visibilitySelect(view).value, 'company');
});
