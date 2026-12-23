import { t } from '../i18n/index.ts';
import { isHosted } from '../auth/deployment.ts';
import { Touch, space } from '../ui/Touch';
import { formatSchedule } from '../approval/scheduleUtils';
import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { SymbolView, type SymbolViewProps } from '../ui/Symbol';
import { type ReactNode, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Switch } from '../ui/Switch';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Summary } from './account';
import { openSetupPage } from '../onboarding/services';
import { Mark, Row, Section } from '../settings/Rows';
import type { useAuth } from '../auth/useAuth';
import { Action, ErrorText } from '../ui/Air';
import type { Activity, AttentionItem, Scenario } from './model';
import { feedback, panel, useAttention } from './theme';

function Screen({ children }: { children: ReactNode }) {
  const { page } = useAttention();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={{ backgroundColor: page }} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[s.content, { paddingHorizontal: Math.max(space[20], insets.left, insets.right) }]}>
      {children}
    </ScrollView>
  );
}

function Group({ children, title, note }: { children: ReactNode; title?: string; note?: string }) {
  const { body, paper } = useAttention();
  return (
    <View style={s.group}>
      {title && <Text accessibilityRole="header" style={[s.section, { color: body }]}>{title}</Text>}
      <View style={[panel, { backgroundColor: paper }]}>{children}</View>
      {note && <Text style={[s.note, { color: body }]}>{note}</Text>}
    </View>
  );
}

function Divider() {
  return <View style={[s.divider, { backgroundColor: useAttention().line }]} />;
}

function Icon({ name, color }: { name: SymbolViewProps['name']; color: string }) {
  return <SymbolView name={name} size={21} tintColor={color} />;
}

type SettingsProps = {
  setup?: { label: string; saveFailed: boolean; open: () => void };
  auth: ReturnType<typeof useAuth> | null;
  summary?: Summary;
  exitPreview: () => void;
};

export function Settings({ auth, setup, summary, exitPreview }: SettingsProps) {
  const air = useAttention();
  const [failed, setFailed] = useState(false);
  async function openMailbox() {
    setFailed(!await openSetupPage(auth, 'mailbox'));
  }
  const lock = Boolean(auth?.biometric || auth?.lockEnabled);
  const label = t('Unlock with {method}', { method: auth?.biometric ?? t('device security') });
  return (
    <Screen>
      {auth && (
        <Group title={t('Account')} note={lock && auth.lockEnabled
          ? t('Unlock when the app opens or after a minute away.') : undefined}>
          <View accessible style={s.row}>
            <Icon name={{ ios: 'person.crop.circle', android: 'account_circle' }} color={air.blue} />
            <Text selectable style={[s.text, { color: air.ink }]}>{auth.email}</Text>
          </View>
          {setup && <>
            <Divider />
            <Touch testID="settings-setup" accessibilityRole="button"
              onPress={() => { feedback(); setup.open(); }}
              style={s.row}>
              <Icon name={{ ios: 'paperplane', android: 'send' }} color={air.blue} />
              <Text style={[s.text, { color: air.ink }]}>{setup.label}</Text>
              <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={15} tintColor={air.muted} />
            </Touch>
          </>}
          {lock && (
            <>
              <Divider />
              <View style={s.row}>
                <Icon name={{ ios: 'lock', android: 'lock' }} color={air.blue} />
                <Text accessible={false} style={[s.text, { color: air.ink }]}>{label}</Text>
                <Switch testID="lock-toggle" accessibilityLabel={label} value={auth.lockEnabled}
                  onValueChange={auth.setLockEnabled} />
              </View>
            </>
          )}
        </Group>
      )}
      {setup?.saveFailed && <ErrorText message={t('Setup progress couldn’t be saved on this device.')} />}
      {auth && <ErrorText message={auth.error} />}
      {!!auth && isHosted(auth.environment) && <>
        <Section label={t('Email')} note={t('Open the dashboard in your browser to manage mailboxes and approval rules.')}>
          <Row title={t('Mailboxes')} id="settings-mailboxes" onPress={openMailbox}
            icon={<Mark name={{ ios: 'tray', android: 'inbox' }} />}
            detail={!summary ? t('Connection status unavailable') : summary.disconnectedCount
              ? t('{count} need attention', { count: summary.disconnectedCount }) : summary.mailboxConnected ? t('Connected') : t('No connected inbox')} />
          <Row title={t('Approvals')} detail={t('Manage sending rules in your browser')} id="settings-approvals"
            icon={<Mark name={{ ios: 'checkmark.seal', android: 'verified' }} />} onPress={openMailbox} />
          <Row title={t('Notifications')} detail={t('Phone alerts are unavailable in this build.')}
            icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />} />
        </Section>
        <ErrorText message={failed ? t('Couldn’t open the dashboard. Try again.') : null} />
      </>}
      <Touch testID={auth ? 'sign-out' : 'exit-preview'} accessibilityRole="button"
        onPress={auth ? auth.signOut : exitPreview}
        style={[panel, s.row, s.center, { backgroundColor: air.paper }]}>
        <Text style={[s.control, { color: auth ? air.error : air.blue }]}>{auth ? t('Sign out') : t('Exit preview')}</Text>
      </Touch>
    </Screen>
  );
}

