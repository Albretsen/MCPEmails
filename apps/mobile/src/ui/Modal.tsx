import { useContext, useSyncExternalStore } from 'react';
import { Modal as NativeModal, View, type ModalProps } from 'react-native';
import { alerts } from './alert';
import { AlertHost, Depth } from './AlertHost';
import { useCover } from './covered';

const orientations: ModalProps['supportedOrientations'] = ['portrait', 'landscape-left', 'landscape-right'];

/** The system's modal. Unless told otherwise iOS turns the whole app upright while one is open.
 * It lies above the app, so it shows the app's own alerts itself. */
export function Modal({ children, onRequestClose, ...props }: ModalProps) {
  const depth = useContext(Depth) + 1;
  const asking = useSyncExternalStore(alerts.subscribe, alerts.open);
  useCover(props.visible !== false);
  return <NativeModal supportedOrientations={orientations} {...props}
    onRequestClose={event => { if (!alerts.dismiss()) onRequestClose?.(event); }}>
    <Depth.Provider value={depth}>
      <View style={{ flex: 1 }} importantForAccessibility={asking ? 'no-hide-descendants' : 'auto'}>{children}</View>
      <AlertHost apart />
    </Depth.Provider>
  </NativeModal>;
}
