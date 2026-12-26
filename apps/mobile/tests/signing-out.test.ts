import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { memory } from '../src/approval/memory.ts';
import { leavingWords, settle } from '../src/settings/signingOut.ts';
import { createUndo, type Ended } from '../src/ui/undo.ts';

const plain = 'Requests wait until someone signs in again, and notifications stop on this phone.';

test('signing out says what it means, and that typed text is lost only when there is some', () => {
  assert.equal(leavingWords(false), plain);
  assert.equal(leavingWords(true), plain + ' Text you haven’t saved will be lost.');
});

test('typed text is found in every workspace, and nothing else counts as text', () => {
  const typed = memory();
  const found = (part: string) => typed.holds(part);
  assert.equal(found('draft/'), false);
  const mine = typed.for('staging:me');
  // What the drafts keep about their own sends is no text somebody typed.
  mine.set('workspace/sends', { sends: new Map() });
  assert.equal(['request/', 'draft/', 'sender/'].some(found), false);
  mine.set('workspace/draft/b', 'Hello');
  assert.equal(found('draft/'), true);
  mine.set('workspace/draft/b', undefined);
  assert.equal(found('draft/'), false);
  mine.set('other/request/["a"]', 'Hello');
  assert.equal(found('request/'), true);
  typed.clear();
  assert.equal(found('request/'), false);
});

// The cards stay as long as the test does.
const queue = () => createUndo({ set: () => 0, clear() {} });
const offer = (undo: ReturnType<typeof createUndo>, commit: () => Promise<Ended | void>) =>
  undo.offer({ message: 'Approved', commit, undo() { assert.fail('Nothing is taken back.'); } });

test('what was just done reaches the server before the account is left', async () => {
  const undo = queue();
  let answer!: () => void;
  let told = false;
  offer(undo, async () => { await new Promise<void>(resolve => { answer = resolve; }); told = true; });
  let left: boolean | undefined;
  const leaving = settle(undo).then(ok => { left = ok; });
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(left, undefined);
  answer();
  await leaving;
  assert.deepEqual([left, told], [true, true]);
  assert.equal(undo.busy(), false);
  // Nothing waits: no reason to stay.
  assert.equal(await settle(undo), true);
});

test('a failure on the way out is seen first, and only once', async () => {
  const undo = queue();
  offer(undo, async () => ({ message: 'Couldn’t approve.', failed: true }));
  assert.equal(await settle(undo), false);
  assert.equal(undo.get()?.phase, 'failed');
  assert.equal(await settle(undo), true);
  // Another one is news again.
  undo.dismiss(undo.get()!.id);
  offer(undo, async () => ({ message: 'Couldn’t reject.', failed: true }));
  assert.equal(await settle(undo), false);
});

test('a server that doesn’t answer holds nobody back', async () => {
  const undo = queue();
  offer(undo, () => new Promise(() => {}));
  assert.equal(await settle(undo, 5), true);
});

test('no screen signs out on one tap', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.tsx'));
  for (const file of files) {
    assert.doesNotMatch(readFileSync('src/' + file, 'utf8'), /(?:onPress|action)=\{(?:\w+\.)?signOut\}/, file);
  }
});
