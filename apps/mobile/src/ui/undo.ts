/** What the card says when it is over. `failed` stays until somebody dismisses it. */
export type Ended = { message: string; title?: string; failed?: boolean; open?: () => void };

export type Offer = {
  /** The email this is about. */
  title?: string;
  /** What was done: "Approved". */
  message: string;
  /** Tells the server. Runs once, when it can no longer be taken back. `say` changes the card on the way: "Sending…".
   * Resolve with what is said last, or with nothing to let the card leave. */
  commit: (say: (message: string) => void) => Promise<Ended | void>;
  /** Puts the screen back as it was. */
  undo: () => void;
};

export type Card = {
  id: number; title?: string; message: string;
  /** `open` is the only one with an Undo. */
  phase: 'open' | 'working' | 'done' | 'failed';
  open?: () => void;
};

type Entry = Card & { offer: Offer; quiet: boolean; held: boolean; due: boolean; timer?: unknown };
type Clock = { set: (run: () => void, ms: number) => unknown; clear: (timer: unknown) => void };

/** How long each card stays. `open` is the time to undo. A screen reader needs more (setReading). */
export const times = { open: 5000, working: 8000, done: 2500 } as const;
const reading = 15000;

/**
 * Something a person did that they can still take back. The screen moves on at once and nobody waits: the server is
 * told when the time to undo has passed, or earlier when something else is done or the app is left.
 *
 * Undo is for the last thing done. Doing something else settles the one before it. If the app is killed while Undo is
 * on screen, nothing was done: a request still waits, a draft is still a draft.
 */
export function createUndo(clock: Clock = { set: setTimeout, clear: timer => clearTimeout(timer as ReturnType<typeof setTimeout>) }) {
  let entries: Entry[] = [];
  let count = 0;
  let slow = false;
  let shown: Card | undefined;
  const running = new Set<Promise<void>>();
  const listeners = new Set<() => void>();

  // One card at a time. What can still be undone goes first, then what failed, oldest first, then the latest result.
  function pick(): Entry | undefined {
    const seen = entries.filter(entry => !entry.quiet);
    return seen.find(entry => entry.phase === 'open') ?? seen.find(entry => entry.phase === 'failed') ?? seen.at(-1);
  }
  function changed() {
    const next = pick();
    const same = shown && next && shown.id === next.id && shown.message === next.message && shown.phase === next.phase &&
      shown.title === next.title && shown.open === next.open;
    if (!same) shown = next && { id: next.id, title: next.title, message: next.message, phase: next.phase, open: next.open };
    listeners.forEach(notify => notify());
  }
  const find = (id: number) => entries.find(entry => entry.id === id);
  const drop = (entry: Entry) => { clock.clear(entry.timer); entries = entries.filter(other => other !== entry); };
  function leaveAfter(entry: Entry, ms: number, then: () => void) {
    clock.clear(entry.timer);
    entry.timer = clock.set(then, slow ? Math.max(reading, ms) : ms);
  }

  function commit(entry: Entry) {
    if (entry.phase !== 'open') return;
    clock.clear(entry.timer);
    entry.phase = 'working';
    leaveAfter(entry, times.working, () => { entry.quiet = true; changed(); });
    const work = Promise.resolve().then(() => entry.offer.commit(message => {
      if (entry.phase !== 'working') return;
      entry.message = message;
      changed();
    })).then(ended => {
      if (!ended || (entry.quiet && !ended.failed)) return drop(entry);
      Object.assign(entry, { message: ended.message, title: ended.title ?? entry.title, open: ended.open,
        phase: ended.failed ? 'failed' : 'done', quiet: false });
      clock.clear(entry.timer);
      if (!ended.failed) leaveAfter(entry, times.done, () => { drop(entry); changed(); });
    }, () => drop(entry)).then(() => { running.delete(work); changed(); });
    running.add(work);
  }

  return {
    /** Offers Undo for something the screen already shows as done. Settles whatever could still be undone. */
    offer(offer: Offer): number {
      for (const entry of [...entries]) {
        commit(entry);
        // Its result is old news now. A failure still speaks up.
        if (entry.phase === 'done') drop(entry); else if (entry.phase !== 'failed') entry.quiet = true;
      }
      const entry: Entry = { id: ++count, title: offer.title, message: offer.message, phase: 'open', offer, quiet: false, held: false, due: false };
      entries = [...entries, entry];
      leaveAfter(entry, times.open, () => { if (entry.held) entry.due = true; else { commit(entry); changed(); } });
      changed();
      return entry.id;
    },
    /** False: too late, the server has been told. */
    undo(id: number): boolean {
      const entry = find(id);
      if (entry?.phase !== 'open') return false;
      drop(entry);
      entry.offer.undo();
      changed();
      return true;
    },
    /** A finger is on the card: the time doesn't run out under it. */
    hold(id: number, held: boolean) {
      const entry = find(id);
      if (!entry) return;
      entry.held = held;
      if (!held && entry.due) { entry.due = false; commit(entry); changed(); }
    },
    /** Swiped away. What could still be undone is settled now. False: it had already gone. */
    dismiss(id: number): boolean {
      const entry = find(id);
      if (!entry) return false;
      if (entry.phase === 'done' || entry.phase === 'failed') drop(entry);
      else { entry.quiet = true; commit(entry); }
      changed();
      return true;
    },
    /** Says how something ended after its own card was gone: the app was locked, or another workspace was open. */
    tell(ended: Ended): number {
      const entry: Entry = { id: ++count, title: ended.title, message: ended.message, open: ended.open, phase: ended.failed ? 'failed' : 'done',
        offer: { message: ended.message, commit: async () => {}, undo() {} }, quiet: false, held: false, due: false };
      entries = [...entries, entry];
      if (!ended.failed) leaveAfter(entry, times.done, () => { drop(entry); changed(); });
      changed();
      return entry.id;
    },
    /** Before the app is left, the account signed out or the workspace changed. Resolves when the server has answered. */
    async flush(): Promise<void> {
      entries.forEach(commit);
      changed();
      while (running.size) await Promise.all(running);
    },
    /** Something is not settled yet. */
    busy: () => running.size > 0 || entries.some(entry => entry.phase === 'open'),
    /** A screen reader is on. */
    setReading(on: boolean) { slow = on; },
    get: () => shown,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
}

export type Undo = ReturnType<typeof createUndo>;
export const undo = createUndo();
