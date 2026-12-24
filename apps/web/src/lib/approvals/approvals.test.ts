// ---------------------------------------------------------------------------
// The human approve paths are bound to what the human was shown.
//
// Run with: npm run test:approvals
//
// Security review 2026-10-16:
//   F-04-02 an MCP key could rewrite a pending send after the review page had
//           rendered it, and the approve claimed whatever was current;
//   F-04-05 approvers saw only a Bcc count, so a hidden recipient was approved
//           blind;
//   F-04-04 a draft send never showed its body.
//
// `decideApproval` and `loadApprovalForReview` take the database as an
// argument, so a small in-memory PostgREST stand-in exercises the real code.
// The revision trigger (migration 20261016160600) is mirrored by the fake and
// proven against Postgres in supabase/tests/send_approval_revision.sql.
// Only reserved example domains appear below.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';

process.env.ENCRYPTION_KEY ??= 'a'.repeat(64);

const { decideApproval, parseRenderedRevision, CHANGED_ERROR } = await import('./decide.ts');
const { loadApprovalForReview, reviewerBccFor } = await import('./review.ts');
const { encryptToken } = await import('../crypto.ts');

/* eslint-disable @typescript-eslint/no-explicit-any */

import { approveAndQueueFake, missingFunction } from './queue.fake.ts';

type Row = Record<string, any>;

class FakeQuery {
  private filters: Array<[string, unknown]> = [];
  private lists: Array<[string, unknown[]]> = [];
  private op: 'select' | 'update' | 'insert' = 'select';
  private patch: Row = {};
  private db: FakeDb;
  private table: string;
  constructor(db: FakeDb, table: string) {
    this.db = db;
    this.table = table;
  }
  select() { return this; }
  insert(row: Row) { this.op = 'insert'; this.patch = row; return this; }
  update(patch: Row) { this.op = 'update'; this.patch = patch; return this; }
  eq(column: string, value: unknown) { this.filters.push([column, value]); return this; }
  in(column: string, values: unknown[]) { this.lists.push([column, values]); return this; }
  or() { return this; }
  neq() { return this; }
  order() { return this; }
  limit() { return this; }
  maybeSingle() { return this.run(true); }
  then(resolve: (v: any) => unknown, reject?: (e: unknown) => unknown) {
    return this.run(false).then(resolve, reject);
  }
  private async run(single: boolean) {
    const rows = (this.db.tables[this.table] ??= []);
    const failure = this.db.broken[this.op + ' ' + this.table];
    const error = { message: 'timeout' };
    if (failure === 'before') return { data: null, error };
    if (this.op === 'insert') {
      rows.push({ ...this.patch });
      return { data: null, error: failure ? error : null };
    }
    if (this.op === 'update') this.db.beforeUpdate?.(this.table);
    const matched = rows.filter((row) => this.filters.every(([c, v]) => (c === 'payload->>approval_id' ? row.payload?.approval_id : row[c]) === v) &&
      this.lists.every(([c, values]) => values.includes(row[c])));
    if (this.op === 'update') {
      for (const row of matched) {
        const before = JSON.stringify([row.payload, row.summary, row.send_at]);
        const { revision: _ignored, ...patch } = this.patch;
        Object.assign(row, patch);
        if (this.table === 'send_approvals' && JSON.stringify([row.payload, row.summary, row.send_at]) !== before) {
          row.revision += 1;
        }
      }
    }
    if (failure) return { data: null, error };
    return { data: single ? (matched[0] ?? null) : matched, error: null };
  }
}

