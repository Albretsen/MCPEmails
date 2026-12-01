// ---------------------------------------------------------------------------
// Members page: who can reach what (MCPE-5) and handing over ownership (MCPE-6).
//
// Run with: npm run test:members-access-ui
//
//   - The pure rules in member-access.mjs: company mailboxes are open to every
//     member at their role's access (viewer reads, everyone else sends);
//     personal ones only ever show as a count.
//   - An owner answers "who can send from support@?" and "what can Kari
//     reach?" in one click each.
//   - A member sees exactly what is shared with them and what is theirs.
//   - The owner hands over ownership through a confirm dialog that POSTs to
//     /api/workspaces/[id]/transfer-ownership.
//
// Renders the REAL dashboard with the real English messages; `fetch` is the
// only thing replaced. Only reserved example domains appear below.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';
import {
  accessForRole,
  companyMailboxes,
  isUsable,
  myReach,
  ownershipCandidates,
  personalCounts,
  reachForMember,
  whoCanReach,
} from './member-access.mjs';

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
const A = dashboard.members.access;
const O = dashboard.members.ownership;

const WS = 'ws-0001';
const ME = 'u-owner';
const KARI = 'u-kari';
const VIC = 'u-viewer';

const MEMBERS = [
  { userId: ME, role: 'owner', email: 'ada@example.com', displayName: 'Ada', joinedAt: '2026-09-01T00:00:00.000Z' },
  { userId: KARI, role: 'member', email: 'kari@example.com', displayName: 'Kari', joinedAt: '2026-09-02T00:00:00.000Z' },
  { userId: VIC, role: 'viewer', email: 'vic@example.com', displayName: 'Vic', joinedAt: '2026-09-03T00:00:00.000Z' },
];

function inbox(id, address, ownerUserId, visibility) {
  return {
    id, label: address.split('@')[0], address, provider: 'imap', service: 'imap', status: 'active',
    parked: false, lastError: null, hasImap: true, calls: 0, createdAt: '2026-09-01T00:00:00.000Z',
    lastCallAt: null, draftEditorHidden: false, sendReviewMode: 'off', sendApprovalRequired: false,
    ownerUserId, visibility,
  };
}

const INBOXES = [
  inbox('ib-support', 'support@example.com', ME, 'company'),
  inbox('ib-info', 'info@example.com', KARI, 'company'),
  inbox('ib-ada', 'ada@example.com', ME, 'private'),
];
// Kari's two personal mailboxes, as the owner sees them: metadata only.
const HIDDEN = [
  { id: 'ib-k1', address: 'kari.private@example.com', label: 'k1', provider: 'imap', status: 'active', parked: false, ownerName: 'Kari', ownerUserId: KARI },
  { id: 'ib-k2', address: 'kari.side@example.com', label: 'k2', provider: 'imap', status: 'active', parked: false, ownerName: 'Kari', ownerUserId: KARI },
];

// ---------------------------------------------------------------- pure rules

test('rules: viewers read, everyone else sends', () => {
  assert.equal(accessForRole('viewer'), 'read');
  for (const r of ['owner', 'admin', 'member']) assert.equal(accessForRole(r), 'send');
});

test('rules: personal mailboxes are counted per owner, hidden ones included', () => {
  const counts = personalCounts(INBOXES, HIDDEN);
  assert.equal(counts.get(ME), 1);
  assert.equal(counts.get(KARI), 2);
  assert.equal(counts.get(VIC), undefined);
});

test('rules: what Kari can reach', () => {
  const reach = reachForMember(MEMBERS[1], INBOXES, HIDDEN);
  assert.deepEqual(reach.company.map((m) => [m.email, m.access]), [
    ['info@example.com', 'send'],
    ['support@example.com', 'send'],
  ]);
  assert.equal(reach.personalCount, 2);
});

test('rules: who can reach a company mailbox', () => {
  const who = whoCanReach(MEMBERS);
  assert.deepEqual(who.send.map((m) => m.userId), [ME, KARI]);
  assert.deepEqual(who.read.map((m) => m.userId), [VIC]);
});

test('rules: my own view never lists someone else\'s personal mailbox', () => {
  const mine = myReach(KARI, 'member', [...INBOXES, inbox('ib-kari', 'kari@example.com', KARI, 'private')]);
  assert.deepEqual(mine.own.map((m) => m.email), ['kari@example.com']);
  assert.deepEqual(mine.shared.map((m) => m.email), ['info@example.com', 'support@example.com']);
});

