import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import type { Database } from '@/types/database.types';
import { encryptToken } from '@/lib/crypto';
// eslint-disable-next-line no-restricted-imports -- typed in-memory fake transport, never a live service client
import { createClient } from '@supabase/supabase-js';
import { readActivity } from '../activity';
import { present } from '../approvals';
import type { MobileContext } from '../auth';
import { answerFor } from '../notification-view';
import { reviewSnapshot, snapshot as readSnapshot } from '../snapshot';
import * as build11 from './build-11/contract';
import * as build14 from './build-14/contract';

process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
const builds = { 'build 11': build11.isAppData, 'build 14': build14.isAppData };
const id = (n: number) => n + '1111111-aaaa-4111-8111-aaaaaaaaaaaa';
const [userId, workspaceId, mailboxId] = [id(1), id(2), id(3)];
const seal = (v: unknown) => ({ v: 1, data: encryptToken(JSON.stringify(v)) });
const base = { inbox_id: mailboxId, to: ['a@example.org'], cc: [], bcc: [], subject: 'Letter', body: 'Hello', include_signature: false };
const snapshot = { v: 1, body_truncated: false, to: base.to, cc: [], bcc: [], subject: 'Letter', reply_to: ['b@example.org'],
  attachments: [{ filename: 'plan.pdf' }], body_text: 'Hello', body_html: '<b>Hello</b>' };
const ctx = { fixture: false, workspaceId, userId, inboxIds: [mailboxId], role: 'owner' } as unknown as MobileContext;

function item(payload: Record<string, unknown>, operation = 'email_send', reason: string | null = null) {
  return present(ctx, {
    id: id(4), inbox_id: mailboxId, workspace_id: workspaceId, requested_by: userId, revision: 1, status: 'pending', operation,
    no_approval_wait_reason: reason,
    created_at: '2026-12-16T10:00:00.123456+00:00', payload_encrypted: true, payload: seal(payload),
    summary: seal({ to: base.to, subject: 'Letter' }), send_at: null, expires_at: '2099-02-01T12:00:00.000Z',
    inboxes: { visibility: 'private', owner_user_id: userId, status: 'active' },
  } as unknown as Parameters<typeof present>[1])?.item;
}

const cases: [string, ReturnType<typeof item>, boolean][] = [
  ['plain', item(base), true],
  ['with a file', item({ ...base, attachments: [{ filename: 'plan.pdf', mime_type: 'application/pdf', data: 'SGVsbG8=' }] }), true],
  ['with files they refuse in a draft', item({ ...base, attachments: [{ filename: 'page.html', mime_type: 'text/html', data: 'SGVsbG8=' }, { filename: 'a:b.app' }] }), true],
  ['with eleven files', item({ ...base, attachments: Array.from({ length: 11 }, (_, i) => ({ filename: i + '.csv', mime_type: 'text/csv', data: 'SGVsbG8=' })) }), true],
  ['signed', item({ ...base, html_body: 'Hello\n<div class="mcpemails-signature"><p>Ann</p></div>' }), true],
  ['HTML with controls', item({ ...base, html_body: '<p>\u0000\u202aHi&#0;&#8203;</p><hr><img src=x>' }), true],
  ['reply-to and alias', item({ ...base, reply_to: 'b@example.org', from: 'c@example.org' }), true],
  ['saved draft', item({ inbox_id: mailboxId, draft_id: 'd', draft_digest: 'a'.repeat(64), draft_snapshot: snapshot }, 'draft_send'), true],
  ['saved draft without files', item({ inbox_id: mailboxId, draft_id: 'd', draft_digest: 'a'.repeat(64),
    draft_snapshot: { ...snapshot, attachments: [] } }, 'draft_send'), true],
  ['sender failed', item(base, 'email_send', 'sender_failed'), true],
  ['sender unverified', item(base, 'email_send', 'sender_unverified'), true],
  ['forward', item({ inbox_id: mailboxId, message_id: 'INBOX:7', to: base.to }, 'email_forward'), true],
  ['forward with a file of its own', item({ inbox_id: mailboxId, message_id: 'INBOX:7', to: base.to,
    attachments: [{ filename: 'plan.pdf', mime_type: 'application/pdf', data: 'SGVsbG8=' }] }, 'email_forward'), true],
  ['editable reply', item({ inbox_id: mailboxId, message_id: 'INBOX:7', body: 'Hello' }, 'email_reply'), true],
  ['editable saved draft', item({ inbox_id: mailboxId, draft_id: 'd', draft_digest: 'a'.repeat(64),
    draft_snapshot: { ...snapshot, body_html: null } }, 'draft_send'), true],
  ['saved draft that cannot be rewritten', item({ inbox_id: mailboxId, draft_id: 'd', draft_digest: 'a'.repeat(64),
    draft_snapshot: { ...snapshot, body_html: null, locked: true } }, 'draft_send'), true],
  ['saved draft from another sender', item({ inbox_id: mailboxId, draft_id: 'd', draft_digest: 'a'.repeat(64),
    draft_snapshot: { ...snapshot, body_html: null, locked: true, from: ['Sales <sales@example.org>'], thread: '<a@example.org>|' } }, 'draft_send'), true],
  ['formatted', item({ ...base, html_body: '<ul><li>Hello</li></ul>' }), true],
  ['longest text', item({ ...base, html_body: '<p>' + 'a'.repeat(20000) + '</p>' }), false],
  ['too long', item({ ...base, html_body: '<p>' + 'a'.repeat(30000) + '</p>' }), false],
  ['picture only', item({ ...base, body: '', html_body: '<img src=x>' }), false],
];