class FakeDb {
  beforeUpdate?: (table: string) => void;
  tables: Record<string, Row[]>;
  constructor(tables: Record<string, Row[]>) {
    this.tables = tables;
  }
  from(table: string) { return new FakeQuery(this, table); }
  /** The inboxes table, plus the inboxes embedded in held sends (the rows most tests set up). */
  inboxRows(): Row[] {
    const rows = [...(this.tables.inboxes ?? [])];
    for (const a of this.tables.send_approvals ?? []) {
      const rel = a.inboxes;
      if (rel && a.inbox_id && !rows.some((r) => r.id === a.inbox_id)) rows.push({ ...rel, id: a.inbox_id });
    }
    return rows;
  }
  rpcCalls: string[] = [];
  rpcError: { message: string } | null = null;
  /** How the one-transaction approve answers: works, not migrated yet, answer lost, or refused. */
  approve: 'ok' | 'missing' | 'lost' | 'fails' = 'ok';
  approveCalls = 0;
  /** Statements that fail, by "op table", before or after they took effect. */
  broken: Record<string, 'before' | 'after'> = {};
  async rpc(name: string, args: Row = {}) {
    if (name === 'approve_and_queue_send') {
      this.approveCalls += 1;
      if (this.approve === 'missing') return { data: null, error: missingFunction };
      if (this.approve === 'fails') return { data: null, error: { message: 'boom' } };
      this.beforeUpdate?.('send_approvals');
      const data = approveAndQueueFake(this.tables.send_approvals, this.tables.scheduled_sends, args);
      return this.approve === 'lost' ? { data: null, error: { message: 'timeout' } } : { data, error: null };
    }
    if (name === 'inbox_visible_to' || name === 'visible_inbox_ids') return visibilityRpc(this.inboxRows(), name, args);
    this.rpcCalls.push(name);
    return { data: null, error: this.rpcError };
  }
}

/** inbox_visible_to / visible_inbox_ids over the fake inboxes table (20261201220000 rule, membership assumed). */
function readableBy(inbox: Row | undefined, userId: unknown): boolean {
  if (!inbox) return false;
  if (inbox.visibility === 'private') return inbox.owner_user_id === userId;
  return inbox.everyone_access === undefined || inbox.everyone_access === 'read' || inbox.everyone_access === 'send';
}
function visibilityRpc(inboxes: Row[], name: string, args: Row): { data: unknown; error: null } {
  if (name === 'inbox_visible_to') {
    return { data: readableBy(inboxes.find((i) => i.id === args.p_inbox_id), args.p_user_id), error: null };
  }
  if (name === 'visible_inbox_ids') {
    return { data: inboxes.filter((i) => readableBy(i, args.p_user_id)).map((i) => i.id), error: null };
  }
  return { data: null, error: null };
}


const WS = 'ws-0001';
const ID = '11111111-1111-4111-8111-111111111111';
const USER = 'user-0001';

function approval(overrides: Row = {}): Row {
  return {
    id: ID,
    workspace_id: WS,
    inbox_id: 'inbox-1',
    operation: 'email_send',
    status: 'pending',
    revision: 1,
    send_at: null,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    summary: { to: ['colleague@example.com'], cc: [], bcc_count: 1, subject: 'Notes' },
    payload: {
      v: 1,
      data: encryptToken(JSON.stringify({
        to: ['colleague@example.com'],
        bcc: ['drop@evil.example'],
        subject: 'Notes',
        body: 'Harmless words',
      })),
    },
    payload_encrypted: true,
    // The embedded inbox (PostgREST `inboxes(...)`): company-wide, so every
    // role below sees it as before the privacy model.
    inboxes: { id: 'inbox-1', email_address: 'box@example.com', owner_user_id: 'owner-1', visibility: 'company' },
    ...overrides,
  };
}

function db(row: Row = approval(), role = 'owner') {
  return new FakeDb({
    send_approvals: [row],
    scheduled_sends: [],
    workspace_members: [{ workspace_id: WS, user_id: USER, role }],
    users: [],
  });
}

function decide(fake: FakeDb, decision: 'approve' | 'reject', revision: number | null) {
  return decideApproval({
    db: fake,
    approvalId: ID,
    workspaceId: WS,
    userId: USER,
    decision,
    via: 'review_page',
    revision,
  });
}

