// ---------------------------------------------------------------------------
// Notify approvers by email or Slack (MCPE-12): who is asked, what the
// email and the Slack message say, and who may use a link.
//
// Run with: npm run test:approval-requests
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NEXT_PUBLIC_APP_URL = 'https://mcpemails.test';

const {
  approverFilter,
  composeRequestEmail,
  dispatchApprovalRequests,
  slackAllowed,
} = await import('./request-notices.ts');
const { approvalAccess } = await import('./access.ts');
const { checkLink, hashLinkToken, isLinkTokenShape, linkPath, newLinkToken } = await import('./request-links.ts');
const { isSlackWebhookUrl, maskSlackWebhook, slackRequestMessage } = await import('./slack.ts');

/* eslint-disable @typescript-eslint/no-explicit-any */

function model(overrides: Record<string, any> = {}): any {
  return {
    id: 'a-1',
    operation: 'email_send',
    status: 'pending',
    state: 'pending',
    created_at: '2026-12-01T10:00:00.000Z',
    decided_at: null,
    decided_via: null,
    decided_by_label: null,
    expires_at: '2026-12-02T10:00:00.000Z',
    send_at: null,
    identity: { inbox_id: 'inbox-1', email_address: 'sales@example.com', display_name: null, provider: 'imap', service: null },
    recipients: { to: ['buyer@example.org'], cc: [], bcc: [], bcc_count: 0 },
    revision: 1,
    reply_to: [],
    approvable: true,
    subject: 'Quote <b>Q4</b>',
    attachment_count: 0,
    forward_carries_original: false,
    attachments: [],
    body: { text: 'Hello,\nprice is <script>alert(1)</script>.', html: null, truncated: false, unavailable: null },
    provider: { labelKey: 'smtp', route: 'x', caveatKeys: [] },
    role: 'owner',
    canDecide: true,
    recipientsResolvedAtSend: false,
    kind: 'ai_send',
    rule_name: null,
    delivery: null,
    wait_reason: null,
    ...overrides,
  };
}

// --- who is asked ----------------------------------------------------------

test('a private mailbox: its owner alone, never the admins', () => {
  const held: any = { id: 'a', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox: { visibility: 'private', owner_user_id: 'u-owner' } };
  assert.deepEqual(approverFilter(held), { userIds: ['u-owner'] });
  assert.equal(slackAllowed(held), false, 'a private mailbox never goes to a channel');
});

test('a private mailbox with no owner asks nobody', () => {
  assert.equal(approverFilter({ id: 'a', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox_id: 'i', inbox: { visibility: 'private', owner_user_id: null, everyone_access: null } }), null);
});

test('a recipient-rule hold on a personal mailbox still goes to its owner alone (MCPE-4)', () => {
  const held: any = { id: 'a', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: 'recipient_rule', inbox: { visibility: 'private', owner_user_id: 'u-owner' } };
  assert.deepEqual(approverFilter(held), { userIds: ['u-owner'] });
  assert.equal(slackAllowed(held), false);
});

test('a company mailbox shared with everyone: owners and admins, and Slack', () => {
  const held: any = { id: 'a', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox: { visibility: 'company', owner_user_id: 'x', everyone_access: 'send' } };
  assert.deepEqual(approverFilter(held), { roles: ['owner', 'admin'] });
  assert.equal(slackAllowed(held), true);
  assert.equal(slackAllowed({ ...held, inbox: { ...held.inbox, everyone_access: 'read' } }), true, 'everyone can read: the channel may see it');
});

test('a company mailbox shared with chosen people never goes to Slack', () => {
  const held: any = { id: 'a', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox: { visibility: 'company', owner_user_id: 'x', everyone_access: null } };
  assert.deepEqual(approverFilter(held), { roles: ['owner', 'admin'] });
  assert.equal(slackAllowed(held), false);
  assert.equal(slackAllowed({ ...held, inbox: { visibility: 'company', owner_user_id: 'x' } }), false, 'an unknown level fails closed');
});

test('a send with no mailbox may go to Slack (role rule only)', () => {
  assert.equal(slackAllowed({ id: 'a', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox_id: null, inbox: null }), true);
});

test('the Slack link page shows an owner or admin outside a chosen-people mailbox metadata only', () => {
  const chosen = { visibility: 'company', owner_user_id: 'u-x', everyone_access: null } as any;
  for (const role of ['owner', 'admin']) {
    assert.deepEqual(approvalAccess(role, 'u-o', chosen, null, false), { hidden: false, redacted: true, canDecide: true });
  }
  assert.deepEqual(approvalAccess('member', 'u-m', chosen, null, false), { hidden: true, redacted: false, canDecide: false });
  assert.deepEqual(approvalAccess('admin', 'u-a', chosen, null, true), { hidden: false, redacted: false, canDecide: true });
});

