import { AddressValue } from './AddressValue';
import { stackAddresses } from './addressUtils';
import { DecisionPrompt } from './DecisionPrompt';
import { decisionProtection } from './decisionProtection';
import type { EditAttachment } from './attachmentProtocol';
import { Touch, space } from '../ui/Touch';
import { useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { type ReactNode, useLayoutEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AttentionItem } from '../attention/model';
import { feedback, panel, useAttention } from '../attention/theme';
import { ErrorText } from '../ui/Air';
import { contextFor, draftFor, validateDraft, type Draft } from './fixture';
import { formatSchedule } from './scheduleUtils';
import { showFile } from './Files';
import { useLocalFiles, type RemoteFiles } from './localFiles';
import { Attachment, EditDraft } from './Sheets';
import { useVerification } from './useVerification';

type Decision = 'approved' | 'rejected';
type Live = {
  draft: Draft;
  verifyDecisions: boolean;
  fromNotification: boolean;
  edited: boolean;
  revalidating: boolean;
  saving: boolean;
  stale: boolean;
  noDelivery: boolean;
  readOnly?: boolean;
  editable: boolean;
  remote?: RemoteFiles;
  recipientDomain?: string;
  save: (next: Draft, files?: EditAttachment[]) => Promise<boolean>;
};
type Props = {
  live?: Live;
  item: AttentionItem | (Pick<AttentionItem, 'id' | 'revision' | 'time'> & { assistant: string });
  choice?: 'APPROVE' | 'REJECT';
  simulation: boolean;
  onDecision: (decision: Decision, edited?: Draft) => Promise<boolean>;
};

function Conversation({ item }: { item: AttentionItem }) {
  const air = useAttention();
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={[panel, { backgroundColor: air.paper }]}>
      <Touch
        testID="conversation" accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => { feedback(); setExpanded(!expanded); }}
        style={s.row}
      >
        <SymbolView name={{ ios: 'bubble.left.and.bubble.right', android: 'forum' }} size={20} tintColor={air.blue} />
        <Text style={[s.label, s.grow, { color: air.ink }]}>Conversation</Text>
        <SymbolView name={expanded ? { ios: 'chevron.up', android: 'expand_less' }
          : { ios: 'chevron.down', android: 'expand_more' }} size={16} tintColor={air.muted} />
      </Touch>
      {expanded && (
        <Animated.View entering={FadeInDown.duration(180)}>
          {contextFor(item).map(message => (
            <View key={message.from} style={[s.message, { borderTopColor: air.line }]}>
              <View style={s.line}>
                <Text style={[s.label, s.grow, { color: air.ink }]}>{message.from}</Text>
                <Text style={[s.caption, { color: air.muted }]}>{message.time}</Text>
              </View>
              <Text selectable style={[s.context, { color: air.body }]}>{message.text}</Text>
            </View>
          ))}
        </Animated.View>
      )}
    </View>
  );
}

export function DraftHeading({ assistant, time, title, edit, reserveEdit, busy }: {
  assistant: string; time?: string; title?: string; edit?: () => void; reserveEdit?: boolean; busy?: boolean;
}) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  return <View style={s.heading}>
    <View style={stacked ? { gap: space[8], alignItems: 'flex-start' } : s.line}>
      <Text style={[s.author, { color: air.blue }]}>{assistant}</Text>
      {time ? <Text style={[s.caption, !stacked && s.grow, { color: air.muted }]}>{time}</Text>
        : <View style={{ width: '44%', height: 14, borderRadius: 7, backgroundColor: air.line }} />}
      {edit ? <Touch testID="edit-draft" accessibilityRole="button" accessibilityLabel="Edit draft"
        disabled={busy} style={[s.edit, busy && { opacity: 0.45 }]} onPress={edit}>
        <SymbolView name={{ ios: 'pencil', android: 'edit' }} size={17} tintColor={air.blue} />
        <Text style={[s.label, { color: air.blue }]}>Edit</Text>
      </Touch> : reserveEdit && <View style={{ width: 30 + 30 * fontScale, height: 44 }} />}
    </View>
    {title ? <Text selectable accessibilityRole="header" style={[s.subject, { color: air.ink }]}>{title}</Text>
      : <View style={{ width: '72%', height: 26, marginVertical: 4, borderRadius: 10, backgroundColor: air.line }} />}
  </View>;
}

