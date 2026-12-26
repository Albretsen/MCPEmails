import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRecord, type Marker } from '../src/auth/record.ts';
import { createSession } from '../src/auth/session.ts';

const account = { id: '1', email: 'test@example.com', refresh: 'one', access: 'short', expiresAt: Date.now() + 3600_000 };
const released = JSON.stringify({ id: '1', refresh: 'one', lock: false });

/** An iPhone. Its Keychain stays when the app is removed, and the app's folder doesn't. */
function iPhone(keychain: string | null = null, ...files: string[]) {
  const phone = {
    keychain, folder: new Set(files), asked: [] as string[], ended: 0,
    /** What can't be reached right now. */
    away: { keychain: false, folder: false, room: false, server: false },
  };
  const reach = (what: keyof typeof phone.away) => { if (phone.away[what]) throw new Error('internal'); };
  const store = {
    async read() { reach('keychain'); return phone.keychain; },
    async write(record: string) { reach('keychain'); phone.keychain = record; },
    async remove() { reach('keychain'); phone.ended++; phone.keychain = null; },
  };
  const marker: Marker = {
    there() { reach('folder'); return phone.folder.has('signed-in'); },
    // A full phone says nothing.
    make() { reach('folder'); if (!phone.away.room) phone.folder.add('signed-in'); },
  };
  const server = {
    async authenticate() { return account; },
    async refresh(token: string) { phone.asked.push('server'); reach('server'); return { ...account, refresh: token + 'x' }; },
    async revoke() {},
  };
  async function start(record = createRecord(store, marker)) {
    const session = createSession(server, { ...record, async verify() { phone.asked.push('Face ID'); return true; } });
    await session.retry();
    return session;
  }
  return Object.assign(phone, { store, start, saved: () => JSON.parse(phone.keychain!) });
}

test('removing the app ends the sign-in, before the lock or the server is asked', async () => {
  const phone = iPhone();
  const before = await phone.start();
  await before.signIn(account.email, 'discarded');
  await before.setLockEnabled(true);
  assert.deepEqual(phone.saved(), { id: '1', refresh: 'one', lock: true, marked: true });
  phone.asked = [];
  phone.folder.clear();
  const installed = await phone.start();
  assert.equal(installed.snapshot().status, 'signedOut');
  assert.equal(installed.snapshot().error, null);
  assert.equal(phone.keychain, null);
  // The way every session ends, so what the notifications and the widget read goes too.
  assert.equal(phone.ended, 1);
  assert.deepEqual(phone.asked, []);
  // Whoever signs in now stays signed in.
  await installed.signIn(account.email, 'discarded');
  assert.equal((await phone.start()).snapshot().status, 'signedIn');
  assert.equal(phone.ended, 1);
});

test('an update from a released version stays signed in, and gets its marker with the next write', async () => {
  const phone = iPhone(released);
  phone.away.server = true;
  assert.equal((await phone.start()).snapshot().status, 'offline');
  // Nothing was written, so nothing changed.
  assert.equal(phone.keychain, released);
  phone.away.server = false;
  assert.equal((await phone.start()).snapshot().status, 'signedIn');
  assert.deepEqual(phone.saved(), { id: '1', refresh: 'onex', lock: false, marked: true });
  assert.deepEqual([...phone.folder], ['signed-in']);
  assert.equal((await phone.start()).snapshot().status, 'signedIn');
  assert.equal(phone.ended, 0);
});

test('nothing is removed while the phone can’t look', async () => {
  const marked = JSON.stringify({ id: '1', refresh: 'one', lock: false, marked: true });
  for (const there of [true, false]) {
    const phone = iPhone(marked, ...(there ? ['signed-in'] : []));
    // Before the first unlock after a restart, and with only the folder out of reach.
    phone.away = { ...phone.away, keychain: true, folder: true };
    const session = await phone.start();
    assert.equal(session.snapshot().status, 'offline');
    phone.away.keychain = false;
    await session.retry();
    assert.equal(session.snapshot().status, 'offline');
    assert.deepEqual([phone.keychain, phone.ended, phone.asked], [marked, 0, []]);
    phone.away.folder = false;
    await session.retry();
    assert.equal(session.snapshot().status, there ? 'signedIn' : 'signedOut');
  }
});

test('a sign-in without its marker opens nothing, also when it can’t be removed', async () => {
  const phone = iPhone(JSON.stringify({ id: '1', refresh: 'one', lock: false, marked: true }));
  const { remove } = phone.store;
  phone.store.remove = async () => { throw new Error('internal'); };
  const session = await phone.start();
  assert.equal(session.snapshot().status, 'offline');
  assert.equal(session.snapshot().userId, null);
  assert.deepEqual(phone.asked, []);
  phone.store.remove = remove;
  assert.equal((await phone.start()).snapshot().status, 'signedOut');
  assert.equal(phone.keychain, null);
});

test('a marker that can’t be made is never missed later', async () => {
  for (const what of ['room', 'folder'] as const) {
    const phone = iPhone();
    phone.away[what] = true;
    await (await phone.start()).signIn(account.email, 'discarded');
    assert.deepEqual(phone.saved(), { id: '1', refresh: 'one', lock: false });
    assert.equal((await phone.start()).snapshot().status, 'signedIn');
    phone.away[what] = false;
    assert.equal((await phone.start()).snapshot().status, 'signedIn');
    assert.equal(phone.saved().marked, true);
    assert.equal(phone.ended, 0);
  }
});

test('a backup brings the marker to another phone, and nobody is signed in there', async () => {
  const phone = iPhone(null, 'signed-in');
  const session = await phone.start();
  assert.equal(session.snapshot().status, 'signedOut');
  assert.equal(phone.ended, 0);
  await session.signIn(account.email, 'discarded');
  assert.equal(phone.saved().marked, true);
});

test('Android removes the sign-in with the app, and its record is as before', async () => {
  const phone = iPhone(released);
  assert.equal((await phone.start(createRecord(phone.store))).snapshot().status, 'signedIn');
  assert.deepEqual(phone.saved(), { id: '1', refresh: 'onex', lock: false });
  assert.deepEqual([...phone.folder], []);
});

test('the marker is in the folder that goes with the app and is in its backups', () => {
  const read = (file: string) => readFileSync('src/' + file, 'utf8');
  const installed = read('storage/installed.ts');
  assert.match(installed, /Platform\.OS !== 'ios' \? undefined : \{/);
  // Not in Caches, which the phone empties, and not in `kept`, which no backup has.
  assert.match(installed, /there: \(\) => Paths\.document\.list\(\)\.some\(item => item\.name === name\),\n {2}make: \(\) => new File\(Paths\.document, name\)\.create\(\),/);
  const auth = read('auth/useAuth.ts');
  assert.match(auth, /const record = createRecord\(\{[\s\S]+?\n\}, installed\);\nconst regular = createSession\([^\n]+\{\n {2}\.\.\.record,/);
  // Nothing else reads or writes the sign-in.
  assert.deepEqual(auth.match(/SecureStore\.\w+Async\([^)]*/g), ['SecureStore.getItemAsync(key', 'SecureStore.setItemAsync(key, value, {\n    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,\n  }', 'SecureStore.deleteItemAsync(key']);
});
