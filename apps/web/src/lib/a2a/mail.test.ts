import assert from 'node:assert/strict';
import test, { beforeEach, mock } from 'node:test';
import { FakeSupabase } from '@/lib/billing/fake-supabase';
import { hashApiKey } from '@/lib/api-keys/generate';

type Row = Record<string, unknown>;
const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports: Row }) => void;
};
let db: FakeSupabase;
let enabled: boolean;
let original: Row;
let readback: Row;
let calls: { name: string; args: Row }[];
const actor = { workspaceId: 'ws', userId: 'owner' };
const email = 'reply@example.com';
const box = { id: 'box', email_address: 'inbox@example.com', workspace_id: 'ws', status: 'active', visibility: 'company' };

nodeMock.module('./gate.ts', { namedExports: { a2aEnabled: () => enabled } });
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => db } });
nodeMock.module('@/lib/deploy/mail-edge', { namedExports: { mailEdgeFetch: async (_url: string, init: RequestInit) => {
  const key = db.table('api_keys').at(-1)!;
  const token = new Headers(init.headers).get('authorization')?.slice(7);
  assert.ok(token);
  assert.equal(hashApiKey(token), key.key_hash);
  assert.ok(!key.deleted_at);
  assert.equal(init.redirect, 'error');
  const { name, arguments: args } = JSON.parse(String(init.body)).params;
  assert.equal(args.inbox_id, box.id);
  calls.push({ name, args });
  const reply = (structuredContent: unknown, plain?: unknown) =>
    Response.json({ result: { structuredContent, content: [{ type: 'text', text: JSON.stringify(plain) }] } });
  if (name === 'email_read') {
    if (args.action === 'list') return reply({ messages: [{ id: 'message' }, { id: 'multiple' }, { id: 'missing' }] });
    assert.equal(args.body_max_chars, 0);
    if (args.action === 'read_batch') return reply({ messages: [
      original, { ...original, id: 'multiple', reply_to_all: [{ email }, { email: 'other@example.com' }] },
      { ...original, id: 'missing', rfc_message_id: null },
    ] });
    assert.equal(args.action, 'read');
    return reply(original);
  }
  if (name === 'draft') return reply({ draft_id: 'saved', replying_to: 'message', to: [{ email }] });
  assert.equal(name, 'draft_read');
  return reply({ card: 'draft_editor' }, readback);
} } });

const { listInboxes, listMessages, readSource, saveReply } = await import('./mail.ts');

beforeEach(() => {
  enabled = true;
  calls = [];
  db = new FakeSupabase();
  db.seed('workspaces', [{ id: 'ws', owner_id: 'owner' }]);
  db.seed('inboxes', [
    box, { ...box, id: 'hidden', visibility: 'private', owner_user_id: 'other' },
    { ...box, id: 'read' }, { ...box, id: 'revoked', deleted_at: 'yesterday' },
    { ...box, id: 'parked', parked_at: 'today' }, { ...box, id: 'foreign', workspace_id: 'other' },
  ]);
  db.onRpc('user_inbox_levels', args => {
    assert.deepEqual(args, { p_workspace_id: 'ws', p_user_id: 'owner' });
    return { data: db.table('inboxes').map(x => ({ inbox_id: x.id, access: x.id === 'read' ? 'read' : 'send' })), error: null };
  });
  original = { id: 'message', from: { email: 'from@example.com' }, reply_to: { email },
    date: '2026-12-26T19:00:00Z', subject: 'Order', rfc_message_id: 'original@example.com', body_text: 'private' };
  readback = {
    draft_id: 'saved', inbox_id: box.id, threaded: true, to: ['Recipient <reply@example.com>'],
    cc: [], bcc: [], attachment_count: 0, body_text: 'Body\r\n\r\n> quoted',
  };
});

test('only the owner, on staging, with the right mailbox and current send-level access', async () => {
  assert.deepEqual(await listInboxes(actor), [{ id: box.id, email: box.email_address }]);
  await assert.rejects(listInboxes({ ...actor, userId: 'other' }));
  await assert.rejects(listMessages(actor, 'hidden'));
  await assert.rejects(listMessages(actor, 'read'));
  enabled = false;
  await assert.rejects(listInboxes(actor));
  assert.equal(db.table('api_keys').length, 0);
});

