import { dateLocale, t } from '../i18n/index.ts';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from '../ui/Symbol';
import { Touch } from '../ui/Touch';
import { PreviewControls, useInlineControls, DraftCard, DraftHeading, reviewPage } from '../approval/Review';
import { SenderWarning } from '../approval/SenderWarning';
import { panel, useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import type { OpeningState } from './opening';
import type { ReviewPreview } from './scopedReview';

// Use the same header and safe area on both sides of the notification handoff.
// A native stack title has a different height across iOS versions.
export function ReviewHeader({ back, checking }: { back?: () => void; checking?: string }) {
  const air = useAttention();
  const safe = useSafeAreaInsets();
  return <View style={{ paddingTop: safe.top, paddingLeft: safe.left + 12, paddingRight: safe.right + 12, backgroundColor: air.page }}>
    <View style={{ minHeight: Platform.OS === 'ios' ? 48 : 56, flexDirection: 'row', alignItems: 'center' }}>
      <Touch testID={checking ? 'cancel-opening-review' : 'BackButton'} accessibilityRole="button"
        accessibilityLabel={t('Back')} disabled={!back} onPress={back}
        style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center', opacity: back ? 1 : 0 }}>
        <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back' }} size={22} tintColor={air.ink} />
      </Touch>
      <Text accessibilityRole="header" style={{ flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', color: air.ink }}>{t('Details')}</Text>
      <View style={{ width: 44 }}>{checking && <ActivityIndicator accessibilityLabel={checking} color={air.blue} />}</View>
    </View>
  </View>;
}

export function OpeningReview({ status, preview, dismiss, onScroll }: {
  onScroll: (offset: number) => void;
  status: OpeningState; preview?: ReviewPreview; dismiss?: () => void;
}) {
  const air = useAttention();
  const safe = useSafeAreaInsets();
  const [slow, setSlow] = useState(false);
  const waiting = status === 'opening';
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), 3500);
    return () => clearTimeout(timer);
  }, [waiting]);
  const message = status === 'changed' ? t('This approval changed or is no longer pending.')
    : status === 'failed' ? t('Couldn’t check this approval. Check your connection and open it again from Attention.')
    : preview ? t('Checking the latest status…') : t('Opening approval…');
  const inline = useInlineControls();
  const controls = waiting && <PreviewControls draft={preview?.draft} noDelivery={preview?.noDelivery} />;
  return <View testID="opening-review" accessibilityViewIsModal style={[StyleSheet.absoluteFill,
    { backgroundColor: air.page, paddingTop: waiting ? 0 : safe.top }]}>
    {waiting && <ReviewHeader back={dismiss} checking={message} />}
    <View style={{ flex: 1, paddingLeft: safe.left, paddingRight: safe.right }}>
      <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={reviewPage}
        scrollEventThrottle={16} onScroll={preview ? event => onScroll(Math.max(0, event.nativeEvent.contentOffset.y)) : undefined}>
        {!waiting && <Text accessibilityRole="alert" accessibilityLiveRegion="polite"
          style={{ fontSize: 17, fontWeight: '600', color: air.ink }}>{message}</Text>}
        {waiting && <DraftHeading assistant={t('Review')} title={preview?.draft.title} reserveEdit={!preview || preview.editable} busy={!!preview}
          time={preview && new Date(preview.createdAt).toLocaleString(dateLocale)} />}
        {waiting && <SenderWarning reason={preview?.senderWarning} />}
        {waiting && (preview ? <DraftCard draft={preview.draft} /> : <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[panel, { backgroundColor: air.paper }]}>
          <View style={{ padding: 16, gap: 12 }}>
            {([76, 88, 42, 42] as const).map((length, i) => <View key={i} style={{ height: 19, justifyContent: 'center' }}>
              <View style={{ width: `${length}%`, height: 14, borderRadius: 7, backgroundColor: air.line }} />
            </View>)}
          </View>
          <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: air.line, padding: 16, gap: 12 }}>
            {([100, 90, 60] as const).map(length => <View key={length}
              style={{ width: `${length}%`, height: 15, borderRadius: 8, backgroundColor: air.line }} />)}
          </View>
        </View>)}
        {waiting && slow && <Text accessibilityLiveRegion="polite" style={{ color: air.body, fontSize: 16 }}>
          {preview ? t('You can read the draft while we check whether it still needs a decision.') : t('This is taking longer than usual. Still checking for the latest draft…')}
        </Text>}
        {dismiss && (!waiting || slow) && <Action secondary label={t('Close')} testID="close-opening-review" onPress={dismiss} />}
        {inline && controls}
      </ScrollView>
      {!inline && controls}
    </View>
  </View>;
}
