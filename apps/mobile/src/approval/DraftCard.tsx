import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { feedback, panel, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { PageTitle, pageTitle } from '../settings/Rows';
import type { LoadFormatted } from '../message/formatted.ts';
import { MessageBody } from '../message/MessageBody';
import { showAlert } from '../ui/alert';
import { ErrorText } from '../ui/Air';
import { PAGE } from '../ui/bars.ts';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import { addresses as split, labelColumn, stackAddresses } from './addressUtils';
import type { Draft, DraftProblem } from './fixture';
import type { NoEdit } from './noEdit.ts';
import { People } from './People';
import { formatSchedule } from './scheduleUtils';

/** `problem`: what is wrong with the subject. `noEdit`: why it can't be edited, said by a tap where Edit would be. True: not known yet. */
export function DraftHeading({ assistant, time, title, edit, reserveEdit, busy, problem, noEdit }: {
  problem?: string; noEdit?: NoEdit | true;
  assistant: string; time?: string; title?: string; edit?: () => void; reserveEdit?: boolean; busy?: boolean;
}) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  return <View style={s.heading}>
    <View style={stacked ? s.stack : s.line}>
      <Text style={[s.author, { color: air.blue }]}>{assistant}</Text>
      {time ? <Text style={[s.caption, !stacked && s.grow, { color: air.muted }]}>{time}</Text>
        : <View style={{ width: '44%', height: 14, borderRadius: 7, backgroundColor: air.line }} />}
      {(edit || reserveEdit) && <Touch testID={edit ? 'edit-draft' : undefined} accessibilityRole="button" accessibilityLabel={t('Edit draft')}
        disabled={!edit || busy} accessibilityElementsHidden={!edit} importantForAccessibility={edit ? 'auto' : 'no-hide-descendants'}
        style={[s.edit, busy && { opacity: 0.45 }, !edit && !busy && { opacity: 0 }]} onPress={edit}>
        <SymbolView name={{ ios: 'pencil', android: 'edit' }} size={17} tintColor={air.blue} />
        <Text style={[s.label, { color: air.blue }]}>{t('Edit')}</Text>
      </Touch>}
      {!edit && noEdit && <Touch testID="no-edit" accessibilityRole="button" accessibilityLabel={t('This email can’t be edited')} accessibilityHint={t('Says why')}
        disabled={noEdit === true} onPress={noEdit === true ? undefined : () => explain(noEdit)} style={s.edit}>
        <SymbolView name={{ ios: 'pencil.slash', android: 'edit_off' }} size={17} tintColor={air.muted} />
        <Text style={[s.label, { color: air.muted }]}>{t('Edit')}</Text>
      </Touch>}
    </View>
    {title ? <PageTitle selectable title={title} />
      : problem ? null : <View style={{ width: '72%', height: 26, marginVertical: 4, borderRadius: 10, backgroundColor: air.line }} />}
    <ErrorText field message={problem} />
  </View>;
}

function explain({ why, inbox }: NoEdit) {
  feedback();
  showAlert(t('This email can’t be edited'), why, inbox && [{ text: t('Open inbox settings'), onPress: inbox }, { text: t('Cancel'), style: 'cancel' }]);
}

/** Under a text that can be changed: what goes out with it as it is. */
export const unchanged = ({ signature, quote }: { signature?: string | null; quote?: string | null }) =>
  signature && quote ? t('The signature and the quoted message are sent unchanged.')
    : quote ? t('The quoted message is sent unchanged.') : signature ? t('The signature is sent unchanged.') : undefined;

/** Shared by the authenticated read-only preview and the full review. Only the review supplies `open`.
 * `notice`: said by the app in place of the text, so it doesn’t look like the email.
 * `formatted`: how the email looks, see message/MessageBody.tsx.
 * `problem`: what is wrong, marked where it is. The subject's belongs to DraftHeading. */
