import { fetch as nativeFetch } from 'expo/fetch';
import { deployed } from '../auth/accountTransport';

/** Run the existing anonymous deployment probe during Undo. Never send mail or a credential
 * in the probe. A slow answer does not imply offline. Only a clear failure stops dispatch. */
let probing: Promise<boolean> | undefined;
export function disconnected() {
  if (probing) return probing;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2400);
  probing = deployed(nativeFetch, controller.signal).then(() => false, () => !controller.signal.aborted)
    .finally(() => { clearTimeout(timer); probing = undefined; });
  return probing;
}
