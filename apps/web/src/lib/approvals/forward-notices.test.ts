// ---------------------------------------------------------------------------
// The emails about rule forwards waiting for approval, and the counts of them.
// The claim itself is proven against Postgres in
// supabase/tests/forward_approval_notices.sql.
//
// Run with: npm run test:forward-notices
// ---------------------------------------------------------------------------
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.test';
process.env.ENCRYPTION_KEY ??= 'a'.repeat(64);

const {
  composeForwardNotice,
  dispatchForwardNotices,
  NOTICE_MAX_ATTEMPTS,
  NOTICE_LOOP_GUARD_HEADER,
} = await import('./forward-notices.ts');
const { waitingApprovals, waitingForRule, waitingLabel, APPROVAL_LIST_LIMIT } = await import('./waiting.ts');
const { SKIPPED_ID_PREFIX } = await import('../email/resend.ts');

/* eslint-disable @typescript-eslint/no-explicit-any */

const RULE = '11111111-1111-4111-8111-111111111111';
const TOKEN = '22222222-2222-4222-8222-222222222222';
const DEADLINE = '2026-11-07T10:00:00.000Z';

test('all forward emails link to a signed-in dashboard page without identifying a rule or message', async () => {
  const notices = ['queued', 'reminder', 'failed', 'receipt', 'coverage_paused'].map((kind) => ({
    id: kind, workspace_id: 'w1', triage_rule_id: RULE, no_approval_rule_id: 'private-rule-id', kind, attempts: 1,
    ruleName: 'Private invoices', addresses: ['books@example.test'], summary: 'Private subject',
  }));
  const { store, send, state } = harness({
    notices,
    recipients: [{ userId: 'u1', email: 'owner@example.test', unsubscribeToken: TOKEN }],
    waiting: { count: 81, expiringSoon: 3, deadline: DEADLINE, addresses: ['books@example.test'] },
  });
  const summary = await dispatchForwardNotices(store, send);
  assert.equal(summary.sent, notices.length);
  assert.deepEqual(state.sent.map((email) => email.subject), [
    'Forwarding approval needed',
    'Forwarding approval expires soon',
    'Forwarding needs your attention',
    'Forwarding receipt',
    'A no-approval rule has been paused',
  ]);
  for (const [index, email] of state.sent.entries()) {
    const page = index < 3 ? 'approvals' : 'automations';
    const url = `https://app.example.test/dashboard/${page}`;
    assert.ok(email.text.includes(`\n${url}\n`));
    assert.ok(email.html.includes(`href="${url}"`));
    for (const secret of [RULE, 'private-rule-id', 'Private invoices', 'Private subject', 'books@example.test', DEADLINE,
      'November 2026', '81 forwards', '?rule=', '?runs=', '/approvals/link/']) {
      assert.ok(!JSON.stringify(email).includes(secret), `unexpected ${secret} in ${email.subject}`);
    }
  }
});

test('receipt and approval email preferences stay independent', () => {
  const receipt = composeForwardNotice('receipt', TOKEN);
  assert.ok(receipt.unsubscribe.includes('c=approval_receipts'));
  assert.match(receipt.text, /run log/);
  assert.match(receipt.text, /Stop these receipts/);
  for (const kind of ['queued', 'reminder', 'failed', 'coverage_paused'] as const) {
    const notice = composeForwardNotice(kind, TOKEN);
    assert.ok(notice.unsubscribe.includes('c=approval_notices'));
    assert.match(notice.text, /Stop these emails/);
  }
});

test('failed delivery is never assumed safe to retry', () => {
  const failed = composeForwardNotice('failed', TOKEN);
  for (const part of [failed.text, failed.html]) {
    assert.match(part, /could not confirm delivery/);
    assert.match(part, /Check Approvals and your Sent folder/);
    assert.doesNotMatch(part, /Forward again|Nothing was sent/);
  }
});

test('a reminder with nothing near its deadline any more is cancelled', async () => {
  const { store, send, state } = harness({
    notices: [{ id: 'n1', workspace_id: 'w1', triage_rule_id: RULE, kind: 'reminder', attempts: 1 }],
    waiting: { count: 2, addresses: ['books@example.test'], deadline: DEADLINE, expiringSoon: 0 },
  });
  const summary = await dispatchForwardNotices(store, send);
  assert.equal(summary.cancelled, 1);
  assert.equal(state.sent.length, 0);
});

