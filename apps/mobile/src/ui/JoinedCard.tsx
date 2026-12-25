import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { panel, useAttention } from '../attention/theme';
import { SymbolView } from './Symbol';
import { space } from './Touch';

/** One row of a list. The rows of a group look like one card. */
export function JoinedCard({ first, last, children }: { first: boolean; last: boolean; children: ReactNode }) {
  const air = useAttention();
  return <View style={[panel, { backgroundColor: air.paper }, !first && s.joinTop, !last && s.joinBottom]}>
    {!first && <View style={[s.divider, { backgroundColor: air.line }]} />}
    {children}
  </View>;
}

export function Chevron() {
  return <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={15} tintColor={useAttention().muted} />;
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
  joinTop: { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  joinBottom: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  divider: { position: 'absolute', top: 0, left: space[16], right: 0, height: StyleSheet.hairlineWidth },
});
