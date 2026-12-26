import assert from 'node:assert/strict';
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createStore, type Phone } from '../src/storage/store.ts';

/** What is being encrypted or decrypted right now. Nothing else on this phone takes time, and on a busy machine that takes long. */
let working = 0;
const work = async <T,>(run: () => Promise<T>) => { working++; try { return await run(); } finally { working--; } };
/** Until the store has done all it can. What a test holds back doesn't count. */
const settle = async () => { do await new Promise(resolve => setImmediate(resolve)); while (working); };

/** A phone with real encryption. It outlives the app: `start` is the app opened on it again. */
function phone() {
  const files = new Map<string, Uint8Array>();
  let secret: string | null = null;
  let time = 1_800_000_000_000;
  const log: string[] = [];
  const faults: { read?: () => Promise<void>; write?: (name: string, bytes: Uint8Array) => Promise<void>; remove?: () => Promise<void>; secret?: boolean; unlock?: boolean } = {};
  const key = (text: string) => webcrypto.subtle.importKey('raw', Buffer.from(text, 'base64'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const device: Phone = {
    files: {
      list: async () => [...files].map(([name, bytes]) => ({ name, size: bytes.length })),
      read: async name => { if (faults.read) await faults.read(); const bytes = files.get(name); if (!bytes) throw new Error('Missing'); return bytes; },
      async write(name, bytes) { log.push('write ' + name.split('-')[0]); if (faults.write) await faults.write(name, bytes); files.set(name, bytes); },
      async remove(name) { if (faults.remove) await faults.remove(); log.push('remove ' + name.split('-')[0]); if (!files.delete(name)) throw new Error('Missing'); },
    },
    secret: {
      get: async () => { if (faults.secret) throw new Error('Locked'); return secret; },
      set: async value => { secret = value; },
      remove: async () => { if (faults.unlock) throw new Error('Locked'); log.push('remove key'); secret = null; },
    },
    cipher: {
      key: async () => randomBytes(32).toString('base64'),
      lock: (bytes, text) => work(async () => {
        const iv = randomBytes(12);
        return new Uint8Array(Buffer.concat([iv, Buffer.from(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(text), bytes))]));
      }),
      open: (bytes, text) => work(async () => {
        return new Uint8Array(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await key(text), bytes.slice(12)));
      }),
      digest: async text => createHash('sha256').update(text).digest('hex').toUpperCase(),
    },
  };
  return {
    files, log, faults, secret: () => secret, setSecret: (value: string | null) => { secret = value; }, wait: (ms: number) => { time += ms; },
    /** Other text of the same length inside a file, locked with the key of this phone. */
    async rewrite(name: string, was: string, is: string) {
      const { key } = JSON.parse(secret!);
      const inside = Buffer.from(await device.cipher.open(files.get(name)!, key)).toString('latin1');
      assert.ok(inside.includes(was) && was.length === is.length);
      files.set(name, await device.cipher.lock(Buffer.from(inside.replace(was, is), 'latin1'), key));
    },
    start(limit?: number) {
      const timers = new Map<number, () => void>();
      let next = 0;
      const store = createStore(device, { now: () => time, limit, clock: {
        set: run => { timers.set(++next, run); return next; }, clear: timer => { timers.delete(timer as number); },
      } });
      return { ...store, timers, /** The moment the store writes by itself. */ async tick() { for (const [id, run] of [...timers]) { timers.delete(id); run(); } await settle(); } };
    },
  };
}
const me = 'staging:casey';

test('what was typed is there after the app was closed', async () => {
  const device = phone();
  const first = device.start();
  const shelf = first.shelf(me, 'w');
  await shelf.ready;
  shelf.set('typed/draft/a', { text: 'Hello' });
  shelf.set('typed/draft/b', { text: 'Bye' });
  assert.equal(device.files.size, 0);
  await first.tick();
  assert.equal(device.files.size, 2);

  const again = device.start().shelf(me, 'w');
  // A screen can ask before anything was read. It simply isn't there yet.
  assert.equal(again.get('typed/draft/a'), undefined);
  assert.equal(again.loaded(), false);
  await again.ready;
  assert.equal(again.loaded(), true);
  assert.deepEqual(again.all('typed/draft/'), [{ text: 'Hello' }, { text: 'Bye' }]);
  // Another workspace of the same person has its own.
  const other = device.start().shelf(me, 'other');
  await other.ready;
  assert.deepEqual(other.all(''), []);
});

