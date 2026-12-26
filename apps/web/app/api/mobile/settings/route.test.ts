import http2 from 'node:http2';
import test, { type TestContext } from 'node:test';
import { GET as events } from '../events/route.ts';
import assert from 'node:assert/strict';
import { POST as register, DELETE as unregister } from '../devices/route.ts';
import { POST as wake } from '../../internal/mobile-push/route.ts';
import { isAllowlistedAddress, recipientAllowlist } from '@/lib/env/app-env';
import { createDecipheriv, createHash, createHmac, generateKeyPairSync, randomBytes } from 'node:crypto';
import { drain } from '@/lib/mobile/push';
import { encryptToken, decryptToken } from '@/lib/crypto';
import { configured, deliver, iosAlert, noticePayloads, payloads } from '@/lib/mobile/providers';
import { sealPreview } from '@/lib/mobile/preview';
import { approvalVersion } from '@/lib/mobile/events';
import { mobileContext } from '@/lib/mobile/auth';
import { GET, PATCH } from './route.ts';
import { POST as statusLookup } from './status/route.ts';
import { POST as review } from './review/route.ts';
import { PATCH as decide } from './approval/route.ts';
import { POST as attachment } from './attachment/route.ts';
import { PATCH as policy } from './policy/route.ts';
import { PATCH as notifications } from './notifications/route.ts';
import { readBody } from './handler.ts';
import { admit } from '@/lib/mobile/auth';
import { validPreferences } from '@/lib/mobile/settings';

const userId = '11111111-1111-4111-8111-111111111111';
const session = '22222222-2222-4222-8222-222222222222';
const workspace = '33333333-3333-4333-8333-333333333333';
const mailboxId = '44444444-4444-4444-8444-444444444444';
const token = 'header.' + Buffer.from(JSON.stringify({ role: 'authenticated', sub: userId, session_id: session })).toString('base64url') + '.signature';
const email = 'owner@example.invalid';
const origin = 'https://staging.mcpemails.com';
const url = origin + '/api/mobile/settings';
Object.assign(process.env, {
  APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: origin, NEXT_PUBLIC_SUPABASE_URL: origin,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-test', SUPABASE_SERVICE_ROLE_KEY: 'service-test', EMAIL_RECIPIENT_ALLOWLIST: email,
  SUPABASE_URL: 'http://backend:8080', EU_DIRECT_STAGING: '1', EU_SELF_HOSTED: '0',
  VERCEL: '', VERCEL_ENV: '', VERCEL_REGION: '',
});

const managedOrigin = 'https://wwsstwvvkjfqmuuasecu.supabase.co';

function managed(t: TestContext) {
  const env = {
    EU_DIRECT_STAGING: '0', NEXT_PUBLIC_SUPABASE_URL: managedOrigin,
    SUPABASE_URL: managedOrigin, VERCEL: '1', VERCEL_ENV: 'production', VERCEL_REGION: 'arn1',
    EMAIL_RECIPIENT_ALLOWLIST: email,
  };
  const before = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  t.after(() => { Object.assign(process.env, before); });
  Object.assign(process.env, env);
}

type HeaderMap = Record<string, string>;
function request(body?: unknown, headers: HeaderMap = {}) {
  return new Request(url, { method: body ? 'PATCH' : 'GET', body: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...headers } });
}

// Exercise real Supabase clients against a deterministic in-memory backend.
// In EU staging both getUser and PostgREST must go through the private gateway.
function backend(t: { mock: typeof import('node:test').mock }, opts: {
  automation?: boolean; authUser?: Record<string, unknown>; managed?: boolean; production?: boolean; policyRace?: boolean; company?: boolean; scheduled?: Record<string, unknown>; offline?: boolean;
  held?: Record<string, unknown>; notice?: Record<string, unknown>; released?: boolean; refused?: boolean; approvalBadge?: boolean; job?: Record<string, unknown>; previewKey?: string;
  quiet?: boolean; archived?: boolean; reads?: URL[]; changedOwner?: boolean; worker?: 'ready' | 'edited'; role?: string; revoked?: boolean; fixture?: boolean; isolated?: boolean; otherOwner?: boolean;
} = {}) {
  const writes: Record<string, unknown>[] = [];
  const createdAt = '2026-12-16T16:20:07.975521+00:00';
  const job = { job: 'job', lease: 'lease', revision: 1, id: session, userId, createdAt,
    platform: 'android', workspaceId: workspace, mailbox: mailboxId };
  let claimed = !!opts.notice, noticed = false;
  const unseal = ({ withPreview }: { withPreview?: boolean }) => withPreview && opts.previewKey
    ? { token: encryptToken('device'), previewKey: encryptToken(opts.previewKey) } : encryptToken('device');
  const box = { id: mailboxId, owner_user_id: opts.otherOwner ? session : userId, email_address: 'mobile-1@fixture.invalid',
    status: opts.offline ? 'error' : 'active', visibility: opts.company ? 'company' : 'private', provider: 'gmail', send_review_mode: 'dashboard', updated_at: '2026-12-16T00:00:00Z',
    last_error: opts.refused ? "The mail server refused this mailbox's password. Reconnect this inbox to restore access. (Checked 2026-12-20T10:00:00.000Z)" : null };
  const who = opts.fixture ? 'mobile@fixture.invalid' : email;
  const fixture = opts.fixture ? 'mobile-v1' : undefined;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    if (opts.worker && u.origin === 'https://oauth2.googleapis.com') return Response.json({ access_token: 'mock', expires_in: 3600 });
    if (opts.worker && u.origin === 'https://fcm.googleapis.com') {
      assert.equal(u.pathname, opts.production ? '/v1/projects/mcpemails-mobile-prod/messages:send' : '/v1/projects/mcpemails-staging/messages:send');
      writes.push({ fcm: JSON.parse(String(init?.body)).message });
      return Response.json({});
    }
    assert.equal(u.origin, opts.production ? productionAuth : opts.managed ? managedOrigin : 'http://backend:8080');
    const h = new Headers(init?.headers);
    const name = u.pathname.split('/').pop();
    if (name === 'user' || name === 'get_current_user_sessions') {
      assert.equal(h.get('authorization'), 'Bearer ' + token);
      return Response.json(name === 'user' ? opts.authUser ?? { id: userId, email: who, email_confirmed_at: '2026-01-01', app_metadata: { fixture } }
        : opts.revoked ? [] : [{ id: session }]);
    }
    assert.equal(h.get('authorization'), 'Bearer service-test');
    if (opts.worker && name === userId)
      return Response.json({ id:userId, email:who, email_confirmed_at:'2026-01-01', app_metadata:{fixture} });
    if (name === 'visible_inbox_ids') {
      const asked = JSON.parse(String(init?.body));
      assert.equal(asked.p_user_id, userId);
      return Response.json(asked.p_workspace_id === workspace ? [mailboxId] : []);
    }
    const single = h.get('accept')?.includes('object');
    if (init?.method === 'PATCH' || init?.method === 'POST') {
      const value = JSON.parse(String(init.body));
      if (name === 'mobile_device_alert' && value.p_data.action !== 'quiet') {
        const params = value.p_data;
        assert.equal(params.session, session);
        assert.equal(params.user, userId);
        assert.equal(params.workspace, workspace);
        assert.equal(params.installation, device.installationId);
        writes.push(value);
        return Response.json(params.action === 'test' ? encryptToken('device') : {});
      }
      if (name === 'mobile_device_alert') {
        assert.deepEqual(value, { p_data: { action: 'quiet', job: job.job, lease: job.lease, mailbox: job.mailbox } });
        return Response.json(opts.quiet === true);
      }
      if (name === 'mobile_notice') {
        // Without a notice this is a database from before the migration.
        if (!opts.notice) return Response.json({ code: 'PGRST202' }, { status: 404 });
        if (value.p_operation === 'claim') {
          if (noticed) return Response.json(null);
          noticed = true;
          return Response.json({ job: 'notice', lease: 'lease', platform: 'android', userId, workspaceId: workspace,
            mailbox: null, approvals: [], badge: true, ...opts.notice });
        }
        writes.push(value);
        return Response.json(value.p_operation === 'verify' ? opts.released === false ? null : unseal(value.p_data) : true);
      }
      if (name === 'mobile_assistants') {
        assert.deepEqual(value, { p_workspace: workspace, p_keys: ['key'] });
        return Response.json([{ id: 'key', name: 'OAuth: Work', client_id: 'dyn_1', client_name: 'Work', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }]);
      }
      writes.push(value);
      if (name === 'mobile_push') {
        if (value.p_operation === 'verify') return Response.json(unseal(value.p_data));
        if (value.p_operation === 'claim') {
          if (claimed) return Response.json(null);
          claimed = true;
          return Response.json({ ...job, badge: opts.approvalBadge, ...opts.job });
        }
        return Response.json(true);
      }
      if (name === 'scheduled_sends' && opts.scheduled) {
        for (const k of ['workspace_id','inbox_id','id','created_at','updated_at','send_at','status'])
          assert.equal(u.searchParams.get(k), 'eq.' + opts.scheduled[k]);
        assert.equal(u.searchParams.get('sent_at'), 'is.null');
        Object.assign(opts.scheduled, value);
        return Response.json([{ id: opts.scheduled.id }]);
      }
      if (name === 'inboxes') {
        assert.equal(u.searchParams.get('workspace_id'), 'eq.' + workspace);
        assert.equal(u.searchParams.get('id'), 'eq.' + mailboxId);
        if (u.searchParams.has('send_review_mode')) {
          assert.equal(u.searchParams.get('send_review_mode'), 'eq.' + box.send_review_mode);
          assert.equal(u.searchParams.get('updated_at'), 'eq.' + box.updated_at);
          if (opts.policyRace) return Response.json([]);
        }
        Object.assign(box, value);
        if (opts.offline) return Response.json([{ id: box.id }]);
      }
    }
    opts.reads?.push(u);
    const tables: Record<string, unknown[]> = {
      workspace_members: [undefined, 'eq.' + workspace].includes(u.searchParams.get('workspace_id') ?? undefined) || !u.searchParams.has('user_id')
        ? [{ workspace_id: workspace, user_id: userId, role: opts.role ?? 'owner' }] : [],
      users: [{ email: who }], workspaces: [{ id: workspace, owner_id: userId, chat_send_confirm_enabled: false }],
      inboxes: opts.isolated === false && u.searchParams.has('imap_password') ? [] : [box],
      push_preferences: [], scheduled_sends: opts.scheduled &&
        (!u.searchParams.get('status') || u.searchParams.get('status')!.includes(String(opts.scheduled.status))) ? [opts.scheduled] : [], send_approvals: opts.worker ? [{
        id: session, workspace_id: workspace, inbox_id: mailboxId, created_at: createdAt,
        revision: opts.worker === 'edited' ? 2 : 1, requested_by: userId,
        operation: opts.automation ? 'email_forward' : 'email_send', triage_rule_name: opts.automation ? 'Receipts' : null,
        status: 'pending', expires_at: '2099-01-01', payload_encrypted: true,
        payload: opts.automation ? { v: 1, data: encryptToken(JSON.stringify({
          inbox_id: mailboxId, message_id: 'original', to: ['a@fixture.invalid'],
        })) } : opts.production ? { v: 1, data: encryptToken(JSON.stringify({
          inbox_id: mailboxId, subject: 'Secret', to: ['a@fixture.invalid'], body: 'Private message',
        })) } : {},
        dispatch_scheduled_send_id: null, api_key_id: opts.production ? 'key' : null, request_notice_at: createdAt,
        reminder_notice_at: createdAt, queued_notice_at: createdAt, failed_notice_at: createdAt,
        workspaces: { chat_send_confirm_enabled: false },
        inboxes: { ...box, push_preferences: [], owner_user_id: opts.changedOwner ? session : box.owner_user_id }, summary: { subject:'Secret', to:['a@fixture.invalid'], body:'Private message' }, ...opts.held,
      }] : [],
    };
    if (opts.archived && name === 'send_approvals' && u.searchParams.get('id') === 'eq.' + session) {
      tables.send_approvals = [{ id: session, workspace_id: workspace, inbox_id: mailboxId, created_at: createdAt,
        revision: 1, status: 'approved', decided_at: createdAt, decided_by: userId, operation: 'email_send',
        payload: {}, payload_encrypted: false, summary: { subject: 'Same title' } }];
    }
    if (opts.archived && name === 'scheduled_sends') {
      tables.scheduled_sends = u.searchParams.get('payload->>approval_id')?.includes(session)
        ? [{ ...opts.scheduled, payload: { approval_id: session }, payload_encrypted: false }] : [];
    }
    const rows = tables[name ?? ''];
    assert.ok(rows, 'unexpected table');
    const json = single ? rows[0] ?? null : rows;
    return new Response(init?.method === 'HEAD' ? null : JSON.stringify(json), {
      headers: { 'Content-Range': '0-0/' + rows.length, 'Content-Type': 'application/json' },
    });
  });
  return writes;
}

