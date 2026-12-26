import { t } from '../i18n/index.ts';
import { LARGE, OVERLAY } from './scale.ts';
import { dimmed, Touch, space } from './Touch';
import { Sentence, useEvenLines, Words } from './Words';
import { NavigationContext, NavigationRouteContext } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { type ComponentProps, type ComponentRef, type ReactNode, createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Keyboard, Platform, StyleSheet,
  Text, TextInput, useColorScheme, useWindowDimensions, View,
} from 'react-native';
import Animated, { useAnimatedRef } from 'react-native-reanimated';
import { Brand } from './Brand';
import { DepartingSky, type SkyLayout } from './CloudSky';
import { aboveKeyboard, SKY_PAGE } from './skyLayout.ts';
import { SkyPage, useSkyPage } from './SkyPage';
import { bottomPage } from '../onboarding/entry.ts';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Keep pills and circles circular. Other surfaces share Apple's continuous curve.
export const rounded = { borderCurve: 'continuous', borderRadius: 18 } as const;
/** Every button. One of several lines has round corners, never the two half circles that would cut into its words. */
export const buttonShape = {
  minHeight: 52, borderRadius: 32, overflow: 'hidden', paddingVertical: space[12], paddingHorizontal: space[20],
  flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
} as const;

// apps/web/styles/air/{foundation,auth}.css and the Air homepage's dark sky.
// The cloud layers come from app/lab/air/sky.webp and the marks from public/logo-mark*.svg.
const day = {
  dark: false, ink: '#0b2445', body: '#455670', blue: '#2143c8',
  line: '#dbe5f2', wash: '#edf3ff', paper: '#ffffff', error: '#af2435', errorWash: '#ffe9ec',
};
// The light sign-in sky needs stronger secondary ink than the white session page.
const skyDay = { ...day, body: '#284767', blue: '#133ba7' };
const SkyContext = createContext(false);
const night = {
  dark: true, ink: '#eff5ff', body: '#becde3', blue: '#a6c3ff',
  line: '#52698a', wash: '#1d3050', paper: '#111d33', error: '#ffb1b8', errorWash: '#492a3c',
};

export function useAir(overSky = false) {
  const sky = useContext(SkyContext);
  return useColorScheme() === 'dark' ? night : (sky || overSky) ? skyDay : day;
}

