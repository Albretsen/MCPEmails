import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useIsFocused } from '@react-navigation/native';
import { useState } from 'react';
import { Alert, Platform, Switch, Text } from 'react-native';
import { useAttention } from '../attention/theme';
import { Action, ErrorText } from '../ui/Air';
import { Page, Row, Section } from './Rows';
import type { Mailbox, NotificationPreferences, Policy } from './contract';
import { canSelect, rules, samePreferences, type Store, type Update } from './presentation';

type Props = { box: Mailbox; store: Store };
function Save({ store, box, change, invalid, changed, conflict }: Props & {
  change: Update; invalid?: string; changed: boolean; conflict?: boolean;
}) {
  const [status, setStatus] = useState<'saved' | 'failed' | null>(null);
  const air = useAttention();
  const focused = useIsFocused();
  const error = store.stale ? 'Connection interrupted. Check the latest settings before saving.'
    : conflict ? 'This setting changed elsewhere. Go back and reopen it to see the latest version.'
    : invalid ?? (status === 'failed' ? 'Couldn’t verify the change. Check your connection and try again.' : undefined);
  async function apply() {
    if (!focused || store.saving || conflict || invalid || store.stale) return;
    setStatus(null);
    setStatus(await store.save(box.id, change) ? 'saved' : 'failed');
  }
  function submit() {
    if (!('policy' in change)) return void apply();
    const [title, detail] = rules[change.policy];
    const risky = change.policy === 'off' || change.policy === 'chat';
    Alert.alert('Change the sending rule?', box.email + '\n\n' + title + '\n' + detail +
      (store.preview ? '\n\nOnly this preview changes.' : '\n\nThis affects future sends from this mailbox.'), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Change rule', style: risky ? 'destructive' : 'default', onPress: () => void apply() },
    ]);
  }
  return <>
    <ErrorText message={error} />
    <Action label={store.saving ? 'Saving…' : 'Save changes'} testID="save-settings" busy={store.saving}
      disabled={!changed || !!invalid || conflict || store.stale || store.saving} onPress={submit} />
    {!changed && status === 'saved' && <Text accessibilityLiveRegion="polite" style={{ textAlign: 'center', color: air.green }}>
      {store.preview ? 'Saved in this preview' : 'Settings saved'}
    </Text>}
  </>;
}

export function RuleEditor({ box, store }: Props) {
  const [draft, setDraft] = useState<{ original: Policy; next: Policy } | null>(null);
  const selected = draft?.next ?? box.policy;
  const changed = selected !== box.policy;
  const edit = store.data.canWrite && box.canEdit;
  return <Page>
    <Section label={box.email} note={edit ? 'Workspace rules can still require approval.' : 'You have read-only access to this rule.'}>
      {(Object.keys(rules) as Policy[]).map(key => {
        const [title, detail] = rules[key];
        const enabled = canSelect(store.data, box, key);
        return <Row key={key} id={'rule-' + key} title={title} detail={key === 'chat' && !store.data.chatEnabled
          ? 'Unavailable in this workspace.' : detail} selected={selected === key}
          disabled={!enabled || store.saving || store.stale}
          onPress={() => setDraft(key === box.policy ? null : { original: box.policy, next: key })} />;
      })}
    </Section>
    {edit && <Save box={box} store={store} change={{ policy: selected }} changed={changed}
      conflict={changed && (draft?.original !== box.policy || !canSelect(store.data, box, selected))} />}
  </Page>;
}

function Time({ value, label, disabled, onChange }: {
  value: number; label: string; disabled: boolean; onChange: (minutes: number) => void;
}) {
  const air = useAttention();
  // Pick a wall time independent of today's daylight-saving transition.
  const date = new Date(2026, 0, 15, Math.floor(value / 60), value % 60);
  const change = (_: unknown, selected: Date) => onChange(selected.getHours() * 60 + selected.getMinutes());
  return Platform.OS === 'ios' ? (
    <Row title={label} end={<DateTimePicker accessibilityLabel={label} value={date} disabled={disabled}
      mode="time" display="compact" accentColor={air.blue} themeVariant={air.dark ? 'dark' : 'light'} onValueChange={change} />} />
  ) : <Row title={label} disabled={disabled} detail={date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
    onPress={() => DateTimePickerAndroid.open({ mode: 'time', value: date, onValueChange: change })} />;
}

export function AlertsEditor({ box, store }: Props) {
  const [draft, setDraft] = useState<{ original: NotificationPreferences; next: NotificationPreferences } | null>(null);
  const current = box.notifications;
  const next = draft?.next ?? current;
  const changed = !samePreferences(current, next);
  const quiet = next.quietStart !== null;
  const disabled = !store.data.canWrite || store.stale || store.saving;
  function update(fields: Partial<NotificationPreferences>) {
    setDraft({ original: changed && draft ? draft.original : current, next: { ...next, ...fields } });
  }
  return <Page>
    <Section label={box.email} note="For new email in subscribed browsers only. Phone notifications and approval alerts are separate.">
      <Row title="Web notifications" end={<Switch testID="web-notifications" accessibilityLabel="Web notifications"
        disabled={disabled} value={next.enabled} onValueChange={enabled => update({ enabled })} />} />
    </Section>
    <Section label="Privacy">
      <Row title="Show message details" detail="Turn off to keep notification content private."
        end={<Switch testID="show-details" accessibilityLabel="Show message details" disabled={disabled}
          value={next.payloadMode === 'rich'} onValueChange={rich => update({ payloadMode: rich ? 'rich' : 'private' })} />} />
    </Section>
    <Section label="Schedule" note={quiet ? 'Quiet hours use ' + next.quietTimezone + ' time.' : undefined}>
      <Row title="Quiet hours" end={<Switch testID="quiet-hours" accessibilityLabel="Quiet hours" value={quiet} disabled={disabled}
        onValueChange={enabled => update(enabled
          ? { quietStart: 1320, quietEnd: 420, quietTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }
          : { quietStart: null, quietEnd: null, quietTimezone: null })} />} />
      {next.quietStart !== null && <Time label="From" disabled={disabled} value={next.quietStart} onChange={quietStart => update({ quietStart })} />}
      {next.quietEnd !== null && <Time label="Until" disabled={disabled} value={next.quietEnd} onChange={quietEnd => update({ quietEnd })} />}
    </Section>
    {store.data.canWrite && <Save store={store} box={box} change={{ notifications: next }} changed={changed}
      invalid={quiet && next.quietStart === next.quietEnd ? 'Choose different start and end times.' : undefined}
      conflict={changed && !!draft && !samePreferences(current, draft.original)} />}
  </Page>;
}