const notification = { id: session, createdAt: '2026-12-16T16:20:07.975521+00:00', userId, workspaceId: workspace, revision: '1' };

function reviewRequest(body: unknown = notification) {
  return new Request(url + '/review', { method: 'POST', body: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } });
}

test('rule forward without a note reaches the private push worker and opens the same review as Attention', async t => {
  const writes = backend(t, { automation: true, worker: 'ready' });
  Object.assign(process.env, {
    MOBILE_FCM_EMAIL: 'test@mcpemails-staging.iam.gserviceaccount.com', MOBILE_FCM_PROJECT_ID: 'mcpemails-staging',
    ENCRYPTION_KEY: 'cd'.repeat(32),
    MOBILE_FCM_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  const opened = await review(reviewRequest());
  assert.equal(opened.status, 200);
  const [item] = (await opened.json()).attention;
  assert.equal(item.canDecide, true);
  assert.equal(item.draft.editable, false);
  assert.match(item.draft.body, /Receipts/);
  assert.equal(item.assistant, 'Receipts');
  const home = await GET(request());
  assert.equal(home.status, 200);
  assert.deepEqual((await home.json()).attention, [item]);
  await drain();
  assert.deepEqual(writes.map(w => w.p_operation ?? 'provider'), ['claim', 'verify', 'provider', 'finish', 'claim']);
  assert.doesNotMatch(JSON.stringify(writes), /Receipts|Secret|fixture.invalid|original/);
});

// What opens when a notification is held on an iPhone: builds 11 to 14, and from 0.3.0 on.
const older = { 'User-Agent': 'MCPEmailsReview/14 CFNetwork/3896.300.71.2.4 Darwin/27.3.0', Accept: 'application/json' };
const current = { ...older, 'X-MCPEmails-View': 'notification/2' };
const approval = { id: session, mailboxId, createdAt: notification.createdAt, revision: 1, action: 'approve' };

test('a held notification gets nothing it would misread, and the app gets what it always got', async t => {
  process.env.ENCRYPTION_KEY = 'cd'.repeat(32);
  const writes = backend(t, { automation: true, worker: 'ready' });
  const read = async (headers?: HeaderMap) => (await GET(request(undefined, headers))).json();
  const app = await read();
  const [{ draft, ...forward }] = app.attention;
  assert.ok(draft && forward.forward);
  const apps: HeaderMap[] = [{ 'User-Agent': 'MCPEmails/14 CFNetwork/3896.300.71.2.4 Darwin/27.3.0', Accept: '*/*' }, { 'User-Agent': 'okhttp/4.12.0' }];
  for (const headers of apps) assert.deepEqual(await read(headers), app);
  // Either sign is enough, and a view this server doesn't know yet is no better than an old one.
  const views: HeaderMap[] = [older, { 'User-Agent': older['User-Agent'] }, { Accept: older.Accept }, { ...current, 'X-MCPEmails-View': 'notification/3' }];
  for (const headers of views) assert.deepEqual(await read(headers), { ...app, attention: [forward] });
  assert.deepEqual(await read(current), { ...app, view: 'notification/2' });
  assert.deepEqual(writes, []);
});

const letter = { subject: 'Secret', body: 'Private message' };
const invoice = { filename: 'invoice.pdf', mime_type: 'application/pdf', data: 'SGVsbG8=' };
for (const [name, payload, column] of [
  ['an email with a file', { ...letter, attachments: [invoice] }],
  ['an email with a file that is only named beside the draft', { ...letter, attachments: [{ ...invoice, filename: 'invoice.exe' }] }],
  ['an email from a doubtful sender', letter, { no_approval_wait_reason: 'sender_failed' }],
  ['a forward', { message_id: 'original' }, { operation: 'email_forward', triage_rule_name: 'Receipts' }],
] as const) test(`${name} is approved in the app, whatever a held notification offers`, async t => {
  process.env.ENCRYPTION_KEY = 'cd'.repeat(32);
  const data = encryptToken(JSON.stringify({ inbox_id: mailboxId, to: ['a@fixture.invalid'], ...payload }));
  const writes = backend(t, { worker: 'ready', held: { payload: { v: 1, data }, ...column } });
  assert.equal((await (await GET(request())).json()).attention[0].canDecide, true);
  for (const headers of [older, current]) {
    const refused = await decide(request(approval, headers));
    assert.deepEqual([refused.status, await refused.json()], [409, { error: 'Mobile request unavailable', reason: 'review' }]);
  }
  assert.equal(writes.length, 0);
  for (const headers of [older, current]) assert.equal((await decide(request({ ...approval, action: 'reject' }, headers))).status, 200);
  assert.deepEqual(writes.map(write => write.status), ['rejected', 'rejected']);
});

test('an email that a held notification shows in full is decided there as before', async t => {
  const writes = backend(t, { fixture: true, worker: 'ready' });
  for (const headers of [older, current, undefined]) {
    assert.ok((await (await GET(request(undefined, headers))).json()).attention[0].draft);
    for (const action of ['approve', 'reject']) assert.equal((await decide(request({ ...approval, action }, headers))).status, 200);
  }
  assert.deepEqual(writes.map(write => write.status), ['approved', 'rejected', 'approved', 'rejected', 'approved', 'rejected']);
});

test('notification review reads only the exact authorized draft and mailbox without scanning history', async t => {
  const reads: URL[] = [];
  const writes = backend(t, { fixture: true, worker: 'ready', reads });
  const response = await review(reviewRequest());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.match(response.headers.get('Cache-Control')!, /no-store/);
  assert.equal(response.headers.get('Vary'), 'Authorization');
  const data = await response.json();
  assert.equal(data.attention.length, 1);
  assert.equal(data.attention[0].draft.body, 'Private message');
  assert.equal(data.attention[0].canDecide, true);
  assert.equal(data.mailboxes.length, 1);
  assert.equal(data.mailboxes[0].id, mailboxId);
  assert.deepEqual(data.activity, []);
  assert.ok(!reads.some(u => u.pathname.endsWith('/scheduled_sends')));
  const approvals = reads.filter(u => u.pathname.endsWith('/send_approvals'));
  assert.equal(approvals.length, 1);
  const query = approvals[0].searchParams;
  assert.equal(query.get('id'), 'eq.' + session);
  assert.equal(query.get('revision'), 'eq.1');
  assert.equal(query.get('workspace_id'), 'eq.' + workspace);
  assert.equal(query.get('inbox_id'), 'in.(' + mailboxId + ')');
  assert.equal(query.get('status'), 'eq.pending');
  assert.equal(query.get('inboxes.workspace_id'), 'eq.' + workspace);
  assert.equal(query.get('inboxes.push_preferences.user_id'), 'eq.' + userId);
  assert.equal(query.get('workspaces.deleted_at'), 'is.null');
  assert.equal(reads.at(-1), approvals[0]);
  assert.ok(!reads.some(u => u.pathname.endsWith('/push_preferences')));
  assert.equal(query.get('inboxes.parked_at'), 'is.null');
  assert.equal(query.get('inboxes.deleted_at'), 'is.null');
  assert.deepEqual(writes, []);
  const { workspaces, ...full } = await (await GET(request())).json();
  assert.deepEqual(workspaces, [{ id: workspace }]);
  assert.deepEqual(data, { ...full, activity: [] });
});

test('notification review rejects cookies, noncanonical input, wrong audience and stale incarnation', async t => {
  const writes = backend(t, { fixture: true, worker: 'ready' });
  assert.equal((await review(new Request(url + '/review', { method: 'POST', headers: { Cookie: 'session=test' } }))).status, 401);
  for (const patch of [{ revision: 1 }, { revision: '01' }, { revision: '0' }, { localChoice: 'APPROVE' }, { mailboxId }]) {
    assert.equal((await review(reviewRequest({ ...notification, ...patch }))).status, 400);
  }
  for (const patch of [{ userId: session }, { workspaceId: session }, { id: mailboxId }, { revision: '2' },
    { createdAt: '2026-12-16T16:20:07.975522+00:00' }]) {
    const response = await review(reviewRequest({ ...notification, ...patch }));
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: 'Mobile request unavailable' });
  }
  assert.deepEqual(writes, []);
});

