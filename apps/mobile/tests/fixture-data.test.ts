import assert from 'node:assert/strict';
import test from 'node:test';
import { handleFixtureRequest, parseChange } from '../scripts/fixture-data.ts';
import { AccountAccessLost } from '../src/auth/accountTransport.ts';
import { createSettingsClient } from '../src/settings/client.ts';
import { isAppData, validPreferences } from '../src/settings/contract.ts';

const userId = '11111111-1111-4111-9111-111111111111';
const workspaceId = '22222222-2222-4222-9222-222222222222';
const mailboxId = '33333333-3333-4333-9333-333333333333';
const itemId = '44444444-4444-4444-9444-444444444444';
const preferences = { enabled: true, payloadMode: 'private', quietStart: 1320, quietEnd: 420, quietTimezone: 'Europe/Oslo' } as const;
const box = { id: mailboxId, email_address: 'mobile-1@fixture.invalid', provider: 'gmail', status: 'active',
  display_name: 'Studio', send_review_mode: 'dashboard', send_approval_required: true };
const pending = { id: itemId, inbox_id: mailboxId, summary: { subject: 'Hello', to: ['to@fixture.invalid'], bcc: ['redact'] },
  revision: 3, created_at: '2026-12-16T07:00:00Z' };

type Input = Parameters<typeof handleFixtureRequest>[0];
function fixture(overrides: Record<string, unknown> = {}): Input {
  const rows: Record<string, unknown> = {
    users: { id: userId, email: 'mobile@fixture.invalid' },
    workspaces: { id: workspaceId, owner_id: userId, chat_send_confirm_enabled: true },
    workspace_members: { role: 'owner' }, inboxes: [box], push_preferences: [],
    send_approvals: [pending], scheduled_sends: [], ...overrides,
  };
  function from(table: string) {
    const data = rows[table];
    const query = {
      data, count: Array.isArray(data) ? data.length : null, error: null,
      select(columns: string) {
        assert.doesNotMatch(columns, /\*|password|token|\bpayload\b|error_detail/);
        return query;
      },
      eq() { return query; }, is() { return query; }, in() { return query; },
      order() { return query; }, or() { return query; }, maybeSingle() { return query; },
    };
    return query;
  }
  return { userId, workspaceId, inboxIds: [mailboxId], client: { from } as unknown as Input['client'],
    path: '/settings', method: 'GET', body: undefined, isCurrent: () => true };
}

test('restrict change bodies to policy enums or complete notification preferences', () => {
  assert(parseChange('/settings/policy', { mailboxId, policy: 'chat' }));
  assert(parseChange('/settings/notifications', { mailboxId, preferences }));
  for (const body of [null, { mailboxId, policy: 'delete' }, { mailboxId, policy: 'off', workspaceId }]) {
    assert.equal(parseChange('/settings/policy', body), null);
  }
  for (const bad of [{ enabled: 1 }, { payloadMode: 'content' }, { quietStart: -1 }, { quietEnd: 1440 },
    { quietTimezone: null }, { quietTimezone: 'Not/AZone' }, { userId }]) {
    assert.equal(validPreferences({ ...preferences, ...bad }), false);
  }
});

test('dedicated owner sees only scoped summaries, with push defaults for missing rows', async () => {
  const { status, body } = await handleFixtureRequest(fixture());
  assert.equal(status, 200);
  assert(isAppData(body));
  assert.equal(body.mailboxes[0].notifications.payloadMode, 'rich');
  assert.equal(body.attention[0].revision, 3);
  assert.doesNotMatch(JSON.stringify(body), /redact/);
  assert.equal(isAppData({ ...body, attention: [{ ...body.attention[0], mailboxId: itemId }] }), false);
  assert.equal(isAppData({ ...body, attention: [...body.attention, ...body.attention] }), false);
  for (const bad of [{ users: null }, { workspace_members: { role: 'admin' } }, { workspaces: null },
    { inboxes: [] }, { inboxes: [{ ...box, id: itemId }] }, { inboxes: [{ ...box, email_address: 'other@example.com' }] }]) {
    assert.equal((await handleFixtureRequest(fixture(bad))).status, 403);
  }
  assert.equal((await handleFixtureRequest(fixture({ send_approvals: null }))).status, 503);
  assert.equal((await handleFixtureRequest({ ...fixture(), method: 'PATCH', path: '/settings/policy',
    body: { mailboxId: itemId, policy: 'dashboard' } })).status, 403);
});

test('native requests reject stale, mixed-account and malformed reads', async () => {
  const { body } = await handleFixtureRequest(fixture());
  assert(isAppData(body));
  let response: unknown = body;
  const client = createSettingsClient(async <T>() => response as T);
  assert.deepEqual(await client.load(), body);
  response = { ...body, workspaceId: itemId };
  await assert.rejects(client.load(), AccountAccessLost);
  assert.equal((await client.load()).workspaceId, itemId);
  response = { ...body, user: { ...body.user, id: itemId } };
  await assert.rejects(client.load(), AccountAccessLost);
  await assert.rejects(client.load(), AccountAccessLost);
  response = null;
  await assert.rejects(client.load(), /unavailable/);
  response = body;
  await assert.rejects(client.load(AbortSignal.abort()), /unavailable/);
});

