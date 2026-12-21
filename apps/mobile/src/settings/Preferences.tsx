import { recentInbox } from '../onboarding/inboxAttempt';
import { MailboxControls } from './MailboxControls';
import { accountLabels } from './identity';
import { PushPreference } from '../notifications/PushPreference';
import { JourneyChoice } from '../journey/JourneyChoice';
import { useState } from 'react';
import type { useAuth } from '../auth/useAuth';
import { WebSettings } from './WebSettings';
import { ActivityIndicator, Platform, Switch, Text } from 'react-native';
import { useAttention } from '../attention/theme';
import { SetupMark, type MailProvider } from '../onboarding/SetupMark';
import { AlertsEditor, RuleEditor } from './Editors';
import { Finish, Mark, Page, Row, Section } from './Rows';
import type { Mailbox } from './contract';
import { displayedNotifications, health, policyLabel, sampleSettings, type PreferencePage, type Store } from './presentation';

// Created only inside the disposable sample stack. No account or transport.
export function useSampleSettings(): Store {
  const [data, setData] = useState(sampleSettings);
  return { data, preview: true, saving: false, stale: false, async save(id, update) {
    setData(current => ({ ...current, mailboxes: current.mailboxes.map(box =>
      box.id !== id ? box : 'policy' in update ? { ...box, policy: update.policy }
        : { ...box, notifications: { ...box.notifications, ...update.notifications } }) }));
    return true;
  } };
}

function notificationLabel(store: Store, box: Mailbox) {
  const value = displayedNotifications(store, box).enabled ? 'On' : 'Off';
  return store.pendingNotifications?.id === box.id ? value + ' · Saving…' : value;
}

function providerOf(box: Mailbox): MailProvider {
  const key = box.provider.toLowerCase();
  if (/google|gmail/.test(key)) return 'gmail';
  if (/microsoft|outlook/.test(key)) return 'outlook';
  if (/icloud|apple/.test(key)) return 'icloud';
  return 'imap';
}

type Props = {
  page?: PreferencePage;
  store: Store;
  open: (page: PreferencePage) => void;
  onExit: () => void;
  scenarios?: () => void;
  reconnect?: (mailboxId: string) => void;
  retry?: () => void;
  auth?: ReturnType<typeof useAuth>;
  setup?: {
    pending?: 'inbox' | 'assistant'; attemptedAssistant?: boolean; externalAssistant?: () => void;
    resumed: boolean; saveFailed: boolean; open: () => void; assistant: () => void; practice: () => void; connect?: () => void;
  };
  switchAccount?: () => void;
};