// --- links -----------------------------------------------------------------

test('a token is 43 base64url characters and only its hash is kept', () => {
  const { token, hash } = newLinkToken();
  assert.equal(isLinkTokenShape(token), true);
  assert.equal(hash, hashLinkToken(token));
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(hash.includes(token), true);
  assert.equal(isLinkTokenShape('short'), false);
  assert.equal(isLinkTokenShape(`${token}/../x`), false);
  assert.equal(linkPath(token, 'approve'), `/approvals/link/${token}?d=approve`);
});

test('a legacy email link works for its person only, once, until it expires', () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const link: any = { id: 'l', approval_id: 'a', workspace_id: 'w', user_id: 'u-1', channel: 'email', expires_at: future, used_at: null };
  assert.equal(checkLink(link, 'u-1').ok, true);
  assert.deepEqual(checkLink(link, 'u-2'), { ok: false, reason: 'other_person' });
  assert.deepEqual(checkLink({ ...link, used_at: new Date().toISOString() }, 'u-1'), { ok: false, reason: 'used' });
  assert.deepEqual(checkLink({ ...link, expires_at: new Date(Date.now() - 1000).toISOString() }, 'u-1'), { ok: false, reason: 'expired' });
  assert.deepEqual(checkLink(null, 'u-1'), { ok: false, reason: 'unknown' });
});

test('a Slack link names no person: any signed-in user passes the link check (the role check follows)', () => {
  const link: any = { id: 'l', approval_id: 'a', workspace_id: 'w', user_id: null, channel: 'slack', expires_at: new Date(Date.now() + 60_000).toISOString(), used_at: null };
  assert.equal(checkLink(link, 'anyone').ok, true);
});

// --- the email -------------------------------------------------------------

test('the email sends reviewers to the signed-in dashboard without a decision link', () => {
  const email = composeRequestEmail('unsub-token');
  assert.equal(email.subject, 'A message is waiting for approval');
  assert.match(email.text, /^https:\/\/mcpemails\.test\/dashboard\/approvals$/m);
  assert.match(email.html, /href="https:\/\/mcpemails\.test\/dashboard\/approvals"/);
  for (const part of [email.text, email.html]) {
    assert.doesNotMatch(part, /approvals\/link|\?d=approve|\?d=reject/);
    assert.match(part, /Sign in to MCPEmails/);
    assert.match(part, /unsub-token/);
  }
  assert.match(email.unsubscribe, /c=approval_notices/);
});

// --- Slack -----------------------------------------------------------------

test('only Slack webhook URLs are accepted, and the saved one is masked', () => {
  assert.equal(isSlackWebhookUrl('https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX'), true);
  assert.equal(isSlackWebhookUrl('http://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX'), false);
  assert.equal(isSlackWebhookUrl('https://hooks.slack.com.evil.test/services/T000/B000/XXXX'), false);
  assert.equal(isSlackWebhookUrl('https://example.com/services/T000/B000/XXXXXXXXXXXX'), false);
  assert.equal(maskSlackWebhook('https://hooks.slack.com/services/T000/B000/SECRET'), 'hooks.slack.com/services/T000/…');
});

test('nothing in a held message can mention a channel or form a link in Slack', () => {
  const message: any = slackRequestMessage({
    inbox: 'sales@example.com',
    operation: 'email_send',
    to: ['<!channel>'],
    cc: [],
    bccCount: 0,
    subject: '<https://evil.test|click>',
    body: '<!here> hi',
    deadline: null,
    approveUrl: 'https://mcpemails.test/approvals/link/T?d=approve',
    rejectUrl: 'https://mcpemails.test/approvals/link/T?d=reject',
  });
  const json = JSON.stringify(message);
  assert.equal(json.includes('<!channel>'), false);
  assert.equal(json.includes('<https://evil.test'), false);
  const bodyBlock = message.blocks.find((b: any) => b.text?.type === 'plain_text');
  assert.equal(bodyBlock.text.text, '<!here> hi', 'the body is plain_text, which Slack never formats');
  const actions = message.blocks.find((b: any) => b.type === 'actions');
  assert.deepEqual(actions.elements.map((e: any) => e.url), [
    'https://mcpemails.test/approvals/link/T?d=approve',
    'https://mcpemails.test/approvals/link/T?d=reject',
  ]);
});

// --- the dispatcher --------------------------------------------------------

