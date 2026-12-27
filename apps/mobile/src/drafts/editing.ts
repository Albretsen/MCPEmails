import { addresses, finished, limitProblem, normalizeRecipients, recipientProblem } from '../approval/addressUtils.ts';
import type { Draft, DraftProblem } from '../approval/fixture.ts';
import { t } from '../i18n/index.ts';
import type { Problem } from '../settings/approval.ts';
import type { Opened, Reading } from './contract.ts';
import { holds, keyOf, type Change, type Edited } from './store.ts';
import { saveProblem } from './words.ts';

/** What was typed and isn't saved yet, and the version it was typed for. `tried`: see `Typed`. */
export type Typing = { opened: Opened; next: Draft; tried?: Change[] };
export type Typed = {
  /** The draft as the mailbox holds it. A send is about this and nothing else. */
  base: Opened;
  /** The fields on screen. */
  next: Draft;
  phase: 'idle' | 'saving' | 'saved' | 'failed';
  /** On screen is something that isn't saved, or nobody knows what is. */
  dirty: boolean;
  /** Saves for `base` that got no answer. The mailbox may hold any of them instead of it. */
  tried: Change[];
  problem?: Problem;
  /** The same, when it belongs to one field. */
  mark?: DraftProblem;
  /** Nothing is wrong with it, so it is saved again by itself. */
  retry: boolean;
  /** There was no connection, and nothing has left the phone since. */
  offline: boolean;
  /** This save takes a while, or isn't the first try. The phone has the text and brings it to the mailbox. */
  kept: boolean;
  /** The mailbox has to be reconnected before anything can be saved. */
  disconnected?: boolean;
  /** The mailbox no longer accepts this text as it is: the person decides. `mine`: it can still be saved to `latest`.
   * `over`: it isn't a draft any more, so the text can only be copied. */
  conflict?: { latest?: Opened; mine: boolean; over: boolean };
  /** Goes up when something else is on screen than the person typed or has seen. */
  seed: number;
};
export type Editing = ReturnType<typeof createEditing>;

/** What the page says about the text. Nothing while somebody types. What the phone keeps is as good as saved. */
export const statusOf = ({ phase, retry, kept }: Typed): 'saving' | 'saved' | 'failed' | undefined =>
  phase === 'idle' ? undefined : phase === 'failed' && !retry ? 'failed' : phase === 'saving' && !kept ? 'saving' : 'saved';

export const fieldsOf = (draft: Opened): Draft => ({
  title: draft.subject, summary: draft.edit ? draft.edit.body ?? draft.text ?? '' : draft.text ?? '', mailbox: draft.from,
  recipient: draft.to.join(', '), cc: draft.cc.join(', '), bcc: draft.bcc.join(', '), scheduled: null, attachments: [],
});

const changeOf = (base: Opened, next: Draft): Change => ({
  to: addresses(next.recipient), cc: addresses(next.cc), bcc: addresses(next.bcc),
  // The subject field wraps, but a subject is one line.
  subject: next.title.replace(/\s*[\r\n]+\s*/g, ' ').trim(),
  ...(base.edit?.body == null ? {} : { body: next.summary }),
});

/** Why this can't be saved as it is. An unfinished draft is fine, a wrong address is not. */
function wrong(base: Opened, change: Change, next: Draft, domain?: string): DraftProblem | undefined {
  const recipients = { recipient: normalizeRecipients(next.recipient), cc: normalizeRecipients(next.cc), bcc: normalizeRecipients(next.bcc) };
  return recipientProblem(recipients, true) ?? limitProblem({ ...recipients, title: change.subject, summary: change.body ?? '' }, domain,
    // Only what was added. An address that was there already doesn't stop another change.
    [...base.to, ...base.cc, ...base.bcc].flatMap(addresses)) ?? undefined;
}

const waits = [2000, 5000, 15000, 30000];
/** As long as somebody sees that a save is on its way. */
export const brief = 3000;
/** Of the saves without an answer, only the newest are remembered. */
const most = 20;

