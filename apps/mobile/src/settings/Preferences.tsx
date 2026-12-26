import { t } from '../i18n/index.ts';
import { mailboxHealth } from './connection';
import { ContactForm, Help } from '../help/Help';
import { installedVersion } from './version.ts';
import { recentInbox } from '../onboarding/inboxAttempt';
import { MailboxControls } from './MailboxControls';
import { accountLabels } from './identity';
import { workspaceOptions } from './workspace';
import { PushPreference } from '../notifications/PushPreference';
import { JourneyChoice } from '../journey/JourneyChoice';
import Constants from 'expo-constants';
import { useState } from 'react';
import type { useAuth } from '../auth/useAuth';
import { WebSettings } from './WebSettings';
import { ActivityIndicator, Platform, Text } from 'react-native';
import { Switch } from '../ui/Switch';
import { useAttention } from '../attention/theme';
import { SetupMark, type MailProvider } from '../onboarding/SetupMark';
import { AllowRules } from './AllowRules';
import { AlertsEditor, RuleEditor } from './Editors';
import { settle } from './leaving.ts';
import { Finish, Mark, Page, Row, Section } from './Rows';
import { SignOut } from './SignOut';
import { undo } from '../ui/undo.ts';
import { ErrorText } from '../ui/Air';
import { Centered } from '../ui/LoadProblem';
import type { Mailbox } from './contract';
import { displayedNotifications, groupedRules, ruleText, policyLabel, sampleSettings, type PreferencePage, type Store } from './presentation';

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
  const value = displayedNotifications(store, box).enabled ? t('On') : t('Off');
  return store.pendingNotifications?.id === box.id ? value + ' · ' + t('Saving…') : value;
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
  back?: () => void;
  auth?: ReturnType<typeof useAuth>;
  setup?: {
    pending?: 'inbox' | 'assistant'; attemptedAssistant?: boolean; externalAssistant?: () => void;
    resumed: boolean; saveFailed: boolean; open: () => void; assistant: () => void; practice: () => void; connect?: () => void;
  };
  switchAccount?: () => void;
  chooseWorkspace?: (id: string) => void;
};

function AppVersion() {
  const air = useAttention();
  const version = installedVersion(Constants.expoConfig, Platform.OS);
  return version && <Text testID="app-version" selectable
    style={{ color: air.muted, fontSize: 13, lineHeight: 18, textAlign: 'center', marginTop: -8 }}>
    {t('Version {version}', { version })}
  </Text>;
}

function HelpRow({ open }: Pick<Props, 'open'>) {
  return <Row id="settings-help" title={t('Help')} detail={t('Guides and contact')}
    icon={<Mark name={{ ios: 'questionmark.circle', android: 'help' }} />} onPress={() => open({ name: 'Help' })} />;
}

function HelpScreen({ page, open, store, auth, setup, back }: Props & {
  page: Extract<PreferencePage, { name: 'Help' | 'Send us a message' }>;
}) {
  const { data, preview } = store;
  const live = !preview && auth;
  if (page.name === 'Send us a message') return live ? <ContactForm owner={data.user.id} email={data.user.email}
    request={(path, options) => auth.request(path, options)} topic={page.topic} done={() => back?.()} /> : null;
  return <Help article={page.article} rule={ruleText('dashboard', groupedRules(store, Platform.OS), data.chatEnabled)[0]}
    open={article => open({ name: 'Help', article })}
    contact={live ? topic => open({ name: 'Send us a message', topic }) : undefined}
    shortcuts={{
      Notifications: () => open({ name: 'Notifications' }), Approvals: () => open({ name: 'Approvals' }),
      Mailboxes: () => open({ name: 'Mailboxes' }),
      inbox: setup?.pending ? undefined : setup?.connect, assistant: setup?.pending ? undefined : setup?.assistant,
    }} />;
}

