import { t } from '../i18n/index.ts';
import { useBrowserLifetime } from '../onboarding/useBrowserLifetime';
import { useState } from 'react';
import type { useAuth } from '../auth/useAuth';
import { openSetupPage } from '../onboarding/services';
import { Action, ErrorText } from '../ui/Air';
import type { AppData, AttentionItem, Mailbox, RecoveryCommand } from './contract';
import { connectionOf, onHold } from './connection';
import { Mark, Page, Row, Section, Unlinked } from './Rows';

export function Reconnect({ auth, box, item, data, stale, saving, refresh, back, recover }: {
  auth?: ReturnType<typeof useAuth>; box: Mailbox; item: AttentionItem; data: AppData; stale: boolean; saving: boolean;
  refresh: () => void; back: () => void; recover: (change: RecoveryCommand) => Promise<boolean>;
}) {
  const browserSignal = useBrowserLifetime(auth, data.workspaceId);
  const [error, setError] = useState(false);
  const connection = connectionOf(box);
  if (connection?.state === 'unavailable') return <Page refresh={refresh}>
    <Section label={t('Inbox unavailable')}>
      <Row title={box.email} icon={<Mark tone="amber" name={{ ios: 'exclamationmark.triangle', android: 'warning' }} />}
        detail={t('Microsoft accepted the sign-in, but this account has no email. Reconnecting won’t change that. If your email is somewhere else, remove this inbox and connect it with IMAP.')} />
    </Section>
    <Action secondary label={t('Go back')} testID="request-close" onPress={back} />
  </Page>;
  if (!data.noDelivery && (data.canManageInboxes !== true || connection?.canReconnect === false)) return <Page refresh={refresh}>
    <Section label={t('Inbox disconnected')}>
      <Row title={box.email} detail={t('Ask a workspace owner or admin to reconnect this inbox.')} />
    </Section>
    <Action secondary label={t('Go back')} testID="request-close" onPress={back} />
  </Page>;
  async function connect() {
    setError(false);
    if (data.noDelivery) {
      if (await recover({ action: 'reconnect', mailboxId: box.id, version: item.createdAt })) back();
      else setError(true);
      return;
    }
    if (!await openSetupPage(auth ?? null, 'mailbox', undefined, { signal: browserSignal(), workspaceId: data.workspaceId, mailboxId: box.id, onRetry: () => void connect() })) setError(true);
    else refresh();
  }
  const waiting = onHold(connection);
  return <Page refresh={refresh} waiting={stale}>
    <Section label={t('Inbox disconnected')} note={data.noDelivery
      ? t('Restore this test inbox without connecting a real email account.')
      : t('Check the address in your browser and select Reconnect. Close the browser when you’re done.')}>
      <Row title={box.email} icon={<Unlinked />}
        detail={t('MCPEmails can’t sign in to this inbox. Your assistant can’t read or send from it.')} />
    </Section>
    {!!waiting.length && <Section label={t('Waiting for you to reconnect')}>
      {waiting.map(row => <Row key={row.title} {...row} />)}
    </Section>}
    <ErrorText message={error ? t('Couldn’t reconnect. Check the inbox and try again.') : null} />
    <Action testID="reconnect-mailbox" label={data.noDelivery ? t('Reconnect inbox') : t('Reconnect')}
      busy={saving} disabled={stale} onPress={connect} />
    <Action secondary label={t('Go back')} testID="request-close" onPress={back} />
  </Page>;
}
