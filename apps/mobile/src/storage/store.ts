import type { Known, Memory } from '../approval/memory.ts';

/** What the phone does for the store. Another one takes its place in tests. */
export type Phone = {
  files: {
    /** The name and size of everything that is there. */
    list(): Promise<{ name: string; size: number }[]>;
    read(name: string): Promise<Uint8Array>;
    write(name: string, bytes: Uint8Array): Promise<void>;
    remove(name: string): Promise<void>;
  };
  /** One text, apart from the files. `get` throws when the phone can't tell right now, which is not the same as none. */
  secret: { get(): Promise<string | null>; set(value: string): Promise<void>; remove(): Promise<void> };
  cipher: {
    key(): Promise<string>;
    lock(bytes: Uint8Array, key: string): Promise<Uint8Array>;
    /** Throws for another key, and for anything that isn't exactly what was locked. */
    open(bytes: Uint8Array, key: string): Promise<Uint8Array>;
    digest(text: string): Promise<string>;
  };
};

/**
 * What is kept of one person in one workspace. The first word of a key says what it is. In this order things go when
 * there is too much of it:
 * - `copy`: the server has it too.
 * - `file`: a file somebody added to what they are writing.
 * - `typed`: written on this phone, and nowhere else yet.
 * Any other word: only while the app runs. So is a value that JSON has no text for.
 */
export type Shelf = Memory & {
  /** Everything from the phone is here. Never fails: what can't be read was never there. And never takes long: what
   * comes after that is `late`. */
  ready: Promise<void>;
  loaded: () => boolean;
  /** A file is written at once, and read when somebody asks for it. */
  putFile(key: string, bytes: Uint8Array): Promise<void>;
  file(key: string): Promise<Uint8Array | undefined>;
  /** Takes every file away that isn't wanted any more. Asked when the phone has said what else there is, not before. */
  onlyFiles(wanted: () => readonly string[]): Promise<void>;
};
export type Store = ReturnType<typeof createStore>;

const kinds = ['copy', 'file', 'typed'] as const;
type Kind = typeof kinds[number];
type Kept = { name: string; size: number; kind: Kind; set: string; id: string; at: number };
type Inner = {
  person: string; name: string; values: Map<string, unknown>;
  /** Changed since it was written. */
  dirty: Set<string>;
  live: boolean;
  /** Its files start with this. Unknown until they are read, and for good when they couldn't be: then nothing is written over them. */
  set?: string;
  /** Who gets what the phone had, once that comes. */
  late: ((came: Known) => void)[];
  loaded: boolean; api: Shelf;
};

/** A file from before a change of this is thrown away. */
const version = 1;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const kindOf = (key: string) => kinds.find(kind => key.startsWith(kind + '/'));
const reader = (values: () => Map<string, unknown>): Known => ({
  get: <T,>(key: string) => values().get(key) as T | undefined,
  all: <T,>(prefix: string) => [...values()].flatMap(([key, value]) => key.startsWith(prefix) ? [value as T] : []),
});

// Who and what it is stands inside the encrypted part, so a file can't be passed off as another one.
function pack(head: object, body: Uint8Array) {
  const start = encoder.encode(JSON.stringify(head));
  const bytes = new Uint8Array(4 + start.length + body.length);
  new DataView(bytes.buffer).setUint32(0, start.length);
  bytes.set(start, 4);
  bytes.set(body, 4 + start.length);
  return bytes;
}
function unpack(bytes: Uint8Array) {
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  return { head: JSON.parse(decoder.decode(bytes.subarray(4, 4 + size))) as Record<string, unknown>, body: bytes.subarray(4 + size) };
}

/**
 * Keeps what a person typed and what the server last said, encrypted with a key that is on this phone only. One
 * person at a time: whoever comes after finds nothing. Screens read and write it like any memory. Writing to the
 * phone happens behind them, together, at most once in `wait`, and what fails there is tried again with the next change.
 *
 * Without a phone it only remembers for as long as the app runs.
 */
