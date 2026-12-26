import { useIsFocused } from '@react-navigation/native';
import { useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useAttention } from '../attention/theme';
import { useBreeze } from './Breeze';
import { Flight } from './Flight';
import { useReducedMotion } from './Motion';
import { Stars } from './Stars';

/** The plane and clouds above "You're all caught up". As wide as the window. */
export function CaughtUpSky() {
  const air = useAttention();
  const { width, height } = useWindowDimensions();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const wind = useBreeze(focused, reduced);
  const cloud = useAnimatedStyle(() => ({
    transform: [{ translateX: 9 * Math.sin(wind.value / 4100) }, { translateY: 4 * Math.cos(wind.value / 3200) }],
  }));
  const bank = useAnimatedStyle(() => ({
    transform: [{ translateX: -7 * Math.sin(wind.value / 3200) }, { translateY: -4 * Math.cos(wind.value / 3700) }],
  }));
  // On its side a phone has no height for clouds as wide as its screen.
  const span = Math.min(520, width, height * .62);
  // The plane is drawn for a phone that is held upright.
  const size = Math.min(1, span / 402);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width, height: Math.min(215, height * .25) }}>
      {air.dark && <Stars width={width} height={300} breeze={wind} />}
      <Animated.Image source={air.dark ? require('./wisp-night.png') : require('./wisp-day.png')}
        style={[{ position: 'absolute', right: -span * .14, bottom: 4, width: span * .66, height: span * .298 }, cloud]} />
      <Animated.Image source={air.dark ? require('./bank-night.png') : require('./bank-day.png')}
        style={[{ position: 'absolute', left: -span * .17, bottom: -4, width: span * .8, height: span * .375 }, bank]} />
      <View style={{ position: 'absolute', top: '39%', width: span, height: 340 * size, marginTop: -145 * size, left: (width - span) / 2 }}>
        <Flight width={span * 2.44} height={340 * size} wind={wind} dark={air.dark} />
      </View>
    </View>
  );
}
