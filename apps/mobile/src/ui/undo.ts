import type { MailCopy } from './receipt.ts';

type MailAction = {
  scope?: string;
  /** Read the exact version from the action, even after its list row leaves. */
  receipt?: () => MailCopy[];
};

/** What the card says when it is over. `failed` stays until somebody dismisses it. */
export type Ended = MailAction & { message: string; title?: string; failed?: boolean; open?: () => void;
  /** Only a confirmed send keeps the draft's floating confirmation. */
  sent?: boolean;
  /** Whoever tries the same thing again has seen that it failed: a newer card about it takes the place of this one. */
  about?: string;
  /** Somebody has read it and put it away, without opening anything. */
  closed?: () => void };

export type Offer = MailAction & {
  /** One draft, sent directly rather than submitted for approval. */
  draftSend?: boolean;
  /** True only when commit will restore the row without dispatching. */
  blocked?: Promise<boolean>;
  /** The email this is about. */
  title?: string;
  /** What was done: "Approved". */
  message: string;
  /** Tells the server. Runs once, when it can no longer be taken back. `say` changes the card on the way: "Sending…".
   * `told`: the server has agreed, and what is still going on only concerns the card, such as waiting for "Sent".
   * Resolve with what is said last, or with nothing to let the card leave. */
  commit: (say: (message: string) => void, told: () => void) => Promise<Ended | void>;
  /** Puts the screen back as it was. */
  undo: () => void;
  /** The server has to be told before this time: the request expires then. The time to undo is shorter for it. */
  until?: number;
  /** Nothing more to say once it can't be taken back. The card leaves then, and only a failure brings it back. */
  quiet?: boolean;
  about?: Ended['about'];
};

export type Card = MailAction & {
  id: number; title?: string; message: string;
  /** The same undo window on the original card and its read-only copy. */
  draftSend?: { startedAt: number; duration: number };
  /** `open` is the only one with an Undo. */
  phase: 'open' | 'working' | 'done' | 'failed';
  open?: () => void;
};

/** "Not sent. The limit is reached." is a title and a reason. So are two lines. One sentence is only a title. */
export function titleAndReason(message: string): [title: string, reason?: string] {
  const [, title, , reason] = /^(.+?)(\.\s+|。\s*|\n+)(\S.*)$/su.exec(message) ?? [];
  return title ? [title, reason] : [message.replace(/(?<!\.)\.$|。$/u, '')];
}

type ReceiptStatus = Pick<Card, 'message' | 'phase' | 'draftSend'>;
type Entry = Card & Pick<Ended, 'closed'> & { status?: ReceiptStatus; offer: Offer; quiet: boolean; held: boolean; due: boolean; timer?: unknown;
  /** It has been on screen. */
  seen?: boolean;
  /** Its time to leave came while a finger was on it. */
  leave?: () => void };
export type Clock = { set: (run: () => void, ms: number) => unknown; clear: (timer: unknown) => void; now?: () => number };
export const realTime: Clock = { set: (run, ms) => setTimeout(run, ms), clear: timer => clearTimeout(timer as ReturnType<typeof setTimeout>) };

/** How long each card stays. `open` is the time to undo. A screen reader needs more (setReading). */
export const times = { open: 5000, working: 8000, done: 3000 } as const;
/** The shortest time to undo with a screen reader. */
export const reading = 15000;

/**
 * Something a person did that they can still take back. The screen moves on at once and nobody waits: the server is
 * told when the time to undo has passed, or earlier when something else is done or the app is left.
 *
 * Undo is for the last thing done. Doing something else settles the one before it. If the app is killed while Undo is
 * on screen, nothing was done: a request still waits, a draft is still a draft.
 */