function SettingsRoot({ store, open, onExit, scenarios, auth, setup, switchAccount, retry }: Props) {
  const { data, preview } = store;
  const labels = accountLabels(data);
  const total = data.mailboxes.length;
  const active = data.mailboxes.filter(box => box.status === 'active').length;
  const alerts = data.mailboxes.filter(box => displayedNotifications(store, box).enabled).length;
  const status = !total ? 'No mailboxes' : active === total ? 'All connected' : (total - active) + (total - active === 1 ? ' needs attention' : ' need attention');
  return <Page id="settings-home">
    <Section>
      <Row icon={<Mark name={{ ios: 'person.crop.circle', android: 'account_circle' }} />}
        title={labels.profile} detail={preview ? 'Sample account' : labels.detail} />
    </Section>
    {setup && <Section note={setup.saveFailed ? 'Couldn’t save setup progress on this device.' : undefined}>
      {setup.resumed && <Row id="settings-setup" title="Resume setup"
        icon={<Mark name={{ ios: 'paperplane', android: 'send' }} />} onPress={setup.open} />}
      {!setup.resumed && <Row id="settings-practice" title="Approval setup" detail="Check your settings and try a practice approval." onPress={setup.practice}
        icon={<Mark name={{ ios: 'checkmark.circle', android: 'check_circle' }} />} />}
      {setup.connect && <Row id="settings-add-inbox" disabled={!!setup.pending} title={setup.pending === 'inbox' ? 'Opening inbox setup…' : 'Connect an inbox'}
        icon={<Mark name={{ ios: 'envelope.badge', android: 'mail' }} />} onPress={setup.connect} />}
      <Row id="settings-assistant" disabled={!!setup.pending} title={setup.pending === 'assistant' ? 'Opening assistant setup…' : 'Connect an AI assistant'}
        icon={<Mark name={{ ios: 'sparkles', android: 'auto_awesome' }} />} onPress={setup.assistant} />
    </Section>}
    <Section label="Email" note={preview ? 'Changes stay in this preview until you exit.' :
      data.canWrite ? 'Changes apply to this account.' : 'You have read-only access.'}>
      <Row title="Mailboxes" detail={status} id="settings-mailboxes" onPress={() => open({ name: 'Mailboxes' })}
        icon={<Mark name={{ ios: 'tray', android: 'inbox' }} tone={active < total ? 'amber' : 'blue'} />} />
      <Row title="Approvals" detail="How your assistant asks before sending" id="settings-approvals"
        icon={<Mark name={{ ios: 'checkmark.seal', android: 'verified' }} />} onPress={() => open({ name: 'Approvals' })} />
      <Row title="Notifications" detail={!preview ? 'Approvals and web notifications' : alerts ? 'New mail in your browser' : 'Web notifications off'}
        id="settings-notifications" icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />}
        onPress={() => open({ name: 'Notifications' })} />
    </Section>
    {!preview && auth && (auth.biometric || auth.lockEnabled || auth.verifyDecisions) && <Section label="On this device"
      note={auth.error ?? ((auth.lockEnabled || auth.verifyDecisions) ? 'Open the app to review requests while device protection is on.' : undefined)}>
      <Row title={'Unlock with ' + (auth.biometric ?? 'device security')}
        icon={<Mark name={{ ios: 'lock', android: 'lock' }} />}
        end={<Switch testID="lock-toggle" accessibilityLabel="App lock" value={auth.lockEnabled}
          onValueChange={auth.setLockEnabled} />} />
      <Row title="Verify each decision" detail={'Use ' + (auth.biometric ?? 'device security') + ' to approve or reject a draft.'}
        icon={<Mark name={{ ios: 'checkmark.shield', android: 'verified_user' }} />}
        end={<Switch testID="verify-decisions-toggle" accessibilityLabel="Verify each decision"
          value={auth.verifyDecisions} onValueChange={auth.setVerifyDecisions} />} />
    </Section>}
    {!preview && auth && !auth.automatic && <JourneyChoice settings />}
    {!preview && setup && auth && <WebSettings auth={auth} workspaceId={data.workspaceId} refresh={retry} />}
    {!preview && auth && switchAccount && <Section>
      <Row id="switch-account" title={auth.automatic ? 'Switch to real sign-in' : 'Switch to test account'}
        detail="Signs out of this account on this device" onPress={switchAccount}
        icon={<Mark name={{ ios: 'arrow.left.arrow.right', android: 'swap_horiz' }} />} />
    </Section>}
    {scenarios && <Section><Row id="preview-scenarios" title="Preview scenarios"
      icon={<Mark name={{ ios: 'slider.horizontal.3', android: 'tune' }} />} onPress={scenarios} /></Section>}
    <Finish label={preview ? 'Exit preview' : 'Sign out'} id={preview ? 'exit-preview' : 'sign-out'} action={onExit} danger={!preview} />
  </Page>;
}

