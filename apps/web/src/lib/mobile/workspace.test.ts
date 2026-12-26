import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { encryptToken } from '@/lib/crypto';
import { approveAndQueueFake } from '@/lib/approvals/queue.fake';
import { BATCH_MAX } from './approvals.ts';
import { mobileContext, reviewerContext, MobileError } from './auth.ts';
import { approvalVersion, watchMobile } from './events.ts';
import { recipient } from './notices.ts';
import { workspaceHeader, workspaceUnavailable } from './workspace.ts';
import { GET as events } from '../../../app/api/mobile/events/route.ts';
import { GET as settings, PATCH as change } from '../../../app/api/mobile/settings/route.ts';
import { PATCH as policy } from '../../../app/api/mobile/settings/policy/route.ts';
import { PATCH as approval } from '../../../app/api/mobile/settings/approval/route.ts';
import { PATCH as batch } from '../../../app/api/mobile/settings/approvals/route.ts';
import { DELETE as leave, POST as register } from '../../../app/api/mobile/devices/route.ts';
import { POST as support } from '../../../app/api/mobile/support/route.ts';

const id = (n: number) => `${n}0000000-aaaa-4111-8111-aaaaaaaaaaaa`;
const [userId, session, oldest, second, foreign, boxA, boxB] = [1, 2, 3, 4, 5, 6, 7].map(id);
const email = 'owner@example.invalid';
const origin = 'https://staging.mcpemails.com';
const token = 'header.' + Buffer.from(JSON.stringify({ role: 'authenticated', sub: userId, session_id: session })).toString('base64url') + '.signature';
Object.assign(process.env, {
  APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: origin, NEXT_PUBLIC_SUPABASE_URL: origin,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-test', SUPABASE_SERVICE_ROLE_KEY: 'service-test', EMAIL_RECIPIENT_ALLOWLIST: email,
  SUPABASE_URL: 'http://backend:8080', EU_DIRECT_STAGING: '1', EU_SELF_HOSTED: '0', ENCRYPTION_KEY: 'ab'.repeat(32),
  VERCEL: '', VERCEL_ENV: '', VERCEL_REGION: '',
  MOBILE_FCM_PROJECT_ID: 'mcpemails-staging', MOBILE_FCM_EMAIL: 'test@mcpemails-staging.iam.gserviceaccount.com', MOBILE_FCM_KEY: 'test',
});