for (const opts of [{ revoked: true }, { role: 'viewer' }, { changedOwner: true }, { worker: 'edited' as const }]) {
  test('notification review fails closed on ' + Object.keys(opts)[0], async t => {
    const writes = backend(t, { fixture: true, worker: 'ready', ...opts });
    const response = await review(reviewRequest());
    assert.equal(response.status, opts.revoked ? 401 : opts.role ? 403 : 409);
    assert.deepEqual(await response.json(), { error: 'Mobile request unavailable' });
    assert.deepEqual(writes, []);
  });
}

test('anonymous cookie probe is scoped to staging and cannot use a browser session', async () => {
  const response = await GET(new Request(url, { headers: { Cookie: 'session=fake' } }));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.match(response.headers.get('Cache-Control')!, /no-store/);
  assert.throws(() => admit({ id: userId, email: 'mobile@fixture.invalid', app_metadata: {} }));
  assert.throws(() => admit({ id: userId, email, app_metadata: { fixture: 'mobile-v1' } }));
  assert.throws(() => admit({ id: userId, email: 'unknown@example.invalid', app_metadata: {} }));
  process.env.APP_ENV = 'production';
  try { assert.equal((await GET(request())).status, 404); } finally { process.env.APP_ENV = 'staging'; }
});

test('managed staging uses the pinned API for signed-in accounts and leaves push disabled by default', async t => {
  managed(t);
  const writes = backend(t, { managed: true });
  const probe = await GET(new Request(url));
  assert.equal(probe.status, 401);
  assert.equal(probe.headers.get('x-mcpemails-mobile'), 'settings-v1');
  const response = await GET(request());
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.user.id, userId);
  assert.equal(data.noDelivery, false);
  const stream = await events(request());
  assert.equal(stream.status, 200);
  const reader = stream.body!.getReader();
  try {
    assert.equal(new TextDecoder().decode((await reader.read()).value).trim(), 'data: ready');
  } finally { await reader.cancel(); }
  assert.equal((await register(request())).status, 404);
  assert.equal((await unregister(request())).status, 404);
  assert.equal(writes.length, 0);
  assert.equal((await policy(request({ mailboxId, policy: 'inline', expectedPolicy: 'dashboard' }))).status, 200);
  assert.equal(writes.length, 1);
  process.env.EMAIL_RECIPIENT_ALLOWLIST = '';
  assert.equal((await GET(request())).status, 403);
  assert.equal((await events(request())).status, 403);
});

test('managed staging refuses even a fully marked fixture and a revoked session', async t => {
  for (const fixture of [true, false]) {
    await t.test(fixture ? 'fixture' : 'revoked', async sub => {
      managed(sub);
      const writes = backend(sub, { managed: true, fixture, revoked: !fixture });
      assert.equal((await GET(request())).status, fixture ? 403 : 401);
      assert.equal(writes.length, 0);
    });
  }
});

test('a mixed origin or unverified staging region never receives the bearer', async t => {
  managed(t);
  const transport = t.mock.method(globalThis, 'fetch', async () => Response.error());
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://other.invalid';
  assert.equal((await GET(request())).status, 404);
  process.env.NEXT_PUBLIC_SUPABASE_URL = managedOrigin;
  process.env.VERCEL_REGION = 'unknown';
  assert.equal((await events(request())).status, 404);
  assert.equal(transport.mock.callCount(), 0);
});

test('reject revoked sessions', async t => {
  backend(t, { revoked: true });
  assert.equal((await GET(request())).status, 401);
});

test('owner updates scoped policy and sees fresh snapshot', async t => {
  const writes = backend(t);
  const response = await policy(request({ mailboxId, policy: 'inline' }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.noDelivery, false);
  assert.equal(data.canManageInboxes, true);
  assert.equal(data.mailboxes[0].policy, 'inline');
  assert.equal(writes[0].send_approval_required, true);
  assert.equal((await policy(request({ mailboxId, policy: 'chat' }))).status, 403);
  assert.equal((await policy(request({ mailboxId: session, policy: 'off' }))).status, 403);
  assert.equal(writes.length, 1);
});

test('policy changes reject stale and malformed expectations without changing notification preferences', async t => {
  const writes = backend(t);
  const save = (expectedPolicy: unknown) => policy(request({ mailboxId, policy: 'inline', expectedPolicy }));
  assert.equal((await save('unknown')).status, 400);
  assert.equal((await save(null)).status, 400);
  assert.equal((await save('off')).status, 409);
  assert.equal(writes.length, 0);
  assert.equal((await save('dashboard')).status, 200);
  assert.equal((await save('dashboard')).status, 409);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].send_review_mode, 'inline');
  assert.equal(writes[0].send_approval_required, true);
});

test('a competing policy update between read and write returns conflict', async t => {
  backend(t, { policyRace: true });
  assert.equal((await policy(request({ mailboxId, policy: 'off', expectedPolicy: 'dashboard' }))).status, 409);
});

test('only isolated marked fixture reaches the no-delivery route', async t => {
  backend(t, { fixture: true });
  const response = await GET(request());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).noDelivery, true);
});

test('refuse fixture with live connection', async t => {
  backend(t, { fixture: true, isolated: false });
  assert.equal((await GET(request())).status, 403);
});

test('a private mailbox managed by another person is not editable', async t => {
  const writes = backend(t, { otherOwner: true });
  assert.equal((await policy(request({ mailboxId, policy: 'off' }))).status, 403);
  assert.equal(writes.length, 0);
});

test('viewer cannot change review gate but can update own notifications', async t => {
  const writes = backend(t, { role: 'viewer' });
  assert.equal((await policy(request({ mailboxId, policy: 'off' }))).status, 403);
  const preferences = { enabled: true, payloadMode: 'private', quietStart: 1320, quietEnd: 420, quietTimezone: 'Europe/Oslo' };
  assert.ok(!validPreferences({ ...preferences, quietTimezone: 'invalid' }));
  assert.ok(!validPreferences({ ...preferences, quietEnd: 1440 }));
  assert.equal((await notifications(request({ mailboxId, preferences, userId: session }))).status, 400);
  const response = await notifications(request({ mailboxId, preferences }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).canManageInboxes, false);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].user_id, userId);
});

test('body bound applies without Content-Length', async () => {
  await assert.rejects(readBody(request({ long: '12345' }), 4), { status: 413 });
});