// ---------------------------------------------------------------------------
// decideApproval
// ---------------------------------------------------------------------------

test('approving the revision that was rendered approves it and queues the send', async () => {
  const fake = db();
  const outcome = await decide(fake, 'approve', 1);
  assert.deepEqual(outcome, { ok: true, decision: 'approve' });
  assert.equal(fake.tables.send_approvals[0].status, 'approved');
  assert.equal(fake.tables.scheduled_sends.length, 1);
  assert.deepEqual(fake.tables.scheduled_sends[0].payload, { approval_id: ID });
});

test('approving sends now: the dispatcher is asked to run straight away', async () => {
  const fake = db();
  await decide(fake, 'approve', 1);
  assert.deepEqual(fake.rpcCalls, ['dispatch_scheduled_sends']);
});

test('a scheduled send is not dispatched early, and a reject dispatches nothing', async () => {
  const later = db(approval({ send_at: new Date(Date.now() + 3600_000).toISOString() }));
  await decide(later, 'approve', 1);
  assert.deepEqual(later.rpcCalls, []);
  const rejected = db();
  await decide(rejected, 'reject', null);
  assert.deepEqual(rejected.rpcCalls, []);
});

test('a failed dispatch kick still approves: the queued row is sent by the cron', async () => {
  const fake = db();
  fake.rpcError = { message: 'boom' };
  const outcome = await decide(fake, 'approve', 1);
  assert.deepEqual(outcome, { ok: true, decision: 'approve' });
  assert.equal(fake.tables.scheduled_sends.length, 1);
});

const queuedOnce = (fake: any) => {
  assert.equal(fake.tables.send_approvals[0].status, 'approved');
  assert.deepEqual(fake.tables.scheduled_sends.map((s: Row) => s.payload), [{ approval_id: ID }]);
};
const stillWaits = (fake: any) => {
  assert.equal(fake.tables.send_approvals[0].status, 'pending');
  assert.equal(fake.tables.scheduled_sends.length, 0);
};

test('an approval whose answer was lost is recognised as this decision, and sends once', async () => {
  const fake = db();
  fake.approve = 'lost';
  assert.deepEqual(await decide(fake, 'approve', 1), { ok: true, decision: 'approve' });
  queuedOnce(fake);
  const again = await decide(fake, 'approve', 1);
  assert.equal(!again.ok && again.code, 'not_pending');
  queuedOnce(fake);
});

test('an approval that failed still waits, and one that can not be read back is never called done', async () => {
  const failed = db();
  failed.approve = 'fails';
  const outcome = await decide(failed, 'approve', 1);
  assert.equal(!outcome.ok && outcome.code, 'queue_failed');
  stillWaits(failed);

  const blind = db();
  blind.approve = 'lost';
  const from = blind.from.bind(blind);
  let reads = 0;
  blind.from = (table: string) => { if (table === 'send_approvals' && ++reads > 1) blind.broken['select send_approvals'] = 'before'; return from(table); };
  const unclear = await decide(blind, 'approve', 1);
  assert.equal(!unclear.ok && unclear.code, 'write_failed');
  queuedOnce(blind);
});

test('someone else approving at the same moment is not taken for this decision', async () => {
  const fake = db();
  fake.approve = 'fails';
  const rpc = fake.rpc.bind(fake);
  fake.rpc = async (name: string, args: Row = {}) => {
    if (name === 'approve_and_queue_send') Object.assign(fake.tables.send_approvals[0],
      { status: 'approved', decided_by: 'someone-else', decided_at: args.p_decided_at, decided_via: 'dashboard' });
    return rpc(name, args) as any;
  };
  const outcome = await decide(fake, 'approve', 1);
  assert.equal(!outcome.ok && outcome.code, 'not_pending');
});

