import { t, dateLocale } from '../i18n/index.ts';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useIsFocused } from '@react-navigation/native';
import { useLayoutEffect, useRef, useState } from 'react';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import { AppState, Platform, Text, View } from 'react-native';
import { formatSchedule, tomorrowAtNine } from '../approval/scheduleUtils';
import { useVerification } from '../approval/useVerification';
import { useAttention } from '../attention/theme';
import { Mark, Row, Section } from '../settings/Rows';
import type { ActivityCommand, ActivityEntry, AppData } from '../settings/contract';
import { Action, ErrorText } from '../ui/Air';
import type { AboutEmail } from '../ui/Question';
import { needsTime, permitted, renewalHolds, scheduleIssue, stillCurrent } from './timeline';

export type DetailProps = {
  data: AppData; entry: ActivityEntry | undefined; stale: boolean; saving: boolean; verifyDecisions: boolean;
  act: (command: ActivityCommand) => Promise<boolean>; back: () => void;
  review?: () => void; // The request that replaced this expired one, while it waits.
};

type Current = DetailProps & { entry: ActivityEntry };
type Operation = Exclude<ActivityCommand['action'], 'renew'>;
const labels = {
  cancel: [t('Cancel this send?'), t('Cancel send'), t('Send cancelled.')],
  reschedule: [t('Change the send time?'), t('Reschedule'), t('Send time updated.')],
  retry: [t('Retry this send?'), t('Retry now'), t('Retry requested.')],
};

function Picker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const air = useAttention();
  const date = new Date(value);
  const change = (_: unknown, next: Date) => {
    const chosen = new Date(next);
    chosen.setSeconds(0, 0);
    onChange(chosen.toISOString());
  };
  return <Section label={t('New send time')} note={Intl.DateTimeFormat().resolvedOptions().timeZone}>
    {(['date', 'time'] as const).map(mode => {
      const title = mode === 'date' ? t('Date') : t('Time');
      const options = { value: date, mode, onValueChange: change,
        minimumDate: mode === 'date' ? new Date() : undefined,
        maximumDate: mode === 'date' ? new Date(Date.now() + 365 * 86400000) : undefined };
      return Platform.OS === 'ios' ?
        <Row key={mode} title={title} end={<DateTimePicker {...options} display="compact"
          themeVariant={air.dark ? 'dark' : 'light'} testID={'activity-' + mode} accessibilityLabel={mode === 'date' ? t('Send date') : t('Send time')}
          accentColor={air.blue} />} /> :
        <Row key={mode} title={title} id={'activity-' + mode} onPress={() => DateTimePickerAndroid.open(options)}
          detail={mode === 'date' ? date.toLocaleDateString(dateLocale, { dateStyle: 'medium' })
            : date.toLocaleTimeString(dateLocale, { hour: 'numeric', minute: '2-digit' })} />;
    })}
  </Section>;
}

