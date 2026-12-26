/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import { reduceAttention, sample, type AttentionState } from '../src/attention/model.ts';

// Undo in the examples (attention/Navigation.tsx). The real one is settings/decisionQueue.ts.
const decide = (state: AttentionState, index: number, decision: 'approved' | 'rejected' = 'approved') =>
  reduceAttention(state, { type: 'decide', target: state.items[index], decision });
const ids = (state: AttentionState) => state.items.map(item => item.id);

test('undo puts a request back where it was, and nothing in Activity says that it was decided', () => {
  const before = sample('populated');
  for (const index of [0, 1]) {
    const item = before.items[index];
    const decided = decide(before, index);
    assert.equal(decided.items.includes(item), false);
    assert.equal(decided.recent[0].id, item.id);
    const back = reduceAttention(decided, { type: 'undo', item, before });
    assert.deepEqual(back, before);
    // Once is enough.
    assert.equal(reduceAttention(back, { type: 'undo', item, before }), back);
  }
});

test('the last one comes back to an empty list', () => {
  const populated = sample('populated');
  const before = { ...populated, items: populated.items.slice(0, 1) };
  const decided = decide(before, 0);
  assert.equal(decided.scenario, 'clear');
  assert.deepEqual(reduceAttention(decided, { type: 'undo', item: before.items[0], before }), before);
});

test('undo leaves alone what came and what was handled in the meantime', () => {
  const before = { ...sample('populated'), desktop: true };
  const [first, second] = before.items;
  const eventId = '4a6b2a10-8f3e-4c53-9a77-3f0a8f1f7c01';
  let state = decide(before, 0);
  state = decide(state, 0, 'rejected');
  const arrived = reduceAttention(state, { type: 'incoming', generation: state.generation, eventId });
  const back = reduceAttention(arrived, { type: 'undo', item: first, before });
  assert.ok(back.items.includes(first));
  assert.ok(!ids(back).includes(second.id));
  assert.deepEqual(back.recent.map(row => row.id).slice(0, 2), [second.id, sample('populated').recent[0].id]);
  // What came is at the top, as everywhere.
  assert.deepEqual(back.items.filter(item => !before.items.includes(item)), arrived.items.filter(item => !before.items.includes(item)));
});

test('undo of another round changes nothing', () => {
  const before = sample('populated');
  const next = reduceAttention(decide(before, 0), { type: 'select', scenario: 'populated' });
  assert.equal(reduceAttention(next, { type: 'undo', item: before.items[0], before }), next);
});

test('only a decision on the sample computer is said by the state itself', () => {
  const before = { ...sample('populated') };
  assert.equal(decide(before, 0).receipt, null);
  const shared = { ...before, items: before.items.map((item, i) => i ? item : { ...item, eventId: 'shared' }) };
  const peer = reduceAttention(shared, { type: 'peer', eventId: 'shared', decision: 'approved', generation: shared.generation });
  assert.deepEqual(peer.receipt, { title: before.items[0].title, message: 'Approved on another device' });
});