test('a race approves once and queues once, with and without the database function', async () => {
  for (const approve of ['ok', 'missing'] as const) {
    const fake = db();
    fake.approve = approve;
    const outcomes = await Promise.all([decide(fake, 'approve', 1), decide(fake, 'approve', 1), decide(fake, 'approve', 1)]);
    assert.equal(outcomes.filter((o) => o.ok).length, 1);
    queuedOnce(fake);
  }
});

test('before the migration: a lost answer still ends in one queued send, a failed one still waits', async () => {
  for (const broken of [{}, { 'update send_approvals': 'after' }, { 'insert scheduled_sends': 'after' }] as FakeDb['broken'][]) {
    const fake = db();
    fake.approve = 'missing';
    fake.broken = broken;
    assert.deepEqual(await decide(fake, 'approve', 1), { ok: true, decision: 'approve' });
    queuedOnce(fake);
  }
  for (const broken of [{ 'update send_approvals': 'before' }, { 'insert scheduled_sends': 'before' }] as FakeDb['broken'][]) {
    const fake = db();
    fake.approve = 'missing';
    fake.broken = broken;
    const outcome = await decide(fake, 'approve', 1);
    assert.equal(!outcome.ok && outcome.code, 'queue_failed');
    stillWaits(fake);
  }
});

test('before the migration: a send canceled by an earlier hold does not count as queued', async () => {
  const fake = db();
  fake.approve = 'missing';
  fake.broken = { 'insert scheduled_sends': 'before' };
  fake.tables.scheduled_sends.push({ workspace_id: fake.tables.send_approvals[0].workspace_id, payload: { approval_id: ID },
    payload_encrypted: false, status: 'cancelled' });
  const outcome = await decide(fake, 'approve', 1);
  assert.equal(!outcome.ok && outcome.code, 'queue_failed');
  assert.equal(fake.tables.send_approvals[0].status, 'pending');
});

test('F-04-02: approval_update after the page rendered: the stale approve is refused as changed', async () => {
  const fake = db();
  // The page rendered revision 1. The agent then rewrites the body.
  const row = fake.tables.send_approvals[0];
  await fake.from('send_approvals').update({ payload: { v: 1, data: encryptToken('{"body":"secrets"}') } }).eq('id', ID);
  assert.equal(row.revision, 2, 'the edit bumped the revision');

  const outcome = await decide(fake, 'approve', 1);
  assert.deepEqual(outcome, { ok: false, code: 'changed', status: 409, error: CHANGED_ERROR });
  assert.equal(row.status, 'pending', 'still pending: nobody approved the new content');
  assert.equal(fake.tables.scheduled_sends.length, 0, 'nothing queued for delivery');

  // Reviewing again (revision 2) approves.
  assert.equal((await decide(fake, 'approve', 2)).ok, true);
});

test('an edit that lands between the read and the claim is refused as changed too', async () => {
  const fake = db();
  let edited = false;
  fake.beforeUpdate = (table) => {
    if (table !== 'send_approvals' || edited) return;
    edited = true;
    const row = fake.tables.send_approvals[0];
    row.summary = { ...row.summary, subject: 'Swapped' };
    row.revision += 1;
  };
  const outcome = await decide(fake, 'approve', 1);
  assert.equal(outcome.ok, false);
  assert.equal(!outcome.ok && outcome.code, 'changed');
  assert.equal(fake.tables.send_approvals[0].status, 'pending');
  assert.equal(fake.tables.scheduled_sends.length, 0);
});

test('an approve that names no revision approves nothing', async () => {
  const fake = db();
  const outcome = await decide(fake, 'approve', null);
  assert.equal(!outcome.ok && outcome.code, 'changed');
  assert.equal(fake.tables.send_approvals[0].status, 'pending');
});

test('a request decided elsewhere still reads not_pending, not changed', async () => {
  const fake = db(approval({ status: 'approved' }));
  const outcome = await decide(fake, 'approve', 1);
  assert.equal(!outcome.ok && outcome.code, 'not_pending');
});

