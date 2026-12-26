import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { panel, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { ErrorText } from '../ui/Air';
import { breakable } from '../ui/scale.ts';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import { AddressValue } from './AddressValue';
import { addresses as split, labelColumn, stackAddresses } from './addressUtils';
import type { Draft, DraftProblem } from './fixture';
import { Marked } from './Marked';
import { formatSchedule } from './scheduleUtils';

/** `problem`: what is wrong with the subject. `expires`: how long the request still waits, from expiry(). */
export function DraftHeading({ assistant, time, title, edit, reserveEdit, busy, problem, expires }: {
  problem?: string; expires?: { text: string; soon: boolean };
  assistant: string; time?: string; title?: string; edit?: () => void; reserveEdit?: boolean; busy?: boolean;
}) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  return <View style={s.heading}>
    <View style={stacked ? s.stack : s.line}>
      <Text style={[s.author, { color: air.blue }]}>{assistant}</Text>
      {time ? <Text style={[s.caption, !stacked && s.grow, { color: air.muted }]}>
        {time}{expires && <Text testID="request-expiry" style={expires.soon && { color: air.amber }}>{' · ' + expires.text}</Text>}
      </Text>
        : <View style={{ width: '44%', height: 14, borderRadius: 7, backgroundColor: air.line }} />}
      {(edit || reserveEdit) && <Touch testID={edit ? 'edit-draft' : undefined} accessibilityRole="button" accessibilityLabel={t('Edit draft')}
        disabled={!edit || busy} accessibilityElementsHidden={!edit} importantForAccessibility={edit ? 'auto' : 'no-hide-descendants'}
        style={[s.edit, busy && { opacity: 0.45 }, !edit && !busy && { opacity: 0 }]} onPress={edit}>
        <SymbolView name={{ ios: 'pencil', android: 'edit' }} size={17} tintColor={air.blue} />
        <Text style={[s.label, { color: air.blue }]}>{t('Edit')}</Text>
      </Touch>}
    </View>
    {title ? <Text selectable accessibilityRole="header" style={[s.subject, { color: air.ink }]}>{title}</Text>
      : problem ? null : <View style={{ width: '72%', height: 26, marginVertical: 4, borderRadius: 10, backgroundColor: air.line }} />}
    <ErrorText field message={problem} />
  </View>;
}

/** Arabic or Hebrew text starts from the right, whatever language the app is in. */
export const fromRight = (text: string) => /^[^A-Za-z\u00c0-\u058f\u1100-\ufb1c]*[\u0590-\u08ff\ufb1d-\ufefc]/.test(text)
  && { textAlign: 'right', writingDirection: 'rtl' } as const;

/** Under a text that can be changed: what goes out with it as it is. */
export const unchanged = ({ signature, quote }: { signature?: string | null; quote?: string | null }) =>
  signature && quote ? t('The signature and the quoted message are sent unchanged.')
    : quote ? t('The quoted message is sent unchanged.') : signature ? t('The signature is sent unchanged.') : undefined;

/** Shared by the authenticated read-only preview and the full review. Only the review supplies `open`.
 * `notice`: said by the app in place of the text, so it doesn’t look like the email.
 * `problem`: what is wrong, marked where it is. The subject's belongs to DraftHeading. */
export function DraftCard({ draft, open, notice, problem }: {
  notice?: string; draft: Draft; open?: (name: string) => void; problem?: DraftProblem | null;
}) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const wrong = problem?.address?.toLowerCase();
  const holds = (value: string) => !!wrong && split(value).some(address => address.toLowerCase() === wrong);
  const field = problem?.field ?? (['recipient', 'cc', 'bcc'] as const).find(key => holds(draft[key]));
  const addresses: [label: string, value: string, key?: DraftProblem['field']][] = [
    [t('From'), draft.mailbox], [t('To'), draft.recipient, 'recipient'], [t('Cc'), draft.cc, 'cc'], [t('Bcc'), draft.bcc, 'bcc']];
  if (draft.scheduled) addresses.push([t('Send'), formatSchedule(draft.scheduled), 'scheduled']);
  const column = labelColumn(addresses.map(([label]) => label), 15, fontScale);

  return <View style={[panel, { backgroundColor: air.paper }]}>
    <View style={s.addresses}>
      {addresses.map(([label, address, key]) => {
        const reason = key && key === field ? problem?.reason : undefined;
        return <View key={label} style={{ gap: 6 }}>
        <View accessible accessibilityLabel={label + ' ' + (address || t('None'))} style={stacked ? { gap: 4 } : s.address}>
          <Text style={[s.caption, { color: air.muted, width: stacked ? undefined : column }]}>{label}</Text>
          {reason && wrong && holds(address) ? <View style={!stacked && s.grow}><Marked stacked={stacked} value={address} wrong={wrong} /></View> : stacked && address
            ? <AddressValue value={address} style={[s.addressText, { color: air.ink }]} />
            : <Text style={[s.addressText, !stacked && s.grow, { color: reason && !wrong ? air.error : address ? air.ink : air.muted }]}>{breakable(address) || t('None')}</Text>}
        </View>
        <ErrorText field message={reason} said={problem?.said} />
        </View>;
      })}
    </View>
    <View style={[s.body, { borderTopColor: air.line }]}>
      {notice ? <Text style={[s.caption, { color: air.muted, textAlign: 'center' }]}>{notice}</Text>
        : <Text selectable style={[s.prose, { color: air.ink }, fromRight(draft.summary)]}>{draft.summary}</Text>}
      <ErrorText field message={field === 'summary' ? problem?.reason : undefined} />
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
  page: { paddingHorizontal: space[20], paddingTop: space[8], paddingBottom: space[24], width: '100%', maxWidth: 600, alignSelf: 'center', gap: space[16] },
  heading: { paddingHorizontal: space[4], gap: space[2] },
  // As high as with Edit, so the title stays where it is without it.
  line: { flexDirection: 'row', alignItems: 'center', gap: space[12], minHeight: 44 },
  // With large text, one below the other. It starts as far down as the words in that line, below the edge of the bar (ui/Header.tsx).
  stack: { alignItems: 'flex-start', gap: space[8], paddingTop: space[12] },
  edit: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: space[4] },
  // An automation can have a long name. The time beside it keeps its room.
  author: { flexShrink: 1, maxWidth: '50%', fontSize: 15, fontWeight: '600' },
  caption: { fontSize: 15 },
  subject: { fontSize: 29, letterSpacing: -.85, fontWeight: '700' },
  addresses: { padding: space[16], gap: space[12] },
  address: { flexDirection: 'row', alignItems: 'baseline', gap: space[12] },
  addressText: { fontSize: 16 },
  body: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space[16], paddingVertical: 22 },
  prose: { fontSize: 18, lineHeight: 27 },
  label: { fontSize: 16, fontWeight: '500' },
  row: { flexDirection: 'row', gap: space[12], alignItems: 'center', minHeight: 56, paddingHorizontal: space[16], paddingVertical: space[12] },
});

export const reviewPage = s.page;
/** The look of a draft that is read, also for one whose text can be changed in place. */
export const reading = { heading: s.heading, line: s.line, stack: s.stack, author: s.author, caption: s.caption, subject: s.subject, prose: s.prose, label: s.label, row: s.row };
