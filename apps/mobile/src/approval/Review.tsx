import { moment } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { AllowOption, useAllowOffer, type LoadOffer } from './Allow';
import { allowSummary, type Offer } from '../settings/allow';
import type { LoadFormatted } from '../message/formatted.ts';
import type { NoEdit } from './noEdit.ts';
import { OriginalMessage, type LoadOriginal } from './Original';
import { SenderWarning } from './SenderWarning';
import { DraftCard, DraftHeading, RequestInfo, reading, reviewPage } from './DraftCard';
import { approvalLabel, DeliveryNote, ReviewControls, useInlineControls } from './ReviewControls';
import { DecisionPrompt } from './DecisionPrompt';
import { asksFirst, mustVerify } from './decisionProtection';
import type { EditAttachment } from './attachmentProtocol';
import { Expired, useExpiry } from './Expired';
import { Touch, space } from '../ui/Touch';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { SymbolView } from '../ui/Symbol';
import { type ComponentRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Keyboard, Platform, type ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AttentionItem } from '../attention/model';
import { feedback, panel, useAttention } from '../attention/theme';
import { ErrorText } from '../ui/Air';
import { alerts } from '../ui/alert';
import { haptic } from '../ui/haptics';
import { useReducedMotion } from '../ui/Motion';
import { PageScroll } from '../ui/PageScroll';
import { contextFor, draftFor, draftProblem, type Draft } from './fixture';
import { type DraftCheck, type Unsaved } from '../settings/approval';
import type { HeldEdit } from '../settings/contract';
import type { FileItem } from '../files/loader.ts';
import { sendCard } from './sendSummary';
import { useLocalFiles, type RemoteFiles } from './localFiles';
import { useInlineApproval } from './Sheets';
import { stillIntended, whole, type Receipt } from './inlineEdit';
import { useKeyboard } from '../ui/useKeyboard';
import { useVerification } from './useVerification';