export function Page({ children, sky, environment, welcome = false, registration = false, form = false, testLogin = false, openPreview }: {
  sky?: SkyLayout | null;
  testLogin?: boolean;
  openPreview?: () => void;
  form?: boolean;
  welcome?: boolean;
  registration?: boolean;
  children: ReactNode;
  environment: 'unconfigured' | 'fixture' | 'staging' | 'production' | 'sample';
}) {
  const air = useAir();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const navigation = useContext(NavigationContext);
  const route = useContext(NavigationRouteContext);
  const back = route?.name === 'Register' || (route?.name === 'SignIn' && !!navigation && !bottomPage(navigation.getState().routes, route.key));
  const bar = back ? 'clear' : form ? 'solid' : undefined;
  const showBrand = !form;
  // Keep the wordmark below the upper bank through takeoff.
  const { beside, sky: artHeight, start, column } = useSkyPage({ gap: 24, bar, height: sky?.height,
    shares: registration ? [.28, .34] : form ? [.25, .28] : route?.name === 'SignIn' ? [.25, .29] : [.31, .36] });
  const insetFlight = !beside && (sky?.inset ?? back);
  const departure = useContext(DepartingSky);
  useLayoutEffect(() => {
    if (!departure || !navigation) return;
    const remember = () => { departure.current = { height: artHeight, inset: insetFlight }; };
    if (navigation.isFocused()) remember();
    return navigation.addListener('focus', remember);
  }, [departure, navigation, artHeight, insetFlight]);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const formHeight = useRef(0);
  const fields = useRef<ComponentRef<typeof View>>(null);
  const keyboardTop = useRef<number>(undefined);
  const scroll = useAnimatedRef<Animated.ScrollView>();
  // Bring both fields and the action into view even when the OS considers
  // the first field sufficiently visible above the software keyboard.
  const reveal = useCallback(() => {
    const keyboard = keyboardTop.current;
    const field = TextInput.State.currentlyFocusedInput();
    if (keyboard === undefined || !field) return;
    requestAnimationFrame(() => scroll.current?.measureInWindow((_x, top) => {
      if (fields.current) field.measureLayout(fields.current, (_left, y, _width, height) => scroll.current?.scrollTo({ y: aboveKeyboard({
        // Its label is one line above it.
        end: start + formHeight.current, field: { top: start + y - 28 * fontScale, bottom: start + y + height }, room: keyboard - top,
      }) }));
    }));
  }, [start, fontScale, scroll]);
  useEffect(() => {
    if (!form) return;
    const show = Keyboard.addListener('keyboardDidShow', event => {
      if (!navigation?.isFocused()) return;
      if (Platform.OS === 'android') setKeyboardInset(event.endCoordinates.height);
      keyboardTop.current = event.endCoordinates.screenY;
      reveal();
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardInset(0);
      keyboardTop.current = undefined;
      scroll.current?.scrollTo({ y: 0 });
    });
    return () => { show.remove(); hide.remove(); };
  }, [form, navigation, reveal, scroll]);
  return (
    <SkyPage
      scroller={scroll} sky={artHeight} inset={insetFlight} bar={bar}
      contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 12 + keyboardInset }}
      automaticallyAdjustKeyboardInsets={form}
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.column, column, { gap: welcome ? 10 : 16 }]}>
        {showBrand && <Brand large color={air.ink} />}
        <SkyContext.Provider value>
          {form ? (
            <View ref={fields} onFocus={reveal} onLayout={event => { formHeight.current = event.nativeEvent.layout.height; }} style={styles.form}>
              {children}
            </View>
          ) : children}
        </SkyContext.Provider>
        <View style={styles.footer}>
          {!testLogin && openPreview && (
            <Touch testID="preview-entry" accessibilityRole="button" onPress={openPreview} style={styles.preview}>
              <Text style={{ textAlign: 'center', fontSize: 15, fontWeight: '600', color: air.dark ? air.blue : skyDay.blue }}>{t("Preview with sample data")}</Text>
            </Touch>
          )}
          {!testLogin && <Text style={[styles.note, { color: air.dark ? air.body : skyDay.body }]}>
            {environment === 'unconfigured' ? t("You can’t sign in with this version of the app.") : environment === 'sample' ? t("Preview only · No account changes")
              : environment === 'fixture' ? t("Local test · Use only @example.com accounts")
              : environment === 'production' ? 'MCPEmails' : t("MCPEmails · Staging")}
          </Text>}
        </View>
      </View>
    </SkyPage>
  );
}

export function Heading({ title, detail }: { title: string; detail?: string | null }) {
  const air = useAir();
  return (
    <View style={styles.intro}>
      <Words beside={48} page={SKY_PAGE} accessibilityRole="header" style={[styles.title, { color: air.ink }]}>{title}</Words>
      {detail && <Sentence style={[styles.detail, { color: air.body }]}>{detail}</Sentence>}
    </View>
  );
}

/** Why something didn't work, in small red text. Above the button that was tapped, or with `field` right under the field that is wrong. */
export function ErrorText({ message, said, field, id, color }: { message?: string | null; field?: boolean; id?: string;
  /** Who else said something about it. A quieter second line. */
  said?: string;
  /** Amber, when nothing failed for certain. */
  color?: string }) {
  const air = useAir();
  const even = useEvenLines();
  useEffect(() => {
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
  }, [message]);
  return message ? (
    <Text testID={id} accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.error, { color: color ?? air.error }, !field && { textAlign: 'center' }]}>
      {field ? message : even(message, styles.error.fontSize)}{said && <Text style={{ color: air.body, fontWeight: '400' }}>{'\n' + said}</Text>}
    </Text>
  ) : null;
}

/** Around a field that is wrong. It lies over the edge, so nothing moves. */
export function ErrorOutline({ radius = rounded.borderRadius }: { radius?: number }) {
  const air = useAir();
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderCurve: 'continuous', borderRadius: radius, borderWidth: 2, borderColor: air.error }]} />;
}

