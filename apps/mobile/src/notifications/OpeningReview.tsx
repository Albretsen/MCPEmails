import { DarkTheme, DefaultTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { BackHandler, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DraftCard, DraftHeading, reviewPage } from '../approval/DraftCard';
import { OriginalView } from '../approval/Original';
import { PreviewControls, useInlineControls } from '../approval/ReviewControls';
import { SenderWarning } from '../approval/SenderWarning';
import { useAttention } from '../attention/theme';
import { expiry, moment } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { pageLayout, pageOptions } from '../ui/Header';
import { Loading } from '../ui/Loading';
import { Centered } from '../ui/LoadProblem';
import { useReducedMotion } from '../ui/Motion';
import { useNow } from '../ui/useNow.ts';
import type { OpeningState } from './opening';
import type { ReviewPreview } from './scopedReview';

type Shown = {
  status: OpeningState; preview?: ReviewPreview; onScroll: (offset: number) => void;
  /** To the Attention list, when there is nothing to open. */
  home: () => void;
};
type Routes = { Under: undefined; Request: undefined };
const Stack = createNativeStackNavigator<Routes>();
// There is a page to go back to from the start, so the bar has its back button and the swipe works.
const opened = { index: 1, routes: [{ name: 'Under' }, { name: 'Request' }] };

/** Lies over the app while the request from a notification is looked up. In a stack of its own: there may be no account to navigate in yet.
 * `RequestScreen` takes its place, so it has the same bar, the same page and the same way back. `left`: the person went back. */
export function OpeningReview({ left, ...shown }: Shown & { left: () => void }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const theme = air.dark ? DarkTheme : DefaultTheme;
  const stack = useNavigationContainerRef<Routes>();
  // Android's back button goes to whoever asked for it last. The pages below come up later than this one, so it asks again with every render.
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.isReady() && stack.canGoBack()) stack.goBack();
      return true;
    });
    return () => listener.remove();
  });
  const [back, setBack] = useState(false);
  // iOS says so when the page is gone, Android when it starts to move away.
  useEffect(() => {
    if (!back) return;
    const timer = setTimeout(left, Platform.OS === 'android' && !reduced ? 450 : 0);
    return () => clearTimeout(timer);
  }, [back, left, reduced]);
  return <View testID="opening-review" accessibilityViewIsModal style={StyleSheet.absoluteFill}>
    <NavigationContainer ref={stack} initialState={opened} onStateChange={state => setBack(!state?.index)} theme={{ ...theme,
      // The app shows through behind a page that is swiped away.
      colors: { ...theme.colors, background: 'transparent', card: air.page } }}>
      <Stack.Navigator screenOptions={pageOptions(air, reduced)} screenLayout={pageLayout}>
        <Stack.Screen name="Under" options={{ headerShown: false, title: '' }}>{() => null}</Stack.Screen>
        <Stack.Screen name="Request" options={{ title: t('Request'), contentStyle: { backgroundColor: air.page } }}>
          {() => <Opening {...shown} />}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  </View>;
}

function Opening({ status, preview, home, onScroll }: Shown) {
  const air = useAttention();
  const safe = useSafeAreaInsets();
  const inline = useInlineControls();
  const now = useNow();
  const waiting = status === 'opening';
  const known = waiting ? preview : undefined;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!known) return;
    const timer = setTimeout(() => setSlow(true), 3500);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [known]);
  const controls = waiting && <PreviewControls draft={known?.draft} noDelivery={known?.noDelivery} />;
  return <View style={{ flex: 1, paddingLeft: safe.left, paddingRight: safe.right }}>
    <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={[reviewPage, !known && { flexGrow: 1 }]}
      scrollEventThrottle={16} onScroll={known ? event => onScroll(Math.max(0, event.nativeEvent.contentOffset.y)) : undefined}>
      {/* Nothing until the draft is known: a guess at its shape would jump when the real one arrives. */}
      {!known && (waiting ? <Loading />
        : <Centered alert action={{ label: t('Back to Attention'), id: 'close-opening-review', press: home }} {...status === 'failed' ? {
          icon: { ios: 'exclamationmark.circle', android: 'error' }, title: t('Couldn’t open this request'),
          detail: t('Check your connection and open it again from Attention.'),
        } : { icon: { ios: 'envelope', android: 'mail' }, title: t('This request is no longer waiting') }} />)}
      {known && <>
        <DraftHeading assistant={known.assistant} expires={known.expiresAt ? expiry(known.expiresAt, now) : undefined} title={known.draft.title} reserveEdit={known.editable} noEdit={known.noEdit || undefined} busy
          time={moment(known.createdAt)} />
        <SenderWarning reason={known.senderWarning} />
        {known.forward && !known.noDelivery && <OriginalView />}
        <DraftCard draft={known.draft} formatted={known.formatted || undefined} files={known.files} />
        {slow && <Text accessibilityLiveRegion="polite" style={{ color: air.body, fontSize: 16 }}>
          {t('You can read the draft while we check whether it still needs a decision.')}
        </Text>}
        {/* Inside the page the buttons follow the draft, so they wait for it. */}
        {inline && controls}
      </>}
    </ScrollView>
    {!inline && controls}
  </View>;
}
