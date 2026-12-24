import { dateLocale, t } from '../i18n/index.ts';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useIsFocused } from '@react-navigation/native';
import { useLayoutEffect, useRef, useState } from 'react';
import { Platform, Text } from 'react-native';
import { showAlert } from '../ui/alert';
import { Switch } from '../ui/Switch';
import { useAttention } from '../attention/theme';
import { AuthNotice } from '../ui/AuthNotice';
import { Action, ErrorText } from '../ui/Air';
import { Page, Row, Section } from './Rows';
import type { Mailbox, NotificationPreferences, Policy } from './contract';
import { validSelection } from './notificationWriter';
import { displayedNotifications, canSelect, choice, displayedRule, groupedRules, relaxesRule, ruleOptions, ruleText, type Store } from './presentation';

type Props = { box: Mailbox; store: Store };

function useSaveFeedback({ box, store }: Props) {
  const generation = useRef(0);
  const [saved, setSaved] = useState(false);
  useLayoutEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 3500);
    return () => clearTimeout(timer);
  }, [saved]);
  useLayoutEffect(() => {
    setSaved(false);
    return () => { generation.current++; };
  }, [box.id, store.data.workspaceId, store.data.user.id]);
  return {
    saved: saved && !store.preview && !store.stale,
    save(change: Parameters<Store['save']>[1]) {
      const current = ++generation.current;
      setSaved(false);
      void store.save(box.id, change).then(ok => {
        if (current === generation.current && ok) setSaved(true);
      });
    },
  };
}

export function RuleEditor({ box, store }: Props) {
  return <Page><ImmediateRule box={box} store={store} showLabel /></Page>;
}

export function ImmediateRule({ box, store, showLabel }: Props & { showLabel?: boolean }) {
  const focused = useIsFocused();
  const { saved, save } = useSaveFeedback({ box, store });
  const air = useAttention();
  const selected = displayedRule(store, box);
  const grouped = groupedRules(store, Platform.OS);
  const blocked = store.stale || (store.saving && store.pendingRule?.id !== box.id);
  // Invalidate an open confirmation on blur, scope changes, loss of access
  // or a new displayed policy. Acknowledging the previous optimistic tap
  // does not change that selection and must not invalidate this alert.
  const confirmation = useRef<symbol | null>(null);
  useLayoutEffect(() => () => { confirmation.current = null; }, [
    focused, blocked, selected, grouped, store.data.user.id, store.data.workspaceId, store.data.canWrite,
    store.data.chatEnabled, box.id, box.email, box.canEdit, box.status,
  ]);
  function select(policy: Policy) {
    if (!focused || blocked || policy === selected || !canSelect(store.data, box, policy)) return;
    const token = Symbol();
    confirmation.current = token;
    function apply() {
      if (confirmation.current !== token) return;
      confirmation.current = null;
      save({ policy, expectedPolicy: selected });
    }
    if (!relaxesRule(store, box, policy)) return apply();
    const [title, detail] = ruleText(policy, grouped, store.data.chatEnabled);
    showAlert(t('Change the sending rule?'), box.email + '\n\n' + title + '\n' + detail +
      (store.preview ? "\n\n" + t('Only this preview changes.') : "\n\n" + t('This affects future sends from this mailbox.')), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Change rule'), style: 'destructive', onPress: apply },
    ]);
  }
  const reviewing = choice(selected, grouped) === 'dashboard';
  const edit = store.data.canWrite && box.canEdit;
  return <>
    <Section label={showLabel ? box.email : undefined} note={edit && !showLabel ? undefined : edit ? t('Workspace rules can still require approval.') : t('You have read-only access to this rule.')}>
      {ruleOptions(selected, grouped, store.data.chatEnabled).map(key => {
        const [title, detail] = ruleText(key, grouped, store.data.chatEnabled);
        const enabled = canSelect(store.data, box, key);
        return <Row key={key} id={'rule-' + key} title={title} detail={!grouped && key === 'chat' && !store.data.chatEnabled
          ? t('Unavailable in this workspace.') : detail} selected={choice(selected, grouped) === key}
          disabled={!enabled || blocked}
          onPress={() => {
            if (choice(selected, grouped) !== key) select(key === 'dashboard' && grouped && box.policy === 'inline' ? 'inline' : key);
          }} />;
      })}
    </Section>
    {!store.stale && (saved || store.pendingRule?.id === box.id) &&
      <Text accessibilityLiveRegion="polite" style={{ textAlign: 'center', color: air.body }}>
        {store.pendingRule?.id === box.id ? t('Saving…') : t('Saved')}
      </Text>}
    {store.stale && <AuthNotice message={t('Connection interrupted. Check the latest rule before sending.')} />}
    {grouped && reviewing && <Section note={showLabel ? t('Phone alerts are optional. Turn them on separately in Notifications.') : undefined}>
      <Row title={t('Show review card in chat')} detail={t('Available in supported assistants.')}
        end={<Switch testID="rule-inline" accessibilityLabel={t('Show review card in chat')}
          disabled={!edit || blocked} value={selected === 'inline'}
          onValueChange={on => select(on ? 'inline' : 'dashboard')} />} />
    </Section>}
  </>;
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
  ) : <Row title={label} disabled={disabled} detail={date.toLocaleTimeString(dateLocale, { hour: 'numeric', minute: '2-digit' })}
    onPress={() => DateTimePickerAndroid.open({ mode: 'time', value: date, onValueChange: change })} />;
}