test('selector omits ambiguous and unstable sources, uses Reply-To and never returns source bodies', async () => {
  const messages = await listMessages(actor, box.id);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].recipient, email);
  assert.equal(messages[0].from, 'from@example.com');
  assert.equal(messages[0].date, '2026-12-26T19:00:00.000Z');
  assert.deepEqual(Object.keys(messages[0]).sort(), ['date', 'from', 'id', 'recipient', 'sourceHash', 'subject']);
  assert.deepEqual(messages[0], await readSource(actor, box.id, 'message'));
  assert.ok(db.table('api_keys').every(k => k.deleted_at));
  assert.deepEqual(db.table('api_keys')[0].scopes, ['read:email']);
});

test('rejects address lists, hidden controls, invalid destinations and missing reply headers', async () => {
  for (const bad of ['a@a.example,b@b.example', 'x\u202Ey@example.com', 'y@example.com\r\n', '',
    'someone <spoofed@example.com>', 'someone@example..com', 'test@invalid']) {
    original.reply_to = { email: bad };
    await assert.rejects(readSource(actor, box.id, 'message'));
  }
  delete original.reply_to;
  await assert.rejects(readSource(actor, box.id, 'message'));
  original.reply_to = null;
  assert.equal((await readSource(actor, box.id, 'message')).recipient, 'from@example.com');
});

test('rechecks the original and writes only a single reply with the job’s idempotency key', async () => {
  const source = await readSource(actor, box.id, 'message');
  calls = [];
  await saveReply(actor, box.id, source, 'Body', 'job', Date.now() + 60_000);
  assert.deepEqual(calls.map(x => x.name), ['email_read', 'draft', 'draft_read']);
  assert.deepEqual(calls[1].args, {
    inbox_id: box.id, action: 'reply', body: 'Body', idempotency_key: 'a2a:job',
    message_id: 'message', reply_all: false, include_signature: false,
  });
  const key = db.table('api_keys').at(-1)!;
  assert.ok(key.deleted_at);
  assert.ok(Date.parse(String(key.expires_at)) <= Date.now() + 90_000);
  assert.deepEqual(key.inbox_ids, [box.id]);
  assert.deepEqual(key.scopes, ['read:email', 'manage:drafts']);
  assert.equal(key.created_by, actor.userId);
});

test('refuses changed source or destination before writing, and revokes the temporary credential', async () => {
  const source = await readSource(actor, box.id, 'message');
  const initial = original;
  for (const change of [{ reply_to: null }, { from: { email: 'other@example.com' } },
    { is_answered: true }, { rfc_message_id: 'reused' }, { reply_to_all: [{ email }, { email }] }]) {
    original = { ...initial, ...change };
    await assert.rejects(saveReply(actor, box.id, source, 'Body', 'job', Date.now() + 60_000));
  }
  assert.ok(calls.every(call => call.name === 'email_read'));
  assert.ok(db.table('api_keys').every(k => k.deleted_at));
});

test('never reports successful placement after ambiguous provider read-back', async () => {
  const source = await readSource(actor, box.id, 'message');
  const initial = readback;
  for (const change of [{ inbox_id: 'other' }, { draft_id: 'other' }, { to: [email, 'other@example.com'] },
    { cc: [email] }, { bcc: [email] }, { attachment_count: 1 }, { body_text: 'Body changed' }, { threaded: false }]) {
    readback = { ...initial, ...change };
    await assert.rejects(saveReply(actor, box.id, source, 'Body', 'job', Date.now() + 60_000));
  }
  assert.ok(db.table('api_keys').every(k => k.deleted_at));
});

test('a permission that expires before the write never reaches the draft operation', async () => {
  const source = await readSource(actor, box.id, 'message');
  await assert.rejects(saveReply(actor, box.id, source, 'Body', 'job', Date.now() - 1));
  assert.ok(calls.every(call => call.name === 'email_read'));
  assert.ok(db.table('api_keys').every(k => k.deleted_at));
});
