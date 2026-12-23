import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import type { Database } from '@/types/database.types';
// eslint-disable-next-line no-restricted-imports -- typed in-memory fake transport, never use a live service client in this test
import { createClient } from '@supabase/supabase-js';
import { encryptToken } from '@/lib/crypto';
import { approveAndQueueFake, missingFunction } from '@/lib/approvals/queue.fake';
import { BATCH_MAX, changeApproval, decideBatch, readApprovals } from './approvals';
import type { MobileContext } from './auth';

process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
const userId = '11111111-aaaa-4111-8111-aaaaaaaaaaaa';
const workspaceId = '22222222-aaaa-4111-8111-aaaaaaaaaaaa';
const mailboxId = '44444444-aaaa-4111-8111-aaaaaaaaaaaa';
const createdAt = '2026-12-16T10:00:00.000Z';
const future = '2099-02-01T12:00:00.000Z';
const id = (n: number) => '33333333-aaaa-4111-8111-' + String(n).padStart(12, '0');
const key = (n: number) => ({ id: id(n), mailboxId, createdAt, revision: 3 });
const seal = (v: unknown) => ({ v: 1, data: encryptToken(JSON.stringify(v)) });
const draft = { to: ['a@fixture.invalid'], cc: [], bcc: [], body: 'Hello', subject: 'Letter', sendAt: null };
const forward = { operation: 'email_forward', triage_rule_name: 'Receipts',
  summary: seal({ subject: 'Fwd: Receipt', to: draft.to }), payload: seal({ inbox_id: mailboxId, message_id: 'm', to: draft.to }) };
type Fields = Record<string, unknown>;

// Real query encoding against an in-memory table that honours the claim's filters.
function setup(patches: Fields[], { fixture = false, remaining = 100, delay = 0, fail, legacy, brakes = {} }: {
  legacy?: boolean; brakes?: { frozen?: boolean; paused?: boolean; used?: number };
  fixture?: boolean; remaining?: number; delay?: number; fail?: (call: string, approval: string | null) => 'before' | 'after' | undefined;
} = {}) {
  const inbox = { visibility: 'private', owner_user_id: userId, status: 'active' };
  const rows: Fields[] = patches.map((patch, n) => ({
    id: id(n), inbox_id: mailboxId, workspace_id: workspaceId, requested_by: userId, revision: 3, created_at: createdAt,
    status: 'pending', operation: 'email_send', api_key_id: fixture ? null : 'key', payload_encrypted: true,
    payload: fixture ? {} : seal({ ...draft, inbox_id: mailboxId }), summary: fixture ? draft : seal(draft),
    send_at: null, expires_at: future, request_notice_at: future, queued_notice_at: future, failed_notice_at: future,
    reminder_notice_at: future, dispatch_scheduled_send_id: null, inboxes: inbox, ...patch,
  }));
  const calls: string[] = [];
  const queued: string[] = [];
  const sends: Fields[] = [];
  const queue = (send: Fields) => { sends.push(send); queued.push((send.payload as { approval_id: string }).approval_id); };
  let open = 0;
  let peak = 0;
  const db = createClient<Database>('https://test.invalid', 'test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const query = url.searchParams;
      const call = init?.method + ' ' + url.pathname.split('/').pop();
      calls.push(call);
      peak = Math.max(peak, ++open);
      await new Promise(resolve => setTimeout(resolve, delay));
      open--;
      const eq = query.get('id')?.replace(/^eq\./, '') ?? null;
      const failure = fail?.(call, call === 'POST scheduled_sends' ? JSON.parse(String(init?.body)).payload.approval_id
        : call === 'POST approve_and_queue_send' ? JSON.parse(String(init?.body)).p_approval_id : eq);
      const broken = () => Response.json({ message: 'timeout' }, { status: 500 });
      if (failure === 'before') return broken();
      if (call.endsWith('workspace_action_allowance')) return Response.json({ cap: 150, remaining });
      if (call === 'POST queued_rule_forwards') return Response.json(sends.filter(send => send.status === 'pending' &&
        rows.find(row => row.id === (send.payload as { approval_id: string }).approval_id)?.triage_rule_name).length);
      if (call === 'POST approve_and_queue_send') {
        if (legacy) return Response.json(missingFunction, { status: 404 });
        const added: Fields[] = [];
        const done = approveAndQueueFake(rows, added, JSON.parse(String(init?.body)));
        added.forEach(queue);
        return failure === 'after' ? broken() : Response.json(done);
      }
      if (call === 'POST scheduled_sends') {
        queue(JSON.parse(String(init?.body)));
        return failure === 'after' ? broken() : new Response(null, { status: 201 });
      }
      if (call === 'GET scheduled_sends') return Response.json(sends.filter(send =>
        (query.get('payload->>approval_id') ?? '').includes((send.payload as { approval_id: string }).approval_id)));
      if (call === 'GET workspaces') return Response.json([{ sends_frozen_at: brakes.frozen ? createdAt : null }]);
      if (call === 'GET inbox_send_brakes') return Response.json([{ refusal_pause_until: brakes.paused ? future : null }]);
      if (call === 'GET outbound_send_events') return Response.json([{ messages: brakes.used ?? 0 }]);
      if (!call.endsWith('send_approvals')) return new Response(null, { status: 204 });
      const live = query.get('or') || init?.method === 'PATCH';
      const found = rows.filter(row => ['id', 'inbox_id', 'created_at', 'revision', 'status', 'workspace_id'].every(name => {
        const filter = query.get(name);
        return !filter || (filter.startsWith('in.(') ? filter.includes(String(row[name])) : filter === 'eq.' + row[name]);
      }) && (!live || !row.expires_at || Date.parse(String(row.expires_at)) > Date.now()));
      const body = init?.method === 'PATCH' ? found.map(row => Object.assign(row, JSON.parse(String(init.body)))) : found;
      if (failure === 'after') return broken();
      return Response.json(structuredClone(body), { headers: { 'content-range': '0-0/' + body.length } });
    } },
  });
  const ctx: MobileContext = { db, fixture, workspaceId, userId, email: fixture ? 'mobile@fixture.invalid' : 'a@example.org',
    inboxIds: [mailboxId], role: 'owner' };
  return { ctx, rows, calls, queued, peak: () => peak };
}
const approve = (count: number) => ({ action: 'approve', items: Array.from({ length: count }, (_, n) => key(n)) });
const outcomes = async (ctx: MobileContext, body: unknown, now?: () => number) =>
  (await decideBatch(ctx, body, now)).results.map(result => result.outcome);
