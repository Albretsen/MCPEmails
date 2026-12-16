// ---------------------------------------------------------------------------
// Members page: who can read or send from which mailbox (MCPE-3, MCPE-4,
// MCPE-5) and handing over ownership (MCPE-6).
//
// Run with: npm run test:members-access-ui
//
//   - The pure rules in member-access.mjs: a company mailbox is shared with
//     everyone at a level or with chosen people, a person's own row overrides
//     the everyone level both ways; personal ones only ever show as a count.
//   - An owner says "Kari can read support@ but cannot send" in the mailbox
//     dialog; Save sends only the changed rows to PUT /api/inboxes/[id]/access.
//   - An admin who is not on a mailbox can add themselves (audit-logged
//     server side), and can hand a company mailbox to one member (Advanced).
//   - The Viewer role is gone from every picker.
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
  accessDraft,
  accessPayload,
  companyMailboxes,
  effectiveAccess,
  exceptionCount,
  isUsable,
  managesMailbox,
  myReach,
  ownershipCandidates,
  personalTotal,
  reachForMember,
  whoCanReach,
  withEveryone,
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
const VIC = 'u-vic';

const MEMBERS = [
  { userId: ME, role: 'owner', email: 'ada@example.com', displayName: 'Ada', joinedAt: '2026-09-01T00:00:00.000Z' },
  { userId: KARI, role: 'member', email: 'kari@example.com', displayName: 'Kari', joinedAt: '2026-09-02T00:00:00.000Z' },
  { userId: VIC, role: 'member', email: 'vic@example.com', displayName: 'Vic', joinedAt: '2026-09-03T00:00:00.000Z' },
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
  inbox('ib-ada', 'ada@example.com', ME, 'private'),
];
// support@: everyone can send, Vic can only read (a former viewer).
// info@: chosen people only, Kari can send; the owner is not on it.
const SUPPORT = { id: 'ib-support', email: 'support@example.com', name: null, ownerUserId: ME, myAccess: 'send', everyoneAccess: 'send', grants: [{ userId: VIC, access: 'read' }] };
const INFO = { id: 'ib-info', email: 'info@example.com', name: null, ownerUserId: KARI, myAccess: null, everyoneAccess: null, grants: [{ userId: KARI, access: 'send' }] };
const ACCESS = [SUPPORT, INFO];
const COUNTS = { [ME]: 1, [KARI]: 2 };
// What the owner gets for info@ on the Inboxes page: metadata only.
const HIDDEN = [{ id: 'ib-info', address: 'info@example.com', label: 'info', provider: 'imap', status: 'active', parked: false, ownerName: 'Kari', ownerUserId: KARI }];

// ---------------------------------------------------------------- pure rules

test('rules: a person\'s own row overrides the everyone level both ways', () => {
  assert.equal(effectiveAccess(SUPPORT, KARI), 'send', 'everyone can send');
  assert.equal(effectiveAccess(SUPPORT, VIC), 'read', 'Vic only reads');
  assert.equal(effectiveAccess({ ...SUPPORT, everyoneAccess: 'read', grants: [{ userId: KARI, access: 'send' }] }, KARI), 'send');
  assert.equal(effectiveAccess(INFO, ME), null, 'chosen people only, not chosen');
  assert.equal(effectiveAccess(INFO, KARI), 'send');
});

test('rules: what Kari and Vic can reach; personal mailboxes are a count only', () => {
  const kari = reachForMember(MEMBERS[1], ACCESS, COUNTS);
  assert.deepEqual(kari.company.map((m) => [m.email, m.access]), [['info@example.com', 'send'], ['support@example.com', 'send']]);
  assert.equal(kari.personalCount, 2);
  const vic = reachForMember(MEMBERS[2], ACCESS, COUNTS);
  assert.deepEqual(vic.company.map((m) => [m.email, m.access]), [['support@example.com', 'read']]);
  assert.equal(vic.personalCount, 0);
  assert.equal(personalTotal(COUNTS), 3);
});

