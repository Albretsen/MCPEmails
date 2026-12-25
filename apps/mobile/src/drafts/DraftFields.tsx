import { useRef } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AddressValue } from '../approval/AddressValue';
import { stackAddresses, labelColumn, fields } from '../approval/addressUtils';
import { Recipients } from '../approval/Recipients';
import { fromRight, reading } from '../approval/Review';
import { panel, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { Field } from '../ui/Field';
import { space } from '../ui/Touch';
import { ErrorText } from '../ui/Air';
import type { DraftProblem } from '../approval/fixture';
import type { Editing, Typed } from './editing.ts';

/**
 * The draft as it reads, where To, Cc, Bcc, the subject and the text are fields.
 * It looks like the email and not like a form. What stays as it is, is plain text.
 */
export function DraftFields({ editing, state, time, locked, domain, problem, people }: {
  /** How far down To is, written here for a scroll to it. */
  people: { current: number };
  /** What is wrong, marked where it is. */
  problem?: DraftProblem;
  editing: Editing; state: Typed; time: string; domain?: string;
  /** While a send or a discard is on its way. */
  locked: boolean;
}) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const { base, next, seed } = state;
  const { signature, quote } = base.edit!;
  const panelTop = useRef(0);
  const peopleTop = useRef(0);
  const measured = () => { people.current = panelTop.current + peopleTop.current; };
  const plain = base.edit!.body === null;
  const leave = () => { void editing.flush(); };
  const prose = [reading.prose, { color: air.ink }, fromRight(next.summary) && { textAlign: 'right', writingDirection: 'rtl' } as const];
  return <View key={seed} style={{ gap: space[16] }} pointerEvents={locked ? 'none' : 'auto'}>
    <View style={reading.heading}>
      <View style={stacked ? { gap: space[8], alignItems: 'flex-start' } : reading.line}>
        <Text style={[reading.author, { color: air.blue }]}>{t('Draft')}</Text>
        <Text testID="draft-status" accessibilityLiveRegion="polite" style={[reading.caption, !stacked && s.grow, { color: state.phase === 'failed' ? air.error : air.muted }]}>
          {state.phase === 'saving' ? t('Saving…') : state.phase === 'failed' ? t('Not saved') : state.phase === 'saved' ? t('Saved') : time}
        </Text>
      </View>
      <Field testID="draft-title" accessibilityLabel={t('Subject')} placeholder={t('Subject')} placeholderTextColor={air.muted} selectionColor={air.blue}
        value={next.title} onChangeText={title => editing.type(now => ({ ...now, title }))} onBlur={leave} editable={!locked}
        style={[s.field, reading.subject, { color: air.ink }]} multiline scrollEnabled={false} submitBehavior="blurAndSubmit" returnKeyType="done"
        autoCapitalize="sentences" autoComplete="off" />
      <ErrorText field message={problem?.field === 'title' ? problem.reason : undefined} />
    </View>
    <View onLayout={({ nativeEvent }) => { panelTop.current = nativeEvent.layout.y; measured(); }} style={[panel, { backgroundColor: air.paper }]}>
      <View style={s.people}>
        <View accessible accessibilityLabel={t('From') + ' ' + next.mailbox} style={[s.from, stacked && { flexDirection: 'column', gap: 4 }]}>
          <Text style={[reading.caption, { color: air.muted, width: stacked ? undefined : labelColumn([t('From'), ...Object.values(fields)], 16, fontScale) + space[8] }]}>{t('From')}</Text>
          {stacked ? <AddressValue value={next.mailbox} style={{ fontSize: 16, color: air.body }} />
            : <Text style={[s.grow, { fontSize: 16, color: air.body }]}>{next.mailbox}</Text>}
        </View>
        <View onLayout={({ nativeEvent }) => { peopleTop.current = nativeEvent.layout.y; measured(); }}>
        <Recipients quiet locked={locked} domain={domain} draft={next} onChange={editing.type} simulation={false} onBlur={leave} problem={problem} />
        </View>
      </View>
      <View style={[s.body, { borderTopColor: air.line }]}>
        {plain ? <Text selectable style={prose}>{base.text}</Text>
          : <Field testID="draft-summary" accessibilityLabel={t('Message')} placeholder={t('Write your message')} placeholderTextColor={air.muted} selectionColor={air.blue}
            value={next.summary} onChangeText={summary => editing.type(now => ({ ...now, summary }))} onBlur={leave} editable={!locked}
            style={[s.field, ...prose, !signature && !quote && { minHeight: 120 }]} multiline scrollEnabled={false} textAlignVertical="top" autoCapitalize="sentences" autoComplete="off" />}
        {problem?.field === 'summary' && <View style={{ marginTop: space[8] }}><ErrorText field message={problem.reason} /></View>}
        {!plain && [signature, quote].map((text, i) => text && <Text key={i} selectable accessibilityLabel={(i ? t('Quoted message') : t('Signature')) + ', ' + text}
          style={[reading.prose, s.kept, { color: air.muted }, fromRight(text) && { textAlign: 'right', writingDirection: 'rtl' }]}>{text}</Text>)}
        {!plain && !!(signature || quote) && <Text style={[s.note, { color: air.muted, borderTopColor: air.line }]}>
          {signature && quote ? t('The signature and the quoted message are sent unchanged.')
            : quote ? t('The quoted message is sent unchanged.') : t('The signature is sent unchanged.')}
        </Text>}
      </View>
    </View>
  </View>;
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  // A field has room around its text that a line of text doesn't have.
  field: { padding: 0, paddingVertical: 0, paddingHorizontal: 0, margin: 0 },
  people: { paddingHorizontal: space[16], paddingVertical: space[8] },
  from: { flexDirection: 'row', alignItems: 'baseline', minHeight: 44, paddingVertical: 10 },
  body: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space[16], paddingVertical: 22 },
  kept: { fontSize: 16, lineHeight: 23, marginTop: space[16] },
  note: { fontSize: 14, marginTop: space[16], paddingTop: space[12], borderTopWidth: StyleSheet.hairlineWidth },
});
