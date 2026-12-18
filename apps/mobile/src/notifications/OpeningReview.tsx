import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DraftCard, DraftHeading, reviewPage } from '../approval/Review';
import { panel, useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import type { OpeningState } from './opening';
import type { ReviewPreview } from './scopedReview';

export function OpeningReview({ status, preview, dismiss }: {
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
  const message = status === 'changed' ? 'This approval changed or is no longer pending.'
    : status === 'failed' ? 'Couldn’t check this approval. Check your connection and open it again from Attention.'
    : preview ? 'Checking the latest status…' : 'Opening approval…';
  return <View testID="opening-review" accessibilityViewIsModal style={[StyleSheet.absoluteFill,
    { backgroundColor: air.page, paddingTop: safe.top, paddingLeft: safe.left, paddingRight: safe.right }]}>
    <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={[reviewPage, { paddingTop: 0, paddingBottom: safe.bottom + 24 }]}>
      <View style={{ minHeight: Platform.OS === 'ios' ? 44 : 56, marginBottom: -8,
        alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
        {waiting && <ActivityIndicator color={air.blue} />}
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite"
          style={{ flexShrink: 1, fontSize: 17, fontWeight: '600', color: air.ink }}>{message}</Text>
      </View>
      {waiting && <DraftHeading assistant="Review" title={preview?.draft.title} reserveEdit
        time={preview && new Date(preview.createdAt).toLocaleString()} />}
      {waiting && (preview ? <DraftCard draft={preview.draft}>
        {preview.draft.attachments.map((name, index) =>
          <Text key={index} style={{ color: air.body, padding: 16 }}>{name}</Text>)}
      </DraftCard> : <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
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
        {preview ? 'You can read the draft while we check whether it still needs a decision.' : 'This is taking longer than usual. Still checking for the latest draft…'}
      </Text>}
      {dismiss && (!waiting || slow) && <Action secondary label="Close" testID="close-opening-review" onPress={dismiss} />}
    </ScrollView>
  </View>;
}
