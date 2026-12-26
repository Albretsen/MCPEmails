import { createContext, useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { t } from '../i18n/index.ts';
import { alerts } from './alert';
import type { AlertButton, Shown } from './alerts.ts';
import { useCover } from './covered';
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
  const [last, setLast] = useState({ shown, count: 0 });
  if (last.shown !== shown) setLast({ shown, count: last.count + 1 });
  return <>
    {shown && <Dialog key={last.count} alert={shown} />}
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
  useCover(true);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => alerts.dismiss());
    return () => back.remove();
  }, []);
  const buttons: AlertButton[] = alert.buttons.length ? alert.buttons : [{}];
  const cancel = buttons.length > 1 ? buttons.find(button => button.style === 'cancel') : undefined;
  return <View style={s.above}>
    <Question id="alert" title={alert.title} text={alert.message} cancel={alerts.dismiss} choices={[
      ...buttons.filter(button => button !== cancel).map((button, index): Choice => ({
        label: button.text ?? t('OK'), id: index ? 'alert-action-' + index : 'alert-action',
        kind: button.style === 'destructive' || button.style === 'quiet' ? button.style : 'main', press: () => alerts.answer(alert, button),
      })),
      ...(cancel ? [{ label: cancel.text ?? t('Cancel'), id: 'alert-cancel', kind: 'quiet' as const, press: () => alerts.answer(alert, cancel) }] : []),
    ]} />
  </View>;
}

const s = StyleSheet.create({
  above: { ...StyleSheet.absoluteFill, zIndex: 10, elevation: 10 },
  shield: { ...StyleSheet.absoluteFill, zIndex: 11, elevation: 11 },
});