type Row = Record<string, unknown>;
// Applies the filters the code sends, so a query that forgot one shows more.
// `behind` is how far the database's clock is behind this server's.
function backend(t: TestContext, change: (tables: Record<string, Row[]>) => void = () => {}, broken?: string, behind = 0) {
  const waits = '(expires_at.is.null,expires_at.gt.';
  const instant = (value: string) => value === 'now' ? Date.now() - behind : Date.parse(value);
  const box = (boxId: string, workspace_id: string) => ({ id: boxId, workspace_id, owner_user_id: userId, email_address: boxId.slice(0, 1) + '@example.invalid',
    status: 'active', visibility: 'company', provider: 'imap', send_review_mode: 'dashboard', updated_at: '2026-12-16T00:00:00Z' });
  const tables: Record<string, Row[]> = {
    users: [{ id: userId, email }],
    workspaces: [
      { id: oldest, display_name: 'Oldest', owner_id: userId, created_at: '2026-01-01', chat_send_confirm_enabled: false },
      { id: second, display_name: 'Second', owner_id: foreign, created_at: '2026-02-01', chat_send_confirm_enabled: true },
      { id: foreign, display_name: 'Foreign', owner_id: foreign, created_at: '2025-01-01', chat_send_confirm_enabled: true },
    ],
    workspace_members: [
      { workspace_id: oldest, user_id: userId, role: 'owner', joined_at: '2026-01-01' },
      { workspace_id: second, user_id: userId, role: 'viewer', joined_at: '2026-02-01' },
      { workspace_id: foreign, user_id: foreign, role: 'owner', joined_at: '2025-01-01' },
    ],
    inboxes: [box(boxA, oldest), box(boxB, second)],
    push_preferences: [], scheduled_sends: [], send_approvals: [], api_keys: [], inbox_send_brakes: [], outbound_send_events: [],
  };
  change(tables);
  const calls: { name: string; body: Row }[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    const name = u.pathname.split('/').pop()!;
    if (name === broken) return Response.json({ message: 'down' }, { status: 500 });
    if (name === 'user' || name === userId) return Response.json({ id: userId, email, email_confirmed_at: '2026-01-01', app_metadata: {} });
    if (name === 'get_current_user_sessions') return Response.json([{ id: session }]);
    if (name === 'visible_inbox_ids') {
      const { p_workspace_id: workspace, p_user_id: person } = JSON.parse(String(init?.body));
      const member = tables.workspace_members.some(row => row.workspace_id === workspace && row.user_id === person);
      return Response.json(member ? tables.inboxes.filter(row => row.workspace_id === workspace).map(row => row.id) : []);
    }
    if (init?.method === 'POST' || init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body));
      calls.push({ name, body });
      if (name === 'mobile_assistants')
        return Response.json(tables.api_keys.filter(row => row.workspace_id === body.p_workspace && body.p_keys.includes(row.id)));
      if (name === 'workspace_action_allowance') return Response.json({ exempt: true });
      if (name === 'approve_and_queue_send') {
        const queued: Row[] = [];
        const done = approveAndQueueFake(tables.send_approvals, queued, body);
        const at = new Date().toISOString();
        tables.scheduled_sends.push(...queued.map(row => ({ ...row, id: randomUUID(), created_at: at, updated_at: at, sent_at: null, retry_after: null, error_detail: null })));
        return Response.json(done);
      }
      return Response.json(true);
    }
    let rows = tables[name];
    assert.ok(rows, 'unexpected ' + name);
    for (const [column, filter] of u.searchParams) {
      if (column === 'workspace_members.user_id') rows = rows.filter(row => tables.workspace_members
        .some(member => member.workspace_id === row.id && 'eq.' + member.user_id === filter));
      else if (/^[a-z_]+$/.test(column) && filter.startsWith('eq.')) rows = rows.filter(row => String(row[column]) === filter.slice(3));
      else if (/^[a-z_]+$/.test(column) && filter.startsWith('in.')) rows = rows.filter(row => filter.slice(4, -1).split(',').includes(String(row[column])));
      else if (column === 'or' && filter === '(error_detail.is.null,error_detail.not.like.phone_draft*)')
        rows = rows.filter(row => !String(row.error_detail ?? '').startsWith('phone_draft'));
      else if (column === 'or' && filter.startsWith(waits))
        rows = rows.filter(row => row.expires_at == null || Date.parse(String(row.expires_at)) > instant(filter.slice(waits.length, -1)));
      else if (column === 'expires_at' && filter.startsWith('lte.'))
        rows = rows.filter(row => Date.parse(String(row.expires_at)) <= instant(filter.slice(4)));
      else if (/^[a-z_]+$/.test(column) && filter === 'is.null') rows = rows.filter(row => row[column] == null);
      else if (column === 'payload->>approval_id') rows = rows.filter(row => filter.includes(String((row.payload as Row).approval_id)));
    }
    const order = (u.searchParams.get('order') ?? '').split(',').map(part => part.split('.'));
    rows = rows.toSorted((a, b) => {
      for (const [column, way, nulls] of order) {
        const [x, y] = [a, b].map(row => String(row[column] ?? (nulls === 'nullslast' && way === 'desc' ? '' : '~')));
        if (x !== y) return (x < y) === (way === 'desc') ? 1 : -1;
      }
      return 0;
    }).slice(0, Number(u.searchParams.get('limit') ?? rows.length));
    const single = new Headers(init?.headers).get('accept')?.includes('object');
    if (single && !rows.length) return Response.json({ code: 'PGRST116', details: 'The result contains 0 rows' }, { status: 406 });
    return new Response(init?.method === 'HEAD' ? null : JSON.stringify(single ? rows[0] : rows),
      { headers: { 'Content-Type': 'application/json', 'Content-Range': `0-0/${rows.length}` } });
  });
  return calls;
}

