import { type ReactNode, useRef } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AddressValue } from '../approval/AddressValue';
import { stackAddresses, labelColumn, fields } from '../approval/addressUtils';
import { Recipients } from '../approval/Recipients';
import { reading, unchanged } from '../approval/DraftCard';
import { panel, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { titleGrows } from '../settings/Rows';
import type { LoadFormatted } from '../message/formatted.ts';
import { MessageBody } from '../message/MessageBody';
import { fromRight, MessageText } from '../message/MessageText';
import { Field } from '../ui/Field';
import { breakable } from '../ui/scale.ts';
import { space } from '../ui/Touch';
import { ErrorText } from '../ui/Air';
import type { DraftProblem } from '../approval/fixture';
import { typingKey, type Editing, type Typed } from './editing.ts';

/**
 * The draft as it reads, where To, Cc, Bcc, the subject and the text are fields.
 * It looks like the email and not like a form. What stays as it is, is plain text.
 */
export function DraftFields({ editing, state, time, locked, domain, problem, people, onCovered, look, note }: {
  /** How far down To is, written here for a scroll to it. */
  people: { current: number };
  /** The keyboard lies over the people to choose from. They fit on the screen from `y` on, counted from To. */
  onCovered: (y: number) => void;
  /** What is wrong, marked where it is. */
  problem?: DraftProblem;
  /** How the text looks. It has formatting, so it can't be changed here. */
  look?: LoadFormatted;
  editing: Editing; state: Typed; time: string; domain?: string;
  /** Said under the subject. */
  note?: ReactNode;
  /** While Face ID asks, or the draft is read again. */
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
  const prose = [reading.prose, { color: air.ink }, fromRight(next.summary)];
  // One that can't leave the phone yet is tried again until it's there. Nobody has to know.
  const saving = state.phase === 'saving' || state.retry;
  const failed = state.phase === 'failed' && !saving;
  return <View key={seed} style={{ gap: space[16] }} pointerEvents={locked ? 'none' : 'auto'}>
    <View style={reading.heading}>
      <View style={stacked ? reading.stack : reading.line}>
        <Text style={[reading.author, { color: air.blue }]}>{t('Draft')}</Text>
        <Text testID="draft-status" accessibilityLiveRegion="polite" style={[reading.caption, !stacked && s.grow, { color: failed ? air.error : air.muted }]}>
          {saving ? t('Saving…') : failed ? t('Not saved') : state.phase === 'saved' ? t('Saved') : time}
        </Text>
      </View>
      <Field testID="draft-title" accessibilityLabel={t('Subject')} placeholder={t('Subject')} placeholderTextColor={air.muted} selectionColor={air.blue}
        value={next.title} onChangeText={title => editing.type(now => ({ ...now, title }))} onBlur={leave} editable={!locked}
        style={[s.field, reading.subject, { color: air.ink }]} multiline scrollEnabled={false} submitBehavior="blurAndSubmit" returnKeyType="done"
        maxFontSizeMultiplier={titleGrows} autoCapitalize="sentences" autoComplete="off" />
      <ErrorText field message={problem?.field === 'title' ? problem.reason : undefined} />
    </View>
    {note}
    <View onLayout={({ nativeEvent }) => { panelTop.current = nativeEvent.layout.y; measured(); }} style={[panel, { backgroundColor: air.paper }]}>
      <View style={s.people}>
        <View accessible accessibilityLabel={t('From') + ' ' + next.mailbox} style={[s.from, stacked && { flexDirection: 'column', gap: 4 }]}>
          <Text style={[reading.caption, { color: air.muted, width: stacked ? undefined : labelColumn([t('From'), ...Object.values(fields)], 16, fontScale) + space[8] }]}>{t('From')}</Text>
          {stacked ? <AddressValue value={next.mailbox} style={{ fontSize: 16, color: air.body }} />
            : <Text style={[s.grow, { fontSize: 16, color: air.body }]}>{breakable(next.mailbox)}</Text>}
        </View>
        <View onLayout={({ nativeEvent }) => { peopleTop.current = nativeEvent.layout.y; measured(); }}>
        <Recipients form={typingKey(base)} quiet locked={locked} domain={domain} draft={next} onChange={editing.type} simulation={false} onBlur={leave} onCovered={onCovered} problem={problem} />
        </View>
      </View>
      <View style={[s.body, { borderTopColor: air.line }]}>
        {plain ? <MessageBody text={base.text ?? ''} formatted={look} version={base.version} />
          : <Field testID="draft-summary" accessibilityLabel={t('Message')} placeholder={t('Write your message')} placeholderTextColor={air.muted} selectionColor={air.blue}
            value={next.summary} onChangeText={summary => editing.type(now => ({ ...now, summary }))} onBlur={leave} editable={!locked}
            style={[s.field, ...prose, !signature && !quote && { minHeight: 120 }]} multiline scrollEnabled={false} textAlignVertical="top" autoCapitalize="sentences" autoComplete="off" />}
        {problem?.field === 'summary' && <View style={{ marginTop: space[8] }}><ErrorText field message={problem.reason} /></View>}
        {!plain && [signature, quote].map((text, i) => text && <View key={i} style={s.kept}>
          <MessageText text={text} label={i ? t('Quoted message') : t('Signature')} size={16} line={23} color={air.muted} />
        </View>)}
        {!plain && !!(signature || quote) && <Text style={[s.note, { color: air.muted, borderTopColor: air.line }]}>
          {unchanged(base.edit!)}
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
  kept: { marginTop: space[16] },
  note: { fontSize: 14, marginTop: space[16], paddingTop: space[12], borderTopWidth: StyleSheet.hairlineWidth },
});
