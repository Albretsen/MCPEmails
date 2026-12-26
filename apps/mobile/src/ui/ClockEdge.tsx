import { LinearGradient } from 'expo-linear-gradient';
import { Platform, useWindowDimensions } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { barOf, edge, FADE, fade } from './bars.ts';

const ios = Platform.OS === 'ios';
/** Since iOS 26 the system draws the buttons in its bar on glass, and makes the bar taller. */
export const glass = ios && parseInt(String(Platform.Version), 10) >= 26;

/** The soft edge below the clock, for a page that draws its own title. It comes once the page has scrolled.
 * `color`: what is behind the clock. `bar`: the system's bar is over the page and can be seen through. */
export function ClockEdge({ y, color, bar }: { y: SharedValue<number>; color: string; bar?: boolean }) {
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const top = inset.top + (bar ? barOf({ ios, glass, width, height }).height : 0);
  const shade = useAnimatedStyle(() => ({ opacity: edge(y.value) }));
  // Under glass the system fades the page out by itself.
  if (bar && glass) return null;
  const { colors, locations } = fade(color);
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: top + FADE }, shade]}>
    <LinearGradient style={{ flex: 1 }} colors={colors}
      locations={locations.map(at => (top + at * FADE) / (top + FADE)) as [number, number, ...number[]]} />
  </Animated.View>;
}