type Decision = 'approved' | 'rejected';
/** `draft` and `held` are what the editor opened with. `why`: this was saved, and the server didn’t take it. */
export type Typed = { draft: Draft; held?: HeldEdit; next: Draft; why?: Unsaved; blocked?: Unsaved };
export type Live = {
  pending?: boolean;
  initialOffset?: number;
  draft: Draft;
  verifyDecisions: boolean;
  fromNotification: boolean;
  saving: boolean;
  noDelivery: boolean;
  readOnly?: boolean;
  senderWarning?: string;
  notes?: string[];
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
  /** When the request stops waiting. */
  expiresAt?: string;
  /** It ran out, says the account. `renew` puts it back up for approval, when that is possible. */
  expired?: { renew?: () => Promise<boolean> };
  /** Its send time had passed when it was put back up, so it got another one. */
  retimed?: boolean;
  /** What is shown was just saved here. */
  justSaved?: boolean;
  /** The draft is a newer version than the one this screen opened with. */
  changed?: boolean;
  /** Nobody has answered for this version yet, so Approve asks first. Called with either answer. */
  seen?: () => void;
  /** Opened to be changed. `edited` says that the editor is open now. */
  edit?: { edited: () => void };
  /** Compares a saved draft with the inbox. */
  check?: () => Promise<DraftCheck>;
  /** Keeps this screen on the request while its version changes, until the returned call. */
  hold: () => () => void;
  /** Names the editor of this request, in every version of it. */
  form: string;
  /** Typed before the app was locked or closed, or saved and come back. */
  typed?: Typed;
  /** The form says now why its text came back. */
  told?: () => void;
  /** Told about everything that isn’t saved yet, and `undefined` once there is nothing. */
  keep?: (next: Draft | undefined, blocked?: Unsaved) => void;
  /** Says why, when the text was not saved. With `renew` an expired request is put back up first. */
  save: (next: Draft, files?: EditAttachment[], renew?: boolean) => Promise<Unsaved | Receipt>;
};
type Props = {
  live?: Live;
  item: AttentionItem | (Pick<AttentionItem, 'id' | 'revision' | 'time'> & { assistant?: string });
  choice?: 'APPROVE' | 'REJECT';
  /** False: it wasn’t decided, and nothing changed. */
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

// A new version starts afresh, so a choice or a file never moves on to other
// words. Only an open editor stays, with everything typed in it: also when the
// request expired in the meantime and was put up again under another id.
export function Review(props: Props) {
  const { id, revision } = props.item;
  const version = id + '-' + revision;
  const live = useRef(props.live);
  useLayoutEffect(() => { live.current = props.live; });
  // Own saves keep the same native text inputs and cursor. A peer version gets a fresh page
  // unless it arrived while the person was typing, in which case the writer detects the conflict.
  const [session, setSession] = useState<{ key: string; dirty: boolean; accepted?: string }>();
  const [generation, reset] = useState(0);
  const editing = session?.dirty || session?.accepted === version ? session.key : undefined;
  const writing = !!session?.dirty;
  useLayoutEffect(() => writing ? live.current?.hold() : undefined, [writing]);
  function hold(dirty: boolean, receipt?: Receipt) {
    const accepted = receipt && receipt.id + '-' + receipt.revision;
    const key = editing ?? version;
    setSession(old => old?.dirty === dirty && old.accepted === accepted && old.key === key ? old : { dirty, accepted, key });
  }
  // Once per request, when it opens. Nobody waits for it: an approval in the meantime is told to the
  // server after it (settings/decisionQueue.ts). A check that fails is no answer: the send compares again.
  const [check, setCheck] = useState<'gone' | 'blocked'>();
  useEffect(() => {
    let current = true;
    setCheck(undefined);
    void live.current?.check?.().catch(() => undefined).then(status => {
      if (current) setCheck(status === 'gone' || status === 'blocked' ? status : undefined);
    });
    return () => { current = false; };
  }, [id]);
  return <DraftReview key={(editing ?? version) + '/' + generation} {...props} check={check} hold={hold}
    reset={() => { setSession(undefined); reset(value => value + 1); }} />;
}

function DraftReview({ item, onDecision, live, choice, check, hold, reset }: Props & {
  check?: 'gone' | 'blocked'; hold: (dirty: boolean, receipt?: Receipt) => void; reset: () => void;
}) {
  const [offset] = useState(() => live?.initialOffset ? { x: 0, y: live.initialOffset } : undefined);
  const [selection, select] = useState(choice);
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const inline = useInlineControls(!!keyboard);
  const reduced = useReducedMotion();
  const local = useLocalFiles(live?.remote);
  const [preview] = useState(() => 'kind' in item ? draftFor(item) : undefined);
  const original = live?.draft ?? preview!;
  const { verify, busy, error } = useVerification({ id: item.id, revision: item.revision, simulation: false });
  const [refused, refuse] = useState(false);
  const focused = useIsFocused();
  const expires = useExpiry(live?.expiresAt);
  const expired = live?.expired ?? (expires?.over ? {} : undefined);
  // Not beside a choice made on a notification: that is for this email only.
  const { offer, on: allowing, setOn: allow } = useAllowOffer(selection ? undefined : live?.allow);
  const allowed = allowing ? offer : undefined;
  const [asking, ask] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [tried, setTried] = useState(false);
  const [queued, queue] = useState<{ decision: Decision; attempt: number; snapshot: Draft; receipt?: Receipt }>();
  const editable = !expired && !live?.readOnly && !check && (!live || live.editable);
  const editor = useInlineApproval({ draft: original, local, live, current: item, scroll, editable,
    locked: busy || asking || !!queued || !!live?.saving, expired: !!expired, hold, reset });
  const draft = editor.visible ? editor.state.next : original;
  const problem = tried ? draftProblem(draft) : null;
  useLayoutEffect(() => {
    if (editor.active || editor.state.receipt) { select(undefined); ask(false); allow(false); }
  }, [editor.active, editor.state.receipt]);
  // Back to the top, also for a screen reader. Only once the question is gone: until then it holds the focus.
  const note = useRef<ComponentRef<typeof Text>>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!again) return;
    scroll.current?.scrollTo({ y: 0, animated: !reduced });
    if (note.current) AccessibilityInfo.sendAccessibilityEvent(note.current, 'focus');
  }, [again]);
  const unsendable = !!check || !!problem;
  const available = focused && !busy && !expired && !live?.readOnly;
  useLayoutEffect(() => { if (!available) ask(false); }, [available]);
  const approval = approvalLabel(draft, live?.noDelivery);

  const navigation = useNavigation();
  const intent = useRef(0);
  useLayoutEffect(() => {
    const stop = () => { intent.current++; queue(undefined); };
    if (!focused) stop();
    const blur = navigation.addListener('blur', stop);
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') stop(); });
    return () => { blur(); subscription.remove(); intent.current++; };
  }, [focused, navigation]);
  useLayoutEffect(() => {
    if (queued && !stillIntended(queued.attempt, intent.current, queued.snapshot, editor.state.next)) {
      intent.current++;
      queue(undefined);
    }
  }, [queued, editor.state.next]);
  const wanted = live?.edit;
  useEffect(() => {
    if (wanted && focused && editable) wanted.edited();
  }, [!!wanted, focused, editable]);

  // A decision tapped during an edit continues only for the exact revision just queued here,
  // after the parent has rendered that revision and the verification gate belongs to it.
  useEffect(() => {
    if (!queued?.receipt) return;
    queue(undefined);
    const { receipt, decision, attempt, snapshot } = queued;
    if (!stillIntended(attempt, intent.current, snapshot, editor.latest().next)) return;
    if (!available || AppState.currentState !== 'active' || editor.active || receipt.id !== item.id || receipt.revision !== item.revision) {
      refuse(true);
      return;
    }
    decide(decision);
  }, [queued, item.id, item.revision]);
  function decide(decision: Decision, sure = false) {
    const approving = decision === 'approved';
    if (!available || editor.waiting || editor.badFile || editor.failure || (approving && unsendable)) return;
    if (editor.latest().dirty) {
      const attempt = ++intent.current;
      const snapshot = editor.latest().next;
      Keyboard.dismiss();
      queue({ decision, attempt, snapshot });
      void editor.flush().then(receipt => {
        if (!stillIntended(attempt, intent.current, snapshot, editor.latest().next)) return;
        if (receipt) queue({ decision, receipt, attempt, snapshot });
        else { queue(undefined); haptic.error(); setAgain(count => count + 1); }
      });
      return;
    }
    if (approving && draftProblem(draft)) {
      haptic.error();
      setTried(true);
      // The subject and the recipients are at the top.
      scroll.current?.scrollTo({ y: 0, animated: !reduced });
      return;
    }
    if (!sure && asksFirst(decision, { unseen: !!live?.seen, always: !!allowed })) {
      haptic.warning();
      // The second tap of a double tap is no answer.
      alerts.settle();
      return ask(true);
    }
    haptic.press();
    refuse(false);
    const decided = () => onDecision(decision, approving && !live ? whole(draft) : undefined, approving ? allowed : undefined);
    if (live && mustVerify(live)) void verify(approving ? approval : t('Reject'), decided, true, sure);
    else void decided().then(done => { if (!done) refuse(true); });
  }

  function cancel() {
    ask(false);
    // Leaving the app takes the question away too. That is no answer.
    if (!live?.seen || AppState.currentState !== 'active') return;
    live.seen();
    setAgain(count => count + 1);
  }

  const controls = live?.readOnly ? (
    <Text style={[s.note, { color: air.muted, paddingBottom: inset.bottom + 12 }]}>{t('Read-only access')}</Text>
  ) : expired ? <Expired renew={editor.active ? undefined : expired.renew} known={!!live?.expired} /> : (
    <ReviewControls approval={approval} choice={selection} typing={!!keyboard} busy={busy || !!queued || editor.waiting || editor.badFile || !!editor.failure} blocked={unsendable && selection !== 'REJECT'}
      actions={{ secondary: selection ? () => { feedback(); select(undefined); } : () => decide('rejected'),
        primary: () => decide(selection === 'REJECT' ? 'rejected' : 'approved') }}>
      <ErrorText message={error ?? (refused ? t('This request just changed. Look at it again before you decide.') : undefined)} />
      {check === 'gone' && <ErrorText message={t('This email is no longer in the inbox, so it can’t be sent. You can still reject this request.')} />}
      {check === 'blocked' && <ErrorText message={t('This email’s sender or conversation changed in the inbox, so it can’t be sent from here. Reject this request and ask your assistant to write the email again.')} />}
      {(!live || live.noDelivery) && <DeliveryNote simulation={!live} />}
    </ReviewControls>
  );
  const always = offer && !expired && !live?.readOnly && !editor.active
    && <AllowOption offer={offer} mailbox={draft.mailbox} on={allowing} setOn={allow} disabled={!available} />;
  const info = { assistant: item.assistant, time: editor.status ?? item.time,
    expires: expired ? { text: t('Expired'), soon: true } : expires };
  const noteAbove = <>
        {live?.changed && <Text ref={note} accessibilityRole="alert" testID="draft-changed" style={[reading.caption, { color: air.body, marginHorizontal: space[4] }]}>
          {t('This request changed. You’re looking at the latest version.')}
        </Text>}
        {live?.retimed && draft.scheduled && <Text testID="draft-retimed" style={[reading.caption, { color: air.body, marginHorizontal: space[4] }]}>
          {t('Its send time had passed. New time: {time}.', { time: moment(draft.scheduled, new Date(), true) })}
        </Text>}
        <SenderWarning reason={live?.senderWarning} />
        {editor.visible && live?.notes?.map((line, i) => <Text key={i} selectable style={[reading.caption, { color: air.body }]}>{line}</Text>)}
        {live?.original && <OriginalMessage load={live.original} />}
  </>;
  const edge = Platform.OS === 'android' ? inset.bottom : 0;
  const covered = keyboard ? keyboard + edge - (inline ? 0 : edge || Math.max(0, inset.bottom - 12)) : 0;
  return (
    <View style={[s.grow, { backgroundColor: air.page, paddingLeft: inset.left, paddingRight: inset.right, paddingBottom: covered }]}>
      <PageScroll ref={scroll} contentOffset={offset} contentInsetAdjustmentBehavior="never" contentContainerStyle={reviewPage}
        keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}>
        {editor.visible ? editor.fields(<RequestInfo {...info} failed={!!editor.failure || !!editor.state.problem} />, noteAbove, problem ?? undefined)
          : <>
            <DraftHeading {...info} title={draft.title} noEdit={expired ? undefined : live?.noEdit}
              problem={problem?.field === 'title' ? problem.reason : undefined} />
            {noteAbove}
            <DraftCard draft={draft} formatted={live?.formatted} problem={problem} files={live?.files ?? draft.attachments.map(local.item)} />
          </>}
        {!inline && always}
        {!live && 'kind' in item && <Conversation item={item} />}
        {inline && controls}
        {/* It arrives late. Below the buttons it can't push them away from a finger. */}
        {inline && always}
      </PageScroll>
      {!inline && controls}
      {available && asking && <DecisionPrompt destructive={false} title={live?.seen ? t('This request changed') : approval + '?'}
        action={allowed ? t('Approve & always allow') : approval} details={allowed && allowSummary(allowed, draft.mailbox)} email={sendCard(draft)}
        cancelLabel={live?.seen && t('Read it again')} cancel={cancel}
        confirm={() => { ask(false); live?.seen?.(); decide('approved', true); }} />}
      {editor.overlay}
    </View>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  note: { fontSize: 14, textAlign: 'center' },
  message: { borderTopWidth: StyleSheet.hairlineWidth, padding: space[16], gap: 6 },
  context: { fontSize: 16, lineHeight: 23 },
});