test('rules: who can reach a company mailbox', () => {
  const who = whoCanReach(SUPPORT, MEMBERS);
  assert.deepEqual(who.send.map((m) => m.userId), [ME, KARI]);
  assert.deepEqual(who.read.map((m) => m.userId), [VIC]);
  assert.deepEqual(whoCanReach(INFO, MEMBERS).send.map((m) => m.userId), [KARI]);
});

test('rules: my own view never lists someone else\'s personal mailbox, and shows my level', () => {
  const mine = myReach(KARI, [...INBOXES, inbox('ib-kari', 'kari@example.com', KARI, 'private')], { 'ib-support': 'read', 'ib-kari': 'send' });
  assert.deepEqual(mine.own.map((m) => m.email), ['kari@example.com']);
  assert.deepEqual(mine.shared.map((m) => [m.email, m.access]), [['support@example.com', 'read']]);
});

test('rules: a pending company mailbox is listed and marked pending; a parked one is not listed', () => {
  const pending = { ...SUPPORT, id: 'ib-new', email: 'new@example.com', status: 'pending' };
  const parked = { ...SUPPORT, id: 'ib-park', email: 'parked@example.com', parked: true };
  const failing = { ...SUPPORT, id: 'ib-err', email: 'failing@example.com', status: 'error' };
  assert.equal(isUsable(pending), false);
  assert.equal(isUsable(parked), false);
  assert.equal(isUsable(failing), true, 'a failing login is still a connected mailbox');
  assert.equal(isUsable(null), false);
  const all = [...ACCESS, pending, parked, failing];
  const listed = companyMailboxes(all);
  assert.deepEqual(listed.map((m) => m.email), ['failing@example.com', 'info@example.com', 'new@example.com', 'support@example.com']);
  assert.deepEqual(listed.filter((m) => m.pending).map((m) => m.email), ['new@example.com']);
  const kari = reachForMember(MEMBERS[1], all, COUNTS).company;
  assert.deepEqual(kari.map((m) => [m.email, m.pending]), [['failing@example.com', false], ['info@example.com', false], ['new@example.com', true], ['support@example.com', false]]);
  // The member's own view: a pending company mailbox they can read is listed
  // (as on the Inboxes page); their own pending personal one is not yet.
  const mine = myReach(KARI, [
    ...INBOXES,
    { ...inbox('ib-kp', 'kari.pending@example.com', KARI, 'private'), status: 'pending' },
    { ...inbox('ib-sp', 'support2@example.com', ME, 'company'), status: 'pending' },
  ], { 'ib-sp': 'read' });
  assert.deepEqual(mine.own, []);
  assert.deepEqual(mine.shared.map((m) => [m.email, m.access, m.pending]), [['support@example.com', 'send', false], ['support2@example.com', 'read', true]]);
});

test('rules: exceptions are members whose own level differs from the everyone level', () => {
  assert.equal(exceptionCount(SUPPORT, MEMBERS), 1, 'Vic only reads');
  assert.equal(exceptionCount({ ...SUPPORT, grants: [{ userId: VIC, access: 'send' }] }, MEMBERS), 0, 'a row equal to everyone is no exception');
  assert.equal(exceptionCount({ ...SUPPORT, grants: [{ userId: 'u-gone', access: 'read' }] }, MEMBERS), 0, 'only current members count');
  assert.equal(exceptionCount(INFO, MEMBERS), 0, 'chosen people only has no exceptions');
});

test('rules: who manages a mailbox: company is owner/admin only, personal is its owner only', () => {
  const company = { visibility: 'company', ownerUserId: KARI };
  const kariOwn = { visibility: 'private', ownerUserId: KARI };
  assert.equal(managesMailbox(company, 'owner', ME), true);
  assert.equal(managesMailbox(company, 'admin', VIC), true);
  assert.equal(managesMailbox(company, 'member', KARI), false, 'even the member who connected it');
  assert.equal(managesMailbox(kariOwn, 'member', KARI), true);
  assert.equal(managesMailbox(kariOwn, 'owner', ME), false);
  assert.equal(managesMailbox(kariOwn, 'viewer', KARI), false);
  assert.equal(managesMailbox(null, 'owner', ME), false);
});

test('rules: anyone but the owner can be made owner', () => {
  assert.deepEqual(ownershipCandidates(MEMBERS, ME).map((m) => m.userId), [KARI, VIC]);
});

