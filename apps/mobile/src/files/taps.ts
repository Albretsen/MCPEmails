import { settleTime } from '../ui/alerts.ts';

/** What another app takes to cover this one. */
const handover = 1000;

/** Which taps on files count. One file is open at a time, and a double tap is one tap: the second one still reaches the
 * row, because the viewer is only on its way by then. */
export function createTaps(now = Date.now) {
  let last = { key: '', at: 0 };
  /** The one that opens as soon as it is on the phone. */
  let wanted: string | undefined;
  let busy = 0;
  return {
    /** False: nothing happens on this one. */
    tap(key: string) {
      const at = now();
      if (at < busy || (key === last.key && at - last.at < settleTime)) return false;
      last = { key, at };
      wanted = key;
      return true;
    },
    /** The file is on the phone. False: another one was tapped since, or an earlier tap has opened it. */
    take(key: string) {
      if (wanted !== key) return false;
      wanted = undefined;
      busy = Infinity;
      return true;
    },
    /** It is closed again, or didn't open. */
    free() { busy = 0; },
    /** Another app has it. The rows can be reached until that app is there. */
    left() { busy = now() + handover; },
  };
}
