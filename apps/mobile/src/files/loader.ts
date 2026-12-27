/** Why a file didn't come. `changed`: the email it belongs to isn't the one on screen any more. */
export type Trouble = 'failed' | 'changed' | 'too_large';
export type Load = (write: (piece: Uint8Array, total: number | null) => void, signal: AbortSignal) => Promise<Trouble | void>;
export type FileItem = {
  /** Names exactly these bytes. The same file of another version of the email has another key (`also`). */
  key: string;
  name: string;
  /** Null when nobody knows. */
  bytes: number | null;
  /** It is on the phone already, because somebody added it here. */
  uri?: string;
  /** Without this and `uri` the file is only listed. */
  load?: Load;
};
export type Phase = { state: 'loading'; done: number; total: number | null } | { state: 'failed'; why: Trouble } | { state: 'ready'; uri: string };
export type Disk = {
  create(name: string): { write(piece: Uint8Array): void; keep(): string; drop(): void };
  has(uri: string): boolean;
  remove(uri: string): void;
  clear(): void;
};

const megabyte = 1024 * 1024;
/** The most the server hands out, and about the most an email can carry. */
export const largest = 25 * megabyte;

/** What to fetch while one file is on screen, in this order: the ones beside it, then the others. Then every page is ready,
 * and the viewer's own list knows what they all are. A large file waits until somebody goes there. */
export function beside(files: FileItem[], index: number, room = 10 * megabyte) {
  const order = files.map((_, i) => i).filter(i => i !== index).sort((a, b) => Math.abs(a - index) - Math.abs(b - index) || b - a);
  return order.filter(i => {
    const { uri, bytes } = files[i];
    if (uri) return true;
    if (bytes === null || bytes > room) return false;
    room -= bytes;
    return true;
  });
}

/** Fetches files and keeps them for a while, so that one opens at once the next time. */
export function createLoader(disk: Disk, { now = Date.now, room = 150 * megabyte, age = 12 * 3600_000,
  // The server first has to find the file in the mailbox. After that a pause means that it is over.
  patience = { first: 90_000, next: 30_000 } } = {}) {
  type Job = { controller: AbortController; waiting: number; done?: Promise<string | undefined> };
  const phases = new Map<string, Phase>();
  const jobs = new Map<string, Job>();
  /** The ones on the phone, the one used last at the end. */
  const kept = new Map<string, { uri: string; bytes: number; at: number }>();
  const listeners = new Set<() => void>();
  function set(key: string, phase?: Phase) {
    if (phase) phases.set(key, phase);
    else phases.delete(key);
    listeners.forEach(notify => notify());
  }
  function hold(key: string, uri: string, bytes: number) {
    kept.set(key, { uri, bytes, at: now() });
    set(key, { state: 'ready', uri });
  }
  /** How much room that gives. */
  function forget(key: string) {
    const file = kept.get(key);
    kept.delete(key);
    set(key);
    // Another version of the email can have the same file.
    if (!file || [...kept.values()].some(({ uri }) => uri === file.uri)) return 0;
    disk.remove(file.uri);
    return file.bytes;
  }
  /** Nobody has to tidy up. The last few stay whatever their size, because one of them can be on screen. */
  function tidy() {
    let total = [...new Map([...kept.values()].map(({ uri, bytes }) => [uri, bytes])).values()].reduce((sum, bytes) => sum + bytes, 0);
    for (const [key, { at }] of [...kept].slice(0, -12)) if (total > room || now() - at >= age) total -= forget(key);
  }

  async function fetch({ key, name, bytes, load }: FileItem, job: Job) {
    const { signal } = job.controller;
    const stop = () => job.controller.abort();
    let done = 0, told = 0, why: Trouble = 'failed';
    let timer = setTimeout(stop, patience.first);
    let file: ReturnType<Disk['create']> | undefined;
    set(key, { state: 'loading', done, total: bytes });
    try {
      const fits = (size: number | null) => { if ((size ?? 0) > largest) { why = 'too_large'; throw new Error(why); } };
      fits(bytes);
      const target = file = disk.create(name);
      const stopped = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('Stopped'))));
      const answer = await Promise.race([stopped, load!((piece, total) => {
        if (signal.aborted) throw new Error('Stopped');
        fits(total);
        fits(done += piece.length);
        target.write(piece);
        clearTimeout(timer);
        timer = setTimeout(stop, patience.next);
        // Often enough to look like it moves.
        if (now() - told < 100) return;
        told = now();
        set(key, { state: 'loading', done, total: total ?? bytes });
      }, signal)]);
      if (answer) why = answer;
      if (answer || signal.aborted) throw new Error(why);
      const uri = target.keep();
      hold(key, uri, done);
      tidy();
      return uri;
    } catch {
      file?.drop();
      if (job.waiting) set(key, { state: 'failed', why });
      // Everybody left, so nothing went wrong. Somebody may already be back and have asked again.
      else if (!jobs.has(key)) set(key);
    } finally {
      clearTimeout(timer);
      if (jobs.get(key) === job) jobs.delete(key);
    }
  }

  return {
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    phase: (key: string) => phases.get(key),
    /** A file that somebody added here. Nobody has to fetch it back. */
    put(key: string, name: string, bytes: Uint8Array) {
      let file: ReturnType<Disk['create']> | undefined;
      try {
        file = disk.create(name);
        file.write(bytes);
        hold(key, file.keep(), bytes.length);
        tidy();
      } catch { file?.drop(); /* The phone is full. It can still be fetched. */ }
    },
    /** The same bytes under another key. */
    also(from: string, to: string) {
      const file = kept.get(from);
      if (file && !kept.has(to)) hold(to, file.uri, file.bytes);
    },
    /** Where the file is on the phone. Undefined when it didn't come, and then `phase` says why.
     * A second call for the same file waits for the first. It stops when nobody waits for it any more. */
    async load(file: FileItem, signal: AbortSignal) {
      const { key } = file;
      if (file.uri) return file.uri;
      const ready = kept.get(key);
      if (ready && disk.has(ready.uri)) {
        kept.delete(key);
        kept.set(key, { ...ready, at: now() });
        return ready.uri;
      }
      // The system empties this folder when the phone is full.
      if (ready) forget(key);
      if (!file.load || signal.aborted) return;
      let job = jobs.get(key);
      if (job) job.waiting++;
      else {
        jobs.set(key, job = { controller: new AbortController(), waiting: 1 });
        job.done = fetch(file, job);
      }
      const { controller, done } = job;
      const mine = job;
      const leave = () => {
        if (--mine.waiting) return;
        if (jobs.get(key) === mine) jobs.delete(key);
        controller.abort();
      };
      signal.addEventListener('abort', leave, { once: true });
      try { return await done; } finally { signal.removeEventListener('abort', leave); }
    },
    /** For the end of a session. */
    wipe() {
      const running = [...jobs.values()];
      jobs.clear();
      for (const job of running) { job.waiting = 0; job.controller.abort(); }
      kept.clear();
      phases.clear();
      disk.clear();
      listeners.forEach(notify => notify());
    },
  };
}
export type Loader = ReturnType<typeof createLoader>;

/** Files that are only named, with nothing to open. */
export const listed = (files: readonly { name: string; bytes?: number | null }[]) =>
  files.map(({ name, bytes = null }, position): FileItem => ({ key: position + '/' + name, name, bytes }));

/** For a file that comes with the app. */
export const fromData = (bytes: Uint8Array): Load => async write => write(bytes, bytes.length);
