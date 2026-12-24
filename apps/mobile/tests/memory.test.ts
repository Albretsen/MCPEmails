import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { memory } from '../src/approval/memory.ts';
import { destination } from '../src/attention/model.ts';
import { createSession } from '../src/auth/session.ts';

test('typed text is there for the same account only, until sign-out', () => {
  const held = memory();
  const mine = held.for('staging:me');
  mine.set('draft/a', 'Hello');
  mine.set('draft/b', 'Bye');
  mine.set('request/c', 'Hi');
  assert.deepEqual(held.for('staging:me').all('draft/'), ['Hello', 'Bye']);
  mine.set('draft/a', undefined);
  assert.equal(mine.get('draft/a'), undefined);
  const theirs = held.for('staging:other');
  assert.deepEqual(theirs.all(''), []);
  // A late write by a screen of the first account goes nowhere.
  mine.set('draft/a', 'Secret');
  assert.deepEqual(held.for('staging:other').all(''), []);
  assert.deepEqual(held.for('staging:me').all(''), []);
  held.for('staging:me').set('draft/a', 'Hello');
  held.clear();
  assert.deepEqual(held.for('staging:me').all(''), []);
});

test('typed text never reaches the phone’s storage', () => {
  for (const file of ['src/approval/memory.ts', 'src/approval/unsaved.ts']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /SecureStore|AsyncStorage|file-system|import .*expo/);
  }
});

test('a lock takes every screen away and leaves the typed text, only for the same person', async () => {
  const user = { email: 'casey@example.com', id: 'casey', access: 'short', refresh: 'rotate', expiresAt: Date.now() + 3600000 };
  let saved: { id: string; refresh: string; lock: boolean } | null = null;
  const written: unknown[] = [];
  const session = createSession({ authenticate: async () => user, refresh: async () => user, revoke: async () => {} }, {
    save: async value => { written.push(value); saved = value; }, load: async () => saved, remove: async () => { saved = null; }, verify: async () => true,
  });
  const screen = () => destination(session.snapshot().status, false, true);
  const held = memory();
  await session.retry();
  await session.signIn(user.email, 'unused');
  await session.setLockEnabled(true);
  held.for('staging:casey').set('draft/a', 'Typed before the lock');
  session.background(Date.now());
  // Nothing of the account is mounted, so nothing can be read, pressed or sent.
  assert.equal(session.snapshot().status, 'locked');
  assert.equal(screen(), 'session');
  assert.equal(session.snapshot().userId, null);
  session.foreground(Date.now() + 61_000);
  assert.equal(screen(), 'session');
  await session.unlock();
  assert.equal(screen(), 'home');
  assert.equal(held.for('staging:' + session.snapshot().userId).get('draft/a'), 'Typed before the lock');
  assert.doesNotMatch(JSON.stringify(written), /Typed/);
  assert.deepEqual(held.for('staging:someone-else').all(''), []);
});

test('signing out forgets typed text, a lock does not', () => {
  const app = readFileSync('App.tsx', 'utf8');
  assert.match(app, /if \(auth\.status === 'signingOut' \|\| auth\.status === 'signedOut'\) \{[^}]*typed\.clear\(\)/);
});
