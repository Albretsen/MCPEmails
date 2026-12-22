import { LinearGradient } from 'expo-linear-gradient';
import { ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../ui/Touch';
import { useAttention } from './theme';

const width = 600;

// Below the status bar, above the tab bar and never wider than a column.
export function useSkyPage() {
  const inset = useSafeAreaInsets();
  const window = useWindowDimensions();
  return {
    flexGrow: 1, gap: space[24], paddingTop: inset.top + 12, paddingBottom: inset.bottom + space[20],
    paddingHorizontal: Math.max(space[20], inset.left, inset.right, (window.width - width) / 2 + space[20]),
  };
}

// The moving content covers the two fixed colors at rest. Native bounce
// exposes only the matching edge, including behind the refresh spinner.
// Keep the scroll view the first native child: that is where the system looks
// for it when a person taps the open tab to return to the top.
// `page` adds the sky and the layout of a tab.
export function SkyScrollView({ contentContainerStyle, page, children, ...props }: ScrollViewProps & { page?: boolean }) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const layout = useSkyPage();
  return (
    <View style={{ flex: 1, backgroundColor: air.page,
      experimental_backgroundImage: `linear-gradient(${air.sky} 50%, ${air.page} 50%)` }}>
      <ScrollView {...page && { contentInsetAdjustmentBehavior: 'never', automaticallyAdjustContentInsets: false,
        scrollIndicatorInsets: { top: inset.top, bottom: inset.bottom } }} {...props} contentContainerStyle={[
        { flexGrow: 1, backgroundColor: air.page }, page && layout, contentContainerStyle,
      ]}>
        {page && <LinearGradient pointerEvents="none" style={[StyleSheet.absoluteFill, { height: 340 }]}
          colors={[air.sky, air.page]} />}
        {children}
      </ScrollView>
    </View>
  );
}
