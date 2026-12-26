import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { leavingWords, settle } from '../src/settings/signingOut.ts';
import { createStore } from '../src/storage/store.ts';
import { createUndo, type Ended } from '../src/ui/undo.ts';

const plain = 'Requests wait until someone signs in again, and notifications stop on this phone.';

test('signing out says what it means, and that changes are lost only when there are some', () => {
  assert.equal(leavingWords(false), plain);
  assert.equal(leavingWords(true), plain + ' Changes that are only on this phone will be lost.');
});

test('typed text is found in every workspace, and nothing else counts as text', async () => {
  const kept = createStore();
  assert.equal(kept.unsaved(), false);
  const mine = kept.shelf('staging:me', 'workspace');
  // What the drafts keep about their own sends is no text somebody typed, and neither is what the server said.
  mine.set('typed/sends', { sends: new Map(), toJSON: () => undefined });
  mine.set('copy/data', { attention: [] });
  assert.equal(kept.unsaved(), false);
  mine.set('typed/draft/b', 'Hello');
  assert.equal(kept.unsaved(), true);
  mine.set('typed/draft/b', undefined);
  assert.equal(kept.unsaved(), false);
  kept.shelf('staging:me', 'other').set('typed/request/["a"]', 'Hello');
  assert.equal(kept.unsaved(), true);
  await kept.wipe();
  assert.equal(kept.unsaved(), false);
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

test('whoever ends a session, its notifications go with it', () => {
  const steps = (file: string, name: string) => new RegExp(name + '\\(\\) \\{([^}]+)\\}').exec(readFileSync('src/' + file, 'utf8'))![1];
  const remove = steps('auth/useAuth.ts', 'async remove');
  assert.ok(remove.includes('pushSessionEnded()') && remove.includes('SecureStore.deleteItemAsync(key)'));
  const ended = steps('notifications/useApprovalPush.ts', 'function pushSessionEnded');
  // The answer about a last decision can still come in after that. Then the icon and the widget say nothing about it.
  for (const step of ['grants.revoke()', 'outside.clear()', 'badge.clear()', 'return controller.sessionEnded()']) assert.ok(ended.includes(step), step);
  assert.ok(steps('launch/useLaunch.ts', 'function clearLaunch').includes('outside.clear()'));
});