const count = (calls: string[], call: string) => calls.filter(c => c === call).length;

test('a batch decides every item once, a few at a time, and wakes the dispatcher once', async () => {
  const { ctx, rows, calls, queued, peak } = setup(Array.from({ length: 30 }, () => ({})), { delay: 1 });
  assert.deepEqual(await outcomes(ctx, approve(30)), Array(30).fill('done'));
  assert.ok(rows.every(row => row.status === 'approved' && row.decided_by === userId && row.decided_via === 'review_page' && row.decided_at));
  assert.equal(new Set(queued).size, 30);
  assert.equal(queued.length, 30);
  assert.equal(count(calls, 'POST dispatch_scheduled_sends'), 1);
  assert.ok(peak() > 1 && peak() <= 5);
});

test('denying queues and wakes nothing', async () => {
  const { ctx, rows, calls } = setup([{}, {}]);
  assert.deepEqual(await outcomes(ctx, { ...approve(2), action: 'reject' }), ['done', 'done']);
  assert.ok(rows.every(row => row.status === 'rejected'));
  assert.ok(!calls.some(call => call.startsWith('POST') || call.endsWith('workspaces')));
});

test('repeating a request, or racing it, never queues a second send', async () => {
  const { ctx, queued } = setup([{}, {}, {}], { delay: 1 });
  const twice = await Promise.all([outcomes(ctx, approve(3)), outcomes(ctx, approve(3))]);
  assert.ok(twice.flat().every(outcome => ['done', 'unknown', 'handled'].includes(outcome)));
  // Still this person's own decision from a moment ago, with its one send queued.
  assert.deepEqual(await outcomes(ctx, approve(3)), ['done', 'done', 'done']);
  assert.equal(queued.length, 3);
});