test('typing is written together, once in a while and when the app is left', async () => {
  const device = phone();
  const app = device.start();
  const shelf = app.shelf(me, 'w');
  await shelf.ready;
  for (const text of ['H', 'He', 'Hel']) shelf.set('typed/draft/a', text);
  assert.equal(app.timers.size, 1);
  await app.tick();
  assert.deepEqual(device.log.filter(line => line === 'write typed').length, 1);
  shelf.set('typed/draft/a', 'Hell');
  shelf.set('typed/draft/a', 'Hell');
  await app.flush();
  assert.equal(app.timers.size, 0);
  assert.equal(device.files.size, 1);
  const again = device.start().shelf(me, 'w');
  await again.ready;
  assert.equal(again.get('typed/draft/a'), 'Hell');
  // Only for as long as the app runs.
  shelf.set('sends', new Map());
  assert.equal(app.timers.size, 0);
});

test('before anything was read only a copy can be thrown away, and text only with what was typed over it', async () => {
  const device = phone();
  const first = device.start();
  for (const key of ['copy/place', 'typed/draft/a', 'typed/draft/b', 'typed/draft/c']) first.shelf(me, 'w').set(key, 'Old ' + key);
  await first.flush();
  const second = device.start();
  const shelf = second.shelf(me, 'w');
  shelf.set('copy/place', undefined);
  // Nobody has seen that there is a text here.
  shelf.set('typed/draft/a', undefined);
  shelf.set('typed/draft/b', 'Newer');
  shelf.set('typed/draft/c', 'Newer');
  shelf.set('typed/draft/c', undefined);
  await shelf.ready;
  const left = ['Old typed/draft/a', 'Newer'];
  assert.deepEqual(shelf.all(''), left);
  await second.flush();
  const third = device.start().shelf(me, 'w');
  await third.ready;
  assert.deepEqual(third.all(''), left);
  assert.equal(device.files.size, 2);
});

test('an app closed in the middle of a write still has the older text', async () => {
  const device = phone();
  const first = device.start();
  const shelf = first.shelf(me, 'w');
  shelf.set('typed/draft/a', 'The first version');
  await first.flush();
  // Half of the file, and the app is gone: nothing after this line of the store runs.
  device.faults.write = (name, bytes) => { device.files.set(name, bytes.slice(0, bytes.length / 2)); return new Promise(() => {}); };
  shelf.set('typed/draft/a', 'The second version');
  void first.flush();
  await settle();
  assert.equal(device.files.size, 2);

  device.faults.write = undefined;
  const second = device.start().shelf(me, 'w');
  await second.ready;
  assert.equal(second.get('typed/draft/a'), 'The first version');
  // What was half there is cleared away.
  assert.equal(device.files.size, 1);
});

test('an app closed between writing the new text and removing the old one has the new text', async () => {
  const device = phone();
  const first = device.start();
  const shelf = first.shelf(me, 'w');
  shelf.set('typed/draft/a', 'Old');
  await first.flush();
  device.faults.remove = () => new Promise(() => {});
  shelf.set('typed/draft/a', 'New');
  void first.flush();
  await settle();
  assert.equal(device.files.size, 2);
  device.faults.remove = undefined;
  const second = device.start().shelf(me, 'w');
  await second.ready;
  assert.equal(second.get('typed/draft/a'), 'New');
  assert.equal(device.files.size, 1);
});

test('a write that fails leaves the older text and is tried again', async () => {
  const device = phone();
  const app = device.start();
  const shelf = app.shelf(me, 'w');
  shelf.set('typed/draft/a', 'Old');
  await app.flush();
  device.faults.write = async () => { throw new Error('Full'); };
  shelf.set('typed/draft/a', 'New');
  await app.flush();
  const meanwhile = device.start().shelf(me, 'w');
  await meanwhile.ready;
  assert.equal(meanwhile.get('typed/draft/a'), 'Old');
  device.faults.write = undefined;
  await app.flush();
  const after = device.start().shelf(me, 'w');
  await after.ready;
  assert.equal(after.get('typed/draft/a'), 'New');
});

test('another account finds nothing, and what was there is gone', async () => {
  const device = phone();
  const first = device.start();
  const mine = first.shelf(me, 'w');
  mine.set('typed/draft/a', 'Secret');
  await first.flush();
  const before = device.secret();
  const theirs = first.shelf('staging:other', 'w');
  // A screen of the first account that is still on its way out.
  mine.set('typed/draft/a', 'Late');
  assert.equal(mine.get('typed/draft/a'), undefined);
  await theirs.ready;
  await first.flush();
  assert.deepEqual(theirs.all(''), []);
  assert.equal(device.files.size, 0);
  assert.notEqual(device.secret(), before);
  const back = device.start().shelf(me, 'w');
  await back.ready;
  assert.deepEqual(back.all(''), []);
});

