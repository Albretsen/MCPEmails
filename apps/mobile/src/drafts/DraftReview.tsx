import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import type { Draft } from '../approval/fixture';
import { addresses } from '../approval/addressUtils';
import { useLocalFiles } from '../approval/localFiles';
import { DraftCard, DraftHeading, ReviewControls, reviewPage, useInlineControls } from '../approval/Review';
import { sendSummary } from '../approval/sendSummary';
import { EditDraft } from '../approval/Sheets';
import { useVerification } from '../approval/useVerification';
import { feedback, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { Mark, Page, Row, Section } from '../settings/Rows';
import { Action, ErrorText } from '../ui/Air';
import type { Opened, Reading, Ref, Sending } from './contract.ts';
import { discardWords } from './Drafts';
import { useDrafts } from './Provider';
import { keyOf } from './store.ts';
import { discardResult, gone, limits, moment, saveProblem, sendProblem, size, subjectOf, unsure } from './words.ts';

type Props = {
  target: Ref;
  back: () => void;
  /** Shown on the tab, also when this page was left before the answer came. */
  report: (message: string, waiting?: boolean) => void;
  openAttention: () => void;
  reconnect: (mailboxId: string) => boolean;
  recipientDomain?: string;
};
type Asking = 'send' | 'anyway' | 'discard';

const asDraft = (draft: Opened): Draft => ({
  title: subjectOf(draft), summary: draft.text ?? '', mailbox: draft.from, recipient: draft.to.join(', '), cc: draft.cc.join(', '),
  bcc: draft.bcc.join(', '), scheduled: null, attachments: [],
});

/** One draft, read from the mailbox when opened. What is on screen is what a send or an edit is about. */
export function DraftReview(props: Props) {
  const { store } = useDrafts();
  const { target } = props;
  const [reading, setReading] = useState<Reading>();
  const [again, setAgain] = useState(0);
  /** What happened to the version that was shown before this one. */
  const [note, setNote] = useState<string>();
  /** The draft an open editor started from. Whatever is read behind it, the editor stays with everything typed in it. */
  const [editing, setEditing] = useState<Opened>();
  const latest = useRef(0);
  // A save can give the draft a new id.
  const current = useRef(target);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    const result = await store.read(current.current).catch((): Reading => ({ status: 'failed', reason: 'unavailable' }));
    if (mine === latest.current) setReading(result);
  // The route gives a new object on each render. The draft is the same one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, keyOf(target)]);
  useEffect(() => {
    current.current = target;
    setReading(undefined);
    setEditing(undefined);
    void load();
    return () => { latest.current++; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, again]);
  const draft = editing ?? (reading?.status === 'ok' ? reading.draft : undefined);
  if (draft) return <Loaded {...props} key={draft.version + again} draft={draft} note={note} explain={setNote}
    editing={!!editing} edit={on => setEditing(on ? draft : undefined)}
    found={next => { latest.current++; if (next.status === 'ok') current.current = next.draft; setReading(next); }} reload={load} />;
  if (!reading || reading.status === 'ok') return <Centered><ActivityIndicator accessibilityLabel={t('Loading')} /></Centered>;
  return <Closed {...props} reading={reading} retry={() => setAgain(n => n + 1)} />;
}

function Centered({ children }: { children: ReactNode }) {
  const air = useAttention();
  return <View style={{ flex: 1, backgroundColor: air.page, alignItems: 'center', justifyContent: 'center' }}>{children}</View>;
}

function Closed({ reading, retry, back, openAttention, reconnect, target }: Props & { reading: Exclude<Reading, { status: 'ok' }>; retry: () => void }) {
  const { status } = reading;
  const cut = status === 'failed' && reading.reason === 'reconnect';
  return <Page id="draft-closed">
    <Section>
      <Row icon={<Mark name={status === 'sent' ? { ios: 'checkmark.circle', android: 'check_circle' } : { ios: 'exclamationmark.triangle', android: 'warning' }}
        tone={status === 'sent' ? 'green' : 'amber'} />}
        title={status === 'sent' ? t('Already sent') : status === 'held' ? t('Waiting for approval') : status === 'gone' ? t('No longer a draft')
          : cut ? t('Inbox disconnected') : t('Couldn’t open this draft')}
        detail={status === 'sent' ? t('This draft was already sent.') : status === 'held' ? t('This draft is waiting for approval in Attention.')
          : status === 'gone' ? gone() : cut ? t('Reconnect this inbox, then try again.') : t('Check your connection and try again.')} />
    </Section>
    {status === 'held' && <Action testID="draft-attention" label={t('Review in Attention')} onPress={openAttention} />}
    {status === 'failed' && <Action testID="draft-retry" label={cut ? t('Reconnect') : t('Try again')}
      onPress={() => { if (!cut || !reconnect(target.mailboxId)) retry(); }} />}
    <Action secondary testID="draft-back" label={t('Back to drafts')} onPress={back} />
  </Page>;
}

function Loaded({ draft, editing, edit, found, reload, note, explain, back, report, reconnect, recipientDomain }: Props & {
  draft: Opened; editing: boolean; edit: (on: boolean) => void;
  /** What the mailbox holds now, read by a save. */
  found: (reading: Reading) => void; reload: () => Promise<void>; note?: string; explain: (note?: string) => void;
}) {
  const { store, verifyDecisions } = useDrafts();
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const inline = useInlineControls();
  const focused = useIsFocused();
  const local = useLocalFiles();
  const [asking, ask] = useState<Asking>();
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [result, setResult] = useState<Sending>();
  const [problem, setProblem] = useState<string>();
  /** The version the next save is about, and what is behind the editor after a save that failed. */
  const base = useRef(draft);
  const behind = useRef<'unknown' | 'changed'>(undefined);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const doing = useRef<'send' | 'discard'>('send');
  const { verify, busy: verifying, error } = useVerification({ id: keyOf(draft) + draft.version, revision: 0, simulation: false },
    {
      ...discardWords(),
      // Read when it's needed: a send and a discard share this one check.
      get uncertain() { return doing.current === 'send' ? unsure() : discardWords().uncertain; },
      get failed() { return doing.current === 'send' ? unsure() : discardWords().failed; },
    });
  const close = useCallback(() => ask(undefined), []);
  const uncertain = result?.status === 'uncertain' || (!result && store.unsure(draft));
  const busy = verifying || saving || checking;
  const view = asDraft(draft);
  const limit = limits(draft);
  const verb = draft.held ? t('Ask for approval') : t('Send');

  function begin(action: 'send' | 'discard') {
    doing.current = action;
    setProblem(undefined);
    explain(undefined);
  }
  function send(anyway: boolean) {
    begin('send');
    void verify(verb, async () => {
      const sent = await store.send(draft, anyway);
      if (sent.status === 'sent' || sent.status === 'held') {
        report(sent.status === 'sent' ? t('Email sent') : t('Sent for approval'), sent.status === 'held');
        if (alive.current) back();
      } else if (!alive.current) report(sendProblem(sent)!);
      else {
        setResult(sent);
        setChecked(false);
        // Shows what is there now. This never sends again.
        if (sent.status === 'changed') { explain(sendProblem(sent)!); await reload(); }
        if (sent.status === 'gone') await reload();
      }
      return true;
    }, verifyDecisions, true);
  }
  function discard() {
    begin('discard');
    void verify(t('Discard draft'), async () => {
      const results = await store.discard([draft]);
      const done = discardResult(results);
      if (done.ok || !alive.current) report(done.message);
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
    await reload();
    if (alive.current) { setChecking(false); setChecked(true); }
  }

  const message = problem ?? (uncertain ? unsure() : result ? sendProblem(result) : error ?? note);
  const primary = uncertain && !checked ? () => { feedback(); void check(); } : () => {
    feedback();
    if (draft.to.length + draft.cc.length + draft.bcc.length) ask('send');
    else setProblem(t('Add a recipient in To.'));
  };
  const controls = (draft.canSend || draft.canDiscard || !!message) && <ReviewControls approval={uncertain && !checked ? t('Check again') : verb} decline={t('Discard draft')} ids={{ primary: 'draft-send', secondary: 'draft-discard' }}
    busy={busy} spinning={busy}
    actions={{
      primary: draft.canSend ? primary : undefined,
      secondary: draft.canDiscard ? () => { feedback(); ask('discard'); } : undefined,
    }}>
    {message && <ErrorText message={message} />}
    {result?.status === 'refused' && result.reason === 'reconnect' &&
      <Action secondary testID="draft-reconnect" label={t('Reconnect')} onPress={() => { if (!reconnect(draft.mailboxId)) void reload(); }} />}
    {result?.status === 'collision' && !busy &&
      <Action secondary testID="draft-send-anyway" label={t('Send anyway')} onPress={() => ask('anyway')} />}
    {draft.held && draft.canSend && <Text style={[s.note, { color: air.muted }]}>{t('Someone who can approve for this inbox decides before it’s sent.')}</Text>}
    {!draft.canSend && draft.canEdit && draft.text !== null &&
      <Text style={[s.note, { color: air.muted }]}>{t('You don’t have permission to send from this inbox.')}</Text>}
  </ReviewControls>;

  return <View style={{ flex: 1, backgroundColor: air.page, paddingLeft: inset.left, paddingRight: inset.right }}>
    <ScrollView testID="draft-review" contentInsetAdjustmentBehavior="never" contentContainerStyle={reviewPage}>
      <DraftHeading assistant={t('Draft')} time={draft.writtenAt ? moment(draft.writtenAt) : t('Saved')} title={view.title} busy={busy}
        edit={draft.canEdit && draft.edit ? () => { feedback(); edit(true); } : undefined} />
      {limit && <Section><Row title={limit} icon={<Mark name={{ ios: 'info.circle', android: 'info' }} />} /></Section>}
      <DraftCard draft={draft.text === null ? { ...view, summary: t('Can’t be shown here') } : view} />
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
        details={view.title + '\n\n' + t('Discarded drafts move to Trash in your mailbox.')} confirm={() => { ask(undefined); discard(); }} />
      : <DecisionPrompt destructive={false} title={draft.held ? t('Ask for approval?') : t('Send this email?')}
        action={asking === 'anyway' ? t('Send anyway') : verb} cancel={close}
        details={[asking === 'anyway' && result ? sendProblem(result) : '', uncertain ? unsure() : '',
          t('From') + ' ' + draft.from, sendSummary(view),
          draft.replyTo.length ? t('Replies go to') + ' ' + draft.replyTo.join(', ') : '',
          draft.attachments.length ? t('Attachments') + ': ' + draft.attachments.map(file => file.name).join(', ') : ''].filter(Boolean).join('\n\n')}
        confirm={() => { ask(undefined); send(asking === 'anyway'); }} />)}
    {editing && draft.edit && <EditDraft draft={{ ...view, title: draft.subject }} local={local} simulation={false}
      live={{
        saving, stale: false, recipientDomain, saved: t('Draft saved.'),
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
              if (status === 'changed' && latest?.status === 'ok') base.current = latest.draft;
              behind.current = !latest ? 'unknown' : latest.status === 'ok' ? 'changed' : undefined;
              return saveProblem(status);
            }
            if (!alive.current) return;
            edit(false);
            explain(undefined);
            if (saved.draft) found({ status: 'ok', draft: saved.draft });
            // Saved, but not read back. Opening it from the list reads it again.
            else back();
          } finally { if (alive.current) setSaving(false); }
        },
      }}
      cancel={() => {
        edit(false);
        if (behind.current === 'changed') explain(t('This draft changed. You’re looking at the latest version.'));
        // The save wasn't confirmed. The mailbox says what it holds.
        if (behind.current === 'unknown') void reload();
        behind.current = undefined;
      }} save={() => {}} />}
  </View>;
}

const s = StyleSheet.create({ note: { fontSize: 14, textAlign: 'center', paddingHorizontal: Platform.OS === 'android' ? 4 : 0 } });