function fakeStore(opts: {
  held: any;
  members: Array<{ userId: string; role: string }>;
  reviews?: Record<string, any>;
  webhook?: string | null;
  /** Who can send from the mailbox; everyone when absent. */
  senders?: string[];
}) {
  const minted: any[] = [];
  const events: any[] = [];
  const store: any = {
    claim: async () => [{ approval_id: opts.held.id, workspace_id: opts.held.workspace_id }],
    heldSend: async () => opts.held,
    approvers: async (_w: string, filter: { userIds?: string[]; roles?: string[] }) =>
      opts.members
        .filter((m) => (!filter.userIds || filter.userIds.includes(m.userId)) && (!filter.roles || filter.roles.includes(m.role)))
        .map((m) => ({ userId: m.userId, email: `${m.userId}@example.com`, unsubscribeToken: `t-${m.userId}` })),
    review: async (_a: string, userId: string) => opts.reviews?.[userId] ?? model(),
    canSend: async (_i: string, userId: string) => !opts.senders || opts.senders.includes(userId),
    mintLink: async (args: any) => {
      minted.push(args);
      return `${'A'.repeat(40)}${String(minted.length).padStart(3, '0')}`;
    },
    slackWebhook: async () => opts.webhook ?? null,
    logEvent: async (payload: any, status: string) => { events.push({ payload, status }); },
  };
  return { store, minted, events };
}

test('dispatch: a company mailbox emails each owner and admin a generic notice and only creates a link for Slack', async () => {
  const held = { id: 'a-1', workspace_id: 'w', status: 'pending', expires_at: '2026-12-02T10:00:00.000Z', hold_reason: null, inbox_id: 'inbox-1', inbox: { visibility: 'company', owner_user_id: 'u-m', everyone_access: 'send' } };
  const { store, minted, events } = fakeStore({
    held,
    members: [{ userId: 'u-o', role: 'owner' }, { userId: 'u-a', role: 'admin' }, { userId: 'u-m', role: 'member' }],
    webhook: 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX',
  });
  const sent: any[] = [];
  const posts: any[] = [];
  const summary = await dispatchApprovalRequests(
    store,
    async (email) => { sent.push(email); return { ok: true, id: 'id' }; },
    async (url, message) => { posts.push({ url, message }); return { ok: true }; },
  );
  assert.deepEqual(sent.map((s) => s.to).sort(), ['u-a@example.com', 'u-o@example.com']);
  assert.equal(new Set(sent.map((s) => s.idempotencyKey)).size, 2);
  assert.deepEqual(minted.map((m) => [m.channel, m.userId]), [['slack', null]]);
  assert.ok(minted.every((m) => m.expiresAt === held.expires_at), 'links expire with the hold');
  assert.equal(posts.length, 1);
  assert.equal(summary.emailed, 2);
  assert.equal(summary.slacked, 1);
  assert.equal(events[0].status, 'sent');
  assert.match(JSON.stringify(posts), /sales@example\.com/);
  assert.match(JSON.stringify(posts), /price is/);
  for (const email of sent) {
    const body = JSON.stringify(email);
    assert.doesNotMatch(body, /sales@example|buyer@example|Quote|price is|2026-12-02|approvals\/link|a-1|inbox-1/);
    assert.match(email.idempotencyKey, /^approval-request-[0-9a-f]{64}$/);
    assert.match(email.text, /dashboard\/approvals/);
  }
});

test('dispatch: the person who renewed an expired request is not emailed, the others and Slack are', async () => {
  const held = { id: 'a-9', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, renewed_by: 'u-o', inbox_id: 'inbox-1', inbox: { visibility: 'company', owner_user_id: 'u-m', everyone_access: 'send' } };
  const { store } = fakeStore({
    held,
    members: [{ userId: 'u-o', role: 'owner' }, { userId: 'u-a', role: 'admin' }],
    webhook: 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX',
  });
  const sent: string[] = [];
  let posted = 0;
  await dispatchApprovalRequests(
    store,
    async (email) => { sent.push(email.to); return { ok: true, id: 'id' }; },
    async () => { posted += 1; return { ok: true }; },
  );
  assert.deepEqual(sent, ['u-a@example.com']);
  assert.equal(posted, 1);
});

test('dispatch: a private mailbox emails its owner only and posts nothing to Slack', async () => {
  const held = { id: 'a-2', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox_id: 'inbox-2', inbox: { visibility: 'private', owner_user_id: 'u-m', everyone_access: null } };
  const { store, minted } = fakeStore({
    held,
    members: [{ userId: 'u-o', role: 'owner' }, { userId: 'u-m', role: 'member' }],
    webhook: 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX',
  });
  const sent: any[] = [];
  let posted = 0;
  await dispatchApprovalRequests(
    store,
    async (email) => { sent.push(email); return { ok: true, id: 'id' }; },
    async () => { posted += 1; return { ok: true }; },
  );
  assert.deepEqual(sent.map((s) => s.to), ['u-m@example.com']);
  assert.equal(posted, 0);
  assert.deepEqual(minted, []);
  assert.doesNotMatch(JSON.stringify(sent), /sales@example|buyer@example|Quote|price is|approvals\/link/);
});

