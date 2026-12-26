import type { ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInLeft, FadeOut, FadeOutLeft, LayoutAnimationConfig } from 'react-native-reanimated';
import { feedback, useAttention } from '../attention/theme';
import { clock, type expiry, moment, recent } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { Chevron, glide, gliding, rowStyles } from './JoinedCard';
import { useReducedMotion } from './Motion';
import { foldable, shortTo } from './recipients.ts';
import { useRowActions } from './RowActions';
import { Check } from './Selection';
import { SymbolView } from './Symbol';
import { Touch, space } from './Touch';

export type MailStatus = { text: string; tone: 'blue' | 'amber' | 'error' | 'green' | 'muted' };

// Into and out of selecting: the check comes in from the side and the text makes room.
const move = {
  check: { entering: FadeInLeft.duration(gliding.duration).easing(gliding.easing), exiting: FadeOutLeft.duration(gliding.duration).easing(gliding.easing) },
  chevron: { entering: FadeIn.duration(gliding.duration), exiting: FadeOut.duration(120) },
  text: { layout: glide },
};

/** One email in a list. The same row in Attention, Drafts and Activity: the subject and the time first, then who it
 * goes to, then what it needs, and the small print last. At the largest text sizes nothing is cut off, and the time gets its own line. */
export function MailRow({ id, subject, time, dated, to, files = 0, scheduled, status, preview, expires, source, inbox, icon, checked, disabled, press }: {
  id: string; subject: string;
  /** When it was written or asked for. */
  time?: string;
  /** The list has no headings for the days, so an older one says its day. */
  dated?: boolean;
  /** Everyone who gets it. Left out in a row that isn't an email: the inbox takes this place. */
  to?: string[];
  /** How many attachments. */
  files?: number;
  /** When it goes out. */
  scheduled?: string | null;
  /** What is happening to it, or what it needs. The first in color. */
  status?: MailStatus;
  preview?: string;
  /** How long it still waits: `expiry()`. */
  expires?: ReturnType<typeof expiry>;
  /** The assistant or automation behind it. */
  source?: string;
  /** Only when there is more than one. */
  inbox?: string;
  /** In front, for a row that isn't an email. */
  icon?: ReactNode;
  /** While rows are being selected. With `disabled`: this one can't be. */
  checked?: boolean;
  disabled?: boolean;
  press: () => void;
}): ReactNode {
  const air = useAttention();
  const calm = useReducedMotion();
  const actions = useRowActions();
  const large = useWindowDimensions().fontScale > 1.55;
  const lines = large ? undefined : 1;
  const choosing = checked !== undefined;
  const { first, more } = shortTo(to ?? []);
  const moves = calm ? undefined : move;
  const small = [s.small, { color: air.muted }];
  const when = !!time && <Animated.Text {...moves?.text} style={small}>{dated ? recent(time) : clock(time)}</Animated.Text>;
  const from = [source, to && inbox].filter(Boolean).join(' · ');
  return <Touch testID={id} accessibilityRole={choosing ? 'checkbox' : 'button'} accessibilityState={choosing ? { checked, disabled } : { disabled }}
    {...actions} disabled={disabled} onPress={() => { feedback(); press(); }} style={[rowStyles.row, disabled && s.off]}>
    <LayoutAnimationConfig skipEntering>
      {choosing && <Animated.View {...moves?.check}><Check checked={checked} /></Animated.View>}
      {icon}
      <Animated.View {...moves?.text} style={rowStyles.copy}>
        <View style={s.line}>
          <Text numberOfLines={lines} style={[rowStyles.subject, s.grow, { color: air.ink }]}>{subject}</Text>
          {!large && when}
        </View>
        {(to || !!inbox || files > 0) && <View style={s.line}>
          <Text numberOfLines={large ? 3 : 1} style={[rowStyles.detail, s.shrink, { color: air.body }]}>
            {!to ? inbox : first ? t('To') + ' ' + (large ? foldable(first) : first) : t('No recipients yet')}</Text>
          {more > 0 && <Text style={[rowStyles.detail, { color: air.muted }]}>+{more}</Text>}
          {files > 0 && <Animated.View {...moves?.text} accessibilityLabel={t('Attachments') + ': ' + files} style={[s.fact, s.end]}>
            <SymbolView name={{ ios: 'paperclip', android: 'attach_file' }} size={14} tintColor={air.muted} />
            <Text style={small}>{files}</Text>
          </Animated.View>}
        </View>}
        {!!scheduled && <View accessibilityLabel={t('Scheduled for') + ' ' + moment(scheduled)} style={s.fact}>
          <SymbolView name={{ ios: 'clock', android: 'schedule' }} size={15} tintColor={air.body} />
          <Text numberOfLines={lines} style={[rowStyles.detail, s.shrink, { color: air.body }]}>{moment(scheduled)}</Text>
        </View>}
        {status && <Text testID={id + '-status'} style={[rowStyles.detail, s.strong, { color: air[status.tone] }]}>{status.text}</Text>}
        {!!preview && <Text numberOfLines={large ? 3 : 1} style={[rowStyles.detail, { color: air.muted }]}>{preview}</Text>}
        {(expires || !!from) && <Text numberOfLines={lines} style={small}>
          {expires && <Text style={expires.soon && [s.strong, { color: air.amber }]}>{expires.text}</Text>}
          {expires && from ? ' · ' + from : from}
        </Text>}
        {large && when}
      </Animated.View>
      {!choosing && <Animated.View {...moves?.chevron}><Chevron /></Animated.View>}
    </LayoutAnimationConfig>
  </Touch>;
}

const s = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space[8] },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  small: { fontSize: 14 },
  strong: { fontWeight: '600' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  end: { marginLeft: 'auto', alignSelf: 'center' },
  off: { opacity: .45 },
});