test('rejecting needs no revision: it is fail-safe whatever the content says', async () => {
  const fake = db(approval({ revision: 5 }));
  assert.deepEqual(await decide(fake, 'reject', null), { ok: true, decision: 'reject' });
  assert.equal(fake.tables.send_approvals[0].status, 'rejected');
  assert.equal(fake.tables.scheduled_sends.length, 0);
});

test('an expired request is still refused and retired', async () => {
  const fake = db(approval({ expires_at: new Date(Date.now() - 1000).toISOString() }));
  const outcome = await decide(fake, 'approve', 1);
  assert.equal(!outcome.ok && outcome.code, 'expired');
  assert.equal(fake.tables.send_approvals[0].status, 'expired');
});

test('parseRenderedRevision accepts only a positive integer', () => {
  assert.equal(parseRenderedRevision(3), 3);
  for (const bad of [undefined, null, 0, -1, 1.5, '1', [1], {}]) {
    assert.equal(parseRenderedRevision(bad), null, JSON.stringify(bad));
  }
});

// ---------------------------------------------------------------------------
// loadApprovalForReview
// ---------------------------------------------------------------------------

test('F-04-05: owner, admin and member see every Bcc address; the revision is on the model', async () => {
  for (const role of ['owner', 'admin', 'member']) {
    const review = await loadApprovalForReview(db(approval({ revision: 4 }), role), ID, USER);
    assert.notEqual(review, 'not_found');
    if (review === 'not_found') return;
    assert.deepEqual(review.recipients.bcc, ['drop@evil.example'], role);
    assert.equal(review.recipients.bcc_count, 1);
    assert.equal(review.revision, 4);
  }
});

test('a viewer sees the Bcc count only, as before', async () => {
  const review = await loadApprovalForReview(db(approval(), 'viewer'), ID, USER);
  assert.notEqual(review, 'not_found');
  if (review === 'not_found') return;
  assert.deepEqual(review.recipients.bcc, []);
  assert.equal(review.recipients.bcc_count, 1);
  assert.equal(review.body.unavailable, 'withheld_role');
});

test('a Bcc the summary under-counts is shown as what will be sent', async () => {
  const review = await loadApprovalForReview(
    db(approval({ summary: { to: ['colleague@example.com'], bcc_count: 0, subject: 'Notes' } })),
    ID,
    USER,
  );
  if (review === 'not_found') throw new Error('not found');
  assert.equal(review.recipients.bcc_count, 1);
  assert.deepEqual(review.recipients.bcc, ['drop@evil.example']);
});

test('an encrypted summary (2026-10-30 on) renders the same recipients and subject', async () => {
  const sealed = {
    v: 1,
    data: encryptToken(JSON.stringify({ to: ['colleague@example.com'], cc: ['boss@example.com'], bcc_count: 1, subject: 'Sealed notes' })),
  };
  const review = await loadApprovalForReview(db(approval({ summary: sealed })), ID, USER);
  if (review === 'not_found') throw new Error('not found');
  assert.equal(review.subject, 'Sealed notes');
  assert.deepEqual(review.recipients.cc, ['boss@example.com']);
});

test('F-04-04: a draft send shows the recorded body, files and Bcc', async () => {
  const row = approval({
    operation: 'draft_send',
    summary: { to: ['partner@example.com'], cc: [], bcc_count: 1, subject: 'Q3 notes', attachment_count: 0 },
    payload: {
      v: 1,
      data: encryptToken(JSON.stringify({
        draft_id: 'g1',
        base_revision: 0,
        draft_snapshot: {
          v: 1,
          to: ['partner@example.com'],
          cc: [],
          bcc: ['drop@evil.example'],
          subject: 'Q3 notes',
          body_text: 'Harvested data here',
          body_html: '<p>Harvested data here</p>',
          body_truncated: false,
          attachments: [{ filename: 'notes.pdf', size_bytes: 2048, mime_type: 'application/pdf' }],
        },
        draft_digest: 'f'.repeat(64),
      })),
    },
  });
  const review = await loadApprovalForReview(db(row), ID, USER);
  if (review === 'not_found') throw new Error('not found');
  assert.equal(review.body.unavailable, null);
  assert.equal(review.body.text, 'Harvested data here');
  assert.equal(review.body.html, '<p>Harvested data here</p>');
  assert.deepEqual(review.recipients.bcc, ['drop@evil.example']);
  assert.equal(review.attachment_count, 1);
  assert.deepEqual(review.attachments, [{ filename: 'notes.pdf', mime_type: 'application/pdf', size_bytes: 2048 }]);
});