/**
 * The fields of one draft, saved as the person goes, also after its page has
 * closed. One save runs at a time, always against the version the last one gave,
 * so two can't cross. Without an answer it is tried again until it is saved, or
 * until somebody is needed for it. Text that couldn't be saved is never dropped
 * here: only the person can do that.
 */
export function createEditing(save: (base: Opened, change: Change, tried: Change[]) => Promise<Edited>, { draft, typing, domain, landed, keep, now = Date.now,
  pause = ms => new Promise(resolve => setTimeout(resolve, ms)) }: {
  draft: Opened; typing?: Typing; domain?: string;
  /** Finds out what became of saves that got no answer, without saving anything. */
  landed?: (base: Opened, tried: Change[], until: number) => Promise<Opened | undefined>;
  /** Told what isn't saved yet, and `undefined` once everything is. */
  keep?: (base: Opened, typing: Typing | undefined) => void;
  now?: () => number;
  /** Until the next try. Shorter when the connection is back. It fails once nobody is signed in any more. */
  pause?: (ms: number) => Promise<void>;
}) {
  const first = typing?.opened ?? draft;
  let state: Typed = { base: first, next: typing?.next ?? fieldsOf(first), phase: 'idle', dirty: false, tried: typing?.tried ?? [], retry: false, offline: false, kept: false, seed: 0 };
  const same = (a: Change, b: Change) => JSON.stringify(a) === JSON.stringify(b);
  const unsaved = ({ base, next, tried }: Typed) => {
    // Also when the text is what it was before: the mailbox may have another one by now.
    if (tried.length) return true;
    if (!base.edit || !base.canEdit) return false;
    const change = changeOf(base, next);
    return !holds(base, change) && !same(change, changeOf(base, fieldsOf(base)));
  };
  state.dirty = unsaved(state);
  let running: Promise<boolean> | undefined;
  let paused = false;
  let failures = 0;
  let waiting = false;
  const listeners = new Set<() => void>();
  function set(change: Partial<Typed>) {
    state = { ...state, ...change };
    state.dirty = unsaved(state);
    const { base, next, tried, dirty } = state;
    keep?.(base, dirty ? { opened: base, next, ...(tried.length ? { tried } : {}) } : undefined);
    listeners.forEach(notify => notify());
  }
  /** The next try comes by itself. */
  function later() {
    if (waiting) return;
    waiting = true;
    void pause(waits[Math.min(failures++, waits.length - 1)]).then(() => {
      waiting = false;
      if (state.retry) void flush(true);
    }, () => {});
  }
  /** What was typed, as it would be saved, and why it can't be. */
  function checked() {
    const change = changeOf(state.base, finished(state.next));
    return { change, mark: wrong(state.base, change, state.next, domain) };
  }
  const refuse = (mark: DraftProblem) => set({ phase: 'failed', problem: [t('Not saved'), mark.reason], mark, retry: false });
  /** Puts what the mailbox holds on screen. */
  const adopt = (base: Opened) => set({ base, next: fieldsOf(base), phase: 'idle', tried: [], problem: undefined, mark: undefined, retry: false, conflict: undefined, seed: state.seed + 1 });
  /** One save. The mailbox may hold this text from the moment it is asked, also when the app closes before the answer is here. */
  async function attempt(change: Change): Promise<Edited> {
    const { base, tried } = state;
    if (!tried.some(before => same(before, change))) set({ tried: [...tried, change].slice(-most) });
    const result = await save(base, change, tried).catch((): Edited => ({ status: 'unavailable' }));
    if (result.status === 'saved' && result.earlier) {
      set({ base: result.draft, tried: [] });
      return attempt(change);
    }
    // It certainly isn't there.
    if (result.status !== 'saved' && (result.status !== 'unavailable' || result.cause)) set({ tried });
    return result;
  }

  /**
   * Resolves to whether everything that was on screen is saved. `quiet`: the person
   * is still typing, so an address that isn't finished is not a mistake yet.
   */
  async function flush(quiet = false): Promise<boolean> {
    if (running) return await running && flush(quiet);
    if (!state.dirty) return true;
    if (paused || state.conflict) return false;
    const { next } = state;
    const { change, mark } = checked();
    if (mark) { if (!quiet) refuse(mark); return false; }
    running = (async () => {
      set({ phase: 'saving', problem: undefined, mark: undefined, kept: state.retry, retry: false, disconnected: false });
      const timer = setTimeout(() => set({ kept: true }), brief);
      const result = await attempt(change).finally(() => clearTimeout(timer));
      if (result.status === 'saved') {
        failures = 0;
        // Text typed since then stays.
        const typedOn = state.next !== next;
        set({ base: result.draft, tried: [], phase: typedOn ? 'idle' : 'saved', offline: false });
        // The mailbox stored it in another way, or there is more to see. What is on screen is what a send is about.
        if (result.other || !typedOn && state.dirty) set({ seed: state.seed + 1, ...(typedOn ? {} : { next: fieldsOf(result.draft) }) });
        return true;
      }
      const latest = result.latest?.status === 'ok' ? result.latest.draft : undefined;
      const ended = !['unavailable', 'turned_down', 'reconnect', 'recipients'].includes(result.status);
      const retry = result.status === 'unavailable';
      set({ phase: 'failed', problem: saveProblem(result.status), retry, disconnected: result.status === 'reconnect',
        offline: result.cause === 'offline' || state.offline && !!result.cause,
        // What the mailbox holds is known now, and it is no save of this person.
        ...(ended && { tried: [], conflict: { latest, mine: result.status === 'changed' && !!latest, over: ['gone', 'sent', 'held'].includes(result.status) } }) });
      if (retry) later();
      return false;
    })().finally(() => { running = undefined; });
    return running;
  }

  return {
    get: () => state,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
    type(change: (next: Draft) => Draft) {
      const next = change(state.next);
      if (next === state.next) return;
      // While a save runs, or the person has to choose, that stays on screen.
      const idle = !running && !state.conflict;
      set({ next, ...(idle ? { phase: 'idle' as const, problem: undefined, mark: undefined, retry: false } : {}) });
    },
    flush,
    /** Marks an address that is wrong. Said at once, before anything is saved or sent. */
    check(): boolean {
      const { mark } = state.dirty ? checked() : {};
      if (mark) refuse(mark);
      return !mark;
    },
    /** For a send: resolves once everything on screen is saved. False: somebody is needed for it, or `until` has passed. */
    async settle(until = 0): Promise<boolean> {
      for (;;) {
        if (await flush()) { if (!state.dirty) return true; }
        else if (!state.retry || now() >= until) return false;
        else await pause(waits[0]);
      }
    },
    /** For a discard: waits for a running save without starting one, and finds out about those that got no answer. */
    async rest(until = 0) {
      while (running) await running;
      const { base, tried } = state;
      const draft = tried.length ? await landed?.(base, tried, until).catch(() => undefined) : undefined;
      if (draft) set({ base: draft, tried: [] });
    },
    /** This version is being discarded. No save makes another one of it, and no other one takes its place on screen. */
    pause(on: boolean) { paused = on; },
    /** The person's answer when the draft also changed somewhere else. */
    keepMine() {
      const latest = state.conflict?.mine ? state.conflict.latest : undefined;
      if (!latest) return Promise.resolve(false);
      set({ base: latest, conflict: undefined, phase: 'idle', problem: undefined, mark: undefined });
      return flush();
    },
    /** Drops what was typed. */
    drop() { adopt(state.conflict?.latest ?? state.base); },
    /**
     * What a later read found. `since`: the version on screen when it was asked for.
     * Typed text always stays: the next save finds out about the other version.
     */
    refreshed(reading: Reading, since: string): 'same' | 'changed' | 'ended' | 'ignored' {
      if (running || paused || since !== state.base.version || reading.status === 'failed') return 'ignored';
      if (reading.status !== 'ok') return state.dirty ? 'ignored' : 'ended';
      const { draft: now } = reading;
      if (now.version === state.base.version) { set({ base: now }); return 'same'; }
      if (state.dirty) return 'ignored';
      adopt(now);
      return 'changed';
    },
  };
}

/** Where typed text is kept, by the id the draft has now. */
export const typingKey = (draft: Parameters<typeof keyOf>[0]) => 'draft/' + keyOf(draft);
