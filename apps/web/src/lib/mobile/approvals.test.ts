import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import type { Database } from '@/types/database.types';
// eslint-disable-next-line no-restricted-imports -- typed in-memory fake transport, never use a live service client in this test
import { createClient } from '@supabase/supabase-js';
import { encryptToken } from '@/lib/crypto';
import { readPayload, readSummary } from '@/lib/approvals/payload';
import { changeApproval, notificationApproval, readApprovals } from './approvals';
import { readActivity } from './activity';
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
function setup(fixture = true, patch: Record<string, unknown> = {}, remaining = 1) {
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
      if (path === 'workspace_action_allowance') return Response.json({ cap: 1, remaining });
      if (path === 'scheduled_sends' && init?.method === 'GET') return Response.json([]);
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

test('a signed schedule stays actionable only when its HTML signature reads like the text', async () => {
  const signed = (html: string) => ({
    operation: 'schedule_create', send_at: future,
    payload: seal({ ...source, body: 'Hi <you>\n\n-- \nDana & Co\nOslo',
      html_body: `Hi &lt;you&gt;\n<div class="mcpemails-signature">${html}</div>` }),
  });
  const ok = setup(false, signed('<p><b>Dana &amp; Co</b></p><p>Oslo</p>'));
  const [item] = await readApprovals(ok.ctx);
  assert.equal(item.canDecide, true);
  assert.ok(item.draft?.body.endsWith('Dana & Co\nOslo'));
  await changeApproval(ok.ctx, { ...key, action: 'approve' });
  assert.equal(ok.calls.filter(c => c === 'POST scheduled_sends').length, 1);
  const [other] = await readApprovals(setup(false, signed('<p>Something else</p>')).ctx);
  assert.equal(other.canDecide, false);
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

const forward = { inbox_id: key.mailboxId, message_id: 'original-id', to: ['finance@example.org'],
  original_ref: { id: 'private-locator' } };
const rule = { operation: 'email_forward', triage_rule_name: 'Receipts', triage_rule_id: null,
  summary: seal({ subject: 'Fwd: Receipt', to: forward.to, forward_carries_original: true }), payload: seal(forward) };

test('rule forwards keep original attachments by default, even without a note or a surviving rule ID', async () => {
  for (const action of ['approve', 'reject']) {
    const { ctx, calls, row } = setup(false, rule);
    const [item] = await readApprovals(ctx);
    assert.equal(item.subject, 'Fwd: Receipt');
    assert.equal(item.canDecide, true);
    assert.deepEqual(item.recipients, forward.to);
    assert.match(item.draft!.body, /Automation · Receipts\n\nForwards the original message and its attachments/);
    assert.doesNotMatch(JSON.stringify(item), /private-locator|original-id/);
    assert.equal(item.draft!.editable, false);
    await assert.rejects(changeApproval(ctx, { ...key, action: 'edit', draft }), { status: 403 });
    await assert.rejects(changeApproval(ctx, { ...key, action, revision: 2 }), { status: 409 });
    await changeApproval(ctx, { ...key, action });
    assert.deepEqual(readPayload(row), forward);
    assert.equal(row.status, action === 'approve' ? 'approved' : 'rejected');
    assert.equal(calls.includes('POST workspace_action_allowance'), action === 'approve');
    assert.equal(calls.filter(c => c === 'POST scheduled_sends').length, action === 'approve' ? 1 : 0);
    await assert.rejects(changeApproval(ctx, { ...key, action }));
  }
});

test('forward notes, copy recipients, added files and original attachment opt-out survive review', async () => {
  const { ctx } = setup(false, { ...rule, payload: seal({ ...forward, body: 'For your records',
    include_attachments: false, cc: ['copy@example.org'], bcc: ['hidden@example.org'],
    attachments: [{ filename: file.name, data: file.base64, mime_type: file.mime }] }) });
  const [item] = await readApprovals({ ...ctx, language: 'nb' });
  assert.match(item.draft!.body, /uten vedlegg/);
  assert.match(item.draft!.body, /For your records/);
  assert.deepEqual(item.draft!.cc, ['copy@example.org']);
  assert.deepEqual(item.draft!.bcc, ['hidden@example.org']);
  assert.deepEqual(item.draft!.attachments, [metadata]);
  assert.deepEqual(await readAttachment(ctx, { ...key, attachmentId: '0' }), file);
});

const reply = { operation: 'email_reply', payload: seal({ inbox_id: key.mailboxId, message_id: 'source',
  body: 'Thanks', bcc: ['hidden@example.org'] }), summary: seal({ subject: 'Re: Meeting', to: ['Sam <sam@example.org>'] }) };
const snapshot = { v: 1, subject: 'Meeting', body_text: 'Thanks', body_html: null, body_truncated: false,
  to: ['sam@example.org'], cc: [], bcc: ['hidden@example.org'], reply_to: [], attachments: [] };
const saved = { inbox_id: key.mailboxId, draft_id: 'draft-id', draft_digest: 'a'.repeat(64), draft_snapshot: snapshot };

test('threaded replies and saved drafts use the same guarded decision without editing or converting the payload', async () => {
  for (const patch of [reply, { operation: 'draft_send', payload: seal(saved) }]) {
    const { ctx, row, calls } = setup(false, patch);
    const [item] = await readApprovals(ctx);
    assert.deepEqual(item.recipients, ['sam@example.org']);
    assert.deepEqual(item.draft!.bcc, ['hidden@example.org']);
    assert.equal(item.draft!.body, 'Thanks');
    assert.equal(item.draft!.editable, false);
    await assert.rejects(changeApproval(ctx, { ...key, action: 'edit', draft }));
    await changeApproval(ctx, { ...key, action: 'approve' });
    assert.deepEqual(row.payload, patch.payload);
    assert.equal(calls.filter(c => c === 'POST scheduled_sends').length, 1);
  }
});

test('ambiguous snapshots, viewer access, expired requests and changed mailboxes cannot authorize a send', async () => {
  for (const patch of [{ ...rule, expires_at: key.createdAt }, { ...rule, payload: seal({ ...forward, inbox_id: userId }) },
    { ...rule, payload: seal({ ...forward, message_id: undefined }) }, { ...rule, payload: seal({ ...forward, html_body: '<p>Other</p>' }) },
    { ...rule, inboxes: { visibility: 'private', owner_user_id: workspaceId } },
    { ...reply, summary: seal({ subject: 'Re: Meeting', to: [] }) },
    { operation: 'draft_send', payload: seal({ ...saved, draft_digest: null }) },
    { operation: 'draft_send', payload: seal({ ...saved, draft_snapshot: { ...snapshot, body_truncated: true } }) },
    { operation: 'unknown', payload: seal(source) }]) {
    const { ctx, calls } = setup(false, patch);
    assert.ok(!(await readApprovals(ctx))[0]?.canDecide);
    await assert.rejects(changeApproval(ctx, { ...key, action: 'approve' }));
    assert.ok(!calls.includes('POST scheduled_sends'));
  }
  const { ctx } = setup(false, rule);
  assert.ok(!(await readApprovals({ ...ctx, role: 'viewer' }))[0].canDecide);
  assert.equal((await readApprovals({ ...ctx, fixture: true })).length, 0);
});

test('exhausted automation allowance keeps a request pending and still allows denial with a receipt', async () => {
  const { ctx, row, calls } = setup(false, rule, 0);
  await assert.rejects(changeApproval(ctx, { ...key, action: 'approve' }), { status: 409 });
  assert.equal(row.status, 'pending');
  await changeApproval(ctx, { ...key, action: 'reject' });
  const [receipt] = await readActivity(ctx, [{ id: key.mailboxId, visibility: 'private', owner_user_id: userId, status: 'active' }]);
  assert.equal(receipt.status, 'rejected');
  assert.match(receipt.body!, /Automation · Receipts/);
  assert.deepEqual(receipt.recipients, forward.to);
  assert.doesNotMatch(JSON.stringify(receipt), /private-locator|original-id/);
  assert.ok(!calls.includes('POST scheduled_sends'));
});

test('one approval covering several forwards must disclose the additional messages', async () => {
  const payload = seal({ ...forward, message_id: undefined, message_ids: ['first', 'second'] });
  for (const visible of [true, false]) {
    const summary = seal({ subject: 'Fwd: Receipt' + (visible ? ' (and 1 more)' : '') });
    const { ctx } = setup(false, { ...rule, payload, summary });
    assert.equal((await readApprovals(ctx))[0].canDecide, visible);
  }
});