test('each item is judged on its own and refusals say why', async () => {
  const elsewhere = '55555555-aaaa-4111-8111-aaaaaaaaaaaa';
  const { ctx, rows, queued } = setup([
    {}, { revision: 4 }, { expires_at: createdAt }, { status: 'approved', decided_by: 'someone', decided_at: createdAt },
    { inboxes: { visibility: 'private', owner_user_id: workspaceId, status: 'active' } },
    { inboxes: { visibility: 'private', owner_user_id: userId, status: 'error' } },
    { send_at: createdAt }, { inbox_id: elsewhere }, { no_approval_wait_reason: 'sender_unverified', ...forward },
    { operation: 'other' }, { send_at: future }, { created_at: future }, {},
  ]);
  const body = approve(13);
  body.items[7] = { ...key(7), mailboxId: elsewhere };
  assert.deepEqual(await outcomes(ctx, body), ['done', 'changed', 'expired', 'handled', 'not_allowed', 'mailbox', 'late',
    'not_allowed', 'review', 'not_allowed', 'done', 'changed', 'done']);
  assert.deepEqual([...queued].sort(), [id(0), id(10), id(12)]);
  assert.ok([1, 4, 5, 6, 7, 8, 9, 11].every(n => rows[n].status === 'pending'));
  assert.deepEqual(await outcomes(ctx, { action: 'approve', items: [key(99)] }), ['handled']);
});

test('roles and company recipient rules hold for every item', async () => {
  const company = { visibility: 'company', owner_user_id: null, status: 'active' };
  const own = {};
  const patches = [{ inboxes: company }, own, { hold_reason: 'recipient_rule' }];
  const member = setup(patches);
  assert.deepEqual(await outcomes({ ...member.ctx, role: 'member' }, approve(3)), ['not_allowed', 'done', 'not_allowed']);
  const viewer = setup(patches);
  assert.deepEqual(await outcomes({ ...viewer.ctx, role: 'viewer' }, approve(3)), Array(3).fill('not_allowed'));
  assert.equal(viewer.queued.length, 0);
});

test('forwards count against one reading of the plan, never past what is left', async () => {
  const { ctx, calls, queued } = setup([forward, {}, forward, forward, forward], { remaining: 2, delay: 1 });
  const result = await outcomes(ctx, approve(5));
  assert.equal(result.filter(outcome => outcome === 'limit').length, 2);
  assert.equal(result[1], 'done');
  assert.equal(queued.length, 3);
  assert.equal(count(calls, 'POST workspace_action_allowance'), 1);
});

test('a write without a clear answer is done only with its send queued, and never sends twice', async () => {
  for (const legacy of [false, true]) {
    const claim = legacy ? 'PATCH send_approvals' : 'POST approve_and_queue_send';
    const lost = setup([{}, {}, {}], { legacy, fail: (call, row) => call !== claim ? undefined
      : row === id(0) ? 'after' : row === id(1) ? 'before' : undefined });
    assert.deepEqual(await outcomes(lost.ctx, approve(3)), ['done', 'failed', 'done']);
    assert.equal(lost.rows[1].status, 'pending');
    assert.deepEqual([...lost.queued].sort(), [id(0), id(2)]);
    assert.deepEqual(await outcomes(lost.ctx, { action: 'approve', items: [key(0)] }), ['done']);
    assert.equal(lost.queued.length, 2);
  }
  const down = setup([{}, {}], { fail: call => call.endsWith('send_approvals') ? 'before' : undefined });
  assert.deepEqual(await outcomes(down.ctx, approve(2)), ['unknown', 'unknown']);
  const denied = setup([{}], { fail: call => call === 'PATCH send_approvals' ? 'after' : undefined });
  assert.deepEqual(await outcomes(denied.ctx, { ...approve(1), action: 'reject' }), ['done']);
});

test('a request approved just now without a queued send is never called done', async () => {
  const { ctx, queued } = setup([{ status: 'approved', decided_by: userId, decided_at: new Date().toISOString() }]);
  assert.deepEqual(await outcomes(ctx, approve(1)), ['unknown']);
  assert.equal(queued.length, 0);
});

test('forwards approved in an earlier request come out of what is left', async () => {
  const { ctx, queued } = setup(Array(4).fill(forward), { remaining: 3 });
  assert.deepEqual(await outcomes(ctx, { action: 'approve', items: [key(0), key(1)] }), ['done', 'done']);
  assert.deepEqual((await outcomes(ctx, { action: 'approve', items: [key(2), key(3)] })).sort(), ['done', 'limit']);
  assert.equal(queued.length, 3);
});

