import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { ErrorText } from './Air';
import { isOffline } from './offline.ts';
import { SymbolView, type SymbolViewProps } from './Symbol';
import { Touch } from './Touch';

/** Whether the phone itself is offline. Once it is, this keeps looking and calls `back` when it no longer is. */
function useOffline(back: () => void, known?: boolean) {
  const [offline, setOffline] = useState(!!known);
  const latest = useRef(back);
  useLayoutEffect(() => { latest.current = back; });
  const look = useCallback((mounted: () => boolean, before: boolean) => isOffline().then(now => {
    if (!mounted()) return;
    setOffline(now);
    if (before && !now) latest.current();
  }), []);
  useEffect(() => {
    if (known !== undefined) return;
    let mounted = true;
    const check = () => { if (AppState.currentState === 'active') void look(() => mounted, offline); };
    if (!offline) check();
    const timer = offline ? setInterval(check, 5000) : undefined;
    // Right after Face ID the app isn't in front yet, and the first look would be the only one.
    const listener = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    return () => { mounted = false; clearInterval(timer); listener.remove(); };
  }, [offline, known, look]);
  const again = useCallback(() => { if (known === undefined) void look(() => true, false); }, [known, look]);
  return { offline, again };
}

/** Nothing to show, because it could not be loaded. "You're offline" only when that is certain. */
export function LoadProblem({ title, detail = t('Try again in a moment.'), retry, busy, id, offline: known }: {
  title: string; detail?: string; retry: () => void; busy?: boolean; id: string;
  /** For samples. Otherwise the app finds out itself. */
  offline?: boolean;
}) {
  const { offline, again } = useOffline(retry, known);
  return <Centered icon={offline ? { ios: 'wifi.slash', android: 'wifi_off' } : { ios: 'exclamationmark.circle', android: 'error' }}
    title={offline ? t('You’re offline') : title} detail={offline ? t('This page loads when you’re back online.') : detail}
    action={{ label: t('Try again'), id, busy, press: () => { again(); retry(); } }} alert />;
}

// A few of these lines are also used as a sentence.
const titled = (text: string) => text.replace(/(?<!\.)\.$|。$/u, '');

/** One soft icon, a short title, a sentence and at most one quiet button. */
export function Centered({ icon, tone = 'blue', title, detail, problem, action, alert }: {
  icon: SymbolViewProps['name']; tone?: 'blue' | 'amber'; title: string; detail?: string; alert?: boolean;
  /** Why the button didn’t work. */
  problem?: string;
  action?: { label: string; id: string; press: () => void; busy?: boolean };
}) {
  const air = useAttention();
  useEffect(() => {
    if (alert && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions([titled(title), detail].filter(Boolean).join('. '), { queue: true });
  }, [alert, title, detail]);
  return <View style={s.page}>
    <View style={[s.dot, { backgroundColor: air.wash }]}><SymbolView name={icon} size={32} tintColor={air[tone]} /></View>
    <Text accessibilityRole="header" accessibilityLiveRegion={alert ? 'polite' : undefined} style={[s.title, { color: air.ink }]}>{titled(title)}</Text>
    {!!detail && <Text style={[s.detail, { color: air.body }]}>{detail}</Text>}
    <ErrorText message={problem} />
    {action && <Touch testID={action.id} accessibilityRole="button" accessibilityLabel={action.label} disabled={action.busy}
      accessibilityState={{ busy: action.busy, disabled: action.busy }} onPress={action.press} style={[s.button, { backgroundColor: air.wash }]}>
      {action.busy && <ActivityIndicator color={air.blue} />}
      <Text style={[s.label, { color: air.blue }]}>{action.label}</Text>
    </Touch>}
  </View>;
}

const s = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 48 },
  dot: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, lineHeight: 25, fontWeight: '600', letterSpacing: -.4, textAlign: 'center' },
  detail: { fontSize: 16, lineHeight: 22, textAlign: 'center', maxWidth: 340 },
  button: { minHeight: 48, borderRadius: 100, paddingHorizontal: 24, paddingVertical: 12, marginTop: 4, flexDirection: 'row', gap: 8,
    alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 17, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
});