test('a receipt reads the receipts opt-out, every other notice the notices one', async () => {
  const seen: string[] = [];
  const { store, send } = harness({
    notices: [
      { id: 'n1', workspace_id: 'w1', triage_rule_id: RULE, kind: 'receipt', attempts: 1 },
      { id: 'n2', workspace_id: 'w1', triage_rule_id: RULE, kind: 'queued', attempts: 1 },
      { id: 'n3', workspace_id: 'w1', triage_rule_id: RULE, kind: 'failed', attempts: 1 },
    ],
  });
  store.recipients = async (_workspace: string, category: string) => {
    seen.push(category);
    return [{ userId: 'u1', email: 'owner@example.test', unsubscribeToken: TOKEN }];
  };
  await dispatchForwardNotices(store, send);
  assert.deepEqual(seen, ['approval_receipts', 'approval_notices', 'approval_notices']);
});

test('a failed notice whose rows are gone is cancelled', async () => {
  const { store, send, state } = harness({ notices: [{ id: 'n1', workspace_id: 'w1', triage_rule_id: RULE, kind: 'failed', attempts: 1 }] });
  store.failedCount = async () => 0;
  assert.equal((await dispatchForwardNotices(store, send)).cancelled, 1);
  assert.equal(state.sent.length, 0);
});

test('the loop guard header is the one the engine refuses', async () => {
  const { readFileSync } = await import('node:fs');
  const engine = readFileSync(new URL('../../../../../supabase/functions/mcp-server/triage-engine.ts', import.meta.url), 'utf8');
  assert.ok(engine.includes(`RULE_FORWARD_HEADER = "${NOTICE_LOOP_GUARD_HEADER}"`));
});

function harness(over: Record<string, any> = {}) {
  const state = {
    finished: [] as any[],
    events: [] as any[],
    sent: [] as any[],
  };
  const store: any = {
    claim: async () => over.notices ?? [{ id: 'n1', workspace_id: 'w1', triage_rule_id: RULE, kind: 'queued', attempts: 1 }],
    ruleExists: async () => true,
    noApprovalRuleExists: async () => true,
    receiptCount: async () => 1,
    failedCount: async () => 1,
    waiting: async () => ('waiting' in over ? over.waiting : { count: 5, addresses: ['books@example.test'], deadline: DEADLINE }),
    recipients: async () => over.recipients ?? [
      { userId: 'u1', email: 'owner@example.test', unsubscribeToken: TOKEN },
      { userId: 'u2', email: 'admin@example.test', unsubscribeToken: TOKEN },
    ],
    finish: async (id: string, outcome: any) => { state.finished.push({ id, ...outcome }); },
    logEvent: async (event: any) => { state.events.push(event); },
  };
  const send: any = async (email: any) => {
    state.sent.push(email);
    return over.send ? over.send(email) : { ok: true, id: 'resend-1' };
  };
  return { store, send, state };
}

test('one notice mails every owner and admin once, and writes one system event', async () => {
  const { store, send, state } = harness();
  const summary = await dispatchForwardNotices(store, send);
  assert.equal(summary.sent, 1);
  assert.equal(state.sent.length, 2);
  assert.deepEqual(state.finished.map((f) => f.status), ['sent']);
  assert.equal(state.events.length, 1);
  assert.equal(state.events[0].payload.delivered, 2);
  assert.equal(state.events[0].payload.waiting, 5);
});

test('the system event never carries an address', async () => {
  const { store, send, state } = harness();
  await dispatchForwardNotices(store, send);
  assert.ok(!JSON.stringify(state.events).includes('@'));
});

test('the idempotency key differs per person and holds per notice', async () => {
  const { store, send, state } = harness();
  await dispatchForwardNotices(store, send);
  const keys = state.sent.map((email) => email.idempotencyKey);
  for (const key of keys) assert.match(key, /^forward-notice-[a-f0-9]{64}$/);
  assert.notEqual(keys[0], keys[1]);
  const retry = harness();
  await dispatchForwardNotices(retry.store, retry.send);
  assert.deepEqual(retry.state.sent.map((email) => email.idempotencyKey), keys);
});

test('nothing still waiting: no email, no event', async () => {
  const { store, send, state } = harness({ waiting: null });
  const summary = await dispatchForwardNotices(store, send);
  assert.equal(summary.cancelled, 1);
  assert.equal(state.sent.length, 0);
  assert.equal(state.events.length, 0);
  assert.equal(state.finished[0].error, 'nothing_waiting');
});

test('everyone opted out: no email', async () => {
  const { store, send, state } = harness({ recipients: [] });
  await dispatchForwardNotices(store, send);
  assert.equal(state.sent.length, 0);
  assert.equal(state.finished[0].error, 'no_recipients');
});

test('a refused send goes back in the queue and does not throw', async () => {
  const { store, send, state } = harness({ send: () => ({ ok: false, reason: 'rate_limited' }) });
  const summary = await dispatchForwardNotices(store, send);
  assert.equal(summary.retried, 1);
  assert.equal(state.finished[0].status, 'pending');
  assert.equal(state.events.length, 0);
});

