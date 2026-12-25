import { addresses, finished, normalizeRecipients, recipientProblem } from '../approval/addressUtils.ts';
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
  /** Saving again could help. */
  retry: boolean;
  /** The mailbox no longer accepts this text as it is: the person decides. `mine`: it can still be saved to `latest`. */
  conflict?: { latest?: Opened; mine: boolean };
  /** Goes up when the app itself puts other text in the fields. */
  seed: number;
  /** Saved, but not read back, so nothing on screen can be sent. */
  lost: boolean;
};
export type Editing = ReturnType<typeof createEditing>;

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
  const before = new Set([...base.to, ...base.cc, ...base.bcc].flatMap(addresses));
  const all = [...change.to, ...change.cc, ...change.bcc];
  const recipient = recipientProblem({ recipient: normalizeRecipients(next.recipient), cc: normalizeRecipients(next.cc), bcc: normalizeRecipients(next.bcc) }, true);
  if (recipient) return recipient;
  if (change.subject.length > 1000 || (change.body?.length ?? 0) > 20000)
    return { field: change.subject.length > 1000 ? 'title' : 'summary', reason: t('Use up to 1,000 characters for the subject and 20,000 for the message.') };
  if (all.length > 50) return { field: change.to.length ? 'recipient' : change.cc.length ? 'cc' : 'bcc', reason: t('Use up to 50 addresses in total.') };
  // Only what was added. An address that was there already doesn't stop another change.
  const address = domain && all.find(address => !before.has(address) && !address.endsWith('@' + domain));
  if (address) return { address, reason: t('Use only @{domain} addresses in this workspace.', { domain }) };
}

/**
 * The fields of one open draft, saved as the person goes. One save runs at a
 * time, always against the version the last one gave, so two can't cross. Text
 * that couldn't be saved is never dropped here: only the person can do that.
 */
export function createEditing(save: (base: Opened, change: Change) => Promise<Edited>, { draft, typing, domain, keep }: {
  draft: Opened; typing?: Typing; domain?: string;
  /** Told what isn't saved yet, and `undefined` once everything is. */
  keep?: (base: Opened, typing: Typing | undefined) => void;
}) {
  const first = typing?.opened ?? draft;
  let state: Typed = { base: first, next: typing?.next ?? fieldsOf(first), phase: 'idle', dirty: false, retry: false, seed: 0, lost: false };
  const differs = (base: Opened, next: Draft) => {
    if (!base.edit || !base.canEdit) return false;
    const change = changeOf(base, next);
    return !holds(base, change) && JSON.stringify(change) !== JSON.stringify(changeOf(base, fieldsOf(base)));
  };
  state.dirty = differs(state.base, state.next);
  let running: Promise<boolean> | undefined;
  let paused = false;
  const listeners = new Set<() => void>();
  function set(change: Partial<Typed>) {
    state = { ...state, ...change };
    state.dirty = !state.lost && differs(state.base, state.next);
    keep?.(state.base, state.dirty ? { opened: state.base, next: state.next } : undefined);
    listeners.forEach(notify => notify());
  }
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
    const change = changeOf(base, finished(next));
    const mark = wrong(base, change, next, domain);
    if (mark) { if (!quiet) set({ phase: 'failed', problem: [t('Not saved'), mark.reason], mark, retry: false }); return false; }
    running = (async () => {
      set({ phase: 'saving', problem: undefined, mark: undefined, retry: false });
      const result = await save(base, change).catch((): Edited => ({ status: 'unavailable' }));
      if (result.status === 'saved') {
        const typedOn = state.next !== next;
        // Text typed since then stays. Its own save says what became of the draft.
        if (!result.draft) { set(typedOn ? { phase: 'idle' } : { phase: 'saved', lost: true }); return false; }
        set({ base: result.draft, phase: typedOn ? 'idle' : 'saved' });
        // The mailbox stored it in another way. What is on screen is what a send is about.
        if (!typedOn && state.dirty) { adopt(result.draft); set({ phase: 'saved' }); }
        return true;
      }
      const latest = result.latest?.status === 'ok' ? result.latest.draft : undefined;
      const ended = !['unavailable', 'reconnect', 'recipients'].includes(result.status);
      set({ phase: 'failed', problem: saveProblem(result.status), retry: !ended,
        conflict: ended ? { latest, mine: result.status === 'changed' && !!latest } : undefined });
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
    /** For a send: also what was typed while a save was running. */
    async settle(): Promise<boolean> {
      for (let i = 0; i < 5; i++) if (!await flush()) return false; else if (!state.dirty) return true;
      return false;
    },
    /** Waits for a running save without starting one. */
    async rest() { while (running) await running; },
    /** While a question about this version is on screen, no save makes another version of it. */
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
      if (running || since !== state.base.version || state.lost) return 'ignored';
      if (reading.status === 'failed') return 'ignored';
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
