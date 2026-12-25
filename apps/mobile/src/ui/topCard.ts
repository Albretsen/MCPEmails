import { StyleSheet } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import type { useAttention } from '../attention/theme';

/** Where what drops from the top lies (attention/DecisionToast.tsx, notifications/foregroundBanner.tsx). */
export const topCardPlace = (inset: EdgeInsets) => [topCard.place, { top: inset.top + 8, paddingHorizontal: Math.max(inset.left, inset.right, 12) }];
export const topCardSurface = (air: ReturnType<typeof useAttention>) => [topCard.surface, { backgroundColor: air.paper, borderColor: air.line }];

/** `content` lies on the surface, or is the part of it that opens something. */
export const topCard = StyleSheet.create({
  place: { position: 'absolute', alignSelf: 'center', width: '100%', maxWidth: 540, zIndex: 10, elevation: 10 },
  surface: { flexDirection: 'row', alignItems: 'center', borderRadius: 24, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth,
    boxShadow: '0 8px 30px rgba(11, 36, 69, 0.22)' },
  content: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, minHeight: 62 },
  dot: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 1 },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '600', letterSpacing: -.2 },
  line: { fontSize: 14, lineHeight: 19 },
});