test('with sending on hold nothing is approved, and denying still works', async () => {
  const patches = [{}, { send_at: future }];
  for (const [brakes, expected] of [[{ frozen: true }, ['paused', 'paused']], [{ paused: true }, ['paused', 'done']],
    [{ used: 500 }, ['daily', 'done']], [{ used: 499 }, ['done', 'done']]] as const) {
    const { ctx, queued } = setup(patches, { brakes });
    assert.deepEqual(await outcomes(ctx, approve(2)), expected);
    assert.equal(queued.length, expected.filter(outcome => outcome === 'done').length);
    assert.deepEqual(await outcomes(setup(patches, { brakes }).ctx, { ...approve(2), action: 'reject' }), ['done', 'done']);
  }
  const { ctx } = setup([{}, {}, {}], { brakes: { used: 498 } });
  assert.deepEqual((await outcomes(ctx, approve(3))).sort(), ['daily', 'done', 'done']);
});

test('what the batch sheet can not show from the draft comes as finished lines', async () => {
  const snapshot = { v: 1, subject: 'Letter', body_text: 'Hello', body_html: null, body_truncated: false, to: draft.to,
    cc: [], bcc: [], reply_to: ['b@example.org'], attachments: [{ filename: 'plan.pdf' }] };
  const { ctx } = setup([{}, { payload: seal({ ...draft, inbox_id: mailboxId, from: 'alias@example.org' }) },
    { operation: 'draft_send', payload: seal({ inbox_id: mailboxId, draft_id: 'd', draft_digest: 'a'.repeat(64), draft_snapshot: snapshot }) },
    forward, { ...forward, payload: seal({ inbox_id: mailboxId, message_id: 'm', to: draft.to, include_attachments: false }) }]);
  assert.deepEqual((await readApprovals(ctx)).map(item => item.notes), [undefined, ['Sent from: alias@example.org'],
    ['Replies go to: b@example.org', 'Attachments: plan.pdf'], ['Forwards the original message and its attachments.'],
    ['Forwards the original message without its attachments.']]);
  for (const item of await readApprovals({ ...ctx, role: 'viewer' })) assert.ok(!('notes' in item));
});

test('nothing starts after the time limit, and what was not started still waits', async () => {
  const { ctx, rows } = setup(Array.from({ length: 12 }, () => ({})));
  let time = Date.now();
  const result = await outcomes(ctx, approve(12), () => { time += 2000; return time; });
  assert.ok(result.includes('done') && result.includes('failed'));
  result.forEach((outcome, n) => assert.equal(rows[n].status, outcome === 'done' ? 'approved' : 'pending'));
});

test('malformed, repeated and oversized batches are refused before anything is read', async () => {
  const { ctx, calls } = setup([{}, {}]);
  for (const body of [null, {}, { action: 'edit', items: [key(0)] }, { action: 'approve', items: [] }, { ...approve(1), extra: 1 },
    { action: 'approve', items: [key(0), key(0)] }, { action: 'approve', items: [key(10), { ...key(10), id: id(10).toUpperCase() }] },
    { action: 'approve', items: [{ ...key(0), draft }] },
    { action: 'approve', items: [{ ...key(0), revision: '3' }] }, approve(BATCH_MAX + 1)])
    await assert.rejects(decideBatch(ctx, body), { status: 400 });
  assert.equal(calls.length, 0);
});

test('the no-delivery account changes rows and never reaches the queue', async () => {
  const { ctx, rows, calls } = setup([{}, {}, { api_key_id: 'key' }], { fixture: true });
  assert.deepEqual(await outcomes(ctx, approve(3)), ['done', 'done', 'not_allowed']);
  assert.equal(rows[0].decision_note, 'Staging simulation. No delivery.');
  assert.ok(calls.every(call => call.endsWith('send_approvals')));
});

test('a single decision still wakes the dispatcher itself and keeps its answers', async () => {
  const { ctx, calls, queued } = setup([{}, { send_at: createdAt }]);
  await changeApproval(ctx, { ...key(0), action: 'approve' });
  assert.equal(count(calls, 'POST dispatch_scheduled_sends'), 1);
  assert.deepEqual(queued, [id(0)]);
  await assert.rejects(changeApproval(ctx, { ...key(0), action: 'approve' }), { status: 409 });
  await assert.rejects(changeApproval(ctx, { ...key(1), action: 'approve' }), { status: 409 });
});
