import assert from 'node:assert/strict';
import { test, mock } from 'node:test';

process.env.ENCRYPTION_KEY = '36'.repeat(32);
const origin = 'https://staging.mcpemails.com/api/mobile/assistant';
const userId = 'owner';
const workspaceId = 'workspace';
const resetAt = '2026-03-01T00:00:00.000Z';
const data = { user: { id: userId }, workspaceId, milestone: { completed: true, resetAt } };
const empty = { ...data, milestone: { completed: false, resetAt } };
const connectedAt = '2026-03-04T09:10:00.000Z';
const filters = [];
let fixture, keys, call, name, failure, grants, seen;
class MobileError extends Error { constructor(status) { super(); this.status = status; } }
mock.module('@/lib/mobile/auth', { namedExports: {
  MobileError, mobileContext: async req => {
    if (req.headers.get('authorization') !== 'Bearer test') throw new MobileError(401);
    return { userId, workspaceId, fixture, db: database(true) };
  },
} });
mock.module('@/lib/supabase/bearer', { namedExports: { createBearerClient: token => {
  assert.equal(token, 'test');
  return database(false);
} } });
function database(service) {
  return { from(table) {
    assert.equal(service, ['oauth_refresh_tokens','api_keys'].includes(table));
    const query = {
      then(resolve) { resolve({ data: {
        workspaces: { onboarding_reset_at: '2026-03-01' }, api_keys: keys, activity_log: call,
        oauth_refresh_tokens: grants,
        mcp_client_capabilities: name ? [{ client_name: name, api_key_id: 'private-key', first_seen: seen }] : [],
      }[table], error: failure === table }); },
    };
    for (const method of ['eq','is','gt','in','not','lte','gte','order','limit','select','single','maybeSingle']) {
      query[method] = (...args) => { filters.push([table, method, ...args]); return query; };
    }
    return query;
  } };
}
const { GET } = await import('./route.ts');
const read = (suffix = '') => GET(new Request(origin + suffix, { headers: { authorization: 'Bearer test' } }));
test.beforeEach(() => {
  fixture = false;
  failure = undefined;
  filters.length = 0;
  keys = [{ id: 'private-key' }];
  call = { created_at: connectedAt, api_key_id: 'private-key' };
  name = 'Claude Code';
  seen = connectedAt;
  grants = [];
});
test('only a recent successful tool call scoped to actor, active key, workspace and reset can match', async () => {
  const response = await read();
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await response.json(), { ...data, initialized:['claude_code'], assistant: { client: 'claude_code', connectedAt } });
  for (const filter of [
    ['workspaces','eq','id',workspaceId], ['api_keys','eq','created_by',userId],
    ['api_keys','is','kind',null], ['api_keys','eq','oauth_refresh_tokens.user_id',userId],['api_keys','eq','oauth_refresh_tokens.workspace_id',workspaceId],
    ['activity_log','in','api_key_id',['private-key']], ['activity_log','eq','user_id',userId],
    ['activity_log','eq','status','success'], ['activity_log','gte','created_at','2026-03-01'],
    ['activity_log','not','tool_name','like','triage_%'], ['activity_log','order','created_at',{ascending:false}],
    ['mcp_client_capabilities','in','api_key_id',['private-key']], ['mcp_client_capabilities','gte','last_seen','2026-03-01'],
    ...['api_keys','activity_log','mcp_client_capabilities'].map(table => [table,'eq','workspace_id',workspaceId]),
  ]) assert.ok(filters.some(row => JSON.stringify(row) === JSON.stringify(filter)), JSON.stringify(filter));
});
test('a key without initialization or a successful call cannot imply connection', async () => {
  call = null;
  name = null;
  assert.deepEqual(await (await read()).json(), empty);
  filters.length = 0;
  keys = [];
  assert.deepEqual(await (await read()).json(), empty);
  assert.ok(!filters.some(([table]) => table === 'mcp_client_capabilities'));
});
test('map only known client names and never echo handshake text', async () => {
  for (const [input, client] of [['OpenAI Codex CLI','codex'],['ChatGPT','chatgpt'],['tbh','muse'],['untrusted-name','other'],[null,'other']]) {
    name = input;
    assert.deepEqual(await (await read()).json(), { ...data, ...(input && {initialized:[client]}), assistant: { client, connectedAt } });
  }
});
test('released apps keep the Gemini CLI ID and receive generic activity for newer assistants', async () => {
  for (const [input, client] of [
    ['gemini-cli-mcp-client', 'gemini'], ['Gemini CLI', 'gemini'], ['Gemini', 'other'],
    ['Kimi', 'other'], ['DeepSeek Harness', 'other'], ['Cherry Studio', 'other'],
  ]) {
    name = input;
    assert.deepEqual(await (await read()).json(), { ...data, initialized: [client], assistant: { client, connectedAt } });
  }
});