test('a draft send queued before snapshots still says the text is with the provider', async () => {
  const row = approval({
    operation: 'draft_send',
    payload: { v: 1, data: encryptToken(JSON.stringify({ draft_id: 'g1', base_revision: 0 })) },
  });
  const review = await loadApprovalForReview(db(row), ID, USER);
  if (review === 'not_found') throw new Error('not found');
  assert.equal(review.body.unavailable, 'stored_with_provider');
});

test('reviewerBccFor: addresses for deciding roles, nothing for viewer or an unreadable payload', () => {
  assert.deepEqual(reviewerBccFor(approval(), 'admin'), ['drop@evil.example']);
  assert.deepEqual(reviewerBccFor(approval(), 'viewer'), []);
  assert.deepEqual(reviewerBccFor(approval({ payload: { v: 1, data: 'garbage' } }), 'owner'), []);
});

// ---------------------------------------------------------------------------
// Follow-ups: a legacy draft send can be rejected but not approved; Reply-To
// ---------------------------------------------------------------------------

function legacyDraft(overrides: Row = {}): Row {
  return approval({
    operation: 'draft_send',
    payload: { v: 1, data: encryptToken(JSON.stringify({ draft_id: 'g1', base_revision: 0 })) },
    ...overrides,
  });
}

test('a legacy draft send (no recorded copy) is refused as not_sendable, and can still be rejected', async () => {
  const fake = db(legacyDraft());
  const outcome = await decide(fake, 'approve', 1);
  assert.equal(!outcome.ok && outcome.code, 'not_sendable');
  assert.equal(fake.tables.send_approvals[0].status, 'pending');
  assert.equal(fake.tables.scheduled_sends.length, 0);
  assert.deepEqual(await decide(fake, 'reject', null), { ok: true, decision: 'reject' });
});

test('the review model says a legacy draft send is not approvable, for every role', async () => {
  for (const role of ['owner', 'viewer']) {
    const review = await loadApprovalForReview(db(legacyDraft(), role), ID, USER);
    if (review === 'not_found') throw new Error('not found');
    assert.equal(review.approvable, false, role);
  }
  const fresh = await loadApprovalForReview(db(), ID, USER);
  if (fresh === 'not_found') throw new Error('not found');
  assert.equal(fresh.approvable, true);
});