test('rules: only mailboxes someone can use are listed (not pending, not parked)', () => {
  const pending = { ...inbox('ib-new', 'new@example.com', ME, 'company'), status: 'pending' };
  const parked = { ...inbox('ib-park', 'parked@example.com', ME, 'company'), parked: true };
  const failing = { ...inbox('ib-err', 'failing@example.com', ME, 'company'), status: 'error' };
  const all = [...INBOXES, pending, parked, failing];
  assert.equal(isUsable(pending), false);
  assert.equal(isUsable(parked), false);
  assert.equal(isUsable(failing), true, 'a failing login is still a connected mailbox');
  assert.equal(isUsable(null), false);
  assert.deepEqual(companyMailboxes(all).map((m) => m.email), ['failing@example.com', 'info@example.com', 'support@example.com']);
  assert.deepEqual(reachForMember(MEMBERS[1], all, HIDDEN).company.map((m) => m.email), ['failing@example.com', 'info@example.com', 'support@example.com']);
  const mine = myReach(KARI, 'member', [...all, { ...inbox('ib-kp', 'kari.pending@example.com', KARI, 'private'), status: 'pending' }]);
  assert.deepEqual(mine.own, []);
  assert.equal(mine.shared.some((m) => m.email === 'new@example.com'), false);
});

test('rules: owner candidates exclude the owner and viewers', () => {
  assert.deepEqual(ownershipCandidates(MEMBERS, ME).map((m) => m.userId), [KARI]);
});

// ---------------------------------------------------------------- the page

async function render(t, { userRole = 'owner', me = ME, inboxes = INBOXES, hiddenInboxes = HIDDEN, fetchImpl = null } = {}) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl ?? (async () => ({ ok: true, status: 200, json: async () => ({}) }));
  const view = await mount(createElement(AppLocaleProvider, null,
    createElement(DashboardApp, {
      initialRoute: 'members',
      user: { displayName: 'Me', email: 'me@example.com', initials: 'M', id: me },
      workspace: { id: WS, slug: 'acme', plan: 'pro', compedScale: null, displayName: 'Acme', isOwner: userRole === 'owner', draftEditorEnabled: false, draftEditorHidden: false, hiddenInboxes },
      workspaces: [],
      activeWorkspaceId: WS,
      mcpUrl: 'https://mcpemails.com/api/mcp',
      userRole,
      planLimits: { maxInboxes: null, historyDays: 30, maxMembers: null, teamRolesEnabled: true },
      stripePrices: null,
      overviewStats: {},
      activityFeed: [],
      inboxes,
      apiKeys: [],
      usageData: {},
      auditLog: [],
      members: MEMBERS,
      pendingInvites: [],
    })));
  t.after(async () => {
    await view.unmount();
    globalThis.fetch = previousFetch;
  });
  return view;
}

const text = (view) => view.container.textContent;
const byAria = (view, label) => view.container.querySelector(`[aria-label="${label}"]`);
const dialog = (view) => view.container.querySelector('[role="dialog"]');

test('owner: one click answers "who can send from support@?"', async (t) => {
  const view = await render(t);
  const card = view.container.querySelector('[data-testid="company-mailboxes"]');
  assert.ok(card, 'company mailboxes card shown');
  assert.ok(card.textContent.includes('support@example.com'));
  assert.equal(card.textContent.includes('kari.private@example.com'), false, 'personal mailboxes are never listed');
  byAria(view, A.whoAria.replace('{mailbox}', 'support@example.com')).click();
  await flush();
  const d = dialog(view);
  assert.ok(d.textContent.includes(A.mailboxTitle.replace('{mailbox}', 'support@example.com')));
  assert.ok(d.textContent.includes('Can send (2)'));
  assert.ok(d.textContent.includes('Can read and draft only (1)'));
  assert.ok(d.textContent.includes('Vic'));
});

test('owner: one click answers "what can Kari reach?", with personal mailboxes as a count only', async (t) => {
  const view = await render(t);
  byAria(view, A.reachOfAria.replace('{name}', 'Kari')).click();
  await flush();
  const d = dialog(view);
  assert.ok(d.textContent.includes('What Kari can reach'));
  assert.ok(d.textContent.includes('info@example.com'));
  assert.ok(d.textContent.includes('Kari has 2 personal mailboxes. Only Kari can open them.'));
  assert.equal(d.textContent.includes('kari.private@example.com'), false);
  assert.equal(d.querySelectorAll('[data-access="send"]').length, 2);
});

