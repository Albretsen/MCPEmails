import { useWindowDimensions, View } from 'react-native';
import { FlightArt } from './FlightArt';
import { SkyBackdrop } from './SkyBackdrop';

/** The same silhouette as the account screens, with the plane a little farther along on each step. */
export function OnboardingSky({ step, top = 0, full = false }: { step: number; top?: number; full?: boolean }) {
  const { width, height, fontScale } = useWindowDimensions();
  const compact = !full || height < 760 || fontScale > 1.25;
  const span = Math.min(width, compact ? Math.min(255, height * .32) : 430);
  return <View pointerEvents="box-none" style={{ width: '100%', alignItems: 'center', overflow: 'hidden',
    flexGrow: full ? 1 : 0, justifyContent: 'center', paddingTop: top + (compact ? 12 : 22), paddingBottom: 52 }}>
    <SkyBackdrop />
    <FlightArt width={span} compact={compact} step={step} />
  </View>;
}

export const skySheet = {
  marginTop: -52, borderCurve: 'continuous', borderTopLeftRadius: 36, borderTopRightRadius: 36, paddingTop: 24,
} as const;
