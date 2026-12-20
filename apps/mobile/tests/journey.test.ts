import assert from 'node:assert/strict';
import test from 'node:test';
import { createJourney, duration, prompts } from '../src/journey/funnel.ts';

function harness() {
  const events: Parameters<Parameters<typeof createJourney>[1]>[0][] = [];
  let time = 12345;
  const journey = createJourney('ios', event => events.push(event), () => time);
  return { events, journey, advance: (ms: number) => { time += ms; } };
}

test('personalization works without opt-in and earlier actions are never uploaded', () => {
  const { events, journey } = harness();
  journey.select('summary');
  journey.step('register');
  assert.equal(journey.goal(), 'summary');
  assert.match(prompts.summary, /Don’t change/);
  assert.deepEqual(events, []);
  journey.allow(true);
  journey.step('created');
  journey.connected(true, true);
  journey.step('review');
  assert.deepEqual(events, [{ v: 1, platform: 'ios', event: 'consent_granted', intent: 'none', elapsed: 'under_15s' }]);
});

test('each step counts once; only simultaneous verified connections activate', () => {
  const { events, journey, advance } = harness();
  journey.allow(true);
  journey.select('reply');
  journey.step('sample');
  journey.select('invoice');
  assert.equal(journey.goal(), 'invoice');
  journey.step('register');
  journey.step('register');
  journey.step('created');
  journey.connected(true, false);
  journey.connected(false, true);
  assert.ok(!events.some(item => item.event === 'activated'));
  advance(48000);
  journey.connected(true, true);
  journey.connected(true, true);
  journey.step('review');
  assert.deepEqual(events.map(item => item.event), ['consent_granted', 'sample_started', 'sample_completed',
    'signup_started', 'signup_completed', 'inbox_connected', 'assistant_connected', 'activated', 'review_completed']);
  assert.deepEqual(events.at(-2), { v: 1, platform: 'ios', event: 'activated', intent: 'reply', elapsed: '30_59s' });
});

test('withdrawal immediately stops reporting and session reset forgets the goal', () => {
  const { events, journey } = harness();
  journey.allow(true);
  journey.select('reply');
  journey.allow(false);
  journey.step('sample');
  journey.step('register');
  journey.step('created');
  journey.connected(true, true);
  assert.equal(events.length, 2);
  journey.reset();
  assert.equal(journey.goal(), undefined);
  assert.equal(journey.enabled(), false);
});

test('wall time buckets handle clock changes and exact boundaries', () => {
  assert.deepEqual([-1, 14999, 15000, 30000, 60000, 300000].map(duration),
    ['unknown', 'under_15s', '15_29s', '30_59s', '1_4m', '5m_plus']);
});

test('a different sample cannot complete the first task or upload a second choice', () => {
  const { events, journey } = harness();
  journey.allow(true);
  journey.select('reply');
  journey.select('summary');
  journey.step('sample');
  journey.step('register');
  assert.equal(journey.goal(), 'summary');
  assert.deepEqual(events.map(e => [e.event, e.intent]), [
    ['consent_granted', 'none'], ['sample_started', 'reply'], ['signup_started', 'reply'],
  ]);
});
