import { Fragment, type ReactNode } from 'react';
import { type StyleProp, StyleSheet, Text, type TextStyle, useWindowDimensions, View } from 'react-native';
import Animated, { type CSSTransitionProperties, FadeIn, FadeInLeft, FadeOut, FadeOutLeft, LayoutAnimationConfig } from 'react-native-reanimated';
import { feedback, useAttention } from '../attention/theme';
import { clock, type expiry, moment, recent } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { Chevron, glide, gliding, rowStyles } from './JoinedCard';
import { useReducedMotion } from './Motion';
import { shortTo } from './recipients.ts';
import { useRowActions } from './RowActions';
import { PAGE } from './bars.ts';
import { breakable, growth, iconScale, LARGE } from './scale.ts';
import { Check } from './Selection';
import { SymbolView } from './Symbol';
import { dimmed, Touch, space } from './Touch';
import { Words } from './Words';

export type MailStatus = { text: string; tone: 'blue' | 'amber' | 'error' | 'green' | 'muted' };

// Into and out of selecting: the check comes in from the side, the text makes room, and what can't be selected fades.
const move = {
  check: { entering: FadeInLeft.duration(gliding.duration).easing(gliding.easing), exiting: FadeOutLeft.duration(gliding.duration).easing(gliding.easing) },
  chevron: { entering: FadeIn.duration(gliding.duration), exiting: FadeOut.duration(120) },
  text: { layout: glide },
  row: { transitionProperty: 'opacity', transitionDuration: gliding.duration } as CSSTransitionProperties,
};

/** One email in a list. The same row in Attention, Drafts and Activity: the subject and the time first, then who it
 * goes to, then what it says or needs, and the small print last. At the largest text sizes the facts are never cut off, and the time gets its own line. */
export function MailRow({ id, subject, time, dated, to, files = 0, scheduled, status, preview, expires, source, inbox, icon, checked, disabled = false, press }: {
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
  const { width, fontScale } = useWindowDimensions();
  const large = fontScale > LARGE;
  const lines = large ? undefined : 1;
  const choosing = checked !== undefined;
  // The margins, the icon, and a check in front or an arrow at the end.
  const beside = 72 + (icon ? 28 * iconScale(fontScale) + 12 : 0) + (choosing ? 52 : 36);
  // A row can be taller than the screen then, and its check stays with the subject.
  const beforeSubject = Math.max(0, (Math.min(60, 17 * fontScale) * 1.2 - 25 * iconScale(fontScale)) / 2);
  const moves = calm ? undefined : move;
  const small = [s.small, { color: air.muted }];
  const { first, more } = shortTo(to ?? []);
  const place = !to ? inbox : first ? t('To') + ' ' + first : t('No recipients yet');
  const when = time && (dated ? recent(time) : clock(time));
  const goes = scheduled && moment(scheduled);
  // The small print is one line: when it goes out, how long it waits, who asks, and the inbox.
  const facts: { text: string; look?: StyleProp<TextStyle> }[] = [];
  if (goes) facts.push({ text: goes, look: { color: air.body } });
  if (expires) facts.push({ text: expires.text, look: expires.soon && [s.strong, { color: air.amber }] });
  for (const text of [source, to && inbox]) if (text) facts.push({ text: breakable(text) });
  // Read as sentences, with a word for what is only a number or an icon on screen.
  const label = [subject, status?.text, place, more > 0 && (more === 1 ? t('{count} more recipient', { count: more }) : t('{count} more recipients', { count: more })),
    files > 0 && (files === 1 ? t('{count} attachment', { count: files }) : t('{count} attachments', { count: files })),
    goes && t('Scheduled for') + ' ' + goes, expires?.text, preview, source, to && inbox, when].filter(Boolean).join('. ');
  const written = !!when && <Animated.View {...moves?.text}><Text style={small}>{when}</Text></Animated.View>;
  return <Touch testID={id} accessibilityLabel={label} accessibilityRole={choosing ? 'checkbox' : 'button'} accessibilityState={choosing ? { checked, disabled } : { disabled }}
    {...actions} disabled={disabled} onPress={() => { feedback(); press(); }}>
    <Animated.View style={[rowStyles.row, { opacity: disabled ? dimmed.opacity : 1 }, moves?.row]}>
      <LayoutAnimationConfig skipEntering>
        {choosing && <Animated.View {...moves?.check} style={large && { alignSelf: 'flex-start', marginTop: beforeSubject }}><Check checked={checked} /></Animated.View>}
        {icon}
        <Animated.View {...moves?.text} style={rowStyles.copy}>
          <View style={s.line}>
            <Words beside={beside} numberOfLines={lines} style={[rowStyles.subject, s.grow, { color: air.ink }]}>{subject}</Words>
            {!large && written}
          </View>
          {(!!place || files > 0) && <View style={[s.line, large && s.wrap]}>
            {!!place && <Words beside={beside} numberOfLines={lines} style={[rowStyles.detail, s.shrink, { color: air.body }]}>{place}</Words>}
            {more > 0 && <Text style={[rowStyles.detail, { color: air.muted }]}>+{more}</Text>}
            {files > 0 && <Animated.View {...moves?.text} style={[s.fact, !large && s.end]}>
              <SymbolView name={{ ios: 'paperclip', android: 'attach_file' }} size={14} tintColor={air.muted} />
              <Text style={small}>{files}</Text>
            </Animated.View>}
          </View>}
          {status && <Text testID={id + '-status'} style={[rowStyles.detail, s.strong, { color: air[status.tone] }]}>{breakable(status.text)}</Text>}
          {!!preview && <Text numberOfLines={large ? 3 : 1} style={[rowStyles.detail, { color: air.muted }]}>{preview}</Text>}
          {facts.length > 0 && <View style={s.fact}>
            {!!goes && <SymbolView name={{ ios: 'clock', android: 'schedule' }} size={14} tintColor={air.body} />}
            <Text numberOfLines={lines} maxFontSizeMultiplier={growth(facts.map(({ text }) => text).join(' '), 14, Math.min(width, PAGE) - beside)} style={[small, s.shrink]}>
              {facts.map(({ text, look }, i) => <Fragment key={i}>{i > 0 && ' · '}<Text style={look}>{text}</Text></Fragment>)}
            </Text>
          </View>}
          {large && written}
        </Animated.View>
        {!choosing && <Animated.View {...moves?.chevron}><Chevron /></Animated.View>}
      </LayoutAnimationConfig>
    </Animated.View>
  </Touch>;
}

const s = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space[8] },
  wrap: { flexWrap: 'wrap' },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  small: { fontSize: 14 },
  strong: { fontWeight: '600' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  end: { marginLeft: 'auto', alignSelf: 'center' },
});