for (const [build, accepts] of Object.entries(builds)) {
  for (const [name, attention, decidable] of cases) test(build + ' accepts ' + name, () => {
    assert.ok(attention);
    assert.equal(attention.canDecide, decidable);
    assert.ok(accepts({
      user: { id: userId, email: 'a@example.org' }, workspaceId, chatEnabled: true, canWrite: true, noDelivery: false,
      mailboxes: [{ id: mailboxId, email: 'a@example.org', provider: 'imap', status: 'active', canEdit: true, policy: 'off',
        notifications: { enabled: false, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null } }],
      attention: [attention], activity: [],
      workspaces: [{ id: workspaceId, name: 'A' }, { id: mailboxId }],
    }));
  });
}

// What opens when a notification is held on an iPhone (notification-extension at the tags of builds 11 to 14, the same in all
// of them). It shows a request that has a draft, with the number of files in that draft, and offers Approve when there are none.
test('no released notification view says less than there is, or approves what it does not show', () => {
  const shown = cases.filter(([name, attention]) => {
    const [seen] = answerFor('older', { attention: [attention] } as unknown as Parameters<typeof answerFor>[1]).attention;
    const { draft, ...rest } = attention!;
    if (!draft || !('draft' in seen) || !seen.draft) {
      assert.deepEqual(JSON.parse(JSON.stringify(seen)), rest, name);
      return false;
    }
    assert.deepEqual(seen, attention);
    assert.equal(seen.draft.attachments.length, attention!.files?.length ?? 0, name);
    return true;
  }).map(([name]) => name);
  assert.deepEqual(shown, ['plain', 'with a file', 'signed', 'HTML with controls', 'reply-to and alias', 'saved draft without files',
    'editable reply', 'formatted']);
});

// Swift can't ask this server, so the view of today's app is tested with its answers from a file (apps/mobile/tests/NotificationServiceTests.swift).
test('the notification view of the app is tested with requests as this server presents them', () => {
  const file = new URL('../../../../../mobile/tests/notification-requests.json', import.meta.url);
  const text = '{\n' + cases.filter(([, , decidable]) => decidable)
    .map(([name, attention]) => JSON.stringify(name) + ': ' + JSON.stringify(attention)).join(',\n') + '\n}\n';
  if (process.env.WRITE_NOTIFICATION_REQUESTS) writeFileSync(file, text);
  assert.equal(readFileSync(file, 'utf8'), text, 'Run again with WRITE_NOTIFICATION_REQUESTS=1, then the Swift tests.');
});

