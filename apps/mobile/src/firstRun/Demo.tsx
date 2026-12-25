import { t } from '../i18n/index.ts';
import { AddressValue } from '../approval/AddressValue';
import { stackAddresses } from '../approval/addressUtils';
import { useReducedMotion } from '../ui/Motion';
import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from '../ui/Symbol';
import { useEffect } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing, FadeInDown, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { panel, useAttention } from '../attention/theme';
import { Action, useAir } from '../ui/Air';
import { ArrivalCheck } from '../ui/Arrival';
import { Answer, Choices } from './Examples';
import { scenarios, type Scenario } from './scenarios';
import { Touch, space } from '../ui/Touch';
import { AccountLink, Sky } from './Sky';

type Decision = 'approved' | 'rejected';
type Props = {
  choiceId?: Scenario['id'];
  review?: boolean;
  decision?: Decision;
  onChoose: (id: Scenario['id']) => void;
  onReview: () => void;
  onDecision: (decision: Decision) => void;
  onBack: () => void;
  onRegister: () => void;
  onSignIn: () => void;
};

// A local illustration, separate from real approval, verification and transport.
function Draft({ decide }: { decide: (choice: Decision) => void }) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const rows = [[t("From"), 'alex@example.com'], [t("To"), 'Maya Chen · maya@example.com']];
  return (
    <View>
      <Text accessibilityRole="header" style={[s.subject, { color: air.ink }]}>{t("Friday’s design review")}</Text>
      <View style={[panel, { backgroundColor: air.paper }]}>
        <View style={s.addresses}>
          {rows.map(([label, value]) => (
            <View key={label} accessible accessibilityLabel={label + ' ' + value} style={stacked ? { gap: 4 } : s.address}>
              <Text style={[s.detail, { color: air.muted, minWidth: 46 }]}>{label}</Text>
              {stacked ? <AddressValue value={value} style={[s.detail, { color: air.ink }]} />
                : <Text style={[s.detail, s.grow, { color: air.ink }]}>{value}</Text>}
            </View>
          ))}
        </View>
        <Text style={[s.prose, { color: air.ink, borderColor: air.line }]}>
          {t("Hi Maya,\n\nFriday at 10 works for me. See you then!\n\nAlex")}
        </Text>
      </View>
      <View style={s.decisions}>
        <Action testID="demo-approve" label={t("Approve sample")} onPress={() => decide('approved')} />
        <Touch accessibilityRole="button" testID="demo-reject" onPress={() => decide('rejected')}
          style={s.reject}>
          <Text style={[s.request, { color: air.error, textAlign: 'center' }]}>{t("Reject sample")}</Text>
        </Touch>
      </View>
    </View>
  );
}

function Finished({ decision, onSignIn, onRegister }: Pick<Props, 'onSignIn' | 'onRegister'> & { decision: Decision }) {
  const air = useAttention();
  const sky = useAir(true);
  const reduced = useReducedMotion();
  const clock = useSharedValue(reduced ? 1560 : 280);
  const receipt = decision === 'approved' ? t("Sample approved.") : t("Sample rejected.");
  useEffect(() => {
    clock.value = reduced ? 1560 : withTiming(1560, { duration: 700, easing: Easing.linear });
  }, [clock, reduced]);
  useEffect(() => {
    void notificationAsync(NotificationFeedbackType.Success).catch(() => {});
    AccessibilityInfo.announceForAccessibility(receipt + ' ' + t("No email was sent."));
  }, [receipt]);
  return (
    <Sky>
      <ArrivalCheck clock={clock} dark={air.dark} />
      <Animated.View entering={reduced ? undefined : FadeInDown.duration(180)}>
        <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>{t("You decide what goes out")}</Text>
        <Text style={[s.receipt, { color: sky.body }]}>{receipt} {t("No email was sent.")}</Text>
        <Text style={[s.next, { color: air.ink }]}>{t("Connect your inbox and AI assistant to review real requests here.")}</Text>
        <Action label={t("Create account")} testID="demo-register" onPress={onRegister} />
        <AccountLink testID="demo-sign-in" onPress={onSignIn} />
      </Animated.View>
    </Sky>
  );
}

