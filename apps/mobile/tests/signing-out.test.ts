import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { within } from '../src/approval/memory.ts';
import { NotAsked } from '../src/auth/accountTransport.ts';
import type { Opened } from '../src/drafts/contract.ts';
import { createOutbox as createDraftOutbox } from '../src/drafts/outbox.ts';
import { createDrafts } from '../src/drafts/store.ts';
import { leavingWords, patiently, settle } from '../src/settings/signingOut.ts';
import { bring, bringers, createOutbox, type Answer } from '../src/storage/outbox.ts';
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

test('an older failure neither hides a new one nor keeps anybody', async () => {
  const old = () => { const undo = queue(); undo.tell({ message: 'Couldn’t approve the first.', failed: true }); undo.tell({ message: 'Couldn’t approve the second.', failed: true }); return undo; };
  const failing = async () => ({ message: 'Couldn’t reject.', failed: true });
  // They have been there all along.
  assert.equal(await settle(old()), true);
  // So they have when the last thing that was done works.
  const fine = old();
  offer(fine, async () => ({ message: 'Approved' }));
  assert.equal(fine.get()?.phase, 'open');
  assert.equal(await settle(fine), true);

  const undo = old();
  offer(undo, failing);
  assert.equal(await settle(undo), false);
  // Somebody has to see why they are still here. The older ones come after it.
  assert.equal(undo.get()?.message, 'Couldn’t reject.');
  assert.equal(await settle(undo), true);
  undo.dismiss(undo.get()!.id);
  assert.equal(undo.get()?.message, 'Couldn’t approve the first.');

  // It is on its way already, and the older one is on screen again.
  const later = old();
  let fail = () => {};
  const id = offer(later, () => new Promise(resolve => { fail = () => resolve({ message: 'Couldn’t reject.', failed: true }); }));
  later.dismiss(id);
  assert.equal(later.get()?.message, 'Couldn’t approve the first.');
  const leaving = settle(later);
  await new Promise(setImmediate);
  fail();
  assert.deepEqual([await leaving, later.get()?.message], [false, 'Couldn’t reject.']);
});

test('a server that doesn’t answer holds nobody back', async () => {
  const undo = queue();
  offer(undo, () => new Promise(() => {}));
  assert.equal(await settle(undo, 5), true);
});

/** A phone with one save on it that the server doesn't have yet, and what the server says to it. */
function waiting() {
  const kept = createStore();
  // By itself it is never tried again.
  const box = createOutbox(kept.shelf('staging:me', 'workspace'), { clock: { set: () => 0, clear() {} } });
  const server: { asked: string[]; answer: () => Promise<Answer<number, string>> } = { asked: [], answer: async () => { throw new Error('No connection'); } };
  const courier = (kind: string) => box.courier<string, number, string>(kind, {
    deliver: value => { server.asked.push(value); return server.answer(); }, merge: (_, next) => next, after: value => value, back() { assert.fail('Nothing goes back.'); },
  });
  const leave = courier('request');
  box.put('request', 'a', 'Hello');
  return { kept, box, server, courier, leave };
}

test('what was saved and still waits reaches the server first, so nobody hears that it would be lost', async () => {
  const { kept, server, leave } = waiting();
  await patiently(bring);
  assert.equal(kept.unsaved(), true);
  // The server had trouble a moment ago, and the queue gives it a rest. On the way out there is no later.
  server.answer = async () => 'failed';
  await patiently(bring);
  assert.equal(kept.unsaved(), true);
  server.answer = async () => ({ done: 1 });
  await patiently(bring);
  assert.equal(kept.unsaved(), false);
  const { length } = server.asked;
  await patiently(bring);
  assert.equal(server.asked.length, length);
  leave();
});

test('a save that gets no answer, or that nobody can bring, holds nobody back and still counts as lost', async () => {
  const { kept, box, server, courier, leave } = waiting();
  let answer = (_: Answer<number, string>) => {};
  server.answer = () => new Promise(resolve => { answer = resolve; });
  await patiently(bring, 5);
  assert.equal(kept.unsaved(), true);
  answer('later');
  await new Promise(setImmediate);

  // Whoever brings one kind of save can leave before the others. Behind the lock there is nobody.
  server.answer = async () => 'later';
  const others = courier('inbox');
  box.put('inbox', 'b', 'Quiet hours');
  leave();
  await new Promise(setImmediate);
  server.asked = [];
  await patiently(bring);
  assert.deepEqual(server.asked, ['Quiet hours']);
  others();
  await patiently(bring);
  assert.deepEqual(server.asked, ['Quiet hours']);
  assert.equal(kept.unsaved(), true);
  // Nothing holds on to the saves of somebody who has left.
  assert.equal(bringers.size, 0);
});