const at = '2026-12-16T10:00:00.123456+00:00';
const direct = (values: Record<string, unknown>) => ({
  id: id(5), workspace_id: workspaceId, inbox_id: mailboxId, created_at: at, updated_at: at, send_at: at, sent_at: null, retry_after: null,
  created_by: userId, payload_encrypted: true, payload: { ...seal({ to: base.to, cc: [], bcc: [], subject: 'Letter', attachments: [{ filename: 'plan.pdf' }] }), line: 'l' },
  ...values,
});
const sends: [string, ReturnType<typeof direct>, Record<string, unknown>][] = [
  ['sent', direct({ status: 'sent', sent_at: at, error_detail: 'phone_draft' }), { status: 'sent', subject: 'Letter', reason: undefined, sentBy: 'You' }],
  ['without a subject', direct({ status: 'sent', sent_at: at, error_detail: 'phone_draft', payload: seal({ to: base.to, subject: '' }) }), { subject: 'No subject' }],
  ['a week old', direct({ status: 'sent', sent_at: at, error_detail: 'phone_draft', payload: {} }), { subject: 'Email', recipients: [] }],
  ['on its way', direct({ status: 'sending', error_detail: 'phone_draft' }), { status: 'sending' }],
  ['not sent', direct({ status: 'error', error_detail: 'phone_draft_not_sent' }), { status: 'failed', reason: 'The message could not be sent.', outcomeUnknown: undefined }],
  ['refused at a recipient', direct({ status: 'error', error_detail: 'phone_draft_not_sent recipient_refused' }),
    { status: 'failed', reason: 'A recipient was refused. No email was sent.', outcomeUnknown: undefined }],
  ['refused for a cause from a newer server', direct({ status: 'error', error_detail: 'phone_draft_not_sent something_new' }),
    { status: 'failed', reason: 'The message could not be sent.', outcomeUnknown: undefined }],
  ['not confirmed', direct({ status: 'error', error_detail: 'phone_draft delivery_uncertain' }),
    { status: 'failed', reason: 'Delivery could not be confirmed. Check Sent before trying again.', outcomeUnknown: true }],
  ['cut off', direct({ status: 'error', error_detail: 'dispatch interrupted; marked failed to avoid double-send' }), { status: 'failed', outcomeUnknown: true }],
];
for (const [name, row, expected] of sends) test('every build shows a draft sent from the phone: ' + name, async () => {
  const db = createClient<Database>('https://test.invalid', 'test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      return Response.json(url.pathname.endsWith('/scheduled_sends') && url.searchParams.get('status')?.includes(String((row as { status?: string }).status)) ? [row] : []);
    } },
  });
  const activity = JSON.parse(JSON.stringify(await readActivity({ ...ctx, db } as unknown as MobileContext,
    [{ id: mailboxId, visibility: 'private', owner_user_id: userId, status: 'active' }])));
  assert.equal(activity.length, 1);
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(activity[0][key], value, key);
  // It holds no text, so it must never be queued again.
  assert.deepEqual([activity[0].canManage, activity[0].canRetry], [false, false]);
  if (name !== 'cut off') assert.deepEqual([activity[0].sendAt, activity[0].actor], [undefined, undefined]);
  for (const accepts of Object.values(builds)) assert.ok(accepts({
    user: { id: userId, email: 'a@example.org' }, workspaceId, chatEnabled: true, canWrite: true, noDelivery: false,
    mailboxes: [{ id: mailboxId, email: 'a@example.org', provider: 'imap', status: 'active', canEdit: true, policy: 'off',
      notifications: { enabled: false, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null } }],
    attention: [], activity, workspaces: [{ id: workspaceId, name: 'A' }],
  }));
});

test('every build accepts a scheduled or approved send that could not be confirmed, and newer ones can tell', async () => {
  const uncertain = { status: 'error', error_detail: 'delivery_uncertain', payload_encrypted: true, payload: seal(base) };
  const approval = { id: id(4), inbox_id: mailboxId, created_at: at, status: 'approved', decided_at: at, decided_by: userId, expires_at: null,
    send_at: null, revision: 1, summary: seal({ to: base.to, subject: 'Letter' }), payload: seal(base), payload_encrypted: true, operation: 'email_send',
    triage_rule_name: null, triage_rule_id: null, api_key_id: null, hold_reason: null };
  const marker = direct({ ...uncertain, payload_encrypted: false, payload: { approval_id: id(4) } });
  for (const [name, row, approvals] of [['scheduled', direct(uncertain), []], ['approved', marker, [approval]]] as const) {
    const db = createClient<Database>('https://test.invalid', 'test', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: async input => {
        const url = new URL(String(input));
        if (url.pathname.endsWith('/send_approvals')) return Response.json(url.searchParams.get('status') === 'eq.pending' ? [] : approvals);
        return Response.json(url.pathname.endsWith('/scheduled_sends') && url.searchParams.get('status') !== 'in.(sent,cancelled)' ? [row] : []);
      } },
    });
    const activity = JSON.parse(JSON.stringify(await readActivity({ ...ctx, db } as unknown as MobileContext,
      [{ id: mailboxId, visibility: 'private', owner_user_id: userId, status: 'active' }])));
    const send = activity.find((entry: { kind: string }) => entry.kind === 'send');
    assert.deepEqual([send.status, send.outcomeUnknown, send.canRetry, send.approvalId], ['failed', true, false, name === 'approved' ? id(4) : undefined], name);
    for (const accepts of Object.values(builds)) assert.ok(accepts({
      user: { id: userId, email: 'a@example.org' }, workspaceId, chatEnabled: true, canWrite: true, noDelivery: false,
      mailboxes: [{ id: mailboxId, email: 'a@example.org', provider: 'imap', status: 'active', canEdit: true, policy: 'off',
        notifications: { enabled: false, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null } }],
      attention: [], activity, workspaces: [{ id: workspaceId, name: 'A' }],
    }), name);
  }
});

