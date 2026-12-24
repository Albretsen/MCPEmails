import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import type { Draft } from '../approval/fixture';
import { addresses } from '../approval/addressUtils';
import { useLocalFiles } from '../approval/localFiles';
import { DraftCard, DraftHeading, ReviewControls, reviewPage, useInlineControls } from '../approval/Review';
import { sendSummary } from '../approval/sendSummary';
import { EditDraft } from '../approval/Sheets';
import { useUnsaved } from '../approval/unsaved';
import { glance, usePlace } from '../navigation/place';
import { useVerification } from '../approval/useVerification';
import { feedback, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { Mark, Page, Row, Section } from '../settings/Rows';
import { Action, ErrorText } from '../ui/Air';
import type { Opened, Reading, Ref, Sending } from './contract.ts';
import { discardWords, Waiting } from './Drafts';
import { useDrafts } from './Provider';
import { keyOf, type SendOptions } from './store.ts';
import { discardResult, gone, limits, moment, saveProblem, sendMessage, sendProblem, size, subjectOf, unsure, unsureDiscard } from './words.ts';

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

const asDraft = (draft: Opened): Draft => ({
  title: subjectOf(draft), summary: draft.text ?? '', mailbox: draft.from, recipient: draft.to.join(', '), cc: draft.cc.join(', '),
  bcc: draft.bcc.join(', '), scheduled: null, attachments: [],
});

/** An open editor: what it started from, what the next save is about and what is typed. */
export type Typing = { opened: Opened; base: Opened; next: Draft };

/** One draft, read from the mailbox when opened. What is on screen is what a send or an edit is about. */
export function DraftReview(props: Props) {
  const { store } = useDrafts();
  const unsaved = useUnsaved();
  const place = usePlace();
  const { target } = props;
  const newest = 'draft/' + keyOf(target);
  /** After a short trip out of the app the draft is on screen at once, and nothing can be done with it until it is read again. */
  const [seen] = useState(() => glance.again<Opened>(newest));
  const [reading, setReading] = useState<Reading | undefined>(seen && { status: 'ok', draft: seen });
  const [waiting, setWaiting] = useState(!!seen);
  const [again, setAgain] = useState(0);
  /** What happened to the version that was shown before this one. */
  const [note, setNote] = useState<string>();
  const [saved, setSaved] = useState(false);
  /** Typed before the app was locked, or Android rebuilt the screens. */
  const [typing] = useState(() => unsaved?.get<Typing>('draft/' + keyOf(target)));
  /** The draft an open editor started from. Whatever is read behind it, the editor stays with everything typed in it. */
  const [editing, setEditing] = useState(typing?.opened);
  const latest = useRef(0);
  // A save can give the draft a new id.
  const current = useRef<Ref>(target);
  /** `quiet`: without an answer, what is shown stays. */
  const load = useCallback(async (quiet = false) => {
    const mine = ++latest.current;
    const result = await store.read(current.current).catch((): Reading => ({ status: 'failed', reason: 'unavailable' }));
    if (mine === latest.current && !(quiet && result.status === 'failed')) { setReading(result); setWaiting(false); }
    return result;
  // The route gives a new object on each render. The draft is the same one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, keyOf(target)]);
  useEffect(() => {
    current.current = place?.get<Ref>(newest) ?? target;
    if (!seen || again) setReading(undefined);
    void load().then(result => {
      if (seen && !again && result.status === 'ok' && result.draft.version !== seen.version) setNote(t('This draft changed. You’re looking at the latest version.'));
    });
    return () => { latest.current++; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, again]);
  useEffect(() => {
    if (!waiting) glance.page(newest, reading?.status === 'ok' ? reading.draft : undefined);
  }, [newest, reading, waiting]);
  // Closed by the person. The lock takes the page away only while the app is out of sight.
  useEffect(() => () => { if (AppState.currentState === 'active') glance.page(newest); }, [newest]);
  const draft = editing ?? (reading?.status === 'ok' ? reading.draft : undefined);
  if (draft) return <Loaded {...props} key={draft.version + again} draft={draft} unread={waiting && !editing} note={note} explain={setNote} typing={typing}
    saved={saved} setSaved={setSaved} editing={!!editing} edit={on => setEditing(on ? draft : undefined)}
    found={next => { latest.current++; if (next.status === 'ok') {
      const { id, mailboxId } = current.current = next.draft;
      place?.set(newest, { id, mailboxId });
    } setReading(next); setWaiting(false); }} reload={load} />;
  if (!reading || reading.status === 'ok') return <Opening />;
  return <Closed {...props} reading={reading} retry={() => setAgain(n => n + 1)} />;
}

function Opening() {
  const air = useAttention();
  return <View style={{ flex: 1, backgroundColor: air.page, alignItems: 'center', justifyContent: 'center' }}><Waiting /></View>;
}

function Closed({ reading, retry, back, openAttention, reconnect, target }: Props & { reading: Exclude<Reading, { status: 'ok' }>; retry: () => void }) {
  const { status } = reading;
  const cut = status === 'failed' && reading.reason === 'reconnect';
  return <Page id="draft-closed">
    <Section>
      <Row icon={<Mark name={status === 'sent' ? { ios: 'checkmark.circle', android: 'check_circle' } : { ios: 'exclamationmark.triangle', android: 'warning' }}
        tone={status === 'sent' ? 'green' : 'amber'} />}
        title={status === 'sent' ? t('Already sent') : status === 'held' ? t('Waiting for approval') : status === 'gone' ? t('No longer a draft')
          : cut ? t('Mailbox disconnected') : t('Couldn’t open this draft')}
        detail={status === 'sent' ? t('This draft was already sent.') : status === 'held' ? t('This draft is waiting for approval in Attention.')
          : status === 'gone' ? gone() : cut ? t('Reconnect this mailbox, then try again.') : t('Check your connection and try again.')} />
    </Section>
    {status === 'held' && <Action testID="draft-attention" label={t('Review in Attention')} onPress={openAttention} />}
    {status === 'failed' && <Action testID="draft-retry" label={cut ? t('Reconnect') : t('Try again')}
      onPress={() => { if (!cut || !reconnect(target.mailboxId)) retry(); }} />}
    <Action secondary testID="draft-back" label={t('Back to drafts')} onPress={back} />
  </Page>;
}

function Loaded({ draft, unread, editing, edit, found, reload, note, explain, typing, saved, setSaved, back, waiting, reconnect, recipientDomain }: Props & {
  draft: Opened; editing: boolean;
  /** From before the app was left. It is being read again. */
  unread: boolean; edit: (on: boolean) => void;
  /** What the mailbox holds now, read by a save. */
  found: (reading: Reading) => void; reload: (quiet?: boolean) => Promise<Reading>; note?: string;
  typing?: Typing; saved: boolean; setSaved: (saved: boolean) => void; explain: (note?: string) => void;
}) {
  const { store, state, verifyDecisions } = useDrafts();
  const unsaved = useUnsaved();
  const kept = 'draft/' + keyOf(draft);
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const inline = useInlineControls();
  const focused = useIsFocused();
  const local = useLocalFiles();
  const [asking, ask] = useState<Asking>();
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<string>();
  /** The version the next save is about, and what is behind the editor after a save that failed. */
  const base = useRef(typing?.opened === draft ? typing.base : draft);
  const behind = useRef<'unknown' | 'changed'>(undefined);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const doing = useRef<'send' | 'discard'>('send');
  const { verify, busy: verifying, error } = useVerification({ id: keyOf(draft) + draft.version, revision: 0, simulation: false },
    {
      ...discardWords(),
      // Read when it's needed: a send and a discard share this one check.
      get failed() { return doing.current === 'send' ? unsure() : discardWords().failed; },
    });
  const close = useCallback(() => ask(undefined), []);
  const mark = state.sends.get(keyOf(draft));
  const sending = !!mark && !mark.result;
  const result = mark?.draft.version === draft.version ? mark.result : undefined;
  const collision = result?.status === 'collision';
  const doubt = store.doubt(draft);
  const uncertain = doubt === 'open' && !collision;
  const again = store.again(draft);
  const busy = verifying || saving || checking || sending || unread;
  const view = asDraft(draft);
  const limit = limits(draft);
  const verb = draft.held ? t('Ask for approval') : t('Send');

  function begin(action: 'send' | 'discard') {
    doing.current = action;
    setProblem(undefined);
    explain(undefined);
    setSaved(false);
  }
  /** After the answer, also when an earlier page asked for the send. */
  const settled = useRef(async (_work: Promise<Sending>) => {});
  settled.current = async work => {
    const { status, ...sent } = await work;
    if (!alive.current) return;
    if (status === 'sent' || status === 'held') return back();
    setChecked(false);
    // Shows what is there now. This never sends again.
    if (status === 'changed') { explain(sendProblem({ status, ...sent } as Sending)!); await reload(); }
    if (status === 'gone') await reload();
  };
  useEffect(() => {
    const leave = store.watch(draft);
    const running = store.running(draft);
    if (running) void settled.current(running);
    return leave;
  // The page starts over with each version.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);
  function send(options: SendOptions) {
    begin('send');
    void verify(verb, async () => {
      const work = store.send(draft, options);
      void work.then(sent => { if (sent.status === 'held') waiting(); });
      await settled.current(work);
      return true;
    }, verifyDecisions, true);
  }
  function discard() {
    begin('discard');
    void verify(t('Discard draft'), async () => {
      const results = await store.discard([draft]);
      const done = discardResult(results);
      if (done.ok || !alive.current) store.notify({ subject: draft.subject, message: done.message, keep: !done.ok });
      if (!alive.current) return true;
      if (done.ok) back();
      // Shows what is there now. Nothing is discarded without another tap.
      else if (results[0].status === 'changed') { explain(done.message); await reload(); }
      else setProblem(done.message);
      return true;
    }, verifyDecisions, true);
  }
  async function check() {
    setChecking(true);
    setProblem(undefined);
    const now = await reload(true);
    if (!alive.current) return;
    setChecking(false);
    if (now.status === 'failed') setProblem(t('Couldn’t check. Check your connection and try again.'));
    if (now.status !== 'ok') return;
    if (now.draft.version !== draft.version) explain(t('This draft changed. You’re looking at the latest version.'));
    else if (now.draft.unconfirmed) setChecked(true);
    else explain(t('This email wasn’t sent. You can send it now.'));
  }

  const message = problem ?? (sending ? null : sendMessage(result, { open: uncertain, checked, again: !!again }) ?? error ?? note);
  const primary = uncertain ? () => { feedback(); void check(); } : () => {
    feedback();
    if (draft.to.length + draft.cc.length + draft.bcc.length) ask(collision ? 'anyway' : 'send');
    else setProblem(t('Add a recipient in To.'));
  };
  const controls = (draft.canSend || draft.canDiscard || !!message) && <ReviewControls approval={sending ? t('Sending…') : uncertain ? t('Check again') : collision ? t('Send anyway') : verb} decline={t('Discard draft')} ids={{ primary: 'draft-send', secondary: 'draft-discard' }}
    busy={busy} spinning={busy}
    actions={{
      primary: draft.canSend ? primary : undefined,
      secondary: draft.canDiscard ? () => { feedback(); ask('discard'); } : undefined,
    }}>
    {message && <ErrorText message={message} />}
    {result?.status === 'refused' && result.reason === 'reconnect' &&
      <Action secondary testID="draft-reconnect" label={t('Reconnect')} onPress={() => { if (!reconnect(draft.mailboxId)) void reload(); }} />}
    {uncertain && again && draft.canSend && !busy &&
      <Action secondary testID="draft-send-again" label={t('Not in Sent? Send again')} onPress={() => { feedback(); ask('again'); }} />}
    {draft.held && draft.canSend && <Text style={[s.note, { color: air.muted }]}>{t('Someone who can approve for this mailbox decides before it’s sent.')}</Text>}
    {!draft.canSend && draft.canEdit && draft.text !== null &&
      <Text style={[s.note, { color: air.muted }]}>{t('You don’t have permission to send from this mailbox.')}</Text>}
  </ReviewControls>;

  return <View style={{ flex: 1, backgroundColor: air.page, paddingLeft: inset.left, paddingRight: inset.right }}>
    <ScrollView testID="draft-review" contentInsetAdjustmentBehavior="never" contentContainerStyle={reviewPage}>
      <DraftHeading assistant={t('Draft')} time={saved ? t('Draft saved.') : draft.writtenAt ? moment(draft.writtenAt) : t('Saved')} title={view.title} busy={busy}
        edit={draft.canEdit && draft.edit && !unread ? () => { feedback(); edit(true); } : undefined} />
      {limit && <Section><Row title={limit} icon={<Mark name={{ ios: 'info.circle', android: 'info' }} />} /></Section>}
      <DraftCard draft={view} notice={draft.text === null ? t('Can’t be shown here') : !draft.text.trim() ? t('No text yet') : undefined} />
      {!!draft.replyTo.length && <Section><Row title={t('Replies go to')} detail={draft.replyTo.join(', ')} /></Section>}
      {!!draft.attachments.length && <Section label={t('Attachments')} note={t('Open the files in your mail app.')}>
        {draft.attachments.map((file, i) => <Row key={i} title={file.name} detail={size(file.size)}
          icon={<Mark name={{ ios: 'paperclip', android: 'attach_file' }} />} />)}
      </Section>}
      {inline && controls}
    </ScrollView>
    {!inline && controls}
    {focused && !busy && asking && (asking === 'discard'
      ? <DecisionPrompt destructive title={t('Discard this draft?')} action={t('Discard draft')} cancel={close}
        details={view.title + '\n\n' + (doubt === 'open' ? unsureDiscard() + '\n\n' : doubt ? t('An earlier version of this email may already have been sent. Check Sent in your mail app first.') + '\n\n' : '') + t('Discarded drafts move to Trash in your mailbox.')} confirm={() => { ask(undefined); discard(); }} />
      : <DecisionPrompt destructive={false} title={asking === 'again' ? t('Send this email again?') : draft.held ? t('Ask for approval?') : t('Send this email?')}
        action={asking === 'anyway' ? t('Send anyway') : asking === 'again' ? t('Send again') : verb} cancel={close}
        details={[asking === 'anyway' && result ? sendProblem(result) : '',
          doubt === 'open' ? t('We couldn’t confirm the first send. If it did go out, everyone gets this email twice.')
            : doubt === 'earlier' ? t('An earlier version of this email may already have been sent. Check Sent in your mail app first.') : '',
          draft.subject.trim() ? '' : t('This email has no subject.'), draft.text?.trim() ? '' : t('This email has no text.'),
          t('From') + ' ' + draft.from, sendSummary(view),
          draft.replyTo.length ? t('Replies go to') + ' ' + draft.replyTo.join(', ') : '',
          draft.attachments.length ? t('Attachments') + ': ' + draft.attachments.map(file => file.name).join(', ') : ''].filter(Boolean).join('\n\n')}
        confirm={() => { ask(undefined); send({ anyway: asking === 'anyway', again: asking === 'send' ? undefined : again }); }} />)}
    {editing && draft.edit && <EditDraft draft={{ ...view, title: draft.subject }} local={local} simulation={false}
      live={{
        saving, stale: false, recipientDomain, unfinished: true,
        typed: typing?.opened === draft ? typing.next : undefined,
        keep: next => unsaved?.set(kept, next && { opened: draft, base: base.current, next }), saved: t('Draft saved.'),
        held: { body: draft.edit.body ?? draft.text ?? '',
          ...(draft.edit.body !== null && draft.edit.signature ? { signature: draft.edit.signature } : {}),
          ...(draft.edit.body !== null && draft.edit.quote ? { quote: draft.edit.quote } : {}),
          ...(draft.attachments.length ? { files: draft.attachments.map(file => file.name) } : {}),
          fixed: ['attachments', 'schedule', ...(draft.edit.body === null ? ['body'] : [])] },
        save: async next => {
          setSaving(true);
          try {
            const saved = await store.edit(base.current, { to: addresses(next.recipient), cc: addresses(next.cc), bcc: addresses(next.bcc),
              subject: next.title, ...(draft.edit?.body === null ? {} : { body: next.summary }) });
            if (saved.status !== 'saved') {
              const { latest, status } = saved;
              if (alive.current && latest) found(latest);
              if (status === 'changed' && latest?.status === 'ok') {
                base.current = latest.draft;
                unsaved?.set(kept, { opened: draft, base: latest.draft, next });
              }
              behind.current = !latest ? 'unknown' : latest.status === 'ok' ? 'changed' : undefined;
              return saveProblem(status);
            }
            if (!alive.current) return;
            unsaved?.set(kept, undefined);
            edit(false);
            explain(undefined);
            setSaved(true);
            if (saved.draft) found({ status: 'ok', draft: saved.draft });
            // Saved, but not read back. Opening it from the list reads it again.
            else back();
          } finally { if (alive.current) setSaving(false); }
        },
      }}
      cancel={() => {
        unsaved?.set(kept, undefined);
        edit(false);
        if (behind.current === 'changed') explain(t('This draft changed. You’re looking at the latest version.'));
        // The save wasn't confirmed. The mailbox says what it holds.
        if (behind.current === 'unknown') void reload();
        behind.current = undefined;
      }} save={() => {}} />}
  </View>;
}

const s = StyleSheet.create({ note: { fontSize: 14, textAlign: 'center', paddingHorizontal: Platform.OS === 'android' ? 4 : 0 } });
