/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../src/auth/session.ts';
import { destination, previewScenario, heldSamples, reduceAttention, sample, scenarios } from '../src/attention/model.ts';

test('only the explicit development links start the isolated preview', () => {
  for (const scheme of ['com.mcpemails.staging', 'com.mcpemails.mobile.dev', 'mcpemails-dev']) {
    const root = scheme + '://preview/attention';
    assert.equal(previewScenario(root, true), 'populated');
    for (const scenario of [...scenarios, ...heldSamples]) {
      assert.equal(previewScenario(root + '/' + scenario, true), scenario);
      assert.equal(previewScenario(root + '/' + scenario, false), null);
    }
    for (const suffix of ['?email=x', '#clear', '/unknown', '/clear?code=x', '/../settings', '/clear/']) {
      assert.equal(previewScenario(root + suffix, true), null);
    }
  }
  for (const url of [null, 'mcpemails-dev://auth/callback?code=test', 'https://preview/attention', 'example://preview/attention']) {
    assert.equal(previewScenario(url, true), null);
  }
});

test('sample data contains only fictional addresses and actionable attention items', () => {
  const { items, recent } = sample('populated');
  assert.deepEqual(items.map(item => item.kind), ['approval', 'approval', 'failed', 'disconnected']);
  const all = [...items, ...recent];
  assert.ok(all.every(item => /@example\.(org|com)$/.test(item.mailbox)));
  assert.equal(new Set(all.map(item => item.id)).size, all.length);
});

test('simulated resolution is idempotent, moves each item into activity, then shows all clear', () => {
  const original = sample('populated');
  let state = original;
  for (const item of original.items) {
    const action = item.kind === 'approval'
      ? { type: 'decide', target: item, decision: 'approved' } as const
      : { type: 'resolve', target: item } as const;
    state = reduceAttention(state, action);
    assert.equal(state.recent[0].id, item.id);
    assert.equal(state.recent[0].time, 'Just now');
    assert.equal(reduceAttention(state, action), state);
    assert.equal(state.scenario, state.items.length ? 'populated' : 'clear');
  }
  assert.equal(state.items.length, 0);
  assert.equal(state.recent.length, original.items.length + original.recent.length);
  assert.deepEqual(reduceAttention(state, { type: 'select', scenario: 'populated' }), sample('populated', 1));
});

test('retry recovers from an offline or error example without inventing an empty state', () => {
  for (const scenario of ['error', 'offline'] as const) {
    const state = reduceAttention(sample(scenario), { type: 'retry' });
    assert.equal(state.scenario, 'loading');
    assert.deepEqual(reduceAttention(state, { type: 'ready' }), sample('populated', 2));
    const cleared = reduceAttention(state, { type: 'select', scenario: 'clear' });
    assert.equal(reduceAttention(cleared, { type: 'ready' }), cleared);
  }
});

test('pull to refresh preserves resolutions including concurrent and empty states', () => {
  const start = sample('populated');
  const refreshing = reduceAttention(start, { type: 'refresh' });
  assert.ok(refreshing.refreshing);
  assert.equal(reduceAttention(refreshing, { type: 'refresh' }), refreshing);
  const resolve = { type: 'resolve', target: start.items[2] } as const;
  const done = reduceAttention(reduceAttention(refreshing, resolve), { type: 'ready' });
  assert.deepEqual(done, reduceAttention(start, resolve));
  const clear = sample('clear');
  assert.deepEqual(reduceAttention(reduceAttention(clear, { type: 'refresh' }), { type: 'ready' }), clear);
});

test('preview URLs cannot interrupt authentication, impersonate a user or replace a secure prompt', () => {
  assert.equal(destination('submitting', true, true), 'signIn');
  for (const status of ['restoring', 'unlocking', 'signingOut'] as const) {
    assert.equal(destination(status, true, true), 'session');
  }
  for (const status of ['signedOut', 'locked', 'offline', 'signedIn'] as const) {
    assert.equal(destination(status, true, true), 'preview');
  }
  assert.equal(destination('locked', false, true), 'session');
  assert.equal(destination('signedOut', true, false), 'signIn');
  assert.equal(destination('signedIn', true, false), 'home');
});

test('only a valid session opens the account home, guest state stays isolated through relock', async () => {
  const user = { email: 'casey@example.com', id: 'demo', access: 'short', refresh: 'rotate', expiresAt: 3600000 };
  let saved: { id: string; refresh: string; lock: boolean } | null = null;
  const session = createSession({
    authenticate: async () => user,
    refresh: async () => user,
    revoke: async () => {},
  }, {
    save: async value => { saved = value; },
    load: async () => saved,
    remove: async () => { saved = null; },
    verify: async () => true,
  });
  const route = (preview = false) => destination(session.snapshot().status, preview, true);
  await session.retry();
  assert.equal(route(), 'signIn');
  assert.equal(route(true), 'preview');
  assert.equal(saved, null);
  const pending = session.signIn(user.email, 'unused');
  assert.equal(route(true), 'signIn');
  await pending;
  assert.equal(route(), 'home');
  assert.equal(session.consumeFreshSignIn(), true);
  await session.setLockEnabled(true);
  assert.equal(route(true), 'preview');
  session.lockForPreview();
  assert.equal(route(true), 'preview');
  assert.equal(route(), 'session');
  assert.equal(session.snapshot().email, null);
  await session.unlock();
  assert.equal(route(), 'home');
  assert.equal(session.consumeFreshSignIn(), false);
  await session.signOut();
  assert.equal(route(), 'signIn');
  assert.equal(saved, null);
});

