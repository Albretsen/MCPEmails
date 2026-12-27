import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useCallback, useContext, useEffect, useState } from 'react';
import { AccessibilityInfo, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DraftCard, DraftHeading, reviewPage } from '../approval/DraftCard';
import { approvalLabel, ReviewControls, useInlineControls } from '../approval/ReviewControls';
import { SuccessSound } from '../audio/useSuccessSounds';
import { haptic } from '../ui/haptics';
import { useAttention } from '../attention/theme';
import { moment } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { type Decision, practiceAnswer, practiceCard, practiceDraft } from './practice';

/** For the page an answer leads to: the card goes when the page does. */
export function usePracticeCard() {
  const navigation = useNavigation();
  useFocusEffect(useCallback(() => () => {
    // Looking at the receipt must not settle the decision or restart its Undo timer.
    const state = navigation.getState();
    const next = state?.routes[state.index]?.name;
    if (next !== 'PracticeReceipt' && next !== 'Receipt') practiceCard.leave();
  }, [navigation]));
}

/** The page of a real request, made of the same parts, so what somebody learns here is what they meet later. */
export function PracticeReview({ decide, ids = { primary: 'practice-approve', secondary: 'practice-reject' } }: {
  decide: (decision: Decision) => void; ids?: { primary: string; secondary: string };
}) {
  const navigation = useNavigation();
  const play = useContext(SuccessSound);
  const [answer] = useState(practiceAnswer);
  const respond = (decision: Decision) => answer(decision, navigation.isFocused(), decide, haptic, play);
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const inline = useInlineControls();
  const [time] = useState(() => moment(new Date().toISOString()));
  const note = t('Practice only · No email will be sent');
  // The line is right above the buttons, so a screen reader would reach it last.
  useEffect(() => { AccessibilityInfo.announceForAccessibility(note); }, [note]);
  const controls = <ReviewControls approval={approvalLabel(practiceDraft)} busy={false} ids={ids}
    actions={{ primary: () => respond('approved'), secondary: () => respond('rejected') }}>
    <Text style={{ color: air.muted, fontSize: 14, textAlign: 'center' }}>{note}</Text>
  </ReviewControls>;
  return <View testID="practice-review" style={{ flex: 1, backgroundColor: air.page, paddingLeft: inset.left, paddingRight: inset.right }}>
    <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={reviewPage}>
      <DraftHeading assistant={t('Your assistant')} time={time} title={practiceDraft.title} />
      <DraftCard draft={practiceDraft} />
      {inline && controls}
    </ScrollView>
    {!inline && controls}
  </View>;
}
