import { t } from '../i18n/index.ts';
import { useState } from 'react';
import type { useAuth } from '../auth/useAuth';
import { Action, ErrorText } from '../ui/Air';
import type { AppData, AttentionItem, Mailbox, RecoveryCommand } from './contract';
import { connectionOf, onHold } from './connection';
import { Mark, Page, Row, Section, Unlinked } from './Rows';
import { useWebPage } from './web';

export function Reconnect({ auth, box, item, data, stale, saving, refresh, refreshing, back, recover }: {
  auth: ReturnType<typeof useAuth>; box: Mailbox; item: AttentionItem; data: AppData; saving: boolean;
  refresh: () => void; refreshing: boolean; stale: boolean;
  back: () => void; recover: (change: RecoveryCommand) => Promise<boolean>;
}) {
  const web = useWebPage(auth, data.workspaceId, refresh);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pull = { refresh, refreshing, failed: stale };
  const connection = connectionOf(box);
  if (connection?.state === 'unavailable') return <Page {...pull}>
    <Section label={t('Mailbox unavailable')}>
      <Row title={box.email} icon={<Mark tone="amber" name={{ ios: 'exclamationmark.triangle', android: 'warning' }} />}
        detail={t('Microsoft accepted the sign-in, but there is no mailbox behind this account. Reconnecting won’t change that. If your mail is hosted elsewhere, remove this mailbox and connect it with IMAP.')} />
    </Section>
    <Action secondary label={t('Go back')} testID="request-close" onPress={back} />
  </Page>;
  if (!data.noDelivery && (data.canManageInboxes !== true || connection?.canReconnect === false)) return <Page {...pull}>
    <Section label={t('Mailbox disconnected')}>
      <Row title={box.email} detail={t('Ask a workspace owner to reconnect this mailbox.')} />
    </Section>
    <Action secondary label={t('Go back')} testID="request-close" onPress={back} />
  </Page>;
  /** Only for a test mailbox. A real one is reconnected on the web. */
  async function restore() {
    setFailed(false);
    setBusy(true);
    const done = await recover({ action: 'reconnect', mailboxId: box.id, version: item.createdAt });
    setBusy(false);
    if (done) back(); else setFailed(true);
  }
  const waiting = onHold(connection);
  return <Page {...pull}>
    <Section label={t('Mailbox disconnected')} note={data.noDelivery
      ? t('Restore this test mailbox without connecting a real email account.')
      : t('Check the address in your browser and select Reconnect. Close the browser when you’re done.')}>
      <Row title={box.email} icon={<Unlinked />}
        detail={t('MCPEmails can’t sign in to this mailbox. Your assistant can’t read or send from it.')} />
    </Section>
    {!!waiting.length && <Section label={t('Waiting for you to reconnect')}>
      {waiting.map(row => <Row key={row.title} {...row} />)}
    </Section>}
    <ErrorText message={failed ? t('Couldn’t reconnect. Check the mailbox and try again.')
      : web.failed ? t('Couldn’t open this page. Check your connection and try again.') : null} />
    <Action testID="reconnect-mailbox" label={data.noDelivery ? t('Reconnect mailbox') : t('Open mailbox')}
      busy={busy || saving || !!web.opening}
      onPress={data.noDelivery ? restore : () => web.open('mailbox', 'reconnect-mailbox', { mailboxId: box.id })} />
    <Action secondary label={t('Go back')} testID="request-close" onPress={back} />
  </Page>;
}
