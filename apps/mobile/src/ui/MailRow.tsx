import { Fragment, type ReactNode } from 'react';
import { type StyleProp, StyleSheet, Text, type TextStyle, useWindowDimensions, View } from 'react-native';
import Animated, { type CSSTransitionProperties, FadeIn, FadeOut, LayoutAnimationConfig } from 'react-native-reanimated';
import { feedback, useAttention } from '../attention/theme';
import { clock, type expiry, moment, recent } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { Chevron, gliding, rowStyles } from './JoinedCard';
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

const initials = {
  day: [
    { color: '#2547e5', backgroundColor: '#e9eeff' },
    { color: '#06725c', backgroundColor: '#dff6ed' },
    { color: '#934623', backgroundColor: '#ffefde' },
  ],
  night: [
    { color: '#a7bfff', backgroundColor: '#323d62' },
    { color: '#78dfc6', backgroundColor: '#153f39' },
    { color: '#ffcb8f', backgroundColor: '#5d4433' },
  ],
};

// Keep the text in place while the check replaces the initial.
const move = {
  check: { entering: FadeIn.duration(140), exiting: FadeOut.duration(120) },
  row: { transitionProperty: 'opacity', transitionDuration: gliding.duration } as CSSTransitionProperties,
};

/** One email in a list. The same row in Attention, Drafts and Activity: the subject and the time first, then who it
 * goes to, then what it says or needs, and the small print last. At the largest text sizes the facts are never cut off, and the time gets its own line. */
export function MailRow({ index, id, subject, time, dated, to, files = 0, scheduled, status, preview, expires, source, inbox, icon, checked, disabled = false, press }: {
  index: number; id: string; subject: string;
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
  const { first, more } = shortTo(to ?? []);
  const compact = width <= 320;
  const diameter = compact ? 27 : 32;
  // Selection replaces the initial. A warning icon always keeps its place.
  const initial = !icon && !large && first?.replace(/^["'<\s]+/, '').codePointAt(0);
  const tint = initials[air.dark ? 'night' : 'day'][index % 3];
  // The margins, the icon, and a check in front or an arrow at the end.
  const beside = 72 + (icon ? 28 * iconScale(fontScale) + 12 : initial ? diameter + 10 : 0) + (choosing && !initial ? 52 : 36);
  // A row can be taller than the screen then, and its check stays with the subject.
  const beforeSubject = Math.max(0, (Math.min(60, 17 * fontScale) * 1.2 - 25 * iconScale(fontScale)) / 2);
  const moves = calm ? undefined : move;
  const small = [s.small, { color: air.muted }];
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
  const written = !!when && <Text style={small}>{when}</Text>;
  return <Touch testID={id} accessibilityLabel={label} accessibilityRole={choosing ? 'checkbox' : 'button'} accessibilityState={choosing ? { checked, disabled } : { disabled }}
    {...actions} disabled={disabled} onPress={() => { feedback(); press(); }}>
    <Animated.View style={[rowStyles.row, s.mail, compact && s.compact, { opacity: disabled ? dimmed.opacity : 1 }, moves?.row]}>
      <LayoutAnimationConfig skipEntering>
        {choosing && <Animated.View {...moves?.check} style={[!!initial && { width: diameter, alignItems: 'center' },
          large && { alignSelf: 'flex-start', marginTop: beforeSubject }]}><Check checked={checked} /></Animated.View>}
        {icon}
        {!choosing && !!initial && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[s.initial, { backgroundColor: tint.backgroundColor, width: diameter, height: diameter, borderRadius: diameter / 2 }]}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.25} adjustsFontSizeToFit style={[s.letter, { color: tint.color }]}>
            {String.fromCodePoint(initial).toUpperCase()}
          </Text>
        </View>}
        <View style={[rowStyles.copy, s.copy]}>
          <View style={s.line}>
            <Words beside={beside} numberOfLines={large ? undefined : 2} style={[rowStyles.subject, s.subject, s.grow, { color: air.ink }]}>{subject}</Words>
            {!large && written}
          </View>
          {(!!place || files > 0) && <View style={[s.line, large && s.wrap]}>
            {!!place && <Words beside={beside} numberOfLines={lines} style={[s.recipient, s.shrink, { color: air.dark ? '#ebefff' : '#163361' }]}>{place}</Words>}
            {more > 0 && <Text style={[s.recipient, { color: air.muted }]}>+{more}</Text>}
            {files > 0 && <View style={[s.fact, !large && s.end]}>
              <SymbolView name={{ ios: 'paperclip', android: 'attach_file' }} size={14} tintColor={air.muted} />
              <Text style={small}>{files}</Text>
            </View>}
          </View>}
          {status && <Text testID={id + '-status'} style={[rowStyles.detail, s.strong, { color: air[status.tone] }]}>{breakable(status.text)}</Text>}
          {!!preview && <Text numberOfLines={large ? 3 : 1} style={[s.excerpt, { color: air.muted }]}>{preview}</Text>}
          {facts.length > 0 && <View style={s.fact}>
            {!!goes && <SymbolView name={{ ios: 'clock', android: 'schedule' }} size={14} tintColor={air.body} />}
            <Text numberOfLines={lines} maxFontSizeMultiplier={growth(facts.map(({ text }) => text).join(' '), s.small.fontSize, Math.min(width, PAGE) - beside)} style={[small, s.shrink]}>
              {facts.map(({ text, look }, i) => <Fragment key={i}>{i > 0 && ' · '}<Text style={look}>{text}</Text></Fragment>)}
            </Text>
          </View>}
          {large && written}
        </View>
        {(!choosing || !!initial) && <View style={{ opacity: choosing ? 0 : 1 }}><Chevron /></View>}
      </LayoutAnimationConfig>
    </Animated.View>
  </Touch>;
}

const s = StyleSheet.create({
  mail: { minHeight: 99, gap: 10, paddingHorizontal: 13 },
  compact: { gap: 7, paddingHorizontal: 10 },
  initial: { alignSelf: 'flex-start', marginTop: 4, justifyContent: 'center', alignItems: 'center' },
  letter: { fontSize: 14, fontWeight: '700', includeFontPadding: false },
  copy: { gap: 5 },
  subject: { fontSize: 16, letterSpacing: -.45 },
  recipient: { fontSize: 13, lineHeight: 17 },
  excerpt: { fontSize: 14, lineHeight: 18 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space[8] },
  wrap: { flexWrap: 'wrap' },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  small: { fontSize: 12 },
  strong: { fontWeight: '600' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  end: { marginLeft: 'auto', alignSelf: 'center' },
});
