/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { cellKeys, firstRows, nextRows } from '../src/ui/rows.ts';

const go = (before: string[], ...after: string[][]) => after.reduce(nextRows, firstRows(before));
const names = (set: ReadonlySet<string>) => [...set];

test('the cells are named as the list names them', () => {
  assert.deepEqual(cellKeys([{ key: 'approval', data: ['a', 'b'] }, { data: ['c'] }], item => item),
    ['approval:header', 'approval:a', 'approval:b', '1:header', '1:c']);
});

test('a warm list and a list that waited for data both fade in without moving', () => {
  const keys = ['approval:header', 'approval:a', 'approval:b'];
  const warm = firstRows(keys);
  const cold = go([], [], keys);
  assert.deepEqual(cold, warm);
  assert.equal(cold.fade, true);
  assert.equal(cold.glide, false);
  assert.equal(firstRows([]).fade, false);
  const later = nextRows(cold, [...keys, 'approval:c']);
  assert.equal(later.fade, false);
  assert.equal(later.glide, false);
  const arrival = nextRows(later, ['approval:header', 'approval:d', ...later.keys.slice(1)]);
  assert.equal(arrival.fade, false);
  assert.equal(arrival.glide, true);
  assert.deepEqual(names(arrival.come), ['approval:d']);
});

test('a decided row closes, and Undo opens it in the same place', () => {
  for (const at of [0, 1, 2]) {
    const all = ['a', 'b', 'c'];
    const rest = all.filter((_, i) => i !== at);
    const left = go(all, rest);
    assert.deepEqual([names(left.gone), names(left.come), left.glide], [[all[at]], [], true]);
    const undone = nextRows(left, all);
    assert.deepEqual([names(undone.gone), names(undone.come), undone.glide], [[], [all[at]], true]);
  }
  // The last one, with its heading.
  const empty = go(['h', 'a'], []);
  assert.deepEqual(names(empty.gone), ['h', 'a']);
  assert.deepEqual(names(nextRows(empty, ['h', 'a']).come), ['h', 'a']);
});

test('a new request pushes the others down, and the first draw is still', () => {
  assert.deepEqual(names(go(['b', 'c'], ['a', 'b', 'c']).come), ['a']);
  assert.equal(go(['b', 'c'], ['a', 'b', 'c']).moved, true);
  assert.deepEqual(names(firstRows(['a', 'b']).come), []);
  // From an empty list, or from the page that was loading.
  assert.deepEqual(names(go([], ['a', 'b']).come), []);
  assert.equal(go([], ['a', 'b']).moved, false);
});

test('older rows that are loaded at the end are just there', () => {
  const more = go(['a', 'b'], ['a', 'b', 'c', 'd']);
  assert.deepEqual(names(more.come), []);
  assert.equal(more.moved, false);
});

test('another list, after a search or a filter, does not move', () => {
  const other = go(['a', 'b'], ['x', 'y']);
  assert.deepEqual([names(other.come), names(other.gone), other.glide], [[], [], false]);
  const all = Array.from({ length: 30 }, (_, i) => 'row' + i);
  const cleared = go(all, all.slice(3, 5), all);
  assert.deepEqual([names(cleared.come), cleared.glide], [[], false]);
});

test('the same rows again change nothing', () => {
  const start = firstRows(['a', 'b']);
  assert.equal(nextRows(start, ['a', 'b']), start);
});

test('a tap is only held back when what stayed moved', () => {
  assert.equal(go(['a', 'b', 'c'], ['a', 'b']).moved, false);
  assert.equal(go(['a', 'b', 'c'], ['b', 'c']).moved, true);
});