function request(named?: string, path = '/settings', body?: object, method = body ? 'PATCH' : 'GET') {
  return new Request(origin + '/api/mobile' + path, { method, body: body && JSON.stringify(body), headers: {
    Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(named === undefined ? {} : { [workspaceHeader]: named }) } });
}
const refused = (error: unknown) => error instanceof MobileError && error.status === workspaceUnavailable;

test('without a header the oldest workspace answers, as for builds 11 and 14', async t => {
  backend(t);
  const ctx = await mobileContext(request());
  assert.deepEqual([ctx.workspaceId, ctx.role, ctx.inboxIds, ctx.selected], [oldest, 'owner', [boxA], false]);
});

test('role, mailboxes and settings all come from the named workspace', async t => {
  backend(t);
  const ctx = await mobileContext(request(second));
  assert.deepEqual([ctx.workspaceId, ctx.role, ctx.inboxIds, ctx.selected], [second, 'viewer', [boxB], true]);
  const data = await (await settings(request(second))).json();
  assert.deepEqual([data.workspaceId, data.workspaceName, data.chatEnabled, data.canManageInboxes], [second, 'Second', true, false]);
  assert.deepEqual(data.mailboxes.map((box: Row) => [box.id, box.canEdit]), [[boxB, false]]);
  const own = await (await settings(request(oldest))).json();
  assert.deepEqual([own.workspaceId, own.canManageInboxes, own.mailboxes[0].canEdit], [oldest, true, true]);
});

test('the list to switch between holds only live workspaces of this person', async t => {
  backend(t, tables => {
    tables.workspaces.push({ id: id(8), display_name: 'Deleted', deleted_at: '2026-03-01', created_at: '2026-03-01' });
    tables.workspace_members.push({ workspace_id: id(8), user_id: userId, role: 'owner', joined_at: '2026-03-01' });
  });
  assert.deepEqual((await (await settings(request())).json()).workspaces,
    [{ id: oldest, name: 'Oldest' }, { id: second, name: 'Second' }]);
});

test('failed sends from the phone are not in Attention, and one without a detail still is', async t => {
  const send = (n: number, error_detail: string | null) => ({ id: id(n), workspace_id: oldest, inbox_id: boxA, status: 'error', sent_at: null,
    created_at: '2026-12-16T00:00:00Z', updated_at: '2026-12-16T00:00:00Z', send_at: '2026-12-16T00:00:00Z', payload: {}, payload_encrypted: true, error_detail });
  backend(t, tables => { tables.scheduled_sends = [send(8, null), send(9, 'phone_draft_not_sent'), send(7, 'phone_draft delivery_uncertain')]; });
  const { attention, activity } = await (await settings(request())).json();
  assert.deepEqual(attention.filter((item: Row) => item.kind === 'failed').map((item: Row) => item.id), [id(8)]);
  assert.equal(activity.length, 3);
});

test('a forged, malformed, deleted or former workspace is refused, never replaced', async t => {
  backend(t, tables => { tables.workspaces[1].deleted_at = '2026-03-01'; });
  for (const named of [foreign, second, id(9), '', 'x', oldest.toUpperCase(), oldest + ',' + second, `${oldest}' or 1=1`])
    await assert.rejects(mobileContext(request(named)), refused, named);
  t.mock.restoreAll();
  backend(t, tables => { tables.workspace_members.splice(1, 1); });
  await assert.rejects(mobileContext(request(second)), refused);
  assert.equal((await mobileContext(request())).workspaceId, oldest);
});

test('a failed read is not the same as a lost workspace', async t => {
  for (const broken of ['workspace_members', 'workspaces', 'visible_inbox_ids']) {
    backend(t, undefined, broken);
    await assert.rejects(mobileContext(request(second)), (error: unknown) => error instanceof MobileError && error.status === 503, broken);
    t.mock.restoreAll();
  }
});

