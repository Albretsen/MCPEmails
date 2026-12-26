import { useIsFocused, useNavigation, usePreventRemove } from '@react-navigation/native';
import { type ComponentRef, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Keyboard, Platform, type ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import type { Draft, DraftProblem } from '../approval/fixture';
import { DraftCard, DraftHeading, reading, reviewPage } from '../approval/DraftCard';
import { ReviewControls, useInlineControls } from '../approval/ReviewControls';
import { sendCard } from '../approval/sendSummary';
import { glance, usePlace } from '../navigation/place';
import { useReturned } from '../navigation/useReturned';
import { useVerification } from '../approval/useVerification';
import { feedback, useAttention } from '../attention/theme';
import { FileRows } from '../files/FileRows';
import { moment } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { Mark, Page, Row, Section, unlinked } from '../settings/Rows';
import { Action, ErrorText } from '../ui/Air';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { useRetry, Waiting } from '../ui/Waiting';
import { addresses } from '../approval/addressUtils';
import { showAlert } from '../ui/alert';
import { haptic } from '../ui/haptics';
import { useReducedMotion } from '../ui/Motion';
import { PageScroll } from '../ui/PageScroll';
import { space } from '../ui/Touch';
import { useKeyboard } from '../ui/useKeyboard';
import type { Opened, Reading, Ref, Sending } from './contract.ts';
import { DraftFields } from './DraftFields';
import { Loading } from '../ui/Loading';
import type { Editing, Typing } from './editing.ts';
import { useDrafts } from './Provider';
import { keyOf, type SendOptions } from './store.ts';
import { checkWords, gone, limits, refusal, refusedRecipient, sendMessage, sendProblem, subjectOf } from './words.ts';

type Props = {
  target: Ref;
  back: () => void;
  openAttention: () => void;
  reconnect: (mailboxId: string) => boolean;
  recipientDomain?: string;
  /** The app opened this page again by itself. */
  returned?: boolean;
};
/** What Undo can't help with: an email that may have gone out before, or a reply to something that was already answered. */
type Asking = 'send' | 'anyway' | 'again';

/** Without a pause this long, typed text is saved while the field is still open. */
const pause = 8000;
/** As long as a tap that was meant for the words before them can take. */
const glanced = 1000;

const asDraft = (draft: Opened): Draft => ({
  title: subjectOf(draft), summary: draft.text ?? '', mailbox: draft.from, recipient: draft.to.join(', '), cc: draft.cc.join(', '),
  bcc: draft.bcc.join(', '), scheduled: null, attachments: [],
});

export type { Typing };

/** One draft. What was read ahead is on screen at once and is read again behind it. */
export function DraftReview(props: Props) {
  const { store, outbox } = useDrafts();
  const place = usePlace();
  const { target, recipientDomain: domain } = props;
  const newest = 'draft/' + keyOf(target);
  /** After a short trip out of the app the draft is on screen at once, and nothing can be done with it until it is read again. */
  const [seen] = useState(() => glance.again<Opened>(newest));
  const [waiting, setWaiting] = useState(!!seen);
  const [closed, setClosed] = useState<Exclude<Reading, { status: 'ok' }>>();
  const [again, setAgain] = useState(0);
  /** The mailbox had another version than the one that was shown. */
  const [changed, setChanged] = useState(false);
  /** What is on screen could not be compared with the mailbox. It is tried again by itself. */
  const [cut, setCut] = useState(false);
  // A save can give the draft a new id.
  const current = useRef<Ref>(target);
  const [editing, setEditing] = useState<Editing | undefined>(() => {
    current.current = place?.get<Ref>(newest) ?? target;
    // With what was typed before the page closed, the app was locked or Android rebuilt the screens.
    return outbox.text(current.current, seen ?? store.peek(current.current), domain);
  });
  // Not stopped with the page: behind the app lock a save can still give the draft another id, and the page comes back.
  useEffect(() => {
    editing?.subscribe(() => {
      const { id, mailboxId } = editing.get().base;
      if (id === current.current.id) return;
      current.current = { id, mailboxId };
      place?.set(newest, current.current);
    });
  }, [editing, place, newest]);
  // From here on the page says what is wrong with it, and no card does. What isn't saved when it closes goes on saving.
  useEffect(() => outbox.opened(current.current), [outbox]);
  useEffect(() => editing && (() => outbox.leave(editing)), [outbox, editing]);
  const shown = useRef(editing);
  /** Read once since the page opened. */
  const read = useRef(!seen);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    const since = shown.current?.get().base.version;
    let unanswered = false;
    const result = await store.read(current.current).catch((): Reading => { unanswered = true; return { status: 'failed', reason: 'unavailable' }; });
    if (mine !== latest.current) return result;
    setCut(unanswered);
    const found = since && shown.current ? shown.current.refreshed(result, since) : undefined;
    // Without an answer, what is shown stays. After a trip out of the app nothing may be done with it.
    if (found === 'ended' || result.status !== 'ok' && (!shown.current || !read.current && !shown.current.get().dirty)) {
      shown.current = undefined;
      setEditing(undefined);
      if (result.status !== 'ok') setClosed(result);
    } else if (!shown.current && result.status === 'ok') setEditing(shown.current = outbox.text(current.current, result.draft, domain));
    if (result.status === 'ok') read.current = true;
    setWaiting(false);
    if (found === 'changed') setChanged(true);
    return result;
  }, [store, outbox, domain]);
  useEffect(() => {
    void load();
    return () => { latest.current++; };
  }, [load, again]);
  useRetry(cut && !!editing, useCallback(() => { void load(); }, [load]));
  // The mailbox answers again, so whatever waited for that goes now.
  useEffect(() => { if (!cut) store.wake(); }, [store, cut]);
  // Closed by the person. The lock takes the page away only while the app is out of sight.
  useEffect(() => () => { if (AppState.currentState === 'active') glance.page(newest); }, [newest]);
  const leaves = useReturned(!!props.returned, !!closed && closed.status !== 'failed', props.back);
  if (editing) return <Loaded {...props} editing={editing} unread={waiting} cut={cut} changed={changed} reload={load}
    seen={draft => { if (!waiting) glance.page(newest, draft); }} />;
  if (!closed || leaves) return <Opening />;
  return <Closed {...props} reading={closed} retry={() => { setClosed(undefined); setAgain(n => n + 1); }} />;
}

