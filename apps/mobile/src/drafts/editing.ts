import { addresses, finished, limitProblem, normalizeRecipients, recipientProblem } from '../approval/addressUtils.ts';
import type { Draft, DraftProblem } from '../approval/fixture.ts';
import { t } from '../i18n/index.ts';
import type { Problem } from '../settings/approval.ts';
import type { Opened, Reading } from './contract.ts';
import { holds, keyOf, type Change, type Edited } from './store.ts';
import { saveProblem } from './words.ts';

/** What was typed and isn't saved yet, and the version it was typed for. */
export type Typing = { opened: Opened; next: Draft };
export type Typed = {
  /** The draft as the mailbox holds it. A send is about this and nothing else. */
  base: Opened;
  /** The fields on screen. */
  next: Draft;
  phase: 'idle' | 'saving' | 'saved' | 'failed';
  /** On screen is something that isn't saved. */
  dirty: boolean;
  problem?: Problem;
  /** The same, when it belongs to one field. */
  mark?: DraftProblem;
  /** Nothing is wrong with it, so it is saved again by itself. */
  retry: boolean;
  /** This save takes a while, or isn't the first try. The phone has the text and brings it to the mailbox. */
  kept: boolean;
  /** The mailbox has to be reconnected before anything can be saved. */
  disconnected?: boolean;
  /** The mailbox no longer accepts this text as it is: the person decides. `mine`: it can still be saved to `latest`.
   * `over`: it isn't a draft any more, so the text can only be copied. */
  conflict?: { latest?: Opened; mine: boolean; over: boolean };
  /** Goes up when the app itself puts other text in the fields. */
  seed: number;
  /** Saved, but not read back, so nothing on screen can be sent. */
  lost: boolean;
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

/**
 * The fields of one draft, saved as the person goes, also after its page has
 * closed. One save runs at a time, always against the version the last one gave,
 * so two can't cross. Without an answer it is tried again until it is saved, or
 * until somebody is needed for it. Text that couldn't be saved is never dropped
 * here: only the person can do that.
 */
export function createEditing(save: (base: Opened, change: Change) => Promise<Edited>, { draft, typing, domain, keep, now = Date.now,
  pause = ms => new Promise(resolve => setTimeout(resolve, ms)) }: {
  draft: Opened; typing?: Typing; domain?: string;
  /** Told what isn't saved yet, and `undefined` once everything is. */
  keep?: (base: Opened, typing: Typing | undefined) => void;
  now?: () => number;
  /** Until the next try. Shorter when the connection is back. It fails once nobody is signed in any more. */
  pause?: (ms: number) => Promise<void>;
}) {
  const first = typing?.opened ?? draft;
  let state: Typed = { base: first, next: typing?.next ?? fieldsOf(first), phase: 'idle', dirty: false, retry: false, kept: false, seed: 0, lost: false };
  const differs = (base: Opened, next: Draft) => {
    if (!base.edit || !base.canEdit) return false;
    const change = changeOf(base, next);
    return !holds(base, change) && JSON.stringify(change) !== JSON.stringify(changeOf(base, fieldsOf(base)));
  };
  state.dirty = differs(state.base, state.next);
  let running: Promise<boolean> | undefined;
  let paused = false;
  let failures = 0;
  let waiting = false;
  const listeners = new Set<() => void>();
  function set(change: Partial<Typed>) {
    state = { ...state, ...change };
    state.dirty = !state.lost && differs(state.base, state.next);
    keep?.(state.base, state.dirty ? { opened: state.base, next: state.next } : undefined);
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
  const adopt = (base: Opened) => set({ base, next: fieldsOf(base), phase: 'idle', problem: undefined, mark: undefined, retry: false, conflict: undefined, seed: state.seed + 1 });

  /**
   * Resolves to whether everything that was on screen is saved. `quiet`: the person
   * is still typing, so an address that isn't finished is not a mistake yet.
   */
  async function flush(quiet = false): Promise<boolean> {
    if (running) return await running && flush(quiet);
    if (!state.dirty) return !state.lost;
    if (paused || state.conflict) return false;
    const { base, next } = state;
    const { change, mark } = checked();
    if (mark) { if (!quiet) refuse(mark); return false; }
    running = (async () => {
      set({ phase: 'saving', problem: undefined, mark: undefined, kept: state.retry, retry: false, disconnected: false });
      const timer = setTimeout(() => set({ kept: true }), brief);
      const result = await save(base, change).catch((): Edited => ({ status: 'unavailable' })).finally(() => clearTimeout(timer));
      if (result.status === 'saved') {
        failures = 0;
        const typedOn = state.next !== next;
        // Text typed since then stays. Its own save says what became of the draft.
        if (!result.draft) { set(typedOn ? { phase: 'idle' } : { phase: 'saved', lost: true }); return false; }
        set({ base: result.draft, phase: typedOn ? 'idle' : 'saved' });
        // The mailbox stored it in another way. What is on screen is what a send is about.
        if (!typedOn && state.dirty) { adopt(result.draft); set({ phase: 'saved' }); }
        return true;
      }
      const latest = result.latest?.status === 'ok' ? result.latest.draft : undefined;
      const ended = !['unavailable', 'turned_down', 'reconnect', 'recipients'].includes(result.status);
      const retry = result.status === 'unavailable';
      set({ phase: 'failed', problem: saveProblem(result.status), retry, disconnected: result.status === 'reconnect',
        conflict: ended ? { latest, mine: result.status === 'changed' && !!latest, over: ['gone', 'sent', 'held'].includes(result.status) } : undefined });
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
    /** Waits for a running save without starting one. */
    async rest() { while (running) await running; },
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
      if (reading.status !== 'ok') return state.dirty || state.lost ? 'ignored' : 'ended';
      const { draft: now } = reading;
      if (state.lost) {
        if (now.version === state.base.version) return 'ignored';
        // What was just saved, as the mailbox has it.
        adopt(now);
        set({ lost: false, phase: 'saved' });
        return 'same';
      }
      if (now.version === state.base.version) { set({ base: now }); return 'same'; }
      if (state.dirty) return 'ignored';
      adopt(now);
      return 'changed';
    },
  };
}

/** Where typed text is kept, by the id the draft has now. */
export const typingKey = (draft: Parameters<typeof keyOf>[0]) => 'draft/' + keyOf(draft);
