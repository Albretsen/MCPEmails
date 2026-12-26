// Renewing an expired request from the phone: the real command and the real
// Activity snapshot against an in-memory database. Only the database and the
// edge function's answer about a saved draft are stubbed.
//
// Run with: npm run test:mobile-api
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.ENCRYPTION_KEY = 'a'.repeat(64);
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://staging.mcpemails.com';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test';

const { encryptToken } = await import('@/lib/crypto');
const { readPayload } = await import('@/lib/approvals/payload');
const { changeActivity, readActivity } = await import('./activity.ts');
const { changeApproval, present, readApprovals } = await import('./approvals.ts');
const { MobileError } = await import('./auth.ts');
const builds = [await import('./released/build-11/contract.ts'), await import('./released/build-14/contract.ts')];

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const uid = (n: number) => `${n}1111111-aaaa-4111-8111-aaaaaaaaaaaa`;
const [ME, WS, BOX, OLD, KEY, RULE, OTHER] = [1, 2, 3, 4, 5, 6, 7].map(uid);
const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const seal = (value: unknown) => ({ v: 1, data: encryptToken(JSON.stringify(value)) });

class Query {
  filters: ((row: Row) => boolean)[] = [];
  op = 'select';
  value: Row = {};
  db: Db;
  table: string;
  constructor(db: Db, table: string) { this.db = db; this.table = table; }
  select() { return this; }
  insert(value: Row) { this.op = 'insert'; this.value = value; return this; }
  update(value: Row) { this.op = 'update'; this.value = value; return this; }
  where(test: (row: Row) => boolean) { this.filters.push(test); return this; }
  read(row: Row, key: string) {
    const [table, field] = key.split('.');
    return (field ? row[table]?.[field] : row[key]) ?? null;
  }
  eq(key: string, value: unknown) { return this.where(row => this.read(row, key) === value); }
  is(key: string, value: unknown) { return this.eq(key, value); }
  in(key: string, values: unknown[]) { return this.where(row => values.includes(this.read(row, key))); }
  lte(key: string, value: string) { return this.where(row => row[key] && row[key] <= (value === 'now' ? at(0) : value)); }
  gte(key: string, value: string) { return this.where(row => !row[key] || row[key] >= value); }
  gt(key: string, value: string) { return this.where(row => row[key] > value); }
  or(filter: string) {
    assert.equal(filter, 'expires_at.is.null,expires_at.gt.now');
    return this.where(row => !row.expires_at || row.expires_at > at(0));
  }
  order() { return this; }
  limit() { return this; }
  range() { return this; }
  maybeSingle() { return Promise.resolve(this.run(true)); }
  then(resolve: (value: any) => unknown) { return Promise.resolve(this.run(false)).then(resolve); }
  run(single: boolean) {
    if (this.db.broken === this.table) return { data: null, error: { code: '500', message: 'down' } };
    const rows = this.db.tables[this.table];
    assert.ok(rows, 'unexpected table ' + this.table);
    if (this.op === 'insert') {
      if (!this.db.migrated && 'renewed_by' in this.value)
        return { data: null, error: { code: 'PGRST204', message: "Could not find the 'renewed_by' column of 'send_approvals' in the schema cache" } };
      if (this.db.raced) return { data: null, error: { code: 'P0001', message: 'request_not_expired' } };
      if (rows.some(row => row.reforward_of && row.reforward_of === this.value.reforward_of))
        return { data: null, error: { code: '23505', message: 'duplicate key' } };
      const row = { id: uid(8), status: 'pending', revision: 1, created_at: at(0), decided_at: null, inboxes: this.db.box, ...this.value };
      rows.push(row);
      return { data: single ? row : [row], error: null };
    }
    const found = rows.filter(row => this.filters.every(filter => filter(row)));
    if (this.op === 'update') for (const row of found) {
      Object.assign(row, this.value);
      // send_approvals_bump_revision
      if ('payload' in this.value) row.revision += 1;
    }
    const copies = found.map(row => ({ ...row }));
    return { data: single ? copies[0] ?? null : copies, error: null, count: found.length };
  }
}

