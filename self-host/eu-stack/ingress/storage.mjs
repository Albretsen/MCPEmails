// Runs inside eu-storage. No service key, user data or response body is logged.
import assert from 'node:assert/strict';
const { ANON_KEY, SERVICE_KEY } = process.env;
assert.ok(ANON_KEY && SERVICE_KEY && ANON_KEY !== SERVICE_KEY);
const bucket = 'eu-staging-proof';
const path = bucket + '/synthetic.txt';
const sample = 'Synthetic storage persistence check v1\n';
const request = (route, key, options = {}) => fetch('http://127.0.0.1:5000/' + route, {
  ...options,
  headers: { authorization: 'Bearer ' + key, ...options.headers },
  redirect: 'error', signal: AbortSignal.timeout(5000),
});
if (process.argv[2] === 'seed') {
  const info = await request('bucket/' + bucket, SERVICE_KEY);
  if (!info.ok) {
    const made = await request('bucket', SERVICE_KEY, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: bucket, name: bucket, public: false }),
    });
    assert.ok(made.ok, 'create private bucket: ' + made.status);
  }
  const existing = await request('object/' + path, SERVICE_KEY);
  if (!existing.ok) {
    const written = await request('object/' + path, SERVICE_KEY, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: sample,
    });
    assert.ok(written.ok, 'write synthetic object: ' + written.status);
  }
}
const bucketInfo = await request('bucket/' + bucket, SERVICE_KEY);
assert.equal((await bucketInfo.json()).public, false);
const saved = await request('object/' + path, SERVICE_KEY);
assert.equal(saved.status, 200);
assert.ok((await saved.text()) === sample);
for (const prefix of ['object/', 'object/public/']) {
  const denied = await request(prefix + path, ANON_KEY);
  assert.ok([400, 401, 403, 404].includes(denied.status));
  assert.ok(!(await denied.text()).includes(sample));
}
console.log('Private file read verified. Anonymous and public reads denied.');
