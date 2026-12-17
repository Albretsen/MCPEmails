// Only consume invalidation hints. No mail, credentials or decisions travel in an event.
export type Hint = 'ready' | 'changed' | 'alive';

export async function consumeEvents(body: ReadableStream<Uint8Array>, current: () => boolean, onEvent: (hint: Hint) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    while (current()) {
      const { done, value } = await reader.read();
      if (done || !current()) break;
      rest += decoder.decode(value, { stream: true });
      if (rest.length > 4096) throw Error('Invalid event');
      const frames = rest.split('\n\n');
      rest = frames.pop()!;
      for (const frame of frames) {
        if (!current()) return;
        const hint = /^data: (ready|changed|alive)$/.exec(frame)?.[1];
        if (hint !== 'ready' && hint !== 'changed' && hint !== 'alive') throw Error('Invalid event');
        onEvent(hint);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function subscribe(start: (signal: AbortSignal, event: (hint: Hint) => void) => Promise<unknown>,
  invalidate: () => void, connected: (value: boolean) => void) {
  let closed = false;
  let controller: AbortController;
  let retry: ReturnType<typeof setTimeout>;
  let watchdog: ReturnType<typeof setTimeout>;
  let attempts = 0;
  async function connect() {
    if (closed) return;
    controller = new AbortController();
    function arm() {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => controller.abort(), 16000);
    }
    arm();
    try {
      await start(controller.signal, event => {
        if (closed || controller.signal.aborted) return;
        arm();
        attempts = 0;
        connected(true);
        // Reconcile the window between the initial read and subscription.
        if (event !== 'alive') invalidate();
      });
    } catch { /* Poll until the next connection. */ }
    finally {
      clearTimeout(watchdog);
      if (!closed) {
        connected(false);
        retry = setTimeout(connect, Math.min(30000, 800 * 2 ** Math.min(attempts++, 6)));
      }
    }
  }
  void connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    clearTimeout(watchdog);
    controller.abort();
  };
}