const examples: [Scenario, string, string][] = [
  ['walkthrough', t('Approval walkthrough'), t('Start with an empty list. A sample draft arrives in a few seconds.')],
  ['populated', t('Needs attention'), t('Reset the example requests and issues.')],
  ['clear', t('All caught up'), t('No requests or issues left.')],
  ['loading', t('Loading'), t('Load a fresh set of examples.')],
  ['offline', t('Offline'), t('Try again after losing the connection.')],
  ['error', t('Service error'), t('Try again after a failed refresh.')],
];

export function Scenarios({ scenario, select, close }: {
  scenario: Scenario; select: (value: Scenario) => void; close: () => void;
}) {
  const air = useAttention();
  return (
    <Screen>
      <Group title={t('Attention')}>
        {examples.map(([value, title, detail], index) => (
          <View key={value}>
            {index > 0 && <Divider />}
            <Touch testID={'scenario-' + value} accessibilityRole="button"
              accessibilityState={{ selected: value === scenario }}
              onPress={() => { feedback(); select(value); }}
              style={s.row}>
              <View style={s.stack}>
                <Text style={[s.control, { color: air.ink }]}>{title}</Text>
                <Text style={[s.caption, { color: air.body }]}>{detail}</Text>
              </View>
              {value === scenario && <Icon name={{ ios: 'checkmark', android: 'check' }} color={air.blue} />}
            </Touch>
          </View>
        ))}
      </Group>
      <Action label={t('Cancel')} secondary testID="close-preview" onPress={close} />
    </Screen>
  );
}

export function Recent({ recent }: { recent: Activity[] }) {
  const air = useAttention();
  return (
    <Screen>
      {recent.length ? (
        <Group title={t('Sample data')}>
          {recent.map(({ id, title, mailbox, time, outcome, draft }, index) => (
            <View key={id}>
              {index > 0 && <Divider />}
              <View accessible style={s.activity}>
                <View style={s.status}>
                  <Text style={[s.outcome, { color: outcome === t('Rejected') ? air.body : air.blue }]}>{outcome}</Text>
                  <Text style={[s.caption, { color: air.body }]}>{time}</Text>
                </View>
                <Text style={[s.control, { color: air.ink }]}>{title}</Text>
                <Text style={[s.caption, { color: air.body }]}>{mailbox}</Text>
                {draft?.recipient && <Text style={[s.caption, { color: air.body }]}>{t('To')} {draft.recipient}</Text>}
                {draft?.scheduled && <Text style={[s.caption, { color: air.blue }]}>{formatSchedule(draft.scheduled)}</Text>}
                {draft && <Text style={[s.explanation, { color: air.ink }]}>{draft.summary}</Text>}
              </View>
            </View>
          ))}
        </Group>
      ) : <Text style={[s.control, { color: air.body }]}>{t('No recent activity')}</Text>}
    </Screen>
  );
}

