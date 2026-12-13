// Run: node --test --experimental-strip-types src/lib/analytics/rpc-gate.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createGate } from './rpc-gate.ts';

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
