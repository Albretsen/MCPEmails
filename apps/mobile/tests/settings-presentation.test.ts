import assert from 'node:assert/strict';
import test from 'node:test';
import { canSelect, health, samePreferences, sampleSettings } from '../src/settings/presentation.ts';

test('preview settings cannot outlive their navigation session', () => {
  const sample = sampleSettings();
  sample.mailboxes[0].policy = 'inline';
  sample.mailboxes[0].notifications.enabled = false;
  assert.equal(sampleSettings().mailboxes[0].policy, 'dashboard');
  assert.equal(sampleSettings().mailboxes[0].notifications.enabled, true);
  assert.equal(sample.mailboxes.every(box => /@example\.(com|org)$/.test(box.email)), true);
});

test('approval controls respect mailbox, workspace and session restrictions', () => {
  const data = sampleSettings();
  const [box, restricted] = data.mailboxes;
  assert.equal(canSelect(data, box, 'dashboard'), true);
  assert.equal(canSelect(data, restricted, 'inline'), false);
  assert.equal(canSelect({ ...data, canWrite: false }, box, 'inline'), false);
  assert.equal(canSelect({ ...data, chatEnabled: false }, box, 'chat'), false);
  assert.equal(canSelect({ ...data, chatEnabled: false }, box, 'dashboard'), true);
  assert.equal(health('unexpected'), 'Check connection');
});

test('notification conflict detection includes details, hours and timezone', () => {
  const { notifications } = sampleSettings().mailboxes[0];
  const current = { ...notifications, quietStart: 1320, quietEnd: 0, quietTimezone: 'Europe/Oslo' };
  assert.equal(samePreferences(current, { ...current }), true);
  for (const change of [{ enabled: false }, { payloadMode: 'rich' as const }, { quietStart: 1200 },
    { quietEnd: 5 }, { quietTimezone: 'UTC' }]) {
    assert.equal(samePreferences(current, { ...current, ...change }), false);
  }
});