test('a file that stands where another one was is thrown away, and so is one that the app didn’t write', async () => {
  const device = phone();
  const app = device.start();
  app.shelf(me, 'w').set('typed/draft/a', 'Mine');
  app.shelf(me, 'other').set('typed/draft/a', 'In the other one');
  await app.flush();
  const [mine, other] = [...device.files.keys()];
  // Put where the first one was: its name is right, what is inside says whose it is.
  device.files.set(mine, device.files.get(other)!);
  device.files.set('notes.txt', new Uint8Array(4));
  const again = device.start().shelf(me, 'w');
  await again.ready;
  assert.deepEqual(again.all(''), []);
  assert.deepEqual([...device.files.keys()], [other]);
});

test('the right name and the right key are not enough: a file says itself whose it is and who wrote it', async () => {
  async function kept(was: string, is: string) {
    const device = phone();
    const app = device.start();
    app.shelf(me, 'w').set('typed/draft/a', 'Mine');
    await app.flush();
    await device.rewrite([...device.files.keys()][0], was, is);
    const again = device.start().shelf(me, 'w');
    await again.ready;
    return [again.all(''), device.files.size];
  }
  assert.deepEqual(await kept('Mine', 'Mice'), [['Mice'], 1]);
  assert.deepEqual(await kept(me, 'staging:robin'), [[], 0]);
  assert.deepEqual(await kept('"set":"w"', '"set":"v"'), [[], 0]);
  assert.deepEqual(await kept('"v":1', '"v":2'), [[], 0]);
  assert.deepEqual(await kept('"key"', '"kee"'), [[], 0]);
});

test('without the right key nothing can be read, and nothing is left', async () => {
  for (const change of [
    (device: ReturnType<typeof phone>) => device.setSecret(JSON.stringify({ person: me, key: randomBytes(32).toString('base64') })),
    (device: ReturnType<typeof phone>) => device.setSecret(null),
    (device: ReturnType<typeof phone>) => device.setSecret('{"broken'),
  ]) {
    const device = phone();
    const first = device.start();
    first.shelf(me, 'w').set('typed/draft/a', 'Mine');
    await first.flush();
    change(device);
    const second = device.start();
    const shelf = second.shelf(me, 'w');
    await shelf.ready;
    assert.deepEqual(shelf.all(''), []);
    shelf.set('typed/draft/a', 'New');
    await second.flush();
    const third = device.start().shelf(me, 'w');
    await third.ready;
    assert.deepEqual(third.all(''), ['New']);
  }
});

test('a phone that can’t give the key right now loses nothing', async () => {
  const device = phone();
  const first = device.start();
  first.shelf(me, 'w').set('typed/draft/a', 'Mine');
  await first.flush();
  device.faults.secret = true;
  const second = device.start();
  const shelf = second.shelf(me, 'w');
  await shelf.ready;
  shelf.set('typed/draft/b', 'Only while the app runs');
  await second.flush();
  assert.equal(shelf.get('typed/draft/b'), 'Only while the app runs');
  device.faults.secret = false;
  const third = device.start().shelf(me, 'w');
  await third.ready;
  assert.deepEqual(third.all(''), ['Mine']);
});

test('nothing on the phone can be read by anybody', async () => {
  const device = phone();
  const app = device.start();
  app.shelf(me, 'workspace-1').set('typed/draft/subject-1', { to: 'casey@example.com', text: 'Hello Casey' });
  await app.flush();
  const [[name, bytes]] = [...device.files];
  for (const word of ['casey', 'Hello', 'workspace', 'subject', 'draft', 'staging']) {
    assert.equal(Buffer.from(bytes).includes(word), false);
    assert.doesNotMatch(name, new RegExp(word));
  }
});

