// Run: node --test --experimental-strip-types src/lib/analytics/rpc-gate.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createGate } from './rpc-gate.ts';
import { freshnessWindow, trackGrowthLoad } from './growth-refresh.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('never runs more than the limit at once, and runs everything', async () => {
  const run = createGate(4);
  let active = 0;
  let peak = 0;
  const results = await Promise.all(
    Array.from({ length: 36 }, (_, i) =>
      run(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await sleep(5 + (i % 3));
        active -= 1;
        return i;
      }),
    ),
  );
  assert.equal(peak, 4);
  assert.deepEqual(results, Array.from({ length: 36 }, (_, i) => i));
});

test('a failing load frees its slot and still rejects to its caller', async () => {
  const run = createGate(1);
  await assert.rejects(run(async () => { throw new Error('boom'); }), /boom/);
  assert.equal(await run(async () => 'next'), 'next');
});

test('waiters start in arrival order', async () => {
  const run = createGate(1);
  const order: number[] = [];
  await Promise.all([1, 2, 3, 4].map((n) => run(async () => { order.push(n); await sleep(1); })));
  assert.deepEqual(order, [1, 2, 3, 4]);
});

test('rejects a nonsense limit', () => {
  assert.throws(() => createGate(0));
  assert.throws(() => createGate(1.5));
});

test('every growth RPC goes through the gate', () => {
  const src = readFileSync(new URL('./growth-queries.ts', import.meta.url), 'utf8');
  const calls = src.match(/\.rpc\(/g) ?? [];
  assert.equal(calls.length, 1, 'growth-queries.ts should dispatch every RPC through callRpc');
  assert.match(src, /rpcGate\(\(\) => service\.rpc\(/);
});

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

test('a read after the window never gets the previous window\'s cache entry', () => {
  const start = Date.UTC(2026, 11, 22, 21, 0);
  assert.equal(freshnessWindow(start, 600), freshnessWindow(start + 599_999, 600));
  assert.notEqual(freshnessWindow(start, 600), freshnessWindow(start + 600_000, 600));
  assert.match(readFileSync(new URL('./growth-queries.ts', import.meta.url), 'utf8'),
    /\['growth', CACHE_GENERATION, freshnessWindow\(Date\.now\(\), GROWTH_REVALIDATE_SECONDS\), \.\.\.keyParts\]/);
});
