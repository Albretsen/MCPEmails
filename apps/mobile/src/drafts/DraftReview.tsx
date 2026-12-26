import { useIsFocused, useNavigation, usePreventRemove } from '@react-navigation/native';
import { type ComponentRef, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Keyboard, Platform, type ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import type { Draft, DraftProblem } from '../approval/fixture';
import { DraftCard, DraftHeading, reviewPage } from '../approval/DraftCard';
import { ReviewControls, useInlineControls } from '../approval/ReviewControls';
import { sendCard } from '../approval/sendSummary';
import { useUnsaved } from '../approval/unsaved';
import { glance, usePlace } from '../navigation/place';
import { useVerification } from '../approval/useVerification';
import { feedback, success, useAttention } from '../attention/theme';
import { moment } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { Mark, Page, Row, Section, unlinked } from '../settings/Rows';
import { Action, ErrorText } from '../ui/Air';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { useRetry, Waiting } from '../ui/Waiting';
import { addresses } from '../approval/addressUtils';
import { showAlert } from '../ui/alert';
import { useReducedMotion } from '../ui/Motion';
import { PageScroll } from '../ui/PageScroll';
import { useKeyboard } from '../ui/useKeyboard';
import type { Opened, Reading, Ref, Sending } from './contract.ts';
import { DraftFields } from './DraftFields';
import { discardWords } from './Drafts';
import { Loading } from '../ui/Loading';
import { createEditing, typingKey, type Editing, type Typing } from './editing.ts';
import { useDrafts } from './Provider';
import { keyOf, type Change, type SendOptions } from './store.ts';
import { discardResult, gone, limits, refusal, refusedRecipient, sendMessage, sendProblem, size, subjectOf, unsure, unsureDiscard } from './words.ts';

type Props = {
  target: Ref;
  back: () => void;
  /** Someone was asked to approve a send. The request is in Attention. */
  waiting: () => void;
  openAttention: () => void;
  reconnect: (mailboxId: string) => boolean;
  recipientDomain?: string;
};
type Asking = 'send' | 'anyway' | 'again' | 'discard';

/** Without a pause this long, typed text is saved while the field is still open. */
const pause = 8000;

const asDraft = (draft: Opened): Draft => ({
  title: subjectOf(draft), summary: draft.text ?? '', mailbox: draft.from, recipient: draft.to.join(', '), cc: draft.cc.join(', '),
  bcc: draft.bcc.join(', '), scheduled: null, attachments: [],
});

export type { Typing };

/** `calm`: nothing failed. */
type Note = { text: string; calm?: boolean };

/** One draft. What was read ahead is on screen at once and is read again behind it. */
export function DraftReview(props: Props) {
  const { store } = useDrafts();
  const unsaved = useUnsaved();
  const place = usePlace();
  const { target, recipientDomain: domain } = props;
  const newest = 'draft/' + keyOf(target);
  /** After a short trip out of the app the draft is on screen at once, and nothing can be done with it until it is read again. */
  const [seen] = useState(() => glance.again<Opened>(newest));
  const [waiting, setWaiting] = useState(!!seen);
  const [closed, setClosed] = useState<Exclude<Reading, { status: 'ok' }>>();
  const [again, setAgain] = useState(0);
  /** What happened to the version that was shown before this one. */
  const [note, setNote] = useState<Note>();
  /** What is on screen could not be compared with the mailbox. It is tried again by itself. */
  const [cut, setCut] = useState(false);
  // A save can give the draft a new id.
  const current = useRef<Ref>(target);
  const start = useCallback((draft: Opened, typing?: Typing) => {
    let key = typingKey(draft);
    return createEditing((base: Opened, change: Change) => store.edit(base, change), { draft, typing, domain,
      keep: (base, next) => {
        const now = typingKey(base);
        if (now !== key) unsaved?.set(key, undefined);
        key = now;
        unsaved?.set(key, next);
        const { id, mailboxId } = base;
        current.current = { id, mailboxId };
        place?.set(newest, current.current);
      } });
  }, [store, unsaved, place, newest, domain]);
  const [editing, setEditing] = useState<Editing | undefined>(() => {
    current.current = place?.get<Ref>(newest) ?? target;
    // Typed before the app was locked, Android rebuilt the screens, or a save failed.
    const typing = unsaved?.get<Typing>(typingKey(current.current));
    const draft = typing?.opened ?? seen ?? store.peek(current.current);
    return draft && start(draft, typing);
  });
  const shown = useRef(editing);
  /** Read once since the page opened. */
  const read = useRef(!seen);
  const latest = useRef(0);
  /** `said`: the person has already been told that it changed. */
  const load = useCallback(async (said = false) => {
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
    } else if (!shown.current && result.status === 'ok') setEditing(shown.current = start(result.draft));
    if (result.status === 'ok') read.current = true;
    setWaiting(false);
    if (found === 'changed' && !said) setNote({ text: t('This draft changed. You’re looking at the latest version.'), calm: true });
    return result;
  }, [store, start]);
  useEffect(() => {
    void load();
    return () => { latest.current++; };
  }, [load, again]);
  useRetry(cut && !!editing, useCallback(() => { void load(); }, [load]));
  // Closed by the person. The lock takes the page away only while the app is out of sight.
  useEffect(() => () => { if (AppState.currentState === 'active') glance.page(newest); }, [newest]);
  if (editing) return <Loaded {...props} editing={editing} unread={waiting} cut={cut} note={note} explain={setNote} reload={load}
    seen={draft => { if (!waiting) glance.page(newest, draft); }} />;
  if (!closed) return <Opening />;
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

function Loaded({ editing, unread, cut, reload, note, explain, seen, back, waiting, reconnect, recipientDomain }: Props & {
  editing: Editing;
  /** From before the app was left. It is being read again. */
  unread: boolean;
  /** No connection. Send and Discard wait. */
  cut: boolean;
  reload: (said?: boolean) => Promise<Reading>; note?: Note; explain: (note?: Note) => void; seen: (draft: Opened) => void;
}) {
  const { store, state, verifyDecisions } = useDrafts();
  const typed = useSyncExternalStore(editing.subscribe, editing.get, editing.get);
  const { base: draft, dirty, conflict } = typed;
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const inline = useInlineControls(!!keyboard);
  const focused = useIsFocused();
  const navigation = useNavigation();
  const reduced = useReducedMotion();
  /** A question is about one version. It's gone as soon as the draft is another one. */
  const [asked, setAsked] = useState<{ what: Asking; version: string }>();
  const asking = asked?.version === draft.version ? asked.what : undefined;
  const ask = useCallback((what?: Asking) => setAsked(what && { what, version: editing.get().base.version }), [editing]);
  /** Saves what is on screen before it asks about a send, or waits for a save before a discard. */
  const [preparing, setPreparing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<string>();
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
  // Another version is another email: nothing that was asked or said about the last one goes on.
  const [version, setVersion] = useState(draft.version);
  if (version !== draft.version) { setVersion(draft.version); setChecked(false); setProblem(undefined); }

  // Saved when a field is left (in the fields themselves), after a pause, when the app is left and when the page closes.
  const { next } = typed;
  useEffect(() => {
    if (!dirty) return;
    explain(undefined);
    const timer = setTimeout(() => { void editing.flush(true); }, pause);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, dirty, next]);
  useEffect(() => {
    void editing.flush(true);
    const listener = AppState.addEventListener('change', () => { void editing.flush(true); });
    return () => {
      listener.remove();
      const { dirty, base } = editing.get();
      const open = AppState.currentState === 'active';
      // The text is kept, and is on screen when the draft is opened again.
      if (dirty) void editing.flush().then(saved => {
        if (!saved && open) store.notify({ subject: base.subject, message: t('Your changes aren’t saved yet. Open the draft to try again.'), keep: true, unsaved: keyOf(base), ref: { mailboxId: base.mailboxId, id: base.id } });
      });
    };
  }, [editing, store]);
  // A save that got no answer: look whether the mailbox can be reached at all. Until it can, the page says
  // that it waits, and saves by itself once it can. A save that fails for another reason isn't repeated.
  const unsavedNow = typed.phase === 'failed' && typed.retry;
  useEffect(() => { if (unsavedNow) void reload(true); }, [unsavedNow, reload]);
  const wasCut = useRef(cut);
  useEffect(() => {
    if (wasCut.current && !cut) void editing.flush(true);
    wasCut.current = cut;
  }, [cut, editing]);
  const { lost } = typed;
  // Saved, but not read back. Opening it from the list reads it again.
  useEffect(() => { if (lost) { store.notify({ subject: editing.get().base.subject, message: t('Draft saved.'), keep: false }); back(); } }, [lost]); // eslint-disable-line react-hooks/exhaustive-deps
  usePreventRemove(dirty && typed.phase === 'failed' && !typed.retry, ({ data }) => {
    showAlert(t('Discard changes?'), t('They aren’t saved. What you typed here will be lost.'), [
      { text: t('Keep editing'), style: 'cancel' },
      { text: t('Discard'), style: 'destructive', onPress: () => { editing.drop(); navigation.dispatch(data.action); } },
    ]);
  });
  const choose = useCallback(() => {
    const { conflict } = editing.get();
    if (!conflict?.latest) return;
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
  // What belongs to a field is there. The top of the page already says “Not saved”.
  // While the keyboard is open the rest waits too: above the buttons it would cover the line being written.
  const writing = unsavedNow && !!keyboard;
  const trouble = typed.mark || writing ? undefined : typed.problem?.filter(line => line !== t('Not saved')).join('\n');

  const doing = useRef<'send' | 'discard'>('send');
  const { verify, busy: verifying, error } = useVerification({ id: keyOf(draft) + draft.version, revision: 0, simulation: false },
    {
      ...discardWords(),
      // Read when it's needed: a send and a discard share this one check.
      get failed() { return doing.current === 'send' ? unsure() : discardWords().failed; },
    });
  const close = useCallback(() => ask(undefined), [ask]);
  const mark = state.sends.get(keyOf(draft));
  const sending = !!mark && !mark.result;
  const result = mark?.draft.version === draft.version ? mark.result : undefined;
  const collision = result?.status === 'collision' && !dirty;
  /** Everyone who gets it, as it is on screen. */
  const everyone = [typed.next.recipient, typed.next.cc, typed.next.bcc].flatMap(addresses).map(address => address.toLowerCase());
  // A refused address stays marked, also after other changes, until it is no longer among the recipients.
  const [refused, setRefused] = useState<ReturnType<typeof refusedRecipient>>();
  const [heard, setHeard] = useState<Sending>();
  if (result && result !== heard) { setHeard(result); setRefused(refusedRecipient(result)); }
  const listed = !!refused && everyone.includes(refused.address.toLowerCase());
  if (refused && !listed && result === heard && dirty) setRefused(undefined);
  useEffect(() => { if (refused) show(); }, [refused, show]);
  if (lonely && everyone.length) setLonely(false);
  const doubt = store.doubt(draft);
  const uncertain = doubt === 'open' && !collision && !dirty;
  const again = store.again(draft);
  const busy = verifying || preparing || checking || sending || unread;
  const view = asDraft(draft);
  const look = draft.formatted ? () => store.look(draft) : undefined;
  const limit = limits(draft);
  const editable = draft.canEdit && !!draft.edit;
  const over = !!conflict && !conflict.latest;
  const verb = draft.held ? t('Ask for approval') : t('Send');

  function begin(action: 'send' | 'discard') {
    doing.current = action;
    setProblem(undefined);
    explain(undefined);
  }
  /** After the answer, also when an earlier page asked for the send. */
  const settled = useRef(async (_work: Promise<Sending>) => {});
  settled.current = async work => {
    const { status, ...sent } = await work;
    if (!alive.current) return;
    if (status === 'sent' || status === 'held') return back();
    setChecked(false);
    // Shows what is there now. This never sends again.
    if (status === 'changed') { explain({ text: sendProblem({ status, ...sent } as Sending)! }); await reload(true); }
    if (status === 'gone') await reload();
  };
  useEffect(() => {
    const leave = store.watch(draft);
    const running = store.running(draft);
    if (running) void settled.current(running);
    return leave;
  // A save can give the draft a new id, and a send is of one version.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, keyOf(draft)]);
  // While a send or a discard is being decided, no save makes another version of the draft.
  const deciding = asking === 'discard' || verifying || sending;
  useEffect(() => {
    editing.pause(deciding);
    if (!deciding) void editing.flush(true);
  }, [editing, deciding]);
  function send(options: SendOptions) {
    // Nobody confirmed what was typed since.
    if (editing.get().dirty) return void prepare('send');
    begin('send');
    void verify(verb, async () => {
      const work = store.send(draft, options);
      void work.then(sent => {
        if (sent.status === 'sent') success();
        if (sent.status === 'held') waiting();
      });
      await settled.current(work);
      return true;
    }, verifyDecisions, true);
  }
  function discard() {
    begin('discard');
    void verify(t('Discard draft'), async () => {
      const results = await store.discard([draft]);
      const done = discardResult(results);
      if (done.ok) editing.drop();
      if (done.ok || !alive.current) store.notify({ subject: draft.subject, message: done.message, keep: !done.ok, ...(done.ok ? {} : { ref: { mailboxId: draft.mailboxId, id: draft.id } }) });
      if (!alive.current) return true;
      // Once the page knows that nothing is left to save.
      if (done.ok) setTimeout(back);
      // Shows what is there now. Nothing is discarded without another tap.
      else if (results[0].status === 'changed') { explain({ text: done.message }); await reload(true); }
      else setProblem(done.message);
      return true;
    }, verifyDecisions, true);
  }
  async function check() {
    setChecking(true);
    setProblem(undefined);
    const now = await reload();
    if (!alive.current) return;
    setChecking(false);
    if (now.status === 'failed') setProblem(t('Couldn’t check. Check your connection and try again.'));
    if (now.status !== 'ok') return;
    if (now.draft.version !== draft.version) return;
    if (now.draft.unconfirmed) setChecked(true);
    else explain({ text: t('This email wasn’t sent. You can send it now.'), calm: true });
  }

  /** Nothing is asked about a send before everything on screen is saved. What is sent is that saved version. */
  async function prepare(action: 'send' | 'discard') {
    feedback();
    Keyboard.dismiss();
    setProblem(undefined);
    const { next } = editing.get();
    if (action === 'send' && ![next.recipient, next.cc, next.bcc].some(list => list.trim())) { show(); return setLonely(true); }
    setPreparing(true);
    if (action === 'discard') editing.pause(true);
    const ready = action === 'send' ? await editing.settle() : (await editing.rest(), true);
    if (!alive.current) return;
    setPreparing(false);
    if (ready) return ask(action === 'send' && collision ? 'anyway' : action);
    const { conflict, mark } = editing.get();
    if (conflict) choose();
    if (mark && mark.field !== 'summary') show(mark.field);
  }

  /** One thing at a time, each in its own place: in the field it is about, or right above the buttons. */
  const wrong: DraftProblem | undefined = typed.mark ?? (lonely ? { field: 'recipient', reason: t('Add a recipient in To.') } : !sending && listed ? refused : undefined);
  const told = sending ? null : sendMessage(result, { open: uncertain, checked, again: !!again });
  const refusedNow = result?.status === 'refused' && told === sendProblem(result) ? result : undefined;
  const said = refusedNow && refusal(refusedNow);
  // In its field already, or taken away since.
  const elsewhere = !!refusedNow && !!refusedRecipient(refusedNow) && (listed || dirty) || cut && refusedNow?.detail?.code === 'offline';
  const about: { text: string; said?: string; color?: string } | undefined = trouble ? { text: trouble } : problem ? { text: problem }
    : told && !elsewhere ? said ? { text: said.reason, said: said.said } : { text: told, color: uncertain && result?.status !== 'collision' ? air.amber : undefined }
      : told ? undefined : error ? { text: error } : note && { text: note.text, color: note.calm ? air.body : undefined };
  const blocked = !uncertain && editable && !!wrong;
  const primary = uncertain ? () => { feedback(); void check(); } : () => { void prepare('send'); };
  const controls = (draft.canSend || draft.canDiscard || !!about) && <ReviewControls approval={sending ? t('Sending…') : preparing && typed.phase === 'saving' ? t('Saving…') : uncertain ? t('Check again') : collision ? t('Send anyway') : verb} decline={t('Discard draft')} ids={{ primary: 'draft-send', secondary: 'draft-discard' }}
    busy={busy || cut} spinning={busy} blocked={blocked} typing={!!keyboard}
    actions={{
      // Sent, deleted or waiting for approval meanwhile: only the text is left, to copy.
      primary: draft.canSend && !over ? primary : undefined,
      secondary: draft.canDiscard && !over ? () => { void prepare('discard'); } : undefined,
    }}>
    {about && <ErrorText message={about.text} said={about.said} color={about.color} />}
    {!busy && !writing && typed.phase === 'failed' && (typed.retry || !!conflict?.latest) && <Action secondary testID="draft-save-retry"
      label={typed.retry ? t('Try again') : t('Choose a version')} onPress={() => { feedback(); if (typed.retry) void editing.flush(); else choose(); }} />}
    {result?.status === 'refused' && result.reason === 'reconnect' &&
      <Action secondary testID="draft-reconnect" label={t('Reconnect')} onPress={() => { if (!reconnect(draft.mailboxId)) void reload(); }} />}
    {uncertain && again && draft.canSend && !busy && !cut && !wrong &&
      <Action secondary testID="draft-send-again" label={t('Not in Sent? Send again')} onPress={() => { feedback(); ask('again'); }} />}
    {draft.held && draft.canSend && <Text style={[s.note, { color: air.muted }]}>{t('Someone who can approve for this mailbox decides before it’s sent.')}</Text>}
    {!draft.canSend && draft.canEdit && draft.text !== null &&
      <Text style={[s.note, { color: air.muted }]}>{t('You don’t have permission to send from this mailbox.')}</Text>}
  </ReviewControls>;

  const card = sendCard(view);
  const time = draft.writtenAt ? moment(draft.writtenAt) : t('Saved');
  // Android measures the keyboard from above the edge of the screen. Buttons below the page
  // keep their own room for that edge, and most of it can be behind the keyboard.
  const edge = Platform.OS === 'android' ? inset.bottom : 0;
  const covered = keyboard ? keyboard + edge - (inline ? 0 : edge || Math.max(0, inset.bottom - 12)) : 0;
  return <View style={{ flex: 1, backgroundColor: air.page, paddingLeft: inset.left, paddingRight: inset.right, paddingBottom: covered }}>
    <Waiting shown={cut} />
    <PageScroll ref={scroll} testID="draft-review" contentInsetAdjustmentBehavior="never" contentContainerStyle={reviewPage}
      keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
      {editable ? <DraftFields editing={editing} state={typed} time={time} locked={busy} domain={recipientDomain} problem={wrong} people={people} look={look} />
        : <DraftHeading assistant={t('Draft')} time={time} title={view.title} />}
      {limit && <Section><Row title={limit} icon={<Mark name={{ ios: 'info.circle', android: 'info' }} />} /></Section>}
      {!editable && <DraftCard key={draft.version} draft={view} formatted={look} problem={wrong} notice={draft.text === null ? t('Can’t be shown here') : !draft.text.trim() ? t('No text yet') : undefined} />}
      {!!draft.replyTo.length && <Section><Row title={t('Replies go to')} detail={draft.replyTo.join(', ')} /></Section>}
      {!!draft.attachments.length && <Section label={t('Attachments')} note={t('Open the files in your mail app.')}>
        {draft.attachments.map((file, i) => <Row key={i} title={file.name} detail={size(file.size)}
          icon={<Mark name={{ ios: 'paperclip', android: 'attach_file' }} />} />)}
      </Section>}
      {inline && controls}
    </PageScroll>
    {!inline && controls}
    {focused && !busy && asking && (asking === 'discard'
      ? <DecisionPrompt destructive title={t('Discard this draft?')} action={t('Discard draft')} cancel={close}
        email={{ subject: view.title, detail: view.recipient ? t('To') + ' ' + view.recipient : undefined, icon: 'bin' }}
        details={(doubt === 'open' ? unsureDiscard() + '\n\n' : doubt ? t('An earlier version of this email may already have been sent. Check Sent in your mail app first.') + '\n\n' : '') + t('Discarded drafts move to Trash in your mailbox.')} confirm={() => { ask(undefined); discard(); }} />
      : <DecisionPrompt destructive={false} title={asking === 'again' ? t('Send this email again?') : draft.held ? t('Ask for approval?') : t('Send this email?')}
        action={asking === 'anyway' ? t('Send anyway') : asking === 'again' ? t('Send again') : verb} cancel={close}
        email={{ ...card, detail: [card.detail, draft.replyTo.length ? t('Replies go to') + ' ' + draft.replyTo.join(', ') : '',
          draft.attachments.length ? t('Attachments') + ': ' + draft.attachments.map(file => file.name).join(', ') : ''].filter(Boolean).join('\n') }}
        details={[asking === 'anyway' && result ? sendProblem(result) : '',
          doubt === 'open' ? t('We couldn’t confirm the first send. If it did go out, everyone gets this email twice.')
            : doubt === 'earlier' ? t('An earlier version of this email may already have been sent. Check Sent in your mail app first.') : '',
          draft.subject.trim() ? '' : t('This email has no subject.'), draft.text?.trim() ? '' : t('This email has no text.')].filter(Boolean).join('\n\n') || undefined}
        confirm={() => { ask(undefined); send({ anyway: asking === 'anyway', again: asking === 'send' ? undefined : again }); }} />)}
  </View>;
}

const s = StyleSheet.create({ note: { fontSize: 14, textAlign: 'center', paddingHorizontal: Platform.OS === 'android' ? 4 : 0 } });
