import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { feedback, panel, useAttention } from '../attention/theme';
import { FileRows } from '../files/FileRows';
import { type FileItem, listed } from '../files/loader.ts';
import { t } from '../i18n/index.ts';
import { aboveTitle, PageTitle, pageTitle } from '../settings/Rows';
import type { LoadFormatted } from '../message/formatted.ts';
import { MessageBody } from '../message/MessageBody';
import { showAlert } from '../ui/alert';
import { ErrorText } from '../ui/Air';
import { PAGE } from '../ui/bars.ts';
import { SymbolView } from '../ui/Symbol';
import { dimmed, Touch, space } from '../ui/Touch';
import { addresses as split, labelColumn, stackAddresses } from './addressUtils';
import type { Draft, DraftProblem } from './fixture';
import type { NoEdit } from './noEdit.ts';
import { People } from './PeopleRow';
import { formatSchedule } from './scheduleUtils';

/** `problem`: what is wrong with the subject. `expires`: how long the request still waits, from expiry().
 * `noEdit`: why it can't be edited, said by a tap where Edit would be. True: not known yet. */
export function DraftHeading({ assistant, time, title, edit, reserveEdit, busy, problem, expires, noEdit }: {
  problem?: string; expires?: { text: string; soon: boolean }; noEdit?: NoEdit | true;
  /** Who asks. An older server doesn’t say. */
  assistant?: string; time?: string; title?: string; edit?: () => void; reserveEdit?: boolean; busy?: boolean;
}) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const late = expires && { color: expires.soon ? air.amber : air.muted };
  return <View style={s.heading}>
    <View style={stacked ? s.stack : s.line}>
      {/* How long it waits has a line of its own, so it is never broken by the time beside it. With large text it goes on behind it. */}
      <View style={stacked ? s.under : s.grow}>
        <View style={stacked ? s.under : s.who}>
          {!!assistant && <Text maxFontSizeMultiplier={aboveTitle} style={[s.author, !stacked && s.most, { color: air.blue }]}>{assistant}</Text>}
          {time ? <Text maxFontSizeMultiplier={aboveTitle} style={[s.caption, !stacked && s.grow, { color: air.muted }]}>
            {time}{stacked && expires && <Text testID="request-expiry" style={late}>{' · ' + expires.text}</Text>}
          </Text>
            : <View style={{ width: '44%', height: 14, borderRadius: 7, backgroundColor: air.line }} />}
        </View>
        {!stacked && !!time && expires && <Text testID="request-expiry" style={[s.caption, late]}>{expires.text}</Text>}
      </View>
      {(edit || reserveEdit) && <Touch testID={edit ? 'edit-draft' : undefined} accessibilityRole="button" accessibilityLabel={t('Edit email')}
        disabled={!edit || busy} accessibilityElementsHidden={!edit} importantForAccessibility={edit ? 'auto' : 'no-hide-descendants'}
        style={[s.edit, busy && dimmed, !edit && !busy && { opacity: 0 }]} onPress={edit}>
        <SymbolView name={{ ios: 'pencil', android: 'edit' }} size={17} tintColor={air.blue} />
        <Text maxFontSizeMultiplier={aboveTitle} style={[s.label, { color: air.blue }]}>{t('Edit')}</Text>
      </Touch>}
      {!edit && noEdit && <Touch testID="no-edit" accessibilityRole="button" accessibilityLabel={t('This email can’t be edited')} accessibilityHint={t('Says why')}
        disabled={noEdit === true} onPress={noEdit === true ? undefined : () => explain(noEdit)} style={s.edit}>
        <SymbolView name={{ ios: 'pencil.slash', android: 'edit_off' }} size={17} tintColor={air.muted} />
        <Text maxFontSizeMultiplier={aboveTitle} style={[s.label, { color: air.muted }]}>{t('Edit')}</Text>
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

/** Shared by the authenticated read-only preview and the full review. Only the files of the review can be opened.
 * `changed`: a file says that the email isn't the one on screen any more.
 * `notice`: said by the app in place of the text, so it doesn’t look like the email.
 * `formatted`: how the email looks, see message/MessageBody.tsx.
 * `problem`: what is wrong, marked where it is. The subject's belongs to DraftHeading. */
export function DraftCard({ draft, files = listed(draft.attachments.map(name => ({ name }))), changed, notice, problem, formatted }: {
  notice?: string; draft: Pick<Draft, 'mailbox' | 'recipient' | 'cc' | 'bcc' | 'scheduled' | 'summary' | 'attachments'>;
  files?: FileItem[]; changed?: () => void; problem?: DraftProblem | null; formatted?: LoadFormatted | true;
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
    <View style={[s.addresses, stacked && { gap: space[12] }]}>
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
    <CardFiles files={files} changed={changed} />
  </View>;
}

/** The files of an email are the last part of its card, also where its text can be changed in place. */
export function CardFiles({ files, changed }: { files: FileItem[]; changed?: () => void }) {
  const air = useAttention();
  return !!files.length && <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: air.line }}>
    <FileRows id="attachment" files={files} changed={changed} />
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
  under: { alignSelf: 'stretch', alignItems: 'flex-start', gap: space[8] },
  edit: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: space[4] },
  // An automation can have a long name. The time beside it keeps its room.
  author: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  most: { maxWidth: '60%' },
  who: { flexDirection: 'row', gap: space[12] },
  caption: { fontSize: 15 },
  addresses: { paddingHorizontal: space[16], paddingVertical: space[8] },
  address: { flexDirection: 'row', alignItems: 'baseline', gap: space[12] },
  // As high as an address (PeopleRow.tsx).
  send: { minHeight: 36, paddingVertical: space[8] },
  addressText: { fontSize: 16 },
  body: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space[16], paddingVertical: 22 },
  prose: { fontSize: 18, lineHeight: 27 },
  label: { fontSize: 16, fontWeight: '500' },
  row: { flexDirection: 'row', gap: space[12], alignItems: 'center', minHeight: 56, paddingHorizontal: space[16], paddingVertical: space[12] },
});

export const reviewPage = s.page;
/** The look of a draft that is read, also for one whose text can be changed in place. */
export const reading = { heading: s.heading, line: s.line, stack: s.stack, caption: s.caption, subject: pageTitle, prose: s.prose, label: s.label, row: s.row };