test('the text of a draft whose page has closed is brought along, and a send sees to its own', async () => {
  const kept = createStore();
  const draft: Opened = { id: 'd1', mailboxId: 'box', mailbox: 'sam@example.com', version: 'v1', writtenAt: null, from: 'sam@example.com', replyTo: [], to: ['maya@example.com'],
    cc: [], bcc: [], subject: 'Offer', text: 'Hi', attachments: [], edit: { body: 'Hi', signature: null, quote: null }, canEdit: true, canDiscard: true, canSend: true,
    held: false, unconfirmed: false, again: null, earlier: false };
  const saves: string[] = [];
  let answer: (() => Promise<void>) | undefined;
  const store = createDrafts(async (_, options) => {
    const { op, body } = options!.body as { op: string; body: string };
    if (op === 'save') saves.push(body);
    if (!answer) throw new NotAsked('Offline', true);
    await answer();
    return { workspaceId: 'workspace', status: 'saved', draft: { ...draft, version: 'v' + (saves.length + 1), text: body, edit: { ...draft.edit, body } } } as never;
  }, 'workspace', undefined, { person: 'me', clock: { set: () => 0, clear() {} } });
  const drafts = queue();
  const outbox = createDraftOutbox(store, drafts, { kept: within(kept.shelf('staging:me', 'workspace'), 'typed/') });
  const screen = { open() {}, asked() {}, feel() {} };
  const type = (summary: string, about = draft) => { const editing = outbox.text(about, about)!; editing.type(next => ({ ...next, summary })); return editing; };
  outbox.start(screen);
  outbox.leave(type('Mine'));
  await patiently(bring);
  assert.equal(kept.unsaved(), true);
  answer = async () => {};
  await patiently(bring);
  assert.deepEqual([kept.unsaved(), saves.at(-1)], [false, 'Mine']);

  // Sent with the last words still on their way. They are waited for, and not saved a second time.
  let done = () => {};
  answer = () => new Promise(resolve => { done = resolve; });
  const { length } = saves;
  const editing = type('Yours');
  outbox.send([{ draft, editing }]);
  outbox.leave(editing);
  const leaving = patiently(bring);
  await new Promise(setImmediate);
  assert.equal(kept.unsaved(), true);
  done();
  await leaving;
  assert.deepEqual([kept.unsaved(), saves.slice(length)], [false, ['Yours']]);

  // The words of a draft that is being thrown away are not saved to it first.
  answer = undefined;
  const last = type('Never mind', { ...draft, id: 'd3' });
  outbox.discard([{ draft: { ...draft, id: 'd3' }, editing: last }]);
  outbox.leave(last);
  await patiently(bring);
  assert.equal(saves.length, length + 1);
  drafts.undo(drafts.get()!.id);
  await patiently(bring);
  assert.equal(saves.at(-1), 'Never mind');
  last.drop();
  saves.splice(length + 1);

  // Behind the lock nothing is asked.
  outbox.leave(type('Later', { ...draft, id: 'd2' }));
  await new Promise(setImmediate);
  await patiently(bring);
  assert.deepEqual(saves.slice(length), ['Yours', 'Later', 'Later']);
  outbox.stop();
  await patiently(bring);
  assert.equal(saves.length, length + 3);
});

test('the question comes after what waits had its chance', () => {
  assert.match(readFileSync('src/settings/SignOut.tsx', 'utf8'), /await patiently\(bring\);[^]+set\('asking'\)/);
});

test('no screen signs out on one tap', () => {
  // Every screen hands it to the one place that asks. None calls it, or gives it to something that is tapped.
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.tsx') && file !== 'settings/SignOut.tsx');
  for (const file of files) {
    const text = readFileSync('src/' + file, 'utf8');
    assert.doesNotMatch(text, /\bsignOut\s*(?:\?\.\s*)?\(/, file);
    for (const [, name] of text.matchAll(/(\w+)=\{[^{}]*\bsignOut\b[^{}]*\}/g)) assert.ok(['signOut', 'onExit'].includes(name), file + ': ' + name);
  }
  // The page that gets it as its way out has another button for it in a preview only.
  assert.match(readFileSync('src/settings/Preferences.tsx', 'utf8'), /\{preview \? <Finish [^>]*action=\{onExit\} \/> : <SignOut signOut=\{onExit\} \/>\}/);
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
