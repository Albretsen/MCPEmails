import { useIsFocused } from '@react-navigation/native';
import Constants from 'expo-constants';
import { useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { decisionForeground } from '../approval/foreground';
import { BannerLayer } from '../notifications/BannerLayer';
import type { AppData } from '../settings/contract';
import { undo } from '../ui/undo.ts';
import { healthy, ours } from './policy';
import { rating, testing } from './rating';

// Not the moment the card is gone: whoever goes on to something else has done so by then.
const settle = 2000;

// Rendered only inside the all-caught-up state, so a new request, a lost
// connection or leaving the screen ends the wait. Draws nothing itself: the
// stores forbid a question or a button of our own before their popup.
export function RatingMoment({ data, live, locks, busy }: {
  data: AppData; live: boolean; locks: boolean; busy: boolean;
}) {
  const focused = useIsFocused();
  const covered = !!useContext(BannerLayer)?.top;
  // The approval counts once the server has agreed, and its card says how it went. That is read, or read out, first.
  const card = !!useSyncExternalStore(undo.subscribe, undo.get);
  const free = focused && !covered && !busy && !card;
  const latest = useRef({ data, live, locks, free });
  latest.current = { data, live, locks, free };
  useEffect(() => {
    if (!free || !rating.justCleared()) return;
    let current = true;
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') current = false; });
    const timer = setTimeout(async () => {
      if (!current) return;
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
    }, settle);
    return () => { current = false; clearTimeout(timer); listener.remove(); };
  }, [free]);
  return null;
}