/** What lies under white text. Each keeps a contrast of at least 4.5 (tests/ui-primitives.test.ts). */
export const fill = { main: ['#315cf7', '#2141dc'], solid: '#2141dc', danger: '#ba2438' } as const;
export const MainFill = () => <LinearGradient colors={fill.main} style={StyleSheet.absoluteFill} />;

/** The room under buttons that stay at the bottom of the screen. */
export const bottomRoom = ({ bottom }: { bottom: number }) => Platform.OS === 'android' ? bottom + 12 : Math.max(bottom, 12);

type ActionProps = {
  label: string;
  testID: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  secondary?: boolean;
  /** `solid`: in a question. `softDanger`: Reject and Discard, beside the main one. `quiet`: another way out. */
  kind?: 'main' | 'solid' | 'danger' | 'softDanger' | 'quiet' | 'plain';
  /** In a bar over the page: one line that gets smaller, and twice as large at most. */
  fit?: boolean;
  /** Less room beside the text. */
  tight?: boolean;
};

// A loading or optional action should reserve the real text layout, not
// a fixed height that breaks when accessibility text wraps.
export function ActionFootprint({ label }: { label: string }) {
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" style={[buttonShape, { opacity: 0 }]}>
    <ActionText>{label}</ActionText>
  </View>;
}

const ActionText = ({ style, ...props }: Omit<ComponentProps<typeof Words>, 'beside'>) =>
  <Words beside={88} page={SKY_PAGE} {...props} style={[styles.action, style]} />;

/** Over the text of a button that works, which is still there and can't be seen, so the button keeps its size. */
export function Working({ color }: { color: string }) {
  const { fontScale } = useWindowDimensions();
  return <View style={[StyleSheet.absoluteFill, styles.spinner]}><ActivityIndicator color={color} size={fontScale > LARGE ? 'large' : 'small'} /></View>;
}

/** While it is `busy` a spinner takes the place of the text. The button keeps its size and what it is called. */
export function Action({ label, testID, onPress, busy, disabled, secondary, kind = secondary ? 'plain' : 'main', fit, tight = fit }: ActionProps) {
  const air = useAir();
  // Another text while it works ("Sending…") could take another line.
  const [shown, show] = useState(label);
  if (!busy && shown !== label) show(label);
  const color = kind === 'plain' || kind === 'quiet' ? air.blue : kind === 'softDanger' ? air.error : '#fff';
  const backgroundColor = kind === 'solid' || kind === 'danger' ? fill[kind] : kind === 'softDanger' ? air.errorWash : kind === 'quiet' ? air.wash : undefined;
  return (
    <Touch
      accessibilityRole="button"
      accessibilityLabel={shown}
      accessibilityState={{ busy, disabled: disabled || busy }}
      testID={testID}
      disabled={disabled || busy}
      onPress={onPress}
      style={[buttonShape, { backgroundColor }, tight && { paddingHorizontal: space[8] }, disabled && !busy && dimmed]}
    >
      {kind === 'main' && <MainFill />}
      <ActionText {...fit && { numberOfLines: 1, adjustsFontSizeToFit: true, maxFontSizeMultiplier: OVERLAY }} style={{ color, opacity: busy ? 0 : 1 }}>{shown}</ActionText>
      {busy && <Working color={color} />}
    </Touch>
  );
}

const styles = StyleSheet.create({
  column: { flexGrow: 1 },
  form: { gap: space[20] },
  intro: { alignItems: 'center', gap: space[8], marginBottom: space[8] },
  title: { fontSize: 34, letterSpacing: -1.35, fontWeight: '700', textAlign: 'center' },
  detail: { fontSize: 17, lineHeight: 24, textAlign: 'center', maxWidth: 340 },
  error: { fontSize: 14, lineHeight: 20 },
  spinner: { alignItems: 'center', justifyContent: 'center' },
  action: { fontSize: 17, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
  footer: { marginTop: 'auto', alignItems: 'center', paddingTop: space[12] },
  preview: { minHeight: space[48], justifyContent: 'center', alignItems: 'center' },
  note: { fontSize: 13, textAlign: 'center' },
});
