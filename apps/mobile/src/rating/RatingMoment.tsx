import { useIsFocused } from '@react-navigation/native';
import Constants from 'expo-constants';
import { useContext, useEffect, useRef } from 'react';
import { AccessibilityInfo, AppState, Platform } from 'react-native';
import { decisionForeground } from '../approval/foreground';
import { BannerLayer } from '../notifications/BannerLayer';
import type { AppData } from '../settings/contract';
import { healthy, ours } from './policy';
import { rating, testing } from './rating';

// Long enough for the result message to appear, be read aloud and leave.
async function settleTime() {
  const reader = await AccessibilityInfo.isScreenReaderEnabled().catch(() => true);
  const message = Platform.OS === 'android'
    ? await AccessibilityInfo.getRecommendedTimeoutMillis(3500).catch(() => 3500) : 3500;
  return Math.max(reader ? 10_000 : 5000, message + 1500);
}

// Rendered only inside the all-caught-up state, so a new request, a lost
// connection or leaving the screen ends the wait. Draws nothing itself: the
// stores forbid a question or a button of our own before their popup.
export function RatingMoment({ data, live, locks, busy }: {
  data: AppData; live: boolean; locks: boolean; busy: boolean;
}) {
  const focused = useIsFocused();
  const covered = !!useContext(BannerLayer)?.top;
  const free = focused && !covered && !busy;
  const latest = useRef({ data, live, locks, free });
  latest.current = { data, live, locks, free };
  useEffect(() => {
    if (!free || !rating.justCleared()) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') current = false; });
    void settleTime().then(ms => {
      if (!current) return;
      timer = setTimeout(async () => {
        const outcome = await rating.ask(async () => {
          if (!await decisionForeground(() => current).catch(() => false) || !current) return;
          const now = latest.current;
          return {
            customer: testing || (now.live && !ours(now.data.user.email)),
            healthy: healthy(now.data, Date.now()), free: now.free,
            // Google's card pauses the app, which locks it when Face or
            // fingerprint unlock is on. Apple's popup does not.
            relocks: Platform.OS === 'android' && now.locks,
            version: Constants.expoConfig?.version,
          };
        });
        if (__DEV__) console.info('Store rating: ' + outcome);
      }, ms);
    });
    return () => { current = false; clearTimeout(timer); listener.remove(); };
  }, [free]);
  return null;
}
