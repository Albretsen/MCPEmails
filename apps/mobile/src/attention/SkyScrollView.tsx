import { ScrollView, type ScrollViewProps, View } from 'react-native';
import { useAttention } from './theme';

// The moving content covers the two fixed colors at rest. Native bounce
// exposes only the matching edge, including behind the refresh spinner.
export function SkyScrollView({ contentContainerStyle, ...props }: ScrollViewProps) {
  const air = useAttention();
  return (
    <View style={{ flex: 1, backgroundColor: air.page }}>
      <View pointerEvents="none" style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: '50%', backgroundColor: air.sky,
      }} />
      <ScrollView {...props} contentContainerStyle={[
        { flexGrow: 1, backgroundColor: air.page }, contentContainerStyle,
      ]} />
    </View>
  );
}
