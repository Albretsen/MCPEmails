import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import type { Database } from '@/types/database.types';
// eslint-disable-next-line no-restricted-imports -- typed in-memory fake transport, never use a live service client in this test
import { createClient } from '@supabase/supabase-js';
import { encryptToken } from '@/lib/crypto';
import { readPayload, readSummary } from '@/lib/approvals/payload';
import { changeApproval, notificationApproval, readApprovals } from './approvals';
import { filesFor, readAttachment } from './attachments';
import type { MobileContext } from './auth';

process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
const userId = '11111111-aaaa-4111-8111-aaaaaaaaaaaa';
const workspaceId = '22222222-aaaa-4111-8111-aaaaaaaaaaaa';
const key = {
  id: '33333333-aaaa-4111-8111-aaaaaaaaaaaa', mailboxId: '44444444-aaaa-4111-8111-aaaaaaaaaaaa',
  revision: 3, createdAt: '2026-12-16T10:00:00.000Z',
};
const draft = { to: ['a@fixture.invalid'], cc: [], bcc: [], body: 'Hello', subject: 'Letter', sendAt: null };
const file = { name: 'hello.txt', mime: 'text/plain', base64: 'SGVsbG8=' };
const metadata = { name: file.name, mime: file.mime, size: 5, id: '0' };
const future = '2099-02-01T12:00:00.000Z';
const seal = (v: unknown) => ({ v: 1, data: encryptToken(JSON.stringify(v)) });
const source = { ...draft, html_body: 'Hello', inbox_id: key.mailboxId, include_signature: false };

// Real Supabase query encoding against an isolated PostgREST transport. No network.
function setup(fixture = true, patch: Record<string, unknown> = {}) {
  const row = {
    id: key.id, inbox_id: key.mailboxId, workspace_id: workspaceId, requested_by: userId, revision: key.revision,
    created_at: key.createdAt, status: 'pending', operation: 'email_send', api_key_id: fixture ? null : 'key',
    payload_encrypted: true, payload: fixture ? {} : seal(source), summary: fixture ? draft : seal(draft),
    send_at: null, expires_at: future, request_notice_at: future, queued_notice_at: future,
    failed_notice_at: future, reminder_notice_at: future, dispatch_scheduled_send_id: null,
    workspaces: { chat_send_confirm_enabled: true },
    inboxes: { id: key.mailboxId, visibility: 'private', owner_user_id: userId, status: 'active' }, ...patch,
  };
  const calls: string[] = [];
  let conflict = false;
  const db = createClient<Database>('https://test.invalid', 'test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const path = url.pathname.split('/').pop();
      calls.push(init?.method + ' ' + path);
      if (path !== 'send_approvals') return new Response(null, { status: 201 });
      const headers = { 'content-type': 'application/json', 'content-range': '0-0/1' };
      const query = url.searchParams;
      if (init?.method === 'PATCH') {
        for (const [name, value] of Object.entries({
          id: key.id, inbox_id: key.mailboxId, created_at: key.createdAt,
          revision: key.revision, workspace_id: workspaceId, status: 'pending',
        })) assert.equal(query.get(name), 'eq.' + value);
        if (fixture) assert.equal(query.get('payload'), 'eq.{}');
        if (conflict) return Response.json([], { headers });
        Object.assign(row, JSON.parse(String(init.body)));
      }
      return Response.json([row], { headers });
    } },
  });
  const ctx: MobileContext = {
    db, fixture, workspaceId, userId, email: fixture ? 'mobile@fixture.invalid' : 'a@example.org',
    inboxIds: [key.mailboxId], role: 'owner',
  };
  return { ctx, calls, row, race() { conflict = true; } };
}

test('inert edits, schedule, file round trip, rejection and approval never reach dispatch', async () => {
  const { ctx, calls, row } = setup();
  const next = { ...draft, sendAt: future, cc: ['cc@fixture.invalid'], bcc: ['hidden@fixture.invalid'], attachments: [file] };
  await changeApproval(ctx, { ...key, action: 'edit', draft: next });
  assert.equal(row.send_at, future);
  assert.ok(!JSON.stringify(row.summary).includes(file.base64));
  const [item] = await readApprovals(ctx);
  assert.deepEqual(item.draft, { ...next, editable: true, attachments: [metadata] });
  assert.deepEqual(await readAttachment(ctx, { ...key, attachmentId: '0' }), file);
  await assert.rejects(readAttachment(ctx, { ...key, attachmentId: '1' }), { status: 404 });
  await assert.rejects(readAttachment(ctx, { ...key, revision: 2, attachmentId: '0' }), { status: 409 });
  await changeApproval(ctx, { ...key, action: 'approve' });
  assert.equal(row.status, 'approved');
  assert.equal(row.dispatch_scheduled_send_id, null);
  assert.ok(calls.every(c => c.endsWith('send_approvals')));
  const other = setup();
  await changeApproval(other.ctx, { ...key, action: 'reject' });
  assert.equal(other.row.status, 'rejected');
  assert.ok(other.calls.every(c => c.endsWith('send_approvals')));
});