export function AlertsEditor({ box, store }: Props) {
  const air = useAttention();
  const focused = useIsFocused();
  const { saved, save } = useSaveFeedback({ box, store });
  const [invalid, setInvalid] = useState(false);
  const next = displayedNotifications(store, box);
  const quiet = next.quietStart !== null;
  const pending = store.pendingNotifications?.id === box.id;
  const disabled = !store.data.canWrite || store.stale || (store.saving && !pending);
  function update(fields: Partial<NotificationPreferences>) {
    if (!focused || disabled) return;
    const valid = validSelection({ ...next, ...fields });
    setInvalid(!valid);
    if (valid) save({ notifications: fields });
  }
  return <Page>
    <Section label={box.email} note={t('New email alerts in subscribed browsers. This switch doesn’t change phone notifications.')}>
      <Row title={t('Web notifications')} end={<Switch testID="web-notifications" accessibilityLabel={t('Web notifications')}
        disabled={disabled} value={next.enabled} onValueChange={enabled => update({ enabled })} />} />
    </Section>
    <Section label={t('Privacy')}>
      <Row title={t('Show message details')} detail={t('Turn off to keep notification content private.')}
        end={<Switch testID="show-details" accessibilityLabel={t('Show message details')} disabled={disabled}
          value={next.payloadMode === 'rich'} onValueChange={rich => update({ payloadMode: rich ? 'rich' : 'private' })} />} />
    </Section>
    <Section label={t('Schedule')} note={t('Silences this mailbox on your phone and in your browsers. New requests still wait in Attention.')
      + (quiet ? ' ' + t('Quiet hours use {zone} time.', {zone: next.quietTimezone}) : '')}>
      <Row title={t('Quiet hours')} end={<Switch testID="quiet-hours" accessibilityLabel={t('Quiet hours')} value={quiet} disabled={disabled}
        onValueChange={enabled => update(enabled
          ? { quietStart: 1320, quietEnd: 420, quietTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }
          : { quietStart: null, quietEnd: null, quietTimezone: null })} />} />
      {next.quietStart !== null && <Time label={t('From')} disabled={disabled} value={next.quietStart} onChange={quietStart => update({ quietStart })} />}
      {next.quietEnd !== null && <Time label={t('Until')} disabled={disabled} value={next.quietEnd} onChange={quietEnd => update({ quietEnd })} />}
    </Section>
    {store.stale ? <>
      <ErrorText message={t('Connection interrupted. Refresh to check the latest settings.')} />
      {store.refresh && <Action label={t('Try again')} testID="retry-notifications" onPress={store.refresh} />}
    </> : invalid ? <ErrorText message={t('Choose different start and end times.')} />
      : store.data.canWrite && <Text accessibilityLiveRegion="polite" style={{ textAlign: 'center', color: air.body }}>
        {pending ? t('Saving…') : saved ? t('Saved') : store.preview ? t('Changes stay in this preview.') : t('Changes save automatically.')}
      </Text>}
  </Page>;
}
