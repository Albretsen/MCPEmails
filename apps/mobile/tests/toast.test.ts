/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import { reduceAttention, sample } from '../src/attention/model.ts';

test('a delayed dismissal cannot clear the next toast with the same wording', () => {
  const initial = sample('populated');
  const first = reduceAttention(initial, { type: 'decide', target: initial.items[0], decision: 'approved' });
  const late = { type: 'clearReceipt', activity: first.recent[0] } as const;
  const next = reduceAttention(first, { type: 'decide', target: first.items[0], decision: 'approved' });
  assert.ok(first.receipt);
  assert.equal(next.receipt, first.receipt);
  assert.equal(reduceAttention(next, late), next);
  const dismiss = { type: 'clearReceipt', activity: next.recent[0] } as const;
  const cleared = reduceAttention(next, dismiss);
  assert.equal(cleared.receipt, null);
  assert.equal(reduceAttention(cleared, dismiss), cleared);
  assert.equal(cleared.recent, next.recent);
});
