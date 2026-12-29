import { useEffect, useSyncExternalStore } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../i18n/index';
import { haptic } from '../ui/haptics';
import type { Receipt } from '../ui/receipt';
import { Touch } from '../ui/Touch';
import { undo } from '../ui/undo';
import { SendConfirmation } from './SendConfirmation';
import { panel, useAttention } from './theme';

/** A read-only copy of the mail the action concerned. It never reopens an editor or replays an action. */
export function MailReceipt({ receipt, close, embedded = false }: { receipt: Receipt; close?: () => void; embedded?: boolean }) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const card = useSyncExternalStore(undo.subscribe, () => undo.receiptStatus(receipt.id, receipt.scope));
  const failed = card?.phase === 'failed';
  const back = () => { if (undo.undo(receipt.id)) { haptic.select(); close?.(); } };
  const release = () => requestAnimationFrame(() => undo.hold(receipt.id, false));
  useEffect(() => () => undo.hold(receipt.id, false), [receipt.id]);
  useEffect(() => {
    if (!embedded || !close) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => back.remove();
  }, [embedded, close]);
  // Keep recovery in sight even when the user has scrolled far down a long email.
  // The failed notification on the previous page can still reopen the request.
  return <View style={{ flex: 1, backgroundColor: air.page }}>
    {failed && <View style={{ paddingTop: (embedded ? inset.top : 0) + 12, paddingBottom: 12,
      paddingHorizontal: Math.max(16, inset.left, inset.right), backgroundColor: air.errorWash }}>
      <Text testID="receipt-failure" accessibilityRole="alert" accessibilityLiveRegion="assertive"
        style={{ color: air.error, fontSize: 16, fontWeight: '600' }}>{card.message}</Text>
    </View>}
    <ScrollView testID="mail-receipt" style={{ flex: 1 }}
    contentContainerStyle={{ paddingTop: embedded && !failed ? inset.top : 20, paddingHorizontal: Math.max(16, inset.left, inset.right),
      paddingBottom: inset.bottom + 28, gap: 16 }}>
    {embedded && <Touch onPress={close} accessibilityRole="button" style={{ paddingVertical: 14 }}>
      <Text style={{ color: air.blue, fontSize: 17 }}>{t('Back')}</Text>
    </Touch>}
    {!!card && !card.draftSend && !failed && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Text testID="receipt-status" accessibilityLiveRegion="polite" style={{ flex: 1, color: air.body, fontSize: 16 }}>
        {card.phase === 'working' ? t('Checking…') : card.message}
      </Text>
      {card.phase === 'open' && <Touch accessibilityRole="button" testID="receipt-undo" style={{ padding: 12 }}
        onPress={back}>
        <Text style={{ color: air.blue, fontSize: 17, fontWeight: '600' }}>{t('Undo')}</Text>
      </Touch>}
    </View>}
    {receipt.items.map((mail, i) => <View key={i} style={[panel, { backgroundColor: air.paper, padding: 18, gap: 10 }]}>
      <Text selectable style={{ color: air.ink, fontSize: 22, fontWeight: '600' }}>{mail.subject}</Text>
      {[[t('From'), mail.from], [t('To'), mail.to], [t('Cc'), mail.cc], [t('Bcc'), mail.bcc]].map(([label, value]) => value ?
        <Text selectable key={label} style={{ color: air.body, fontSize: 15 }}>{label}  {value}</Text> : null)}
      <View style={{ backgroundColor: air.line, height: 1, marginVertical: 5 }} />
      {mail.preview && <Text style={{ color: air.body }}>{t('Preview')}</Text>}
      <Text selectable style={{ color: air.ink, fontSize: 17, lineHeight: 25 }}>{mail.body ?? t('The text of this email is no longer available.')}</Text>
      {mail.files?.map((file, index) => <Text key={index} style={{ color: air.body, fontSize: 15 }}>{file}</Text>)}
    </View>)}
    </ScrollView>
    {card?.draftSend && <View style={{ paddingHorizontal: Math.max(16, inset.left, inset.right), paddingBottom: Math.max(inset.bottom, 16), paddingTop: 8 }}
      onTouchStart={() => undo.hold(receipt.id, true)} onTouchEnd={release} onTouchCancel={release}>
      <SendConfirmation message={card.message} phase={card.phase} timing={card.draftSend} onUndo={back} />
    </View>}
  </View>;
}
