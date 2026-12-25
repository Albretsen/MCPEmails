import { t } from '../i18n/index.ts';
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { ruleHint } from './firstApproval';
import { ImmediateRule } from '../settings/Editors';
import { groupedRules, policyLabel, type Store } from '../settings/presentation';
import { Row, Section } from '../settings/Rows';
import { useAttention } from '../attention/theme';
import { ErrorText } from '../ui/Air';
import type { InboxStatus } from './model';

export function SetupRules({ store, retry, status, connect, mailboxId, selectMailbox }: {
  connect?: () => void; store: Store; retry: () => void; status: InboxStatus;
  mailboxId?: string; selectMailbox: (id: string) => void;
}) {
  const air = useAttention();
  const [editing, setEditing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const boxes = store.data.mailboxes.filter(box => box.status === 'active');
  const box = boxes.find(item => item.id === mailboxId) ?? boxes.find(item => item.canEdit) ?? boxes[0];
  if (store.stale || status === 'error' || status === 'unknown') return <View style={{ gap: 12 }}>
    <ErrorText message={t('Couldn’t load the latest rules.')} />
    <Section><Row title={t('Check sending rules again')} onPress={retry} /></Section>
  </View>;
  if (status === 'loading') return <Text accessibilityLiveRegion="polite" style={{ color: air.body, fontSize: 15, lineHeight: 21, textAlign: 'center' }}>{t('Checking your inboxes…')}</Text>;
  if (!box) return <Section>
    <Row title={connect ? t('Connect an inbox first') : t('Ask a workspace owner to connect an inbox')} onPress={connect} detail={connect ? t('Once connected, check its sending rule here.') : undefined} />
    <Row title={t('Check again')} tone="blue" onPress={retry} />
  </Section>;
  const pending = store.pendingRule?.id === box.id;
  const picker = choosing && boxes.length > 1;
  return <View style={{ gap: 12 }}>
    <Section label={t('Sending rule')} note={picker ? undefined : pending ? t('Saving rule…') :
      ruleHint(box, store.data.canWrite, groupedRules(store, Platform.OS))}>
      {picker ? boxes.map(item => <Row key={item.id} title={item.email} selected={item.id === box.id}
        onPress={() => { selectMailbox(item.id); setChoosing(false); }} />)
        : <Row id="setup-mailbox" title={box.email} disabled={store.saving}
            onPress={boxes.length > 1 ? () => { setChoosing(true); setEditing(false); } : undefined} />}
      {!picker && <Row id="setup-rule" title={policyLabel(store, box, Platform.OS)}
        detail={store.data.canWrite && box.canEdit ? editing ? t('Hide options') : t('Change sending rule') : t('Read only')}
        onPress={store.data.canWrite && box.canEdit ? () => setEditing(!editing) : undefined} />}
    </Section>
    {!picker && editing && <ImmediateRule store={store} box={box} />}
  </View>;
}
