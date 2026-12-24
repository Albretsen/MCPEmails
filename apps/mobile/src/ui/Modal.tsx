import { useLayoutEffect, useSyncExternalStore } from 'react';
import { Modal as NativeModal, Platform, type ModalProps } from 'react-native';

const orientations: ModalProps['supportedOrientations'] = ['portrait', 'landscape-left', 'landscape-right'];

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

/** The system's modal. Unless told otherwise iOS turns the whole app upright while one is open. */
export function Modal(props: ModalProps) {
  const visible = props.visible !== false;
  useLayoutEffect(() => {
    if (!visible) return;
    count(1);
    return () => count(-1);
  }, [visible]);
  return <NativeModal supportedOrientations={orientations} {...props} />;
}

/** True while a modal covers the app on Android. It is a window of its own
 * there, and a screen reader could still move into the page behind it. */
export function useCovered() {
  return useSyncExternalStore(subscribe, () => open > 0) && Platform.OS === 'android';
}
