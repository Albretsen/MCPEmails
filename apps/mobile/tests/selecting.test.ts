import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AppData, AttentionItem } from '../src/settings/contract.ts';
import { createSelecting } from '../src/settings/selecting.ts';

const row = (id: string, more: Partial<AttentionItem> = {}): AttentionItem => ({
  kind: 'approval', id, mailboxId: 'main', revision: 1, createdAt: '2026-12-26T10:00:00Z', subject: id, recipients: ['maya@example.com'], canDecide: true,
  draft: { subject: id, body: 'Hi', to: ['maya@example.com'], cc: [], bcc: [], sendAt: null }, ...more,
});
const [a, b, c] = ['a', 'b', 'c'].map(id => row(id));

/** The list. It looks at the selection each time it is drawn: when one of them has changed. */
function list(first: AttentionItem[]) {
  const told: string[] = [];
  const selecting = createSelecting(message => { told.push(message); });
  let rows = first;
  const data = () => ({ user: { id: 'me', email: '' }, workspaceId: 'w', canWrite: true, noDelivery: false, activity: [],
    mailboxes: [{ id: 'main', email: 'alex@example.com' }], attention: rows }) as unknown as AppData;
  const show = (next: AttentionItem[]) => { rows = next; selecting.look(data()); };
  const stop = selecting.subscribe(() => queueMicrotask(() => selecting.look(data())));
  return { ...selecting, told, show, close: stop,
    /** Out of the list at the tap, as decisionQueue.ts does it. */
    decide: (items: AttentionItem[]) => selecting.take(items, async () => { show(rows.filter(item => !items.includes(item))); return true; }),
    chosen: () => selecting.get().keys?.map(key => (JSON.parse(key) as string[])[1]),
    notice: () => selecting.get().notice?.message };
}

test('holding a row starts a selection with exactly that revision and later taps add or remove rows', () => {
  const p = list([a, b, c]);
  p.toggle(b);
  assert.deepEqual(p.chosen(), ['b']);
  p.toggle(a);
  assert.deepEqual(p.chosen(), ['b', 'a']);
  p.toggle(a);
  assert.deepEqual(p.chosen(), ['b']);
  p.show([a, { ...b, revision: 2 }, c]);
  assert.equal(p.chosen(), undefined);
  p.close();
});

test('one that Undo brought back is followed like any other, once it is selected again', async () => {
  const p = list([a, b, c]);
  p.choose([a, b]);
  await p.decide([b]);
  // This person did that. It is no news.
  assert.deepEqual([p.chosen(), p.notice(), p.told], [['a'], undefined, []]);
  p.show([a, b, c]);
  p.toggle(b);
  assert.deepEqual(p.chosen(), ['a', 'b']);
  // Now it changes on the computer.
  p.show([a, { ...b, revision: 2 }, c]);
  assert.deepEqual([p.chosen(), p.notice()], [['a'], '1 left out: changed since you looked']);
});

test('a selection whose last request left by itself is over, and the card says why', async () => {
  const p = list([a, b, c]);
  p.choose([]);
  // Nothing is selected yet. That is how it starts.
  p.show([a, b]);
  assert.deepEqual([p.chosen(), p.told], [[], []]);
  p.choose([a, b]);
  await p.decide([a]);
  p.show([a, b]);
  p.toggle(b);
  p.toggle(a);
  assert.deepEqual(p.chosen(), ['a']);
  p.show([{ ...a, revision: 2 }, b]);
  assert.deepEqual([p.chosen(), p.notice(), p.told], [undefined, undefined, ['Nothing left in your selection: changed since you looked']]);
});

test('what still waits stays selected, with what left and why, until somebody goes on', () => {
  const p = list([a, b, c]);
  p.choose([a, b, c]);
  p.show([{ ...a, revision: 2 }, b, c]);
  assert.equal(p.notice(), '1 left out: changed since you looked');
  // Another one, a moment later: both are said.
  p.show([{ ...a, revision: 2 }, { ...b, canDecide: false }, c]);
  assert.deepEqual([p.chosen(), p.notice()], [['c'], '2 left out: changed since you looked (1), not yours to decide (1)']);
  p.toggle(a);
  assert.deepEqual([p.chosen(), p.notice()], [['c', 'a'], undefined]);
});

test('a face that wasn’t recognized keeps the selection, and all of it decided ends it', async () => {
  const p = list([a, b, c]);
  p.choose([a, b]);
  await p.take([a, b], async () => false);
  assert.deepEqual([p.chosen(), p.notice()], [['a', 'b'], undefined]);
  // One of them changes while the phone looks who it is. That is said right after it.
  await p.take([a, b], async () => { p.show([a, { ...b, revision: 2 }, c]); return false; });
  await undefined;
  assert.deepEqual([p.chosen(), p.notice()], [['a'], '1 left out: changed since you looked']);
  await p.decide([a]);
  assert.deepEqual([p.chosen(), p.notice(), p.told], [undefined, undefined, []]);
});

test('whoever draws the list hears of every change, for as long as they listen', () => {
  const p = list([a, b]);
  p.close();
  let drawn = p.get();
  const leave = p.subscribe(() => { drawn = p.get(); });
  for (const change of [() => p.choose([a]), () => p.toggle(b), () => p.show([{ ...a, revision: 2 }, b]), () => p.stop()]) {
    change();
    assert.equal(drawn, p.get());
  }
  assert.deepEqual(drawn, {});
  leave();
  p.choose([b]);
  assert.deepEqual(drawn, {});
});