function Opening() {
  const air = useAttention();
  return <View style={{ flex: 1, backgroundColor: air.page }}><Loading /></View>;
}

function Closed({ reading, retry, back, openAttention, reconnect, target }: Props & { reading: Exclude<Reading, { status: 'ok' }>; retry: () => void }) {
  const { status } = reading;
  const reason = reading.status === 'failed' && reading.reason;
  const leave = { id: 'draft-back', label: t('Back to drafts'), press: back };
  return <Page id="draft-closed">
    {status === 'sent' ? <Centered icon={{ ios: 'checkmark.circle', android: 'check_circle' }} title={t('Already sent')} detail={t('This draft was already sent.')} action={leave} />
      : status === 'gone' ? <Centered icon={{ ios: 'tray', android: 'inbox' }} title={t('No longer a draft')} detail={gone()} action={leave} />
        : status === 'held' ? <Centered icon={{ ios: 'hourglass', android: 'hourglass_empty' }} title={t('Waiting for approval')} detail={t('This draft is waiting for approval in Attention.')}
          action={{ id: 'draft-attention', label: t('Review in Attention'), press: openAttention }} />
          : reason === 'reconnect' ? <Centered alert icon={unlinked} tone="amber" title={t('Mailbox disconnected')} detail={t('Reconnect this mailbox, then try again.')}
            action={{ id: 'draft-retry', label: t('Reconnect'), press: () => { if (!reconnect(target.mailboxId)) retry(); } }} />
            : <LoadProblem id="draft-retry" title={t('Couldn’t open this draft')} retry={retry} />}
  </Page>;
}

