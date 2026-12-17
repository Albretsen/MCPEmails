import { useState } from 'react';
import { Linking, Text } from 'react-native';
import { useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import type { AppData, AttentionItem, Mailbox, RecoveryCommand } from './contract';
import { Mark, Page, Row, Section } from './Rows';

export function Reconnect({ box, item, data, stale, saving, refresh, back, recover }: {
  box: Mailbox; item: AttentionItem; data: AppData; stale: boolean; saving: boolean;
  refresh: () => void; back: () => void; recover: (change: RecoveryCommand) => Promise<boolean>;
}) {
  const air = useAttention();
  const [error, setError] = useState(false);
  async function connect() {
    setError(false);
    if (data.noDelivery) {
      if (await recover({ action: 'reconnect', mailboxId: box.id, version: item.createdAt })) back();
      else setError(true);
      return;
    }
    try {
      await Linking.openURL('https://staging.mcpemails.com/dashboard/inboxes');
    } catch { setError(true); }
  }
  return <Page refresh={refresh}>
    <Section label="Mailbox disconnected" note={data.noDelivery
      ? 'Restore this test mailbox without connecting a real email account.'
      : 'Sign in to the same workspace in your browser. Choose this address and select Reconnect. Return here when you’re done.'}>
      <Row title={box.email} detail={box.provider} icon={<Mark tone="amber" name={{ ios: 'link', android: 'link' }} />} />
    </Section>
    {error && <Text accessibilityRole="alert" style={{ color: air.error }}>Couldn’t reconnect. Check the mailbox and try again.</Text>}
    <Action testID="reconnect-mailbox" label={stale ? 'Check connection' : data.noDelivery ? 'Reconnect mailbox' : 'Open inboxes'}
      busy={saving} onPress={stale ? refresh : connect} />
    <Action secondary label="Go back" testID="request-close" onPress={back} />
  </Page>;
}