test('rules: the save payload holds only what changed, and no row where the everyone level says it', () => {
  const draft = accessDraft(SUPPORT, MEMBERS);
  assert.deepEqual(draft, { everyone: 'send', levels: { [ME]: 'send', [KARI]: 'send', [VIC]: 'read' } });
  assert.equal(accessPayload(SUPPORT, draft), null, 'nothing changed');
  assert.deepEqual(accessPayload(SUPPORT, { ...draft, levels: { ...draft.levels, [KARI]: 'read' } }), { grants: [{ user_id: KARI, access: 'read' }] });
  // Vic back to the everyone level: his row goes.
  assert.deepEqual(accessPayload(SUPPORT, { ...draft, levels: { ...draft.levels, [VIC]: 'send' } }), { grants: [{ user_id: VIC, access: null }] });
  // Everyone can read: Vic's row is no longer needed; the senders keep sending.
  const readAll = withEveryone(draft, 'read');
  assert.deepEqual(readAll.levels, { [ME]: 'read', [KARI]: 'read', [VIC]: 'read' });
  assert.deepEqual(accessPayload(SUPPORT, readAll), { everyone_access: 'read', grants: [{ user_id: VIC, access: null }] });
  // Chosen people only: nobody loses access by the switch alone.
  const chosen = withEveryone(draft, null);
  assert.deepEqual(accessPayload(SUPPORT, chosen), {
    everyone_access: null,
    grants: [{ user_id: ME, access: 'send' }, { user_id: KARI, access: 'send' }],
  });
});

// ---------------------------------------------------------------- the page

