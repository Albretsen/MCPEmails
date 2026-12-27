import { finished, limitProblem, normalizeRecipients } from './addressUtils.ts';
import { draftProblem, type Draft, type DraftProblem } from './fixture.ts';
import type { Unsaved } from '../settings/approval.ts';

// A field may still hold an uncommitted address or a line break pasted into a subject.
// Files travel separately, never as local paths in the edit.
export const whole = ({ files: _, ...next }: Draft): Draft => ({
  ...finished(next), title: next.title.replace(/\s*[\r\n]+\s*/g, ' '),
  recipient: normalizeRecipients(next.recipient), cc: normalizeRecipients(next.cc), bcc: normalizeRecipients(next.bcc),
});

const words = (next: Draft) => JSON.stringify(whole(next));
export type Receipt = { id: string; revision: number };
/** A request can become read-only while somebody is typing. Back must still offer a way out. */
export function blockedEdit(dirty: boolean, editable: boolean, expired: boolean, why?: Unsaved): Unsaved | undefined {
  if (dirty && !editable) return expired ? 'expired' : 'locked';
  return why;
}

/** Identity matters even if typing and then undoing leaves the same words. */
export function stillIntended(attempt: number, active: number, snapshot: Draft, latest: Draft) {
  return attempt === active && snapshot === latest;
}

type State = {
  next: Draft; saved: Draft; dirty: boolean; saving: boolean;
  why?: Unsaved; problem?: DraftProblem; receipt?: Receipt;
};
export type Save = (next: Draft, renew: boolean) => Promise<Receipt | Unsaved>;

/** One writer for a request. The approval outbox assigns a revision locally, then checks that exact version
 * against the server before any decision. Saving one snapshot never erases a keystroke that followed it. */
export function inlineEdit(initial: Draft, restored?: Draft, why?: Unsaved) {
  const next = restored ?? initial;
  let state: State = { saved: initial, next, dirty: !!why || words(next) !== words(initial), saving: false, why };
  const listeners = new Set<() => void>();
  const update = (patch: Partial<State>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  let writing: Promise<Receipt | undefined> | undefined;
  return {
    get: () => state,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    change(apply: (now: Draft) => Draft) {
      const next = apply(state.next);
      if (next === state.next) return;
      // A conflict requires an explicit choice even if somebody continues typing.
      const why = state.why === 'invalid' || state.why === 'too_large' ? undefined : state.why;
      update({ next, why, problem: undefined, dirty: !!why || state.saving || words(next) !== words(state.saved) });
    },
    refused(why: Unsaved) { update({ why, dirty: true }); },
    flush(save: Save, domain?: string, retry = false): Promise<Receipt | undefined> {
      if (writing) return writing;
      if (state.why && !retry) return Promise.resolve(undefined);
      if (!state.dirty) return Promise.resolve(state.receipt);
      const draft = whole(state.next);
      const problem = draftProblem(draft) ?? limitProblem(draft, domain);
      if (problem) {
        update({ problem });
        return Promise.resolve(undefined);
      }
      const renew = state.why === 'expired';
      const started = state.why;
      update({ saving: true });
      writing = Promise.resolve().then(() => save(draft, renew)).catch(() => 'unknown' as const).then(result => {
        writing = undefined;
        if (typeof result === 'string' || state.why && state.why !== started) {
          update({ saving: false, why: typeof result === 'string' ? result : state.why });
          return;
        }
        const dirty = words(state.next) !== words(draft);
        update({ saved: draft, receipt: result, saving: false, dirty, why: undefined });
        return dirty ? undefined : result;
      });
      return writing;
    },
  };
}
