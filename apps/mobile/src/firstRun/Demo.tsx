import { t } from '../i18n/index.ts';
import { useReducedMotion } from '../ui/Motion';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from '../ui/Symbol';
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
import { Answer, Choices } from './Examples';
import { scenarios, type Scenario } from './scenarios';
import { Touch, space } from '../ui/Touch';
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
  onBack: () => void;
  onRegister: () => void;
  onSignIn: () => void;
};

function Back({ onPress }: { onPress: () => void }) {
  const air = useAttention();
  return <Touch accessibilityRole="button" accessibilityLabel={t("Back")} testID="demo-back" onPress={onPress} style={s.back}>
    <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back' }} size={21} tintColor={air.ink} />
  </Touch>;
}

function Finished({ decision, onAgain, onBack, onSignIn, onRegister }: Pick<Props, 'onAgain' | 'onBack' | 'onSignIn' | 'onRegister'> & { decision: Decision }) {
  const air = useAttention();
  const sky = useAir(true);
  const inset = useSafeAreaInsets();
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
    <View style={s.grow}>
      <Sky>
        <ArrivalCheck clock={clock} dark={air.dark} />
        <Animated.View entering={reduced ? undefined : FadeInDown.duration(180)}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.6} style={[s.title, { color: air.ink }]}>{t("You decide what goes out")}</Text>
          <Text style={[s.receipt, { color: sky.body }]}>{practiceReceipt(decision)}</Text>
          <Text style={[s.next, { color: air.ink }]}>{t("Connect your inbox and assistant to review real requests here.")}</Text>
          <Action label={t("Create account")} testID="demo-register" onPress={onRegister} />
          <AccountLink testID="demo-sign-in" onPress={onSignIn} />
        </Animated.View>
        {/* The card lies over the bottom of the screen: the last button can be scrolled clear of it. */}
        <View style={{ height: 72 }} />
      </Sky>
      <View style={{ position: 'absolute', top: inset.top, left: inset.left + 12 }}><Back onPress={onBack} /></View>
    </View>
  );
}

export function Demo({ choiceId, review, decision, onChoose, onReview, onDecision, onAgain, onRegister, onSignIn, onBack }: Props) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const choice = scenarios.find(item => item.id === choiceId);
  if (review) return <PracticeReview back={onBack} decide={onDecision} ids={{ primary: 'demo-approve', secondary: 'demo-reject' }} />;
  if (decision) return <Finished decision={decision} onAgain={onAgain} onBack={onBack} onRegister={onRegister} onSignIn={onSignIn} />;

  return (
    <View style={[s.grow, { backgroundColor: air.page, paddingTop: inset.top,
      paddingLeft: inset.left, paddingRight: inset.right }]}>
      <LinearGradient pointerEvents="none" colors={[air.sky, air.page]} style={s.tint} />
      <View style={s.header}>
        <Back onPress={onBack} />
        <Touch testID="demo-skip" accessibilityRole="button" accessibilityHint={t("Go to account creation")}
          onPress={onRegister} style={s.skip}>
          <Text maxFontSizeMultiplier={1.6} style={[s.message, { color: air.blue }]}>{t("Sign up")}</Text>
        </Touch>
      </View>
      <ScrollView contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[s.body, { paddingTop: space[20], paddingBottom: inset.bottom + 24 }]}>
        {choice ? <Answer scenario={choice} onRegister={onRegister} onReview={onReview} />
          : <Choices choose={item => onChoose(item.id)} />}
        <Text style={[s.disclaimer, { color: air.muted }]}>{t("Example only · No email will be sent")}</Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  tint: { position: 'absolute', top: 0, left: 0, right: 0, height: '50%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, minHeight: 52 },
  back: { width: 60, minHeight: 48, justifyContent: 'center', paddingLeft: 7 },
  skip: { minWidth: 60, paddingHorizontal: 6, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  body: { width: '100%', maxWidth: 540, alignSelf: 'center', paddingHorizontal: space[20], gap: space[24] },
  message: { fontSize: 17, lineHeight: 24 },
  disclaimer: { fontSize: 14, textAlign: 'center' },
  title: { fontSize: 31, textAlign: 'center', fontWeight: '700', letterSpacing: -1.05, marginTop: 20 },
  next: { fontSize: 18, lineHeight: 25, textAlign: 'center', marginVertical: 22 },
  receipt: { fontSize: 16, lineHeight: 23, textAlign: 'center', marginTop: 9 },
});