test('signing out takes everything, the key first', async () => {
  const device = phone();
  const app = device.start();
  const shelf = app.shelf(me, 'w');
  shelf.set('typed/draft/a', 'Mine');
  shelf.set('copy/data', { list: [] });
  await app.flush();
  device.log.length = 0;
  shelf.set('typed/draft/a', 'Not written yet');
  await app.wipe();
  assert.equal(device.log[0], 'remove key');
  assert.equal(device.secret(), null);
  assert.equal(device.files.size, 0);
  assert.equal(app.timers.size, 0);
  assert.equal(shelf.get('copy/data'), undefined);
  shelf.set('typed/draft/a', 'Late');
  await app.flush();
  assert.equal(device.files.size, 0);
  // The same person signs in again and starts with nothing.
  const again = app.shelf(me, 'w');
  await again.ready;
  assert.deepEqual(again.all(''), []);
});

test('signing out during a write leaves nothing of that write', async () => {
  const device = phone();
  const app = device.start();
  const shelf = app.shelf(me, 'w');
  await shelf.ready;
  let finish = () => {};
  device.faults.write = () => new Promise(resolve => { finish = resolve; });
  shelf.set('typed/draft/a', 'Mine');
  shelf.set('typed/draft/b', 'Mine too');
  void app.flush();
  await settle();
  const wiped = app.wipe();
  await settle();
  // Even while the phone is still busy with it, there is no key any more.
  assert.equal(device.secret(), null);
  device.faults.write = undefined;
  finish();
  await wiped;
  assert.equal(device.files.size, 0);
  assert.equal(device.secret(), null);
  assert.equal(device.log.filter(line => line === 'write typed').length, 1);
});

test('what a sign-out couldn’t remove goes before the next account keeps anything', async () => {
  const device = phone();
  const app = device.start();
  app.shelf(me, 'w').set('typed/draft/a', 'Mine');
  await app.flush();
  device.faults.unlock = true;
  device.faults.remove = async () => { throw new Error('Busy'); };
  await app.wipe();
  assert.equal(device.files.size, 1);
  device.faults.unlock = false;
  device.faults.remove = undefined;
  // Also for the same person: signed out is signed out.
  const next = app.shelf(me, 'w');
  await next.ready;
  assert.deepEqual(next.all(''), []);
  assert.equal(device.files.size, 0);
});

test('too much: copies of the server go first, the oldest first, and typed text last', async () => {
  const device = phone();
  const app = device.start(4000);
  const shelf = app.shelf(me, 'w');
  const text = 'x'.repeat(900);
  for (const key of ['typed/a', 'copy/old', 'copy/new', 'file/picked']) {
    if (key.startsWith('file/')) await shelf.putFile(key, new Uint8Array(900)); else shelf.set(key, text);
    device.wait(1000);
    await app.flush();
  }
  const left = async () => {
    const again = device.start().shelf(me, 'w');
    await again.ready;
    return [...['typed/a', 'typed/b', 'typed/c', 'typed/d', 'copy/old', 'copy/new'].filter(key => again.get(key)), ...await again.file('file/picked') ? ['file/picked'] : []];
  };
  assert.deepEqual(await left(), ['typed/a', 'copy/old', 'copy/new', 'file/picked']);
  shelf.set('typed/b', text);
  await app.flush();
  assert.deepEqual(await left(), ['typed/a', 'typed/b', 'copy/new', 'file/picked']);
  shelf.set('typed/c', text);
  await app.flush();
  assert.deepEqual(await left(), ['typed/a', 'typed/b', 'typed/c', 'file/picked']);
  shelf.set('typed/d', text);
  await app.flush();
  assert.deepEqual(await left(), ['typed/a', 'typed/b', 'typed/c', 'typed/d']);
  // What was just written stays, whatever it is.
  shelf.set('copy/new', text + text);
  await app.flush();
  assert.deepEqual(await left(), ['typed/c', 'typed/d', 'copy/new']);
});

test('a file that was added is kept until it is dropped', async () => {
  const device = phone();
  const app = device.start();
  const shelf = app.shelf(me, 'w');
  await shelf.putFile('file/a/plan.pdf', new Uint8Array([1, 2, 3]));
  const again = device.start();
  assert.deepEqual(await again.shelf(me, 'w').file('file/a/plan.pdf'), new Uint8Array([1, 2, 3]));
  assert.equal(await again.shelf(me, 'w').file('file/a/other.pdf'), undefined);
  again.shelf(me, 'w').set('file/a/plan.pdf', undefined);
  await again.flush();
  assert.equal(device.files.size, 0);
  // No room for it: it is there while the app runs.
  device.faults.write = async () => { throw new Error('Full'); };
  await shelf.putFile('file/b', new Uint8Array([4]));
  assert.deepEqual(await shelf.file('file/b'), new Uint8Array([4]));
});