export function Preferences(props: Props) {
  const { page, open, store, retry } = props;
  const { data, saving, stale } = store;
  const air = useAttention();
  // Keep the current editor visible while its controls are locked for refresh.
  if (stale && page?.name !== 'Sending rule' && page?.name !== 'New mail') return <Page>
    <Section label="Connection interrupted" note="Refresh before changing your settings.">
      <Row title="Try again" tone="blue" id="retry-settings" onPress={retry} />
    </Section>
    <Finish label="Sign out" id="sign-out" action={props.onExit} danger />
  </Page>;
  if (!page) return <SettingsRoot {...props} />;
  if ('mailboxId' in page) {
    const box = data.mailboxes.find(item => item.id === page.mailboxId);
    if (!box) return <Page><Text accessibilityRole="alert" style={{ color: air.body }}>This mailbox is no longer available.</Text></Page>;
    if (page.name === 'Sending rule') return <RuleEditor box={box} store={store} />;
    if (page.name === 'New mail') return <AlertsEditor box={box} store={store} />;
    const connected = box.status === 'active';
    const reconnect = props.reconnect;
    const tools = props.auth && props.setup && data.canManageInboxes && !data.noDelivery;
    return <Page>
      <Section label="Connection" note={connected || reconnect ? undefined : 'Ask a workspace owner to reconnect this mailbox.'}>
        <Row title={box.displayName || box.email} icon={<SetupMark name={providerOf(box)} />} detail={[box.displayName && box.email, health(box.status)].filter(Boolean).join(' · ')} />
        {!connected && !tools && reconnect && <Row id="mailbox-reconnect" title="Reconnect mailbox" tone="blue"
          onPress={() => reconnect(box.id)} />}
      </Section>
      {tools && props.auth && <MailboxControls key={data.user.id + data.workspaceId + box.id}
        auth={props.auth} box={box} workspaceId={data.workspaceId} refresh={retry} />}
      <Section label="Controls">
        <Row title="Sending rule" id="mailbox-rule" detail={policyLabel(store, box, Platform.OS)}
          onPress={() => open({ name: 'Sending rule', mailboxId: box.id })} />
        <Row title="Web notifications" id="mailbox-alerts" detail={notificationLabel(store, box)}
          onPress={() => open({ name: 'New mail', mailboxId: box.id })} />
      </Section>
    </Page>;
  }
  const connectedId = !store.preview && recentInbox(data.user.id, data.workspaceId);
  const approvals = page.name === 'Approvals';
  const alerts = page.name === 'Notifications';
  const route = approvals ? 'Sending rule' : alerts ? 'New mail' : 'Mailbox';
  const note = approvals ? 'Select a mailbox to review its sending rule.' :
    alerts ? 'Manage new mail alerts for subscribed browsers. This doesn’t turn on phone notifications.' :
      'Select a mailbox to check its connection and settings.';
  return <Page>
    {alerts && !store.preview && <PushPreference />}
    {data.mailboxes.length ? <Section label={approvals ? 'Sending rules' : alerts ? 'Web notifications' : 'Your mailboxes'} note={note}>
      {data.mailboxes.map((box, index) => (
        <Row key={box.id} title={box.displayName || box.email} icon={<SetupMark name={providerOf(box)} />}
          id={'settings-mailbox-' + index} onPress={() => open({ name: route, mailboxId: box.id })}
          detail={[box.displayName && box.email, approvals ? policyLabel(store, box, Platform.OS) : alerts ? notificationLabel(store, box) : connectedId === box.id && box.status === 'active' ? 'Just connected' : health(box.status)].filter(Boolean).join(' · ')} />
      ))}
    </Section> : <Section><Row title="No mailboxes" detail={data.canManageInboxes === false
      ? 'Ask a workspace owner to connect an inbox.' : 'This account has no mailboxes to manage.'} /></Section>}
    {props.setup?.connect && !approvals && !alerts && <Section>
      <Row id="settings-connect-inbox" disabled={!!props.setup.pending} title={props.setup.pending === 'inbox' ? 'Opening inbox setup…' : 'Connect an inbox'} tone="blue" onPress={props.setup.connect} />
    </Section>}
    {saving && !store.pendingRule && <ActivityIndicator accessibilityLabel="Saving" color={air.blue} />}
  </Page>;
}