class Db {
  broken = '';
  migrated = true;
  raced = false;
  box: Row = { id: BOX, workspace_id: WS, provider: 'imap', status: 'active', last_error: null, visibility: 'private',
    owner_user_id: ME, deleted_at: null, parked_at: null };
  tables: Record<string, Row[]>;
  constructor(row: Row) {
    row.inboxes = this.box;
    this.tables = { send_approvals: [row], scheduled_sends: [], inboxes: [this.box], workspace_members: [], users: [],
      triage_rules: [{ id: RULE, workspace_id: WS, deleted_at: null }],
      api_keys: [{ id: KEY, workspace_id: WS, deleted_at: null, inbox_ids: null }],
      workspaces: [{ id: WS, sends_frozen_at: null, allowed_recipient_domains: null, approval_window_hours: 72, deleted_at: null }] };
  }
  from(table: string) { return new Query(this, table); }
  allowance: Row | null = null;
  rpc(name: string) {
    const answer = { data: name === 'workspace_action_allowance' ? this.allowance : null, error: null };
    return { maybeSingle: async () => answer, then: (done: any) => Promise.resolve(answer).then(done) };
  }
  get created() { return this.tables.send_approvals.filter(row => row.reforward_of); }
}

const message = { inbox_id: BOX, to: ['a@example.org'], cc: [], bcc: [], subject: 'Letter', body: 'Hello', include_signature: false };
const draft = { inbox_id: BOX, draft_id: 'd', draft_digest: 'a'.repeat(64), draft_snapshot: { v: 1, to: ['a@example.org'], cc: [], bcc: [], reply_to: [],
  subject: 'Letter', body_text: 'Hello', body_html: null, body_truncated: false, attachments: [] } };

function setup(over: Row = {}, payload: unknown = message, ctxOver: Row = {}) {
  const row: Row = { id: OLD, workspace_id: WS, inbox_id: BOX, api_key_id: KEY, requested_by: OTHER, operation: 'email_send',
    status: 'expired', revision: 2, created_at: '2026-12-16T10:00:00.123456+00:00', expires_at: at(-HOUR), decided_at: at(-HOUR),
    decided_by: null, send_at: null, payload_encrypted: true, payload: seal(payload), summary: seal({ to: ['a@example.org'], subject: 'Letter' }),
    hold_reason: null, dedupe_key: null, triage_rule_id: null, triage_rule_name: null, reforward_of: null, no_approval_wait_reason: null, ...over };
  const db = new Db(row);
  const ctx = { db, fixture: false, workspaceId: WS, userId: ME, inboxIds: [BOX], role: 'owner', ...ctxOver } as any;
  const command: Row = { action: 'renew', id: OLD, mailboxId: BOX, createdAt: row.created_at, version: String(row.revision) };
  const entry = async () => (await readActivity(ctx, [db.box as any])).find(item => item.id === OLD) as any;
  const renew = (more: Row = {}) => changeActivity(ctx, { ...command, ...more });
  const refused = (status: number, reason?: string, more: Row = {}) => assert.rejects(renew(more), (error: any) => {
    assert.ok(error instanceof MobileError, String(error));
    assert.deepEqual([error.status, reason && error.reason], [status, reason]);
    assert.equal(db.created.length, 0);
    return true;
  });
  return { db, ctx, row, command, entry, renew, refused };
}

const operations: [string, Row, unknown][] = [
  ['email_send', {}, message],
  ['email_reply', { operation: 'email_reply' }, { inbox_id: BOX, message_id: 'INBOX:7', body: 'Thanks' }],
  ['draft_send', { operation: 'draft_send' }, draft],
  ['email_forward', { operation: 'email_forward' }, { inbox_id: BOX, message_id: 'INBOX:7', to: ['a@example.org'] }],
  ['rule forward', { operation: 'email_forward', triage_rule_id: RULE, triage_rule_name: 'Receipts' }, { inbox_id: BOX, message_id: 'INBOX:7', to: ['a@example.org'] }],
  ['schedule_create', { operation: 'schedule_create', send_at: at(48 * HOUR) }, message],
];