test('dialogs take focus and close on Escape', async (t) => {
  const view = await render(t);
  byAria(view, A.whoAria.replace('{mailbox}', 'support@example.com')).click();
  await flush();
  assert.ok(dialog(view).contains(document.activeElement), 'focus moved into the dialog');
  await flush(() => { document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  assert.equal(dialog(view), null);
});

test('my own reach says "you"', async (t) => {
  const view = await render(t);
  byAria(view, A.reachOfAria.replace('{name}', 'Ada')).click();
  await flush();
  assert.ok(dialog(view).textContent.includes('You have 1 personal mailbox. Only you can open it.'));
});

test('a viewer\'s reach reads "Can read"', async (t) => {
  const view = await render(t);
  byAria(view, A.reachOfAria.replace('{name}', 'Vic')).click();
  await flush();
  assert.equal(dialog(view).querySelectorAll('[data-access="read"]').length, 2);
});

test('member: sees what is shared with them and their own, no company admin card, no reach column', async (t) => {
  const view = await render(t, {
    userRole: 'member',
    me: KARI,
    hiddenInboxes: [],
    inboxes: [INBOXES[0], INBOXES[1], inbox('ib-kari', 'kari@example.com', KARI, 'private')],
  });
  const card = view.container.querySelector('[data-testid="my-access"]');
  assert.ok(card);
  assert.ok(card.textContent.includes(A.sharedHeading));
  assert.ok(card.textContent.includes('support@example.com'));
  assert.ok(card.textContent.includes('kari@example.com'));
  assert.equal(view.container.querySelector('[data-testid="company-mailboxes"]'), null);
  assert.equal(text(view).includes(A.colReach), false);
  assert.equal(view.container.querySelector('[data-testid="ownership-card"]'), null);
});

test('roles are explained in plain words on the page and under the invite role picker', async (t) => {
  const view = await render(t);
  assert.ok(view.container.querySelector('[data-testid="roles-guide"]').textContent.includes(dashboard.members.roles.viewer));
  assert.equal(view.container.querySelector('[data-testid="invite-role-hint"]').textContent, dashboard.members.roles.member);
});

test('owner hands over ownership through a confirm dialog', async (t) => {
  const calls = [];
  const view = await render(t, {
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init?.method, body: init?.body });
      return { ok: false, status: 400, json: async () => ({ error: 'Stopped in test.' }) };
    },
  });
  const card = view.container.querySelector('[data-testid="ownership-card"]');
  assert.ok(card);
  const select = card.querySelector(`select[aria-label="${O.selectLabel}"]`);
  assert.deepEqual([...select.options].map((o) => o.value), ['', KARI], 'only members and admins are offered');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  await flush(() => {
    setter.call(select, KARI);
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  [...card.querySelectorAll('button')].find((b) => b.textContent === O.button).click();
  await flush();
  assert.ok(dialog(view).textContent.includes('Kari becomes the owner'));
  [...dialog(view).querySelectorAll('button')].find((b) => b.textContent === 'Make Kari owner').click();
  const isTransfer = (c) => c.url === `/api/workspaces/${WS}/transfer-ownership`;
  await waitFor(() => calls.some(isTransfer));
  const call = calls.find(isTransfer);
  assert.equal(call.method, 'POST');
  assert.deepEqual(JSON.parse(call.body), { userId: KARI });
  await waitFor(() => dialog(view).textContent.includes('Stopped in test.'));
});

test('removing a member updates the personal-mailbox count without a reload', async (t) => {
  const view = await render(t, {
    fetchImpl: async (url, init) => (init?.method === 'DELETE'
      ? { ok: true, status: 200, json: async () => ({ removed: true, mailboxesMoved: 2 }) }
      : { ok: true, status: 200, json: async () => ({}) }),
  });
  const sub = () => view.container.querySelector('[data-testid="company-mailboxes"] .sub').textContent;
  assert.ok(sub().includes('3 personal mailboxes'));
  byAria(view, dashboard.members.removeMember.replace('{name}', 'Kari')).click();
  await flush();
  [...dialog(view).querySelectorAll('button')].find((b) => b.textContent.includes(dashboard.members.removeMemberBtn)).click();
  await waitFor(() => sub().includes('1 personal mailbox is not listed'));
});
