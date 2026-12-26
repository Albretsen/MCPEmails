import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

// Use the actual bounded request reader without loading the mail stack.
for (const [mod, names] of Object.entries({
  activity: ['activityTarget', 'changeActivity'], auth: ['mobileContext'],
  snapshot: ['reviewSnapshot', 'snapshot'], approvals: ['changeApproval', 'decideBatch', 'loadRevision'],
  attachments: ['readAttachment'], settings: ['changeSetting'], events: ['notifyMobile'],
})) {
  const namedExports = Object.fromEntries(names.map(key => [key, assert.fail]));
  if (mod === 'auth') namedExports.MobileError = Error;
  mock.module('@/lib/mobile/' + mod, { namedExports });
}
const rpc = mock.fn(async () => ({ data: true }));
mock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => ({ rpc }) } });
const route = await import('./route.ts');
const sample = { v: 1, platform: 'ios', event: 'sample_started', intent: 'reply', elapsed: 'under_15s' };
function post(payload, headers = {}, query = '') {
  return route.POST(new Request('https://example.org/api/mobile/metrics' + query, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  }));
}

test('POST only, off by default, bounded input, no credentials or unknown dimensions', async () => {
  assert.deepEqual(Object.keys(route), ['POST']);
  delete process.env.MOBILE_METRICS_ENABLED;
  assert.equal((await post(sample)).status, 204);
  process.env.MOBILE_METRICS_ENABLED = '1';
  for (const payload of [
    null, '{', ' '.repeat(257) + JSON.stringify(sample), { ...sample, user: 'X' },
    { ...sample, platform: 'desktop' }, { ...sample, event: 'other' }, { ...sample, v: 2 },
    { ...sample, intent: ['reply'] }, { ...sample, elapsed: 4 },
  ]) assert.equal((await post(payload)).status, 400);
  for (const header of ['cookie', 'origin', 'authorization', 'content-type']) {
    assert.equal((await post(sample, { [header]: 'x' })).status, 400);
  }
  assert.equal((await post(sample, {}, '?email=test')).status, 400);
  assert.equal(rpc.mock.callCount(), 0);
  const response = await post(sample, { 'user-agent': 'ignored', 'x-forwarded-for': 'ignored' });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(rpc.mock.calls[0].arguments, ['count_mobile_metric', {
    p_event: 'sample_started', p_platform: 'ios', p_intent: 'reply', p_elapsed: 'under_15s',
  }]);
  rpc.mock.mockImplementationOnce(async () => ({ data: false }));
  assert.equal((await post({ ...sample, platform: 'android' })).status, 429);
  rpc.mock.mockImplementationOnce(async () => { throw Error('private'); });
  const error = await post(sample);
  assert.equal(error.status, 503);
  assert.equal(await error.text(), '');
});
