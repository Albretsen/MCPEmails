import test from 'node:test';
import assert from 'node:assert/strict';
import { choiceFor, choicesFor, modeFor, resolveMode } from './sending-rule.mjs';
import { sendingRollout, mobileRuleFlags } from './sending-rollout.ts';

test('stored policies round trip, including saved chat during a pause', () => {
  for (const mode of ['dashboard', 'inline', 'chat', 'off']) {
    for (const enabled of [false, true]) {
      const choice = choiceFor(resolveMode(mode, false));
      assert.ok(choicesFor(mode, enabled).includes(choice));
      assert.equal(modeFor(choice, mode === 'inline'), mode);
      assert.equal(choicesFor(mode, enabled).includes('chat'), enabled || mode === 'chat');
    }
  }
  assert.throws(() => modeFor('future', false));
  for (const mode of ['future', undefined, null, '', 1]) {
    assert.equal(resolveMode(mode, true), 'dashboard');
    assert.equal(resolveMode(mode, false), 'off');
  }
});

test('independent workspace canaries and rollback omit the extension for legacy snapshots', () => {
  const env = { SENDING_RULE_WEB: 'all', SENDING_RULE_IOS: 'a, b', SENDING_RULE_ANDROID: 'true' };
  assert.deepEqual(sendingRollout('b', env), { web: true, ios: true, android: false });
  assert.deepEqual(mobileRuleFlags(sendingRollout('ab', env)), {});
  assert.deepEqual(mobileRuleFlags(sendingRollout('a', { SENDING_RULE_ANDROID: 'all' })),
    { sendingRuleV2: { ios: false, android: true } });
  assert.deepEqual(sendingRollout('a', {}), { web: false, ios: false, android: false });
});