test('the last attempt ends as failed, with an event', async () => {
  const { store, send, state } = harness({
    notices: [{ id: 'n1', workspace_id: 'w1', triage_rule_id: RULE, kind: 'queued', attempts: NOTICE_MAX_ATTEMPTS }],
    send: () => ({ ok: false, reason: 'rate_limited' }),
  });
  const summary = await dispatchForwardNotices(store, send);
  assert.equal(summary.failed, 1);
  assert.equal(state.finished[0].status, 'failed');
  assert.equal(state.events[0].status, 'failed');
});

test('a store that throws stops one notice, not the batch', async () => {
  const notices = [
    { id: 'n1', workspace_id: 'w1', triage_rule_id: RULE, kind: 'queued', attempts: 1 },
    { id: 'n2', workspace_id: 'w2', triage_rule_id: RULE, kind: 'queued', attempts: 1 },
  ];
  const { store, send, state } = harness({ notices });
  let calls = 0;
  const realWaiting = store.waiting;
  store.waiting = async () => {
    calls += 1;
    if (calls === 1) throw new Error('db down');
    return realWaiting();
  };
  const summary = await dispatchForwardNotices(store, send);
  assert.equal(summary.retried, 1);
  assert.equal(summary.sent, 1);
  assert.deepEqual(state.finished.map((f) => f.id), ['n2']);
});

test('a claim that fails reports nothing and does not throw', async () => {
  const { store, send } = harness();
  store.claim = async () => { throw new Error('db down'); };
  const summary = await dispatchForwardNotices(store, send);
  assert.equal(summary.claimed, 0);
});

test('a staging allowlist skip is recorded as skipped, not delivered', async () => {
  const { store, send, state } = harness({ send: () => ({ ok: true, id: `${SKIPPED_ID_PREFIX}-1` }) });
  await dispatchForwardNotices(store, send);
  assert.equal(state.events[0].payload.skipped, 2);
  assert.equal(state.events[0].payload.delivered, 0);
});

const NOW = Date.parse('2026-11-01T12:00:00Z');
const row = (over: Record<string, unknown> = {}) => ({
  status: 'pending',
  created_at: '2026-11-01T11:00:00Z',
  expires_at: '2026-11-02T11:00:00Z',
  rule_id: RULE,
  ...over,
});

test('expired rows do not count', () => {
  const rows = [row(), row({ expires_at: '2026-11-01T11:59:00Z' })];
  assert.equal(waitingApprovals(rows, NOW).length, 1);
});

test('a row with no expiry lasts 24 hours from creation', () => {
  assert.equal(waitingApprovals([row({ expires_at: null })], NOW).length, 1);
  assert.equal(waitingApprovals([row({ expires_at: null, created_at: '2026-10-30T00:00:00Z' })], NOW).length, 0);
});

test('a decided row does not count', () => {
  assert.equal(waitingApprovals([row({ status: 'approved' })], NOW).length, 0);
});

test('the rule count takes only that rule', () => {
  const rows = [row(), row({ rule_id: 'other' }), row({ rule_id: null })];
  assert.equal(waitingForRule(rows, RULE, NOW).length, 1);
});

test('the label is hidden at zero and honest at the list limit', () => {
  assert.equal(waitingLabel(0, 0), undefined);
  assert.equal(waitingLabel(3, 3), '3');
  assert.equal(waitingLabel(APPROVAL_LIST_LIMIT, APPROVAL_LIST_LIMIT), `${APPROVAL_LIST_LIMIT}+`);
});

test('a paused rule says what happens to the mail and how to resume', () => {
  const email = composeForwardNotice('coverage_paused', TOKEN);
  assert.ok(email.text.includes('wait for approval'));
  assert.ok(email.text.includes('switch it off and on'));
});

function receiptStore(over: Record<string, unknown>) {
  const finished: unknown[] = [];
  const store: any = {
    claim: async () => [over],
    ruleExists: async () => true,
    waiting: async () => { throw new Error('a receipt does not read the waiting list'); },
    receiptCount: async () => 2,
    noApprovalRuleExists: async () => true,
    recipients: async () => [{ userId: 'u1', email: 'owner@example.test', unsubscribeToken: TOKEN }],
    finish: async (_id: string, outcome: unknown) => { finished.push(outcome); },
    logEvent: async () => {},
  };
  return { store, finished };
}

test('the dispatcher sends a receipt from the rows it counted', async () => {
  const { store, finished } = receiptStore({ id: 'n1', workspace_id: 'w', triage_rule_id: RULE, kind: 'receipt', attempts: 1 });
  const sent: any[] = [];
  const summary = await dispatchForwardNotices(store, async (email: any) => { sent.push(email); return { ok: true, id: 'r1' }; });
  assert.equal(summary.sent, 1);
  assert.equal(sent[0].subject, 'Forwarding receipt');
  assert.deepEqual(finished, [{ status: 'sent' }]);
});