for (const [name, over, payload] of operations) test('renews ' + name + ' as a new request, and sends nothing', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'ok' }));
  const { db, row, entry, renew } = setup(over, payload);
  assert.equal((await entry()).canRenew, true);
  await renew();
  const [next] = db.created;
  assert.equal(db.created.length, 1);
  assert.equal(next.status, 'pending');
  assert.equal(next.reforward_of, OLD);
  assert.equal(next.renewed_by, ME);
  assert.equal(next.requested_by, OTHER, 'whose send it is stays the same');
  assert.equal(next.decided_by, undefined);
  assert.equal(next.hold_reason, null);
  assert.deepEqual(next.payload, row.payload);
  assert.equal(next.send_at, over.send_at ?? null);
  const hours = (Date.parse(next.expires_at) - Date.now()) / HOUR;
  const window = name === 'rule forward' ? 168 : 72;
  assert.ok(hours > window - 1 && hours <= window, 'a full window: ' + hours);
  assert.equal(db.tables.scheduled_sends.length, 0);
  const after = await entry();
  assert.equal(after.canRenew, undefined);
  assert.equal(after.renewedAs, next.id);
  assert.ok(present({ ...setup().ctx, db } as any, next as any), 'and it can be reviewed');
});

// "Request approval again" with what somebody was typing when the time ran out. Two calls, made only
// from the request on the screen and from the answer to the first one.
const signed = { ...message, body: 'Hello\n\n-- \nAnn', html_body: 'Hello\n<div class="mcpemails-signature"><p>Ann</p></div>',
  attachments: [{ filename: 'hello.txt', mime_type: 'text/plain', data: 'SGVsbG8=' }] };
for (const [name, over, payload] of [...operations, ['signed email_send', {}, signed] as (typeof operations)[number]])
  test('an expired ' + name + ' goes back up with the text being typed', async t => {
    const rewrites: Row[] = [];
    t.mock.method(globalThis, 'fetch', async (input: any, init: any) => {
      if (String(input).endsWith('/approval-draft-edit')) rewrites.push(JSON.parse(init.body));
      return Response.json({ status: 'ok' });
    });
    const { db, ctx, row } = setup({ ...over, requested_by: ME, status: 'pending', decided_at: null, expires_at: at(HOUR) }, payload);
    const [open] = await readApprovals(ctx);
    row.expires_at = at(-1);

    await changeActivity(ctx, { action: 'renew', id: open.id, mailboxId: open.mailboxId, createdAt: open.createdAt, version: String(open.revision) });
    const { renewedAs } = (await readActivity(ctx, [db.box as any])).find(item => item.id === open.id) as any;
    const next = (await readApprovals(ctx)).find(item => item.id === renewedAs)!;
    assert.deepEqual([next.revision, next.canDecide, next.draft, next.edit], [1, true, open.draft, open.edit]);
    // The original is sent as it is, so there is no text to keep.
    if (row.operation === 'email_forward') return assert.ok(!open.edit && !open.draft!.editable);

    // The files are named as they were on the expired one.
    const { subject, to, cc, bcc, sendAt, attachments } = open.draft!;
    await changeApproval(ctx, { action: 'edit', id: next.id, mailboxId: next.mailboxId, createdAt: next.createdAt, revision: next.revision,
      draft: { subject, to, cc, bcc, sendAt, body: 'What I typed', attachments }, ...(next.edit ? { keep: true } : {}) });
    const [saved] = db.created;
    assert.deepEqual([db.created.length, saved.status, row.status], [1, 'pending', 'expired']);
    if (row.operation === 'draft_send') {
      // The words are in the mailbox. mcp-server rewrites them there, for the new request.
      assert.deepEqual(rewrites.map(sent => [sent.approval_id, sent.created_at, sent.revision, sent.text]), [[next.id, next.createdAt, 1, 'What I typed']]);
    } else {
      assert.deepEqual([saved.revision, readPayload(saved)!.body], [2, name.startsWith('signed') ? 'What I typed\n\n-- \nAnn' : 'What I typed']);
      assert.equal(readPayload(saved)!.message_id, (payload as Row).message_id);
      assert.deepEqual(readPayload(saved)!.attachments, (payload as Row).attachments ?? []);
    }
    assert.equal(db.tables.scheduled_sends.length, 0);
  });

