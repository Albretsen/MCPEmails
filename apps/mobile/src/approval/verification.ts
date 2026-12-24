// The app can be inactive while Face ID is onscreen. Require a fresh positive
// foreground reading. Neither an elapsed deadline nor a resumed app is proof.
export async function waitForForeground(
  current: () => boolean,
  read: () => Promise<string>,
  sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
  now = () => performance.now(),
) {
  const deadline = now() + 10000;
  while (current() && now() < deadline) {
    const state = await read().catch(() => 'unknown');
    if (!current() || now() >= deadline) return false;
    if (state === 'active') return true;
    if (state !== 'inactive') return false;
    await sleep(100);
  }
  return false;
}

export function checkForeground(current: () => boolean, cached: () => string, readIOS?: () => Promise<string>) {
  if (!readIOS) return Promise.resolve(current() && cached() === 'active');
  const valid = () => {
    const state = cached();
    return current() && (state === 'active' || state === 'inactive');
  };
  return waitForForeground(valid, readIOS);
}

type Result = 'busy' | 'incomplete' | 'interrupted' | 'failed' | 'done';

export function createVerification(
  foreground: (current: () => boolean) => Promise<boolean>,
  update: (result: Result) => void,
) {
  let pending: { submitted: boolean } | undefined;
  let disposed = false;
  return {
    interrupt() {
      // What is already on its way can't be called back. It stays busy until
      // the action answers. Every action ends: each has its own time limit.
      if (!pending || pending.submitted) return;
      pending = undefined;
      update('interrupted');
    },
    dispose() {
      disposed = true;
      pending = undefined;
    },
    async verify(authenticate: ((current: () => boolean) => Promise<boolean>) | undefined, action: () => Promise<boolean> | void,
      dismiss?: () => Promise<void>) {
      if (disposed || pending) return;
      const attempt = { submitted: false };
      pending = attempt;
      const current = () => pending === attempt;
      const finish = (result: Result) => {
        if (!current()) return;
        pending = undefined;
        update(result);
      };
      update('busy');
      if (dismiss) await dismiss();
      if (!current() || !await foreground(current) || !current()) return finish('interrupted');
      if (authenticate) {
        let success = false;
        try {
          success = await authenticate(current);
        } catch {
          // A failed or cancelled OS challenge always ends this attempt.
        }
        if (!current() || !success) return finish('incomplete');
        if (!await foreground(current) || !current()) return finish('interrupted');
      }
      attempt.submitted = true;
      try {
        finish(await action() === false ? 'failed' : 'done');
      } catch {
        finish('failed');
      }
    },
  };
}