test('no-op writes do not launch a writer, concurrent saves and revoked sessions fail closed', async () => {
  const old = process.env.MOBILE_FIXTURE_CLI;
  // Not a Python script. No child should be started on any of these paths.
  process.env.MOBILE_FIXTURE_CLI = import.meta.filename;
  const write = { ...fixture(), method: 'PATCH', path: '/settings/policy', body: { mailboxId, policy: 'dashboard' } };
  try {
    assert.equal((await handleFixtureRequest({
      ...write, body: { mailboxId, policy: 'off', expectedPolicy: 'chat' },
    })).status, 409);
    const saving = handleFixtureRequest(write);
    assert.equal((await handleFixtureRequest(write)).status, 409);
    assert.equal((await saving).status, 200);
    assert.equal((await handleFixtureRequest({
      ...write, body: { mailboxId, policy: 'inline' }, isCurrent: () => false,
    })).status, 401);
    assert.equal((await handleFixtureRequest({
      ...write, ...fixture({ workspaces: { id: workspaceId, owner_id: userId, chat_send_confirm_enabled: false } }),
      path: write.path, method: write.method, body: { mailboxId, policy: 'chat' },
    })).status, 403);
  } finally {
    if (old === undefined) delete process.env.MOBILE_FIXTURE_CLI;
    else process.env.MOBILE_FIXTURE_CLI = old;
  }
});

test('approval edits, rescheduling and decisions are limited to inert addresses and exact versions', async () => {
  const old = process.env.MOBILE_FIXTURE_CLI;
  process.env.MOBILE_FIXTURE_CLI = import.meta.filename;
  try {
    const draft = { subject: 'Hello', body: 'A short message.', to: ['jo@fixture.invalid'],
      cc: ['cc@fixture.invalid'], bcc: ['bcc@fixture.invalid'], sendAt: null };
    const state = fixture({ send_approvals: [{ ...pending, summary: draft }] });
    const { body } = await handleFixtureRequest(state);
    assert(isAppData(body));
    assert.equal(body.noDelivery, true);
    assert.equal(body.recipientDomain, 'fixture.invalid');
    assert.deepEqual(body.attention[0].draft, draft);
    const key = { id: itemId, mailboxId, createdAt: pending.created_at, revision: pending.revision };
    const write = async (change: object) => (await handleFixtureRequest({
      ...state, method: 'PATCH', path: '/settings/approval', body: { ...key, ...change },
      isCurrent: () => false,
    })).status;
    assert.equal(await write({ action: 'edit', draft }), 200);
    for (const field of ['to', 'cc', 'bcc']) {
      assert.equal(await write({ action: 'edit', draft: { ...draft, [field]: ['external@example.com'] } }), 400);
    }
    assert.equal(await write({ action: 'edit', draft: { ...draft, sendAt: '2000-01-01T12:00:00Z' } }), 400);
    assert.equal(await write({ action: 'approve', draft }), 400);
    for (const action of ['approve', 'reject']) {
      assert.equal(await write({ action, id: userId }), 409);
      assert.equal(await write({ action, mailboxId: workspaceId }), 403);
      assert.equal(await write({ action, createdAt: '2000-01-01T12:00:00Z' }), 409);
      assert.equal(await write({ action, revision: 2 }), 409);
      assert.equal(await write({ action }), 401);
    }
  } finally {
    if (old === undefined) delete process.env.MOBILE_FIXTURE_CLI;
    else process.env.MOBILE_FIXTURE_CLI = old;
  }
});

test('standalone PostgREST reads use the same scoped snapshot without granting writes', async () => {
  const { PostgrestClient } = await import('@supabase/postgrest-js');
  const { snapshot } = await import('../src/settings/fixtureSnapshot.ts');
  const data: Record<string, unknown[]> = {
    users: [{ id: userId, email: 'mobile@fixture.invalid' }],
    workspaces: [{ id: workspaceId, owner_id: userId, chat_send_confirm_enabled: true }],
    workspace_members: [{ role: 'owner' }], inboxes: [box], push_preferences: [],
    send_approvals: [pending], scheduled_sends: [],
  };
  const client = new PostgrestClient('https://test.invalid/rest/v1', {
    fetch: async (request, init) => {
      const url = new URL(String(request));
      const rows = data[url.pathname.split('/').pop()!];
      assert.equal(init?.method, 'GET');
      if (url.pathname.endsWith('/send_approvals')) {
        assert.equal(url.searchParams.get('workspace_id'), 'eq.' + workspaceId);
        assert.equal(url.searchParams.get('requested_by'), 'eq.' + userId);
        assert.equal(url.searchParams.get('status'), 'eq.pending');
      }
      return Response.json(rows, { headers: { 'Content-Range': '*/' + rows.length } });
    },
  });
  const scope = { client, userId, workspaceId, inboxIds: [mailboxId] };
  const result = await snapshot(scope);
  assert.equal(result?.canWrite, false);
  assert.equal(result?.attention[0].id, itemId);
  data.workspace_members = [{ role: 'admin' }];
  assert.equal(await snapshot(scope), null);
});
