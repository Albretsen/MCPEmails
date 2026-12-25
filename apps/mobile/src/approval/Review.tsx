import { t } from '../i18n/index.ts';
import { AddressValue } from './AddressValue';
import { addresses as split, labelColumn, stackAddresses } from './addressUtils';
import { AllowOption, useAllowOffer, type LoadOffer } from './Allow';
import { allowSummary, type Offer } from '../settings/allow';
import { OriginalMessage, type LoadOriginal } from './Original';
import { SenderWarning } from './SenderWarning';
import { DecisionPrompt } from './DecisionPrompt';
import { decisionProtection } from './decisionProtection';
import type { EditAttachment } from './attachmentProtocol';
import { Touch, space } from '../ui/Touch';
import { useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from '../ui/Symbol';
import { type ComponentRef, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import { showAlert } from '../ui/alert';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AttentionItem } from '../attention/model';
import { feedback, panel, useAttention } from '../attention/theme';
import { ErrorText } from '../ui/Air';
import { Waiting } from '../ui/Waiting';
import { contextFor, draftFor, draftProblem, type Draft, type DraftProblem } from './fixture';
import { unsavedMessage, type DraftCheck, type Unsaved } from '../settings/approval';
import type { HeldEdit } from '../settings/contract';
import { sendCard } from './sendSummary';
import { formatSchedule } from './scheduleUtils';
import { showFile } from './Files';
import { useLocalFiles, type RemoteFiles } from './localFiles';
import { Attachment, EditDraft } from './Sheets';
import { useVerification } from './useVerification';

type Decision = 'approved' | 'rejected';
/** `draft` and `held` are what the editor opened with. `lost`: files picked on this phone are gone. */
export type Typed = { draft: Draft; held?: HeldEdit; next: Draft; lost: boolean };
type Live = {
  initialOffset?: number;
  draft: Draft;
  verifyDecisions: boolean;
  fromNotification: boolean;
  edited: boolean;
  revalidating: boolean;
  saving: boolean;
  stale: boolean;
  noDelivery: boolean;
  readOnly?: boolean;
  senderWarning?: string;
  editable: boolean;
  held?: HeldEdit;
  remote?: RemoteFiles;
  recipientDomain?: string;
  allow?: LoadOffer;
  original?: LoadOriginal;
  /** What is shown was just saved here. */
  justSaved?: boolean;
  /** The draft is a newer version than the one this screen opened with. */
  changed?: boolean;
  /** Compares a saved draft with the mailbox. */
  check?: (signal: AbortSignal) => Promise<DraftCheck>;
  /** Keeps this screen on the request while its version changes, until the returned call. */
  hold: () => () => void;
  /** Typed before the app was locked, or Android rebuilt the screens. */
  typed?: Typed;
  /** Told about everything that isn’t saved yet, and `undefined` once there is nothing. */
  keep?: (next: Draft | undefined) => void;
  /** Says why, when the text was not saved. */
  save: (next: Draft, files?: EditAttachment[]) => Promise<Unsaved | undefined>;
};
type Props = {
  live?: Live;
  item: AttentionItem | (Pick<AttentionItem, 'id' | 'revision' | 'time'> & { assistant: string });
  choice?: 'APPROVE' | 'REJECT';
  simulation: boolean;
  onDecision: (decision: Decision, edited?: Draft, allow?: Offer) => Promise<boolean>;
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
        <Text style={[s.label, s.grow, { color: air.ink }]}>{t('Conversation')}</Text>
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

/** `problem`: what is wrong with the subject. */
export function DraftHeading({ assistant, time, title, edit, reserveEdit, busy, problem }: {
  problem?: string;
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

// Shared by the authenticated read-only preview and the full review.
// Attachment actions are deliberately supplied only by the latter.
// Arabic or Hebrew text starts from the right, whatever language the app is in.
export const fromRight = (text: string) => /^[^A-Za-z\u00c0-\u058f\u1100-\ufb1c]*[\u0590-\u08ff\ufb1d-\ufefc]/.test(text);

/** One line of addresses with the wrong one as a red chip. */
function Marked({ value, wrong }: { value: string; wrong: string }) {
  const air = useAttention();
  return <View style={s.marked}>
    {split(value).map((address, index) => address.toLowerCase() === wrong.toLowerCase()
      ? <View key={index} testID="wrong-address" style={[s.wrong, { backgroundColor: air.errorWash }]}>
        <Text selectable style={[s.addressText, { color: air.error, fontWeight: '600' }]}>{address}</Text>
      </View> : <Text key={index} selectable style={[s.addressText, { color: air.ink, flexShrink: 1 }]}>{address}</Text>)}
  </View>;
}

/** `notice`: said by the app in place of the text, so it doesn’t look like the email.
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
          {reason && wrong && holds(address) ? <View style={!stacked && s.grow}><Marked value={address} wrong={wrong} /></View> : stacked && address
            ? <AddressValue value={address} style={[s.addressText, { color: air.ink }]} />
            : <Text style={[s.addressText, !stacked && s.grow, { color: reason && !wrong ? air.error : address ? air.ink : air.muted }]}>{address || t('None')}</Text>}
        </View>
        <ErrorText field message={reason} />
        </View>;
      })}
    </View>
    <View style={[s.body, { borderTopColor: air.line }]}>
      {notice ? <Text style={[s.caption, { color: air.muted, textAlign: 'center' }]}>{notice}</Text>
        : <Text selectable style={[s.prose, { color: air.ink }, fromRight(draft.summary) && { textAlign: 'right', writingDirection: 'rtl' }]}>{draft.summary}</Text>}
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

export function useInlineControls() {
  const { height, fontScale } = useWindowDimensions();
  return height < 540 || fontScale > 1.55;
}

function approvalLabel(draft?: Draft, noDelivery?: boolean) {
  return draft?.scheduled ? t('Approve schedule') : noDelivery ? t('Approve') : t('Approve & send');
}

function DeliveryNote({ simulation }: { simulation: boolean }) {
  const air = useAttention();
  return <Text style={[s.note, { color: air.muted }]}>
    {simulation ? t('Preview only · No email will be sent') : t('Staging · No email will be sent')}
  </Text>;
}

// The preview has no action handlers or automation targets. Measure the same
// labels even behind the placeholders so large text gets the right footprint.
export function PreviewControls({ draft, noDelivery, choice }: {
  draft?: Draft; noDelivery?: boolean; choice?: Props['choice'];
}) {
  return <ReviewControls approval={approvalLabel(draft, noDelivery)} choice={choice} busy skeleton={!draft}>
    {noDelivery && <DeliveryNote simulation={false} />}
  </ReviewControls>;
}

/** `decline` and `ids` are for another decision than an approval. A missing action has no button. */
export function ReviewControls({ approval, choice, busy, blocked, spinning, skeleton, actions, children, decline, ids }: {
  decline?: string; ids?: { primary: string; secondary: string };
  approval: string; choice?: Props['choice']; busy: boolean; blocked?: boolean; spinning?: boolean; skeleton?: boolean;
  actions?: { secondary?: () => void; primary?: () => void }; children?: ReactNode;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const inline = useInlineControls();
  const { width, fontScale } = useWindowDimensions();
  const disabled = !actions || busy;
  const bottom = Platform.OS === 'android' ? inset.bottom + 12 : Math.max(inset.bottom, 12);
  return (
    <View style={[s.controls, inline ? { paddingHorizontal: 0 } : { borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line }, { paddingBottom: bottom, backgroundColor: air.page }]}>
      {children}
      <View accessibilityElementsHidden={!actions} importantForAccessibility={actions ? 'auto' : 'no-hide-descendants'}
        pointerEvents={actions ? 'auto' : 'none'}
        style={[s.buttons, disabled && { opacity: 0.45 }, (fontScale > 1.25 || width < 360) && { flexDirection: 'column-reverse' }]}>
        {(!actions || actions.secondary) && <Touch accessibilityRole="button" disabled={disabled} onPress={actions?.secondary}
          testID={ids ? ids.secondary : actions ? (choice ? 'cancel-alert-choice' : 'reject-draft') : undefined}
          style={[s.button, { backgroundColor: skeleton ? air.line : air.paper }]}>
          <Text style={[s.buttonText, { color: choice ? air.ink : air.error }, skeleton && { opacity: 0 }]}>
            {choice ? t('Cancel') : decline ?? t('Reject')}
          </Text>
        </Touch>}
        {(!actions || actions.primary) && <Touch accessibilityRole="button" accessibilityState={{ busy, disabled: disabled || blocked }} disabled={disabled || blocked}
          onPress={actions?.primary} testID={ids ? ids.primary : actions ? (choice ? 'confirm-alert-choice' : 'approve-draft') : undefined}
          style={[s.button, s.approve, blocked && !disabled && { opacity: 0.45 }, { backgroundColor: skeleton ? air.line : choice === 'REJECT' ? '#b12138' : '#2346df' }]}>
          {!choice && !skeleton && <LinearGradient colors={['#315cf7', '#2141dc']} style={StyleSheet.absoluteFill} />}
          {spinning && <ActivityIndicator color="#fff" />}
          <Text style={[s.buttonText, skeleton && { opacity: 0 }]}>{choice === 'REJECT' ? t('Confirm rejection') : approval}</Text>
        </Touch>}
      </View>
    </View>
  );
}

export function Review(props: Props) {
  return <Versions key={props.item.id} {...props} />;
}

// A new version starts afresh, so a choice or a file never moves on to other
// words. Only an open editor stays, with everything typed in it.
function Versions(props: Props) {
  const { id, revision } = props.item;
  const live = useRef(props.live);
  useLayoutEffect(() => { live.current = props.live; });
  const [editing, setEditing] = useState(props.live?.typed ? revision : undefined);
  const [typed] = useState(props.live?.typed);
  const open = editing !== undefined;
  useLayoutEffect(() => open ? live.current?.hold() : undefined, [open]);
  // Once, when the review opens. Until then nobody can approve words that the
  // mailbox no longer holds. A check that fails is no answer: the send compares again.
  const [check, setCheck] = useState<'busy' | 'gone' | 'blocked' | undefined>(props.live?.check && 'busy');
  useEffect(() => {
    const controller = new AbortController();
    void live.current?.check?.(controller.signal).catch(() => undefined).then(status => {
      if (!controller.signal.aborted) setCheck(status === 'gone' || status === 'blocked' ? status : undefined);
    });
    return () => controller.abort();
  }, []);
  return <DraftReview key={id + '-' + (editing ?? revision)} {...props} typed={typed} check={check}
    editing={open} setEditing={on => setEditing(on ? revision : undefined)} />;
}

function DraftReview({ item, simulation, onDecision, live, choice, check, editing, setEditing, typed }: Props & {
  typed?: Typed;
  check?: 'busy' | 'gone' | 'blocked'; editing: boolean; setEditing: (on: boolean) => void;
}) {
  const [offset] = useState(() => live?.initialOffset ? { x: 0, y: live.initialOffset } : undefined);
  const [selection, select] = useState(choice);
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const inline = useInlineControls();
  const local = useLocalFiles(live?.remote);
  const [preview, setDraft] = useState(() => 'kind' in item ? draftFor(item) : undefined);
  const draft = live?.draft ?? preview!;
  const [edited, setEdited] = useState(false);
  const [reopened, reopen] = useState(typed);
  const [file, setFile] = useState<string>();
  const { verify, busy: verifying, error } = useVerification({ id: item.id, revision: item.revision, simulation });
  const focused = useIsFocused();
  const busy = !!(local.busy || verifying || live?.saving || live?.stale || live?.revalidating || check === 'busy');
  // Not beside a choice made on a notification: that is for this email only.
  const { offer, on: allowing, setOn: allow } = useAllowOffer(selection ? undefined : live?.allow);
  const [prompt, setPrompt] = useState<Decision>();
  // Only after a try: until then the draft says nothing is wrong.
  const [tried, setTried] = useState(false);
  const problem = tried ? draftProblem(draft) : null;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const unsendable = check === 'gone' || check === 'blocked' || !!problem;
  const available = focused && !busy && !live?.readOnly;
  useLayoutEffect(() => { if (!available) setPrompt(undefined); }, [available]);
  const approval = approvalLabel(draft, live?.noDelivery);
  const protection = live && decisionProtection(live, !!draft.scheduled);
  function decide(decision: Decision, confirmed = false) {
    if (!available) return;
    const approving = decision === 'approved';
    if (approving && unsendable) return;
    if (approving && draftProblem(draft)) {
      setTried(true);
      // The subject and the recipients are at the top.
      scroll.current?.scrollTo({ y: 0 });
      return;
    }
    if (live && protection) {
      const always = approving && allowing ? offer : undefined;
      if ((protection.confirm || always) && !confirmed && selection !== (approving ? 'APPROVE' : 'REJECT')) {
        setPrompt(decision);
        return;
      }
      void verify(approving ? approval : t('Reject this draft'), () => onDecision(decision, undefined, always),
        protection.verify, confirmed);
      return;
    }
    void verify(approving ? t('Approve this sample draft?') : t('Reject this sample draft?'),
      () => onDecision(decision, approving ? draft : undefined));
  }

  function reject() {
    if (protection) return decide('rejected');
    showAlert(t('Reject this draft?'), draft.title, [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Reject'), style: 'destructive', onPress: () => decide('rejected') },
    ]);
  }

  const controls = live?.readOnly ? (
    <Text style={[s.note, { color: air.muted, paddingBottom: inset.bottom + 12 }]}>{t('Read-only access')}</Text>
  ) : (
    <ReviewControls approval={approval} choice={selection} busy={busy} blocked={unsendable && selection !== 'REJECT'}
      spinning={verifying || live?.saving || check === 'busy'}
      actions={{ secondary: selection ? () => select(undefined) : reject,
        primary: () => decide(selection === 'REJECT' ? 'rejected' : 'approved') }}>
      {error && <ErrorText message={error} />}
      {check === 'gone' && <ErrorText message={t('This draft is no longer in the mailbox, so it can’t be sent. You can still reject this request.')} />}
      {check === 'blocked' && <ErrorText message={t('This draft’s sender or conversation changed in the mailbox, so it can’t be sent from here. Reject this request and ask your assistant to prepare the email again.')} />}
      {(!live || live.noDelivery) && <DeliveryNote simulation={!live} />}
    </ReviewControls>
  );
  const always = offer && !live?.readOnly
    && <AllowOption offer={offer} mailbox={draft.mailbox} on={allowing} setOn={allow} disabled={!available} />;
  return (
    <View style={[s.grow, { backgroundColor: air.page, paddingLeft: inset.left, paddingRight: inset.right }]}>
      <Waiting shown={live?.stale} />
      <ScrollView ref={scroll} contentOffset={offset} contentInsetAdjustmentBehavior="never" contentContainerStyle={s.page}>
        <DraftHeading assistant={item.assistant} time={edited ? t('Edited') : live?.justSaved ? t('Draft saved.') : item.time} title={draft.title}
          problem={problem?.field === 'title' ? problem.reason : undefined} busy={busy} edit={(!unsendable || problem) && (!live || live.editable) ? () => { feedback(); setEditing(true); } : undefined} />
        {live?.changed && <Text accessibilityRole="alert" testID="draft-changed" style={[s.caption, { color: air.body, marginHorizontal: space[4] }]}>
          {t('This draft changed. You’re looking at the latest version.')}
        </Text>}
        <SenderWarning reason={live?.senderWarning} />
        {live?.original && <OriginalMessage load={live.original} />}
        <DraftCard draft={draft} problem={problem} open={name => showFile(name, local, setFile)} />
        {!inline && always}
        {!live && 'kind' in item && <Conversation item={item} />}
        {inline && controls}
        {/* It arrives late. Below the buttons it can't push them away from a finger. */}
        {inline && always}
      </ScrollView>
      {!inline && controls}
      {available && prompt && <DecisionPrompt destructive={prompt === 'rejected'}
        title={prompt === 'approved' ? approval + '?' : t('Reject this draft?')}
        action={prompt === 'approved' ? allowing ? t('Approve & always allow') : approval : t('Reject')}
        details={prompt === 'approved' && allowing && offer ? allowSummary(offer, draft.mailbox) : undefined}
        email={prompt === 'rejected' ? { subject: draft.title, detail: t('To') + ' ' + draft.recipient, icon: 'bin' } : sendCard(draft)}
        cancel={() => setPrompt(undefined)}
        confirm={() => { setPrompt(undefined); decide(prompt, true); }} />}
      {editing && <EditDraft draft={reopened?.draft ?? draft} local={local} simulation={simulation}
        live={live && { ...live, held: reopened ? reopened.held : live.held, typed: reopened?.next, lost: reopened?.lost, save: async (next, files) => {
          const why = await live.save(next, files);
          if (why) return unsavedMessage(why);
          live.keep?.(undefined);
          setEditing(false);
        } }}
        cancel={() => { live?.keep?.(undefined); reopen(undefined); local.keep(draft.attachments); setEditing(false); }}
        save={next => { local.keep(next.attachments); setDraft(next); setEdited(true); setEditing(false); }} />}
      {file && <Attachment local={local} name={file} close={() => setFile(undefined)} />}
    </View>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  page: { paddingHorizontal: space[20], paddingTop: space[8], paddingBottom: space[24], width: '100%', maxWidth: 600, alignSelf: 'center', gap: space[16] },
  heading: { paddingHorizontal: space[4], gap: space[2] },
  // As high as with Edit, so the title stays where it is without it.
  line: { flexDirection: 'row', alignItems: 'center', gap: space[12], minHeight: 44 },
  edit: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: space[4] },
  author: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  caption: { fontSize: 15 },
  subject: { fontSize: 29, letterSpacing: -.85, fontWeight: '700' },
  addresses: { padding: space[16], gap: space[12] },
  address: { flexDirection: 'row', alignItems: 'baseline', gap: space[12] },
  addressText: { fontSize: 16 },
  marked: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  wrong: { borderRadius: 9, borderCurve: 'continuous', paddingVertical: 3, paddingHorizontal: 8, maxWidth: '100%' },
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
/** The look of a draft that is read, for one whose text can be changed in place. */
export const reading = { heading: s.heading, line: s.line, author: s.author, caption: s.caption, subject: s.subject, prose: s.prose };