export function Demo({ choiceId, review, decision, onChoose, onReview, onDecision, onRegister, onSignIn, onBack }: Props) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const choice = scenarios.find(item => item.id === choiceId);
  useEffect(() => {
    if (review) AccessibilityInfo.announceForAccessibility(t("Review sample draft. No email will be sent."));
  }, [review]);
  const back = (
    <Touch accessibilityRole="button" accessibilityLabel={t("Back")} testID="demo-back"
      onPress={onBack} style={s.back}>
      <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back' }} size={21} tintColor={air.ink} />
    </Touch>
  );
  if (decision) return (
    <View style={s.grow}>
      <Finished decision={decision} onRegister={onRegister} onSignIn={onSignIn} />
      <View style={{ position: 'absolute', top: inset.top, left: inset.left + 12 }}>{back}</View>
    </View>
  );

  return (
    <View style={[s.grow, { backgroundColor: air.page, paddingTop: inset.top,
      paddingHorizontal: Math.max(inset.left, inset.right) }]}>
      <LinearGradient pointerEvents="none" colors={[air.dark ? '#1b355b' : '#b6e3ff', air.page]} style={s.tint} />
      <View style={s.header}>
        {back}
        {review && <Text accessibilityRole="header" style={[s.heading, { color: air.ink }]}>{t("Review draft")}</Text>}
        <Touch testID="demo-skip" accessibilityRole="button" accessibilityHint={t("Go to account creation")}
          onPress={onRegister} style={s.skip}>
          <Text style={[s.message, { color: air.blue }]}>{t("Sign up")}</Text>
        </Touch>
      </View>
      <ScrollView contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[s.body, { paddingTop: space[20], paddingBottom: inset.bottom + 24 }]}>
        {review ? <Draft decide={onDecision} />
          : choice ? <Answer scenario={choice} onRegister={onRegister} onReview={onReview} />
          : <Choices choose={item => onChoose(item.id)} />}
        <Text style={[s.disclaimer, { color: air.muted }]}>{t("Sample only · No email will be sent")}</Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  tint: { position: 'absolute', top: 0, height: '50%', width: '100%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, minHeight: 52 },
  back: { width: 60, minHeight: 48, justifyContent: 'center', paddingLeft: 7 },
  skip: { minWidth: 60, paddingHorizontal: 6, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  heading: { flex: 1, textAlign: 'center', fontWeight: '600', fontSize: 17 },
  body: { width: '100%', maxWidth: 540, alignSelf: 'center', paddingHorizontal: space[20], gap: space[24] },
  message: { fontSize: 17, lineHeight: 24 },
  request: { flexGrow: 1, flexShrink: 1, fontSize: 17, fontWeight: '600' },
  detail: { fontSize: 16, lineHeight: 22 },
  subject: { fontSize: 29, fontWeight: '700', letterSpacing: -.8, marginBottom: 18 },
  addresses: { gap: 12, padding: 18 },
  address: { flexDirection: 'row', gap: 9, alignItems: 'baseline' },
  prose: { fontSize: 18, lineHeight: 26, padding: 18, borderTopWidth: StyleSheet.hairlineWidth },
  decisions: { marginTop: 28, gap: 2 },
  reject: { minHeight: 50, justifyContent: 'center', alignItems: 'center', flexDirection: 'row' },
  disclaimer: { fontSize: 14, textAlign: 'center' },
  title: { fontSize: 31, textAlign: 'center', fontWeight: '700', letterSpacing: -1.05, marginTop: 20 },
  next: { fontSize: 18, lineHeight: 25, textAlign: 'center', marginVertical: 22 },
  receipt: { fontSize: 16, lineHeight: 23, textAlign: 'center', marginTop: 9 },
});
