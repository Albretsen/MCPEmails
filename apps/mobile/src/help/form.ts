import type { Memory } from '../approval/memory.ts';
import { hasStatus } from '../auth/accountTransport.ts';

// The same topics as the web form. The server validates them again.
export const topics = ['connect', 'client', 'billing', 'bug', 'feature', 'other'] as const;
export type Topic = typeof topics[number];
export const messageLimit = 5000;

export type Device = { version: string; platform: string; os: string };
export type FormError = 'topic' | 'message' | 'offline' | 'limited' | 'failed';
export type FormState = {
  topic?: Topic; message: string; status: 'editing' | 'sending' | 'sent';
  error?: FormError; reference?: string;
};
export type Send = (path: '/support', options: { method: 'POST'; body: unknown; signal: AbortSignal }) => Promise<unknown>;
/** Where a message that isn't sent yet is kept, among everything else somebody has typed. */
export const supportKey = 'support';
type Written = Pick<FormState, 'topic' | 'message'> & { attempt?: { id: string; topic: Topic; message: string } };

// Lives outside the screen, so going Back keeps the typed text and a message
// in flight still reports its outcome. `typed` has the text also after the app
// was closed, until the message is sent.
export function createSupportForm(uuid: () => string, typed?: Memory, timeout = 25_000) {
  const before = typed?.get<Written>(supportKey);
  let state: FormState = { ...(before && { topic: before.topic }), message: before?.message ?? '', status: 'editing' };
  // One id per message. A retry of the same text repeats the id, and the
  // server answers with the first reference instead of filing it twice.
  let attempt = before?.attempt;
  const listeners = new Set<() => void>();
  function update(next: FormState) {
    state = next;
    const { topic, message } = state;
    // A topic is not a text that somebody would miss.
    typed?.set(supportKey, message ? { topic, message, attempt } satisfies Written : undefined);
    for (const listener of listeners) listener();
  }
  // The phone was slower than whoever opened this. A message that was begun since is newer.
  typed?.late?.(came => {
    const before = came.get<Written>(supportKey);
    if (!before || state.message || state.status !== 'editing') return;
    attempt = before.attempt;
    update({ ...state, topic: before.topic, message: before.message });
  });
  return {
    /** There is no text for the form itself, so the phone doesn't keep it. */
    toJSON: () => undefined,
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    edit(change: { topic?: Topic; message?: string }) {
      if (state.status === 'editing') update({ ...state, ...change, error: undefined });
    },
    async send(request: Send, device: Device) {
      if (state.status !== 'editing') return;
      const { topic } = state;
      const message = state.message.trim();
      if (!topic) return update({ ...state, error: 'topic' });
      if (!message) return update({ ...state, error: 'message' });
      if (attempt?.topic !== topic || attempt.message !== message) attempt = { id: uuid(), topic, message };
      const { id } = attempt;
      update({ ...state, status: 'sending', error: undefined });
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const late = new Promise<never>((_, reject) => {
          timer = setTimeout(() => { controller.abort(); reject(new Error('Timed out')); }, timeout);
        });
        const result = await Promise.race([late, request('/support', {
          method: 'POST', signal: controller.signal, body: { id, topic, message, app: device },
        })]) as { reference?: unknown } | null;
        if (typeof result?.reference !== 'string' || !result.reference) throw new Error('No reference');
        attempt = undefined;
        update({ message: '', status: 'sent', reference: result.reference });
      } catch (error) {
        const status = hasStatus(error) ? error.status : undefined;
        update({ ...state, status: 'editing', error: status === 429 ? 'limited' : status ? 'failed' : 'offline' });
      } finally { clearTimeout(timer); }
    },
    // Leaves a message that is being sent alone.
    startOver() {
      if (state.status === 'sent') update({ message: '', status: 'editing' });
    },
  };
}
export type SupportForm = ReturnType<typeof createSupportForm>;

/** One at a time. It goes with everything else this account has typed, so another one on the same phone never sees it. */
export function supportForm(uuid: () => string, typed?: Memory): SupportForm {
  const open = typed?.get<SupportForm>('help');
  if (open) return open;
  const form = createSupportForm(uuid, typed);
  typed?.set('help', form);
  return form;
}

export function deviceDetails(platform: string, version: string | null, native: unknown, release?: unknown): Device {
  // Android's Platform.Version is the API level. People know the release.
  const os = platform === 'android' && release ? release : native;
  return { platform, version: version ?? '', os: String(os ?? '') };
}
