import assert from 'node:assert/strict';
import test from 'node:test';
import { checkForeground, createVerification, waitForForeground } from '../src/approval/verification.ts';
import { decisionProtection } from '../src/approval/decisionProtection.ts';

function scenario() {
  const results: string[] = [];
  const device = { state: 'active', elapsed: 0, recoverAt: Infinity, writes: 0 };
  const foreground = (current: () => boolean) => waitForForeground(current,
    async () => device.state,
    async ms => {
      device.elapsed += ms;
      if (device.elapsed >= device.recoverAt) device.state = 'active';
    }, () => device.elapsed);
  const gate = createVerification(foreground, result => results.push(result));
  return { device, results, gate, write: () => { device.writes++; } };
}

test('successful Face ID survives delayed active after confirmation and ignores a duplicate tap', async () => {
  const { device, gate, results, write } = scenario();
  const events: string[] = [];
  const verify = () => gate.verify(async () => {
    events.push('Face ID');
    device.state = 'inactive';
    device.recoverAt = 2800;
    return true;
  }, write, async () => { events.push('dismiss'); });
  await Promise.all([verify(), verify()]);
  assert.deepEqual(events, ['dismiss', 'Face ID']);
  assert.equal(device.elapsed, 2800);
  assert.equal(device.writes, 1);
  assert.deepEqual(results, ['busy', 'done']);
});

test('verification never falls through on cancellation, native failure or missing foreground', async () => {
  for (const outcome of ['cancel', 'throw', 'background', 'unknown', 'inactive']) {
    const { device, gate, results, write } = scenario();
    await gate.verify(async () => {
      if (outcome === 'cancel') return false;
      if (outcome === 'throw') throw Error();
      device.state = outcome;
      return true;
    }, write);
    assert.equal(device.writes, 0);
    assert.deepEqual(results, ['busy', ['cancel', 'throw'].includes(outcome) ? 'incomplete' : 'interrupted']);
  }
});

test('a background or unmount invalidates even a late successful result after returning active', async () => {
  for (const phase of ['dismiss', 'Face ID', 'foreground', 'unmount']) {
    const { gate, device, results, write } = scenario();
    let prompts = 0;
    const completion = gate.verify(async () => {
      prompts++;
      if (phase === 'Face ID') gate.interrupt();
      if (phase === 'unmount') gate.dispose();
      if (phase === 'foreground') {
        device.state = 'inactive';
        device.recoverAt = 100;
        queueMicrotask(() => gate.interrupt());
      }
      return true;
    }, write, async () => { if (phase === 'dismiss') gate.interrupt(); });
    await completion;
    assert.equal(prompts, phase === 'dismiss' ? 0 : 1);
    assert.equal(device.writes, 0);
    assert.deepEqual(results, phase === 'unmount' ? ['busy'] : ['busy', 'interrupted']);
  }
});

test('background during submission stays busy until the answer, and never submits twice', async () => {
  const { gate, results, device, write } = scenario();
  await gate.verify(async () => true, async () => {
    write();
    gate.interrupt();
    assert.deepEqual(results, ['busy']);
    await gate.verify(async () => true, write);
    return true;
  });
  assert.equal(device.writes, 1);
  assert.deepEqual(results, ['busy', 'done']);
});

test('only ordinary in-app decisions with verification off can proceed without a prompt', async () => {
  for (const fromNotification of [false, true]) for (const verifyDecisions of [false, true]) {
    const { gate, device, write } = scenario();
    const protection = decisionProtection({ fromNotification, verifyDecisions, edited: false, noDelivery: false }, false);
    await gate.verify(protection.verify ? async () => false : undefined, write);
    assert.equal(device.writes, verifyDecisions || fromNotification ? 0 : 1);
  }
});

test('only a fresh positive iOS reading can resolve stale inactive, including at the write boundary', async () => {
  const cached = () => 'inactive';
  const valid = () => true;
  let reads = 0;
  const active = async () => { reads++; return 'active'; };
  const results: string[] = [];
  const gate = createVerification(current => checkForeground(current, cached, active), r => results.push(r));
  await gate.verify(async () => true, () => checkForeground(valid, cached, active));
  assert.deepEqual(results, ['busy', 'done']);
  assert.equal(reads, 3);
  assert.equal(await checkForeground(valid, cached), false);
  assert.equal(await checkForeground(valid, () => 'background', active), false);
  assert.equal(await checkForeground(valid, () => 'active', async () => 'background'), false);
  assert.equal(await checkForeground(valid, cached, async () => { throw Error(); }), false);
  let focus = true;
  assert.equal(await checkForeground(() => focus, cached, async () => {
    focus = false;
    return 'active';
  }), false);
});