export function DraftCard({ draft, open, notice, problem, formatted }: {
  notice?: string; draft: Draft; open?: (name: string) => void; problem?: DraftProblem | null; formatted?: LoadFormatted | true;
}) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const wrong = problem?.address?.toLowerCase();
  const holds = (value: string) => !!wrong && split(value).some(address => address.toLowerCase() === wrong);
  const field = problem?.field ?? (['recipient', 'cc', 'bcc'] as const).find(key => holds(draft[key]));
  const wrongIn = (key: DraftProblem['field']) => <ErrorText field message={key && key === field ? problem?.reason : undefined} said={problem?.said} />;
  // An empty one has no row, unless it is the problem.
  const people = ([[t('From'), draft.mailbox], [t('To'), draft.recipient, 'recipient'], [t('Cc'), draft.cc, 'cc'], [t('Bcc'), draft.bcc, 'bcc']] as const)
    .filter(([, value, key]) => split(value).length || (key && key === field));
  const send = draft.scheduled && formatSchedule(draft.scheduled);
  const column = stacked ? undefined : labelColumn([...people.map(([label]) => label), ...(send ? [t('Send')] : [])], 15, fontScale);

  return <View style={[panel, { backgroundColor: air.paper }]}>
    <View style={s.addresses}>
      {people.map(([label, value, key]) => <View key={label}>
        <People label={label} value={value} column={column} wrong={key && key === field ? wrong : undefined} red={!!key && key === field && !wrong} />
        {wrongIn(key)}
      </View>)}
      {send && <View>
        <View accessible accessibilityLabel={t('Send') + ' ' + send} style={[s.send, !stacked && s.address]}>
          <Text style={[s.caption, { color: air.muted, width: column }]}>{t('Send')}</Text>
          <Text style={[s.addressText, !stacked && s.grow, { color: field === 'scheduled' ? air.error : air.ink }]}>{send}</Text>
        </View>
        {wrongIn('scheduled')}
      </View>}
    </View>
    <View style={[s.body, { borderTopColor: air.line }]}>
      {notice ? <Text style={[s.caption, { color: air.muted, textAlign: 'center' }]}>{notice}</Text>
        : <MessageBody text={draft.summary} formatted={formatted} />}
      {wrongIn('summary')}
    </View>
    {draft.attachments.map((name, index) => (
      <Touch key={name} disabled={!open} testID={open ? 'attachment-' + index : undefined} accessibilityRole="button"
        accessibilityLabel={t('View attachment,') + ' ' + name} onPress={open ? () => open(name) : undefined}
        style={[s.row, { opacity: open ? 1 : 0.45, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: air.line }]}>
        <SymbolView name={{ ios: 'paperclip', android: 'attach_file' }} size={20} tintColor={air.blue} />
        <Text style={[s.label, s.grow, { color: air.blue }]}>{name}</Text>
        <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={14} tintColor={air.muted} />
      </Touch>
    ))}
  </View>;
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  page: { paddingHorizontal: space[20], paddingTop: space[8], paddingBottom: space[24], width: '100%', maxWidth: PAGE, alignSelf: 'center', gap: space[16] },
  heading: { paddingHorizontal: space[4], gap: space[2] },
  // As high as with Edit, so the title stays where it is without it.
  line: { flexDirection: 'row', alignItems: 'center', gap: space[12], minHeight: 44 },
  // With large text, one below the other. It starts as far down as the words in that line, below the edge of the bar (ui/Header.tsx).
  stack: { alignItems: 'flex-start', gap: space[8], paddingTop: space[12] },
  edit: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: space[4] },
  author: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  caption: { fontSize: 15 },
  addresses: { paddingHorizontal: space[16], paddingVertical: space[8] },
  address: { flexDirection: 'row', alignItems: 'baseline', gap: space[12] },
  // As high as an address (People.tsx).
  send: { minHeight: 36, paddingVertical: space[8] },
  addressText: { fontSize: 16 },
  body: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space[16], paddingVertical: 22 },
  prose: { fontSize: 18, lineHeight: 27 },
  label: { fontSize: 16, fontWeight: '500' },
  row: { flexDirection: 'row', gap: space[12], alignItems: 'center', minHeight: 56, paddingHorizontal: space[16], paddingVertical: space[12] },
});

export const reviewPage = s.page;
/** The look of a draft that is read, also for one whose text can be changed in place. */
export const reading = { heading: s.heading, line: s.line, stack: s.stack, author: s.author, caption: s.caption, subject: pageTitle, prose: s.prose, label: s.label, row: s.row };
