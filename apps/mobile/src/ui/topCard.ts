import { StyleSheet } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import type { useAttention } from '../attention/theme';
import { CARD } from './bars.ts';
import { breakable, growth, together } from './scale.ts';

/** Where what drops from the top lies (notifications/foregroundBanner.tsx). */
export const topCardPlace = (inset: EdgeInsets) => [topCard.place, { top: inset.top + 8, paddingHorizontal: Math.max(inset.left, inset.right, 12) }];
/** The panel that floats over a page, at the top and at the bottom (attention/DecisionToast.tsx). In the dark only a deeper shadow can be seen. */
export const topCardSurface = (air: ReturnType<typeof useAttention>) => [topCard.surface, { backgroundColor: air.paper, borderColor: air.line },
  air.dark && { boxShadow: '0 8px 30px rgba(0, 0, 0, 0.5)' }];

/** A text on it, on lines of `room`, that grows `most` this much. No word breaks, an address goes on below after its @ or a dot,
 * and a short last word, such as a time, takes the one before it along. */
export function cardText(text: string, size: number, room: number, most: number, fontScale: number) {
  const whole = breakable(text);
  const grown = Math.min(most, growth(whole, size, room));
  return { children: together(whole, room * .75 / size / Math.min(fontScale, grown)), maxFontSizeMultiplier: grown };
}

/** `content` lies on the surface, or is the part of it that opens something. */
export const topCard = StyleSheet.create({
  place: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 10, elevation: 10 },
  surface: { width: '100%', maxWidth: CARD, flexDirection: 'row', alignItems: 'center', borderRadius: 24, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth,
    boxShadow: '0 8px 30px rgba(11, 36, 69, 0.22)' },
  content: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, minHeight: 62 },
  dot: { padding: 8, borderRadius: 100 },
  copy: { flex: 1, gap: 1 },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '600', letterSpacing: -.2 },
  line: { fontSize: 14, lineHeight: 19 },
});
