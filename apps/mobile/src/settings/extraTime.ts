import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule<{ begin(): void; end(): void }>('BackgroundTime');
let running = 0;

/** iOS stops the app moments after it is left. This gives it the time to tell the server what was just done. */
export function finish(work: Promise<unknown>) {
  if (!running++) native?.begin();
  const done = () => { if (!--running) native?.end(); };
  work.then(done, done);
}
