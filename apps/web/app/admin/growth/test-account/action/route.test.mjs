import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

let allowed = false;
const calls = [];
mock.module('@/lib/mobile/panel', { namedExports: {
  panelOperator: async () => { if (!allowed) throw Error('not found'); return 'verified'; },
  async runPanel(...args) { calls.push(args); return { pending: [] }; },
} });
const route = await import('./route.ts');
const origin = 'https://staging.mcpemails.com';
const request = (body, headers = {}) => new Request(origin + '/admin/growth/test-account/action', {
  method: 'POST', body: JSON.stringify(body),
  headers: { origin, 'content-type': 'application/json', ...headers },
});

test('only verified operators can run panel actions, only through POST', async () => {
  assert.deepEqual(Object.keys(route), ['POST']);
  await assert.rejects(route.POST(request({operation: 'reset'})), /not found/);
  allowed = true;
  for (const headers of [{origin: 'https://example.org'}, {origin:'http://staging.mcpemails.com'},
    {'sec-fetch-site':'cross-site'}, {'content-type':'text/plain'}]) {
    assert.equal((await route.POST(request({operation:'clear'}, headers))).status, 403);
  }
  for (const body of [{operation:'access'}, {operation:'create'}, {operation:'reset', operator:'other'}, null]) {
    assert.equal((await route.POST(request(body))).status, 400);
  }
  assert.equal((await route.POST(request({operation:'profile', data:'ø'.repeat(3000)}))).status, 413);
  assert.deepEqual(calls, []);
  const result = await route.POST(request({operation:'arrival'}));
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await result.json(), {pending: []});
  assert.deepEqual(calls, [['verified','arrival',{}]]);
});

test('activity controls stay on the staging operator route and cover every locale', async () => {
  const { panelCopy } = await import('../copy.ts');
  for (const operation of ['schedule', 'history', 'failure', 'disconnect', 'restore']) {
    allowed = false;
    await assert.rejects(route.POST(request({ operation })), /not found/);
    allowed = true;
    assert.equal((await route.POST(request({ operation }))).status, 200);
    assert.deepEqual(calls.at(-1), ['verified', operation, {}]);
    for (const locale of ['en', 'nb', 'es', 'fr']) {
      assert.ok(panelCopy(locale)[operation]);
      assert.ok(panelCopy(locale)[operation + 'Hint']);
    }
  }
});
