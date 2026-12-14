import assert from 'node:assert/strict';
import test from 'node:test';
import { trackGrowthLoad } from './growth-refresh.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('stale growth reads stay attached to the request without running twice', async () => {
  const deferred = Promise.withResolvers<number>();
  let reads = 0;
  const jobs: Promise<void>[] = [];
  const result = trackGrowthLoad('growth_usage_volume', () => {
    reads += 1;
    return deferred.promise;
  }, (task) => jobs.push(task));
  assert.equal(jobs.length, 1);
  let finished = false;
  void jobs[0].then(() => { finished = true; });
  await sleep(1);
  assert.equal(finished, false);
  deferred.resolve(42);
  assert.equal(await result, 42);
  await jobs[0];
  assert.equal(finished, true);
  assert.equal(reads, 1);
});

test('failed refresh rejects to the cache, leaving its last good result intact', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const jobs: Promise<void>[] = [];
  const result = trackGrowthLoad('example', async () => {
    throw new Error('private error details');
  }, (task) => jobs.push(task));
  await assert.rejects(result, /private error details/);
  await Promise.all(jobs);
  assert.equal(warn.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(warn.mock.calls[0].arguments), /private/);
});

test('outside a request, scheduling failure does not discard a successful read', async () => {
  assert.equal(await trackGrowthLoad('example', async () => 1, () => {
    throw new Error('no request');
  }), 1);
});