test('a deleted account still signs out, whatever workspace it names', async t => {
  backend(t, tables => { tables.users = []; tables.workspace_members = []; });
  await assert.rejects(mobileContext(request(second)), (error: unknown) => error instanceof MobileError && error.status === 403);
});

test('every kind of route gives the same verified answer, and nothing is written', async t => {
  const calls = backend(t);
  for (const [route, response] of Object.entries({
    settings: await settings(request(foreign)), events: await events(request(foreign, '/events')),
    policy: await policy(request(foreign, '/settings/policy', { mailboxId: boxA, policy: 'off', expectedPolicy: 'dashboard' })),
    devices: await register(request(foreign, '/devices', {}, 'POST')), support: await support(request(foreign, '/support', {}, 'POST')),
  })) {
    assert.equal(response.status, workspaceUnavailable, route);
    assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1', route);
    assert.match(response.headers.get('content-type')!, /^application\/json/, route);
  }
  assert.deepEqual(calls, []);
});

test('a write for a mailbox of one workspace is refused under another', async t => {
  const calls = backend(t);
  const change = { mailboxId: boxA, policy: 'off', expectedPolicy: 'dashboard' };
  assert.equal((await policy(request(second, '/settings/policy', change))).status, 403);
  const decide = { id: id(9), mailboxId: boxA, createdAt: '2026-12-16T00:00:00Z', revision: 1, action: 'approve' };
  assert.equal((await approval(request(second, '/settings/approval', decide))).status, 403);
  assert.deepEqual(calls, []);
});

const phone = { platform: 'android', token: 'token:' + 'x'.repeat(40), installationId: id(9) };
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
test('a phone registers once per named workspace, and exactly as before without a name', async t => {
  const calls = backend(t);
  assert.equal((await register(request(undefined, '/devices', { ...phone, workspaceId: oldest }, 'POST'))).status, 200);
  for (const workspaceId of [oldest, second])
    assert.equal((await register(request(workspaceId, '/devices', { ...phone, workspaceId }, 'POST'))).status, 200);
  const plain = sha('android/' + phone.token);
  assert.equal(calls[0].name, 'mobile_push');
  const [first, a, b] = calls.map(call => call.body.p_data as Row);
  assert.deepEqual([first.fingerprint, first.workspace, 'phone' in first], [plain, oldest, false]);
  assert.deepEqual([calls[1].name, calls[2].name], ['mobile_push_follow', 'mobile_push_follow']);
  assert.deepEqual([a.phone, a.workspace, b.phone, b.workspace], [plain, oldest, plain, second]);
  assert.equal(new Set([plain, a.fingerprint, b.fingerprint]).size, 3);
  assert.ok(!JSON.stringify(calls).includes(phone.token));
  // The body must name the same workspace as the header.
  assert.equal((await register(request(second, '/devices', { ...phone, workspaceId: oldest }, 'POST'))).status, 409);
  assert.equal(calls.length, 3);
  assert.equal((await leave(request(undefined, '/devices', { ...phone, workspaceId: second }, 'DELETE'))).status, 200);
  assert.equal(calls[3].body.p_operation, 'remove');
});

test('an alert is checked in its own workspace, and stops with the membership', async t => {
  backend(t);
  const ctx = await recipient({ userId, workspaceId: second, followed: true });
  assert.deepEqual([ctx?.workspaceId, ctx?.role, ctx?.inboxIds], [second, 'viewer', [boxB]]);
  // The worker drops a job on any error below 500 (push.ts, notices.ts).
  await assert.rejects(recipient({ userId, workspaceId: foreign, followed: true }), refused);
  await assert.rejects(reviewerContext({ id: userId, email, email_confirmed_at: '2026-01-01', app_metadata: {} } as never, foreign), refused);
});

