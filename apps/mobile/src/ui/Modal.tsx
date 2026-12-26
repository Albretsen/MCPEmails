import { NavigationContext } from '@react-navigation/native';
import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import { Modal as NativeModal, View, type ModalProps } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { alerts } from './alert';
import { AlertHost, Depth } from './AlertHost';
import { useCover } from './covered';
import { useLeaving } from './Exit';

const orientations: ModalProps['supportedOrientations'] = ['portrait', 'landscape-left', 'landscape-right'];

/** True while something the app draws itself lies over its pages, such as a request that is being opened.
 * It would be under a modal, and a tap on a notification would seem to do nothing. */
export const Overlaid = createContext(false);

/** Whether the page this is on is the one people see, also counting the pages around it. Always, outside the pages. */
export function useOnTop() {
  const page = useContext(NavigationContext);
  const subscribe = useCallback((notify: () => void) => {
    if (!page) return () => {};
    const ends = [page.addListener('focus', notify), page.addListener('blur', notify)];
    return () => ends.forEach(end => end());
  }, [page]);
  return useSyncExternalStore(subscribe, () => !page || page.isFocused());
}

/** The system's modal. Unless told otherwise iOS turns the whole app upright while one is open.
 * It lies above the app, so it shows the app's own alerts itself. When a notification opens another page over
 * its own, it steps aside and comes back with that page: a page further down is paused, and nothing in it would answer. */
export function Modal({ children, onRequestClose, visible = true, ...props }: ModalProps) {
  const depth = useContext(Depth) + 1;
  const asking = useSyncExternalStore(alerts.subscribe, alerts.open);
  const onTop = useOnTop();
  const overlaid = useContext(Overlaid);
  const shown = onTop && !overlaid && visible;
  // On its way out nothing is asked in it any more: what comes next is shown by what lies under it.
  const leaving = !!useLeaving();
  useCover(shown && !leaving);
  return <NativeModal supportedOrientations={orientations} {...props} visible={shown}
    onRequestClose={event => { if (!leaving && !alerts.dismiss()) onRequestClose?.(event); }}>
    <Depth.Provider value={depth}>
      {/* A window of its own: gestures inside it need their own root. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View style={{ flex: 1 }} importantForAccessibility={asking ? 'no-hide-descendants' : 'auto'}>{children}</View>
      </GestureHandlerRootView>
      {!leaving && <AlertHost apart />}
    </Depth.Provider>
  </NativeModal>;
}