test('what only newer builds read stays beside the draft, never inside it', () => {
  const [, formatted] = cases.find(([label]) => label === 'formatted')!;
  assert.deepEqual([formatted!.formatted, formatted!.noEdit], [true, 'formatting']);
  assert.deepEqual(Object.keys(formatted!.draft!).sort(), Object.keys(cases[0][1]!.draft!).sort());
});

test('what only newer builds may edit is never marked editable for an older one', () => {
  for (const name of ['signed', 'reply-to and alias', 'editable reply', 'editable saved draft']) {
    const attention = cases.find(([label]) => label === name)![1]!;
    assert.ok(attention.edit, name);
    assert.equal(attention.draft!.editable, false, name);
  }
});

test('every build accepts whole answers with what only newer ones read: when a request expires and who asks', async () => {
  const inbox = { id: mailboxId, email_address: 'a@example.org', provider: 'imap', status: 'active', visibility: 'private', owner_user_id: userId,
    send_review_mode: 'dashboard', updated_at: at, push_preferences: [] };
  const retry = '2099-02-01T12:00:00.123456+00:00';
  const asked = (n: number, values: Record<string, unknown>) => ({ id: id(n), workspace_id: workspaceId, inbox_id: mailboxId, requested_by: userId, api_key_id: id(9),
    operation: 'email_send', status: 'pending', revision: 1, created_at: at, expires_at: retry, send_at: null, hold_reason: null, payload_encrypted: true,
    payload: seal(base), summary: seal({ to: base.to, subject: 'Letter' }), inboxes: inbox, workspaces: { chat_send_confirm_enabled: true }, ...values });
  const tables: Record<string, Record<string, unknown>[]> = {
    users: [{ id: userId, display_name: 'A' }], workspaces: [{ id: workspaceId, display_name: 'A', chat_send_confirm_enabled: true }],
    inboxes: [inbox], push_preferences: [], api_keys: [{ id: id(9) }],
    send_approvals: [asked(4, {}), asked(5, { expires_at: null, triage_rule_name: 'Receipts' }), asked(6, { expires_at: at }),
      asked(7, { status: 'approved', decided_at: at, decided_by: userId })],
    scheduled_sends: [direct({ id: id(8), status: 'pending', created_by: null, retry_after: retry, error_detail: null, payload_encrypted: false, payload: { approval_id: id(7) } })],
  };
  const db = createClient<Database>('https://test.invalid', 'test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => {
      const { pathname, searchParams: query } = new URL(String(input));
      const name = pathname.split('/').pop()!;
      if (name === 'mobile_assistants') return Response.json([{ id: id(9), name: 'OAuth: Claude', client_id: 'dyn_1', client_name: 'Claude',
        redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }]);
      const rows = tables[name].filter(row => (query.get('status') ?? String(row.status)).includes(String(row.status)) &&
        (!query.get('id')?.startsWith('eq.') || query.get('id') === 'eq.' + row.id) &&
        // Still waiting, or run out: the two reads of pending requests.
        (name !== 'send_approvals' || row.status !== 'pending' || query.has('expires_at') === (row.expires_at === at)));
      return Response.json(new Headers(init?.headers).get('accept')?.includes('object') ? rows[0] : rows, { headers: { 'content-range': '0-0/' + rows.length } });
    } },
  });
  const reader = { ...ctx, db, email: 'a@example.org' } as unknown as MobileContext;
  const whole = JSON.parse(JSON.stringify(await readSnapshot(reader)));
  const opened = JSON.parse(JSON.stringify(await reviewSnapshot(reader, { userId, workspaceId, id: id(4), createdAt: at, revision: '1' })));
  const ends = '2099-02-01T12:00:00.123Z';
  assert.deepEqual(whole.attention.map((row: Record<string, unknown>) => [row.id, row.expiresAt, row.assistant]),
    [[id(4), ends, 'Claude'], [id(5), undefined, 'Receipts']]);
  assert.deepEqual(opened.attention.map((row: Record<string, unknown>) => [row.id, row.expiresAt, row.assistant]), [[id(4), ends, 'Claude']]);
  assert.deepEqual(whole.activity.map((row: Record<string, unknown>) => [row.id, row.kind, row.status, row.sendAt, row.assistant]), [
    [id(6), 'approval', 'expired', undefined, 'Claude'], [id(7), 'approval', 'approved', undefined, 'Claude'], [id(8), 'send', 'scheduled', retry, 'Claude']]);
  for (const answer of [whole, opened]) for (const [build, accepts] of Object.entries(builds)) assert.ok(accepts(answer), build);
});