function Loaded({ target, editing, unread, cut, changed, reload, seen, back, reconnect, recipientDomain }: Props & {
  editing: Editing;
  /** From before the app was left. It is being read again. */
  unread: boolean;
  /** No connection. */
  cut: boolean;
  /** Since it was opened, somewhere else. */
  changed: boolean;
  reload: () => Promise<Reading>; seen: (draft: Opened) => void;
}) {
  const { store, outbox, verifyDecisions } = useDrafts();
  const typed = useSyncExternalStore(editing.subscribe, editing.get, editing.get);
  const { base: draft, next, dirty, conflict, seed, lost } = typed;
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const inline = useInlineControls(!!keyboard);
  const focused = useIsFocused();
  const navigation = useNavigation();
  const reduced = useReducedMotion();
  /** A question is about the words on screen. It's gone as soon as there are others. */
  const [asked, setAsked] = useState<{ what: Asking; seed: number }>();
  const asking = asked?.seed === seed ? asked.what : undefined;
  /** The words that have been there long enough to be read. */
  const [known, setKnown] = useState(seed);
  useEffect(() => {
    if (known === seed) return;
    const timer = setTimeout(() => setKnown(seed), glanced);
    return () => clearTimeout(timer);
  }, [known, seed]);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  /** What looking again found: nothing was sent, or nobody could tell. */
  const [found, setFound] = useState<{ text: string; calm: boolean }>();
  /** Send was tapped without anyone to send it to. */
  const [lonely, setLonely] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const people = useRef(0);
  /** To what is wrong. The buttons can be a long way below it. With large text the subject alone can fill the page. */
  const show = useCallback((field?: DraftProblem['field']) =>
    scroll.current?.scrollTo({ y: field === 'title' || people.current < 240 ? 0 : people.current, animated: !reduced }), [reduced]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { seen(draft); });
  // Another version is another email: nothing that was found out about the last one goes on.
  const [version, setVersion] = useState(draft.version);
  if (version !== draft.version) { setVersion(draft.version); setChecked(false); setFound(undefined); }

  // Saved when a field is left (in the fields themselves), after a pause, and when the app or this page is left or opens again.
  // Once the page has closed, the outbox saves it.
  useEffect(() => {
    if (!dirty) return;
    setFound(undefined);
    const timer = setTimeout(() => { void editing.flush(true); }, pause);
    return () => clearTimeout(timer);
  }, [editing, dirty, next]);
  useEffect(() => {
    void editing.flush(true);
    const listener = AppState.addEventListener('change', () => { void editing.flush(true); });
    return () => listener.remove();
  }, [editing, focused]);
  // Saved, but not given back. A mailbox that gave it a new id has it in the list, as the newest.
  useEffect(() => { if (lost) void reload().then(() => { if (alive.current && editing.get().lost) back(); }); }, [lost]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Sent, deleted or waiting for approval meanwhile: only the text is left, to copy. */
  const over = !!conflict && !conflict.latest;
  // The one time that closing the page loses something.
  usePreventRemove(dirty && over, ({ data }) => {
    haptic.warning();
    showAlert(t('Discard changes?'), t('They aren’t saved. What you typed here will be lost.'), [
      { text: t('Keep editing'), style: 'cancel' },
      { text: t('Discard'), style: 'destructive', onPress: () => { editing.drop(); navigation.dispatch(data.action); } },
    ]);
  });
  const choose = useCallback(() => {
    const { conflict } = editing.get();
    if (!conflict?.latest) return;
    haptic.warning();
    if (conflict.mine) showAlert(t('This draft changed'), t('It was also changed somewhere else. Save your text, or use the other version and lose what you typed?'), [
      { text: t('Decide later'), style: 'cancel' },
      { text: t('Save my text'), onPress: () => { void editing.keepMine(); } },
      { text: t('Use the other version'), style: 'destructive', onPress: () => editing.drop() },
    ]);
    else showAlert(t('This draft changed'), t('Your text can’t be added to the other version. Copy it if you need it.'), [
      { text: t('Not yet'), style: 'cancel' },
      { text: t('Use the other version'), style: 'destructive', onPress: () => editing.drop() },
    ]);
  }, [editing]);
  useEffect(() => { if (conflict) { Keyboard.dismiss(); choose(); } }, [conflict, choose]);
  // What belongs to a field is there, and what is tried again by itself needs nobody. The top of the page already says “Not saved”.
  const trouble = typed.mark || typed.retry ? undefined : typed.problem?.filter(line => line !== t('Not saved')).join('\n');

  const { verify, busy: verifying, error } = useVerification({ id: keyOf(target) + '/' + seed, revision: 0, simulation: false }, checkWords());
  const result = store.last(draft);
  /** Everyone who gets it, as it is on screen. */
  const everyone = [next.recipient, next.cc, next.bcc].flatMap(addresses).map(address => address.toLowerCase());
  // A refused address stays marked, also after other changes, until it is no longer among the recipients.
  const [refused, setRefused] = useState<ReturnType<typeof refusedRecipient>>();
  const [heard, setHeard] = useState<Sending>();
  if (result && result !== heard) { setHeard(result); setRefused(refusedRecipient(result)); }
  const listed = !!refused && everyone.includes(refused.address.toLowerCase());
  if (refused && !listed && result === heard && dirty) setRefused(undefined);
  useEffect(() => { if (refused) show(); }, [refused, show]);
  if (lonely && everyone.length) setLonely(false);
  const question = store.question(draft, dirty);
  const uncertain = question === 'check';
  const again = store.again(draft);
  const busy = verifying || checking || lost || unread;
  const view = asDraft(draft);
  const look = draft.formatted ? () => store.look(draft) : undefined;
  const limit = limits(draft);
  const editable = draft.canEdit && !!draft.edit;
  const verb = draft.held ? t('Ask for approval') : t('Send');

  /** Nobody waits here. The page closes at the tap, and a card on the page below it has Undo and says how it went. */
  function go(what: 'send' | 'discard', options?: SendOptions, afterQuestion = false) {
    haptic.press();
    const act = async () => {
      const pieces = [{ draft: editing.get().base, editing }];
      if (what === 'send') outbox.send(pieces, options); else outbox.discard(pieces);
      back();
      return true;
    };
    if (verifyDecisions) void verify(what === 'send' ? verb : t('Discard'), act, true, afterQuestion); else void act();
  }
  /** What is on screen is what is sent, also when it isn't saved yet. */
  function send() {
    // The page is closing already.
    if (!focused) return;
    // It may be out already. It is only sent again by the button that says so.
    if (uncertain) return void check();
    Keyboard.dismiss();
    if (conflict) return choose();
    if (!everyone.length || !editing.check()) {
      haptic.error();
      const { mark } = editing.get();
      if (!everyone.length) setLonely(true);
      if (mark?.field !== 'summary') show(mark?.field);
      return;
    }
    if (!question) return go('send');
    haptic.warning();
    setAsked({ what: question, seed });
  }
  function discard() {
    if (!focused) return;
    Keyboard.dismiss();
    if (conflict) return choose();
    go('discard');
  }
  async function check() {
    feedback();
    setChecking(true);
    setFound(undefined);
    const now = await reload();
    if (!alive.current) return;
    setChecking(false);
    if (now.status === 'failed') setFound({ text: t('Couldn’t check. Check your connection and try again.'), calm: false });
    if (now.status !== 'ok' || now.draft.version !== draft.version) return;
    if (now.draft.unconfirmed) setChecked(true);
    else setFound({ text: t('This email wasn’t sent. You can send it now.'), calm: true });
  }

  /** One thing at a time, each in its own place: in the field it is about, or right above the buttons. */
  const wrong: DraftProblem | undefined = typed.mark ?? (lonely ? { field: 'recipient', reason: t('Add a recipient in To.') } : listed ? refused : undefined);
  const told = sendMessage(result, { open: uncertain, checked, again: !!again });
  // Red is for an email that certainly didn't go out.
  const certain = result && result.status !== 'uncertain' && told === sendProblem(result) ? result : undefined;
  const refusedNow = certain?.status === 'refused' ? certain : undefined;
  const said = refusedNow && refusal(refusedNow);
  // In its field already, or taken away since.
  const elsewhere = !!refusedNow && !!refusedRecipient(refusedNow) && (listed || dirty) || cut && refusedNow?.detail?.code === 'offline';
  const about: { text: string; said?: string; color?: string } | undefined = trouble ? { text: trouble } : found && !found.calm ? found
    : told && !elsewhere ? said ? { text: said.reason, said: said.said } : { text: told, color: certain ? undefined : air.amber }
      : told ? undefined : error ? { text: error } : found && { text: found.text, color: air.body };
  const disconnected = typed.disconnected || result?.status === 'refused' && result.reason === 'reconnect';
  const controls = (draft.canSend || draft.canDiscard || !!about) && <ReviewControls approval={uncertain ? t('Check again') : question === 'anyway' ? t('Send anyway') : verb} decline={t('Discard')}
    ids={{ primary: 'draft-send', secondary: 'draft-discard' }} busy={busy} spinning={checking} blocked={!uncertain && (editable && !!wrong || known !== seed)} typing={!!keyboard}
    actions={{
      primary: draft.canSend && !over ? send : undefined,
      secondary: draft.canDiscard && !over ? discard : undefined,
    }}>
    {about && <ErrorText message={about.text} said={about.said} color={about.color} />}
    {!!conflict?.latest && <Action secondary testID="draft-save-retry" label={t('Choose a version')} onPress={choose} />}
    {disconnected && <Action secondary testID="draft-reconnect" label={t('Reconnect')} onPress={() => {
      feedback();
      if (!reconnect(draft.mailboxId)) { void reload(); void editing.flush(); }
    }} />}
    {uncertain && again && draft.canSend && !busy && !wrong && <Action secondary testID="draft-send-again" label={t('Not in Sent? Send again')}
      onPress={() => { haptic.warning(); setAsked({ what: 'again', seed }); }} />}
    {draft.held && draft.canSend && <Text style={[s.note, { color: air.muted }]}>{t('Someone who can approve for this mailbox decides before it’s sent.')}</Text>}
    {!draft.canSend && draft.canEdit && draft.text !== null &&
      <Text style={[s.note, { color: air.muted }]}>{t('You don’t have permission to send from this mailbox.')}</Text>}
  </ReviewControls>;

  const card = sendCard({ ...next, title: subjectOf({ subject: next.title }) });
  const time = draft.writtenAt ? moment(draft.writtenAt) : t('Saved');
  // Android measures the keyboard from above the edge of the screen. Buttons below the page
  // keep their own room for that edge, and most of it can be behind the keyboard.
  const edge = Platform.OS === 'android' ? inset.bottom : 0;
  const covered = keyboard ? keyboard + edge - (inline ? 0 : edge || Math.max(0, inset.bottom - 12)) : 0;
  const latest = changed && <Text accessibilityRole="alert" testID="draft-changed" style={[reading.caption, { color: air.body, marginHorizontal: space[4] }]}>
    {t('This draft changed. You’re looking at the latest version.')}
  </Text>;
  return <View style={{ flex: 1, backgroundColor: air.page, paddingLeft: inset.left, paddingRight: inset.right, paddingBottom: covered }}>
    <Waiting bar shown={cut} />
    <PageScroll ref={scroll} testID="draft-review" contentInsetAdjustmentBehavior="never" contentContainerStyle={reviewPage}
      // On Android a drag would close the keyboard at once, and with it the people somebody scrolls to.
      keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}>
      {editable ? <DraftFields editing={editing} state={typed} time={time} locked={busy} domain={recipientDomain} problem={wrong} look={look} note={latest}
        people={people} onCovered={y => scroll.current?.scrollTo({ y: Math.max(0, people.current + y), animated: !reduced })} />
        : <><DraftHeading assistant={t('Draft')} time={time} title={view.title} />{latest}</>}
      {limit && <Section><Row title={limit} icon={<Mark name={{ ios: 'info.circle', android: 'info' }} />} /></Section>}
      {!editable && <DraftCard key={draft.version} draft={view} formatted={look} problem={wrong} notice={draft.text === null ? t('Can’t be shown here') : !draft.text.trim() ? t('No text yet') : undefined} />}
      {!!draft.replyTo.length && <Section><Row title={t('Replies go to')} detail={draft.replyTo.join(', ')} /></Section>}
      {!!draft.attachments.length && <Section label={t('Attachments')}>
        <FileRows id="draft-file" files={store.files(draft)} changed={() => void reload()} />
      </Section>}
      {inline && controls}
    </PageScroll>
    {!inline && controls}
    {focused && !busy && asking && <DecisionPrompt destructive={false}
      title={asking === 'again' ? t('Send this email again?') : draft.held ? t('Ask for approval?') : t('Send this email?')}
      action={asking === 'anyway' ? t('Send anyway') : asking === 'again' ? t('Send again') : verb} cancel={() => setAsked(undefined)}
      email={{ ...card, detail: [card.detail, draft.replyTo.length ? t('Replies go to') + ' ' + draft.replyTo.join(', ') : '',
        draft.attachments.length ? t('Attachments') + ': ' + draft.attachments.map(file => file.name).join(', ') : ''].filter(Boolean).join('\n') }}
      details={[asking === 'anyway' && result ? sendProblem(result) : '',
        store.doubt(draft) === 'open' && !dirty ? t('We couldn’t confirm the first send. If it did go out, everyone gets this email twice.')
          : store.doubt(draft) ? t('An earlier version of this email may already have been sent. Check Sent in your mail app first.') : ''].filter(Boolean).join('\n\n')}
      confirm={() => { setAsked(undefined); go('send', { anyway: asking === 'anyway', again: asking === 'send' ? undefined : again }, true); }} />}
  </View>;
}

const s = StyleSheet.create({ note: { fontSize: 14, textAlign: 'center', paddingHorizontal: Platform.OS === 'android' ? 4 : 0 } });
