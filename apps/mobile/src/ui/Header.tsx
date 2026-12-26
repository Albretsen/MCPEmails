import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import { createContext, type ReactElement, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View, type ViewProps } from 'react-native';
import Animated, { FadeIn, FadeOut, type SharedValue, useAnimatedReaction, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useAttention } from '../attention/theme';
import { barOf, collapsedAt, edge, FADE, fade, firstLine, goneAt, isLow, margin, skyAt, smallTitle } from './bars.ts';
import { SettingsButton } from './Sliders';
import { SymbolView } from './Symbol';
import { holdToRead, Touch } from './Touch';

const ios = Platform.OS === 'ios';
/** Since iOS 26 the system draws the buttons in its bar on glass, and makes the bar taller. */
export const glass = ios && parseInt(String(Platform.Version), 10) >= 26;

// A page that opens from a tab has the system's own bar, in the color of the
// page: its back button, its title, its gestures. All that is drawn here is
// the soft edge below it.

/** The `screenOptions` of every navigator. Give a page without this bar a `title` too: VoiceOver reads it on the back button of the next. */
export const pageOptions = ({ ink }: { ink: string }, reduced: boolean) => ({
  headerTintColor: ink, headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false, animation: reduced ? 'none' : 'default',
} as const);

/** A page below the system's bar. What scrolls up fades out there, where the bar would cut it off in a line.
 * At rest it can't be seen: a page starts at least `FADE` below its bar. */
export function PageFrame({ color, children, ...props }: Omit<ViewProps, 'style'> & { /** Of the bar, when it isn't the page's. */ color?: string }) {
  const { page } = useAttention();
  return <View {...props} style={{ flex: 1 }}>
    {children}
    <LinearGradient pointerEvents="none" {...fade(color ?? page)} style={[s.top, { height: FADE }]} />
  </View>;
}

/** The `screenLayout` of every navigator. A screen with a `layout` of its own doesn't get it, and puts a `PageFrame` in that. */
export function pageLayout({ options, children }: { options: NativeStackNavigationOptions; children: ReactElement }) {
  // A sheet is as tall as what is in it. In a frame that would be nothing.
  if (options.headerShown === false || options.headerTransparent || options.presentation === 'formSheet') return children;
  const color = StyleSheet.flatten(options.headerStyle)?.backgroundColor;
  return <PageFrame color={typeof color === 'string' ? color : undefined}>{children}</PageFrame>;
}

/** The one button of a page, at the end of its bar. For `headerRight`. */
export function BarButton({ id, label, hint, press }: { id: string; label: string; hint?: string; press: () => void }) {
  const air = useAttention();
  return <Touch testID={id} accessibilityRole="button" accessibilityHint={hint} {...holdToRead(label)} style={s.word} onPress={press}>
    {/* On glass it looks like a button without being blue. */}
    <Text numberOfLines={1} allowFontScaling={!ios} maxFontSizeMultiplier={1.3} style={{ fontSize: 17, color: glass ? air.ink : air.blue }}>{label}</Text>
  </Touch>;
}

// The first page of a tab has a large title that scrolls away with the page.
// `SkyScrollView` draws a bar over it, and what is on the page tells the bar
// what to hold: `TabHeader` the title, `WayBack` a button to the search.

const ways = {
  search: { ios: 'magnifyingglass', android: 'search' },
  filter: { ios: 'line.3.horizontal.decrease', android: 'filter_list' },
} as const;
type Title = { title: string; workspace: string; settings: () => void };
type Way = { to: keyof typeof ways; label: string; press: () => void; bottom: number };
const BarAbove = createContext<{
  /** The phone is on its side: the bar has the title from the start. */
  low: boolean;
  /** With a screen reader the settings button is on the page, to be read there and not after the whole list. */
  reader: boolean;
  /** Where the page starts, from the top of the bar. */
  start: number;
  name: (title?: Title) => void; large: (height: number) => void; offer: (way?: Way) => void;
} | null>(null);
export const BarProvider = BarAbove.Provider;

/** How much the workspace name and the large title grow with the text size. Without a limit they fill the first screen. */
export const grows = { workspace: 2, title: 1.7 };

/** The bar of a tab: its measures, and what the page has told it. */
export function useTopBar(reader: boolean) {
  const { width, height, fontScale } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const bar = barOf({ ios, glass, width, height });
  const low = isLow(height);
  const start = low ? bar.height + 4 : firstLine(bar, 21 * Math.min(fontScale, grows.workspace));
  const [title, name] = useState<Title>();
  const [tall, large] = useState(0);
  const [way, offer] = useState<Way>();
  const above = useMemo(() => ({ low, reader, start, name, large, offer }), [low, reader, start]);
  return { ...bar, low, reader, title, way, above, top: inset.top, side: margin(width, inset),
    end: low ? 0 : collapsedAt(start + tall, bar), gone: way ? goneAt(way.bottom, bar) : Infinity };
}

/** Tells the bar what page this is. The bar around it, or null where there is none. */
export function useBarTitle({ title, workspace, settings }: Title) {
  const above = useContext(BarAbove);
  const name = above?.name;
  const latest = useRef(settings);
  useLayoutEffect(() => { latest.current = settings; });
  useLayoutEffect(() => {
    name?.({ title, workspace, settings: () => latest.current() });
    return () => name?.(undefined);
  }, [name, title, workspace]);
  return above;
}

/** Around the search or the filter below a title. It scrolls away with the page, and then the bar has a button that goes back to it.
 * Put it right in the block at the top of the page: its place is measured from there. `press`: what to do once it is back. */