test('a phone on an older build gets alerts for the default workspace only', async t => {
  backend(t);
  // A claim from before the migration has no `followed` at all.
  for (const followed of [false, undefined]) {
    assert.equal((await recipient({ userId, workspaceId: oldest, followed }))?.workspaceId, oldest);
    assert.equal(await recipient({ userId, workspaceId: second, followed }), undefined);
    assert.equal(await recipient({ userId, workspaceId: foreign, followed }), undefined);
  }
});

const seal = (value: unknown) => ({ v: 1, data: encryptToken(JSON.stringify(value)) });
const message = { inbox_id: boxA, to: ['a@example.com'], cc: [], bcc: [], subject: 'Letter', body: 'Hello', include_signature: false };
const held = { id: id(8), workspace_id: oldest, inbox_id: boxA, api_key_id: id(9), requested_by: userId, operation: 'email_send',
  status: 'pending', revision: 1, created_at: '2026-12-13T12:00:01.500123+00:00', expires_at: null,
  payload_encrypted: true, payload: seal(message), summary: seal({ to: message.to, subject: 'Letter' }),
  inboxes: { visibility: 'company', owner_user_id: userId, status: 'active' } };

test('who asks is looked up once for a whole answer, and a lookup that fails only leaves the names out', async t => {
  const [claude, robot] = ['c', 'd'].map(letter => letter + id(1).slice(1));
  const fill = (tables: Record<string, Row[]>) => {
    tables.api_keys = [
      { id: claude, workspace_id: oldest, name: 'OAuth: Work', client_id: 'dyn_1', client_name: 'Work', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] },
      { id: robot, workspace_id: oldest, name: 'Invoice robot', deleted_at: '2026-12-14' },
    ];
    tables.send_approvals = [
      { ...held, id: id(1), api_key_id: claude }, { ...held, id: id(2), api_key_id: claude },
      { ...held, id: id(3), api_key_id: robot }, { ...held, id: id(4), api_key_id: null },
      { ...held, id: id(5), api_key_id: robot, status: 'approved', decided_at: '2026-12-13T13:00:00Z', decided_by: userId },
      { ...held, id: id(6), api_key_id: robot, triage_rule_name: 'Receipts', status: 'rejected', decided_at: '2026-12-13T13:00:00Z', decided_by: userId },
    ];
    tables.scheduled_sends = [{ id: id(7), workspace_id: oldest, inbox_id: boxA, status: 'sent', payload: { approval_id: id(5) }, payload_encrypted: false,
      created_at: '2026-12-13T13:00:00Z', updated_at: '2026-12-13T13:00:01Z', send_at: '2026-12-13T13:00:00Z', sent_at: '2026-12-13T13:00:01Z' }];
  };
  const names = (rows: Row[]) => Object.fromEntries(rows.map(row => [Number(String(row.id)[0]), row.assistant]));
  const calls = backend(t, fill);
  const answer = await (await settings(request())).json();
  assert.deepEqual(names(answer.attention), { 1: 'Claude', 2: 'Claude', 3: 'Invoice robot', 4: undefined });
  // A key that was revoked since, an automation, and the email that an approval sent.
  assert.deepEqual(names(answer.activity), { 5: 'Invoice robot', 6: 'Receipts', 7: 'Invoice robot' });
  assert.deepEqual(calls, [{ name: 'mobile_assistants', body: { p_workspace: oldest, p_keys: [claude, robot] } }]);

  t.mock.restoreAll();
  backend(t, fill, 'mobile_assistants');
  const bare = await settings(request());
  assert.equal(bare.status, 200);
  const nameless = (row: Row) => ({ ...row, assistant: undefined });
  const { attention, activity } = await bare.json();
  assert.deepEqual(names(attention), { 1: undefined, 2: undefined, 3: undefined, 4: undefined });
  assert.deepEqual(names(activity), { 5: undefined, 6: 'Receipts', 7: undefined });
  assert.deepEqual(attention.map(nameless), answer.attention.map(nameless));
  assert.deepEqual(activity.map(nameless), answer.activity.map(nameless));
});