test('a web-only grant remains connected without corrupting named profiles or disconnects', async () => {
  name = call = null;
  const grant = (id, host) => ({ id, created_at: connectedAt, inbox_ids: [],
    oauth_refresh_tokens: [{ created_at: connectedAt, client_id: 'https://' + host + '/oauth/client.json' }] });
  for (const host of ['gemini.google.com', 'kimi.ai', 'perplexity.ai']) {
    keys = [grant('new', host), grant('known', 'claude.ai'), { ...grant('gone', 'grok.com'), deleted_at: connectedAt }];
    const result = await (await read()).json();
    assert.equal(result.connection.client, 'other');
    assert.equal(result.connection.connectedAt, connectedAt);
    assert.deepEqual(result.profiles.map(profile => profile.client), ['claude']);
    assert.equal(result.disconnected, undefined);
    keys = [{ ...grant('gone', host), deleted_at: connectedAt }];
    assert.deepEqual(await (await read()).json(), data);
  }
});

test('reject untrusted workspace selectors, anonymous requests, fixtures and failed reads', async () => {
  assert.equal((await GET(new Request(origin))).status, 401);
  assert.equal((await read('?workspace=other')).status, 400);
  fixture = true;
  assert.equal((await read()).status, 404);
  assert.deepEqual(filters, []);
  fixture = false;
  for (failure of ['workspaces','api_keys','activity_log','mcp_client_capabilities']) {
    assert.equal((await read()).status, 503);
  }
});
test('initialization is independent of tool success, never reassign earlier calls to a later client', async () => {
  seen = '2026-03-04T09:11:00.000Z';
  assert.deepEqual(await (await read()).json(), { ...data, initialized: ['claude_code'], assistant: { client:'other', connectedAt } });
  call = null;
  assert.deepEqual(await (await read()).json(), { ...data, initialized: ['claude_code'] });
});

test('expired keys require a current refresh grant with the same owner, workspace and key', async () => {
  keys = [{ id: 'private-key', expires_at: '2020-01-01' }];
  call = null;
  assert.deepEqual(await (await read()).json(), data);
  grants = [{ api_key_id: 'foreign' }];
  assert.deepEqual(await (await read()).json(), data);
  grants = [{ api_key_id: 'private-key' }];
  assert.deepEqual(await (await read()).json(), { ...data, initialized: ['claude_code'] });
  for (const filter of [
    ['select','api_key_id'],['eq','user_id',userId],['eq','workspace_id',workspaceId],
    ['in','api_key_id',['private-key']],['is','revoked_at',null],
  ]) assert.ok(filters.some(row => JSON.stringify(row) === JSON.stringify(['oauth_refresh_tokens',...filter])));
  assert.ok(filters.some(([table,method,column]) => table==='oauth_refresh_tokens' && method==='gt' && column==='expires_at'));
  failure = 'oauth_refresh_tokens';
  assert.equal((await read()).status, 503);
});

