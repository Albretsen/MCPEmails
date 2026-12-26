import type { Memory } from '../approval/memory.ts';

/** `later`: no answer, or not now. `failed`: an answer that decides nothing, and after a few of them the change goes back. */
export type Answer<Done, Why> = { done: Done } | { refused: Why } | 'later' | 'failed';
/** Brings one kind of change to the server, and only as the version it was made from. */
export type Courier<Value, Done = unknown, Why = unknown, Now = unknown> = {
  deliver: (value: Value, now: Now | undefined) => Promise<Answer<Done, Why>>;
  /** Two changes of the same thing, before either has left. The first one says what they were made from. */
  merge: (first: Value, second: Value) => Value;
  /** A change made while the one before it was on its way, once that one has become `done`. */
  after: (value: Value, done: Done) => Value;
  /** The server doesn’t take it. It goes back to where it was made, with the reason. */
  back: (value: Value, why: Why | undefined) => void;
};
type Entry = { kind: string; target: string; value: unknown; now?: unknown; tries?: number };
export type Outbox = ReturnType<typeof createOutbox>;

const place = 'typed/outbox';
const patience = 3;

/**
 * Changes a person has made and the server doesn't have yet. They go one at a time, in the order they were made, as
 * soon as there is a connection, also after the app was closed. Whoever closed the app in the middle of a delivery
 * can't know whether it arrived, so it is made again: it still names the version it was made from, and a server that
 * already has it says so.
 *
 * Only for what may just as well happen later. Approving, rejecting, sending and discarding never come here.
 */
export function createOutbox(memory: Memory, { pauses = [2000, 5000, 15_000, 30_000],
  clock = { set: (run: () => void, ms: number): unknown => setTimeout(run, ms), clear: (timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>) },
} = {}) {
  const saved = memory.get<Entry[]>(place);
  let entries: Entry[] = Array.isArray(saved) ? saved.filter(entry => typeof entry?.kind === 'string' && typeof entry.target === 'string') : [];
  const couriers = new Map<string, Courier<any, any, any, any>>();
  /** What the last delivery of a thing turned it into, for a decision that was made about the change itself. */
  const became = new Map<string, unknown>();
  const listeners = new Set<() => void>();
  let running: Entry | undefined;
  let walk: Promise<void> | undefined;
  let again = false;
  let quiet = 0;
  let timer: unknown;
  let stopped = false;

  const same = (kind: string, target: string) => (entry: Entry) => entry.kind === kind && entry.target === target;
  const name = (kind: string, target: string) => JSON.stringify([kind, target]);
  function change(next: Entry[]) {
    entries = next;
    // What only this run of the app knows, such as a file it still has open, stays here.
    memory.set(place, next.length ? next.map(({ kind, target, value }) => ({ kind, target, value })) : undefined);
    listeners.forEach(listener => listener());
  }

  async function deliver() {
    const waiting = new Set<string>();
    for (;;) {
      const entry = entries.find(({ kind, target }) => couriers.has(kind) && !waiting.has(kind) && !waiting.has(name(kind, target)));
      if (!entry || stopped) return;
      const { kind, target } = entry;
      const courier = couriers.get(kind)!;
      running = entry;
      const answer = await courier.deliver(entry.value, entry.now).catch((): 'later' => 'later');
      running = undefined;
      if (stopped) return;
      if (answer === 'later') { waiting.add(kind); continue; }
      if (answer === 'failed') {
        entry.tries = (entry.tries ?? 0) + 1;
        if (entry.tries < patience) { waiting.add(name(kind, target)); continue; }
      }
      const rest = entries.filter(other => other !== entry);
      quiet = 0;
      if (typeof answer === 'object' && 'done' in answer) {
        became.set(name(kind, target), answer.done);
        change(rest.map(other => same(kind, target)(other) ? { ...other, value: courier.after(other.value, answer.done) } : other));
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
    if (walk) again = true;
    walk ??= deliver().finally(() => {
      walk = undefined;
      if (stopped) return;
      if (again) { again = false; void go(); }
      else if (entries.some(({ kind }) => couriers.has(kind)))
        timer = clock.set(() => void go(), pauses[Math.min(quiet++, pauses.length - 1)]);
    });
    return walk;
  }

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
    courier<Value, Done, Why, Now>(kind: string, courier: Courier<Value, Done, Why, Now>) {
      couriers.set(kind, courier);
      void go();
      return () => { if (couriers.get(kind) === courier) couriers.delete(kind); };
    },
    /** `now` is for a delivery while the app is still open. */
    put(kind: string, target: string, value: unknown, now?: unknown) {
      const last = find(kind, target);
      const courier = couriers.get(kind);
      became.delete(name(kind, target));
      if (last && last !== running && courier) {
        change(entries.map(entry => entry === last ? { kind, target, value: courier.merge(entry.value, value), now } : entry));
      } else change([...entries, { kind, target, value, now }]);
      quiet = 0;
      void go();
    },
    /** Takes a change back before it leaves. Undefined when there is none, or it is already on its way. */
    take<Value>(kind: string, target: string) {
      const last = find(kind, target);
      if (!last || last === running) return;
      change(entries.filter(entry => entry !== last));
      return last.value as Value;
    },
    /** Whether the server has everything that was changed about this thing, after one more try. `done` is what the last change became. */
    async settled(kind: string, target: string): Promise<{ done?: unknown } | undefined> {
      // The first walk may already have been past it.
      for (let i = 0; i < 2 && find(kind, target); i++) await go();
      if (find(kind, target)) return;
      const key = name(kind, target);
      return became.has(key) ? { done: became.get(key) } : {};
    },
    /** There may be a connection again. */
    poke() { quiet = 0; if (entries.length) void go(); },
    /** Its screens are gone. What is still here is delivered by the next ones. */
    stop() {
      stopped = true;
      clock.clear(timer);
      couriers.clear();
      listeners.clear();
    },
  };
}
