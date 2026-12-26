import { t } from '../i18n/index.ts';
import { useReducedMotion } from '../ui/Motion';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing, FadeInDown, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAttention } from '../attention/theme';
import { type Decision, practiceCard, practiceReceipt } from '../onboarding/practice';
import { PracticeReview, usePracticeCard } from '../onboarding/PracticeReview';
import { Action, useAir } from '../ui/Air';
import { ArrivalCheck } from '../ui/Arrival';
import { SKY_PAGE } from '../ui/skyLayout.ts';
import { Sentence, Words } from '../ui/Words';
import { Answer, Choices } from './Examples';
import { scenarios, type Scenario } from './scenarios';
import { space } from '../ui/Touch';
import { AccountLink, Sky } from './Sky';

type Props = {
  choiceId?: Scenario['id'];
  review?: boolean;
  decision?: Decision;
  onChoose: (id: Scenario['id']) => void;
  onReview: () => void;
  onDecision: (decision: Decision) => void;
  /** Undo on the card: the practice request is open again. */
  onAgain: () => void;
  onRegister: () => void;
  onSignIn: () => void;
};

function Finished({ decision, onAgain, onSignIn, onRegister }: Pick<Props, 'onAgain' | 'onSignIn' | 'onRegister'> & { decision: Decision }) {
  const air = useAttention();
  const sky = useAir(true);
  const reduced = useReducedMotion();
  const clock = useSharedValue(reduced ? 1560 : 280);
  useEffect(() => {
    clock.value = reduced ? 1560 : withTiming(1560, { duration: 700, easing: Easing.linear });
  }, [clock, reduced]);
  // Once, for the answer that opened this page. Coming back from the sign-up page offers nothing again.
  useEffect(() => {
    practiceCard.show(decision, onAgain);
    AccessibilityInfo.announceForAccessibility(practiceReceipt(decision));
  }, []);
  usePracticeCard();
  return (
    <Sky bar="clear">
      <ArrivalCheck clock={clock} dark={air.dark} />
      <Animated.View entering={reduced ? undefined : FadeInDown.duration(180)}>
        <Words beside={48} page={SKY_PAGE} accessibilityRole="header" style={[s.title, { color: air.ink }]}>{t("You decide what goes out")}</Words>
        <Sentence style={[s.receipt, { color: sky.body }]}>{practiceReceipt(decision)}</Sentence>
        <Sentence style={[s.next, { color: air.ink }]}>{t("Connect your inbox and assistant to review real requests here.")}</Sentence>
        <Action label={t("Create account")} testID="demo-register" onPress={onRegister} />
        <AccountLink testID="demo-sign-in" onPress={onSignIn} />
      </Animated.View>
      {/* The card lies over the bottom of the screen: the last button can be scrolled clear of it. */}
      <View style={{ height: 72 }} />
    </Sky>
  );
}

export function Demo({ choiceId, review, decision, onChoose, onReview, onDecision, onAgain, onRegister, onSignIn }: Props) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const choice = scenarios.find(item => item.id === choiceId);
  if (review) return <PracticeReview decide={onDecision} ids={{ primary: 'demo-approve', secondary: 'demo-reject' }} />;
  if (decision) return <Finished decision={decision} onAgain={onAgain} onRegister={onRegister} onSignIn={onSignIn} />;

  return (
    <View style={{ flex: 1, backgroundColor: air.page, paddingLeft: inset.left, paddingRight: inset.right }}>
      <LinearGradient pointerEvents="none" colors={[air.sky, air.page]} style={s.tint} />
      <ScrollView contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[s.body, { paddingTop: space[20], paddingBottom: inset.bottom + 24 }]}>
        {choice ? <Answer scenario={choice} onRegister={onRegister} onReview={onReview} />
          : <Choices choose={item => onChoose(item.id)} />}
        <Text style={[s.disclaimer, { color: air.muted }]}>{t("Practice only · No email will be sent")}</Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  tint: { position: 'absolute', top: 0, left: 0, right: 0, height: '50%' },
  body: { width: '100%', maxWidth: 540, alignSelf: 'center', paddingHorizontal: space[20], gap: space[24] },
  disclaimer: { fontSize: 14, textAlign: 'center' },
  title: { fontSize: 31, textAlign: 'center', fontWeight: '700', letterSpacing: -1.05, marginTop: 20 },
  next: { fontSize: 18, lineHeight: 25, textAlign: 'center', marginVertical: 22 },
  receipt: { fontSize: 16, lineHeight: 23, textAlign: 'center', marginTop: 9 },
});