export function WayBack({ to, label, press, children }: { to: Way['to']; label: string; press?: () => void; children: ReactNode }) {
  const above = useContext(BarAbove);
  const offer = above?.offer;
  const start = above?.start ?? 0;
  const [end, setEnd] = useState(0);
  const latest = useRef(press);
  useLayoutEffect(() => { latest.current = press; });
  useLayoutEffect(() => {
    if (!end) return;
    offer?.({ to, label, press: () => latest.current?.(), bottom: start + end });
    return () => offer?.(undefined);
  }, [offer, to, label, start, end]);
  return <View onLayout={({ nativeEvent: { layout } }) => setEnd(layout.y + layout.height)}>{children}</View>;
}

/** Whether the page has scrolled past a line. */
function usePast(y: SharedValue<number>, line: number) {
  const [past, set] = useState(false);
  useAnimatedReaction(() => y.value > line, (now, before) => { if (now !== before) scheduleOnRN(set, now); }, [line]);
  return past;
}

/** Lies over the page. `y`: how far that has scrolled. */
export function TopBar({ y, bar, toTop }: { y: SharedValue<number>; bar: ReturnType<typeof useTopBar>; toTop: () => void }) {
  const air = useAttention();
  const { height } = useWindowDimensions();
  const { top, low, side, row, end, title, way } = bar;
  const bottom = top + bar.height;
  const under = usePast(y, end - FADE / 2);
  const past = usePast(y, bar.gone);
  const away = usePast(y, 1);
  const [returning, setReturning] = useState(false);
  const press = way?.press;
  // A field that gets the keyboard while the page still moves stops it there, and stays under the bar.
  useEffect(() => {
    if (!returning) return;
    if (!away) {
      setReturning(false);
      press?.();
      return;
    }
    // Long enough to arrive. A finger may have stopped the page on its way.
    const timer = setTimeout(() => setReturning(false), 1000);
    return () => clearTimeout(timer);
  }, [returning, away, press]);
  const shade = useAnimatedStyle(() => ({ opacity: edge(y.value) }));
  const small = useAnimatedStyle(() => ({ opacity: low ? 1 : smallTitle(y.value, end) }), [low, end]);
  const behind = (at: number) => skyAt(at, { ...air, top, height });
  const { colors, locations } = fade(behind(bottom), behind(bottom + FADE));
  const part = (at: number) => at / (bottom + FADE);
  const shown = low || under;
  // As wide on both sides, so the title is in the middle of the screen.
  const beside = { flex: 1, minWidth: past ? 96 : 48 };
  const workspace = low && title && <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[s.workspace, { color: air.body }]}>{title.workspace}</Text>;
  return <>
    {/* The sky once more, without what is written on it. */}
    <Animated.View pointerEvents="none" style={[s.top, { height: bottom + FADE }, shade]}>
      <LinearGradient style={{ flex: 1 }} colors={[air.sky, ...colors]}
        locations={[part(top), ...locations.map(at => part(bottom + at * FADE))] as [number, number, ...number[]]} />
    </Animated.View>
    {/* A row that is under the bar can't be pressed. At rest none is, and a finger that starts up here pulls the page. */}
    {under && <View collapsable={false} style={[s.top, { height: bottom }]} />}
    {title && <View pointerEvents="box-none" style={[s.top, s.row, { top, height: row, left: side, right: side }]}>
      {ios && <View pointerEvents="none" style={beside}>{workspace}</View>}
      <Animated.View {...shown && holdToRead(title.title)} pointerEvents={shown ? 'auto' : 'none'}
        accessibilityElementsHidden={!low} importantForAccessibility={low ? 'auto' : 'no-hide-descendants'} style={[{ flexShrink: 1 }, small]}>
        <Text accessibilityRole="header" numberOfLines={1} allowFontScaling={!ios} maxFontSizeMultiplier={1.6}
          style={[ios ? s.title : s.material, { color: air.ink }]}>{title.title}</Text>
      </Animated.View>
      {!ios && workspace}
      <View pointerEvents="box-none" style={[beside, s.buttons]}>
        {way && past && <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)}>
          <Touch testID={'bar-' + way.to} accessibilityRole="button" accessibilityLabel={way.label} {...holdToRead(way.label)}
            android_ripple={{ color: air.line, borderless: true, radius: 24 }} style={s.button} onPress={() => { setReturning(true); toTop(); }}>
            <SymbolView fixed name={ways[way.to]} size={23} tintColor={air.ink} />
          </Touch>
        </Animated.View>}
        {(!bar.reader || shown) && <SettingsButton onPress={title.settings} />}
      </View>
    </View>}
  </>;
}

/** Only the soft edge, below the clock: for a page that draws its own title. */
export function ClockEdge({ y }: { y: SharedValue<number> }) {
  const air = useAttention();
  const { top } = useSafeAreaInsets();
  const shade = useAnimatedStyle(() => ({ opacity: edge(y.value) }));
  const { colors, locations } = fade(air.sky);
  return <Animated.View pointerEvents="none" style={[s.top, { height: top + FADE }, shade]}>
    <LinearGradient style={{ flex: 1 }} colors={colors}
      locations={locations.map(at => (top + at * FADE) / (top + FADE)) as [number, number, ...number[]]} />
  </Animated.View>;
}

const s = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end' },
  button: { width: 48, height: 44, alignItems: 'center', justifyContent: 'center' },
  word: { minHeight: ios ? 44 : 48, paddingHorizontal: ios ? 12 : 8, justifyContent: 'center' },
  // The system's own titles, on iOS and in Material.
  title: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  material: { fontSize: 20, fontWeight: '500' },
  workspace: { fontSize: 13, flexShrink: 1 },
});