test('files that nobody needs any more go, and only those', async () => {
  const device = phone();
  const app = device.start();
  const shelf = app.shelf(me, 'w');
  const other = app.shelf(me, 'other');
  await Promise.all([shelf.putFile('file/a', new Uint8Array([1])), shelf.putFile('file/b', new Uint8Array([2])), other.putFile('file/a', new Uint8Array([3]))]);
  shelf.set('typed/draft/a', 'With a file');
  await app.flush();
  await shelf.onlyFiles(() => ['file/b', 'file/never there']);
  assert.deepEqual([await shelf.file('file/a'), [...(await shelf.file('file/b'))!], [...(await other.file('file/a'))!]], [undefined, [2], [3]]);
  assert.equal(shelf.get('typed/draft/a'), 'With a file');
  const again = device.start().shelf(me, 'w');
  await again.ready;
  assert.deepEqual([await again.file('file/a'), [...(await again.file('file/b'))!]], [undefined, [2]]);

  // The same without a phone to keep them on.
  const memory = createStore().shelf(me, 'w');
  await memory.putFile('file/a', new Uint8Array([1]));
  await memory.putFile('file/b', new Uint8Array([2]));
  await memory.onlyFiles(() => ['file/b']);
  assert.deepEqual([await memory.file('file/a'), [...(await memory.file('file/b'))!]], [undefined, [2]]);
});

test('a workspace that is no longer theirs leaves nothing, and the others stay', async () => {
  const device = phone();
  const app = device.start();
  app.shelf(me, 'w').set('typed/a', 'Here');
  app.shelf(me, 'gone').set('typed/a', 'There');
  await app.flush();
  await app.drop(me, 'gone');
  assert.equal(device.files.size, 1);
  assert.equal(app.shelf(me, 'w').get('typed/a'), 'Here');
  const again = app.shelf(me, 'gone');
  await again.ready;
  assert.deepEqual(again.all(''), []);
});

test('only the workspaces that are still theirs stay, also of those that were not opened', async () => {
  const device = phone();
  const before = device.start();
  before.shelf(me, '').set('typed/place', 'Drafts');
  for (const name of ['w', 'other', 'open', 'closed']) {
    before.shelf(me, name).set('copy/data', name);
    before.shelf(me, name).set('typed/a', name);
  }
  await before.shelf(me, 'closed').putFile('file/a', new Uint8Array([1]));
  await before.flush();
  assert.equal(device.files.size, 10);

  const app = device.start();
  const [mine, here, open] = [app.shelf(me, ''), app.shelf(me, 'w'), app.shelf(me, 'open')];
  await Promise.all([mine.ready, here.ready, open.ready]);
  // Somebody else's list says nothing about this person.
  await app.only('staging:alex', ['w']);
  assert.deepEqual([device.files.size, open.all('')], [10, ['open', 'open']]);
  await app.only(me, ['w', 'other']);
  assert.equal(device.files.size, 5);
  // A page of it that is still on its way out brings nothing back.
  open.set('typed/a', 'Late');
  await open.putFile('file/a', new Uint8Array([1]));
  await app.flush();
  assert.equal(device.files.size, 5);
  assert.deepEqual([here.all(''), mine.all('')], [['w', 'w'], ['Drafts']]);
  here.set('typed/a', 'Still written');
  // What belongs to no workspace is none of those that were left.
  mine.set('typed/place', 'Activity');
  await app.flush();

  const again = device.start();
  const left = async (name: string) => { const shelf = again.shelf(me, name); await shelf.ready; return shelf.all(''); };
  assert.deepEqual(await Promise.all(['', 'w', 'other', 'open', 'closed'].map(left)), [['Activity'], ['w', 'Still written'], ['other', 'other'], [], []]);
});

test('what couldn’t be taken away goes the next time', async () => {
  const device = phone();
  const app = device.start();
  app.shelf(me, 'w').set('typed/a', 'Here');
  app.shelf(me, 'gone').set('typed/a', 'There');
  await app.flush();
  device.faults.remove = async () => { throw new Error('Busy'); };
  await app.only(me, ['w']);
  assert.equal(device.files.size, 2);
  delete device.faults.remove;
  await app.only(me, ['w']);
  assert.equal(device.files.size, 1);
  assert.equal(app.shelf(me, 'w').get('typed/a'), 'Here');
});

