import { porcelain } from './porcelain.ts';
import { type ScrollViewProps, StyleSheet, useColorScheme, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { type AnimatedRef, useScrollOffset } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SkyBackdrop } from './SkyBackdrop';
import { ClockEdge } from './ClockEdge';
import { CloudSky } from './CloudSky';
import { SKY_PAGE, skyLayout } from './skyLayout.ts';

// The pages before a person is signed in lie under the glider.
// Air.tsx draws them too, so nothing here may come from it.

/** The system's bar at the top of the page: `solid` with the page below it, `clear` over the page, or none. */
type Bar = 'solid' | 'clear';

/** Where the content of such a page goes: below the glider, or beside it on a phone on its side. `shares`: how much of a small
 * phone and of a tall one the sky takes. `gap`: from the sky to the content. */
export function useSkyPage({ shares, gap, bar, height }: {
  shares: readonly [number, number]; gap: number; bar?: Bar; /** Of the sky, when another page has decided it. */ height?: number;
}) {
  const window = useWindowDimensions();
  const { top, left, right } = useSafeAreaInsets();
  const { beside, art } = skyLayout({ ...window, left, right }, shares);
  const sky = height ?? art;
  const start = beside ? 20 + (bar === 'solid' ? 0 : top) : sky + gap;
  const end = Math.max(24, right);
  const column: ViewStyle = beside ? { alignSelf: 'flex-end', maxWidth: SKY_PAGE - 24 + end, marginTop: start, paddingLeft: 24, paddingRight: end }
    : { alignSelf: 'center', maxWidth: SKY_PAGE, marginTop: start, paddingHorizontal: Math.max(end, left) };
  return { beside, sky, start, column: { width: '100%', ...column } as const };
}

/** `sky`: how high the glider's part of it is. `inset`: the glider starts in the middle, clear of a back button. */
export function SkyPage({ scroller, sky, beside, inset, bar, children, ...props }: ScrollViewProps & {
  scroller: AnimatedRef<Animated.ScrollView>; sky: number; beside?: boolean; inset?: boolean; bar?: Bar;
}) {
  const dark = useColorScheme() === 'dark';
  const { width } = useWindowDimensions();
  const { right } = useSafeAreaInsets();
  const offset = useScrollOffset(scroller);
  const { page } = dark ? porcelain.night : porcelain.day;
  return <View collapsable={false} style={{ flex: 1, backgroundColor: page }}>
    <Animated.ScrollView ref={scroller} contentInsetAdjustmentBehavior="never" {...props}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}>
        <View style={{ height: sky + 36, marginRight: beside ? SKY_PAGE + Math.max(0, right - 24) : 0, overflow: 'hidden' }}>
          <SkyBackdrop />
          <View style={{ position: 'absolute', bottom: 0, width: '100%', height: 36, backgroundColor: page,
            borderCurve: 'continuous', borderTopLeftRadius: 36, borderTopRightRadius: 36 }} />
        </View>
        <CloudSky width={width} height={sky} dark={dark} offset={offset} insetFlight={inset} />
      </View>
      {children}
    </Animated.ScrollView>
    {bar !== 'solid' && <ClockEdge y={offset} color={page} bar={!!bar} />}
  </View>;
}