test('a request that runs out while the app is open moves to Activity at the next read, and the stream says so', async t => {
  // The database's clock can be a moment behind. The request must not be in neither list then.
  for (const behind of [0, 2000]) {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-16T12:00:00Z') });
    backend(t, tables => {
      tables.api_keys = [{ id: id(9), workspace_id: oldest }];
      tables.send_approvals = [{ ...held, expires_at: '2026-12-16T12:00:01.500123+00:00' }];
    }, undefined, behind);
    const read = async () => (await settings(request())).json();
    const before = await read();
    assert.deepEqual(before.attention.map((item: Row) => [item.id, item.expiresAt]), [[id(8), '2026-12-16T12:00:01.500Z']]);
    assert.deepEqual(before.activity, []);

    const abort = new AbortController();
    const stream = watchMobile(await mobileContext(request()), abort.signal, undefined, 5, 5000).getReader();
    const next = async () => new TextDecoder().decode((await stream.read()).value);
    assert.equal(await next(), 'data: ready\n\n');
    t.mock.timers.setTime(Date.parse('2026-12-16T12:00:01.501Z'));
    assert.equal(await next(), 'data: changed\n\n');
    abort.abort();

    // No job has marked it yet: the row still says pending.
    const after = await read();
    assert.deepEqual(after.attention, []);
    assert.deepEqual(after.activity.map((entry: Row) => [entry.id, entry.kind, entry.status, entry.canRenew]), [[id(8), 'approval', 'expired', true]]);

    // Turned down with the reason, for an editor that still holds somebody's text.
    const [{ createdAt }] = after.activity;
    const answer = await change(request(undefined, '/settings', { action: 'renew', id: id(8), mailboxId: boxA, createdAt, version: '2' }));
    assert.deepEqual([answer.status, (await answer.json()).reason], [409, 'changed']);
    t.mock.timers.reset();
    t.mock.restoreAll();
  }
});

const decide = (row: Row) => ({ id: row.id, mailboxId: boxA, createdAt: row.created_at, revision: 1 });
const sendOf = (answer: { activity: Row[] }, approvalId: unknown) => answer.activity.filter(entry => entry.kind === 'send' && entry.approvalId === approvalId);

test('the send of an approved request is in that answer and every later one, whatever was asked for', async t => {
  const snapshot = { v: 1, subject: 'Letter', body_text: 'Hello', body_html: null, body_truncated: false, to: message.to, cc: [], bcc: [], reply_to: [], attachments: [] };
  const later = '2099-02-01T12:00:00+00:00';
  const requests = () => [
    {}, { send_at: later },
    { operation: 'email_reply', payload: seal({ inbox_id: boxA, message_id: 'source', body: 'Thanks' }) },
    { operation: 'email_forward', triage_rule_name: 'Receipts', payload: seal({ inbox_id: boxA, message_id: 'source', to: message.to }) },
    { operation: 'draft_send', payload: seal({ inbox_id: boxA, draft_id: 'draft', draft_digest: 'a'.repeat(64), draft_snapshot: snapshot }) },
  ].map((patch, n) => ({ ...held, send_at: null, ...patch, id: id(n + 1) }));
  const ends = [
    [{ status: 'sent', sent_at: '2026-12-16T12:00:03Z' }, 'sent', undefined],
    [{ status: 'error', error_detail: 'SMTP RCPT TO <a@example.com> failed: 550 no such user' }, 'failed', 'A recipient was refused. No email was sent.'],
    [{ status: 'error', error_detail: 'delivery_uncertain' }, 'failed', 'Delivery could not be confirmed. Check Sent before trying again.'],
  ] as const;
  for (const [end, last, reason] of ends) {
    let tables!: Record<string, Row[]>;
    backend(t, all => { tables = all; all.send_approvals = requests(); });
    const ctx = await mobileContext(request());
    for (const row of tables.send_approvals) {
      // What the stream compares. It says `changed` when this differs (events.test.ts).
      let version = await approvalVersion(ctx);
      const moved = async () => assert.notEqual(version, version = await approvalVersion(ctx), String(row.operation));
      const response = await approval(request(undefined, '/settings/approval', { ...decide(row), action: 'approve' }));
      assert.equal(response.status, 200);
      const answer = await response.json();
      await moved();
      assert.ok(!answer.attention.some((item: Row) => item.id === row.id));
      const [queued, ...others] = sendOf(answer, row.id);
      assert.deepEqual([queued.status, others.length], ['scheduled', 0]);
      // Still to be picked up: a time that is not ahead. The app calls that sending.
      assert.equal(Date.parse(String(queued.sendAt)) <= Date.now(), row.send_at === null);

      const send = tables.scheduled_sends.at(-1)!;
      for (const [patch, status, why] of [[{ status: 'sending' }, 'sending', undefined], [end, last, reason]] as const) {
        Object.assign(send, patch, { updated_at: new Date(Date.parse(String(send.updated_at)) + 1).toISOString() });
        await moved();
        const [entry] = sendOf(await (await settings(request())).json(), row.id);
        assert.deepEqual([entry.id, entry.status, entry.reason], [send.id, status, why]);
      }
    }
    t.mock.restoreAll();
  }
});