function SettingsRoot({ store, open, onExit, scenarios, auth, setup, switchAccount, retry, chooseWorkspace }: Props) {
  const { data, preview } = store;
  const labels = accountLabels(data);
  const total = data.mailboxes.length;
  const active = data.mailboxes.filter(box => box.status === 'active').length;
  const alerts = data.mailboxes.filter(box => displayedNotifications(store, box).enabled).length;
  const status = !total ? t('No mailboxes') : active === total ? t('All connected') : t(total - active === 1 ? '{count} needs attention' : '{count} need attention', {count: total - active});
  return <Page id="settings-home" waiting={store.stale}>
    <Section>
      <Row icon={<Mark name={{ ios: 'person.crop.circle', android: 'account_circle' }} />}
        title={labels.profile} detail={preview ? t('Sample account') : labels.detail} />
      {!preview && chooseWorkspace && workspaceOptions(data).length > 1 && <Row id="settings-workspace"
        icon={<Mark name={{ ios: 'square.stack', android: 'layers' }} />}
        title={t('Workspace')} detail={labels.workspace} onPress={() => open({ name: 'Workspace' })} />}
    </Section>
    {setup && <Section>
      {setup.resumed && <Row id="settings-setup" title={t('Resume setup')}
        icon={<Mark name={{ ios: 'paperplane', android: 'send' }} />} onPress={setup.open} />}
      {!setup.resumed && <Row id="settings-practice" title={t('Approval setup')} detail={t('Check your settings and try a practice approval.')} onPress={setup.practice}
        icon={<Mark name={{ ios: 'checkmark.circle', android: 'check_circle' }} />} />}
      {setup.connect && <Row id="settings-add-inbox" disabled={!!setup.pending || store.stale} title={setup.pending === 'inbox' ? t('Opening inbox setup…') : t('Connect an inbox')}
        icon={<Mark name={{ ios: 'envelope.badge', android: 'mail' }} />} onPress={setup.connect} />}
      <Row id="settings-assistant" disabled={!!setup.pending || store.stale} title={setup.pending === 'assistant' ? t('Opening assistant setup…') : t('Connect an AI assistant')}
        icon={<Mark name={{ ios: 'sparkles', android: 'auto_awesome' }} />} onPress={setup.assistant} />
    </Section>}
    <ErrorText message={setup?.saveFailed ? t('Couldn’t save setup progress on this device.') : null} />
    <Section label={t('Email')} note={preview ? t('Changes stay in this preview until you exit.') :
      data.canWrite ? t('Changes apply to this account.') : t('You have read-only access.')}>
      <Row title={t('Mailboxes')} detail={status} id="settings-mailboxes" onPress={() => open({ name: 'Mailboxes' })}
        icon={<Mark name={{ ios: 'tray', android: 'inbox' }} tone={active < total ? 'amber' : 'blue'} />} />
      <Row title={t('Approvals')} detail={t('How your assistant asks before sending')} id="settings-approvals"
        icon={<Mark name={{ ios: 'checkmark.seal', android: 'verified' }} />} onPress={() => open({ name: 'Approvals' })} />
      {!preview && setup && !data.noDelivery && <Row title={t('No-approval rules')} detail={t('Automation forwards that go out without approval')} id="settings-allow"
        icon={<Mark name={{ ios: 'arrowshape.turn.up.right', android: 'forward' }} />} onPress={() => open({ name: 'No-approval rules' })} />}
      <Row title={t('Notifications')} detail={!preview ? t('Approvals and web notifications') : alerts ? t('New mail in your browser') : t('Web notifications off')}
        id="settings-notifications" icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />}
        onPress={() => open({ name: 'Notifications' })} />
    </Section>
    {!preview && auth && (auth.biometric || auth.lockEnabled || auth.verifyDecisions) && <Section label={t('On this device')}
      note={auth.lockEnabled || auth.verifyDecisions ? t('Open the app to review requests while device protection is on.') : undefined}>
      <Row title={t('Unlock with {method}', {method: auth.biometric ?? t('device security')})}
        icon={<Mark name={{ ios: 'lock', android: 'lock' }} />}
        end={<Switch testID="lock-toggle" accessibilityLabel={t('App lock')} value={auth.lockEnabled}
          onValueChange={auth.setLockEnabled} />} />
      <Row title={t('Verify each decision')} detail={t('Use {method} to approve or reject a draft.', {method: auth.biometric ?? t('device security')})}
        icon={<Mark name={{ ios: 'checkmark.shield', android: 'verified_user' }} />}
        end={<Switch testID="verify-decisions-toggle" accessibilityLabel={t('Verify each decision')}
          value={auth.verifyDecisions} onValueChange={auth.setVerifyDecisions} />} />
    </Section>}
    {!preview && auth && <ErrorText message={auth.error} />}
    <Section><HelpRow open={open} /></Section>
    {!preview && auth && !auth.automatic && <JourneyChoice settings />}
    {!preview && setup && auth && <WebSettings auth={auth} workspaceId={data.workspaceId} refresh={retry} />}
    {!preview && auth && switchAccount && <Section>
      <Row id="switch-account" title={auth.automatic ? t('Switch to real sign-in') : t('Switch to test account')}
        detail={t('Signs out of this account on this device')} onPress={switchAccount}
        icon={<Mark name={{ ios: 'arrow.left.arrow.right', android: 'swap_horiz' }} />} />
    </Section>}
    {scenarios && <Section><Row id="preview-scenarios" title={t('Preview scenarios')}
      icon={<Mark name={{ ios: 'square.grid.2x2', android: 'grid_view' }} />} onPress={scenarios} /></Section>}
    {preview ? <Finish id="exit-preview" label={t('Exit preview')} action={onExit} /> : <SignOut signOut={onExit} />}
    <AppVersion />
  </Page>;
}