// Shared by the authenticated read-only preview and the full review.
// Attachment actions are deliberately supplied only by the latter.
export function DraftCard({ draft, children }: { draft: Draft; children?: ReactNode }) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const addresses = [['From', draft.mailbox], ['To', draft.recipient], ['Cc', draft.cc], ['Bcc', draft.bcc]];
  if (draft.scheduled) addresses.push(['Send', formatSchedule(draft.scheduled)]);

  return <View style={[panel, { backgroundColor: air.paper }]}>
    <View style={s.addresses}>
      {addresses.map(([label, address]) => (
        <View key={label} accessible accessibilityLabel={label + ' ' + (address || 'None')} style={stacked ? { gap: 4 } : s.address}>
          <Text style={[s.caption, { color: air.muted, width: stacked ? undefined : 48 * fontScale }]}>{label}</Text>
          {stacked && address
            ? <AddressValue value={address} style={[s.addressText, { color: air.ink }]} />
            : <Text style={[s.addressText, !stacked && s.grow, { color: address ? air.ink : air.muted }]}>{address || 'None'}</Text>}
        </View>
      ))}
    </View>
    <View style={[s.body, { borderTopColor: air.line }]}>
      <Text selectable style={[s.prose, { color: air.ink }]}>{draft.summary}</Text>
    </View>
    {children}
  </View>;
}

export function Review(props: Props) {
  return <DraftReview key={props.item.id + '-' + props.item.revision} {...props} />;
}

