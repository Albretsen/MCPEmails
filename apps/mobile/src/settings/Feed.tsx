import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SkyScrollView } from '../attention/SkyScrollView';
import { useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import { Touch, space } from '../ui/Touch';
import type { AppData, AttentionItem } from './contract';
import { Mark, Row, Section } from './Rows';

function ItemIcon({ kind }: Pick<AttentionItem, 'kind'>) {
  return kind === 'approval' ? <Mark name={{ ios: 'paperplane', android: 'send' }} />
    : kind === 'failed' ? <Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone="error" />
      : <Mark name={{ ios: 'link', android: 'link_off' }} tone="amber" />;
}

export function Feed({ data, settings, activity, open, refresh, refreshing, stale, connect }: {
  connect?: () => void;
  data: AppData; settings: () => void; activity: () => void; open: (item: AttentionItem) => void;
  refresh: () => void; refreshing: boolean; stale: boolean;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const blocks = [
    ['For approval', data.attention.filter(item => item.kind === 'approval')],
    ['Needs a fix', data.attention.filter(item => item.kind !== 'approval')],
  ] as const;
  return (
    <SkyScrollView testID="home"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      contentContainerStyle={{ paddingTop: inset.top + 12, paddingBottom: inset.bottom + 20 }}>
      <LinearGradient pointerEvents="none" style={[StyleSheet.absoluteFill, { height: 340 }]}
        colors={[air.sky, air.page]} />
      <View style={[s.content, { paddingHorizontal: Math.max(space[20], inset.left, inset.right) }]}>
        <View style={s.head}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[s.caption, { color: air.body }]}>{data.workspaceName ?? data.user.email}{data.noDelivery ? ' · Staging' : ''}</Text>
            <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[s.title, { color: air.ink }]}>Attention</Text>
          </View>
          <Touch testID="open-settings" accessibilityLabel="Settings" accessibilityRole="button"
            style={[s.gear, { backgroundColor: air.paper }]} onPress={settings}>
            <SymbolView name={{ ios: 'gearshape', android: 'settings' }} size={24} tintColor={air.ink} />
          </Touch>
        </View>
        {stale ? <Section label="Updates paused">
          <Row title="Try again" tone="blue" detail="Couldn’t check for new requests." onPress={refresh} />
        </Section> : <>
          {blocks.map(([label, items]) => items.length ? <Section label={label} key={label}>
            {items.map((item, index) => {
              const mailbox = data.mailboxes.find(box => box.id === item.mailboxId);
              return <Row key={item.id} icon={<ItemIcon kind={item.kind} />} title={item.subject}
                detail={item.recipients.length ? 'To ' + item.recipients.join(', ') : mailbox?.email}
                id={'attention-' + item.kind + '-' + index} onPress={() => open(item)} />;
            })}
          </Section> : null)}
          {!data.attention.length && <View style={s.clear}>
            <SymbolView name={{ ios: 'checkmark.circle', android: 'check_circle' }} size={48} tintColor={air.blue} />
            <Text accessibilityRole="header" style={[s.title, { fontSize: 25, color: air.ink }]}>
              {data.mailboxes.length ? 'You’re all caught up' : 'No connected inbox'}
            </Text>
            {!data.mailboxes.length && connect && <Action label="Connect an inbox" testID="connect-inbox" onPress={connect} />}
            {data.activity && <Touch testID="open-activity" accessibilityRole="button" onPress={activity}
              style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: air.blue, fontSize: 17, fontWeight: '600' }}>Recent activity</Text>
            </Touch>}
          </View>}
          {!!data.attention.length && data.activity && <Section>
            <Row id="open-activity" title="Recent activity" onPress={activity}
              icon={<Mark name={{ ios: 'clock.arrow.circlepath', android: 'history' }} />} />
          </Section>}
        </>}
      </View>
    </SkyScrollView>
  );
}

const s = StyleSheet.create({
  content: { flexGrow: 1, width: '100%', maxWidth: 600, alignSelf: 'center', gap: space[24] },
  head: { flexDirection: 'row', gap: space[12], alignItems: 'center' },
  caption: { fontSize: 15, lineHeight: 21 },
  title: { fontSize: 36, fontWeight: '700', letterSpacing: -1.1 },
  clear: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space[16], paddingBottom: 110 },
  gear: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