export function Detail({ item, resolve }: { item: AttentionItem; resolve: () => void }) {
  const air = useAttention();
  const completed = useRef(false);
  const { kind, assistant, title, mailbox, recipient, summary, time } = item;
  const approval = kind === 'approval';
  const disconnected = kind === 'disconnected';
  const color = approval ? air.blue : disconnected ? air.amber : air.error;
  const name = approval ? { ios: 'envelope', android: 'mail' } as const
    : disconnected ? { ios: 'link.badge.plus', android: 'link' } as const
    : { ios: 'exclamationmark.triangle', android: 'warning' } as const;
  const next = approval ? t('Review the draft and recipient before deciding whether to send this email.')
    : disconnected ? t('Choose the same mailbox at your email provider, then confirm access for MCPEmails.')
    : t('Check the recipient’s address and confirm the mailbox is connected before trying again.');
  function complete() {
    if (completed.current) return;
    completed.current = true;
    void notificationAsync(NotificationFeedbackType.Success).catch(() => {});
    resolve();
  }
  return (
    <Screen>
      <View style={s.heading}>
        <View style={s.status}>
          <Icon name={name} color={color} />
          <Text style={[s.outcome, { color }]}>
            {assistant} · {t('Preview')}
          </Text>
          <Text style={[s.caption, { color: air.body }]}>{time}</Text>
        </View>
        <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>{title}</Text>
      </View>
      <Group>
        {[[disconnected ? t('Mailbox') : t('From'), mailbox], [t('To'), recipient]]
          .map(([label, value], index) => value ? (
            <View key={label}>
              {index > 0 && <Divider />}
              <View accessible style={s.row}>
                <Text style={[s.label, { color: air.body }]}>{label}</Text>
                <Text style={[s.value, { color: air.ink }]}>{value}</Text>
              </View>
            </View>
          ) : null)}
        <Divider />
        <Text style={[s.summary, { color: air.ink }]}>{summary}</Text>
      </Group>
      <View style={s.next}>
        <Text accessibilityRole="header" style={[s.control, { color: air.ink }]}>{t('Next step')}</Text>
        <Text style={[s.explanation, { color: air.body }]}>{next}</Text>
      </View>
      <View style={s.group}>
        <Action label={t('Simulate resolution')} testID="simulate-resolution" onPress={complete} />
        <Text style={[s.note, s.centerText, { color: air.body }]}>
          {disconnected ? t('Only the example changes. Your mailbox stays as it is.') : t('Moves this example to recent activity. No email is sent.')}
        </Text>
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { paddingTop: space[20], paddingBottom: space[32], gap: space[24], width: '100%', maxWidth: 600, alignSelf: 'center' },
  group: { gap: space[8] },
  section: { fontSize: 15, fontWeight: '600', marginHorizontal: space[4] },
  note: { fontSize: 14, lineHeight: 20, marginHorizontal: space[4] },
  row: { minHeight: 54, paddingHorizontal: space[16], paddingVertical: space[12], flexDirection: 'row', gap: space[12], alignItems: 'center' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: space[16] },
  center: { justifyContent: 'center' },
  centerText: { textAlign: 'center' },
  stack: { flex: 1, gap: space[4] },
  text: { fontSize: 17, flex: 1 },
  control: { fontSize: 17, fontWeight: '600' },
  caption: { fontSize: 15 },
  activity: { padding: space[16], gap: 5 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 9, flexWrap: 'wrap' },
  outcome: { fontSize: 15, fontWeight: '600', marginRight: 'auto' },
  heading: { paddingHorizontal: space[4], gap: 10 },
  title: { fontSize: 29, letterSpacing: -.7, fontWeight: '700' },
  label: { fontSize: 16 },
  value: { fontSize: 16, flex: 1, textAlign: 'right' },
  summary: { fontSize: 17, lineHeight: 25, padding: space[16] },
  next: { gap: 6, paddingHorizontal: space[4] },
  explanation: { fontSize: 16, lineHeight: 23 },
});
