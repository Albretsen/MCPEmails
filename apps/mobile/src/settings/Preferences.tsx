import { t } from '../i18n/index.ts';
import { ContactForm, Help } from '../help/Help';
import { installedVersion } from './version.ts';
import { accountLabels } from './identity';
import { workspaceOptions } from './workspace';
import { PushPreference } from '../notifications/PushPreference';
import { pushLook } from '../notifications/pushLook.ts';
import { usePushPreference } from '../notifications/useApprovalPush';
import { JourneyChoice } from '../journey/JourneyChoice';
import Constants from 'expo-constants';
import { useEffect, useRef, useState } from 'react';
import type { useAuth } from '../auth/useAuth';
import { WebSettings } from './WebSettings';
import { ActivityIndicator, Platform, Text } from 'react-native';
import { Switch } from '../ui/Switch';
import { useAttention } from '../attention/theme';
import { SetupMark } from '../onboarding/SetupMark';
import { AllowRules } from './AllowRules';
import { askSummary } from './asking';
import { BrowserSwitches, RuleEditor } from './Editors';
import { inboxesState } from './feedState';
import { Inboxes, InboxPage, NoInboxes, type Connect, type Tools } from './Inboxes';
import { QuietHours } from './QuietHours';
import { settle } from './signingOut.ts';
import { Finish, Mark, Page, Row, Section } from './Rows';
import { SignOut } from './SignOut';
import { undo } from '../ui/undo.ts';
import { ErrorText } from '../ui/Air';
import { Centered } from '../ui/LoadProblem';
import { policyLabel, providerOf, sampleSettings, type PreferencePage, type Store } from './presentation';

// Created only inside the disposable sample stack. No account or transport.
export function useSampleSettings(): Store {
  const [data, setData] = useState(sampleSettings);
  return { data, preview: true, saving: false, stale: false, async save(id, update) {
    setData(current => ({ ...current, mailboxes: current.mailboxes.map(box =>
      !(typeof id === 'string' ? [id] : id).includes(box.id) ? box : 'policy' in update ? { ...box, policy: update.policy }
        : 'name' in update ? { ...box, displayName: update.name } : { ...box, notifications: { ...box.notifications, ...update.notifications } }) }));
    return true;
  } };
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
    pending?: 'inbox' | 'assistant'; resumed: boolean; open: () => void; assistant: () => void; practice: () => void; connect?: () => void;
  };
  switchAccount?: () => void;
  chooseWorkspace?: (id: string) => void;
  /** Before it is chosen. False: the phone has nothing of it, and it can’t be read now. */
  readWorkspace?: (id: string) => Promise<boolean>;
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
  if (page.name === 'Send us a message') return live ? <ContactForm email={data.user.email}
    request={(path, options) => auth.request(path, options)} topic={page.topic} done={() => back?.()} /> : null;
  return <Help article={page.article}
    open={article => open({ name: 'Help', article })}
    contact={live ? topic => open({ name: 'Send us a message', topic }) : undefined}
    shortcuts={{
      Notifications: () => open({ name: 'Notifications' }), Approvals: () => open({ name: 'Approvals' }),
      Mailboxes: () => open({ name: 'Mailboxes' }),
      inbox: setup?.pending ? undefined : setup?.connect, assistant: setup?.assistant,
    }} />;
}

/** The value on this row is about this phone. What browsers show is on the page itself. */
function NotificationsRow({ open }: Pick<Props, 'open'>) {
  const { state, wants } = usePushPreference();
  return <NotificationsLink open={open} value={state === 'unavailable' ? undefined : pushLook(state, wants).on ? t('On') : t('Off')} />;
}
const NotificationsLink = ({ open, value }: Pick<Props, 'open'> & { value?: string }) => <Row title={t('Notifications')} id="settings-notifications"
  value={value} icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />} onPress={() => open({ name: 'Notifications' })} />;

