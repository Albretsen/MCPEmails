import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { feedback, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { showAddress } from '../message/open';
import { Touch, space } from '../ui/Touch';
import { AddressValue } from './AddressValue';
import { addresses, firstOf } from './addressUtils';

/** From, To, Cc or Bcc of an email that is read, each address on a line of its own.
 * `wrong`: the address that is a red chip. `red`: all of them are the problem. `column`: how wide the labels are, or above the addresses without it. */
export function People({ label, value, wrong, red, column }: { label: string; value: string; wrong?: string; red?: boolean; column?: number }) {
  const air = useAttention();
  const [open, setOpen] = useState(false);
  const all = addresses(value);
  const shown = open ? all : firstOf(all, wrong);
  return <View style={column ? s.row : undefined}>
    <Text accessible={false} importantForAccessibility="no" style={[s.label, { color: air.muted, width: column }]}>{label}</Text>
    <View style={column ? s.grow : undefined}>
      {!all.length && <Text accessibilityLabel={label + ' ' + t('None')} style={[s.text, s.none, { color: air.muted }]}>{t('None')}</Text>}
      {shown.map((address, index) => {
        const chip = address.toLowerCase() === wrong?.toLowerCase();
        return <Touch key={index} accessibilityRole="button" accessibilityLabel={label + ' ' + address} accessibilityHint={t('Copy address')}
          hitSlop={slop} onPress={() => showAddress(address)} style={s.one}>
          <View testID={chip ? 'wrong-address' : undefined} style={chip && [s.wrong, { backgroundColor: air.errorWash }]}>
            <AddressValue value={address} style={[s.text, { color: chip || red ? air.error : air.ink }, chip && { fontWeight: '600' }]} />
          </View>
        </Touch>;
      })}
      {shown.length < all.length && <Touch testID="all-recipients" accessibilityRole="button" accessibilityHint={t('Shows all recipients')}
        hitSlop={slop} onPress={() => { feedback(); setOpen(true); }} style={s.one}>
        <Text style={[s.text, { color: air.blue }]}>{t('and {count} more recipients', { count: all.length - shown.length })}</Text>
      </Touch>}
    </View>
  </View>;
}

// Lines close enough to be read as one list. With this each is still 44 points high for a finger.
const slop = { top: 4, bottom: 4 };
const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'baseline', gap: space[12] },
  grow: { flex: 1 },
  label: { fontSize: 15 },
  text: { fontSize: 16 },
  none: { paddingVertical: 8 },
  one: { minHeight: 36, justifyContent: 'center', alignItems: 'flex-start', paddingVertical: 4 },
  wrong: { borderRadius: 9, borderCurve: 'continuous', paddingVertical: 3, paddingHorizontal: 8, marginLeft: -8, maxWidth: '100%' },
});
