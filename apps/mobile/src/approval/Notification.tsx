import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AttentionItem } from '../attention/model';
import { feedback, panel, useAttention } from '../attention/theme';
import { draftFor } from './fixture';
import { formatSchedule } from './scheduleUtils';
import { useVerification } from './useVerification';

type Props = {
  item: AttentionItem;
  simulation: boolean;
  onDecision: (decision: 'approved' | 'rejected') => Promise<boolean>;
  onReview: () => void;
  onDismiss: () => void;
};

export function Notification({ item, simulation, onDecision, onReview, onDismiss }: Props) {
  const air = useAttention();
  const insets = useSafeAreaInsets();
  const [expanded, setExpanded] = useState(false);
  const { busy, verify, error } = useVerification({ id: item.id, revision: item.revision, simulation });
  const draft = draftFor(item);
  const approve = draft.scheduled ? 'Approve schedule' : 'Approve & send';

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility('New approval request. Expand the preview for actions.');
  }, [item.id]);
  const close = () => { if (!busy) onDismiss(); };
  const dismiss = (
    <Pressable testID="dismiss-notification" accessibilityRole="button" accessibilityLabel="Dismiss notification"
      disabled={busy} onPress={close} style={s.close}>
      <SymbolView name={{ ios: 'xmark.circle.fill', android: 'close' }} tintColor={air.muted} size={23} />
    </Pressable>
  );
  const title = (
    <View style={s.brand}>
      <SymbolView name={{ ios: 'envelope.fill', android: 'mail' }} tintColor={air.blue} size={17} />
      <Text style={[s.label, { color: air.blue }]}>{expanded ? item.assistant + ' · ' : ''}Notification preview</Text>
    </View>
  );

  if (!expanded) {
    const expand = () => { feedback(); setExpanded(true); };
    return (
      <View style={[s.banner, { top: insets.top + 8 }]}>
        <View style={[panel, s.row, { backgroundColor: air.paper, borderColor: air.line, borderWidth: 1 }]}>
          <Pressable testID="expand-notification" accessibilityRole="button" accessibilityState={{ expanded: false }}
            accessibilityHint="Shows the draft preview and actions" onPress={expand} onLongPress={expand}
            style={s.summary}>
            {title}
            <Text style={[s.heading, { color: air.ink }]}>New approval request</Text>
            <Text style={[s.body, { color: air.muted }]}>Expand for actions</Text>
          </Pressable>
          {dismiss}
        </View>
      </View>
    );
  }

  const action = (id: string, label: string, color: string, run: () => void) => (
    <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy} testID={id} onPress={run}
      style={({ pressed }) => [s.action, { borderColor: air.line, opacity: pressed || busy ? .55 : 1 }]}>
      <Text style={[s.heading, { color }]}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={[s.shade, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
        <View accessibilityViewIsModal onAccessibilityEscape={close} style={[panel, s.card, { backgroundColor: air.paper }]}>
          <ScrollView bounces={false}>
            <View style={s.row}>
              <View style={s.brandInset}>{title}</View>
              {dismiss}
            </View>
            <View style={s.message}>
              <Text accessibilityRole="header" style={[s.heading, { color: air.ink }]}>{draft.title}</Text>
              <Text style={[s.body, { color: air.body }]}>From {draft.mailbox}</Text>
              <Text style={[s.body, { color: air.body }]}>To {draft.recipient}</Text>
              {!!draft.cc && <Text style={[s.body, { color: air.body }]}>Cc {draft.cc}</Text>}
              {!!draft.bcc && <Text style={[s.body, { color: air.body }]}>Bcc {draft.bcc}</Text>}
              <Text numberOfLines={4} style={[s.preview, { color: air.ink }]}>{draft.summary}</Text>
              <Text style={[s.body, { color: air.muted }]}>
                {draft.attachments.length} {draft.attachments.length === 1 ? 'attachment' : 'attachments'}
                {draft.scheduled ? ' · ' + formatSchedule(draft.scheduled) : ''}
              </Text>
              <Text style={[s.body, { color: air.muted }]}>Sample only. No email will be sent.</Text>
              {error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[s.body, { color: air.error }]}>{error}</Text>}
            </View>
            {action('notification-approve', approve, air.blue, () => void verify(approve, () => onDecision('approved')))}
            {action('notification-reject', 'Reject', air.error, () => void verify('Reject request', () => onDecision('rejected')))}
            {action('notification-review', 'Review', air.ink, onReview)}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  banner: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 10,
    shadowColor: '#03152e', shadowOpacity: .2, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  row: { flexDirection: 'row', alignItems: 'center', maxWidth: 560, width: '100%', elevation: 6 },
  summary: { flex: 1, gap: 4, padding: 16, paddingBottom: 23 },
  shade: { flex: 1, backgroundColor: '#06172e88', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
  card: { width: '100%', maxWidth: 520, maxHeight: '100%' },
  brandInset: { flex: 1, paddingLeft: 16 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  label: { fontWeight: '600', fontSize: 15, flexShrink: 1 },
  close: { alignItems: 'center', justifyContent: 'center', width: 50, minHeight: 50, alignSelf: 'flex-start' },
  message: { gap: 5, paddingHorizontal: 16, paddingBottom: 16 },
  heading: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 15 },
  preview: { fontSize: 16, marginVertical: 8 },
  action: { minHeight: 52, alignItems: 'center', justifyContent: 'center', padding: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
