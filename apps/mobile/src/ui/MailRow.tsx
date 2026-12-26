import type { ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { feedback, useAttention } from '../attention/theme';
import { clock } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { Chevron, rowStyles } from './JoinedCard';
import { Check } from './Selection';
import { Touch, space } from './Touch';

export type MailStatus = { text: string; tone: 'blue' | 'amber' | 'error' | 'green' | 'muted' };

/** One email in a list. The same row in Attention, Drafts and Activity: the subject and the time first, then who it
 * goes to, then what it needs. At the largest text sizes nothing is cut off, and the time gets its own line. */
export function MailRow({ id, subject, time, to, status, preview, source, inbox, checked, disabled, press }: {
  id: string; subject: string;
  /** When it was written or asked for. */
  time: string;
  /** Missing when nobody knows any more. */
  to?: string[];
  /** What is happening to it, or what it needs. The first in color. */
  status?: MailStatus;
  preview?: string;
  /** The assistant or automation behind it. */
  source?: string;
  /** Only when there is more than one. */
  inbox?: string;
  /** While rows are being selected. */
  checked?: boolean;
  disabled?: boolean;
  press: () => void;
}): ReactNode {
  const air = useAttention();
  const large = useWindowDimensions().fontScale > 1.55;
  const lines = large ? undefined : 1;
  const choosing = checked !== undefined;
  const when = <Text style={[s.small, { color: air.muted }]}>{clock(time)}</Text>;
  const from = [source, inbox].filter(Boolean).join(' · ');
  return <Touch testID={id} accessibilityRole={choosing ? 'checkbox' : 'button'} accessibilityState={choosing ? { checked, disabled } : {}}
    disabled={disabled} onPress={() => { feedback(); press(); }} style={rowStyles.row}>
    {choosing && <Check checked={checked} />}
    <View style={rowStyles.copy}>
      <View style={s.line}>
        <Text numberOfLines={lines} style={[rowStyles.subject, s.grow, { color: air.ink }]}>{subject}</Text>
        {!large && when}
      </View>
      {to && <Text numberOfLines={lines} style={[rowStyles.detail, { color: air.body }]}>{to.length ? t('To') + ' ' + to.join(', ') : t('No recipients yet')}</Text>}
      {status && <Text testID={id + '-status'} style={[rowStyles.detail, s.status, { color: air[status.tone] }]}>{status.text}</Text>}
      {!!preview && <Text numberOfLines={large ? 3 : 1} style={[rowStyles.detail, { color: air.muted }]}>{preview}</Text>}
      {!!from && <Text numberOfLines={lines} style={[s.small, { color: air.muted }]}>{from}</Text>}
      {large && when}
    </View>
    {!choosing && <Chevron />}
  </Touch>;
}

const s = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space[8] },
  grow: { flex: 1 },
  small: { fontSize: 14 },
  status: { fontWeight: '600' },
});
