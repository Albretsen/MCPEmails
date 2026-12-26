import type { Memory } from '../approval/memory.ts';

/** `later`: no answer, or not now. `failed`: an answer that decides nothing, and after a few of them the change goes back. */
export type Answer<Done, Why> = { done: Done } | { refused: Why } | 'later' | 'failed';
/** Brings one kind of change to the server, and only as the version it was made from. */
export type Courier<Value, Done = unknown, Why = unknown> = {
  deliver: (value: Value) => Promise<Answer<Done, Why>>;
  /** Two changes of the same thing, before anybody was asked for either. The first one says what they were made from. */
  merge: (first: Value, second: Value) => Value;
  /** A change made after the `first` one was asked for, once that one has become `done`. */
  after: (value: Value, done: Done, first: Value) => Value;
  /** The server doesn’t take it. It goes back to where it was made, with the reason. */
  back: (value: Value, why: Why | undefined) => void;
};
type Entry = { kind: string; target: string; value: unknown; tries?: number;
  /** The server was asked for it, and may have it whatever was heard since. */
  asked?: boolean };
export type Outbox = ReturnType<typeof createOutbox>;

/** Every queue that can bring something to the server right now. The one of the drafts is in it as well. */
export const bringers = new Set<() => Promise<unknown>>();
/** Whoever signs out has no later: what waits is tried now, also after a failure. Ends when there is nothing more to try. */
export const bring = () => Promise.all([...bringers].map(run => run()));

const place = 'typed/outbox';
/** With the pauses in between, a server that is in trouble for a minute or two gives nobody their text back. */
const patience = 8;

/**
 * Changes a person has made and the server doesn't have yet. They go one at a time, in the order they were made, as
 * soon as there is a connection, also after the app was closed. Whoever closed the app in the middle of a delivery
 * can't know whether it arrived, so it is made again: it still names the version it was made from, and a server that
 * already has it says so. For the same reason nothing is changed any more about one that was asked for: the next one goes
 * behind it, and is made from what became of it.
 *
 * Only for what may just as well happen later. Approving, rejecting, sending and discarding never come here.
 */
export function createOutbox(memory: Memory, { pauses = [2000, 5000, 15_000, 30_000],
  clock = { set: (run: () => void, ms: number): unknown => setTimeout(run, ms), clear: (timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>) },
} = {}) {
  const same = (kind: string, target: string) => (entry: Entry) => entry.kind === kind && entry.target === target;
  const name = (kind: string, target: string) => JSON.stringify([kind, target]);
  // An app that was closed can have asked for the first change of each thing. The one behind it only leaves after it.
  const read = (saved: unknown): Entry[] => !Array.isArray(saved) ? [] : saved.filter(entry => typeof entry?.kind === 'string' && typeof entry.target === 'string')
    .map(({ kind, target, value }, i, all) => ({ kind, target, value, asked: all.findIndex(same(kind, target)) === i }));
  let entries = read(memory.get(place));
  /** Everything that was changed since the app was opened. */
  const since = new Set<string>();
  const couriers = new Map<string, Courier<any, any, any>>();
  const listeners = new Set<() => void>();
  let walk: Promise<void> | undefined;
  let again = false;
  /** The server has answered, and it didn't help. Only time does, or somebody who saves again. */
  let resting = false;
  let quiet = 0;
  let timer: unknown;

  function change(next: Entry[]) {
    entries = next;
    memory.set(place, next.length ? next.map(({ kind, target, value }) => ({ kind, target, value })) : undefined);
    listeners.forEach(listener => listener());
  }

  async function deliver() {
    const waiting = new Set<string>();
    for (;;) {
      const entry = entries.find(({ kind, target }) => couriers.has(kind) && !waiting.has(kind) && !waiting.has(name(kind, target)));
      if (!entry) return;
      const { kind, target } = entry;
      const courier = couriers.get(kind)!;
      entry.asked = true;
      const answer = await courier.deliver(entry.value).catch((): 'later' => 'later');
      if (answer === 'later') { waiting.add(kind); continue; }
      if (answer === 'failed') {
        resting = true;
        entry.tries = (entry.tries ?? 0) + 1;
        if (entry.tries < patience) { waiting.add(name(kind, target)); continue; }
      }
      const rest = entries.filter(other => other !== entry);
      quiet = 0;
      if (typeof answer === 'object' && 'done' in answer) {
        change(rest.map(other => same(kind, target)(other) ? { ...other, value: courier.after(other.value, answer.done, entry.value) } : other));
      } else {
        // Whatever was made on top of it goes back as well. It is the newest, so it holds everything.
        const newest = rest.findLast(same(kind, target)) ?? entry;
        change(rest.filter(other => !same(kind, target)(other)));
        courier.back(newest.value, answer === 'failed' ? undefined : answer.refused);
      }
    }
  }

  function go(): Promise<void> {
    clock.clear(timer);
    timer = undefined;
    if (walk) { again = true; return walk; }
    resting = false;
    return walk = deliver().finally(() => {
      walk = undefined;
      if (again) { again = false; return go(); }
      if (entries.some(({ kind }) => couriers.has(kind)))
        timer = clock.set(go, pauses[Math.min(quiet++, pauses.length - 1)]);
    });
  }

  // The phone was slower than somebody who saved something. What waited there goes first, but never over a newer change.
  memory.late?.(came => {
    const before = read(came.get(place)).filter(({ kind, target }) => !since.has(name(kind, target)));
    if (!before.length) return;
    change([...before, ...entries]);
    void go();
  });

  const find = (kind: string, target: string) => entries.findLast(same(kind, target));
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    snapshot: (): readonly { kind: string; target: string; value: unknown }[] => entries,
    /** The last change of this thing that the server doesn’t have. */
    find: <Value,>(kind: string, target: string) => find(kind, target)?.value as Value | undefined,
    /** Nothing brings a kind of change anywhere until somebody can. */
    courier<Value, Done, Why>(kind: string, courier: Courier<Value, Done, Why>) {
      couriers.set(kind, courier);
      bringers.add(go);
      void go();
      const leave = () => {
        if (couriers.get(kind) === courier) couriers.delete(kind);
        if (!couriers.size) bringers.delete(go);
      };
      // The app can be locked while it is delivering. That is finished first.
      return () => { if (walk) void walk.finally(leave); else leave(); };
    },
    put(kind: string, target: string, value: unknown) {
      const last = find(kind, target);
      const courier = couriers.get(kind);
      since.add(name(kind, target));
      // Whoever saves it again gives it the whole time again.
      for (const entry of entries) if (same(kind, target)(entry)) entry.tries = 0;
      if (last && !last.asked && courier) {
        change(entries.map(entry => entry === last ? { kind, target, value: courier.merge(entry.value, value) } : entry));
      } else change([...entries, { kind, target, value }]);
      quiet = 0;
      void go();
    },
    /** There may be a connection again, or not much time left. Ends when there is nothing more to try right now. */
    poke(): Promise<void> {
      if (resting || !entries.length) return Promise.resolve(walk);
      quiet = 0;
      return go();
    },
  };
}

const boxes = new WeakMap<Memory, Outbox>();
/** The one of this person in this workspace. Like what it is kept in it outlives the screens, which only bring the couriers. */
export function outboxOf(memory: Memory): Outbox {
  if (!boxes.has(memory)) boxes.set(memory, createOutbox(memory));
  return boxes.get(memory)!;
}