test('a send time that passed meanwhile is given with the first call, and kept in the second', async () => {
  const { db, ctx, renew } = setup({ operation: 'schedule_create', requested_by: ME, send_at: at(-HOUR) });
  const sendAt = at(24 * HOUR);
  await renew({ sendAt });
  const [next] = await readApprovals(ctx);
  const { id, mailboxId, createdAt, revision } = next;
  const save = (time: string) => changeApproval(ctx, { action: 'edit', id, mailboxId, createdAt, revision,
    draft: { subject: 'Letter', to: ['a@example.org'], cc: [], bcc: [], body: 'What I typed', sendAt: time } });
  await assert.rejects(save(at(-HOUR)), { status: 400 });
  await save(next.draft!.sendAt!);
  assert.deepEqual([db.created[0].send_at, readPayload(db.created[0])!.body], [sendAt, 'What I typed']);
});

test('who could not edit the expired request cannot edit the new one either', async () => {
  const { ctx, renew } = setup();
  await renew();
  const [next] = await readApprovals(ctx);
  assert.deepEqual([next.canDecide, next.draft!.editable, next.edit], [true, false, undefined]);
});

test('a request that is past its deadline but not retired yet can be renewed, and is closed', async () => {
  const { db, row, entry, renew } = setup({ status: 'pending', decided_at: null });
  assert.equal((await entry()).canRenew, true);
  await renew();
  assert.equal(db.created.length, 1);
  assert.deepEqual([row.status, row.decided_at], ['expired', row.expires_at]);
});

test('only an expired request with its message can be renewed', async () => {
  for (const [over, payload, reason] of [
    [{ payload: {} }, message, 'gone'], [{ payload: { v: 1, data: 'broken' } }, message, 'gone'],
    [{ expires_at: at(-8 * 24 * HOUR), decided_at: at(-8 * 24 * HOUR) }, message, 'not_expired'],
    [{ status: 'pending', expires_at: at(HOUR), decided_at: null }, message, 'not_expired'],
    [{ status: 'rejected' }, message, 'not_expired'], [{ status: 'approved' }, message, 'not_expired'], [{ status: 'cancelled' }, message, 'not_expired'],
    [{ operation: 'draft_send' }, { inbox_id: BOX, draft_id: 'd' }, 'gone'],
    [{ operation: 'schedule_create' }, message, 'not_expired'],
  ] as [Row, unknown, string][]) {
    const { entry, refused } = setup(over, payload);
    assert.ok(!(await entry())?.canRenew, JSON.stringify(over).slice(0, 80));
    await refused(409, reason);
  }
});

test('the request must be exactly the one on the phone', async () => {
  const { refused } = setup();
  await refused(409, 'changed', { version: '1' });
  await refused(409, 'changed', { createdAt: '2026-12-16T10:00:00.123457+00:00' });
  await refused(409, 'changed', { id: OTHER });
  await refused(403, undefined, { mailboxId: OTHER });
  for (const bad of [{ version: 2 }, { version: '0' }, { sendAt: 1 }, { to: ['x@example.org'] }, { id: 'x' }]) await refused(400, undefined, bad);
});

test('renewing takes the same permission as deciding, checked now', async () => {
  const shared = (over: Row = {}, role = 'member') => {
    const made = setup(over, message, { role });
    Object.assign(made.db.box, { visibility: 'company', owner_user_id: OTHER });
    return made;
  };
  for (const made of [shared(), shared({}, 'viewer'), setup({}, message, { role: 'viewer' }),
    setup({ hold_reason: 'recipient_rule' }, message, { role: 'member' })]) {
    assert.ok(!(await made.entry())?.canRenew);
    await made.refused(403);
  }
  const hidden = setup();
  hidden.db.box.owner_user_id = OTHER;
  assert.ok(!(await hidden.entry())?.canRenew);
  await hidden.refused(403);
  const member = setup({}, message, { role: 'member' });
  await member.renew();
  assert.equal(member.db.created.length, 1, 'a member renews in their own mailbox');
  const admin = shared({}, 'admin');
  await admin.renew();
  assert.equal(admin.db.created.length, 1);
});