test('successful redemption alone completes setup once, revocation preserves that milestone and reset excludes old keys', async () => {
  name = call = null;
  const row = { id: 'opaque-private-id', created_at: connectedAt,
    oauth_refresh_tokens: [{ created_at: connectedAt, client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata' }] };
  keys = [row];
  const first = await (await read()).json();
  assert.deepEqual(first.milestone, data.milestone);
  assert.equal(first.connection.client, 'claude');
  assert.equal(first.connection.connectedAt, connectedAt);
  assert.match(first.connection.id, /^[\w-]{43}$/);
  assert.ok(!JSON.stringify(first).includes(row.id));
  assert.ok(!first.connection.attempt);
  keys = [{ ...row, expires_at: '2050-01-01' }];
  assert.deepEqual(await (await read()).json(), first);
  keys = [{ ...row, deleted_at: connectedAt }];
  assert.deepEqual(await (await read()).json(), { ...data, disconnected: ['claude'] });
  keys = [{ ...row, created_at: '2026-01-01' }];
  assert.deepEqual(await (await read()).json(), empty);
  keys = [{ ...row, oauth_refresh_tokens: [] }];
  assert.deepEqual(await (await read()).json(), empty);
});

test('revoked manual keys count only for verified activity since reset', async () => {
  keys = [{ id: 'private-key', deleted_at: connectedAt }];
  assert.deepEqual(await (await read()).json(), data);
  name = call = null;
  assert.deepEqual(await (await read()).json(), empty);
});

test('only active grants expose counts and success on the newest credential for each client', async () => {
  const grant = (id, host, created = connectedAt) => ({
    id, created_at:created, inbox_ids:['private-inbox'],
    oauth_refresh_tokens:[{ created_at:created, client_id:'https://' + host + '/oauth/client.json' }],
    activity_log:[{ created_at:connectedAt }],
  });
  keys = [{ ...grant('fresh','chatgpt.com'), activity_log:[] }, grant('older','chatgpt.com'),
    grant('claude','claude.ai'), { ...grant('deleted','cursor.com'), deleted_at:connectedAt }];
  const result = await (await read()).json();
  assert.deepEqual(result.profiles,[
    {client:'chatgpt',authorizedAt:connectedAt,inboxCount:1},
    {client:'claude',authorizedAt:connectedAt,verifiedAt:connectedAt,inboxCount:1},
  ]);
  assert.ok(!JSON.stringify(result).includes('private-inbox'));
  for (const row of [['activity_log.user_id',userId],['activity_log.workspace_id',workspaceId],['activity_log.status','success']])
    assert.ok(filters.some(([table,method,field,value])=>table==='api_keys' && method==='eq' && field===row[0] && value===row[1]));
});

test('desktop authorizations do not replace verified Claude web activity', async () => {
  keys = [
    ['code','https://claude.ai/oauth/claude-code-client-metadata'],
    ['codex','https://chatgpt.com/oauth/codex/client.json'],
    ['web','https://claude.ai/oauth/mcp-oauth-client-metadata'],
  ].map(([id, client_id]) => ({
    id, created_at: connectedAt, inbox_ids: ['private-inbox'],
    oauth_refresh_tokens: [{ created_at: connectedAt, client_id }],
    activity_log: id === 'web' ? [{ created_at: connectedAt }] : [],
  }));
  const result = await (await read()).json();
  assert.equal(result.connection.client, 'claude_code');
  assert.deepEqual(result.profiles.map(profile => [profile.client, !!profile.verifiedAt]),
    [['claude_code', false], ['codex', false], ['claude', true]]);
});

test('an assistant is disconnected only when every access it was granted has ended', async () => {
  name = call = null;
  const grant = (id, host, change) => ({ id, created_at: connectedAt, ...change,
    oauth_refresh_tokens: [{ created_at: connectedAt, client_id: 'https://' + host + '/oauth/client.json' }],
    activity_log: [{ created_at: connectedAt }] });
  const gone = { deleted_at: connectedAt };
  const ended = async () => (await (await read()).json()).disconnected;
  keys = [grant('a', 'claude.ai', gone), grant('b', 'chatgpt.com')];
  assert.deepEqual(await ended(), ['claude']);
  keys = [grant('a', 'claude.ai', gone), grant('b', 'claude.ai')];
  assert.equal(await ended(), undefined, 'reconnected');
  keys = [grant('a', 'claude.ai', { expires_at: '2020-01-01' })];
  assert.deepEqual(await ended(), ['claude'], 'expired for good');
  grants = [{ api_key_id: 'a' }];
  assert.equal(await ended(), undefined, 'an idle token that can still refresh');
  keys = [grant('a', 'unknown.example', gone)];
  assert.equal(await ended(), undefined, 'a client we cannot name');
  keys = [{ id: 'manual', created_at: connectedAt, ...gone }];
  assert.equal(await ended(), undefined, 'a manual key');
  keys = [grant('a', 'claude.ai', gone), { id: 'private-key' }];
  name = 'Claude';
  assert.equal(await ended(), undefined, 'the same assistant still works through another key');
});