function DraftReview({ item, simulation, onDecision, live, choice }: Props) {
  const [selection, select] = useState(choice);
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const { fontScale, width, height } = useWindowDimensions();
  const local = useLocalFiles(live?.remote);
  const [preview, setDraft] = useState(() => 'kind' in item ? draftFor(item) : undefined);
  const draft = live?.draft ?? preview!;
  const [edited, setEdited] = useState(false);
  const [editing, setEditing] = useState(false);
  const [file, setFile] = useState<string>();
  const { verify, busy: verifying, error } = useVerification({ id: item.id, revision: item.revision, simulation });
  const focused = useIsFocused();
  const busy = !!(local.busy || verifying || live?.saving || live?.stale || live?.revalidating);
  const [prompt, setPrompt] = useState<Decision>();
  const available = focused && !busy && !live?.readOnly;
  useLayoutEffect(() => { if (!available) setPrompt(undefined); }, [available]);
  const approval = draft.scheduled ? 'Approve schedule' : live?.noDelivery ? 'Approve' : 'Approve & send';
  const protection = live && decisionProtection(live, !!draft.scheduled);
  function decide(decision: Decision, confirmed = false) {
    if (!available) return;
    const approving = decision === 'approved';
    const problem = approving && validateDraft(draft);
    if (problem) return Alert.alert('Check your draft', problem);
    if (live && protection) {
      if (protection.confirm && !confirmed && selection !== (approving ? 'APPROVE' : 'REJECT')) {
        setPrompt(decision);
        return;
      }
      void verify(approving ? approval : 'Reject this draft', () => onDecision(decision),
        protection.verify, confirmed);
      return;
    }
    void verify((approving ? 'Approve' : 'Reject') + ' this sample draft?',
      () => onDecision(decision, approving ? draft : undefined));
  }

  function reject() {
    if (protection) return decide('rejected');
    Alert.alert('Reject this draft?', draft.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reject', style: 'destructive', onPress: () => decide('rejected') },
    ]);
  }

  const inline = height < 540 || fontScale > 1.55;
  const controls = live?.readOnly ? (
    <Text style={[s.note, { color: air.muted, paddingBottom: inset.bottom + 12 }]}>Read-only access</Text>
  ) : (
    <View style={[s.controls, inline && { paddingHorizontal: 0 }, { paddingBottom: Platform.OS === 'android' ? inset.bottom + 12 : Math.max(inset.bottom, 12), backgroundColor: air.page }]}>
      {error && <ErrorText message={error} />}
      {live?.stale && <ErrorText message="Connection interrupted. Checking the latest draft…" />}
      {(!live || live.noDelivery) && <Text style={[s.note, { color: air.muted }]}>
        {live ? 'Staging · No email will be sent' : 'Preview only · No email will be sent'}
      </Text>}
      <View style={[s.buttons, busy && { opacity: 0.45 }, (fontScale > 1.25 || width < 360) && { flexDirection: 'column-reverse' }]}>
        {selection ? <>
          <Touch accessibilityRole="button" testID="cancel-alert-choice" disabled={busy} onPress={() => select(undefined)}
            style={[s.button, { backgroundColor: air.paper }]}>
            <Text style={[s.buttonText, { color: air.ink }]}>Cancel</Text>
          </Touch>
          <Touch accessibilityRole="button" testID="confirm-alert-choice" disabled={busy}
            onPress={() => decide(selection === 'APPROVE' ? 'approved' : 'rejected')}
            style={[s.button, s.approve, { backgroundColor: selection === 'APPROVE' ? air.blue : air.error }]}>
            {(verifying || live?.saving) && <ActivityIndicator color="#fff" />}
            <Text style={s.buttonText}>{selection === 'REJECT' ? 'Confirm rejection' : approval}</Text>
          </Touch>
        </> : <>
          <Touch accessibilityRole="button" disabled={busy} onPress={reject} testID="reject-draft"
            style={[s.button, { backgroundColor: air.paper }]}>
            <Text style={[s.buttonText, { color: air.error }]}>Reject</Text>
          </Touch>
          <Touch accessibilityRole="button" accessibilityState={{ busy, disabled: busy }}
            disabled={busy} onPress={() => decide('approved')} testID="approve-draft"
            style={[s.button, s.approve]}>
            <LinearGradient colors={['#315cf7', '#2141dc']} style={StyleSheet.absoluteFill} />
            {(verifying || live?.saving) && <ActivityIndicator color="#fff" />}
            <Text style={s.buttonText}>{approval}</Text>
          </Touch>
        </>}
      </View>
    </View>
  );
  return (
    <View style={[s.grow, { backgroundColor: air.page, paddingLeft: inset.left, paddingRight: inset.right }]}>
      <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={s.page}>
        <DraftHeading assistant={item.assistant} time={edited ? 'Edited' : item.time} title={draft.title}
          busy={busy} edit={!live || live.editable ? () => { feedback(); setEditing(true); } : undefined} />
        <DraftCard draft={draft}>
          {draft.attachments.map((name, index) => (
            <Touch key={name} testID={'attachment-' + index} accessibilityRole="button"
              accessibilityLabel={'View attachment, ' + name} onPress={() => showFile(name, local, setFile)}
              style={[s.row, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: air.line }]}>
              <SymbolView name={{ ios: 'paperclip', android: 'attach_file' }} size={20} tintColor={air.blue} />
              <Text style={[s.label, s.grow, { color: air.blue }]}>{name}</Text>
              <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={14} tintColor={air.muted} />
            </Touch>
          ))}
        </DraftCard>
        {!live && 'kind' in item && <Conversation item={item} />}
        {inline && controls}
      </ScrollView>
      {!inline && controls}
      {available && prompt && <DecisionPrompt destructive={prompt === 'rejected'}
        title={prompt === 'approved' ? approval + '?' : 'Reject this draft?'}
        action={prompt === 'approved' ? approval : 'Reject'}
        details={prompt === 'rejected' ? draft.title : draft.title + '\n\nTo ' + draft.recipient +
          (draft.scheduled ? '\n' + formatSchedule(draft.scheduled) : '')}
        cancel={() => setPrompt(undefined)}
        confirm={() => { setPrompt(undefined); decide(prompt, true); }} />}
      {editing && <EditDraft draft={draft} local={local} simulation={simulation} live={live}
        cancel={() => { local.keep(draft.attachments); setEditing(false); }}
        save={next => { local.keep(next.attachments); setDraft(next); setEdited(true); setEditing(false); }} />}
      {file && <Attachment local={local} name={file} close={() => setFile(undefined)} />}
    </View>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  page: { paddingHorizontal: space[20], paddingTop: space[8], paddingBottom: space[24], width: '100%', maxWidth: 600, alignSelf: 'center', gap: space[16] },
  heading: { paddingHorizontal: space[4], gap: space[2] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  edit: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: space[4] },
  author: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  caption: { fontSize: 15 },
  subject: { fontSize: 29, letterSpacing: -.85, fontWeight: '700' },
  addresses: { padding: space[16], gap: space[12] },
  address: { flexDirection: 'row', alignItems: 'baseline', gap: space[12] },
  addressText: { fontSize: 16 },
  body: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space[16], paddingVertical: 22 },
  prose: { fontSize: 18, lineHeight: 27 },
  context: { fontSize: 16, lineHeight: 23 },
  label: { fontSize: 16, fontWeight: '500' },
  row: { flexDirection: 'row', gap: space[12], alignItems: 'center', minHeight: 56, paddingHorizontal: space[16], paddingVertical: space[12] },
  message: { borderTopWidth: StyleSheet.hairlineWidth, padding: space[16], gap: 6 },
  controls: { width: '100%', maxWidth: 600, alignSelf: 'center', paddingHorizontal: space[20], paddingTop: 10, gap: space[12] },
  note: { fontSize: 14, textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: space[12] },
  button: { borderRadius: 32, paddingHorizontal: space[20], paddingVertical: space[12], minHeight: 52, alignItems: 'center',
    justifyContent: 'center', flexDirection: 'row', gap: space[8], overflow: 'hidden' },
  buttonText: { fontSize: 17, fontWeight: '600', color: '#fff', flexShrink: 1, textAlign: 'center' },
  approve: { flexGrow: 1, flexShrink: 1 },
});

export const reviewPage = s.page;
