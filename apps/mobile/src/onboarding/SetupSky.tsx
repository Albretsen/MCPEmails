import { LinearGradient } from 'expo-linear-gradient';
import { useAttention } from '../attention/theme';

// Match the opaque navigation bar at the top and the page at the bottom.
// Keep this behind the scroll view so neither edge moves under the header.
export function SetupSky() {
  const { page, sky } = useAttention();
  return <LinearGradient pointerEvents="none" colors={[page, sky, page]} locations={[0, .36, 1]}
    style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 240 }} />;
}