function Workspaces({ store: { data, saving, stale }, back, chooseWorkspace }: Props) {
  const [next, setNext] = useState<string>();
  async function choose(id: string) {
    if (id === data.workspaceId) return back?.();
    setNext(id);
    if (await settle(undo)) chooseWorkspace?.(id);
    setNext(undefined);
  }
  return <Page waiting={stale}>
    <Section note={t('Requests, drafts, activity, automations and settings belong to one workspace.')}>
      {workspaceOptions(data).map(({ id, name }, index) => <Row key={id} id={'workspace-' + index}
        title={accountLabels({ user: data.user, workspaceName: name }).workspace}
        // Wait for a change in this workspace to finish before leaving it.
        selected={id === data.workspaceId} disabled={!!next || saving || (stale && id !== data.workspaceId)}
        end={id === next ? <ActivityIndicator /> : undefined} onPress={() => void choose(id)} />)}
    </Section>
  </Page>;
}

export function Preferences(props: Props) {
  const { page, open, store, retry } = props;
  const { data, saving, stale } = store;
  const air = useAttention();
  // Help never depends on fresh settings. It is needed most when they fail.
  if (page?.name === 'Help' || page?.name === 'Send us a message') return <HelpScreen {...props} page={page} />;
  if (!page) return <SettingsRoot {...props} />;
  if ('mailboxId' in page) {
    const box = data.mailboxes.find(item => item.id === page.mailboxId);
    if (!box) return <Page><Centered alert icon={{ ios: 'envelope', android: 'mail' }} title={t('This mailbox is no longer available.')} /></Page>;
    if (page.name === 'Sending rule') return <RuleEditor box={box} store={store} />;
    if (page.name === 'New mail') return <AlertsEditor box={box} store={store} />;
    const connected = box.status === 'active';
    const reconnect = props.reconnect;
    const tools = props.auth && props.setup && data.canManageInboxes && !data.noDelivery;
    return <Page waiting={stale}>
      <Section label={t('Connection')} note={connected || reconnect ? undefined : t('Ask a workspace owner to reconnect this mailbox.')}>
        <Row title={box.displayName || box.email} icon={<SetupMark name={providerOf(box)} />} detail={[box.displayName && box.email, mailboxHealth(box)].filter(Boolean).join(' · ')} />
        {!connected && !tools && reconnect && <Row disabled={stale} id="mailbox-reconnect" title={t('Reconnect mailbox')} tone="blue"
          onPress={() => reconnect(box.id)} />}
      </Section>
      {tools && props.auth && <MailboxControls key={data.user.id + data.workspaceId + box.id}
        auth={props.auth} box={box} workspaceId={data.workspaceId} refresh={retry} />}
      <Section label={t('Controls')}>
        <Row title={t('Sending rule')} id="mailbox-rule" detail={policyLabel(store, box, Platform.OS)}
          onPress={() => open({ name: 'Sending rule', mailboxId: box.id })} />
        <Row title={t('Web notifications')} id="mailbox-alerts" detail={notificationLabel(store, box)}
          onPress={() => open({ name: 'New mail', mailboxId: box.id })} />
      </Section>
    </Page>;
  }
  if (page.name === 'Workspace') return <Workspaces {...props} />;
  if (page.name === 'No-approval rules') return props.auth && !store.preview
    ? <AllowRules key={data.user.id + data.workspaceId} auth={props.auth} workspaceId={data.workspaceId} /> : null;
  const connectedId = !store.preview && recentInbox(data.user.id, data.workspaceId);
  const approvals = page.name === 'Approvals';
  const alerts = page.name === 'Notifications';
  const route = approvals ? 'Sending rule' : alerts ? 'New mail' : 'Mailbox';
  const note = approvals ? t('Select a mailbox to review its sending rule.') :
    alerts ? t('Set browser alerts and quiet hours for each mailbox. Quiet hours also silence phone notifications.') :
      t('Select a mailbox to check its connection and settings.');
  return <Page waiting={stale}>
    {alerts && !store.preview && <PushPreference several={workspaceOptions(data).length > 1} />}
    {data.mailboxes.length ? <Section label={approvals ? t('Sending rules') : alerts ? t('Web notifications') : t('Your mailboxes')} note={note}>
      {data.mailboxes.map((box, index) => (
        <Row key={box.id} title={box.displayName || box.email} icon={<SetupMark name={providerOf(box)} />}
          id={'settings-mailbox-' + index} onPress={() => open({ name: route, mailboxId: box.id })}
          detail={[box.displayName && box.email, approvals ? policyLabel(store, box, Platform.OS) : alerts ? notificationLabel(store, box) : connectedId === box.id && box.status === 'active' ? t('Just connected') : mailboxHealth(box)].filter(Boolean).join(' · ')} />
      ))}
    </Section> : <Section><Row title={t('No mailboxes')} detail={data.canManageInboxes === false
      ? t('Ask a workspace owner to connect an inbox.') : t('This account has no mailboxes to manage.')} /></Section>}
    {props.setup?.connect && !approvals && !alerts && <Section>
      <Row id="settings-connect-inbox" disabled={!!props.setup.pending} title={props.setup.pending === 'inbox' ? t('Opening inbox setup…') : t('Connect an inbox')} tone="blue" onPress={props.setup.connect} />
    </Section>}
    {saving && !store.pendingRule && <ActivityIndicator accessibilityLabel={t('Saving')} color={air.blue} />}
  </Page>;
}