test('race during conditional write, reset, expiration, hidden mailbox and recipient escape fail closed', async () => {
  const { ctx, calls, race } = setup();
  const approve = { ...key, action: 'approve' };
  await assert.rejects(changeApproval(ctx, { ...approve, createdAt: future }), { status: 409 });
  await assert.rejects(changeApproval(ctx, { ...approve, revision: 2 }), { status: 409 });
  await assert.rejects(changeApproval({ ...ctx, inboxIds: [] }, approve), { status: 403 });
  for (const patch of [{ expires_at: key.createdAt }, { request_notice_at: null }, { api_key_id: 'key' },
    { payload: seal(source) }, { inboxes: { visibility: 'private', owner_user_id: workspaceId } }]) {
    await assert.rejects(changeApproval(setup(true, patch).ctx, approve));
  }
  await assert.rejects(changeApproval(ctx, { ...key, action: 'edit', draft: { ...draft, cc: ['a@example.org'] } }));
  assert.ok(!calls.some(c => c.startsWith('PATCH')));
  race();
  await assert.rejects(changeApproval(ctx, approve), { status: 409 });
});

test('ordinary edits seal body, files and matching summary, preserve identity and regenerate HTML', async () => {
  const { ctx, row } = setup(false);
  const next = { ...draft, subject: 'New subject', body: 'Updated <body>\nline', bcc: ['a@example.org'], attachments: [file] };
  await changeApproval(ctx, { ...key, action: 'edit', draft: next });
  assert.ok(!JSON.stringify([row.payload, row.summary]).includes('Updated'));
  const payload = readPayload(row);
  assert.equal(payload?.html_body, 'Updated &lt;body&gt;<br>\nline');
  assert.equal(payload?.include_signature, false);
  assert.deepEqual(readSummary(row.summary), { to: draft.to, subject: next.subject, cc: [], bcc_count: 1, attachment_count: 1 });
  assert.deepEqual(await readAttachment(ctx, { ...key, attachmentId: '0' }), file);
});

test('ordinary decisions use shared queue path; a lost approval or rejection never reports success', async () => {
  const approved = setup(false);
  await changeApproval(approved.ctx, { ...key, action: 'approve' });
  assert.equal(approved.calls.filter(c => c === 'POST scheduled_sends').length, 1);
  for (const action of ['approve', 'reject']) {
    const other = setup(false);
    other.race();
    await assert.rejects(changeApproval(other.ctx, { ...key, action }), { status: 409 });
    assert.ok(!other.calls.includes('POST scheduled_sends'));
  }
});

test('unsupported operations, divergent HTML and viewers never expose actionable drafts', async () => {
  for (const patch of [{ operation: 'draft_send' }, { payload: seal({ ...source, html_body: '<p>Other</p>' }) }]) {
    const { ctx } = setup(false, patch);
    const [row] = await readApprovals(ctx);
    assert.equal(row.draft, undefined);
    assert.equal(row.canDecide, false);
    await assert.rejects(changeApproval(ctx, { ...key, action: 'approve' }));
  }
  const { ctx } = setup(false);
  assert.equal((await readApprovals({ ...ctx, role: 'viewer' }))[0].draft, undefined);
});

test('attachment IDs reference authenticated snapshot only; reject bad names, duplicates, malformed or oversized bytes', () => {
  const prior = filesFor([file], []);
  assert.deepEqual(filesFor([metadata], prior), prior);
  for (const bad of [{ ...file, name: '../invoice' }, { ...file, name: 'run.exe' }, { ...file, base64: 'fake!' },
    { ...metadata, name: 'other' }, { ...metadata, id: '1' }, { ...file, base64: 'a'.repeat(7_000_000) }]) {
    assert.throws(() => filesFor([bad], prior));
  }
  assert.throws(() => filesFor([metadata, file], prior));
});

test('ordinary mobile decisions only enqueue the first approval of the current revision', async () => {
  const approve = { ...key, action: 'approve' };
  for (const action of ['approve', 'reject']) {
    const { ctx, row, calls } = setup(false);
    await assert.rejects(changeApproval(ctx, { ...approve, revision: key.revision - 1 }), { status: 409 });
    await assert.rejects(changeApproval(ctx, { ...approve, createdAt: future }), { status: 409 });
    assert.equal(calls.some(call => call.startsWith('PATCH') || call === 'POST scheduled_sends'), false);
    await changeApproval(ctx, { ...key, action });
    assert.equal(row.status, action === 'approve' ? 'approved' : 'rejected');
    await assert.rejects(changeApproval(ctx, approve));
    assert.equal(calls.filter(call => call === 'PATCH send_approvals').length, 1);
    assert.equal(calls.filter(call => call === 'POST scheduled_sends').length, action === 'approve' ? 1 : 0);
  }
});

test('notification approval follows live push eligibility, visibility, operation and expiry rules', async () => {
  const locator = { userId, workspaceId, id: key.id, createdAt: key.createdAt, revision: String(key.revision) };
  const { ctx } = setup(false);
  const target = await notificationApproval(ctx, locator);
  assert.ok(target.item.canDecide);
  assert.equal(target.item.draft?.body, draft.body);
  assert.deepEqual(target.item, (await readApprovals(ctx))[0]);
  for (const patch of [
    { status: 'rejected' }, { expires_at: key.createdAt }, { operation: 'draft_send' },
    { inboxes: { visibility: 'private', owner_user_id: workspaceId } },
    { inboxes: { visibility: 'unknown', owner_user_id: null } },
    { payload: seal({ ...source, inbox_id: userId }) },
  ]) await assert.rejects(notificationApproval(setup(false, patch).ctx, locator), { status: 409 });
  for (const denied of [{ ...ctx, role: 'viewer' }, { ...ctx, inboxIds: [] }, { ...ctx, inboxIds: [userId] }])
    await assert.rejects(notificationApproval(denied, locator), { status: 409 });
});