test('an approved email that a sending limit holds back says when it is tried next', async t => {
  let tables!: Record<string, Row[]>;
  backend(t, all => { tables = all; all.send_approvals = [{ ...held, send_at: null }]; });
  await approval(request(undefined, '/settings/approval', { ...decide(held), action: 'approve' }));
  const retry = new Date(Date.now() + 3600000).toISOString();
  const read = async () => { const [{ status, sendAt }] = sendOf(await (await settings(request())).json(), held.id); return [status, sendAt]; };
  const [send] = tables.scheduled_sends;
  Object.assign(send, { error_detail: 'deferred, nothing was sent: send limit', retry_after: retry });
  assert.deepEqual(await read(), ['scheduled', retry]);
  send.retry_after = send.send_at;
  assert.deepEqual(await read(), ['scheduled', send.send_at]);
});

test('a full batch says what happened to each request, and keeps every send it queued until the end', async t => {
  let tables!: Record<string, Row[]>;
  backend(t, all => {
    tables = all;
    all.send_approvals = Array.from({ length: BATCH_MAX }, (_, n) => ({ ...held, send_at: null, id: id(1).slice(0, -2) + String(n).padStart(2, '0') }));
    all.send_approvals[3].revision = 2;
    all.send_approvals[4].expires_at = '2026-12-14T12:00:00+00:00';
    all.send_approvals[5].send_at = '2026-12-14T12:00:00+00:00';
  });
  const requests = [...tables.send_approvals];
  const response = await batch(request(undefined, '/settings/approvals', { action: 'approve', items: requests.map(decide) }));
  assert.equal(response.status, 200);
  const answer = await response.json();
  const refusals: Record<number, string> = { 3: 'changed', 4: 'expired', 5: 'late' };
  assert.deepEqual(answer.results, requests.map((row, n) => ({ id: row.id, outcome: refusals[n] ?? 'done' })));
  // Edited or out of time: still there to look at. Run out: in Activity.
  assert.deepEqual(answer.attention.map((item: Row) => item.id).sort(), [requests[3].id, requests[5].id]);
  assert.equal(answer.activity.find((entry: Row) => entry.id === requests[4].id).status, 'expired');
  const approved = requests.filter((_, n) => !refusals[n]);
  const states = (data: typeof answer) => approved.map(row => sendOf(data, row.id).map(entry => entry.status).join());
  assert.deepEqual(states(answer), approved.map(() => 'scheduled'));

  // One after another, as they are decided and sent.
  const at = (n: number) => new Date(Date.now() + n).toISOString();
  approved.forEach((row, n) => { row.decided_at = at(n); });
  tables.scheduled_sends.forEach((send, n) => Object.assign(send, { status: 'sent', sent_at: at(n), updated_at: at(n) }));
  assert.deepEqual(states(await (await settings(request())).json()), approved.map(() => 'sent'));
});
