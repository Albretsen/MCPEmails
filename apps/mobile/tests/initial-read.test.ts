import assert from 'node:assert/strict';
import test from 'node:test';
import { checkForeground, waitForForeground } from '../src/approval/verification.ts';
import { initialRead } from '../src/settings/initialRead.ts';

test('startup can read after native unlock with a stale inactive event cache', async () => {
  const events: string[] = [];
  const read = initialRead(current => checkForeground(current, () => 'inactive', async () => 'active'),
    () => events.push('read'), () => events.push('retry'));
  await read.check();
  assert.deepEqual(events, ['read']);
});

test('unavailable foreground and native timeout release startup to retry without starting a read', async () => {
  let now = 0;
  let state = 'error';
  const events: string[] = [];
  const read = initialRead(current => waitForForeground(current, async () => {
    if (state === 'error') throw Error();
    return state;
  }, async ms => { now += ms; }, () => now), () => events.push('read'), () => events.push('retry'));
  await read.check();
  state = 'inactive';
  await read.check();
  assert.equal(now, 10000);
  state = 'active';
  await read.check();
  assert.deepEqual(events, ['retry', 'retry', 'read']);
});

test('a real background, unmount, normal resume or newer retry supersedes the startup check', async () => {
  for (const ready of [true, false]) {
    const events: string[] = [];
    const read = initialRead(async () => ready, () => events.push('read'), () => events.push('retry'));
    const pending = read.check();
    read.cancel();
    await pending;
    assert.deepEqual(events, []);
    await Promise.all([read.check(), read.check()]);
    assert.deepEqual(events, [ready ? 'read' : 'retry']);
  }
});
