import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { panel, useAttention } from '../attention/theme';
import { moment } from '../i18n/dates.ts';
import { aboveTitle } from '../settings/Rows';
import { rowStyles } from '../ui/JoinedCard';
import type { MailStatus } from '../ui/MailRow';
import { SymbolView, type SymbolViewProps } from '../ui/Symbol';
import { Words } from '../ui/Words';
import type { State, Step } from './timeline.ts';

/** The one of the button that leads there, wherever there is one. */
const icons: Record<Step['state'], SymbolViewProps['name']> = {
  asked: { ios: 'envelope', android: 'mail' },
  again: { ios: 'arrow.clockwise', android: 'refresh' },
  approved: { ios: 'checkmark.circle', android: 'check_circle' },
  rejected: { ios: 'xmark.circle', android: 'cancel' },
  expired: { ios: 'hourglass', android: 'hourglass_empty' },
  scheduled: { ios: 'clock', android: 'schedule' },
  sending: { ios: 'arrow.up.circle', android: 'arrow_circle_up' },
  sent: { ios: 'paperplane.fill', android: 'send' },
  failed: { ios: 'exclamationmark.triangle.fill', android: 'warning' },
  unconfirmed: { ios: 'questionmark.circle', android: 'help' },
  cancelled: { ios: 'calendar.badge.minus', android: 'event_busy' },
};

/** Where an email is now, above its subject. */
export function StateLine({ status }: { status: MailStatus & { state: State } }) {
  const color = useAttention()[status.tone];
  const { fontScale } = useWindowDimensions();
  return <View style={s.state}>
    <View style={[s.beside, { minHeight: s.now.lineHeight * Math.min(aboveTitle, fontScale) }]}>
      <SymbolView name={icons[status.state]} size={18} tintColor={color} />
    </View>
    <Words beside={75} most={aboveTitle} accessibilityLiveRegion="polite" style={[s.now, { color }]}>{status.text}</Words>
  </View>;
}

/** What happened to an email, one line for each thing, down to where it is now. Only that one has a color. */
export function StorySteps({ steps, tone, now }: { steps: Step[]; tone: MailStatus['tone']; now: Date }) {
  const air = useAttention();
  return <View style={[panel, s.steps, { backgroundColor: air.paper }]}>
    {steps.map(({ state, text, at }, index) => {
      const last = index === steps.length - 1;
      return <View key={index} accessible style={s.step}>
        <View style={s.rail}>
          <SymbolView name={icons[state]} size={22} tintColor={last ? air[tone] : air.muted} />
          {!last && <View style={[s.thread, { backgroundColor: air.line }]} />}
        </View>
        <View style={[s.copy, !last && s.apart]}>
          <Words beside={119} style={[rowStyles.name, { color: air.ink }]}>{text}</Words>
          {at && <Words beside={119} style={[rowStyles.detail, { color: air.muted }]}>{moment(at, now)}</Words>}
        </View>
      </View>;
    })}
  </View>;
}

const s = StyleSheet.create({
  state: { flexDirection: 'row', gap: 6 },
  // As high as one line of the words, so the icon is beside the first of them.
  beside: { justifyContent: 'center' },
  now: { fontSize: 15, lineHeight: 20, fontWeight: '600', flexShrink: 1 },
  steps: { paddingHorizontal: 16, paddingVertical: 14 },
  step: { flexDirection: 'row', gap: 12 },
  rail: { minWidth: 28, alignItems: 'center' },
  thread: { flex: 1, width: 2, borderRadius: 1, marginVertical: 4 },
  copy: { flex: 1, gap: 2 },
  apart: { paddingBottom: 18 },
});
