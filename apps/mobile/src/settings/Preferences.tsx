import { accountLabels } from './identity';
import { PushPreference } from '../notifications/PushPreference';
import { useState } from 'react';
import type { useAuth } from '../auth/useAuth';
import { WebSettings } from './WebSettings';
import { ActivityIndicator, Platform, Switch, Text } from 'react-native';
import { useAttention } from '../attention/theme';
import { connectedAssistant, connectionLabel } from '../onboarding/assistantStatus';
import { useAssistantStatus } from '../onboarding/useAssistantStatus';
import { SetupMark, type MailProvider } from '../onboarding/SetupMark';
import { AlertsEditor, RuleEditor } from './Editors';
import { Finish, Mark, Page, Row, Section } from './Rows';
import type { Mailbox } from './contract';
import { health, policyLabel, sampleSettings, type PreferencePage, type Store } from './presentation';

// Created only inside the disposable sample stack. No account or transport.
export function useSampleSettings(): Store {
  const [data, setData] = useState(sampleSettings);
  return { data, preview: true, saving: false, stale: false, async save(id, update) {
    setData(current => ({ ...current, mailboxes: current.mailboxes.map(box =>
      box.id === id ? { ...box, ...update } : box) }));
    return true;
  } };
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
  retry?: () => void;
  auth?: ReturnType<typeof useAuth>;
  setup?: {
    pending?: 'inbox' | 'assistant'; attemptedAssistant?: boolean; externalAssistant?: () => void;
    resumed: boolean; saveFailed: boolean; open: () => void; assistant: () => void; connect: () => void;
  };
  switchAccount?: () => void;
};

function SettingsRoot({ store, open, onExit, scenarios, auth, setup, switchAccount, retry }: Props) {
  const { data, preview } = store;
  const [external, setExternal] = useState(false);
  const live = useAssistantStatus(setup && !preview ? auth : undefined, data.workspaceId, 'settings');
  const connected = !live.unavailable && connectedAssistant(live.status);
  const labels = accountLabels(data);
  const total = data.mailboxes.length;
  const active = data.mailboxes.filter(box => box.status === 'active').length;
  const alerts = data.mailboxes.filter(box => box.notifications.enabled).length;
  const status = !total ? 'No mailboxes' : active === total ? 'All connected' : (total - active) + (total - active === 1 ? ' needs attention' : ' need attention');
  return <Page id="settings-home">
    <Section>
      <Row icon={<Mark name={{ ios: 'person.crop.circle', android: 'account_circle' }} />}
        title={labels.profile} detail={preview ? 'Sample account' : labels.detail} />
    </Section>
    {setup && <Section note={setup.saveFailed ? 'Couldn’t save setup progress on this device.' : undefined}>
      {setup.resumed && <Row id="settings-setup" title="Resume setup"
        icon={<Mark name={{ ios: 'paperplane', android: 'send' }} />} onPress={setup.open} />}
      {data.canWrite && <Row id="settings-add-inbox" disabled={!!setup.pending} title={setup.pending === 'inbox' ? 'Opening inbox setup…' : 'Connect an inbox'}
        icon={<Mark name={{ ios: 'envelope.badge', android: 'mail' }} />} onPress={setup.connect} />}
      <Row id="settings-assistant" disabled={!!setup.pending}
        title={setup.pending === 'assistant' ? 'Opening assistant setup…' : connected ? connectionLabel(connected) : 'Connect an AI assistant'}
        detail={connected ? 'Connect another assistant' : 'Claude, ChatGPT and more'}
        icon={connected && connected !== 'Other' ? <SetupMark name={connected} /> :
          <Mark name={{ ios: 'sparkles', android: 'auto_awesome' }} />} onPress={setup.assistant} />
      {setup.externalAssistant && (setup.attemptedAssistant || external) && <Row id="settings-retry-assistant"
        title="Open in external browser" detail="For assistant sign-in that requires switching apps"
        disabled={!!setup.pending} onPress={setup.externalAssistant} />}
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
    {!preview && setup && auth && <WebSettings external={external} setExternal={setExternal} auth={auth} workspaceId={data.workspaceId} refresh={retry} />}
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
  // Preserve in-progress edits through transient outages. The editors lock
  // controls while stale and compare the original values after reconnecting.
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
    return <Page>
      <Section label="Connection" note={connected ? undefined : 'Check the connection with your email provider.'}>
        <Row title={box.displayName || box.email} icon={<SetupMark name={providerOf(box)} />} detail={[box.displayName && box.email, health(box.status)].filter(Boolean).join(' · ')} />
      </Section>
      <Section label="Controls">
        <Row title="Sending rule" id="mailbox-rule" detail={policyLabel(store, box, Platform.OS)}
          onPress={() => open({ name: 'Sending rule', mailboxId: box.id })} />
        <Row title="Web notifications" id="mailbox-alerts" detail={box.notifications.enabled ? 'On' : 'Off'}
          onPress={() => open({ name: 'New mail', mailboxId: box.id })} />
      </Section>
    </Page>;
  }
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
          detail={[box.displayName && box.email, approvals ? policyLabel(store, box, Platform.OS) : alerts ? box.notifications.enabled ? 'On' : 'Off' : health(box.status)].filter(Boolean).join(' · ')} />
      ))}
    </Section> : <Section><Row title="No mailboxes" detail="This account has no mailboxes to manage." /></Section>}
    {props.setup && data.canWrite && !approvals && !alerts && <Section>
      <Row id="settings-connect-inbox" disabled={!!props.setup.pending} title={props.setup.pending === 'inbox' ? 'Opening inbox setup…' : 'Connect an inbox'} tone="blue" onPress={props.setup.connect} />
    </Section>}
    {saving && !store.pendingRule && <ActivityIndicator accessibilityLabel="Saving" color={air.blue} />}
  </Page>;
}
