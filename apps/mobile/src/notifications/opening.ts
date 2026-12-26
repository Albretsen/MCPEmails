import type { AppData } from '../settings/contract.ts';
import { laterDestination, notificationDestination } from './review.ts';
import type { ReviewPreview } from './scopedReview.ts';

export type OpeningState = 'idle' | 'checking' | 'opening' | 'changed' | 'failed';
type Destination = NonNullable<ReturnType<typeof notificationDestination> | ReturnType<typeof laterDestination>>;
type Preview = (ref: unknown, signal: AbortSignal, workspace?: string) => Promise<ReviewPreview | undefined>;

// Both reads start independently. Only the ordinary settings read can
// navigate, enable decisions or publish account data.
export function approvalOpening(
  take: () => Promise<unknown>,
  display: (state: OpeningState, preview?: ReviewPreview) => void,
  enqueue: (target: Destination, signal: AbortSignal, ticket: number) => void,
  discard: () => void,
  preview?: Preview,
  // Takes over a tap that belongs to another of this person's workspaces.
  elsewhere?: (reference: unknown, data: AppData) => boolean,
) {
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  type Tap = {
    signal: AbortSignal; reference: Promise<unknown>; ticket: number; dispatched: boolean;
    early: AbortController; known: boolean; mailboxId?: string;
  };
  let pending: Tap | undefined;
  function reset() {
    clearTimeout(timer);
    pending?.signal.removeEventListener('abort', clear);
    pending?.early.abort();
    pending = undefined;
    discard();
  }
  function finish(state: OpeningState) {
    reset();
    display(state);
  }
  function clear() { finish('idle'); }
  function fail() { finish(pending?.known ? 'failed' : 'idle'); }
  function begin(signal: AbortSignal, announced: boolean, workspace?: string, allowPreview = true) {
    // reviewReady may arrive after the resume probe drained the native tap.
    const previous = pending?.signal === signal ? pending.reference : undefined;
    if (signal.aborted) return clear();
    reset();
    const reference = take().catch(() => null).then(value => value ?? previous);
    const tap: Tap = { signal, reference, ticket: ++sequence, dispatched: false,
      early: new AbortController(), known: announced };
    pending = tap;
    signal.addEventListener('abort', clear);
    display(announced ? 'opening' : 'checking');
    timer = setTimeout(fail, 12000);
    void reference.then(async ref => {
      if (pending !== tap) return;
      if (!ref) return clear();
      tap.known = true;
      display('opening');
      if (!preview || !allowPreview || tap.early.signal.aborted) return;
      const result = await preview(ref, tap.early.signal, workspace).catch(() => undefined);
      if (!result || pending !== tap || tap.early.signal.aborted || signal.aborted) return;
      tap.mailboxId = result.mailboxId;
      display('opening', result);
    });
  }
  return {
    begin, clear, fail,
    // Native taps may be announced before the next active event. Cover the
    // previous page immediately, but consume nothing until a foreground read.
    announce() {
      reset();
      display('opening');
      timer = setTimeout(clear, 12000);
    },
    async resolve(data: AppData, signal: AbortSignal) {
      const tap = pending;
      if (!tap || tap.signal !== signal || tap.dispatched) return;
      tap.early.abort();
      const reference = await tap.reference;
      if (pending !== tap || signal.aborted || tap.dispatched) return;
      if (elsewhere?.(reference, data)) {
        // Keep the cover until the other workspace replaces this screen.
        tap.dispatched = true;
        return;
      }
      const exact = notificationDestination(reference, data);
      // What was shown ahead of this answer has to be allowed by it as well.
      if (exact && tap.mailboxId && (tap.mailboxId !== exact.mailboxId || !data.canWrite ||
          !data.attention.some(row => row.id === exact.id && row.draft && row.canDecide === true))) return finish('changed');
      const target = exact ?? laterDestination(reference, data, !!tap.mailboxId);
      if (!target) return finish('changed');
      tap.dispatched = true;
      enqueue(target, signal, tap.ticket);
    },
    shown(ticket?: number) {
      if (pending?.dispatched && pending.ticket === ticket) clear();
    },
  };
}
