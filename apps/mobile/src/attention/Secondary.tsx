import { isHosted } from '../auth/deployment.ts';
import { Touch, space } from '../ui/Touch';
import { formatSchedule } from '../approval/scheduleUtils';
import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { type ReactNode, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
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
  return <SymbolView accessible={false} name={name} size={21} tintColor={color} />;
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
  const label = 'Unlock with ' + (auth?.biometric ?? 'device security');
  return (
    <Screen>
      {auth && (
        <Group title="Account" note={lock && auth.lockEnabled
          ? 'Unlock when the app opens or after a minute away.' : undefined}>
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
      {setup?.saveFailed && <ErrorText message="Setup progress couldn’t be saved on this device." />}
      {auth && <ErrorText message={auth.error} />}
      {!!auth && isHosted(auth.environment) && <>
        <Section label="Email" note="Open the dashboard in your browser to manage mailboxes and approval rules.">
          <Row title="Mailboxes" id="settings-mailboxes" onPress={openMailbox}
            icon={<Mark name={{ ios: 'tray', android: 'inbox' }} />}
            detail={!summary ? 'Connection status unavailable' : summary.disconnectedCount
              ? summary.disconnectedCount + ' need attention' : summary.mailboxConnected ? 'Connected' : 'No connected inbox'} />
          <Row title="Approvals" detail="Manage sending rules in your browser" id="settings-approvals"
            icon={<Mark name={{ ios: 'checkmark.seal', android: 'verified' }} />} onPress={openMailbox} />
          <Row title="Notifications" detail="Phone alerts are unavailable in this build."
            icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />} />
        </Section>
        <ErrorText message={failed ? 'Couldn’t open the dashboard. Try again.' : null} />
      </>}
      <Touch testID={auth ? 'sign-out' : 'exit-preview'} accessibilityRole="button"
        onPress={auth ? auth.signOut : exitPreview}
        style={[panel, s.row, s.center, { backgroundColor: air.paper }]}>
        <Text style={[s.control, { color: auth ? air.error : air.blue }]}>{auth ? 'Sign out' : 'Exit preview'}</Text>
      </Touch>
    </Screen>
  );
}

const examples: [Scenario, string, string][] = [
  ['walkthrough', 'Approval walkthrough', 'Start with an empty list. A sample draft arrives in a few seconds.'],
  ['populated', 'Needs attention', 'Reset the example requests and issues.'],
  ['clear', 'All caught up', 'No requests or issues left.'],
  ['loading', 'Loading', 'Load a fresh set of examples.'],
  ['offline', 'Offline', 'Try again after losing the connection.'],
  ['error', 'Service error', 'Try again after a failed refresh.'],
];

export function Scenarios({ scenario, select, close }: {
  scenario: Scenario; select: (value: Scenario) => void; close: () => void;
}) {
  const air = useAttention();
  return (
    <Screen>
      <Group title="Attention">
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
      <Action label="Cancel" secondary testID="close-preview" onPress={close} />
    </Screen>
  );
}

export function Recent({ recent }: { recent: Activity[] }) {
  const air = useAttention();
  return (
    <Screen>
      {recent.length ? (
        <Group title="Sample data">
          {recent.map(({ id, title, mailbox, time, outcome, draft }, index) => (
            <View key={id}>
              {index > 0 && <Divider />}
              <View accessible style={s.activity}>
                <View style={s.status}>
                  <Text style={[s.outcome, { color: outcome === 'Rejected' ? air.body : air.blue }]}>{outcome}</Text>
                  <Text style={[s.caption, { color: air.body }]}>{time}</Text>
                </View>
                <Text style={[s.control, { color: air.ink }]}>{title}</Text>
                <Text style={[s.caption, { color: air.body }]}>{mailbox}</Text>
                {draft?.recipient && <Text style={[s.caption, { color: air.body }]}>To {draft.recipient}</Text>}
                {draft?.scheduled && <Text style={[s.caption, { color: air.blue }]}>{formatSchedule(draft.scheduled)}</Text>}
                {draft && <Text style={[s.explanation, { color: air.ink }]}>{draft.summary}</Text>}
              </View>
            </View>
          ))}
        </Group>
      ) : <Text style={[s.control, { color: air.body }]}>No recent activity</Text>}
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
  const next = approval ? 'Review the draft and recipient before deciding whether to send this email.'
    : disconnected ? 'Choose the same mailbox at your email provider, then confirm access for MCPEmails.'
    : 'Check the recipient’s address and confirm the mailbox is connected before trying again.';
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
            {assistant} · Preview
          </Text>
          <Text style={[s.caption, { color: air.body }]}>{time}</Text>
        </View>
        <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>{title}</Text>
      </View>
      <Group>
        {[[disconnected ? 'Mailbox' : 'From', mailbox], ['To', recipient]]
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
        <Text accessibilityRole="header" style={[s.control, { color: air.ink }]}>Next step</Text>
        <Text style={[s.explanation, { color: air.body }]}>{next}</Text>
      </View>
      <View style={s.group}>
        <Action label="Simulate resolution" testID="simulate-resolution" onPress={complete} />
        <Text style={[s.note, s.centerText, { color: air.body }]}>
          {disconnected ? 'Only the example changes. Your mailbox stays as it is.' : 'Moves this example to recent activity. No email is sent.'}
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