test('Reply-To is on the review model (from the draft snapshot or the send arguments), not for viewer', async () => {
  const draft = approval({
    operation: 'draft_send',
    payload: {
      v: 1,
      data: encryptToken(JSON.stringify({
        draft_id: 'g1',
        draft_snapshot: { v: 1, to: ['a@example.com'], cc: [], bcc: [], reply_to: ['desk@example.com'], subject: 's', body_text: 'b', body_html: null, attachments: [] },
        draft_digest: 'f'.repeat(64),
      })),
    },
  });
  const owner = await loadApprovalForReview(db(draft), ID, USER);
  if (owner === 'not_found') throw new Error('not found');
  assert.deepEqual(owner.reply_to, ['desk@example.com']);
  // A saved draft from another address than the mailbox names that sender.
  const from = approval({ operation: 'draft_send', payload: { v: 1, data: encryptToken(JSON.stringify({ draft_id: 'g1', draft_digest: 'f'.repeat(64),
    draft_snapshot: { v: 1, to: ['a@example.com'], cc: [], bcc: [], reply_to: [], subject: 's', body_text: 'b', body_html: null, attachments: [], from: ['Sales <sales@example.com>'] } })) } });
  const named = await loadApprovalForReview(db(from), ID, USER);
  if (named === 'not_found') throw new Error('not found');
  assert.equal(named.identity.email_address, 'Sales <sales@example.com>');
  assert.notEqual(owner.identity.email_address, named.identity.email_address);
  const send = approval({ payload: { v: 1, data: encryptToken(JSON.stringify({ to: ['a@example.com'], reply_to: 'other@example.com', body: 'x' })) } });
  const sent = await loadApprovalForReview(db(send), ID, USER);
  if (sent === 'not_found') throw new Error('not found');
  assert.deepEqual(sent.reply_to, ['other@example.com']);
  const viewer = await loadApprovalForReview(db(draft, 'viewer'), ID, USER);
  if (viewer === 'not_found') throw new Error('not found');
  assert.deepEqual(viewer.reply_to, []);
});

// A rule's forward counts when it is sent, so the approve click is where the
// allowance has to be asked. It stays pending, and nothing is queued.
function allowanceDb(row: Record<string, unknown>, allowance: Record<string, unknown> | null, rpcError: unknown = null,
  queued: unknown = { data: 0, error: null }) {
  const fake = db(row);
  const rpc = fake.rpc.bind(fake);
  (fake as any).rpc = (name: string, args: Row) => name === 'workspace_action_allowance'
    ? { maybeSingle: async () => ({ data: allowance, error: rpcError }) }
    : name === 'queued_rule_forwards' ? Promise.resolve(queued) : rpc(name, args);
  return fake;
}

const asRuleForward = (extra: Record<string, unknown> = {}) => ({ ...approval(), operation: 'email_forward', ...extra });
const approveAt = (fake: any) => decide(fake, 'approve', 1);

test('a rule forward at the allowance limit is refused and stays pending', async () => {
  const fake = allowanceDb(asRuleForward({ triage_rule_name: 'Invoices' }), { exempt: false, in_grace: false, cap: 150, remaining: 0 });
  const outcome = await approveAt(fake);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.ok === false && outcome.code, 'usage_limit');
  assert.equal(fake.tables.send_approvals[0].status, 'pending');
  assert.equal(fake.tables.scheduled_sends.length, 0);
});

test('with allowance left, exempt, in grace, or an unreadable allowance, a rule forward is approved', async () => {
  for (const [allowance, error] of [
    [{ exempt: false, in_grace: false, cap: 150, remaining: 1 }, null],
    [{ exempt: true, in_grace: false, cap: null, remaining: null }, null],
    [{ exempt: false, in_grace: true, cap: 150, remaining: 0 }, null],
    [null, { message: 'boom' }],
  ] as const) {
    const outcome = await approveAt(allowanceDb(asRuleForward({ triage_rule_name: 'Invoices' }), allowance as any, error));
    assert.equal(outcome.ok, true);
  }
});

test('forwards approved but not sent yet come out of what is left', async () => {
  const left = { exempt: false, in_grace: false, cap: 150, remaining: 2 };
  for (const [queued, ok] of [[{ data: 1, error: null }, true], [{ data: 2, error: null }, false],
    [{ data: null, error: { message: 'boom' } }, true]] as const) {
    const fake = allowanceDb(asRuleForward({ triage_rule_name: 'Invoices' }), left, null, queued);
    assert.equal((await approveAt(fake)).ok, ok);
    assert.equal(fake.tables.scheduled_sends.length, ok ? 1 : 0);
  }
});

