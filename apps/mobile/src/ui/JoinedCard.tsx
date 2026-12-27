import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { type CSSTransitionProperties, cubicBezier, Easing, LinearTransition } from 'react-native-reanimated';
import { panel, useAttention } from '../attention/theme';
import { useReducedMotion } from './Motion';
import { SymbolView } from './Symbol';
import { space } from './Touch';

/** How the rows of a list move, all at the same pace. */
export const gliding = { duration: 240, easing: Easing.bezier(.4, 0, .2, 1) };
export const glide = LinearTransition.duration(gliding.duration).easing(gliding.easing);

const corners: CSSTransitionProperties = {
  transitionProperty: ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'],
  transitionDuration: gliding.duration, transitionTimingFunction: cubicBezier(.4, 0, .2, 1),
};

/** One row of a list. The rows of a group look like one card, and its corners follow when a row comes or goes. */
export function JoinedCard({ first, last, children }: { first: boolean; last: boolean; children: ReactNode }) {
  const air = useAttention();
  const calm = useReducedMotion();
  const [top, bottom] = [first ? panel.borderRadius : 0, last ? panel.borderRadius : 0];
  return <Animated.View style={[panel, { backgroundColor: air.paper, borderTopLeftRadius: top, borderTopRightRadius: top,
    borderBottomLeftRadius: bottom, borderBottomRightRadius: bottom }, !calm && corners]}>
    {children}
    {/* Above a row that can be swiped: that one has a color of its own. */}
    {!first && <View pointerEvents="none" style={[s.divider, { backgroundColor: air.line }]} />}
  </Animated.View>;
}

/** TabList owns movement. Animating the card too can slide it from its first measured position. */
export function MailCard({ first, children }: { first: boolean; last: boolean; children: ReactNode }) {
  const air = useAttention();
  return <View style={[panel, s.mail, { marginTop: first ? 0 : 10, backgroundColor: air.paper, borderColor: air.line }]}>
    {children}
  </View>;
}

export function Chevron() {
  return <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={15} tintColor={useAttention().muted} />;
}

/** At the end of a row that opens the phone's browser, where another one has the arrow above. */
export function Leaves() {
  return <SymbolView name={{ ios: 'arrow.up.right', android: 'open_in_new' }} size={16} tintColor={useAttention().muted} />;
}

/** The same in every row: of a list, and of a section. */
export const rowStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[12], paddingHorizontal: space[16], paddingVertical: 14 },
  copy: { flex: 1, gap: 3 },
  /** What a person named: an automation, a setting. */
  name: { fontSize: 17, fontWeight: '500', letterSpacing: -.25 },
  /** The subject of an email. */
  subject: { fontSize: 17, fontWeight: '600', letterSpacing: -.25 },
  detail: { fontSize: 15, lineHeight: 20 },
});

const s = StyleSheet.create({
  mail: { borderRadius: 17, borderWidth: 1 },
  divider: { position: 'absolute', top: 0, left: space[16], right: 0, height: StyleSheet.hairlineWidth },
});
