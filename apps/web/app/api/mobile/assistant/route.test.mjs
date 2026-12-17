import assert from 'node:assert/strict';
import { test, mock } from 'node:test';

const origin = 'https://staging.mcpemails.com/api/mobile/assistant';
const userId = 'owner';
const workspaceId = 'workspace';
const data = { user: { id: userId }, workspaceId };
const connectedAt = '2026-03-04T09:10:00.000Z';
const filters = [];
let fixture, keys, call, name, failure;
class MobileError extends Error { constructor(status) { super(); this.status = status; } }
mock.module('@/lib/mobile/auth', { namedExports: {
  MobileError, mobileContext: async req => {
    if (req.headers.get('authorization') !== 'Bearer test') throw new MobileError(401);
    return { userId, workspaceId, fixture };
  },
} });
mock.module('@/lib/supabase/bearer', { namedExports: { createBearerClient: token => {
  assert.equal(token, 'test');
  return { from(table) {
    const query = {
      then(resolve) { resolve({ data: {
        workspaces: { onboarding_reset_at: '2026-03-01' }, api_keys: keys, activity_log: call,
        mcp_client_capabilities: name ? { client_name: name } : null,
      }[table], error: failure === table }); },
    };
    for (const method of ['eq','is','or','in','not','lte','gte','order','limit','select','single','maybeSingle']) {
      query[method] = (...args) => { filters.push([table, method, ...args]); return query; };
    }
    return query;
  } };
} } });
const { GET } = await import('./route.ts');
const read = (suffix = '') => GET(new Request(origin + suffix, { headers: { authorization: 'Bearer test' } }));
test.beforeEach(() => {
  fixture = false;
  failure = undefined;
  filters.length = 0;
  keys = [{ id: 'private-key' }];
  call = { created_at: connectedAt, api_key_id: 'private-key' };
  name = 'Claude Code';
});
test('only a recent successful tool call scoped to actor, active key, workspace and reset can match', async () => {
  const response = await read();
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await response.json(), { ...data, assistant: { client: 'claude_code', connectedAt } });
  for (const filter of [
    ['workspaces','eq','id',workspaceId], ['api_keys','eq','created_by',userId],
    ['api_keys','is','kind',null], ['api_keys','is','deleted_at',null],
    ['activity_log','in','api_key_id',['private-key']], ['activity_log','eq','user_id',userId],
    ['activity_log','eq','status','success'], ['activity_log','gte','created_at','2026-03-01'],
    ['activity_log','not','tool_name','like','triage_%'], ['activity_log','order','created_at',{ascending:false}],
    ['mcp_client_capabilities','eq','api_key_id','private-key'], ['mcp_client_capabilities','lte','first_seen',connectedAt],
    ...['api_keys','activity_log','mcp_client_capabilities'].map(table => [table,'eq','workspace_id',workspaceId]),
  ]) assert.ok(filters.some(row => JSON.stringify(row) === JSON.stringify(filter)), JSON.stringify(filter));
});
test('missing key or successful call cannot imply connection', async () => {
  call = null;
  assert.deepEqual(await (await read()).json(), data);
  keys = [];
  assert.deepEqual(await (await read()).json(), data);
  assert.ok(!filters.some(([table]) => table === 'mcp_client_capabilities'));
});
test('map only known client names and never echo handshake text', async () => {
  for (const [input, client] of [['OpenAI Codex CLI','codex'],['ChatGPT','chatgpt'],['tbh','muse'],['untrusted-name','other'],[null,'other']]) {
    name = input;
    assert.deepEqual(await (await read()).json(), { ...data, assistant: { client, connectedAt } });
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
