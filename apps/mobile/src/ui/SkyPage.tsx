import { useState } from 'react';
import { type ScrollViewProps, StyleSheet, useColorScheme, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { type AnimatedRef, useScrollOffset } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ClockEdge } from './ClockEdge';
import { CloudSky } from './CloudSky';
import { SKY_PAGE, skyLayout } from './skyLayout.ts';

// The pages before a person is signed in lie under the clouds and the glider.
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

// The two ends of the sky (CloudSky.tsx), with the haze it has by day.
const ends = { day: ['#75c3ff', '#79beff'], night: ['#13284e', '#26436f'] } as const;

/** `sky`: how high the glider's part of it is. `inset`: the glider starts in the middle, clear of a back button. */
export function SkyPage({ scroller, sky, inset, bar, children, ...props }: ScrollViewProps & {
  scroller: AnimatedRef<Animated.ScrollView>; sky: number; inset?: boolean; bar?: Bar;
}) {
  const dark = useColorScheme() === 'dark';
  const { width, height } = useWindowDimensions();
  const offset = useScrollOffset(scroller);
  const [top, bottom] = ends[dark ? 'night' : 'day'];
  const [shown, setShown] = useState<number>();
  // Pulled past its ends, the page shows more of the same sky.
  return <View collapsable={false} onLayout={({ nativeEvent }) => setShown(nativeEvent.layout.height)} style={{ flex: 1, backgroundColor: top, experimental_backgroundImage: `linear-gradient(${top} 50%, ${bottom} 50%)` }}>
    <Animated.ScrollView ref={scroller} contentInsetAdjustmentBehavior="never" {...props}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}>
        <CloudSky width={width} canvas={height} height={sky} dark={dark} offset={offset} shown={shown} insetFlight={inset} />
      </View>
      {children}
    </Animated.ScrollView>
    {bar !== 'solid' && <ClockEdge y={offset} color={top} bar={!!bar} />}
  </View>;
}