export function Management(props: Current) {
  const { entry, data, saving, stale } = props;
  const air = useAttention();
  const focused = useIsFocused();
  const [editing, setEditing] = useState<{ version: string; value: string }>();
  const [said, setMessage] = useState<{ text: string; failed?: boolean; renewal?: boolean }>();
  const message = said?.renewal && !renewalHolds(entry, !!props.review, said.failed) ? undefined : said;
  const { verify, busy, error } = useVerification({ id: entry.id + entry.version, revision: 0, simulation: false });
  const [prompt, setPrompt] = useState<{
    command: ActivityCommand & { action: Operation }; details?: string; email: AboutEmail; confirm: () => void;
  }>();
  const blocked = saving || stale || busy || !data.canWrite;
  const visible = prompt && focused && !blocked && stillCurrent(entry, prompt.command);
  useLayoutEffect(() => { if (!visible) setPrompt(undefined); }, [visible]);
  const current = useRef<Current | undefined>(undefined);
  const writing = useRef(false);
  useLayoutEffect(() => {
    current.current = focused ? props : undefined;
    return () => { current.current = undefined; };
  });
  const conflict = editing && editing.version !== entry.version;
  const issue = editing && scheduleIssue(editing.value, entry.sendAt);

  // Sends nothing: the email goes back to Attention, where it is reviewed as usual.
  async function renew() {
    if (blocked || !focused || writing.current || conflict) return;
    const { id, mailboxId, version, createdAt } = entry;
    const command: ActivityCommand = { action: 'renew', id, mailboxId, version, createdAt,
      ...(editing ? { sendAt: editing.value } : {}) };
    if (!stillCurrent(entry, command)) return;
    setMessage(undefined);
    writing.current = true;
    let ok = false;
    try { ok = await props.act(command); }
    catch { /* The server allows one new request, so trying again is safe. */ }
    finally { writing.current = false; }
    if (!current.current) return;
    if (ok) setEditing(undefined);
    setMessage(ok ? { text: t('Waiting for approval again.'), renewal: true } :
      { text: t('Approval wasn’t requested, and nothing was sent. Try again, or ask your assistant to prepare the email again.'), failed: true, renewal: true });
  }

  function ask(action: Operation) {
    if (blocked || !focused || writing.current) return;
    const { id, mailboxId, version, createdAt } = entry;
    const command = { action, id, mailboxId, version, createdAt,
      ...(action === 'reschedule' ? { sendAt: editing?.value } : {}) };
    if (action === 'reschedule' && conflict) return;
    const [, label, success] = labels[action];
    const context = action === 'reschedule' ? formatSchedule(command.sendAt!)
      : action === 'retry' ? t('This queues another attempt right away.') : '';
    const details = data.noDelivery ? t('Staging · No email will be sent') : undefined;
    const email: AboutEmail = { subject: entry.subject || t('No subject'), icon: action === 'cancel' ? 'bin' : 'send',
      detail: [entry.recipients.length && t('To') + ' ' + entry.recipients.join(', '), context].filter(Boolean).join('\n') };
    const ready = () => {
      const latest = current.current;
      if (!latest || AppState.currentState === 'background' || writing.current) return;
      if (latest.stale || latest.saving || !latest.data.canWrite || latest.data.noDelivery !== data.noDelivery ||
          latest.data.workspaceId !== data.workspaceId || latest.data.user.id !== data.user.id ||
          !stillCurrent(latest.entry, command)) {
        setMessage({ text: t('Check the latest status and time before trying again.'), failed: true });
        return;
      }
      return latest;
    };
    async function apply() {
      const latest = ready();
      if (!latest) return false;
      writing.current = true;
      let ok = false;
      try { ok = await latest.act(command); }
      catch { /* An interrupted write has an unknown outcome. Never resubmit automatically. */ }
      finally { writing.current = false; }
      if (current.current) {
        if (ok) setEditing(undefined);
        setMessage(ok ? { text: success } :
          { text: t('Couldn’t confirm the change. Check the latest status before retrying.'), failed: true });
      }
      return ok;
    }
    setMessage(undefined);
    setPrompt({ command, details, email, confirm: () => {
      setPrompt(undefined);
      if (!ready()) return;
      if (data.noDelivery) void apply();
      else void verify(label, apply, props.verifyDecisions, true);
    } });
  }

  const allowed = (action: ActivityCommand['action']) => data.canWrite && permitted(entry, action);
  const renewing = allowed('renew');
  const connected = data.mailboxes.some(box => box.id === entry.mailboxId && box.status === 'active');
  const controls = allowed('reschedule') || allowed('cancel') || allowed('retry');
  if (!controls && !(renewing && connected) && !props.review && !editing && !message && !error) return null;
  return <View style={{ gap: 12 }}>
    {visible && prompt && <DecisionPrompt title={labels[prompt.command.action][0]}
      action={labels[prompt.command.action][1]} details={prompt.details} email={prompt.email} cancelLabel={t('Go back')}
      destructive={prompt.command.action === 'cancel'} confirm={prompt.confirm} cancel={() => setPrompt(undefined)} />}
    {message && (message.failed ? <ErrorText message={message.text} /> :
      <Text accessibilityLiveRegion="polite" style={{ color: air.green, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{message.text}</Text>)}
    {error && !message && <ErrorText message={error} />}
    {editing ? <>
      {conflict || !(renewing || allowed('reschedule')) ?
        <ErrorText message={t('This send changed while you were editing. Close the picker to review the latest details.')} /> :
        <>
          <Picker value={editing.value} onChange={value => setEditing({ ...editing, value })} />
          {issue && <Text style={{ color: air.muted }}>{issue}</Text>}
          <Action label={renewing ? t('Request approval again') : t('Save new time')} testID="activity-save-time" disabled={blocked || !!issue}
            busy={saving || busy} onPress={() => { if (renewing) void renew(); else ask('reschedule'); }} />
        </>}
      <Action secondary label={t('Close picker')} testID="activity-close-time" disabled={saving || busy} onPress={() => setEditing(undefined)} />
    </> : props.review ? <Section>
      <Row id="activity-review" title={t('Review request')} tone="blue" onPress={props.review}
        icon={<Mark name={{ ios: 'envelope.open', android: 'drafts' }} />} />
    </Section> : renewing && connected ? <Section note={needsTime(entry)
      ? t('The send time has passed, so choose a new one. Nothing is sent until the email is approved.')
      : t('Puts this email back in Attention for a decision. Nothing is sent until it is approved.')}>
      <Row id="activity-renew" title={t('Request approval again')} tone="blue" disabled={blocked}
        icon={<Mark name={{ ios: 'arrow.clockwise', android: 'refresh' }} />}
        onPress={() => {
          setMessage(undefined);
          if (needsTime(entry)) setEditing({ version: entry.version, value: tomorrowAtNine() });
          else void renew();
        }} />
    </Section> : controls && <Section note={data.noDelivery ? t('Staging · No email will be sent') : undefined}>
      {allowed('reschedule') && <Row id="activity-reschedule" title={t('Reschedule')} tone="blue" disabled={blocked}
        icon={<Mark name={{ ios: 'calendar', android: 'calendar_today' }} />}
        onPress={() => {
          setMessage(undefined);
          setEditing({ version: entry.version, value: entry.sendAt && Date.parse(entry.sendAt) > Date.now()
            ? new Date(entry.sendAt).toISOString() : tomorrowAtNine() });
        }} />}
      {allowed('retry') && <Row id="activity-retry" title={t('Retry send')} tone="blue" disabled={blocked}
        icon={<Mark name={{ ios: 'arrow.clockwise', android: 'refresh' }} />} onPress={() => ask('retry')} />}
      {allowed('cancel') && <Row id="activity-cancel" title={t('Cancel send')} tone="error" disabled={blocked}
        icon={<Mark name={{ ios: 'xmark.circle', android: 'cancel' }} tone="error" />} onPress={() => ask('cancel')} />}
    </Section>}
  </View>;
}
