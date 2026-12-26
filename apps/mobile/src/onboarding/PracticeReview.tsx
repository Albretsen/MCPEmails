import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DraftCard, DraftHeading, reviewPage } from '../approval/DraftCard';
import { approvalLabel, ReviewControls, useInlineControls } from '../approval/ReviewControls';
import { useAttention } from '../attention/theme';
import { moment } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { ReviewHeader } from '../notifications/OpeningReview';
import { type Decision, practiceCard, practiceDraft } from './practice';

/** For the page an answer leads to: the card goes when the page does. */
export const usePracticeCard = () => useFocusEffect(useCallback(() => practiceCard.leave, []));

/** The page of a real request, made of the same parts, so what somebody learns here is what they meet later. */
export function PracticeReview({ back, decide, ids = { primary: 'practice-approve', secondary: 'practice-reject' } }: {
  back: () => void; decide: (decision: Decision) => void; ids?: { primary: string; secondary: string };
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const inline = useInlineControls();
  const [time] = useState(() => moment(new Date().toISOString()));
  const note = t('Practice only · No email will be sent');
  // The line is right above the buttons, so a screen reader would reach it last.
  useEffect(() => { AccessibilityInfo.announceForAccessibility(note); }, [note]);
  const controls = <ReviewControls approval={approvalLabel(practiceDraft)} busy={false} ids={ids}
    actions={{ primary: () => decide('approved'), secondary: () => decide('rejected') }}>
    <Text style={{ color: air.muted, fontSize: 14, textAlign: 'center' }}>{note}</Text>
  </ReviewControls>;
  return <View testID="practice-review" style={{ flex: 1, backgroundColor: air.page }}>
    <ReviewHeader back={back} title={t('Practice')} />
    <View style={{ flex: 1, paddingLeft: inset.left, paddingRight: inset.right }}>
      <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={reviewPage}>
        <DraftHeading assistant={t('Your assistant')} time={time} title={practiceDraft.title} />
        <DraftCard draft={practiceDraft} />
        {inline && controls}
      </ScrollView>
      {!inline && controls}
    </View>
  </View>;
}