test('a receipt with nothing behind it is cancelled, and so is one for a removed rule', async () => {
  const empty = receiptStore({ id: 'n1', workspace_id: 'w', triage_rule_id: RULE, kind: 'receipt', attempts: 1 });
  empty.store.receiptCount = async () => 0;
  const summary = await dispatchForwardNotices(empty.store, async () => { throw new Error('no send'); });
  assert.equal(summary.cancelled, 1);
  const gone = receiptStore({ id: 'n2', workspace_id: 'w', triage_rule_id: null, no_approval_rule_id: 'x', kind: 'coverage_paused', attempts: 1 });
  gone.store.noApprovalRuleExists = async () => false;
  assert.equal((await dispatchForwardNotices(gone.store, async () => { throw new Error('no send'); })).cancelled, 1);
});

test('the paused notice goes out with no automation attached', async () => {
  const { store } = receiptStore({ id: 'n3', workspace_id: 'w', triage_rule_id: null, no_approval_rule_id: 'x', kind: 'coverage_paused', attempts: 1 });
  const sent: any[] = [];
  await dispatchForwardNotices(store, async (email: any) => { sent.push(email); return { ok: true, id: 'r1' }; });
  assert.equal(sent[0].subject, 'A no-approval rule has been paused');
});

// ---------------------------------------------------------------------------
// Who hears about a rule's forwards (the store): the privacy model, MCPE-4.
// ---------------------------------------------------------------------------

const { SupabaseForwardNoticeStore } = await import('./forward-notices-store.ts');

test('forward counts and existence checks never load message summaries, names or provider errors', async () => {
  const queries: string[] = [];
  const store = new SupabaseForwardNoticeStore({
    from(table: string) {
      return {
        select(columns: string, options?: { head?: boolean }) {
          queries.push(`${table}.${columns}${options?.head ? ':head' : ''}`);
          return this;
        },
        eq() { return this; },
        gt() { return this; },
        order() { return this; },
        limit() { return { data: [{ expires_at: new Date(Date.now() + 60000).toISOString() }] }; },
        maybeSingle() { return { data: { id: RULE } }; },
        then(resolve: (v: unknown) => unknown) { return resolve({ count: 2 }); },
      };
    },
  } as any);
  assert.equal(await store.ruleExists(RULE), true);
  assert.equal(await store.noApprovalRuleExists(RULE), true);
  assert.deepEqual(await store.waiting(RULE), { count: 1, expiringSoon: 1 });
  assert.equal(await store.receiptCount('receipt-id'), 2);
  assert.equal(await store.failedCount('failure-id'), 2);
  assert.deepEqual(queries, [
    'triage_rules.id', 'no_approval_rules.id', 'send_approvals.expires_at',
    'send_approvals.id:head', 'send_approvals.id:head',
  ]);
});

function storeDb(visibility: string | null) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    workspaces: [{ id: 'ws-1', deleted_at: null }],
    triage_rules: [{ id: 'rule-1', inbox_id: visibility === null ? null : 'inbox-1' }],
    inboxes: [{ id: 'inbox-1', visibility, owner_user_id: 'member-1' }],
    workspace_members: [
      { workspace_id: 'ws-1', user_id: 'owner-1', role: 'owner' },
      { workspace_id: 'ws-1', user_id: 'admin-1', role: 'admin' },
      { workspace_id: 'ws-1', user_id: 'member-1', role: 'member' },
    ],
    users: ['owner-1', 'admin-1', 'member-1'].map((id) => ({
      id, email: `${id}@example.test`, unsubscribe_token: `t-${id}`, unsubscribed_categories: [], deleted_at: null,
    })),
  };
  const from = (table: string) => {
    const keep: Array<(row: Record<string, unknown>) => boolean> = [];
    const rows = () => (tables[table] ?? []).filter((row) => keep.every((k) => k(row)));
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (c: string, v: unknown) => (keep.push((r) => r[c] === v), builder),
      is: (c: string, v: unknown) => (keep.push((r) => (r[c] ?? null) === v), builder),
      in: (c: string, v: unknown[]) => (keep.push((r) => v.includes(r[c])), builder),
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve),
    };
    return builder;
  };
  return new SupabaseForwardNoticeStore({ from } as any);
}

test('store recipients: a rule on a personal mailbox tells its owner alone, never the owner or admins', async () => {
  const ids = (await storeDb('private').recipients('ws-1', 'approval_notices', 'rule-1')).map((r) => r.userId);
  assert.deepEqual(ids, ['member-1']);
});

test('store recipients: a rule on a company mailbox tells the workspace owners and admins', async () => {
  const ids = (await storeDb('company').recipients('ws-1', 'approval_notices', 'rule-1')).map((r) => r.userId).sort();
  assert.deepEqual(ids, ['admin-1', 'owner-1']);
});
