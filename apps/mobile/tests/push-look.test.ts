import assert from 'node:assert/strict';
import test from 'node:test';
import { stillOpen } from '../src/notifications/delivered.ts';
import { pushLook } from '../src/notifications/pushLook.ts';
import type { PushState } from '../src/notifications/pushController.ts';
import type { AppData } from '../src/settings/contract.ts';

test('the switch shows what was asked for at once, and one line when that didn’t work', () => {
  const states: Record<PushState, [on: boolean, detail?: RegExp, error?: RegExp]> = {
    on: [true], off: [false], busy: [true],
    waiting: [true, /Turning on/],
    denied: [false, /phone’s settings/],
    unavailable: [false, /aren’t available/],
    error: [false, undefined, /^Couldn’t turn on/],
    retryOff: [true, undefined, /^Couldn’t turn off/],
  };
  for (const [state, [on, detail, error]] of Object.entries(states) as [PushState, typeof states[PushState]][]) {
    const look = pushLook(state, true);
    assert.equal(look.on, on, state);
    assert.equal(look.disabled, state === 'unavailable', state);
    assert.ok(detail ? detail.test(look.detail!) : look.detail === undefined, state);
    assert.ok(error ? error.test(look.error!) : look.error === undefined, state);
  }
  assert.equal(pushLook('busy', false).on, false);
});

test('the line beside the switch says On only when it is on, and never that a notification was shown', () => {
  for (const state of ['on', 'off', 'busy', 'waiting', 'denied', 'unavailable', 'error', 'retryOff'] as const) {
    for (const wants of [true, false]) {
      const { on, text } = pushLook(state, wants);
      assert.equal(text === 'On', on && state !== 'waiting', state);
      assert.doesNotMatch(text, /deliver|sent|received|push|alert/i);
    }
  }
});

test('only what still waits keeps its notification: this version of a request, an inbox to connect again', () => {
  const data = {
    attention: [
      { kind: 'approval', id: 'waits', createdAt: '2026-12-26T10:00:00.000Z', revision: 2 },
      { kind: 'failed', id: 'failed', createdAt: '2026-12-26T10:00:00.000Z', revision: 1 },
    ],
    mailboxes: [{ id: 'fine', status: 'active' }, { id: 'broken', status: 'error' }],
  } as unknown as AppData;
  assert.deepEqual(stillOpen(data), ['waits/2026-12-26T10:00:00.000Z/2', 'broken']);
});