async function render(t, { route = 'members', userRole = 'owner', me = ME, inboxes = INBOXES, hiddenInboxes = HIDDEN, mailboxAccess = ACCESS, personalCounts = COUNTS, myInboxAccess = { 'ib-support': 'send', 'ib-ada': 'send' }, fetchImpl = null } = {}) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl ?? (async () => ({ ok: true, status: 200, json: async () => ({}) }));
  const view = await mount(createElement(AppLocaleProvider, null,
    createElement(DashboardApp, {
      initialRoute: route,
      user: { displayName: 'Me', email: 'me@example.com', initials: 'M', id: me },
      workspace: { id: WS, slug: 'acme', plan: 'pro', compedScale: null, displayName: 'Acme', isOwner: userRole === 'owner', draftEditorEnabled: false, draftEditorHidden: false, hiddenInboxes, mailboxAccess, personalCounts, myInboxAccess },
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
const setSelect = async (select, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  await flush(() => {
    setter.call(select, value);
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
};
const buttonIn = (node, label) => [...node.querySelectorAll('button')].find((b) => b.textContent === label);
const openMailbox = async (view, address) => {
  byAria(view, A.whoAria.replace('{mailbox}', address)).click();
  await flush();
  return dialog(view);
};
const recorder = (answer) => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : null });
    const a = answer(url, init);
    return { ok: a.ok ?? true, status: a.status ?? 200, json: async () => a.body ?? {} };
  };
  return { calls, fetchImpl };
};

test('owner: every company mailbox with how it is shared, never a personal one', async (t) => {
  const view = await render(t);
  const card = view.container.querySelector('[data-testid="company-mailboxes"]');
  assert.ok(card, 'company mailboxes card shown');
  const row = (id) => card.querySelector(`[data-mailbox="${id}"]`).textContent;
  assert.ok(row('ib-support').includes(`${A.sharedSend}, 1 exception`), 'Vic has his own level');
  assert.ok(row('ib-support').includes('2 can send, 1 can read only'));
  assert.ok(row('ib-info').includes(A.sharedChosen));
  assert.ok(row('ib-info').includes('1 can send, 0 can read only'));
  assert.equal(card.textContent.includes('ada@example.com'), false, 'personal mailboxes are never listed');
  assert.ok(card.querySelector('.sub').textContent.includes('3 personal mailboxes are not listed'));
});

test('owner: a pending company mailbox is in the card with a pending label, and in Kari\'s reach', async (t) => {
  const PENDING = { id: 'ib-pend', email: 'pending@example.com', name: null, ownerUserId: ME, status: 'pending', parked: false, myAccess: 'send', everyoneAccess: 'read', grants: [] };
  const view = await render(t, { mailboxAccess: [...ACCESS, PENDING] });
  const card = view.container.querySelector('[data-testid="company-mailboxes"]');
  const row = card.querySelector('[data-mailbox="ib-pend"]');
  assert.ok(row, 'the pending mailbox is listed');
  assert.equal(row.querySelector('[data-pending]').textContent, dashboard.inboxes.statusPending);
  assert.ok(row.textContent.includes(A.sharedRead));
  assert.equal(card.querySelector('[data-mailbox="ib-support"] [data-pending]'), null);
  byAria(view, A.reachOfAria.replace('{name}', 'Kari')).click();
  await flush();
  const li = [...dialog(view).querySelectorAll('li')].find((x) => x.textContent.includes('pending@example.com'));
  assert.ok(li, 'in what Kari can reach');
  assert.equal(li.querySelector('[data-access]').dataset.access, 'read');
  assert.ok(li.querySelector('[data-pending]'));
});

test('owner says "Kari can read support@ but cannot send": Save PUTs only that row', async (t) => {
  const { calls, fetchImpl } = recorder(() => ({ body: { everyone_access: 'send', grants: [{ user_id: VIC, access: 'read' }, { user_id: KARI, access: 'read' }] } }));
  const view = await render(t, { fetchImpl });
  const d = await openMailbox(view, 'support@example.com');
  assert.ok(d.textContent.includes(A.mailboxTitle.replace('{mailbox}', 'support@example.com')));
  const kari = d.querySelector(`select[aria-label="${A.levelFor.replace('{name}', 'Kari')}"]`);
  assert.equal(kari.value, 'send', 'defaults to what Kari has now');
  assert.equal(d.querySelector(`select[aria-label="${A.levelFor.replace('{name}', 'Vic')}"]`).value, 'read');
  assert.equal([...kari.options].some((o) => o.value === ''), false, 'no "No access" while everyone can send');
  assert.ok(buttonIn(d, A.save).disabled, 'nothing to save yet');
  await setSelect(kari, 'read');
  buttonIn(dialog(view), A.save).click();
  await waitFor(() => calls.some((c) => c.method === 'PUT'));
  const put = calls.find((c) => c.method === 'PUT');
  assert.equal(put.url, '/api/inboxes/ib-support/access');
  assert.deepEqual(put.body, { grants: [{ user_id: KARI, access: 'read' }] });
  await waitFor(() => dialog(view) === null);
  const row = view.container.querySelector('[data-mailbox="ib-support"]').textContent;
  assert.ok(row.includes('1 can send, 2 can read only'), 'the table follows without a reload');
});

test('chosen people only: "No access" is offered and the switch is sent', async (t) => {
  const { calls, fetchImpl } = recorder(() => ({ body: { everyone_access: null, grants: [] } }));
  const view = await render(t, { fetchImpl });
  const d = await openMailbox(view, 'support@example.com');
  await setSelect(d.querySelector(`select[aria-label="${A.sharedWith}"]`), '');
  const vic = dialog(view).querySelector(`select[aria-label="${A.levelFor.replace('{name}', 'Vic')}"]`);
  assert.ok([...vic.options].some((o) => o.value === ''), '"No access" offered');
  await setSelect(vic, '');
  buttonIn(dialog(view), A.save).click();
  await waitFor(() => calls.some((c) => c.method === 'PUT'));
  assert.deepEqual(calls.find((c) => c.method === 'PUT').body, {
    everyone_access: null,
    grants: [{ user_id: ME, access: 'send' }, { user_id: KARI, access: 'send' }, { user_id: VIC, access: null }],
  });
});

test('an admin who is not on a mailbox adds themselves; the note says it is audit-logged', async (t) => {
  const { calls, fetchImpl } = recorder(() => ({ body: { everyone_access: null, grants: [{ user_id: KARI, access: 'send' }, { user_id: ME, access: 'send' }] } }));
  const view = await render(t, { fetchImpl });
  const d = await openMailbox(view, 'info@example.com');
  assert.ok(d.textContent.includes(A.addMeNote));
  buttonIn(d, A.addMe).click();
  await flush();
  assert.equal(buttonIn(dialog(view), A.addMe), undefined, 'gone once added');
  buttonIn(dialog(view), A.save).click();
  await waitFor(() => calls.some((c) => c.method === 'PUT'));
  assert.deepEqual(calls.find((c) => c.method === 'PUT').body, { grants: [{ user_id: ME, access: 'send' }] });
});

test('a refused save is one line in the dialog, which stays open', async (t) => {
  const { fetchImpl } = recorder(() => ({ ok: false, status: 400, body: { error: 'Everyone listed must be a member of this workspace.' } }));
  const view = await render(t, { fetchImpl });
  const d = await openMailbox(view, 'support@example.com');
  await setSelect(d.querySelector(`select[aria-label="${A.levelFor.replace('{name}', 'Kari')}"]`), 'read');
  buttonIn(dialog(view), A.save).click();
  await waitFor(() => dialog(view)?.querySelector('[role="alert"]')?.textContent === 'Everyone listed must be a member of this workspace.');
});

test('Advanced: make a company mailbox personal for one member', async (t) => {
  const { calls, fetchImpl } = recorder(() => ({ body: { visibility: 'private', owner_user_id: KARI } }));
  const view = await render(t, { fetchImpl });
  const d = await openMailbox(view, 'support@example.com');
  assert.ok(d.querySelector('details summary').textContent.includes(A.advanced));
  await setSelect(d.querySelector(`select[aria-label="${A.makePersonalSelect}"]`), KARI);
  buttonIn(dialog(view), A.makePersonalButton).click();
  await waitFor(() => calls.some((c) => c.method === 'PATCH'));
  const patch = calls.find((c) => c.method === 'PATCH');
  assert.equal(patch.url, '/api/inboxes/ib-support/visibility');
  assert.deepEqual(patch.body, { visibility: 'private', owner_user_id: KARI });
  await waitFor(() => view.container.querySelector('[data-mailbox="ib-support"]') === null);
  assert.ok(view.container.querySelector('[data-testid="company-mailboxes"] .sub').textContent.includes('4 personal mailboxes'));
});

test('owner: one click answers "what can Kari reach?", with personal mailboxes as a count only', async (t) => {
  const view = await render(t);
  byAria(view, A.reachOfAria.replace('{name}', 'Kari')).click();
  await flush();
  const d = dialog(view);
  assert.ok(d.textContent.includes('What Kari can reach'));
  assert.ok(d.textContent.includes('info@example.com'));
  assert.ok(d.textContent.includes('Kari has 2 personal mailboxes. Only Kari can open them.'));
  assert.equal(d.querySelectorAll('[data-access="send"]').length, 2);
});

test('Vic reads support@ only', async (t) => {
  const view = await render(t);
  byAria(view, A.reachOfAria.replace('{name}', 'Vic')).click();
  await flush();
  const d = dialog(view);
  assert.equal(d.querySelectorAll('[data-access="read"]').length, 1);
  assert.equal(d.querySelectorAll('[data-access="send"]').length, 0);
  assert.equal(d.textContent.includes('info@example.com'), false);
});

test('dialogs take focus and close on Escape', async (t) => {
  const view = await render(t);
  await openMailbox(view, 'support@example.com');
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

test('member: sees what is shared with them at their level and their own, no admin card, no reach column', async (t) => {
  const view = await render(t, {
    userRole: 'member',
    me: VIC,
    hiddenInboxes: [],
    mailboxAccess: [{ ...SUPPORT, myAccess: 'read', grants: null }],
    personalCounts: { [VIC]: 1 },
    myInboxAccess: { 'ib-support': 'read', 'ib-vic': 'send' },
    inboxes: [INBOXES[0], inbox('ib-vic', 'vic.private@example.com', VIC, 'private')],
  });
  const card = view.container.querySelector('[data-testid="my-access"]');
  assert.ok(card);
  assert.ok(card.textContent.includes(A.sharedHeading));
  const shared = [...card.querySelectorAll('li')].find((li) => li.textContent.includes('support@example.com'));
  assert.equal(shared.querySelector('[data-access]').dataset.access, 'read');
  assert.ok(card.textContent.includes('vic.private@example.com'));
  assert.equal(view.container.querySelector('[data-testid="company-mailboxes"]'), null);
  assert.equal(text(view).includes(A.colReach), false);
  assert.equal(view.container.querySelector('[data-testid="ownership-card"]'), null);
});

test('the Viewer role is gone: not in the roles guide, the invite picker or the role picker', async (t) => {
  const view = await render(t);
  const guide = view.container.querySelector('[data-testid="roles-guide"]').textContent;
  assert.equal(guide.includes(dashboard.members.roleViewer), false);
  assert.equal(view.container.querySelector('[data-testid="invite-role-hint"]').textContent, dashboard.members.roles.member);
  const values = [...view.container.querySelectorAll('select option')].map((o) => o.value);
  assert.equal(values.includes('viewer'), false);
  assert.ok(values.includes('member'));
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
  assert.deepEqual([...select.options].map((o) => o.value), ['', KARI, VIC], 'every member but the owner');
  await setSelect(select, KARI);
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

test('removing a member updates the personal-mailbox count and the access rows without a reload', async (t) => {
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
  assert.ok(view.container.querySelector('[data-mailbox="ib-info"]').textContent.includes('0 can send, 0 can read only'));
});

// ------------------------------------------------- Inboxes page: who manages

test('inboxes page: a member gets no Disconnect on a company mailbox (even one they can send from), only on their own', async (t) => {
  const view = await render(t, {
    route: 'inboxes',
    userRole: 'member',
    me: KARI,
    hiddenInboxes: [],
    myInboxAccess: { 'ib-support': 'send', 'ib-kari': 'send' },
    inboxes: [INBOXES[0], inbox('ib-kari', 'kari.private@example.com', KARI, 'private')],
  });
  const disconnects = () => [...view.container.querySelectorAll(`[aria-label="${dashboard.inboxes.disconnectInbox}"]`)];
  const rowOf = (node) => node.closest('tr, article');
  const owners = disconnects().map((b) => rowOf(b)?.textContent ?? '');
  assert.ok(owners.length > 0, 'Disconnect is there for her own mailbox');
  assert.ok(owners.every((txt) => txt.includes('kari.private@example.com')), 'and only there');
  assert.equal(owners.some((txt) => txt.includes('support@example.com')), false);
});

test('inboxes page: the owner can disconnect the company mailbox', async (t) => {
  const view = await render(t, { route: 'inboxes', hiddenInboxes: [] });
  const rows = [...view.container.querySelectorAll(`[aria-label="${dashboard.inboxes.disconnectInbox}"]`)].map((b) => b.closest('tr, article')?.textContent ?? '');
  assert.ok(rows.some((txt) => txt.includes('support@example.com')));
});

test('owner approves a quote for the selected member before they connect', async (t) => {
  const calls = [];
  const view = await render(t, { fetchImpl: async (url, options) => {
    if (url !== '/api/stripe/member-mailbox') return { ok: true, json: async () => ({}) };
    calls.push(JSON.parse(options.body));
    return { ok: true, json: async () => calls.length === 1
      ? { quote: { token: 'signed', due: '$2.95', rate: '$3', copy: {} } }
      : { expires: Date.now() + 600000 } };
  } });
  const proto = window.HTMLDialogElement.prototype;
  if (!proto.showModal) proto.showModal = function () { this.open = true; };
  if (!proto.close) proto.close = function () { this.open = false; };
  await flush(() => buttonIn(view.container, dashboard.members.mailboxAction).click());
  assert.equal(view.container.querySelector('dialog h2')?.textContent, 'Approve one mailbox for kari@example.com?');
  assert.deepEqual(calls, [{ workspaceId: WS, memberId: KARI }]);
  await flush(() => buttonIn(view.container, 'Approve $2.95').click());
  assert.deepEqual(calls[1], { workspaceId: WS, memberId: KARI, token: 'signed' });
  assert.ok(text(view).includes('Approved. Connect before'));
});