// What a person looks for most comes first: their email, then this phone, then help and what is on the web.
function SettingsRoot({ store, open, onExit, scenarios, auth, setup, switchAccount, retry, chooseWorkspace }: Props) {
  const air = useAttention();
  const { data, preview } = store;
  const labels = accountLabels(data);
  const { state, text } = inboxesState(data);
  const live = !preview && auth;
  const method = auth?.biometric ?? t('device security');
  return <Page id="settings-home">
    <Section>
      <Row icon={<Mark name={{ ios: 'person.crop.circle', android: 'account_circle' }} />}
        title={labels.profile} detail={preview ? t('Sample account') : labels.detail} />
      {!preview && chooseWorkspace && workspaceOptions(data).length > 1 && <Row id="settings-workspace"
        icon={<Mark name={{ ios: 'square.stack', android: 'layers' }} />}
        title={t('Workspace')} detail={labels.workspace} onPress={() => open({ name: 'Workspace' })} />}
    </Section>
    {setup?.resumed && <Section>
      <Row id="settings-setup" title={t('Resume setup')} icon={<Mark name={{ ios: 'paperplane', android: 'send' }} />} onPress={setup.open} />
    </Section>}
    <Section label={t('Email')} note={preview ? t('Changes stay in this preview until you exit.') :
      data.canWrite ? undefined : t('You have read-only access.')}>
      <Row title={t('Inboxes')} value={text} id="settings-mailboxes" onPress={() => open({ name: 'Mailboxes' })}
        icon={<Mark name={{ ios: 'tray', android: 'inbox' }} tone={state === 'attention' ? 'amber' : 'blue'} />} />
      {setup?.connect && <Row id="settings-add-inbox" disabled={!!setup.pending} title={t('Connect an inbox')}
        icon={<Mark name={{ ios: 'envelope.badge', android: 'mail' }} />} onPress={setup.connect}
        end={setup.pending === 'inbox' ? <ActivityIndicator accessibilityLabel={t('Opening…')} color={air.blue} /> : undefined} />}
      {setup && <Row id="settings-assistant" title={t('Assistants')}
        icon={<Mark name={{ ios: 'sparkles', android: 'auto_awesome' }} />} onPress={setup.assistant} />}
      <Row title={t('Ask me before sending')} value={askSummary(store)} id="settings-approvals"
        icon={<Mark name={{ ios: 'checkmark.seal', android: 'verified' }} />} onPress={() => open({ name: 'Approvals' })} />
      {!preview && setup && !data.noDelivery && <Row title={t('Always allowed')} detail={t('Forwards that go out without asking you')} id="settings-allow"
        icon={<Mark name={{ ios: 'arrowshape.turn.up.right', android: 'forward' }} />} onPress={() => open({ name: 'No-approval rules' })} />}
    </Section>
    <Section label={t('On this phone')}
      note={live && (auth.lockEnabled || auth.verifyDecisions) ? t('With one of these on, you decide in the app, not from a notification.') : undefined}>
      {preview ? <NotificationsLink open={open} /> : <NotificationsRow open={open} />}
      {live && (auth.biometric || auth.lockEnabled) && <Row title={t('Unlock with {method}', { method })}
        icon={<Mark name={{ ios: 'lock', android: 'lock' }} />}
        end={<Switch testID="lock-toggle" accessibilityLabel={t('App lock')} value={auth.lockEnabled}
          onValueChange={auth.setLockEnabled} />} />}
      {live && (auth.biometric || auth.verifyDecisions) && <Row title={t('Verify each decision')} detail={t('Asks for {method} before you approve or reject.', { method })}
        icon={<Mark name={{ ios: 'checkmark.shield', android: 'verified_user' }} />}
        end={<Switch testID="verify-decisions-toggle" accessibilityLabel={t('Verify each decision')}
          value={auth.verifyDecisions} onValueChange={auth.setVerifyDecisions} />} />}
    </Section>
    {live && <ErrorText message={auth.error} />}
    <Section>
      <HelpRow open={open} />
      {setup && !setup.resumed && <Row id="settings-practice" title={t('Approval setup')} detail={t('Inboxes, assistants and notifications')} onPress={setup.practice}
        icon={<Mark name={{ ios: 'checkmark.circle', android: 'check_circle' }} />} />}
    </Section>
    {live && setup && <WebSettings auth={auth} workspaceId={data.workspaceId} refresh={retry} />}
    {live && !auth.automatic && <JourneyChoice settings />}
    {live && switchAccount && <Section>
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

function Workspaces({ store: { data, saving }, back, chooseWorkspace, readWorkspace }: Props) {
  const [next, setNext] = useState<string>();
  const open = useRef(false);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  async function choose(id: string) {
    if (id === data.workspaceId) return back?.();
    undo.again('workspace');
    setNext(id);
    if (await settle(undo)) {
      const there = await readWorkspace?.(id);
      // Somebody who has gone back stays where they are.
      if (!open.current) return;
      if (there) return chooseWorkspace?.(id);
      undo.tell({ message: t('Couldn’t open this workspace. Check your connection and try again.'), failed: true, about: 'workspace' });
    }
    setNext(undefined);
  }
  return <Page>
    <Section note={t('Requests, drafts, activity, automations and settings belong to one workspace.')}>
      {workspaceOptions(data).map(({ id, name }, index) => <Row key={id} id={'workspace-' + index}
        title={accountLabels({ user: data.user, workspaceName: name }).workspace}
        // Wait for a change in this workspace to finish before leaving it.
        selected={id === data.workspaceId} disabled={!!next || saving}
        end={id === next ? <ActivityIndicator /> : undefined} onPress={() => void choose(id)} />)}
    </Section>
  </Page>;
}

/** Several inboxes: each of them opens its own page. A single one is right here. */
function Approvals({ store, open, connect }: Pick<Props, 'store' | 'open'> & { connect?: Connect }) {
  const { mailboxes } = store.data;
  if (!mailboxes.length) return <Page><NoInboxes connect={connect} /></Page>;
  return <Page>
    {mailboxes.length === 1 ? <RuleEditor box={mailboxes[0]} store={store} /> : <Section>
      {mailboxes.map((box, index) => <Row key={box.id} id={'settings-mailbox-' + index} title={box.email} icon={<SetupMark name={providerOf(box)} />}
        detail={policyLabel(store, box, Platform.OS)} onPress={() => open({ name: 'Sending rule', mailboxId: box.id })} />)}
    </Section>}
  </Page>;
}

function Notifications({ store, open }: Pick<Props, 'store' | 'open'>) {
  const { mailboxes } = store.data;
  const each = (mailboxId: string) => open({ name: 'New mail', mailboxId });
  return <Page>
    {!store.preview && <PushPreference several={workspaceOptions(store.data).length > 1} />}
    {mailboxes.length > 0 && <QuietHours boxes={mailboxes} store={store} open={box => each(box.id)} />}
    {mailboxes.length === 1 ? <BrowserSwitches box={mailboxes[0]} store={store} /> : mailboxes.length > 1 &&
      <Section label={t('New mail in your browser')} note={t('Shown in browsers where you turned on notifications.')}>
        {mailboxes.map((box, index) => <Row key={box.id} id={'settings-mailbox-' + index} title={box.email} icon={<SetupMark name={providerOf(box)} />}
          value={box.notifications.enabled ? t('On') : t('Off')} onPress={() => each(box.id)} />)}
      </Section>}
  </Page>;
}

export function Preferences(props: Props) {
  const { page, open, store, retry, auth, setup } = props;
  const { data, preview } = store;
  // Help never depends on fresh settings. It is needed most when they fail.
  if (page?.name === 'Help' || page?.name === 'Send us a message') return <HelpScreen {...props} page={page} />;
  if (!page) return <SettingsRoot {...props} />;
  const tools: Tools | undefined = auth && setup && data.canManageInboxes && !data.noDelivery ? { auth, refresh: retry } : undefined;
  const connect: Connect | undefined = setup?.connect && { start: setup.connect, busy: setup.pending === 'inbox' };
  if ('mailboxId' in page) {
    const box = data.mailboxes.find(item => item.id === page.mailboxId);
    if (!box) return <Page><Centered alert icon={{ ios: 'envelope', android: 'mail' }} title={t('This inbox is no longer available.')} /></Page>;
    if (page.name === 'Sending rule') return <Page><RuleEditor box={box} store={store} /></Page>;
    if (page.name === 'New mail') return <Page>
      <QuietHours boxes={[box]} store={store} label={box.email} />
      <BrowserSwitches box={box} store={store} />
    </Page>;
    return <InboxPage key={data.user.id + data.workspaceId + box.id} {...{ box, store, open, tools }} reconnect={props.reconnect} />;
  }
  switch (page.name) {
    case 'Workspace': return <Workspaces {...props} />;
    case 'No-approval rules': return auth && !preview ? <AllowRules key={data.user.id + data.workspaceId} auth={auth} workspaceId={data.workspaceId} /> : null;
    case 'Approvals': return <Approvals {...{ store, open, connect }} />;
    case 'Notifications': return <Notifications {...{ store, open }} />;
    default: return <Inboxes {...{ store, open, tools, connect }} />;
  }
}