export function createStore(phone?: Phone, {
  now = Date.now, wait = 1000, limit = 40_000_000, patience = 3000,
  clock = { set: (run: () => void, ms: number): unknown => setTimeout(run, ms), clear: (timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>) },
} = {}) {
  let person: string | undefined;
  const shelves = new Map<string, Inner>();
  /** Whose key this is, and everything that is on the phone. Only the queue below touches these. */
  let open: { person: string; key: string } | undefined;
  let files = new Map<string, Kept>();
  /** Something of somebody who left is still there. It goes before anything else happens. */
  let owed = false;
  let last = 0;
  let timer: unknown;

  // One thing at a time, so a sign-out in the middle of a write still removes what that write left behind.
  let chain: Promise<unknown> = Promise.resolve();
  function queue<T>(job: () => Promise<T>): Promise<T | undefined> {
    const done = chain.then(job).catch(() => undefined);
    chain = done;
    return done;
  }

  async function erase() {
    if (!phone) return;
    owed = true;
    open = undefined;
    files = new Map();
    // First the key: without it the files mean nothing, also when the app is closed right here.
    let failed = await phone.secret.remove().then(() => false, () => true);
    for (const { name } of await phone.files.list()) await phone.files.remove(name).catch(() => { failed = true; });
    if (failed) throw new Error('Not everything is gone');
    owed = false;
  }
  function read(text: string | null) {
    try {
      const { person, key } = JSON.parse(text ?? '');
      if (typeof person === 'string' && typeof key === 'string') return { person, key };
    } catch { /* As if there was none. */ }
  }
  async function unlock(who: string) {
    if (!phone) return;
    if (open?.person === who) return open.key;
    if (owed) await erase();
    const saved = read(await phone.secret.get());
    if (saved?.person !== who) {
      // Nobody was here, or somebody else. Without its key nothing that is left can be read.
      await erase();
      const key = await phone.cipher.key();
      await phone.secret.set(JSON.stringify({ person: who, key }));
      open = { person: who, key };
      return key;
    }
    files = new Map();
    for (const { name, size } of await phone.files.list()) {
      const [, kind, set, id, at] = /^(copy|file|typed)-([0-9a-f]{16})-([0-9a-f]{16})-([0-9a-z]{1,12})$/.exec(name) ?? [];
      if (!at) { await phone.files.remove(name).catch(() => {}); continue; }
      files.set(name, { name, size, kind: kind as Kind, set, id, at: parseInt(at, 36) });
      last = Math.max(last, parseInt(at, 36));
    }
    open = saved;
    return open.key;
  }

  /** A name says nothing to anybody without the key. */
  const named = async (key: string, parts: string[]) => (await phone!.cipher.digest(JSON.stringify([key, ...parts]))).slice(0, 16).toLowerCase();
  async function remove(file: Kept) {
    await phone!.files.remove(file.name);
    files.delete(file.name);
  }
  const versions = (set: string, id: string) => [...files.values()].filter(file => file.set === set && file.id === id).sort((a, b) => b.at - a.at);

  /** What a file holds. Undefined: it isn't whole, or not from this app, this version, this person or this workspace. */
  async function content(file: Kept, shelf: Inner, key: string) {
    // Not now, perhaps later: that is no reason to throw it away.
    const bytes = await phone!.files.read(file.name).catch(() => undefined);
    if (!bytes) return;
    try {
      const { head, body } = unpack(await phone!.cipher.open(bytes, key));
      if (head.v === version && head.person === shelf.person && head.set === shelf.name && typeof head.key === 'string') return { key: head.key, body };
    } catch { /* Thrown away. */ }
    await remove(file).catch(() => {});
  }

  async function load(shelf: Inner) {
    const key = await unlock(shelf.person);
    if (!key || !shelf.live) return;
    const set = await named(key, [shelf.person, shelf.name]);
    const found: [string, unknown][] = [];
    const seen = new Set<string>();
    for (const file of [...files.values()].filter(file => file.set === set && file.kind !== 'file').sort((a, b) => b.at - a.at)) {
      // The app was closed between writing the new one and removing this one.
      if (seen.has(file.id)) { await remove(file).catch(() => {}); continue; }
      const kept = await content(file, shelf, key);
      if (!kept) continue;
      seen.add(file.id);
      try { found.push([kept.key, JSON.parse(decoder.decode(kept.body))]); } catch { await remove(file).catch(() => {}); }
    }
    if (!shelf.live) return;
    shelf.set = set;
    const came = new Map(found.reverse());
    // What was typed while this was read is newer.
    shelf.values = new Map([...[...came].filter(([key]) => !shelf.values.has(key) && !shelf.dirty.has(key)), ...shelf.values]);
    // Right here, before anything else is written or taken away.
    shelf.late.splice(0).forEach(take => take(reader(() => came)));
  }

  /** The new one is on the phone before the old one leaves it, so the app can be closed at any point in between. */
  async function put(shelf: Inner, name: string, body?: Uint8Array) {
    const key = open?.person === shelf.person ? open.key : undefined;
    const { set } = shelf;
    if (!key || !set) return;
    const id = await named(key, [shelf.person, shelf.name, name]);
    const old = versions(set, id);
    let newest: string | undefined;
    if (body) {
      const kind = kindOf(name)!;
      last = Math.max(now(), last + 1);
      newest = [kind, set, id, last.toString(36)].join('-');
      const bytes = await phone!.cipher.lock(pack({ v: version, person: shelf.person, set: shelf.name, key: name }, body), key);
      try { await phone!.files.write(newest, bytes); }
      catch (error) { await phone!.files.remove(newest).catch(() => {}); throw error; }
      files.set(newest, { name: newest, size: bytes.length, kind, set, id, at: last });
    }
    for (const file of old) await remove(file);
    let size = 0;
    files.forEach(file => { size += file.size; });
    if (size <= limit) return;
    for (const file of [...files.values()].sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.at - b.at)) {
      if (size <= limit) break;
      if (file.name === newest) continue;
      await remove(file);
      size -= file.size;
    }
  }

  async function save(shelf: Inner) {
    // Text can be on its way from one place to another. It arrives before it leaves.
    for (const name of [...shelf.dirty].sort((a, b) => Number(!shelf.values.has(a)) - Number(!shelf.values.has(b)))) {
      if (!shelf.live) return;
      shelf.dirty.delete(name);
      const value = shelf.values.get(name);
      const text = value === undefined ? undefined : JSON.stringify(value);
      try { await put(shelf, name, text === undefined ? undefined : encoder.encode(text)); }
      catch { if (shelf.live) shelf.dirty.add(name); }
    }
  }
  function flush(): Promise<void> {
    clock.clear(timer);
    timer = undefined;
    return queue(async () => { for (const shelf of [...shelves.values()]) await save(shelf); }).then(() => {});
  }

  function close(shelf: Inner) {
    shelf.live = false;
    shelf.values.clear();
    shelf.dirty.clear();
  }
  function forget() {
    shelves.forEach(close);
    shelves.clear();
    clock.clear(timer);
    timer = undefined;
  }

  function shelf(who: string, name: string): Shelf {
    if (who !== person) { forget(); person = who; }
    const known = shelves.get(name);
    if (known) return known.api;
    const inner: Inner = { person: who, name, values: new Map(), dirty: new Set(), live: true, late: [], loaded: false, api: undefined! };
    shelves.set(name, inner);
    // The app opens without it when the phone doesn't answer. Whatever still comes is there for the next screen.
    let slow: unknown;
    const read = queue(() => load(inner)).then(() => clock.clear(slow));
    const ready = (phone ? Promise.race([read, new Promise<void>(resolve => { slow = clock.set(resolve, patience); })]) : read)
      .then(() => { inner.loaded = true; });
    inner.api = {
      ...reader(() => inner.values),
      set(key, value) {
        // A screen that is still on its way out must not write to the next account's.
        if (!inner.live || (value !== undefined && inner.values.get(key) === value)) return;
        const kind = kindOf(key);
        const had = inner.values.delete(key);
        if (value !== undefined) inner.values.set(key, value);
        // Nothing to take away. While the phone still has to say what there is, that is only so for text: nobody throws
        // that away without having seen it.
        else if (!had && (inner.set ? kind !== 'file' : kind === 'typed')) return;
        if (!phone || !kind) return;
        inner.dirty.add(key);
        timer ??= clock.set(() => { timer = undefined; void flush(); }, wait);
      },
      late: take => { if (!inner.set) inner.late.push(take); },
      ready,
      loaded: () => inner.loaded,
      putFile: (key, bytes) => queue(async () => {
        if (!inner.live) return;
        try {
          if (!inner.set) throw new Error('No phone to keep it on');
          await put(inner, key, bytes);
        } catch { if (inner.live) inner.values.set(key, bytes); }
      }).then(() => {}),
      file: key => queue(async () => {
        if (!inner.live) return;
        if (inner.set && open) for (const file of versions(inner.set, await named(open.key, [who, name, key]))) {
          const kept = await content(file, inner, open.key);
          if (kept) return kept.body;
        }
        return inner.values.get(key) as Uint8Array | undefined;
      }),
      onlyFiles: wanted => queue(async () => {
        if (!inner.live) return;
        const keys = wanted();
        for (const key of inner.values.keys()) if (kindOf(key) === 'file' && !keys.includes(key)) inner.values.delete(key);
        if (!inner.set || !open) return;
        const { key: own } = open;
        const ids = await Promise.all(keys.map(key => named(own, [who, name, key])));
        for (const file of [...files.values()]) if (file.set === inner.set && file.kind === 'file' && !ids.includes(file.id)) await remove(file);
      }).then(() => {}),
    };
    return inner.api;
  }

  return {
    /** The values of this person in this workspace. Asking for another person drops all others. */
    shelf,
    /** Writes what is still waiting. For the moment the app leaves the screen. */
    flush,
    /** Whether this person wrote something that is nowhere else yet, in any of their workspaces. */
    unsaved(): boolean {
      const open = [...shelves.values()];
      return open.some(({ values }) => [...values].some(([key, value]) => kindOf(key) === 'typed' && JSON.stringify(value) !== undefined))
        || [...files.values()].some(({ kind, set }) => kind === 'typed' && !open.some(shelf => shelf.set === set));
    },
    /** Everything of one workspace, once it is no longer theirs. */
    drop(who: string, name: string): Promise<void> {
      const inner = who === person ? shelves.get(name) : undefined;
      if (inner) { close(inner); shelves.delete(name); }
      return queue(async () => {
        // Whoever left has nothing here any more.
        const key = who === person && await unlock(who);
        if (!key) return;
        const set = await named(key, [who, name]);
        for (const file of [...files.values()]) if (file.set === set) await remove(file);
      }).then(() => {});
    },
    /** Everything of the workspaces that are not named: they are no longer theirs. What belongs to no workspace stays. */
    only(who: string, names: readonly string[]): Promise<void> {
      if (who === person) for (const [name, inner] of [...shelves]) if (name && !names.includes(name)) { close(inner); shelves.delete(name); }
      return queue(async () => {
        const key = who === person && await unlock(who);
        if (!key) return;
        // Nearly always there is nothing of any other.
        const known = new Set([...shelves.values()].map(({ set }) => set));
        if ([...files.values()].every(({ set }) => known.has(set))) return;
        const theirs = await Promise.all(['', ...names].map(name => named(key, [who, name])));
        for (const file of [...files.values()]) if (!theirs.includes(file.set)) await remove(file);
      }).then(() => {});
    },
    /** Everything, the key first. Whatever fails is done before anybody else's is kept. */
    wipe(): Promise<void> {
      forget();
      person = undefined;
      // Not in line behind a write that may never end: without the key there is nothing left to read. Whoever comes next
      // makes a new one, and this must not take that one away.
      const first = phone?.secret.remove().catch(() => {});
      return queue(async () => { await first; await erase(); }).then(() => {});
    },
  };
}
