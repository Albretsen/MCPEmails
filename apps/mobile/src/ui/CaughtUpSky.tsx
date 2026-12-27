import { useIsFocused } from '@react-navigation/native';
import { useWindowDimensions, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { useBreeze } from './Breeze';
import { Flight } from './Flight';
import { useReducedMotion } from './Motion';

/** The plane above "All caught up". As wide as the window. */
export function CaughtUpSky() {
  const air = useAttention();
  const { width, height } = useWindowDimensions();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const wind = useBreeze(focused, reduced);
  const span = Math.min(520, width, height * .62);
  // The plane is drawn for a phone that is held upright.
  const size = Math.min(1, span / 402);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width, height: Math.min(215, height * .25) }}>
      <View style={{ position: 'absolute', top: '39%', width: span, height: 340 * size, marginTop: -145 * size, left: (width - span) / 2 }}>
        <Flight width={span * 2.44} height={340 * size} wind={wind} dark={air.dark} />
      </View>
    </View>
  );
}
