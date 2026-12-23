import { t } from '../i18n/index.ts';
import { useEffect, useRef } from 'react';
import { AppState, ScrollView, Text, View } from 'react-native';
import { Modal } from '../ui/Modal';
import { panel, useAttention } from '../attention/theme';
import { Touch } from '../ui/Touch';

// Keep private content owned by this review. A native Alert can survive
// session expiry, navigation or a revision change after the screen unmounts.
export function DecisionPrompt({ title, action, details, destructive, confirm, cancel, cancelLabel = t('Cancel'), other }: {
  title: string;
  cancelLabel?: string;
  other?: { label: string; open: () => void };
  action: string;
  details: string;
  destructive: boolean;
  confirm: () => void;
  cancel: () => void;
}) {
  const air = useAttention();
  const closed = useRef(false);
  const close = (action: () => void) => {
    if (closed.current) return;
    closed.current = true;
    action();
  };
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') close(cancel);
    });
    return () => listener.remove();
  }, [cancel]);
  return <Modal transparent animationType="none" onRequestClose={() => close(cancel)}>
    <View accessibilityViewIsModal style={{ flex: 1, padding: 24, justifyContent: 'center',
      alignItems: 'center', backgroundColor: 'rgba(0, 12, 32, 0.45)' }}>
      <View style={[panel, { width: '100%', maxWidth: 380, maxHeight: '90%', backgroundColor: air.paper }]}>
        <ScrollView bounces={false} contentContainerStyle={{ padding: 20, gap: 16 }}>
          <Text accessibilityRole="header" style={{ color: air.ink, fontSize: 21, fontWeight: '700' }}>
            {title}
          </Text>
          <Text style={{ color: air.body, fontSize: 17 }}>{details}</Text>
          <Touch accessibilityRole="button" testID="confirm-decision" onPress={() => close(confirm)}
            style={{ minHeight: 48, borderRadius: 24, justifyContent: 'center', padding: 12,
              backgroundColor: destructive ? '#ba2438' : '#2141dc' }}>
            <Text style={{ textAlign: 'center', fontWeight: '600', fontSize: 17, color: '#fff' }}>{action}</Text>
          </Touch>
          {other && <Touch accessibilityRole="button" testID="other-decision" onPress={() => close(other.open)}
            style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ textAlign: 'center', fontWeight: '600', fontSize: 17, color: air.blue }}>{other.label}</Text>
          </Touch>}
          <Touch accessibilityRole="button" testID="cancel-decision" onPress={() => close(cancel)}
            style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ textAlign: 'center', fontWeight: '600', fontSize: 17, color: air.blue }}>{cancelLabel}</Text>
          </Touch>
        </ScrollView>
      </View>
    </View>
  </Modal>;
}