test('dispatch: a chosen-people mailbox posts nothing to Slack and no inbox information reaches email', async () => {
  const held = { id: 'a-5', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox_id: 'inbox-5', inbox: { visibility: 'company', owner_user_id: 'x', everyone_access: null } };
  const redacted = model({ subject: '', recipients: { to: [], cc: [], bcc: [], bcc_count: 0 }, body: { text: null, html: null, truncated: false, unavailable: 'withheld_private' } });
  const { store, minted, events } = fakeStore({
    held,
    // u-o can send; u-r is an admin with read access (the page shows content,
    // the email must not); u-n is an admin outside the mailbox (redacted page).
    members: [{ userId: 'u-o', role: 'owner' }, { userId: 'u-r', role: 'admin' }, { userId: 'u-n', role: 'admin' }, { userId: 'u-m', role: 'member' }],
    reviews: { 'u-n': redacted },
    senders: ['u-o'],
    webhook: 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX',
  });
  const sent: any[] = [];
  let posted = 0;
  const summary = await dispatchApprovalRequests(
    store,
    async (email) => { sent.push(email); return { ok: true, id: 'id' }; },
    async () => { posted += 1; return { ok: true }; },
  );
  assert.equal(posted, 0, 'nothing reaches the channel');
  assert.deepEqual(minted, []);
  assert.equal(summary.slacked, 0);
  assert.equal(events[0].payload.slack, 'none');
  const byTo = Object.fromEntries(sent.map((s) => [s.to, s]));
  assert.deepEqual(Object.keys(byTo).sort(), ['u-n@example.com', 'u-o@example.com', 'u-r@example.com']);
  for (const email of sent) {
    assert.doesNotMatch(JSON.stringify(email), /sales@example|buyer@example|Quote|price is|approvals\/link/);
    assert.match(email.text, /dashboard\/approvals/);
  }
});

test('dispatch: a read-only approver gets a generic email and cannot supply Slack content', async () => {
  const held = { id: 'a-6', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox_id: 'inbox-6', inbox: { visibility: 'company', owner_user_id: 'x', everyone_access: 'read' } };
  const { store, minted } = fakeStore({
    held,
    members: [{ userId: 'u-r', role: 'admin' }],
    senders: [],
    webhook: 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX',
  });
  const summary = await dispatchApprovalRequests(
    store,
    async (email) => {
      assert.doesNotMatch(JSON.stringify(email), /sales@example|buyer@example|Quote|price is/);
      return { ok: true, id: 'id' };
    },
    async () => assert.fail('Slack must not receive a read-only approver’s review'),
  );
  assert.equal(summary.emailed, 1);
  assert.equal(summary.failed, 0);
  assert.deepEqual(minted, []);
});

test('dispatch: someone the review page would not let decide gets nothing', async () => {
  const held = { id: 'a-3', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox_id: 'inbox-3', inbox: { visibility: 'company', owner_user_id: 'x', everyone_access: 'send' } };
  const { store } = fakeStore({
    held,
    members: [{ userId: 'u-o', role: 'owner' }, { userId: 'u-a', role: 'admin' }],
    reviews: { 'u-a': model({ canDecide: false }), 'u-o': 'not_found' },
  });
  const sent: any[] = [];
  await dispatchApprovalRequests(store, async (email) => { sent.push(email); return { ok: true, id: 'id' }; }, async () => ({ ok: true }));
  assert.equal(sent.length, 0);
});

test('dispatch: a send decided before the email went is skipped', async () => {
  const held = { id: 'a-4', workspace_id: 'w', status: 'approved', expires_at: null, hold_reason: null, inbox_id: null, inbox: null };
  const { store } = fakeStore({ held, members: [{ userId: 'u-o', role: 'owner' }] });
  const sent: any[] = [];
  const summary = await dispatchApprovalRequests(store, async (email) => { sent.push(email); return { ok: true, id: 'id' }; }, async () => ({ ok: true }));
  assert.equal(sent.length, 0);
  assert.equal(summary.skipped, 1);
});

test('dispatch: a failing claim answers zero, never throws', async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const summary = await dispatchApprovalRequests({ claim: async () => { throw new Error('down'); } } as any, async () => ({ ok: true, id: null }), async () => ({ ok: true }));
    assert.equal(summary.claimed, 0);
  } finally {
    console.error = original;
  }
});
