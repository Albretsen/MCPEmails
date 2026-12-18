import type { AppData } from '../settings/contract.ts';
import { notificationDestination } from './review.ts';

export type OpeningState = 'idle' | 'checking' | 'opening';
type Destination = NonNullable<ReturnType<typeof notificationDestination>>;

// Start the one-shot native lookup alongside (never after) the fresh read.
// While waiting, hold only opaque routing fields, never a draft from a prior read.
export function approvalOpening(
  take: () => Promise<unknown>,
  display: (state: OpeningState) => void,
  enqueue: (target: Destination, signal: AbortSignal, ticket: number) => void,
  discard: () => void,
) {
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { signal: AbortSignal; reference: Promise<unknown>; ticket: number; dispatched: boolean } | undefined;
  function clear() {
    clearTimeout(timer);
    pending?.signal.removeEventListener('abort', clear);
    pending = undefined;
    discard();
    display('idle');
  }
  function begin(signal: AbortSignal, announced: boolean) {
    // reviewReady can arrive just after the resume probe drained the native
    // reference. Reuse it only within this session, until route layout, and only
    // against the new read triggered by reviewReady.
    const previous = pending?.signal === signal ? pending.reference : undefined;
    clear();
    if (signal.aborted) return;
    const reference = take().catch(() => null).then(value => value ?? previous);
    const tap = pending = { signal, reference, ticket: ++sequence, dispatched: false };
    signal.addEventListener('abort', clear);
    display(announced ? 'opening' : 'checking');
    timer = setTimeout(clear, 12000);
    void reference.then(ref => {
      if (pending !== tap) return;
      if (ref) display('opening');
      else clear();
    });
  }
  return {
    begin, clear,
    async resolve(data: AppData, signal: AbortSignal) {
      const tap = pending;
      if (!tap || tap.signal !== signal || tap.dispatched) return;
      const reference = await tap.reference;
      if (pending !== tap || signal.aborted || tap.dispatched) return;
      const target = notificationDestination(reference, data);
      if (!target) return clear();
      tap.dispatched = true;
      enqueue(target, signal, tap.ticket);
    },
    shown(ticket?: number) {
      if (pending?.dispatched && pending.ticket === ticket) clear();
    },
  };
}
