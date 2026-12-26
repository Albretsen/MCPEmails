import { t } from '../i18n/index.ts';
import { moment } from '../i18n/dates.ts';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from '../ui/Symbol';
import { Touch } from '../ui/Touch';
import { DraftCard, DraftHeading, reviewPage } from '../approval/DraftCard';
import { PreviewControls, useInlineControls } from '../approval/ReviewControls';
import { OriginalView } from '../approval/Original';
import { SenderWarning } from '../approval/SenderWarning';
import { useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import { Centered } from '../ui/LoadProblem';
import { titleAndReason } from '../ui/topPlace.ts';
import type { OpeningState } from './opening';
import type { ReviewPreview } from './scopedReview';

// The one top bar of an approval, from a notification or from the list. It is
// drawn here because the notification view shows before navigation is ready.
// Its size follows the system's bar on other screens: iOS 26 made it taller.
const glass = Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26;
export function ReviewHeader({ back, checking, title = t('Details') }: { back?: () => void; checking?: string; title?: string }) {
  const air = useAttention();
  const safe = useSafeAreaInsets();
  const ios = Platform.OS === 'ios';
  return <View style={{ paddingTop: safe.top, paddingLeft: safe.left + (glass ? 16 : ios ? 8 : 4), paddingRight: safe.right + (glass ? 16 : 8), backgroundColor: air.page }}>
    <View style={{ minHeight: glass ? 54 : ios ? 44 : 56, paddingBottom: glass ? 10 : 0, flexDirection: 'row', alignItems: 'center' }}>
      <Touch testID={checking ? 'cancel-opening-review' : 'BackButton'} accessibilityRole="button"
        accessibilityLabel={t('Back')} disabled={!back} onPress={back}
        style={[{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }, glass && { borderRadius: 22,
          backgroundColor: air.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: air.line }]}>
        <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back' }} size={22} tintColor={glass ? air.ink : air.blue} />
      </Touch>
      <Text accessibilityRole="header" numberOfLines={1} style={[{ flex: 1, fontSize: 17, fontWeight: '600', color: air.ink },
        ios ? { textAlign: 'center' } : { fontSize: 20, fontWeight: '500', marginLeft: 12 }]}>{title}</Text>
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
  const [title, reason] = titleAndReason(message);
  const inline = useInlineControls();
  const controls = waiting && <PreviewControls draft={preview?.draft} noDelivery={preview?.noDelivery} />;
  return <View testID="opening-review" accessibilityViewIsModal style={[StyleSheet.absoluteFill,
    { backgroundColor: air.page, paddingTop: waiting ? 0 : safe.top }]}>
    {waiting && <ReviewHeader back={dismiss} checking={message} />}
    <View style={{ flex: 1, paddingLeft: safe.left, paddingRight: safe.right }}>
      <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={[reviewPage, !waiting && { flexGrow: 1 }]}
        scrollEventThrottle={16} onScroll={preview ? event => onScroll(Math.max(0, event.nativeEvent.contentOffset.y)) : undefined}>
        {!waiting && <Centered alert icon={status === 'failed' ? { ios: 'exclamationmark.circle', android: 'error' } : { ios: 'envelope', android: 'mail' }}
          title={title} detail={reason} action={dismiss && { label: t('Close'), id: 'close-opening-review', press: dismiss }} />}
        {/* Nothing until the draft is known: a guess at its shape would jump when the real one arrives. */}
        {waiting && preview && <>
          <DraftHeading assistant={t('Review')} title={preview.draft.title} reserveEdit={preview.editable} noEdit={preview.noEdit || undefined} busy
            time={moment(preview.createdAt)} />
          <SenderWarning reason={preview.senderWarning} />
          {preview.forward && !preview.noDelivery && <OriginalView />}
          <DraftCard draft={preview.draft} formatted={preview.formatted || undefined} files={preview.files} />
        </>}
        {waiting && slow && <Text accessibilityLiveRegion="polite" style={{ color: air.body, fontSize: 16 }}>
          {preview ? t('You can read the draft while we check whether it still needs a decision.') : t('This is taking longer than usual. Still checking for the latest draft…')}
        </Text>}
        {dismiss && waiting && slow && <Action secondary label={t('Close')} testID="close-opening-review" onPress={dismiss} />}
        {/* Inside the page the buttons follow the draft, so they wait for it. */}
        {inline && preview && controls}
      </ScrollView>
      {!inline && controls}
    </View>
  </View>;
}
