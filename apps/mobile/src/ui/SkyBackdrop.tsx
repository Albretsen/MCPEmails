import { LinearGradient } from 'expo-linear-gradient';
import { Image, StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { porcelain } from './porcelain';
import { headerHeight } from './flightSky';

const cirrus = require('./cirrus.png');

/** The artwork is passive. Only the paper plane and its wake move. */
export function SkyBackdrop() {
  const dark = useColorScheme() === 'dark';
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill, { backgroundColor: dark ? '#081832' : '#82bffa' }]}>
    <Image accessible={false} source={cirrus} fadeDuration={0} resizeMode="stretch"
      style={[styles.sky, { opacity: dark ? .24 : 1 }]} />
    {dark && <LinearGradient style={StyleSheet.absoluteFill} colors={['#0716338c', '#0e192b00']} />}
  </View>;
}

/** Launch, takeoff and all tab roots have the exact same view from the top of the window.
 * Mirror the wisp to keep it clear of the workspace name. Fade to solid porcelain before the rows. */
export function FlightHeader() {
  const { height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const { dark, page } = useColorScheme() === 'dark' ? porcelain.night : porcelain.day;
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill, { zIndex: -1, backgroundColor: page }]}>
    <View style={{ height: headerHeight(height, top), overflow: 'hidden' }}>
      <Image accessible={false} source={cirrus} fadeDuration={0} resizeMode="stretch"
        style={[styles.wisp, { opacity: dark ? .21 : .63 }]} />
      <LinearGradient style={StyleSheet.absoluteFill} locations={[0, .38, .74, 1]}
        colors={[page + '08', page + '4d', page + 'ce', page]} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  sky: { width: '100%', height: '100%' },
  wisp: { position: 'absolute', bottom: '14%', width: '100%', height: '120%', transform: [{ scaleX: -1 }] },
});
