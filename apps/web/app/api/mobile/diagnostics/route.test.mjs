import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

class MobileError extends Error { constructor(status) { super(); this.status = status; } }
const identity = { userId: 'person', workspaceId: 'account', inboxIds: ['inbox'] };
let queries, history;
const db = { from(table) {
  const filters = {};
  const query = {
    select(fields) {
      assert.doesNotMatch(fields, /subject|email_address|error_details|key_hash|recipient/);
      return this;
    },
    eq(field, value) { filters[field] = value; return this; },
    limit() { return this; }, is() { return this; }, order() { return this; }, gt() { return this; },
    lte() { return this; }, in() { return this; }, maybeSingle() { return this; },
    then(resolve) {
      queries++;
      assert.equal(filters.workspace_id, identity.workspaceId);
      if (table === 'activity_log') {
        assert.equal(filters.user_id, identity.userId);
        assert.equal(filters.inbox_id, 'inbox');
        const created_at = '2026-12-17T12:00:00Z';
        resolve({ data: filters.status ? { created_at } : history ?? [{ created_at, tool_name: 'draft_reply',
          status: 'error', error_code: 'smtp_timeout', secret: 'private' }] });
      } else if (table === 'inboxes') {
        assert.equal(filters.id, 'inbox');
        resolve({ data: { status: 'active' } });
      } else {
        assert.equal(table, 'api_keys');
        assert.equal(filters.created_by, identity.userId);
        assert.equal(filters['oauth_refresh_tokens.user_id'], identity.userId);
        resolve({ data: [{ inbox_ids: ['another'], scopes: ['read:email'], oauth_refresh_tokens: [{}] }] });
      }
    },
  };
  return query;
} };
mock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async request => {
  if (!request.headers.has('authorization')) throw new MobileError(401);
  return { ...identity, db };
} } });
mock.module('../settings/handler', { namedExports: { readBody: request => request.json() } });
const { POST } = await import('./route.ts');
const request = (mailboxId, workspaceId, headers = { authorization: 'Bearer test' }) =>
  POST(new Request('https://example.invalid', { method: 'POST', body: JSON.stringify({ workspaceId, mailboxId }), headers }));
test('diagnostics reject cross-workspace and hidden inboxes before reading even one event', async () => {
  queries = 0;
  assert.equal((await request('inbox', 'account', {})).status, 401);
  assert.equal((await request('other', 'account')).status, 403);
  assert.equal((await request('inbox', 'other')).status, 403);
  assert.equal(queries, 0);
});
test('diagnostics separate the last read, current operation and wrong assistant scope', async () => {
  const response = await request('inbox', 'account');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const result = await response.json();
  assert.equal(result.access, 'restricted');
  assert.equal(result.connected, true);
  assert.equal(result.latest.kind, 'draft');
  assert.equal(result.latest.outcome, 'timeout');
  assert.ok(result.lastRead);
  assert.doesNotMatch(JSON.stringify(result), /private|smtp_timeout|another/);
});

test('only the same tool can confirm recovery or a repeated failure', async () => {
  const event = (tool_name, status) => ({ tool_name, status, error_code: null, created_at: '2026-12-17T12:00:00Z' });
  async function check(latest, previous) {
    history = [latest, previous];
    try { return await (await request('inbox', 'account')).json(); }
    finally { history = undefined; }
  }
  const failure = event('email_search', 'error');
  assert.equal((await check(event('email_read', 'success'), failure)).recovered, false);
  assert.equal((await check(event('email_read', 'error'), failure)).repeated, false);
  assert.equal((await check(event('email_search', 'success'), failure)).recovered, true);
  assert.equal((await check(failure, failure)).repeated, true);
  assert.equal((await check(event('email_list', 'success'), failure)).recovered, false);
  assert.equal((await check(event('draft_create', 'success'), event('draft_reply', 'error'))).recovered, false);
  assert.equal((await check(event('email_search', 'success'), event('email_search', 'pending'))).recovered, false);
  const limited = await check(event('email_search', 'rate_limited'), failure);
  assert.equal(limited.latest.outcome, 'limit');
  assert.equal(limited.repeated, false);
});
