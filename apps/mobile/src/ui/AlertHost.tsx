import { type ComponentRef, createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { panel, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { alerts } from './alert';
import type { AlertButton, Shown } from './alerts.ts';
import { useCover } from './covered';
import { Touch } from './Touch';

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
  const air = useAttention();
  const title = useRef<ComponentRef<typeof Text>>(null);
  useCover(true);
  useEffect(() => {
    Keyboard.dismiss();
    if (title.current) AccessibilityInfo.sendAccessibilityEvent(title.current, 'focus');
    const back = BackHandler.addEventListener('hardwareBackPress', () => alerts.dismiss());
    return () => back.remove();
  }, []);
  const buttons: AlertButton[] = alert.buttons.length ? alert.buttons : [{}];
  const cancel = buttons.length > 1 ? buttons.find(button => button.style === 'cancel') : undefined;
  return <View testID="alert" accessibilityViewIsModal onAccessibilityEscape={alerts.dismiss} style={s.shade}>
    <Pressable accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={alerts.dismiss} />
    <View style={[panel, s.card, { backgroundColor: air.paper }]}>
      <ScrollView bounces={false} contentContainerStyle={s.content}>
        <Text ref={title} accessibilityRole="header" style={[s.title, { color: air.ink }]}>{alert.title}</Text>
        {!!alert.message && <Text style={[s.text, { color: air.body }]}>{alert.message}</Text>}
        {buttons.filter(button => button !== cancel).map((button, index) => <Touch key={index} accessibilityRole="button"
          testID={index ? 'alert-action-' + index : 'alert-action'} onPress={() => alerts.answer(alert, button)}
          style={[s.action, { backgroundColor: button.style === 'destructive' ? '#ba2438' : '#2141dc' }]}>
          <Text style={[s.label, { color: '#fff' }]}>{button.text ?? t('OK')}</Text>
        </Touch>)}
        {cancel && <Touch accessibilityRole="button" testID="alert-cancel" onPress={() => alerts.answer(alert, cancel)} style={s.cancel}>
          <Text style={[s.label, { color: air.blue }]}>{cancel.text}</Text>
        </Touch>}
      </ScrollView>
    </View>
  </View>;
}

const s = StyleSheet.create({
  shade: { ...StyleSheet.absoluteFill, zIndex: 10, elevation: 10, padding: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0, 12, 32, 0.45)' },
  shield: { ...StyleSheet.absoluteFill, zIndex: 11, elevation: 11 },
  card: { width: '100%', maxWidth: 380, maxHeight: '90%' },
  content: { padding: 20, gap: 16 },
  title: { fontSize: 21, fontWeight: '700' },
  text: { fontSize: 17 },
  action: { minHeight: 48, borderRadius: 24, justifyContent: 'center', padding: 12 },
  cancel: { minHeight: 44, justifyContent: 'center' },
  label: { textAlign: 'center', fontWeight: '600', fontSize: 17 },
});
