import { useLayoutEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

let open = 0;
const listeners = new Set<() => void>();
function count(change: number) {
  open += change;
  listeners.forEach(notify => notify());
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

/** Says that something lies over the whole app. */
export function useCover(visible: boolean) {
  useLayoutEffect(() => {
    if (!visible) return;
    count(1);
    return () => count(-1);
  }, [visible]);
}

/** True while a form or a question lies over the app. What comes by itself waits for it. */
export function useSomethingOver() {
  return useSyncExternalStore(subscribe, () => open > 0);
}

/** True while a modal covers the app on Android. It is a window of its own
 * there, and a screen reader could still move into the page behind it. */
export function useCovered() {
  return useSomethingOver() && Platform.OS === 'android';
}