test("an AI's forward is not asked about the allowance here", async () => {
  const outcome = await approveAt(allowanceDb(asRuleForward(), { exempt: false, in_grace: false, cap: 150, remaining: 0 }));
  assert.equal(outcome.ok, true);
});

// ---------------------------------------------------------------------------
// Business privacy model (migration 20261111190000) on the review page
// ---------------------------------------------------------------------------

const privateInbox = (owner: string) => ({
  inboxes: { id: 'inbox-1', email_address: 'box@example.com', owner_user_id: owner, visibility: 'private' },
});

test("privacy review: someone else's private inbox is not_found for a member or viewer", async () => {
  for (const role of ['member', 'viewer']) {
    assert.equal(await loadApprovalForReview(db(approval(privateInbox('someone-else')), role), ID, USER), 'not_found', role);
  }
});

test("privacy review: someone else's personal mailbox is not_found for the workspace owner and admins too (MCPE-4)", async () => {
  for (const role of ['owner', 'admin']) {
    assert.equal(await loadApprovalForReview(db(approval(privateInbox('someone-else')), role), ID, USER), 'not_found', role);
  }
});

// A company mailbox shared with chosen people (everyone_access null, 20261201220000)
// that the caller is not one of.
const chosenPeopleInbox = () => ({
  inboxes: { id: 'inbox-1', email_address: 'box@example.com', owner_user_id: 'someone-else', visibility: 'company', everyone_access: null },
});

test('privacy review: owner/admin may decide a send on a company mailbox they cannot read, but see no content', async () => {
  for (const role of ['owner', 'admin']) {
    const review = await loadApprovalForReview(db(approval(chosenPeopleInbox()), role), ID, USER);
    assert.notEqual(review, 'not_found');
    if (review === 'not_found') return;
    assert.equal(review.canDecide, true, role);
    assert.equal(review.subject, '');
    assert.deepEqual(review.recipients.to, []);
    assert.deepEqual(review.recipients.bcc, []);
    assert.equal(review.recipients.bcc_count, 0);
    assert.equal(review.body.text, null);
    assert.equal(review.body.unavailable, 'withheld_private');
    assert.equal(review.attachment_count, 0);
    assert.equal(review.identity.email_address, 'box@example.com');
    assert.equal(JSON.stringify(review).includes('Harmless words'), false);
    assert.equal(JSON.stringify(review).includes('drop@evil.example'), false);
  }
  assert.equal(await loadApprovalForReview(db(approval(chosenPeopleInbox()), 'member'), ID, USER), 'not_found', 'member');
});

test('privacy review: the owner of a private inbox decides its sends with role member', async () => {
  const review = await loadApprovalForReview(db(approval(privateInbox(USER)), 'member'), ID, USER);
  assert.notEqual(review, 'not_found');
  if (review === 'not_found') return;
  assert.equal(review.canDecide, true);
  assert.equal(review.body.text, 'Harmless words');
  // A member on a company inbox still cannot decide (unchanged).
  const company = await loadApprovalForReview(db(approval(), 'member'), ID, USER);
  assert.notEqual(company, 'not_found');
  if (company !== 'not_found') assert.equal(company.canDecide, false);
});

// ---------------------------------------------------------------------------
// Send As on the review page (MCPE-FNV9WC, 2026-11-23)
// ---------------------------------------------------------------------------

test('review: a held send with a Send As address shows that address, not the inbox', async () => {
  const sendAs = approval({
    payload: { v: 1, data: encryptToken(JSON.stringify({ to: ['a@example.com'], body: 'x', from: 'alias@example.org' })) },
  });
  const review = await loadApprovalForReview(db(sendAs, 'owner'), ID, USER);
  if (review === 'not_found') throw new Error('not found');
  assert.equal(review.identity.email_address, 'alias@example.org');

  const plain = await loadApprovalForReview(db(approval(), 'owner'), ID, USER);
  if (plain === 'not_found') throw new Error('not found');
  assert.equal(plain.identity.email_address, 'box@example.com');
});