test('the mailbox has to be connected, in use and there', async () => {
  for (const box of [{ status: 'error' }, { parked_at: at(0) }, { deleted_at: at(0) }]) {
    const { db, refused } = setup();
    Object.assign(db.box, box);
    await refused(409);
  }
  const { db, entry } = setup();
  db.box.status = 'error';
  assert.equal((await entry()).canRenew, true, 'the phone offers to reconnect first');
});

test('a double tap, a second phone and a retry leave one live request', async () => {
  const { db, renew } = setup();
  await Promise.all([renew(), renew(), renew()]);
  await renew();
  assert.equal(db.created.length, 1);
  // The new one was decided: the old one can not bring it back.
  db.created[0].status = 'rejected';
  await assert.rejects(renew(), { status: 409 });
  assert.equal(db.created.length, 1);
});

test('an approval that lands at the deadline wins over the renewal', async () => {
  const { db, renew } = setup();
  db.raced = true;
  await assert.rejects(renew(), { status: 409, reason: 'not_expired' });
  assert.equal(db.created.length, 0);
});

test('a renewed request that expires too can be renewed, the first one can not', async () => {
  const { db, renew, ctx, entry } = setup();
  await renew();
  const [second] = db.created;
  Object.assign(second, { expires_at: at(-HOUR), id: uid(9) });
  await assert.rejects(renew(), { status: 409 });
  assert.equal((await entry()).canRenew, undefined);
  await changeActivity(ctx, { action: 'renew', id: second.id, mailboxId: BOX, createdAt: second.created_at, version: '1' });
  assert.deepEqual(db.created.map(row => row.reforward_of), [OLD, second.id]);
});

test('a send whose time has passed needs a new one', async () => {
  for (const operation of ['schedule_create', 'email_send']) {
    const { db, renew, refused } = setup({ operation, send_at: at(-HOUR) });
    await refused(409, 'late');
    for (const sendAt of [at(-HOUR), at(30_000), at(366 * 24 * HOUR), 'tomorrow', at(HOUR).replace('Z', '+00:00')]) await refused(400, 'late', { sendAt });
    const sendAt = at(24 * HOUR);
    await renew({ sendAt });
    assert.equal(db.created[0].send_at, sendAt);
  }
  await setup().refused(400, 'late', { sendAt: at(HOUR) });
});

test('a changed or removed draft is not renewed, an unreachable mailbox does not stop it', async t => {
  let answer: unknown;
  t.mock.method(globalThis, 'fetch', async (input: any, init: any) => {
    assert.match(String(input), /\/approval-original$/);
    assert.deepEqual(JSON.parse(init.body), { approval_id: OLD, workspace_id: WS });
    if (!answer) throw new Error('down');
    return Response.json(answer);
  });
  for (const reason of ['draft_changed', 'draft_gone']) {
    answer = { status: 'unavailable', reason };
    await setup({ operation: 'draft_send' }, draft).refused(409, 'draft_changed');
  }
  for (const known of [undefined, { status: 'unavailable', reason: 'mailbox' }, { status: 'unavailable', reason: 'not_forward' }]) {
    answer = known;
    const { db, renew } = setup({ operation: 'draft_send' }, draft);
    await renew();
    assert.equal(db.created.length, 1);
  }
});

test('a frozen workspace, a used-up plan, a deleted key and a mailbox taken from the key stop it', async () => {
  const frozen = setup();
  frozen.db.tables.workspaces[0].sends_frozen_at = at(0);
  await frozen.refused(409, 'paused');
  const spent = setup();
  spent.db.allowance = { exempt: false, in_grace: false, cap: 100, remaining: 0 };
  await spent.refused(409, 'limit');
  const deleted = setup();
  deleted.db.tables.api_keys[0].deleted_at = at(0);
  assert.equal((await deleted.entry()).canRenew, undefined);
  await deleted.refused(409, 'key_gone');
  const narrowed = setup();
  narrowed.db.tables.api_keys[0].inbox_ids = [OTHER];
  await narrowed.refused(409, 'key_gone');
  for (const table of ['workspaces', 'api_keys']) {
    const down = setup();
    down.db.broken = table;
    await down.refused(503);
  }
});