export function createUndo(clock = realTime) {
  let entries: Entry[] = [];
  let count = 0;
  let slow = 0;
  let shown: Card | undefined;
  let scope: string | undefined;
  /** What the server hasn't been told yet, or hasn't answered. */
  const running = new Set<Promise<void>>();
  const listeners = new Set<() => void>();
  const now = clock.now ?? Date.now;

  // One card at a time. What can still be undone goes first, then what failed, oldest first, then the latest result.
  function pick(): Entry | undefined {
    const seen = entries.filter(entry => !entry.quiet && (!scope || !entry.scope || entry.scope === scope));
    return seen.find(entry => entry.phase === 'open') ?? seen.find(entry => entry.phase === 'failed') ?? seen.at(-1);
  }
  function changed() {
    const next = pick();
    if (next && !next.seen) {
      next.seen = true;
      // Told while another card was over it: its time starts now.
      if (next.phase === 'done') leaveSoon(next);
    }
    const same = shown && next && shown.id === next.id && shown.message === next.message && shown.phase === next.phase &&
      shown.title === next.title && shown.open === next.open && shown.receipt === next.receipt;
    if (!same) shown = next && { id: next.id, title: next.title, message: next.message, phase: next.phase, open: next.open,
      ...(next.receipt && { receipt: next.receipt }), ...(next.scope && { scope: next.scope }),
      ...(next.draftSend && { draftSend: next.draftSend }) };
    listeners.forEach(notify => notify());
  }
  const find = (id: number) => entries.find(entry => entry.id === id);
  const drop = (entry: Entry) => { clock.clear(entry.timer); entries = entries.filter(other => other !== entry); };
  function forget(about?: string) {
    if (about) entries.filter(({ phase, offer }) => phase === 'failed' && offer.about === about).forEach(drop);
  }
  function leaveAfter(entry: Entry, ms: number, then: () => void) {
    stay(entry);
    entry.timer = clock.set(() => { if (entry.held) entry.leave = then; else then(); }, Math.max(slow, ms));
  }
  const leaveSoon = (entry: Entry) => leaveAfter(entry, times.done, () => { drop(entry); changed(); });
  function stay(entry: Entry) {
    clock.clear(entry.timer);
    entry.leave = undefined;
  }
  const left = (entry: Entry) => entry.offer.until === undefined ? Infinity : entry.offer.until - now();

  /** The time to undo is over. A finger on the card stops it, but never past the time the server has to know. */
  function expire(entry: Entry) {
    const rest = left(entry);
    if (entry.held && rest > 0) {
      entry.due = true;
      if (rest < Infinity) entry.timer = clock.set(() => expire(entry), rest);
      return;
    }
    commit(entry);
    changed();
  }

  function commit(entry: Entry) {
    if (entry.phase !== 'open') return;
    clock.clear(entry.timer);
    entry.phase = 'working';
    if (entry.offer.quiet) entry.quiet = true;
    else leaveAfter(entry, times.working, () => { entry.quiet = true; changed(); });
    let told = () => {};
    const telling = new Promise<void>(resolve => {
      told = () => { running.delete(telling); resolve(); changed(); };
    });
    running.add(telling);
    void Promise.resolve().then(() => entry.offer.commit(message => {
      if (entry.phase !== 'working') return;
      entry.message = message;
      changed();
    }, told)).then(ended => {
      if (!entries.includes(entry)) return;
      if (!ended || (entry.quiet && !ended.failed)) return drop(entry);
      Object.assign(entry, { message: ended.message, title: ended.title ?? entry.title, open: ended.open, closed: ended.closed,
        draftSend: ended.sent && !ended.failed ? entry.draftSend : undefined,
        receipt: ended.failed ? undefined : ended.receipt ?? entry.receipt,
        phase: ended.failed ? 'failed' : 'done', quiet: false });
      if (ended.failed) stay(entry); else leaveSoon(entry);
    }, () => drop(entry)).then(told);
  }

  return {
    /** A pending failure in another workspace must not block this workspace’s cards. */
    showing(active: string | undefined) {
      if (scope === active) return;
      scope = active;
      changed();
    },
    /** Offers Undo for something the screen already shows as done. Settles whatever could still be undone. */
    offer(offer: Offer): number {
      forget(offer.about);
      for (const entry of [...entries]) {
        commit(entry);
        // Its result is old news now. A failure still speaks up, and so does what nobody has seen yet.
        if (entry.phase === 'working') entry.quiet = true;
        else if (entry.phase === 'done' && entry.seen) drop(entry);
      }
      const entry: Entry = { id: ++count, title: offer.title, message: offer.message, receipt: offer.receipt, scope: offer.scope, phase: 'open', offer, quiet: false, held: false, due: false };
      entries = [...entries, entry];
      const rest = left(entry);
      const duration = Math.min(Math.max(slow, times.open), rest);
      if (offer.draftSend) entry.draftSend = { startedAt: now(), duration };
      if (rest <= 0) commit(entry);
      else entry.timer = clock.set(() => expire(entry), duration);
      // On a known failure, there is no reason to wait out Undo to give the mail back.
      void offer.blocked?.then(blocked => {
        if (blocked && entries.includes(entry) && entry.phase === 'open') expire(entry);
      });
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
      if (held) return;
      if (entry.due) { entry.due = false; commit(entry); changed(); }
      entry.leave?.();
    },
    /** Swiped away, or `opened`. What could still be undone is settled now. False: it had already gone. */
    dismiss(id: number, opened = false): boolean {
      const entry = find(id);
      if (!entry) return false;
      if (entry.phase === 'done' || entry.phase === 'failed') {
        drop(entry);
        if (!opened) entry.closed?.();
      }
      else { entry.quiet = true; commit(entry); }
      changed();
      return true;
    },
    /** Says how something ended that has no card: it moved by itself, or its own card was gone. */
    tell(ended: Ended): number {
      forget(ended.about);
      const entry: Entry = { id: ++count, title: ended.title, message: ended.message, receipt: ended.receipt, scope: ended.scope, open: ended.open, closed: ended.closed, phase: ended.failed ? 'failed' : 'done',
        offer: { message: ended.message, about: ended.about, commit: async () => {}, undo() {} }, quiet: false, held: false, due: false };
      entries = [...entries, entry];
      changed();
      return entry.id;
    },
    /** Somebody tries the same thing again: that it failed before is no news any more, however it goes this time. */
    again(about: string) { forget(about); changed(); },
    /** Before the app is left, the account signed out or the workspace changed. Resolves when the server has answered. */
    async flush(): Promise<void> {
      entries.forEach(commit);
      changed();
      while (running.size) await Promise.all(running);
    },
    /** Signed out: nothing of that account is said any more. Whatever has to be told is told before (`flush`). */
    clear() {
      entries.forEach(entry => clock.clear(entry.timer));
      entries = [];
      changed();
    },
    /** Everything that says that it failed, also behind the card on screen. */
    failed: () => entries.flatMap(({ id, phase }) => phase === 'failed' ? [id] : []),
    /** Of what failed this one is seen first, not the oldest. */
    first(id: number) {
      entries = [...entries.filter(entry => entry.id === id), ...entries.filter(entry => entry.id !== id)];
      changed();
    },
    /** Something is not settled yet. */
    busy: () => running.size > 0 || entries.some(entry => entry.phase === 'open'),
    /** What this person needs at least, for a card to be read and reached: a screen reader (`true`), or the phone's own setting. */
    setReading(on: boolean | number) { slow = on === true ? reading : Number(on); },
    // A receipt stays open after the notification times out, or another action
    // takes its place. Track only this operation and keep the snapshot stable.
    receiptStatus(id: number, owner?: string): ReceiptStatus | undefined {
      const entry = find(id);
      if (!entry || entry.scope !== owner || (scope && owner && scope !== owner)) return;
      if (entry.status?.phase !== entry.phase || entry.status.message !== entry.message) {
        entry.status = { phase: entry.phase, message: entry.message, ...(entry.draftSend && { draftSend: entry.draftSend }) };
      }
      return entry.status;
    },
    get: () => shown,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
}

export type Undo = ReturnType<typeof createUndo>;
export const undo = createUndo();
