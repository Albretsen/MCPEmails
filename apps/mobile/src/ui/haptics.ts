import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { androidFeel } from './androidFeel.ts';

const { ImpactFeedbackStyle: impact, NotificationFeedbackType: notice } = Haptics;
// Android has its own feel for each of these, and follows the phone's setting for touch vibration.
const android = Platform.OS === 'android' ? androidFeel(Platform.Version) : undefined;
function play(ios: () => Promise<void>, meaning: keyof ReturnType<typeof androidFeel>) {
  void (android ? Haptics.performAndroidHapticsAsync(android[meaning] as Haptics.AndroidHaptics) : ios()).catch(() => {});
}

/** One meaning, one feel. Each belongs to something a person did or needs to know, never to decoration.
 * Never two at once: a press that opens a menu lifts, it doesn't press and lift. */
export const haptic = {
  /** Something was picked and nothing has happened yet: a row, a tab, a choice, a switch. */
  select: () => play(() => Haptics.selectionAsync(), 'select'),
  /** A button that does something now: Approve, Reject, Send, Save. */
  press: () => play(() => Haptics.impactAsync(impact.Light), 'press'),
  /** A menu opens under the finger, or a swipe has gone far enough to act. */
  lift: () => play(() => Haptics.impactAsync(impact.Medium), 'lift'),
  /** It went through. Not for a refusal, a failure or an answer that never came. */
  success: () => play(() => Haptics.notificationAsync(notice.Success), 'success'),
  /** A question about something that can't be taken back. */
  warning: () => play(() => Haptics.notificationAsync(notice.Warning), 'warning'),
  /** It didn't work: a failure, a face that wasn't recognized, a field that isn't right. */
  error: () => play(() => Haptics.notificationAsync(notice.Error), 'error'),
};
