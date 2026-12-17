import { useIsFocused } from '@react-navigation/native';
import { useLayoutEffect, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { confirmRule, RuleChoices } from '../settings/Editors';
import type { Mailbox, Policy } from '../settings/contract';
import { canSelect, groupedRules, type Store } from '../settings/presentation';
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
  const grouped = groupedRules(store, Platform.OS);
  return <View style={{ gap: 12 }}>
    {boxes.length === 1
      ? <Text selectable style={{ color: air.body, textAlign: 'center', fontSize: 16 }}>{box.email}</Text>
      : <Section>
          {choosing ? boxes.map(item => <Row key={item.id} title={item.email} selected={item.id === box.id}
            onPress={() => { setMailboxId(item.id); setChoosing(false); }} />)
            : <Row id="setup-mailbox" title={box.email} onPress={() => setChoosing(true)} disabled={store.saving} />}
        </Section>}
    {!choosing || boxes.length === 1 ? <ImmediateRule key={JSON.stringify([store.data.user.id, store.data.workspaceId,
      box.id, box.email, box.policy, grouped])} {...{ store, box, grouped }} /> : null}
  </View>;
}

function ImmediateRule({ store, box, grouped }: { store: Store; box: Mailbox; grouped: boolean }) {
  const focused = useIsFocused();
  const [failed, setFailed] = useState(false);
  // Confirmation may outlive the mailbox, permissions or screen. Binding the
  // editor to the displayed policy also invalidates it on an external update.
  const active = useRef<Store | null>(null);
  useLayoutEffect(() => {
    active.current = focused ? store : null;
    return () => { active.current = null; };
  }, [focused, store]);
  function select(policy: Policy) {
    if (!focused || store.stale || store.saving || policy === box.policy || !canSelect(store.data, box, policy)) return;
    confirmRule(box, store, policy, async () => {
      const latest = active.current;
      const current = latest?.data.mailboxes.find(item => item.id === box.id);
      if (!latest || latest.saving || latest.stale || current?.status !== 'active' ||
          current.policy !== box.policy || !canSelect(latest.data, current, policy)) return;
      setFailed(false);
      const saved = await latest.save(box.id, { policy, expectedPolicy: box.policy });
      if (active.current) setFailed(!saved);
    });
  }
  return <>
    <RuleChoices {...{ store, box, grouped, select }} selected={box.policy} />
    {store.saving && <AuthNotice message="Saving your rule…" />}
    {failed && <AuthNotice message="Couldn’t verify the change. Check the selected rule and try again." dismiss={() => setFailed(false)} />}
  </>;
}
