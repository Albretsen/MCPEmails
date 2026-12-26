import { createContext, useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { t } from '../i18n/index.ts';
import { alerts } from './alert';
import type { AlertButton, Shown } from './alerts.ts';
import { useCover } from './covered';
import { Exit, useLeaving } from './Exit';
import { Question, type Choice } from './Question';

/** How many sheets lie under this one. */
export const Depth = createContext(0);

/** Where alerts are drawn: once in the app and once in every sheet, which lies above the app. Only the highest shows them.
 * `apart`: in the window of ui/Modal.tsx. */
export function AlertHost({ sheet = false, apart = false }: { sheet?: boolean; apart?: boolean }) {
  const depth = useContext(Depth) + (sheet ? 1 : 0);
  const [id] = useState(() => Symbol());
  useLayoutEffect(() => alerts.host(id, depth, apart), [id, depth, apart]);
  const shown = useSyncExternalStore(alerts.subscribe, () => alerts.shown(id));
  const settling = useSyncExternalStore(alerts.subscribe, () => alerts.settling(id));
  return <>
    <Exit cut={alerts.blocked()}>{shown && <Dialog key={shown.id} alert={shown} />}</Exit>
    {settling && <Shield />}
  </>;
}

// Nothing to see, and nothing for a screen reader. It only takes the touches.
function Shield() {
  return <View testID="settling" collapsable={false} accessible={false} accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" onStartShouldSetResponder={() => true} style={s.shield} />;
}

/** Under the lock, and on the way out of the app. */
export function NoAlerts() {
  useLayoutEffect(() => alerts.block(), []);
  return null;
}

// A view, not another system modal: iOS refuses to open one while a sheet or a
// file picker is still closing, and the question would be lost.
function Dialog({ alert }: { alert: Shown }) {
  const leaving = !!useLeaving();
  useCover(!leaving);
  useEffect(() => {
    // The second press of two belongs to the first.
    const back = BackHandler.addEventListener('hardwareBackPress', () => leaving || alerts.dismiss());
    return () => back.remove();
  }, [leaving]);
  const buttons: AlertButton[] = alert.buttons.length ? alert.buttons : [{}];
  const cancel = buttons.length > 1 ? buttons.find(button => button.style === 'cancel') : undefined;
  // iOS only hides what lies beside the view that says so, and the app's pages lie beside this one.
  return <View accessibilityViewIsModal={!leaving} style={s.above}>
    <Question id="alert" title={alert.title} text={alert.message} email={alert.email} cancel={alerts.dismiss} choices={[
      ...buttons.filter(button => button !== cancel).map((button, index): Choice => ({
        label: button.text ?? t('OK'), id: button.id ?? (index ? 'alert-action-' + index : 'alert-action'),
        kind: button.style === 'destructive' || button.style === 'quiet' ? button.style : 'main', press: () => alerts.answer(alert, button),
      })),
      ...(cancel ? [{ label: cancel.text ?? t('Cancel'), id: cancel.id ?? 'alert-cancel', kind: 'quiet' as const, press: () => alerts.answer(alert, cancel) }] : []),
    ]} />
  </View>;
}

const s = StyleSheet.create({
  above: { ...StyleSheet.absoluteFill, zIndex: 10, elevation: 10 },
  shield: { ...StyleSheet.absoluteFill, zIndex: 11, elevation: 11 },
});
