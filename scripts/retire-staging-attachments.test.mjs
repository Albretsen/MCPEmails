import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { manifest, retire } from './retire-staging-attachments.mjs';

function fixture() {
  const owner = randomUUID();
  const objects = Array.from({ length: 29 }, (_, n) => ({
    bucket: n < 26 ? 'attachment-downloads' : 'attachment-uploads',
    id: randomUUID(), path: owner + '/' + randomUUID(), version: randomUUID(),
    created: '1', updated: '2', owner, email: 'staging-a+free@mcpemails.com', eligible: true,
  }));
  const initial = { safe: true, objects };
  const digest = manifest(initial);
  return { initial, digest, args: ['--apply', digest] };
}

test('dry run prints only counts and hash, CLI must bind approval', async () => {
  const { initial, digest } = fixture();
  const run = args => retire(args, () => initial, assert.fail, digest);
  assert.deepEqual(await run([]), { dryRun: true, downloads: 26, uploads: 3, digest });
  for (const args of [['--apply'], ['--apply','other'], ['--apply',digest,'extra']]) {
    await assert.rejects(run(args), /guard failed/);
  }
});

test('rejects unsafe, new, changed, unknown or out-of-scope data before deleting', async () => {
  for (const change of [
    s => { s.safe = false; },
    s => { s.objects.push({ ...s.objects[0], id: randomUUID(), path: randomUUID() + '/' + randomUUID() }); },
    s => { s.objects.pop(); },
    ...[{ version: 'new' }, { owner: randomUUID() }, { email: 'other@example.com' },
      { bucket: 'signature-assets' }, { eligible: false }, { path: '../unsafe' },
      { updated: '3' }].map(patch => s => Object.assign(s.objects[0], patch)),
  ]) {
    const { initial, digest, args } = fixture();
    const changed = structuredClone(initial);
    change(changed);
    const reads = [initial, changed];
    await assert.rejects(retire(args, () => reads.shift(), assert.fail, digest), /guard failed/);
  }
});

test('exact two batches, verify receipts, recheck between batches and after removal', async () => {
  for (const fault of ['receipt','drift','retained',null]) {
    const { initial, digest, args } = fixture();
    let current = structuredClone(initial);
    let calls = 0;
    const erase = async (bucket, paths) => {
      calls++;
      const batch = initial.objects.filter(o => o.bucket === bucket);
      assert.equal(batch.length, calls === 1 ? 26 : 3);
      assert.deepEqual(paths, batch.map(o => o.path));
      if (fault === 'receipt') return [];
      if (fault !== 'retained' || calls === 1) {
        current = { safe: true, objects: current.objects.filter(o => o.bucket !== bucket) };
      }
      if (fault === 'drift') current.objects[0].version = 'different';
      return batch.map(o => ({ id: o.id, name: o.path }));
    };
    const result = retire(args, () => structuredClone(current), erase, digest);
    if (fault) await assert.rejects(result, /guard failed/);
    else assert.deepEqual(await result, { removed: 29, remaining: 0, digest });
    assert.equal(calls, ['receipt','drift'].includes(fault) ? 1 : 2);
  }
});
