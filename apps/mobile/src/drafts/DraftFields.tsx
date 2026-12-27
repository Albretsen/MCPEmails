import { useSlowSave } from '../ui/useSlowSave';
import { type ReactNode, useRef } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AddressValue } from '../approval/AddressValue';
import { stackAddresses, labelColumn, fields } from '../approval/addressUtils';
import { Recipients } from '../approval/Recipients';
import { reading, unchanged } from '../approval/DraftCard';
import { panel, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { aboveTitle, titleGrows } from '../settings/Rows';
import type { LoadFormatted } from '../message/formatted.ts';
import { MessageBody } from '../message/MessageBody';
import { fromRight, MessageText } from '../message/MessageText';
import { Field } from '../ui/Field';
import { breakable } from '../ui/scale.ts';
import { space } from '../ui/Touch';
import { ErrorText } from '../ui/Air';
import { Sentence } from '../ui/Words';
import type { Draft, DraftProblem } from '../approval/fixture';
import { statusOf, typingKey, type Editing, type Typed } from './editing.ts';

/**
 * The draft as it reads, where To, Cc, Bcc, the subject and the text are fields.
 * It looks like the email and not like a form. What stays as it is, is plain text.
 */
type Layout = {
  people: { current: number };
  onCovered: (y: number) => void;
  problem?: DraftProblem;
  look?: LoadFormatted;
  note?: ReactNode;
  files?: ReactNode;
  domain?: string;
  locked: boolean;
};

export function DraftFields({ editing, state, time, ...layout }: Layout & {
  editing: Editing; state: Typed; time: string;
}) {
  const { base, next, seed } = state;
  const { signature, quote, body } = base.edit!;
  const slow = useSlowSave(state.phase === 'saving' || state.retry);
  const status = statusOf(state) === 'failed' || state.offline ? 'failed' : slow ? 'saving' : undefined;
  return <EmailFields key={seed} {...layout} next={next} form={typingKey(base)} status={status} time={time}
    signature={signature} quote={quote} readOnlyBody={body === null ? base.text ?? '' : undefined} version={base.version}
    change={editing.type} leave={() => { void editing.flush(); }} />;
}

/** The same fields for drafts and requests. Either can have parts that must stay as received. */
export function EmailFields({ next, form, status, time, heading, signature, quote, readOnlyBody, version, fixed, simulation, rich, changeSender,
  change, leave, locked, domain, problem, people, onCovered, look, note, files }: Layout & {
  next: Draft; form: string; status?: ReturnType<typeof statusOf>; time: string;
  heading?: ReactNode; signature?: string | null; quote?: string | null; readOnlyBody?: string; version?: string;
  fixed?: string[]; simulation?: boolean; rich?: boolean; changeSender?: () => void; change: (update: (draft: Draft) => Draft) => void; leave: () => void;
}) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const panelTop = useRef(0);
  const peopleTop = useRef(0);
  const measured = () => { people.current = panelTop.current + peopleTop.current; };
  const prose = [reading.prose, { color: air.ink }, fromRight(next.summary)];
  const body = <>
        <Field testID="draft-summary" accessibilityLabel={t('Message')} accessibilityHint={locked ? undefined : t('Edit email')} placeholder={t('Write your message')} placeholderTextColor={air.muted} selectionColor={air.blue}
            value={next.summary} onChangeText={summary => change(now => ({ ...now, summary }))} onBlur={leave} editable={!locked}
            style={[s.field, ...prose, !signature && !quote && { minHeight: 120 }]} multiline scrollEnabled={false} textAlignVertical="top" autoCapitalize="sentences" autoComplete="off" />
        {problem?.field === 'summary' && <View style={{ marginTop: space[8] }}><ErrorText field message={problem.reason} /></View>}
        {[signature, quote].map((text, i) => text && <View key={i} style={s.kept}>
          <MessageText text={text} label={i ? t('Quoted message') : t('Signature')} size={16} line={23} color={air.muted} />
        </View>)}
        {!!(signature || quote) && <Sentence style={[s.note, { color: air.muted, borderTopColor: air.line }]}>
          {unchanged({ signature, quote })!}
        </Sentence>}
  </>;
  return <View style={{ gap: space[16] }} pointerEvents={locked ? 'none' : 'auto'}>
    <View style={reading.heading}>
      {heading ?? <View style={stacked ? reading.stack : reading.line}>
        <Text testID="draft-status" accessibilityLiveRegion="polite" maxFontSizeMultiplier={aboveTitle} style={[reading.caption, { color: status === 'failed' ? air.error : air.muted }]}>
          {status === 'saving' ? t('Saving…') : status === 'failed' ? t('Not saved') : status ? t('Saved') : time}
        </Text>
      </View>}
      <Field testID="draft-title" accessibilityLabel={t('Subject')} placeholder={t('Subject')} placeholderTextColor={air.muted} selectionColor={air.blue}
        value={next.title} onChangeText={title => change(now => ({ ...now, title }))} onBlur={leave} editable={!locked && !fixed?.includes('subject')}
        style={[s.field, reading.subject, { color: air.ink }]} multiline scrollEnabled={false} submitBehavior="blurAndSubmit" returnKeyType="done"
        maxFontSizeMultiplier={titleGrows} autoCapitalize="sentences" autoComplete="off" />
      <ErrorText field message={problem?.field === 'title' ? problem.reason : undefined} />
    </View>
    {note}
    <View onLayout={({ nativeEvent }) => { panelTop.current = nativeEvent.layout.y; measured(); }} style={[panel, { backgroundColor: air.paper }]}>
      <View style={s.people}>
        <Pressable accessible accessibilityRole={changeSender ? 'button' : 'text'} disabled={!changeSender || locked} onPress={changeSender} accessibilityLabel={t('From') + ' ' + next.mailbox} style={[s.from, stacked && { flexDirection: 'column', gap: 4 }]}>
          <Text style={[reading.caption, { color: air.muted, width: stacked ? undefined : labelColumn([t('From'), ...Object.values(fields)], 16, fontScale) + space[8] }]}>{t('From')}</Text>
          {stacked ? <AddressValue value={next.mailbox} style={{ fontSize: 16, color: air.body }} />
            : <Text style={[s.grow, { fontSize: 16, color: air.body }]}>{breakable(next.mailbox)}</Text>}
        </Pressable>
        <View onLayout={({ nativeEvent }) => { peopleTop.current = nativeEvent.layout.y; measured(); }}>
        <Recipients form={form} quiet fixedTo={fixed?.includes('to')} locked={locked} domain={domain} draft={next} onChange={change} simulation={!!simulation} onBlur={leave} onCovered={onCovered} problem={problem} />
        </View>
      </View>
      <View style={[s.body, { borderTopColor: air.line }]}>
        {readOnlyBody !== undefined ? <MessageBody text={readOnlyBody} formatted={look} version={version} />
          : rich ? <MessageBody text={next.summary} formatted={look ?? true} version={version} editor={body} /> : body}
      </View>
      {files}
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
