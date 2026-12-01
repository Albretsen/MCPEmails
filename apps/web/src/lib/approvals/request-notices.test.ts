// ---------------------------------------------------------------------------
// Approve held sends from email or Slack (MCPE-12): who is asked, what the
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
  assert.equal(approverFilter({ id: 'a', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox: { visibility: 'private', owner_user_id: null } }), null);
});

test('a recipient-rule hold on a personal mailbox still goes to its owner alone (MCPE-4)', () => {
  const held: any = { id: 'a', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: 'recipient_rule', inbox: { visibility: 'private', owner_user_id: 'u-owner' } };
  assert.deepEqual(approverFilter(held), { userIds: ['u-owner'] });
  assert.equal(slackAllowed(held), false);
});

test('a company mailbox: owners and admins, and Slack', () => {
  const held: any = { id: 'a', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox: { visibility: 'company', owner_user_id: 'x' } };
  assert.deepEqual(approverFilter(held), { roles: ['owner', 'admin'] });
  assert.equal(slackAllowed(held), true);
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

test('an email link works for its person only, once, until it expires', () => {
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

test('the email carries recipients, subject and body, escaped, and both links', () => {
  const email = composeRequestEmail(model(), { approve: 'https://mcpemails.test/approvals/link/T?d=approve', reject: 'https://mcpemails.test/approvals/link/T?d=reject' }, 'unsub-token');
  assert.equal(email.subject, 'A send from sales@example.com needs your approval');
  assert.equal(email.subject.includes('Quote'), false, 'the held subject stays out of the subject line');
  assert.match(email.text, /To: buyer@example\.org/);
  assert.match(email.text, /Subject: Quote <b>Q4<\/b>/);
  assert.match(email.text, /price is <script>/);
  assert.match(email.text, /Approve: https:\/\/mcpemails\.test\/approvals\/link\/T\?d=approve/);
  assert.match(email.text, /Reject: https:\/\/mcpemails\.test\/approvals\/link\/T\?d=reject/);
  assert.equal(email.html.includes('<script>'), false);
  assert.equal(email.html.includes('<b>Q4</b>'), false);
  assert.match(email.html, /&lt;script&gt;/);
  assert.match(email.html, /approvals\/link\/T\?d=approve/);
  assert.match(email.html, /approvals\/link\/T\?d=reject/);
  assert.match(email.unsubscribe, /c=approval_notices/);
});

test('a redacted view stays redacted in the email', () => {
  const email = composeRequestEmail(
    model({ subject: '', recipients: { to: [], cc: [], bcc: [], bcc_count: 0 }, body: { text: null, html: null, truncated: false, unavailable: 'withheld_private' } }),
    { approve: 'a', reject: 'r' },
    'u',
  );
  assert.equal(/Subject:/.test(email.text), false);
  assert.match(email.text, /private mailbox/);
});

test('a long body is clipped and says so', () => {
  const email = composeRequestEmail(model({ body: { text: 'x'.repeat(9000), html: null, truncated: false, unavailable: null } }), { approve: 'a', reject: 'r' }, 'u');
  assert.match(email.text, /longer than this/);
  assert.ok(email.text.length < 7000);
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
    mintLink: async (args: any) => {
      minted.push(args);
      return `${'A'.repeat(40)}${String(minted.length).padStart(3, '0')}`;
    },
    slackWebhook: async () => opts.webhook ?? null,
    logEvent: async (payload: any, status: string) => { events.push({ payload, status }); },
  };
  return { store, minted, events };
}

test('dispatch: a company mailbox emails each owner and admin with their own link, and posts once to Slack', async () => {
  const held = { id: 'a-1', workspace_id: 'w', status: 'pending', expires_at: '2026-12-02T10:00:00.000Z', hold_reason: null, inbox: { visibility: 'company', owner_user_id: 'u-m' } };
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
  assert.deepEqual(minted.map((m) => [m.channel, m.userId]), [['email', 'u-o'], ['email', 'u-a'], ['slack', null]]);
  assert.ok(minted.every((m) => m.expiresAt === held.expires_at), 'links expire with the hold');
  assert.equal(posts.length, 1);
  assert.equal(summary.emailed, 2);
  assert.equal(summary.slacked, 1);
  assert.equal(events[0].status, 'sent');
  // Each email has its own token: one person's link is not in another's email.
  const tokenOf = (s: any) => /approvals\/link\/([A-Za-z0-9_-]+)\?d=approve/.exec(s.text)?.[1];
  assert.notEqual(tokenOf(sent[0]), tokenOf(sent[1]));
});

test('dispatch: a private mailbox emails its owner only and posts nothing to Slack', async () => {
  const held = { id: 'a-2', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox: { visibility: 'private', owner_user_id: 'u-m' } };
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
  assert.deepEqual(minted.map((m) => m.channel), ['email']);
});

test('dispatch: someone the review page would not let decide gets nothing', async () => {
  const held = { id: 'a-3', workspace_id: 'w', status: 'pending', expires_at: null, hold_reason: null, inbox: { visibility: 'company', owner_user_id: 'x' } };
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
  const held = { id: 'a-4', workspace_id: 'w', status: 'approved', expires_at: null, hold_reason: null, inbox: null };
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