test('the recipient rule of today holds it for an owner or admin', async () => {
  const outside = setup();
  outside.db.tables.workspaces[0].allowed_recipient_domains = ['example.com'];
  await outside.renew();
  assert.equal(outside.db.created[0].hold_reason, 'recipient_rule');
  const inside = setup({ hold_reason: 'recipient_rule' });
  inside.db.tables.workspaces[0].allowed_recipient_domains = ['example.org'];
  await inside.renew();
  assert.equal(inside.db.created[0].hold_reason, null, 'the rule allows it now');
  const member = setup({}, message, { role: 'member' });
  member.db.tables.workspaces[0].allowed_recipient_domains = ['example.com'];
  await member.refused(403, 'not_allowed');
  // Bcc and an address that can not be read count as outside.
  for (const bcc of [['x@example.com'], ['nobody']]) {
    const hidden = setup({}, { ...message, bcc });
    hidden.db.tables.workspaces[0].allowed_recipient_domains = ['example.org'];
    await hidden.renew();
    assert.equal(hidden.db.created[0].hold_reason, 'recipient_rule');
  }
});

test('a forward from a deleted rule, or of a message that is waiting again, is not renewed', async () => {
  const over = { operation: 'email_forward', triage_rule_id: RULE, triage_rule_name: 'Receipts' };
  const payload = { inbox_id: BOX, message_id: 'INBOX:7', to: ['a@example.org'] };
  const deleted = setup(over, payload);
  deleted.db.tables.triage_rules[0].deleted_at = at(0);
  assert.equal((await deleted.entry()).canRenew, undefined);
  await deleted.refused(409, 'refused');
  const again = setup(over, payload);
  again.db.tables.send_approvals.push({ ...again.row, id: OTHER, status: 'pending', expires_at: at(HOUR), decided_at: null });
  await again.refused(409, 'refused');
});

test('a held schedule without a key keeps the hold that lets it be sent', async () => {
  const over = { operation: 'schedule_create', api_key_id: null, requested_by: ME, send_at: at(-HOUR), hold_reason: 'schedule_review' };
  const { db, renew } = setup(over);
  await renew({ sendAt: at(HOUR) });
  assert.equal(db.created[0].hold_reason, 'schedule_review');
  assert.equal(db.created[0].api_key_id, null);
  await setup({ ...over, hold_reason: null }).refused(409, 'not_expired', { sendAt: at(HOUR) });
});

test('it works before the migration, without the note of who renewed it', async () => {
  const { db, renew } = setup();
  db.migrated = false;
  await renew();
  assert.equal(db.created.length, 1);
  assert.ok(!('renewed_by' in db.created[0]));
});

test('the test account renews its own sample and stays silent', async () => {
  const over = { payload: {}, api_key_id: null, requested_by: ME, summary: { subject: 'Letter', to: ['jo@fixture.invalid'], body: 'Hello' } };
  const { db, entry, renew } = setup(over, null, { fixture: true });
  assert.equal((await entry()).canRenew, true);
  await renew();
  const [next] = db.created;
  assert.ok(next.request_notice_at && next.reminder_notice_at && next.queued_notice_at && next.failed_notice_at);
  assert.deepEqual([next.api_key_id, next.requested_by, next.payload], [null, ME, {}]);
  await setup({ ...over, requested_by: OTHER }, null, { fixture: true }).refused(403);
});

test('store builds accept an answer with a renewable and a renewed request', async () => {
  const { ctx, db, entry, renew } = setup();
  const answer = async () => JSON.parse(JSON.stringify({
    user: { id: ME, email: 'a@example.org' }, workspaceId: WS, chatEnabled: true, canWrite: true, noDelivery: false,
    mailboxes: [{ id: BOX, email: 'a@example.org', provider: 'imap', status: 'active', canEdit: true, policy: 'off',
      notifications: { enabled: false, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null } }],
    attention: [], activity: await readActivity(ctx, [db.box as any]),
  }));
  assert.equal((await answer()).activity[0].canRenew, true);
  for (const build of builds) assert.ok(build.isAppData(await answer()));
  await renew();
  assert.ok((await entry()).renewedAs);
  for (const build of builds) assert.ok(build.isAppData(await answer()));
});