test('a phone that never answers doesn’t hold up the app, and what still comes is there afterwards', async () => {
  const device = phone();
  const first = device.start();
  first.shelf(me, 'w').set('typed/draft/a', 'Hello');
  await first.flush();

  const app = device.start();
  let answer = () => {};
  device.faults.read = () => new Promise(resolve => { answer = resolve; });
  const shelf = app.shelf(me, 'w');
  await settle();
  assert.equal(shelf.loaded(), false);
  await app.tick();
  assert.equal(shelf.loaded(), true);
  assert.equal(shelf.get('typed/draft/a'), undefined);
  shelf.set('typed/draft/b', 'New');
  answer();
  await settle();
  assert.deepEqual(shelf.all(''), ['Hello', 'New']);
});

test('without a phone it remembers for as long as the app runs, for one person', async () => {
  const store = createStore();
  const shelf = store.shelf('sample', 'w');
  await shelf.ready;
  shelf.set('typed/a', 'Hello');
  await shelf.putFile('file/a', new Uint8Array([1]));
  await store.flush();
  assert.equal(store.shelf('sample', 'w').get('typed/a'), 'Hello');
  assert.deepEqual(await shelf.file('file/a'), new Uint8Array([1]));
  assert.deepEqual(store.shelf('other', 'w').all(''), []);
  assert.deepEqual(store.shelf('sample', 'w').all(''), []);
  await store.wipe();
});

test('the store writes nothing about what it keeps to a log', () => {
  for (const file of ['src/storage/store.ts']) assert.doesNotMatch(readFileSync(file, 'utf8'), /console\.|captureException/);
});

test('text that is nowhere else yet is found in every workspace, also one that was not opened', async () => {
  const device = phone();
  const first = device.start();
  const other = first.shelf(me, 'other');
  await other.ready;
  other.set('copy/data', { attention: [] });
  await first.flush();
  assert.equal(first.unsaved(), false);
  other.set('typed/draft/a', 'Hello');
  assert.equal(first.unsaved(), true);
  await first.flush();
  const next = device.start();
  const shelf = next.shelf(me, 'w');
  await shelf.ready;
  assert.equal(next.unsaved(), true);
  const again = next.shelf(me, 'other');
  await again.ready;
  again.set('typed/draft/a', undefined);
  assert.equal(next.unsaved(), false);
  shelf.set('typed/draft/b', 'Hello');
  await next.wipe();
  assert.equal(next.unsaved(), false);
});

test('a value without a text of its own lives as long as the app, and counts as nothing', async () => {
  const device = phone();
  const first = device.start();
  const shelf = first.shelf(me, 'w');
  await shelf.ready;
  const sends = { waiting: new Map(), toJSON: () => undefined };
  shelf.set('typed/sends', sends);
  await first.flush();
  assert.equal(shelf.get('typed/sends'), sends);
  assert.equal(first.unsaved(), false);
  assert.equal(device.files.size, 0);
});

test('the system makes no unencrypted copy of what the server says', () => {
  // iOS: before anything can ask, and what an earlier version left goes as well.
  const config = JSON.parse(readFileSync('modules/air-preview/expo-module.config.json', 'utf8'));
  assert.ok(config.apple.appDelegateSubscribers.includes('AnswerSubscriber'));
  const swift = readFileSync('modules/air-preview/ios/KeptFolderModule.swift', 'utf8');
  assert.match(swift, /class AnswerSubscriber: ExpoAppDelegateSubscriber \{\s+public func application\(_ application: UIApplication,\s+willFinishLaunchingWithOptions/);
  assert.match(swift, /URLCache\.shared = URLCache\(memoryCapacity: 0, diskCapacity: 0\)/);
  for (const name of ['Cache.db', 'Cache.db-wal', 'Cache.db-shm', 'fsCachedData']) assert.ok(swift.includes(`"${name}"`), name);
  // Its extension asks the server too, over a connection that keeps nothing.
  const extension = readFileSync('notification-extension/NotificationService.swift', 'utf8');
  assert.match(extension, /URLSessionConfiguration\.ephemeral/);
  assert.doesNotMatch(extension, /URLSession\.shared|URLSessionConfiguration\.default/);
  // Android: React Native's connection has a folder for answers unless its size is nothing.
  const plugin = readFileSync('plugins/withConnectionCheck.js', 'utf8');
  assert.match(plugin, /File\(cacheDir, \\?"http-cache\\?"\)\.deleteRecursively\(\)/);
  assert.match(plugin, /createClientBuilder\(this, 0\)/);
});
