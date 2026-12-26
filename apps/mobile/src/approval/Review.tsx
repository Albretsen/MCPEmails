import { t } from '../i18n/index.ts';
import { AllowOption, useAllowOffer, type LoadOffer } from './Allow';
import { allowSummary, type Offer } from '../settings/allow';
import type { LoadFormatted } from '../message/formatted.ts';
import type { NoEdit } from './noEdit.ts';
import { OriginalMessage, type LoadOriginal } from './Original';
import { SenderWarning } from './SenderWarning';
import { DraftCard, DraftHeading, reading, reviewPage } from './DraftCard';
import { approvalLabel, DeliveryNote, ReviewControls, useInlineControls } from './ReviewControls';
import { DecisionPrompt } from './DecisionPrompt';
import { decisionProtection } from './decisionProtection';
import type { EditAttachment } from './attachmentProtocol';
import { Touch, space } from '../ui/Touch';
import { useIsFocused } from '@react-navigation/native';
import { SymbolView } from '../ui/Symbol';
import { type ComponentRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type ScrollView, StyleSheet, Text, View } from 'react-native';
import { showAlert } from '../ui/alert';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AttentionItem } from '../attention/model';
import { feedback, panel, success, useAttention } from '../attention/theme';
import { ErrorText } from '../ui/Air';
import { PageScroll } from '../ui/PageScroll';
import { Waiting } from '../ui/Waiting';
import { contextFor, draftFor, draftProblem, type Draft } from './fixture';
import { unsavedMessage, type DraftCheck, type Unsaved } from '../settings/approval';
import type { HeldEdit } from '../settings/contract';
import type { FileItem } from '../files/loader.ts';
import { sendCard } from './sendSummary';
import { useLocalFiles, type RemoteFiles } from './localFiles';
import { EditDraft } from './Sheets';
import { useVerification } from './useVerification';

type Decision = 'approved' | 'rejected';
/** `draft` and `held` are what the editor opened with. */
export type Typed = { draft: Draft; held?: HeldEdit; next: Draft };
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
  /** Of a saved draft. They stay in the mailbox, and an edit keeps them. */
  files?: FileItem[];
  recipientDomain?: string;
  /** How the email looks, when it has formatting. */
  formatted?: LoadFormatted;
  /** Why this email can't be edited. */
  noEdit?: NoEdit;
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
  /** Names the editor of this request, in every version of it. */
  form: string;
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
        style={reading.row}
      >
        <SymbolView name={{ ios: 'bubble.left.and.bubble.right', android: 'forum' }} size={20} tintColor={air.blue} />
        <Text style={[reading.label, s.grow, { color: air.ink }]}>{t('Conversation')}</Text>
        <SymbolView name={expanded ? { ios: 'chevron.up', android: 'expand_less' }
          : { ios: 'chevron.down', android: 'expand_more' }} size={16} tintColor={air.muted} />
      </Touch>
      {expanded && (
        <Animated.View entering={FadeInDown.duration(180)}>
          {contextFor(item).map(message => (
            <View key={message.from} style={[s.message, { borderTopColor: air.line }]}>
              <View style={reading.line}>
                <Text style={[reading.label, s.grow, { color: air.ink }]}>{message.from}</Text>
                <Text style={[reading.caption, { color: air.muted }]}>{message.time}</Text>
              </View>
              <Text selectable style={[s.context, { color: air.body }]}>{message.text}</Text>
            </View>
          ))}
        </Animated.View>
      )}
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
  // Only for the editor that opens with it. The next one starts from what was saved.
  const [typed, setTyped] = useState(props.live?.typed);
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
    editing={open} setEditing={on => { if (!on) setTyped(undefined); setEditing(on ? revision : undefined); }} />;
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
  const { verify, busy: verifying, error } = useVerification({ id: item.id, revision: item.revision, simulation });
  const focused = useIsFocused();
  const busy = !!(verifying || live?.saving || live?.stale || live?.revalidating || check === 'busy');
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
      void verify(approving ? approval : t('Reject this draft'), async () => {
        const done = await onDecision(decision, undefined, always);
        if (done && approving) success();
        return done;
      }, protection.verify, confirmed);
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
      <PageScroll ref={scroll} contentOffset={offset} contentInsetAdjustmentBehavior="never" contentContainerStyle={reviewPage}>
        <DraftHeading assistant={item.assistant} time={edited ? t('Edited') : live?.justSaved ? t('Draft saved.') : item.time} title={draft.title}
          problem={problem?.field === 'title' ? problem.reason : undefined} noEdit={live?.noEdit} busy={busy} edit={(!unsendable || problem) && (!live || live.editable) ? () => { feedback(); setEditing(true); } : undefined} />
        {live?.changed && <Text accessibilityRole="alert" testID="draft-changed" style={[reading.caption, { color: air.body, marginHorizontal: space[4] }]}>
          {t('This draft changed. You’re looking at the latest version.')}
        </Text>}
        <SenderWarning reason={live?.senderWarning} />
        {live?.original && <OriginalMessage load={live.original} />}
        <DraftCard draft={draft} formatted={live?.formatted} problem={problem} files={live?.files ?? draft.attachments.map(local.item)} />
        {!inline && always}
        {!live && 'kind' in item && <Conversation item={item} />}
        {inline && controls}
        {/* It arrives late. Below the buttons it can't push them away from a finger. */}
        {inline && always}
      </PageScroll>
      {!inline && controls}
      {available && prompt && <DecisionPrompt destructive={prompt === 'rejected'}
        title={prompt === 'approved' ? approval + '?' : t('Reject this draft?')}
        action={prompt === 'approved' ? allowing ? t('Approve & always allow') : approval : t('Reject')}
        details={prompt === 'approved' && allowing && offer ? allowSummary(offer, draft.mailbox) : undefined}
        email={prompt === 'rejected' ? { subject: draft.title, detail: t('To') + ' ' + draft.recipient, icon: 'bin' } : sendCard(draft)}
        cancel={() => setPrompt(undefined)}
        confirm={() => { setPrompt(undefined); decide(prompt, true); }} />}
      {editing && <EditDraft draft={reopened?.draft ?? draft} local={local} simulation={simulation}
        live={live && { ...live, held: reopened ? reopened.held : live.held, typed: reopened?.next, save: async (next, files) => {
          const why = await live.save(next, files);
          if (why) return unsavedMessage(why);
          live.keep?.(undefined);
          setEditing(false);
        } }}
        cancel={() => { live?.keep?.(undefined); reopen(undefined); local.keep(draft.attachments); setEditing(false); }}
        save={next => { local.keep(next.attachments); setDraft(next); setEdited(true); setEditing(false); }} />}
    </View>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  note: { fontSize: 14, textAlign: 'center' },
  message: { borderTopWidth: StyleSheet.hairlineWidth, padding: space[16], gap: 6 },
  context: { fontSize: 16, lineHeight: 23 },
});
