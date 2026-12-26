import { t } from '../i18n/index.ts';
import { useMemo } from 'react';
import { ActivityIndicator, Platform } from 'react-native';
import type { useAuth } from '../auth/useAuth';
import { recentInbox } from '../onboarding/inboxAttempt';
import { SetupMark } from '../onboarding/SetupMark';
import { useAttention } from '../attention/theme';
import { Centered } from '../ui/LoadProblem';
import type { MailStatus } from '../ui/MailRow';
import { mailboxHealth } from './connection';
import type { Mailbox } from './contract';
import { inboxState } from './feedState';
import { inboxClient } from './inboxClient';
import { CheckConnection, DraftsInChat, SenderName } from './InboxTools';
import { displayedNotifications, policyLabel, providerOf, type PreferencePage, type Store } from './presentation';
import { hoursText } from './quiet';
import { Page, Row, Section } from './Rows';
import { useWebPage, WebRow } from './web';

/** Only for a person who can manage the inboxes here. */
export type Tools = { auth: ReturnType<typeof useAuth>; refresh?: () => void };
export type Connect = { start: () => void; busy: boolean };
type Props = { store: Store; open: (page: PreferencePage) => void; tools?: Tools };

/** How an inbox is, on the line below its address. In color when there is something to do. */
function stateOf({ data, preview }: Store, box: Mailbox): { detail?: string; status?: MailStatus } {
  const state = inboxState(data, box);
  if (state !== 'connected') return { status: { text: mailboxHealth(box), tone: state === 'attention' ? 'amber' : 'blue' } };
  return { detail: !preview && recentInbox(data.user.id, data.workspaceId) === box.id ? t('Just connected') : t('Connected') };
}

export function NoInboxes({ connect, id = 'settings-connect-inbox' }: { connect?: Connect; id?: string }) {
  return <Centered icon={{ ios: 'tray', android: 'inbox' }} title={t('No inboxes')}
    detail={connect ? undefined : t('Ask a workspace owner to connect an inbox.')}
    action={connect && { label: t('Connect an inbox'), id, busy: connect.busy, press: connect.start }} />;
}

export function Inboxes({ store, open, tools, connect }: Props & { connect?: Connect }) {
  const air = useAttention();
  const { data, stale } = store;
  const web = useWebPage(tools?.auth, data.workspaceId, tools?.refresh);
  if (!data.mailboxes.length) return <Page waiting={stale}><NoInboxes connect={connect} /></Page>;
  return <Page waiting={stale}>
    <Section>
      {data.mailboxes.map((box, index) => {
        const row = { id: 'settings-mailbox-' + index, title: box.email, icon: <SetupMark name={providerOf(box)} />, ...stateOf(store, box) };
        // Nothing to set up here before it is connected, so it goes straight on.
        return tools && inboxState(data, box) === 'unfinished' ? <WebRow key={box.id} {...row} web={web} target="mailbox" mailboxId={box.id} />
          : <Row key={box.id} {...row} onPress={() => open({ name: 'Mailbox', mailboxId: box.id })} />;
      })}
    </Section>
    {connect && <Section>
      <Row id="settings-connect-inbox" title={t('Connect an inbox')} tone="blue" disabled={connect.busy || stale} onPress={connect.start}
        end={connect.busy ? <ActivityIndicator accessibilityLabel={t('Opening…')} color={air.blue} /> : undefined} />
    </Section>}
  </Page>;
}

export function InboxPage({ box, store, open, tools, reconnect }: Props & { box: Mailbox; reconnect?: (mailboxId: string) => void }) {
  const { data, stale } = store;
  const state = inboxState(data, box);
  const web = useWebPage(tools?.auth, data.workspaceId, tools?.refresh);
  const { request, userId } = tools?.auth ?? {};
  const client = useMemo(() => request && userId ? inboxClient(request, { userId, workspaceId: data.workspaceId }, box.id) : undefined,
    [request, userId, data.workspaceId, box.id]);
  const { enabled, ...hours } = displayedNotifications(store, box);
  const notifications = () => open({ name: 'New mail', mailboxId: box.id });
  return <Page waiting={stale}>
    <Section note={state === 'attention' && !reconnect ? t('Ask a workspace owner to reconnect this inbox.')
      : state === 'unfinished' && !tools ? t('A workspace owner has to finish connecting this inbox.') : undefined}>
      <Row title={box.email} icon={<SetupMark name={providerOf(box)} />} {...stateOf(store, box)} />
      {state === 'attention' && reconnect && <Row id="mailbox-reconnect" title={t('Reconnect')} tone="blue" disabled={stale} onPress={() => reconnect(box.id)} />}
      {state === 'unfinished' && tools && <WebRow id="mailbox-finish" title={t('Finish connecting')} tone="blue" web={web} target="mailbox" mailboxId={box.id} />}
      {state === 'connected' && client && <CheckConnection client={client} rejected={tools?.refresh} />}
      {state === 'connected' && client && <WebRow id="mailbox-reconnect" title={t('Reconnect or remove')} tone="blue" web={web} target="mailbox" mailboxId={box.id} />}
    </Section>
    {state !== 'unfinished' && <>
      <Section label={t('Sending')}>
        <Row title={t('Ask me before sending')} id="mailbox-rule" detail={policyLabel(store, box, Platform.OS)}
          onPress={() => open({ name: 'Sending rule', mailboxId: box.id })} />
      </Section>
      {client && <SenderName box={box} client={client} refresh={tools?.refresh} />}
      <Section label={t('Notifications')}>
        <Row title={t('Quiet hours')} id="mailbox-quiet" value={hoursText(hours)} onPress={notifications} />
        <Row title={t('New mail in your browser')} id="mailbox-alerts" value={enabled ? t('On') : t('Off')} onPress={notifications} />
      </Section>
      {client && <DraftsInChat box={box} client={client} stale={stale} />}
    </>}
  </Page>;
}