test('an in-flight renewal cannot unlock a protected account behind a guest preview', async () => {
  const user = { email: 'casey@example.com', id: 'demo', access: 'short', refresh: 'rotate', expiresAt: 300_000 };
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  const session = createSession({
    authenticate: async () => user,
    refresh: async () => {
      if (++calls > 1) await gate;
      return user;
    },
    revoke: async () => {},
  }, {
    save: async () => {},
    load: async () => ({ id: user.id, refresh: user.refresh, lock: true }),
    remove: async () => {},
    verify: async () => true,
  });
  await session.unlock();
  const pending = session.checkExpiry(user.expiresAt);
  session.lockForPreview();
  assert.equal(session.snapshot().status, 'locked');
  release();
  await pending;
  assert.equal(session.snapshot().email, null);
  assert.equal(session.snapshot().status, 'locked');
  assert.equal(calls, 2);
});

test('walkthrough starts clear, arrives once, can be dismissed without deciding and replayed', () => {
  const initial = sample('walkthrough');
  assert.equal(initial.scenario, 'clear');
  assert.equal(initial.items.length, 0);
  const arrival = { type: 'incoming', generation: initial.generation } as const;
  const arrived = reduceAttention(initial, arrival);
  const [item] = arrived.items;
  assert.equal(item.id, 'design');
  assert.equal(item.eventId, undefined);
  assert.equal(arrived.notification, item.revision);
  assert.equal(reduceAttention(arrived, arrival), arrived);
  const dismissed = reduceAttention(arrived, { type: 'dismiss', revision: item.revision });
  assert.equal(dismissed.notification, null);
  assert.deepEqual(dismissed.items, arrived.items);
  const replay = reduceAttention(dismissed, { type: 'select', scenario: 'walkthrough' });
  assert.equal(reduceAttention(replay, arrival), replay);
  const next = reduceAttention(replay, { ...arrival, generation: replay.generation });
  assert.notEqual(next.items[0].revision, item.revision);
  assert.equal(reduceAttention(next, { type: 'decide', target: item, decision: 'approved' }), next);
  assert.equal(reduceAttention(next, { type: 'dismiss', revision: item.revision }), next);
});

test('desktop request identity survives repeated deliveries and out-of-order peer decisions', () => {
  const incoming = { type: 'incoming', generation: 0, eventId: 'desktop-1' } as const;
  const start = sample('clear');
  assert.equal(reduceAttention(start, { ...incoming, eventId: 'arbitrary' }), start);
  const first = reduceAttention(start, incoming);
  const second = reduceAttention(first, { ...incoming, eventId: 'desktop-2' });
  assert.equal(second.items.length, 2);
  assert.equal(reduceAttention(second, incoming), second);
  const delayed = { type: 'decide', target: first.items[0], decision: 'approved' } as const;
  const peer = { type: 'peer', eventId: 'desktop-1', decision: 'rejected', generation: 0 } as const;
  const updated = reduceAttention(second, peer);
  assert.equal(updated.recent[0].outcome, 'Rejected');
  assert.equal(updated.notification, second.items[0].revision);
  assert.equal(updated.items[0].eventId, 'desktop-2');
  assert.equal(reduceAttention(updated, delayed), updated);
  assert.equal(reduceAttention(updated, peer), updated);
  const final = reduceAttention(updated, { ...delayed, target: second.items[0] });
  assert.equal(final.scenario, 'clear');
  assert.equal(final.notification, null);
  assert.equal(reduceAttention(final, incoming), final);
  assert.deepEqual(final.recent.slice(0, 2).map(row => row.id), ['desktop-2', 'desktop-1']);
});

test('edited schedule is snapshotted into sample activity without touching other issues', () => {
  const state = sample('populated');
  const [design, print, problem] = state.items;
  assert.ok(print.scheduled);
  const scheduled = new Date(print.scheduled);
  assert.equal(scheduled.getHours(), 9);
  scheduled.setHours(14);
  assert.equal(reduceAttention(state, { type: 'resolve', target: design }), state);
  assert.equal(reduceAttention(state, { type: 'decide', target: problem, decision: 'approved' }), state);
  const edited = {
    title: 'Updated print estimate', summary: 'Please quote 150 copies.', mailbox: 'studio@example.org',
    recipient: 'theo@example.com', cc: 'sam@example.com', bcc: 'alex@example.com',
    scheduled: scheduled.toISOString(), attachments: ['Print brief.txt'],
  };
  const action = { type: 'decide', target: print, decision: 'scheduled', edited } as const;
  const result = reduceAttention(state, action);
  assert.equal(result.recent[0].outcome, 'Scheduled');
  assert.equal(result.recent[0].title, edited.title);
  assert.equal(result.recent[0].mailbox, edited.mailbox);
  assert.deepEqual(result.recent[0].draft, edited);
  edited.attachments.pop();
  assert.deepEqual(result.recent[0].draft?.attachments, ['Print brief.txt']);
  assert.deepEqual(result.items, state.items.filter(row => row.id !== print.id));
  assert.equal(reduceAttention(result, action), result);
  const reset = reduceAttention(result, { type: 'select', scenario: 'populated' });
  assert.equal(reduceAttention(reset, action), reset);
});

test('a desktop arrival cancels the automatic fallback and stale callbacks cannot cross scenarios', () => {
  const state = sample('walkthrough');
  const desktop = { type: 'incoming', generation: 0, eventId: 'desktop-3' } as const;
  const next = reduceAttention(state, desktop);
  assert.equal(reduceAttention(next, { type: 'incoming', generation: 0 }), next);
  const reset = reduceAttention(next, { type: 'select', scenario: 'clear' });
  assert.equal(reduceAttention(reset, desktop), reset);
  assert.equal(reduceAttention(reset, { ...desktop, generation: reset.generation }), reset);
  const populated = sample('populated');
  assert.equal(reduceAttention(populated, desktop), populated);
});
