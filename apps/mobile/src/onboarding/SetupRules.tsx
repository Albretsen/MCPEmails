import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { ImmediateRule } from '../settings/Editors';
import type { Store } from '../settings/presentation';
import { Row, Section } from '../settings/Rows';
import { AuthNotice } from '../ui/AuthNotice';
import type { InboxStatus } from './model';

export function SetupRules({ store, retry, status, connect }: { connect?: () => void; store: Store; retry: () => void; status: InboxStatus }) {
  const air = useAttention();
  const [mailboxId, setMailboxId] = useState<string>();
  const [choosing, setChoosing] = useState(false);
  const boxes = store.data.mailboxes.filter(box => box.status === 'active');
  const box = boxes.find(item => item.id === mailboxId) ?? boxes.find(item => item.canEdit) ?? boxes[0];
  if (store.stale || status === 'error' || status === 'unknown') return <Section>
    <Row title="Check sending rules again" detail="Couldn’t load the latest rules." onPress={retry} />
  </Section>;
  if (status === 'loading') return <AuthNotice message="Checking your inboxes…" />;
  if (!box) return <Section>
    <Row title="Connect an inbox first" onPress={connect} detail="You can choose its sending rule in Settings once it’s connected." />
    <Row title="Check again" tone="blue" onPress={retry} />
  </Section>;
  return <View style={{ gap: 12 }}>
    {boxes.length === 1
      ? <Text selectable style={{ color: air.body, textAlign: 'center', fontSize: 16 }}>{box.email}</Text>
      : <Section>
          {choosing ? boxes.map(item => <Row key={item.id} title={item.email} selected={item.id === box.id}
            onPress={() => { setMailboxId(item.id); setChoosing(false); }} />)
            : <Row id="setup-mailbox" title={box.email} onPress={() => setChoosing(true)} disabled={store.saving} />}
        </Section>}
    {!choosing || boxes.length === 1 ? <ImmediateRule store={store} box={box} /> : null}
  </View>;
}
