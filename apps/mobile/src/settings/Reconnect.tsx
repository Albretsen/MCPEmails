import { t } from '../i18n/index.ts';
import { useBrowserLifetime } from '../onboarding/useBrowserLifetime';
import { useState } from 'react';
import { Text } from 'react-native';
import type { useAuth } from '../auth/useAuth';
import { openSetupPage } from '../onboarding/services';
import { useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import type { AppData, AttentionItem, Mailbox, RecoveryCommand } from './contract';
import { connectionOf, onHold } from './connection';
import { Mark, Page, Row, Section } from './Rows';

export function Reconnect({ auth, box, item, data, stale, saving, refresh, back, recover }: {
  auth?: ReturnType<typeof useAuth>; box: Mailbox; item: AttentionItem; data: AppData; stale: boolean; saving: boolean;
  refresh: () => void; back: () => void; recover: (change: RecoveryCommand) => Promise<boolean>;
}) {
  const browserSignal = useBrowserLifetime(auth, data.workspaceId);
  const air = useAttention();
  const [error, setError] = useState(false);
  const connection = connectionOf(box);
  if (connection?.state === 'unavailable') return <Page refresh={refresh}>
    <Section label={t('Mailbox unavailable')}>
      <Row title={box.email} icon={<Mark tone="amber" name={{ ios: 'exclamationmark.triangle', android: 'warning' }} />}
        detail={t('Microsoft accepted the sign-in, but there is no mailbox behind this account. Reconnecting won’t change that. If your mail is hosted elsewhere, remove this mailbox and connect it with IMAP.')} />
    </Section>
    <Action secondary label={t('Go back')} testID="request-close" onPress={back} />
  </Page>;
  if (!data.noDelivery && (data.canManageInboxes !== true || connection?.canReconnect === false)) return <Page refresh={refresh}>
    <Section label={t('Mailbox disconnected')}>
      <Row title={box.email} detail={t('Ask a workspace owner to reconnect this mailbox.')} />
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
  return <Page refresh={refresh}>
    <Section label={t('Mailbox disconnected')} note={data.noDelivery
      ? t('Restore this test mailbox without connecting a real email account.')
      : t('Check the address in your browser and select Reconnect. Close the browser when you’re done.')}>
      <Row title={box.email} icon={<Mark tone="amber" name={{ ios: 'link', android: 'link' }} />}
        detail={t('MCPEmails can’t sign in to this mailbox. Your assistant can’t read or send from it.')} />
    </Section>
    {!!waiting.length && <Section label={t('Waiting for you to reconnect')}>
      {waiting.map(row => <Row key={row.title} {...row} />)}
    </Section>}
    {error && <Text accessibilityRole="alert" style={{ color: air.error }}>{t('Couldn’t reconnect. Check the mailbox and try again.')}</Text>}
    <Action testID="reconnect-mailbox" label={stale ? t('Check connection') : data.noDelivery ? t('Reconnect mailbox') : t('Open mailbox')}
      busy={saving} onPress={stale ? refresh : connect} />
    <Action secondary label={t('Go back')} testID="request-close" onPress={back} />
  </Page>;
}