const edit = { id: session, mailboxId, createdAt: '2026-12-16T16:20:07.975521+00:00', revision: 1, action: 'edit' };
const words = { body: 'Hello ✓', subject: 'Plan', to: ['a@fixture.invalid'], cc: [], bcc: [], sendAt: null };
const withFiles = (attachments: unknown, change: object = edit) => ({ ...change, draft: { ...words, attachments } });
const notes = { name: 'notes.txt', mime: 'text/plain' };
/** The length of the JSON, the JSON and the files, written out. The app does it in apps/mobile/src/auth/packed.ts. */
function frame(body: unknown, files: Buffer[] = [], length?: number) {
  const json = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const start = Buffer.alloc(4);
  start.writeUInt32BE(length ?? json.length);
  return Buffer.concat([start, json, ...files]);
}
const sent = (body: Buffer, headers: Record<string, string> = {}) => decide(new Request(url + '/approval', { method: 'PATCH', body: new Uint8Array(body),
  headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/vnd.mcpemails.edit', ...headers } }));

test('an edit can bring its new files as they are, and is kept the same as one in JSON', async t => {
  process.env.ENCRYPTION_KEY = 'cd'.repeat(32);
  const writes = backend(t, { fixture: true, worker: 'ready' });
  const files = [Buffer.from('Some notes'), randomBytes(70_001)];
  const named = [notes, { name: 'Photo 26 Dec 14.30.jpg', mime: 'image/jpeg' }];
  const plain = await sent(frame(withFiles(named.map((file, i) => ({ ...file, size: files[i].length }))), files));
  assert.equal(plain.status, 200);
  assert.equal(plain.headers.get('x-mcpemails-mobile'), 'settings-v1');
  // Builds 11 and 14.
  const json = await decide(request(withFiles(named.map((file, i) => ({ ...file, base64: files[i].toString('base64') })))));
  assert.equal(json.status, 200);
  const kept = writes.map(({ summary }) => {
    const { mobile_files, ...rest } = summary as Record<string, unknown> & { mobile_files: { data: string } };
    return { ...rest, files: JSON.parse(decryptToken(mobile_files.data)).attachments };
  });
  assert.deepEqual(kept[0], { ...words, files: named.map(({ name, mime }, i) => ({ filename: name, mime_type: mime, data: files[i].toString('base64') })) });
  assert.deepEqual(kept[1], kept[0]);
});

test('an edit with files that do not add up is refused whole', async t => {
  process.env.ENCRYPTION_KEY = 'cd'.repeat(32);
  const writes = backend(t, { fixture: true, worker: 'ready' });
  const ten = Buffer.alloc(10, 'a');
  const one = withFiles([{ ...notes, size: 10 }]);
  const cases: Record<string, Buffer> = {
    'nothing': Buffer.alloc(0),
    'less than a length': Buffer.alloc(3),
    'only a length': Buffer.alloc(4),
    'JSON longer than what is there': frame(one, [], 5000),
    'JSON that ends too early': frame(one, [ten], 40),
    'JSON over its own limit': frame({ ...one, long: 'a'.repeat(256 * 1024) }, [ten]),
    'no JSON': frame(Buffer.from('{'), [ten]),
    'no UTF-8': frame(Buffer.from([0x22, 0xff, 0x22]), [ten]),
    'no draft': frame(edit, [ten]),
    'no list of files': frame(withFiles({ 0: { ...notes, size: 10 } }), [ten]),
    'one byte missing': frame(one, [ten.subarray(1)]),
    'one byte left': frame(one, [ten, Buffer.alloc(1)]),
    'a file nobody named': frame(withFiles([]), [ten]),
    'an empty file': frame(withFiles([{ ...notes, size: 0 }])),
    'a negative size': frame(withFiles([{ ...notes, size: -10 }, { ...notes, name: 'b.txt', size: 20 }]), [ten]),
    'half a byte': frame(withFiles([{ ...notes, size: 9.5 }, { ...notes, name: 'b.txt', size: 0.5 }]), [ten]),
    'a size in words': frame(withFiles([{ ...notes, size: '10' }]), [ten]),
    'base64 in the JSON': frame(withFiles([{ ...notes, base64: ten.toString('base64') }])),
    'base64 and a size': frame(withFiles([{ ...notes, size: 10, base64: ten.toString('base64') }]), [ten]),
    'a file the request does not have': frame(withFiles([{ id: '0', ...notes, size: 10 }]), []),
    'a program': frame(withFiles([{ ...notes, name: 'run.sh', size: 10 }]), [ten]),
    'the same name twice': frame(withFiles([{ ...notes, size: 5 }, { ...notes, size: 5 }]), [ten]),
    'eleven files': frame(withFiles(Array.from({ length: 11 }, (_, i) => ({ ...notes, name: i + '.txt', size: 1 }))), [Buffer.alloc(11, 'a')]),
    'an approval': frame(withFiles([{ ...notes, size: 10 }], { ...edit, action: 'approve' }), [ten]),
  };
  for (const [name, body] of Object.entries(cases)) assert.equal((await sent(body)).status, 400, name);
  for (const type of ['application/octet-stream', 'application/json', 'application/vnd.mcpemails.edit; charset=utf-8', ''])
    assert.equal((await sent(frame(one, [ten]), { 'Content-Type': type })).status, 400, type);
  assert.deepEqual(writes, []);
  assert.equal((await sent(frame(one, [ten]))).status, 200);
  assert.equal(writes.length, 1);
});

test('files of an edit can be 5 MB together, and no more than a little over that is read', async t => {
  process.env.ENCRYPTION_KEY = 'cd'.repeat(32);
  const writes = backend(t, { fixture: true, worker: 'ready' });
  const most = 5 * 1024 * 1024;
  const file = (size: number) => frame(withFiles([{ ...notes, size }]), [Buffer.alloc(size, 'a')]);
  assert.equal((await sent(file(most))).status, 200);
  assert.equal(writes.length, 1);
  assert.equal((await sent(file(most + 1))).status, 400);
  // Nothing says beforehand how long this one is.
  let read = 0;
  const endless = new ReadableStream({ pull(controller) { read += 65536; controller.enqueue(new Uint8Array(65536)); } });
  const refused = await decide(new Request(url + '/approval', { method: 'PATCH', body: endless, duplex: 'half',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/vnd.mcpemails.edit' } } as RequestInit));
  assert.equal(refused.status, 413);
  assert.equal(refused.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.ok(read > most && read < most + 1024 * 1024, String(read));
  // This one says so itself, and nothing of it is read.
  assert.equal((await sent(file(10), { 'Content-Length': String(most * 2) })).status, 413);
  assert.equal(writes.length, 1);
});

const device = { workspaceId: workspace, installationId: session, token: 'ab'.repeat(32), platform: 'ios' };

test('device registration rotates by installation ID, encrypts the token and never accepts client identity', async t => {
  const writes = backend(t, { fixture: true });
  Object.assign(process.env, {
    MOBILE_APNS_KEY: 'test', MOBILE_APNS_KEY_ID: 'test', MOBILE_APNS_TEAM_ID: 'test',
    ENCRYPTION_KEY: 'cd'.repeat(32),
  });
  assert.equal((await register(request({ ...device, userId }))).status, 400);
  assert.equal((await register(request({ ...device, token: 'x'.repeat(64) }))).status, 400);
  assert.equal((await register(request({ ...device, platform: 'web' }))).status, 400);
  assert.equal((await register(request({ ...device, workspaceId: session }))).status, 409);
  const response = await register(request(device));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.deepEqual(await response.json(), { user: { id: userId }, workspaceId: workspace, ready: true });
  assert.equal((await unregister(request(device))).status, 200);
  assert.deepEqual(writes.map(w => w.p_operation), ['register', 'remove']);
  const saved = writes[0].p_data as Record<string, string>;
  assert.equal(decryptToken(saved.ciphertext), device.token);
  assert.ok(!JSON.stringify(writes).includes(device.token));
  assert.equal(saved.workspace, workspace);
  assert.deepEqual(writes[1].p_data, { user: userId, session, installation: device.installationId });
  assert.ok(!('capabilities' in saved), 'build 11');
  assert.equal((await register(request({ ...device, capabilities: 'badge' }))).status, 400);
  assert.equal((await register(request({ ...device, capabilities: ['badge'], userId }))).status, 400);
  assert.equal((await register(request({ ...device, capabilities: ['later', 'badge', 'expiring'] }))).status, 200);
  assert.deepEqual((writes.at(-1)!.p_data as { capabilities: string[] }).capabilities, ['expiring', 'badge']);
});

const phoneKey = randomBytes(32).toString('base64url');
test('a phone that shows the subject registers a key of its own, which is stored sealed and never sent back', async t => {
  const writes = backend(t);
  Object.assign(process.env, { MOBILE_APNS_KEY: 'test', MOBILE_APNS_TEAM_ID: 'test', MOBILE_APNS_KEY_ID: 'test' });
  t.after(() => { delete process.env.MOBILE_APNS_KEY; });
  const asks = { ...device, capabilities: ['badge', 'preview', 'widget'], previewKey: phoneKey };
  const response = await register(request(asks));
  assert.deepEqual([response.status, await response.json()], [200, { user: { id: userId }, workspaceId: workspace, ready: true }]);
  const saved = writes[0].p_data as Record<string, unknown>;
  assert.deepEqual(saved.capabilities, ['badge', 'preview', 'widget']);
  assert.equal(decryptToken(String(saved.previewKey)), phoneKey);
  assert.ok(!JSON.stringify(writes).includes(phoneKey));
  // Turned off again: the database clears a key that a registration does not name.
  assert.equal((await register(request({ ...device, capabilities: ['badge', 'widget'] }))).status, 200);
  assert.ok(!('previewKey' in (writes[1].p_data as object)));

  const wrong: unknown[] = [{ ...device, capabilities: ['preview'] }, { ...device, previewKey: phoneKey }, { ...asks, capabilities: ['badge'] }, { ...asks, extra: 1 },
    ...['', phoneKey.slice(1), phoneKey + 'A', phoneKey + '=', phoneKey.slice(1) + '+', phoneKey.slice(0, -1) + 'B', null, 1, [phoneKey]]
      .map(previewKey => ({ ...asks, previewKey }))];
  for (const body of wrong) assert.equal((await register(request(body))).status, 400, JSON.stringify(body));
  assert.equal(writes.length, 2);
});

test('missing provider does not persist tokens or misreport readiness', async t => {
  const writes = backend(t);
  delete process.env.MOBILE_FCM_KEY;
  const response = await register(request({ ...device, platform: 'android' }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { user: { id: userId }, workspaceId: workspace, ready: false });
  assert.deepEqual(writes, []);
});

test('revoked sessions cannot register or remove devices', async t => {
  const writes = backend(t, { revoked: true });
  assert.equal((await register(request(device))).status, 401);
  assert.equal((await unregister(request(device))).status, 401);
  assert.deepEqual(writes, []);
});

test('push payload allowlists opaque revision identity and no mail fields', () => {
  const ref = { userId, workspaceId: workspace, id: session, revision: '2', createdAt: new Date().toISOString() };
  const row = { ...ref, subject: 'private', token: 'secret' };
  const data = payloads(row);
  assert.deepEqual(data.ios.review, ref);
  assert.deepEqual(JSON.parse(data.android.data.review), ref);
  assert.equal(data.ios.aps.category, 'MCP_APPROVAL_REVIEW_V1');
  assert.deepEqual(data.ios.aps.alert, { title: 'MCPEmails', 'loc-key': 'An approval is ready for review.' });
  assert.deepEqual(iosAlert('test'), { title: 'MCPEmails', 'loc-key': 'Your test notification arrived.' });
  assert.ok(!JSON.stringify(data).includes('private'));
  assert.equal(data.collapse, payloads(ref).collapse);
  assert.notEqual(data.collapse, payloads({ ...ref, revision: '3' }).collapse);
});

test('direct staging rejects mixed Firebase credentials before registration or claiming jobs', async t => {
  const writes = backend(t, { worker: 'ready' });
  delete process.env.MOBILE_APNS_KEY;
  for (const [project, email] of [
    ['other', 'test@mcpemails-staging.iam.gserviceaccount.com'],
    ['mcpemails-staging', 'test@other.iam.gserviceaccount.com'],
  ]) {
    Object.assign(process.env, { MOBILE_FCM_KEY: 'test', MOBILE_FCM_PROJECT_ID: project, MOBILE_FCM_EMAIL: email });
    const response = await register(request({ ...device, platform: 'android' }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).ready, false);
    await drain();
    assert.deepEqual(writes, []);
  }
});

for (const worker of ['ready', 'edited', 'quiet'] as const) {
  test('durable worker verifies the current revision before FCM dispatch: ' + worker, async t => {
    const writes = backend(t, { fixture: true, worker: worker === 'quiet' ? 'ready' : worker, quiet: worker === 'quiet' });
    Object.assign(process.env, {
      MOBILE_FCM_EMAIL: 'test@mcpemails-staging.iam.gserviceaccount.com', MOBILE_FCM_PROJECT_ID: 'mcpemails-staging',
      ENCRYPTION_KEY: 'cd'.repeat(32),
      MOBILE_FCM_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
    });
    await drain();
    assert.deepEqual(writes.map(w => w.p_operation ?? 'provider'), worker === 'ready'
      ? ['claim', 'verify', 'provider', 'finish', 'claim'] : ['claim', 'finish', 'claim']);
    assert.ok(!JSON.stringify(writes).includes('Private message'));
  });
}

const held = { id: session, createdAt: notification.createdAt, revision: 1, mailbox: mailboxId };
const pushKeys = () => Object.assign(process.env, {
  MOBILE_FCM_EMAIL: 'test@mcpemails-staging.iam.gserviceaccount.com', MOBILE_FCM_PROJECT_ID: 'mcpemails-staging',
  ENCRYPTION_KEY: 'cd'.repeat(32),
  MOBILE_FCM_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
type Sent = { fcm?: { data: Record<string, string> }; p_operation?: string; p_data?: Record<string, unknown> };
async function work(t: TestContext, opts: Parameters<typeof backend>[1]) {
  pushKeys();
  const writes = backend(t, { fixture: true, worker: 'ready', ...opts }) as Sent[];
  await drain();
  return { steps: writes.map(w => w.p_operation ?? 'provider').filter(step => step !== 'claim'),
    data: writes.find(w => w.fcm)?.fcm?.data, writes };
}

test('an approval push carries the Attention count only for a phone that shows one', async t => {
  assert.equal((await work(t, { approvalBadge: true })).data?.badge, '1');
  t.mock.restoreAll();
  assert.equal((await work(t, { approvalBadge: false })).data?.badge, undefined);
});

test('a reminder opens the first request still pending and counts only those', async t => {
  const one = await work(t, { notice: { kind: 'expiring', approvals: [{ ...held, revision: 9 }, held] } });
  assert.deepEqual(one.steps, ['verify', 'provider', 'finish']);
  assert.deepEqual(JSON.parse(one.data!.review), { ...notification });
  assert.equal(one.data!.expiring, '1');
  assert.equal(one.data!.badge, '1');
  assert.doesNotMatch(JSON.stringify(one.writes), /Private message|Secret/);
  t.mock.restoreAll();
  const two = await work(t, { notice: { kind: 'expiring', approvals: [held, held] } });
  assert.equal(two.data!.expiring, '2');
});

test('a reminder is dropped when everything was decided, access was lost or the final check fails', async t => {
  const notice = { kind: 'expiring', approvals: [held] };
  assert.deepEqual((await work(t, { notice: { ...notice, approvals: [{ ...held, revision: 9 }] } })).steps, ['finish']);
  t.mock.restoreAll();
  assert.deepEqual((await work(t, { notice, fixture: false, role: 'viewer' })).steps, ['finish']);
  t.mock.restoreAll();
  assert.deepEqual((await work(t, { notice, released: false })).steps, ['verify', 'finish']);
  t.mock.restoreAll();
  // The first of two went at the last moment: keep the lease and retry the rest.
  assert.deepEqual((await work(t, { notice: { ...notice, approvals: [held, held] }, released: false })).steps, ['verify']);
  t.mock.restoreAll();
  assert.deepEqual((await work(t, { notice: { ...notice, workspaceId: session } })).steps, ['finish']);
});

test('a connection notice goes out only while the mailbox still needs reconnecting', async t => {
  const notice = { kind: 'connection', mailbox: mailboxId, ttl: 600 };
  for (const broken of [{ offline: true }, { refused: true }]) {
    const { steps, data } = await work(t, { notice, ...broken });
    assert.deepEqual(steps, ['verify', 'provider', 'finish']);
    assert.deepEqual(data, { notice: JSON.stringify({ kind: 'connection', userId, workspaceId: workspace, mailboxId }) });
    t.mock.restoreAll();
  }
  assert.deepEqual((await work(t, { notice })).steps, ['finish'], 'healthy again');
  t.mock.restoreAll();
  assert.deepEqual((await work(t, { notice: { ...notice, mailbox: session }, offline: true })).steps, ['finish'], 'not visible');
  t.mock.restoreAll();
  assert.deepEqual((await work(t, { notice: { ...notice, kind: 'later' }, offline: true })).steps, ['finish'], 'unknown kind');
});

test('iOS payloads: localized reminder, notice and count, all without mail content', () => {
  const alone = payloads(notification).ios;
  assert.ok(!('badge' in alone.aps) && !('expiring' in alone));
  const { ios, android } = payloads(notification, undefined, { badge: 3, expiring: 2 });
  assert.deepEqual(ios.aps.alert, { title: 'MCPEmails', 'loc-key': '%@ approvals expire soon.', 'loc-args': ['2'] });
  assert.equal(ios.aps.badge, 3);
  assert.deepEqual(ios.review, notification);
  assert.equal(android.data.badge, '3');
  assert.deepEqual(payloads(notification, undefined, { expiring: 1 }).ios.aps.alert, { title: 'MCPEmails', 'loc-key': 'An approval expires soon.' });
  const row = { kind: 'connection' as const, userId, workspaceId: workspace, mailboxId, email: 'secret@example.invalid' };
  const notice = noticePayloads(row, 'job');
  assert.doesNotMatch(JSON.stringify(notice), /secret/);
  const last = noticePayloads(row, 'job', undefined, undefined, 600);
  assert.deepEqual([last.ttl, last.android.android.ttl], [600, '600s'], 'a provider never holds it past its end');
  assert.notEqual(notice.ios.aps.category, 'MCP_APPROVAL_REVIEW_V1');
});

// What the worker hands to Apple.
type Pushed = { aps: Record<string, unknown>; review?: typeof notification; preview?: string };
async function apple(t: TestContext, opts: Parameters<typeof backend>[1]) {
  Object.assign(process.env, { MOBILE_APNS_TEAM_ID: 'test', MOBILE_APNS_KEY_ID: 'test',
    MOBILE_APNS_KEY: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  const sent: { headers: Record<string, string>; text: string }[] = [];
  t.mock.method(http2, 'connect', () => ({ on() {}, destroy() {},
    request(headers: Record<string, string>) {
      return { on(event: string, respond: (headers: object) => void) {
        if (event === 'response') queueMicrotask(() => respond({ ':status': 200 }));
      }, end(text: string) { sent.push({ headers, text }); } };
    } }));
  const done = await work(t, opts);
  delete process.env.MOBILE_APNS_KEY;
  t.mock.restoreAll();
  assert.equal(sent.length, 1);
  return { ...done, ...sent[0], body: JSON.parse(sent[0].text) as Pushed };
}

test('a silent count reaches iOS alone, at low priority and with nothing to show', async t => {
  const { steps, body, headers } = await apple(t, { notice: { kind: 'badge', platform: 'ios' } });
  assert.deepEqual(steps, ['verify', 'finish']);
  assert.deepEqual(body, { aps: { badge: 1 } });
  assert.equal(headers['apns-priority'], '5');
  assert.deepEqual((await work(t, { notice: { kind: 'badge' } })).steps, ['verify', 'finish']);
});

// As the phone does it. Throws for another key, another request or a changed byte.
function open(preview: string, { workspaceId, id, revision } = notification, key = phoneKey) {
  assert.match(preview, /^[A-Za-z0-9_-]+$/);
  const bytes = Buffer.from(preview, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(workspaceId + '.' + id + '.' + revision, 'utf8'));
  decipher.setAuthTag(bytes.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8'));
}

test('the subject reaches only a phone that asked for it, sealed for that phone and that version', async t => {
  const asks = { preview: true, platform: 'ios' };
  const { body, text, writes } = await apple(t, { job: asks, previewKey: phoneKey, approvalBadge: true });
  const { aps, preview, ...rest } = body;
  assert.deepEqual(rest, { review: notification });
  assert.deepEqual(aps, { alert: { title: 'MCPEmails', 'loc-key': 'An approval is ready for review.' }, sound: 'default',
    category: 'MCP_APPROVAL_REVIEW_V1', badge: 1, 'mutable-content': 1 });
  assert.deepEqual(open(preview!), { s: 'Secret', t: 'a@fixture.invalid', n: 0 });
  for (const other of [{ id: mailboxId }, { workspaceId: session }, { revision: '2' }]) assert.throws(() => open(preview!, { ...notification, ...other }));
  assert.throws(() => open(preview!, notification, randomBytes(32).toString('base64url')));
  assert.doesNotMatch(text + JSON.stringify(writes), /Secret|a@fixture|Private message/);
  assert.ok(!(text + JSON.stringify(writes)).includes(phoneKey));

  // The assistant, on the other platform.
  const { data } = await work(t, { job: { preview: true }, previewKey: phoneKey, automation: true, fixture: false });
  t.mock.restoreAll();
  assert.deepEqual(Object.keys(data!), ['review', 'preview']);
  assert.deepEqual(open(data!.preview), { s: 'Secret', t: 'a@fixture.invalid', n: 0, a: 'Receipts' });

  // One that did not ask is not even looked up.
  const plain = await work(t, { previewKey: phoneKey });
  t.mock.restoreAll();
  assert.deepEqual(Object.keys(plain.data!), ['review']);
  assert.ok(!plain.writes.some(write => write.p_data?.withPreview));
});

test('a preview that cannot be made never holds up the alert, and nothing is logged', async t => {
  // A key that is damaged, and none: removed since the claim, or a mailbox whose details are private.
  for (const previewKey of ['damaged', undefined]) {
    const logged = (['log', 'info', 'warn', 'error'] as const).map(level => t.mock.method(console, level, () => {}));
    const { body, steps } = await apple(t, { job: { preview: true, platform: 'ios' }, previewKey });
    assert.deepEqual(steps, ['verify', 'finish']);
    assert.deepEqual(body, { aps: { alert: { title: 'MCPEmails', 'loc-key': 'An approval is ready for review.' }, sound: 'default',
      category: 'MCP_APPROVAL_REVIEW_V1' }, review: notification });
    assert.ok(logged.every(level => !level.mock.callCount()));
  }
});

test('a reminder says a subject only when it is about one request', async t => {
  const notice = { kind: 'expiring', approvals: [held], preview: true };
  const one = await work(t, { notice, previewKey: phoneKey });
  t.mock.restoreAll();
  assert.equal(one.data!.expiring, '1');
  assert.deepEqual(open(one.data!.preview), { s: 'Secret', t: 'a@fixture.invalid', n: 0 });
  // Several were due, and one is left.
  const left = await work(t, { notice: { ...notice, approvals: [{ ...held, revision: 9 }, held] }, previewKey: phoneKey });
  t.mock.restoreAll();
  assert.ok(left.data!.preview);
  const two = await work(t, { notice: { ...notice, approvals: [held, held] }, previewKey: phoneKey });
  t.mock.restoreAll();
  assert.deepEqual([two.data!.expiring, two.data!.preview], ['2', undefined]);
  assert.ok(!two.writes.some(write => write.p_data?.withPreview));
});

test('the longest subject, recipient and assistant fit in a push, cut between characters', () => {
  process.env.ENCRYPTION_KEY = 'cd'.repeat(32);
  const lone = '\ud83d';
  for (const character of ['漢', '😀', '👩‍👩‍👧‍👦', '"', lone]) {
    const long = character.repeat(1000);
    const recipients = Array(50).fill(long);
    const preview = sealPreview(encryptToken(phoneKey), notification,
      { subject: long, to: recipients.slice(0, 20), cc: recipients.slice(20, 40), bcc: recipients.slice(40), sendAt: '2026-12-16T16:20:07.975Z' }, long.slice(0, 60))!;
    const { ios, android } = payloads(notification, undefined, { badge: 999, expiring: 1, preview, widget: true });
    for (const payload of [ios, android]) assert.ok(Buffer.byteLength(JSON.stringify(payload)) < 3800, character);
    const { s, t, n, at } = open(preview);
    assert.deepEqual([n, at], [49, '2026-12-16T16:20:07.975Z']);
    for (const [value, max] of [[s, 180], [t, 120]] as const) {
      assert.ok(value.length <= max && value.length > max - character.length, character);
      assert.equal(value.toWellFormed(), character.toWellFormed().repeat(value.length / character.length));
    }
  }
  // Everything there is, and nothing that is not known.
  const small = { subject: 'Hello', to: ['a@example.com', 'b@example.com'], cc: ['c@example.com'], bcc: ['d@example.com'], sendAt: null };
  assert.deepEqual(open(sealPreview(encryptToken(phoneKey), notification, small)!), { s: 'Hello', t: 'a@example.com', n: 3 });
  // One line, without the half of an emoji that an iPhone refuses to read.
  assert.equal(open(sealPreview(encryptToken(phoneKey), notification, { ...small, subject: 'Hello\u2028To: b@example.com \ud83d' })!).s, 'Hello To: b@example.com \ufffd');
});

// The app's own tests open this very value (apps/mobile/tests/NotifyServiceTests.swift).
const example = 'ICEiIyQlJicoKSorqRjVUla6U2BsEyutpDiSlqJpo__z7wGLHtRAMD2oZCsU4ItlzkBNu3mNAvd2anClwAbO4LgGH03sA10nbvFmvK1CqCm6tYTiqVDLFYtvD0zkpR42j6-2JvV_8hAqLLDsMmR0dLW6Pc8VX3aPg_Z8ZUmxdhOf';
test('what is sealed here has the form that the phone opens', () => {
  process.env.ENCRYPTION_KEY = 'cd'.repeat(32);
  const key = Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString('base64url');
  const ref = { ...notification, workspaceId: '22222222-2222-4222-8222-222222222222', id: '33333333-3333-4333-8333-333333333333', revision: '2' };
  const draft = { subject: 'Invoice for October', to: ['anna@example.com', 'b@example.com'], cc: ['c@example.com'], bcc: [], sendAt: '2026-12-28T08:00:00.000Z' };
  const sealed = sealPreview(encryptToken(key), ref, draft, 'Claude')!;
  assert.deepEqual(open(sealed, ref, key), open(example, ref, key));
  assert.equal(sealed.length, example.length);
});

// Every push there is, as the worker is told to send it, and what builds 11 and 14 get.
const reviewText = `{"userId":"${userId}","workspaceId":"${workspace}","id":"${session}","createdAt":"2026-12-16T16:20:07.975521+00:00","revision":"1"}`;
const connectionText = `{"kind":"connection","userId":"${userId}","workspaceId":"${workspace}","mailboxId":"${mailboxId}"}`;
const alerted = (words: string, rest: string, category = 'MCP_APPROVAL_REVIEW_V1') =>
  `{"aps":{"alert":{"title":"MCPEmails",${words}},"sound":"default","category":"${category}"${rest}}`;
const collapse = createHash('sha256').update(reviewText).digest('hex');
const android = (data: object, ttl = '60s', key = collapse) => JSON.stringify({ token: 'device', data,
  android: { priority: 'high', ttl, collapse_key: key, restricted_package_name: 'com.mcpemails.mobile.dev' } });
const pushes: { opts: Parameters<typeof backend>[1]; ios: string; fcm?: string }[] = [
  { opts: { approvalBadge: false }, ios: alerted('"loc-key":"An approval is ready for review."', `},"review":${reviewText}`), fcm: android({ review: reviewText }) },
  { opts: { approvalBadge: true }, ios: alerted('"loc-key":"An approval is ready for review."', `,"badge":1},"review":${reviewText}`), fcm: android({ review: reviewText, badge: '1' }) },
  { opts: { notice: { kind: 'expiring', approvals: [held] } }, fcm: android({ review: reviewText, expiring: '1', badge: '1' }),
    ios: alerted('"loc-key":"An approval expires soon."', `,"badge":1},"review":${reviewText},"expiring":"1"`) },
  { opts: { notice: { kind: 'expiring', approvals: [held, held] } }, fcm: android({ review: reviewText, expiring: '2', badge: '1' }),
    ios: alerted('"loc-key":"%@ approvals expire soon.","loc-args":["2"]', `,"badge":1},"review":${reviewText},"expiring":"2"`) },
  { opts: { notice: { kind: 'connection', mailbox: mailboxId }, offline: true }, fcm: android({ notice: connectionText }, '3600s', 'notice'),
    ios: alerted('"loc-key":"A mailbox needs to be reconnected."', `,"badge":1},"notice":${connectionText}`, 'MCP_NOTICE_V1') },
  { opts: { notice: { kind: 'badge' } }, ios: '{"aps":{"badge":1}}' },
];
const claimed = (opts: Parameters<typeof backend>[1] = {}, flags: object) =>
  ({ ...opts, ...(opts.notice ? { notice: { ...opts.notice, ...flags } } : { job: { ...flags } }) });

test('a phone that asks for neither the subject nor the widget gets byte for byte what it got before', async t => {
  // A claim from a database before 20261226170000 says nothing about them.
  for (const flags of [{}, { preview: false, widget: false }]) for (const { opts, ios, fcm } of pushes) {
    const sent = await apple(t, claimed(opts, { ...flags, platform: 'ios' }));
    assert.equal(sent.text, ios);
    assert.deepEqual([sent.headers['apns-push-type'], sent.headers['apns-priority']], ['alert', ios === '{"aps":{"badge":1}}' ? '5' : '10']);
    const { writes } = await work(t, claimed(opts, flags));
    t.mock.restoreAll();
    assert.equal(JSON.stringify(writes.find(write => write.fcm)?.fcm), fcm);
  }
});

test('an iPhone with the widget may keep every count, and sees the same words', async t => {
  for (const { opts, ios } of pushes) {
    const before = JSON.parse(ios) as Pushed;
    const { body, headers } = await apple(t, claimed(opts, { platform: 'ios', widget: true }));
    const more = !before.aps.alert ? { 'content-available': 1 } : 'badge' in before.aps ? { 'mutable-content': 1 } : {};
    assert.deepEqual(body, { ...before, aps: { ...before.aps, ...more } });
    // A push with a count is never a `background` one to Apple.
    assert.deepEqual([headers['apns-push-type'], headers['apns-priority']], ['alert', before.aps.alert ? '10' : '5']);
  }
});

const createdAt = '2026-12-16T00:00:00Z';
const activityKey = { id: session, mailboxId, createdAt, version: createdAt };
const failure = {
  id: session, workspace_id: workspace, inbox_id: mailboxId, created_by: userId,
  status: 'error', payload: {}, payload_encrypted: true, created_at: createdAt, updated_at: createdAt,
  send_at: createdAt, retry_after: null, sent_at: null, error_detail: 'sensitive provider failure',
};

test('fixture retry, reschedule and cancel stay outside the dispatch queue and reject stale state', async t => {
  const scheduled = { ...failure };
  const writes = backend(t, { fixture: true, scheduled });
  const read = await GET(request());
  const text = await read.text();
  assert.equal(text.includes(failure.error_detail), false);
  assert.equal(JSON.parse(text).activity[0].canRetry, true);
  const retry = { ...activityKey, action: 'retry' };
  assert.equal((await PATCH(request({ ...retry, workspaceId: workspace }))).status, 400);
  const response = await PATCH(request(retry));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).activity[0].status, 'scheduled');
  assert.equal((await PATCH(request(retry))).status, 409);
  const key = () => ({ ...activityKey, version: scheduled.updated_at });
  assert.equal((await PATCH(request({ ...key(), action: 'reschedule', sendAt: '2000-01-01T00:00:00.000Z' }))).status, 400);
  const sendAt = new Date(Date.now() + 3600000).toISOString();
  assert.equal((await PATCH(request({ ...key(), action: 'reschedule', sendAt }))).status, 200);
  assert.equal(scheduled.send_at, sendAt);
  const cancel = await PATCH(request({ ...key(), action: 'cancel' }));
  assert.equal((await cancel.json()).activity[0].status, 'cancelled');
  assert.equal(writes.length, 3);
  assert.ok(writes.every(w => w.status === 'cancelled' && !('payload' in w)));
});

test('unknown provider outcomes and stale incarnations cannot be requeued', async t => {
  const scheduled = { ...failure };
  const writes = backend(t, { scheduled });
  assert.equal((await PATCH(request({ ...activityKey, action: 'retry' }))).status, 409);
  scheduled.error_detail = 'refused before transmission';
  assert.equal((await PATCH(request({ ...activityKey, createdAt: '2025-01-01', action: 'retry' }))).status, 409);
  assert.equal(writes.length, 0);
  assert.equal((await PATCH(request({ ...activityKey, action: 'retry' }))).status, 200);
  assert.equal(scheduled.status, 'pending');
});

test('viewers cannot change a schedule or reconnect', async t => {
  const writes = backend(t, { role: 'viewer', scheduled: { ...failure } });
  assert.equal((await PATCH(request({ ...activityKey, action: 'cancel' }))).status, 403);
  assert.equal((await PATCH(request({ action: 'reconnect', mailboxId, version: createdAt }))).status, 403);
  assert.equal(writes.length, 0);
});

test('fixture reconnect only updates connection status and clears error', async t => {
  const writes = backend(t, { fixture: true, offline: true });
  assert.equal((await PATCH(request({ action: 'reconnect', mailboxId, version: createdAt }))).status, 200);
  assert.deepEqual(Object.keys(writes[0]).sort(), ['last_error', 'status', 'updated_at']);
  assert.equal(writes[0].status, 'active');
});

test('a desktop schedule change invalidates the stream without exposing content', async t => {
  const scheduled = { ...failure };
  backend(t, { scheduled });
  const context = await mobileContext(request());
  const before = await approvalVersion(context);
  scheduled.status = 'cancelled';
  assert.notEqual(await approvalVersion(context), before);
});

test('ordinary reconnect cannot mark an inbox active without provider authorization', async t => {
  const writes = backend(t, { offline: true });
  assert.equal((await PATCH(request({ action: 'reconnect', mailboxId, version: createdAt }))).status, 403);
  assert.deepEqual(writes, []);
});

test('private delivery details are hidden even if stale visibility still includes the inbox', async t => {
  backend(t, { scheduled: { ...failure }, otherOwner: true });
  assert.deepEqual((await (await GET(request())).json()).activity, []);
});

test('a file is sent as it is to an app that asks for that, and as JSON to the ones in the stores', async t => {
  backend(t, { scheduled: { ...failure, payload_encrypted: false, payload: { subject: 'Plan', to: ['a@example.org'],
    attachments: [{ filename: 'a.pdf', mime_type: 'application/pdf', data: 'AP+ACg==' }] } } });
  const ask = (accept: string, body: object) => attachment(new Request(url + '/attachment', { method: 'POST', body: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: accept } }));
  const wanted = { id: session, mailboxId, createdAt, kind: 'send', position: 0, name: 'a.pdf' };
  const response = await ask('application/octet-stream', wanted);
  assert.deepEqual([response.status, response.headers.get('content-type'), response.headers.get('content-length')], [200, 'application/octet-stream', '4']);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from([0, 255, 128, 10]));
  assert.deepEqual(await (await ask('*/*', wanted)).json(), { name: 'a.pdf', mime: 'application/pdf', base64: 'AP+ACg==' });
  const refused = await ask('application/octet-stream', { ...wanted, position: 1 });
  assert.deepEqual([refused.status, refused.headers.get('content-type')], [404, 'application/json']);
});

test('a member with company mailbox visibility can read but cannot retry or cancel', async t => {
  const writes = backend(t, { company: true, role: 'member', scheduled: { ...failure, error_detail: 'refused before transmission' } });
  const item = (await (await GET(request())).json()).activity[0];
  assert.equal(item.canManage, false);
  assert.equal(item.canRetry, false);
  assert.equal((await PATCH(request({ ...activityKey, action: 'retry' }))).status, 403);
  assert.equal((await PATCH(request({ ...activityKey, action: 'cancel' }))).status, 403);
  assert.deepEqual(writes, []);
});

test('platform rollout and rollback leave the v1 policy and notification preferences untouched', async t => {
  const writes = backend(t);
  const { SENDING_RULE_IOS: ios, SENDING_RULE_ANDROID: android } = process.env;
  try {
    process.env.SENDING_RULE_IOS = workspace;
    process.env.SENDING_RULE_ANDROID = '';
    const { sendingRuleV2, ...before } = await (await GET(request())).json();
    assert.deepEqual(sendingRuleV2, { ios: true, android: false });
    delete process.env.SENDING_RULE_IOS;
    const after = await (await GET(request())).json();
    assert.deepEqual(after, before);
    assert.deepEqual(writes, []);
  } finally {
    if (ios === undefined) delete process.env.SENDING_RULE_IOS;
    else process.env.SENDING_RULE_IOS = ios;
    if (android === undefined) delete process.env.SENDING_RULE_ANDROID;
    else process.env.SENDING_RULE_ANDROID = android;
  }
});

test('managed device registration and queue wake require explicit Stockholm staging and fresh HMAC', async t => {
  managed(t);
  const writes = backend(t, { managed: true, worker: 'edited' });
  const secret = 's'.repeat(64);
  const inputs = {
    MOBILE_APNS_KEY: 'test', MOBILE_APNS_KEY_ID: 'test', MOBILE_APNS_TEAM_ID: 'test',
    MOBILE_MANAGED_PUSH: 'enabled', MOBILE_PUSH_WAKE_SECRET: secret,
    MOBILE_FCM_PROJECT_ID: 'mcpemails-staging', MOBILE_FCM_EMAIL: 'test@mcpemails-staging.iam.gserviceaccount.com',
    MOBILE_FCM_KEY: 'test', ENCRYPTION_KEY: 'cd'.repeat(32),
  };
  const previous = { ...process.env };
  t.after(() => {
    for (const key of Object.keys(inputs)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  Object.assign(process.env, inputs);
  const call = (offset = 0, signingKey = secret) => {
    const timestamp = String(Math.floor(Date.now() / 1000) + offset);
    return wake(new Request(origin + '/api/internal/mobile-push', {
      method: 'POST', headers: {
        'x-mobile-time': timestamp,
        'x-mobile-signature': createHmac('sha256', signingKey).update('mobile-push:' + timestamp).digest('hex'),
      },
    }));
  };
  assert.equal((await call(-121)).status, 401);
  assert.equal((await call(121)).status, 401);
  assert.equal((await call(0, 'wrong')).status, 401);
  process.env.VERCEL_REGION = 'fra1';
  assert.equal((await call()).status, 404);
  assert.equal((await register(request(device))).status, 404);
  process.env.VERCEL_REGION = 'arn1';
  assert.equal(writes.length, 0);
  const response = await register(request(device));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ready, true);
  assert.equal((await unregister(request(device))).status, 200);
  assert.equal((await call()).status, 204);
  assert.deepEqual(writes.map(w => w.p_operation), ['register','remove','claim','finish','claim']);
  assert.ok(!JSON.stringify(writes).includes(device.token));
  process.env.MOBILE_FCM_PROJECT_ID = 'other';
  const android = await register(request({ ...device, platform: 'android' }));
  assert.equal((await android.json()).ready, false);
  process.env.MOBILE_PUSH_WAKE_SECRET = '';
  assert.equal((await call()).status, 404);
});

test('a single verified Apple relay can sign in on managed staging without authorizing mail to it', async t => {
  managed(t);
  const old = process.env.STAGING_APPLE_RELAY_SHA256;
  t.after(() => {
    if (old === undefined) delete process.env.STAGING_APPLE_RELAY_SHA256;
    else process.env.STAGING_APPLE_RELAY_SHA256 = old;
  });
  const email = 'one-sample@privaterelay.appleid.com';
  const claims = { email, email_verified: true, sub: 'apple-id' };
  const identity = { id: 'apple-id', identity_id: 'identity', user_id: userId, provider: 'apple', identity_data: claims };
  const user = { id: userId, email, email_confirmed_at: '2026-01-01', app_metadata: { provider: 'apple' }, identities: [identity] };
  const writes = backend(t, { managed: true, authUser: user });
  delete process.env.STAGING_APPLE_RELAY_SHA256;
  assert.equal((await GET(request())).status, 403);
  const pin = (address: string) => createHash('sha256').update(address).digest('hex');
  process.env.STAGING_APPLE_RELAY_SHA256 = pin(email);
  assert.equal((await GET(request())).status, 200);
  assert.equal(isAllowlistedAddress(email, recipientAllowlist()), false);
  assert.equal(writes.length, 0);
  for (const patch of [
    { email: 'other@privaterelay.appleid.com' }, { email_confirmed_at: undefined }, { is_anonymous: true },
    { app_metadata: {}, user_metadata: { provider: 'apple' } }, { identities: [] },
    { identities: [{ ...identity, provider: 'google' }] }, { identities: [{ ...identity, user_id: session }] },
    { identities: [{ ...identity, identity_data: { ...claims, email_verified: false } }] },
    { identities: [{ ...identity, identity_data: { ...claims, email: 'other@privaterelay.appleid.com' } }] },
  ]) assert.throws(() => admit({ ...user, ...patch }));
  for (const address of ['a@private.icloud.com', 'a@privaterelay.appleid.com.invalid', 'a@example.com']) {
    process.env.STAGING_APPLE_RELAY_SHA256 = pin(address);
    const profile = { ...user, email: address, identities: [{ ...identity, identity_data: { ...claims, email: address } }] };
    if (address === 'a@private.icloud.com') assert.equal(admit(profile), false);
    else assert.throws(() => admit(profile));
  }
  process.env.STAGING_APPLE_RELAY_SHA256 = pin(email);
  process.env.VERCEL_REGION = 'outside';
  assert.throws(() => admit(user));
  delete process.env.STAGING_APPLE_RELAY_SHA256;
  assert.equal((await GET(request())).status, 404);
});

const productionAuth = 'https://swvaxorwumispmjaaszb.supabase.co';
const productionOrigin = 'https://mcpemails.com';

test('production requires all deployment pins and isolated credentials before dispatch', async t => {
  const before = { ...process.env };
  t.after(() => {
    for (const key in process.env) if (!(key in before)) delete process.env[key];
    Object.assign(process.env, before);
  });
  const pins = {
    APP_ENV: 'production', NEXT_PUBLIC_APP_ENV: 'production', NEXT_PUBLIC_APP_URL: productionOrigin,
    NEXT_PUBLIC_SUPABASE_URL: productionAuth, SUPABASE_URL: productionAuth, EU_DIRECT_STAGING: '0',
    VERCEL: '1', VERCEL_ENV: 'production', VERCEL_REGION: 'arn1', MOBILE_PRODUCTION_API: 'enabled',
  };
  Object.assign(process.env, pins, {
    MOBILE_MANAGED_PUSH: 'enabled', MOBILE_PUSH_WAKE_SECRET: 'a'.repeat(64),
    MOBILE_APNS_TEAM_ID: 'test', MOBILE_APNS_KEY_ID: 'test', MOBILE_APNS_KEY: 'test',
    MOBILE_FCM_KEY: 'test', MOBILE_FCM_PROJECT_ID: 'mcpemails-staging',
    MOBILE_FCM_EMAIL: 'test@mcpemails-staging.iam.gserviceaccount.com', ENCRYPTION_KEY: 'cd'.repeat(32),
  });
  const writes = backend(t, { production: true, worker: 'ready' });
  const api = productionOrigin + '/api/mobile/settings';
  for (const key of Object.keys(pins)) {
    process.env[key] = key === 'EU_DIRECT_STAGING' ? '1' : 'wrong';
    assert.equal((await GET(new Request(api))).status, 404, key);
    Object.assign(process.env, pins);
  }
  assert.equal((await GET(request())).status, 404);
  assert.equal((await GET(new Request(api))).status, 401);
  const home = await GET(new Request(api, { headers: request().headers }));
  assert.deepEqual([home.status, (await home.json()).attention[0].assistant], [200, 'Claude']);
  assert.throws(() => admit({ id: userId, email, app_metadata: { fixture: 'mobile-v1' } }));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const call = (secret: string) => wake(new Request(productionOrigin + '/api/internal/mobile-push', {
    method: 'POST', headers: {
      'x-mobile-time': timestamp,
      'x-mobile-signature': createHmac('sha256', secret).update('mobile-push:' + timestamp).digest('hex'),
    },
  }));
  assert.equal((await call('a'.repeat(64))).status, 404);
  process.env.MOBILE_PRODUCTION_PUSH = 'enabled';
  process.env.MOBILE_PRODUCTION_PUSH_WAKE_SECRET = 'invalid';
  assert.equal((await call('a'.repeat(64))).status, 404);
  const secret = 'b'.repeat(64);
  process.env.MOBILE_PRODUCTION_PUSH_WAKE_SECRET = secret;
  assert.equal((await call('a'.repeat(64))).status, 401);
  assert.equal(configured('ios'), false);
  assert.equal(configured('android'), false);
  Object.assign(process.env, {
    MOBILE_PRODUCTION_FCM_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
    MOBILE_PRODUCTION_FCM_PROJECT_ID: 'mcpemails-mobile-prod',
    MOBILE_PRODUCTION_FCM_EMAIL: 'test@mcpemails-staging.iam.gserviceaccount.com',
  });
  await drain();
  assert.equal(writes.length, 0);
  process.env.MOBILE_PRODUCTION_FCM_EMAIL = 'test@mcpemails-mobile-prod.iam.gserviceaccount.com';
  assert.equal((await call(secret)).status, 204);
  assert.deepEqual(writes.map(w => w.p_operation ?? 'provider'), ['claim','verify','provider','finish','claim']);
  const message = writes[2].fcm as { android: { restricted_package_name: string } };
  assert.equal(message.android.restricted_package_name, 'com.mcpemails.mobile');

  Object.assign(process.env, {
    MOBILE_PRODUCTION_APNS_TEAM_ID: 'test-team', MOBILE_PRODUCTION_APNS_KEY_ID: 'test-key',
    MOBILE_PRODUCTION_APNS_KEY: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  const routes: string[] = [];
  t.mock.method(http2, 'connect', (host: string) => ({
    on() {}, destroy() {},
    request(headers: Record<string, string>) {
      routes.push(host, headers['apns-topic']);
      return {
        on(event: string, respond: (headers: object) => void) {
          if (event === 'response') queueMicrotask(() => respond({ ':status': 200 }));
        },
        end() {},
      };
    },
  }));
  assert.equal(await deliver('ios', 'test', {
    userId, workspaceId: workspace, id: session, revision: '1', createdAt,
  }), 'sent');
  assert.deepEqual(routes, ['https://api.push.apple.com', 'com.mcpemails.mobile']);
});

test('status reads recover an archived approval and job by explicit marker alone, with no writes', async t => {
  const reads: URL[] = [];
  const scheduled = { ...failure, id: userId };
  const writes = backend(t, { archived: true, scheduled, reads });
  const key = { id: session, mailboxId, createdAt: notification.createdAt, kind: 'approval' };
  const lookup = (body: unknown) => statusLookup(new Request(url + '/status', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
  assert.equal((await statusLookup(new Request(url + '/status', { method: 'POST' }))).status, 401);
  assert.deepEqual((await (await GET(request())).json()).activity, []);
  assert.equal((await lookup({ ...key, action: 'retry' })).status, 400);
  assert.deepEqual((await (await lookup({ ...key, mailboxId: userId })).json()).activity, []);
  assert.deepEqual((await (await lookup({ ...key, createdAt })).json()).activity, []);
  const response = await lookup(key);
  assert.equal(response.status, 200);
  const { activity } = await response.json();
  assert.equal(activity.length, 2);
  const send = activity.find((row: { kind: string }) => row.kind === 'send');
  assert.equal(send.approvalId, session);
  assert.equal(send.approvalCreatedAt, key.createdAt);
  assert.equal(send.outcomeUnknown, true);
  assert.equal(send.canRetry, false);
  assert.ok(reads.some(u => u.searchParams.has('payload->>approval_id') &&
    u.searchParams.get('workspace_id') === 'eq.' + workspace && u.searchParams.get('inbox_id')?.includes(mailboxId)));
  scheduled.inbox_id = userId;
  assert.equal((await (await lookup(key)).json()).activity.length, 1);
  assert.deepEqual(writes, []);
});


test('device diagnostics constrain the target and separate dispatch from receipt', async t => {
  const writes = backend(t, { fixture: true, worker: 'ready' });
  Object.assign(process.env, {
    MOBILE_FCM_EMAIL: 'test@mcpemails-staging.iam.gserviceaccount.com', MOBILE_FCM_PROJECT_ID: 'mcpemails-staging',
    ENCRYPTION_KEY: 'cd'.repeat(32),
    MOBILE_FCM_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  const base = { installation: device.installationId, workspace, platform: 'android' };
  const hours = { ...base, action: 'set', mailbox: mailboxId, start: 1320, end: 420, zone: 'Europe/Oslo' };
  for (const change of [{ start: 420 }, { start: -1 }, { zone: 'invalid' }, { mailbox: session }])
    assert.equal((await register(request({ ...hours, ...change }))).status, 400);
  assert.equal((await register(request({ ...hours, workspace: session }))).status, 409);
  assert.equal((await register(request({ ...base, action: 'test', nonce: 'bad' }))).status, 400);
  assert.equal(writes.length, 0);
  assert.equal((await register(request(hours))).status, 200);
  const result = await register(request({ ...base, action: 'test', nonce: mailboxId, token: 'ignored' }));
  assert.deepEqual(await result.json(), { user: { id: userId }, workspaceId: workspace, requested: true });
  assert.deepEqual(writes.at(-1)?.fcm, { token: 'device', data: { test: mailboxId },
    android: { priority: 'high', ttl: '60s', restricted_package_name: 'com.mcpemails.mobile.dev' } });
});
