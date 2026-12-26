import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { destination } from '../src/attention/model.ts';
import { createSession } from '../src/auth/session.ts';
import { createStore } from '../src/storage/store.ts';

test('typed text is there for the same account only, until sign-out', () => {
  const held = createStore();
  const mine = held.shelf('staging:me', 'w');
  mine.set('typed/draft/a', 'Hello');
  mine.set('typed/draft/b', 'Bye');
  mine.set('typed/request/c', 'Hi');
  assert.deepEqual(held.shelf('staging:me', 'w').all('typed/draft/'), ['Hello', 'Bye']);
  mine.set('typed/draft/a', undefined);
  assert.equal(mine.get('typed/draft/a'), undefined);
  const theirs = held.shelf('staging:other', 'w');
  assert.deepEqual(theirs.all(''), []);
  // A late write by a screen of the first account goes nowhere.
  mine.set('typed/draft/a', 'Secret');
  assert.deepEqual(held.shelf('staging:other', 'w').all(''), []);
  assert.deepEqual(held.shelf('staging:me', 'w').all(''), []);
  held.shelf('staging:me', 'w').set('typed/draft/a', 'Hello');
  void held.wipe();
  assert.deepEqual(held.shelf('staging:me', 'w').all(''), []);
});

test('typed text and the place reach the phone only through the store, which encrypts them', () => {
  for (const file of ['approval/memory', 'approval/unsaved', 'navigation/place', 'storage/start', 'storage/outbox', 'storage/store']) {
    assert.doesNotMatch(readFileSync('src/' + file + '.ts', 'utf8'), /SecureStore|AsyncStorage|file-system|import .*expo/, file);
  }
  const phone = readFileSync('src/storage/kept.ts', 'utf8');
  assert.match(phone, /lock: async \(bytes, key\) => \(await aesEncryptAsync\(/);
  assert.match(phone, /WHEN_UNLOCKED_THIS_DEVICE_ONLY/);
  // Out of iCloud and of every backup.
  assert.match(phone, /native\?\.exclude\(folder\.uri\)/);
  assert.match(readFileSync('app.json', 'utf8'), /"allowBackup": false/);
});

test('a lock takes every screen away and leaves the typed text, only for the same person', async () => {
  const user = { email: 'casey@example.com', id: 'casey', access: 'short', refresh: 'rotate', expiresAt: Date.now() + 3600000 };
  let saved: { id: string; refresh: string; lock: boolean } | null = null;
  const written: unknown[] = [];
  const session = createSession({ authenticate: async () => user, refresh: async () => user, revoke: async () => {} }, {
    save: async value => { written.push(value); saved = value; }, load: async () => saved, remove: async () => { saved = null; }, verify: async () => true,
  });
  const screen = () => destination(session.snapshot().status, false, true);
  const held = createStore();
  await session.retry();
  await session.signIn(user.email, 'unused');
  await session.setLockEnabled(true);
  held.shelf('staging:casey', 'w').set('typed/draft/a', 'Typed before the lock');
  session.background(Date.now());
  // Nothing of the account is mounted, so nothing can be read, pressed or sent.
  assert.equal(session.snapshot().status, 'locked');
  assert.equal(screen(), 'session');
  assert.equal(session.snapshot().userId, null);
  session.foreground(Date.now() + 61_000);
  assert.equal(screen(), 'session');
  await session.unlock();
  assert.equal(screen(), 'home');
  assert.equal(held.shelf('staging:' + session.snapshot().userId, 'w').get('typed/draft/a'), 'Typed before the lock');
  assert.doesNotMatch(JSON.stringify(written), /Typed/);
  assert.deepEqual(held.shelf('staging:someone-else', 'w').all(''), []);
});

test('signing out forgets typed text, a lock does not', () => {
  const app = readFileSync('App.tsx', 'utf8');
  assert.match(app, /if \(auth\.status === 'signingOut' \|\| auth\.status === 'signedOut'\) \{[^}]*auth\.kept\.wipe\(\)/);
});
