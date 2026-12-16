import test from 'node:test';
import assert from 'node:assert/strict';
import { POST as register, DELETE as unregister } from '../devices/route.ts';
import { generateKeyPairSync } from 'node:crypto';
import { drain } from '@/lib/mobile/push';
import { encryptToken, decryptToken } from '@/lib/crypto';
import { payloads } from '@/lib/mobile/providers';
import { GET } from './route.ts';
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

function request(body?: unknown) {
  return new Request(url, { method: body ? 'PATCH' : 'GET', body: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } });
}

// Exercise real Supabase clients against a deterministic in-memory backend.
// In EU staging both getUser and PostgREST must go through the private gateway.
function backend(t: { mock: typeof import('node:test').mock }, opts: {
  worker?: 'ready' | 'edited'; role?: string; revoked?: boolean; fixture?: boolean; isolated?: boolean; otherOwner?: boolean;
} = {}) {
  const writes: Record<string, unknown>[] = [];
  const createdAt = '2026-12-16T16:20:07.975521+00:00';
  const job = { job: 'job', lease: 'lease', revision: 1, id: session, userId, createdAt,
    platform: 'android', workspaceId: workspace, mailbox: mailboxId };
  let claimed = false;
  const box = { id: mailboxId, owner_user_id: opts.otherOwner ? session : userId, email_address: 'mobile-1@fixture.invalid',
    status: 'active', visibility: 'private', provider: 'gmail', send_review_mode: 'dashboard', updated_at: '2026-12-16T00:00:00Z' };
  const who = opts.fixture ? 'mobile@fixture.invalid' : email;
  const fixture = opts.fixture ? 'mobile-v1' : undefined;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    if (opts.worker && u.origin === 'https://oauth2.googleapis.com') return Response.json({ access_token: 'mock', expires_in: 3600 });
    if (opts.worker && u.origin === 'https://fcm.googleapis.com') {
      writes.push({ fcm: JSON.parse(String(init?.body)).message });
      return Response.json({});
    }
    assert.equal(u.origin, 'http://backend:8080');
    const h = new Headers(init?.headers);
    const name = u.pathname.split('/').pop();
    if (name === 'user' || name === 'get_current_user_sessions') {
      assert.equal(h.get('authorization'), 'Bearer ' + token);
      return Response.json(name === 'user' ? { id: userId, email: who, email_confirmed_at: '2026-01-01', app_metadata: { fixture } }
        : opts.revoked ? [] : [{ id: session }]);
    }
    assert.equal(h.get('authorization'), 'Bearer service-test');
    if (opts.worker && name === userId)
      return Response.json({ id:userId, email:who, email_confirmed_at:'2026-01-01', app_metadata:{fixture} });
    if (name === 'visible_inbox_ids') {
      assert.deepEqual(JSON.parse(String(init?.body)), { p_user_id: userId, p_workspace_id: workspace });
      return Response.json([mailboxId]);
    }
    const single = h.get('accept')?.includes('object');
    if (init?.method === 'PATCH' || init?.method === 'POST') {
      const value = JSON.parse(String(init.body));
      writes.push(value);
      if (name === 'mobile_push') {
        if (value.p_operation === 'verify') return Response.json(encryptToken('device'));
        if (value.p_operation === 'claim') {
          if (claimed) return Response.json(null);
          claimed = true;
          return Response.json(job);
        }
        return Response.json(true);
      }
      if (name === 'inboxes') {
        assert.equal(u.searchParams.get('workspace_id'), 'eq.' + workspace);
        assert.equal(u.searchParams.get('id'), 'eq.' + mailboxId);
        Object.assign(box, value);
      }
    }
    const tables: Record<string, unknown[]> = {
      workspace_members: [{ workspace_id: workspace, user_id: userId, role: opts.role ?? 'owner' }],
      users: [{ email: who }], workspaces: [{ id: workspace, owner_id: userId, chat_send_confirm_enabled: false }],
      inboxes: opts.isolated === false && u.searchParams.has('imap_password') ? [] : [box],
      push_preferences: [], scheduled_sends: [], send_approvals: opts.worker ? [{
        id: session, workspace_id: workspace, inbox_id: mailboxId, created_at: createdAt,
        revision: opts.worker === 'edited' ? 2 : 1, requested_by: userId, operation: 'email_send',
        status: 'pending', expires_at: '2099-01-01', payload: {}, payload_encrypted: true,
        dispatch_scheduled_send_id: null, api_key_id: null, request_notice_at: createdAt,
        reminder_notice_at: createdAt, queued_notice_at: createdAt, failed_notice_at: createdAt,
        inboxes: box, summary: { subject:'Secret', to:['a@fixture.invalid'], body:'Private message' },
      }] : [],
    };
    const rows = tables[name ?? ''];
    assert.ok(rows, 'unexpected table');
    const json = single ? rows[0] : rows;
    return new Response(init?.method === 'HEAD' ? null : JSON.stringify(json), {
      headers: { 'Content-Range': '0-0/' + rows.length, 'Content-Type': 'application/json' },
    });
  });
  return writes;
}

test('anonymous cookie probe is scoped to staging and cannot use a browser session', async () => {
  const response = await GET(new Request(url, { headers: { Cookie: 'session=fake' } }));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.match(response.headers.get('Cache-Control')!, /no-store/);
  assert.throws(() => admit('mobile@fixture.invalid', undefined));
  assert.throws(() => admit(email, 'mobile-v1'));
  assert.throws(() => admit('unknown@example.invalid', undefined));
  process.env.APP_ENV = 'production';
  try { assert.equal((await GET(request())).status, 404); } finally { process.env.APP_ENV = 'staging'; }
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
  assert.equal(data.mailboxes[0].policy, 'inline');
  assert.equal(writes[0].send_approval_required, true);
  assert.equal((await policy(request({ mailboxId, policy: 'chat' }))).status, 403);
  assert.equal((await policy(request({ mailboxId: session, policy: 'off' }))).status, 403);
  assert.equal(writes.length, 1);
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
  assert.equal((await notifications(request({ mailboxId, preferences }))).status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].user_id, userId);
});

test('body bound applies without Content-Length', async () => {
  await assert.rejects(readBody(request({ long: '12345' }), 4), { status: 413 });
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
  assert.ok(!JSON.stringify(data).includes('private'));
  assert.equal(data.collapse, payloads(ref).collapse);
  assert.notEqual(data.collapse, payloads({ ...ref, revision: '3' }).collapse);
});

for (const worker of ['ready', 'edited'] as const) {
  test('durable worker verifies the current revision before FCM dispatch: ' + worker, async t => {
    const writes = backend(t, { fixture: true, worker });
    Object.assign(process.env, {
      MOBILE_FCM_EMAIL: 'test@example.invalid', MOBILE_FCM_PROJECT_ID: 'test',
      ENCRYPTION_KEY: 'cd'.repeat(32),
      MOBILE_FCM_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
    });
    await drain();
    assert.deepEqual(writes.map(w => w.p_operation ?? 'provider'), worker === 'ready'
      ? ['claim', 'verify', 'provider', 'finish', 'claim'] : ['claim', 'finish', 'claim']);
    assert.ok(!JSON.stringify(writes).includes('Private message'));
  });
}
