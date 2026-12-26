import { useState } from 'react';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useAttention } from '../attention/theme';
import { expiry } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { ErrorText } from '../ui/Air';
import { haptic } from '../ui/haptics';
import { useReducedMotion } from '../ui/Motion';
import { useNow } from '../ui/useNow';
import { Sentence } from '../ui/Words';
import { ReviewControls } from './ReviewControls';

/** How long this request still waits. Followed closely at the end: the buttons give way when it is over, not a while later. */
export function useExpiry(at?: string) {
  const [near, setNear] = useState(false);
  const now = useNow(near ? 1000 : undefined);
  const left = at ? Date.parse(at) - now : Infinity;
  const close = left > 0 && left < 90_000;
  if (close !== near) setNear(close);
  return at ? expiry(at, now) : undefined;
}

/** In the place of the buttons, once a request has run out. `known`: the account says so as well, and with it
 * whether the request can be put back up. */
export function Expired({ renew, known }: { renew?: () => Promise<boolean>; known: boolean }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState(false);
  async function press() {
    if (!renew) return;
    haptic.press();
    setBusy(true);
    fail(false);
    // The page then shows the new request, with its own buttons.
    if (await renew()) return;
    haptic.error();
    setBusy(false);
    fail(true);
  }
  return <Animated.View testID="request-expired" entering={reduced ? undefined : FadeIn.duration(240)}>
    <ReviewControls approval={t('Ask for approval again')} busy={busy} spinning={busy}
      ids={{ primary: 'request-renew', secondary: 'request-expired-close' }} actions={{ primary: renew && press }}>
      <Sentence accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: air.body, fontSize: 16, lineHeight: 22, textAlign: 'center' }}>
        {known && !renew ? t('This request expired. Ask your assistant to write the email again.') : t('This request expired')}
      </Sentence>
      <ErrorText message={failed && renew ? t('Couldn’t ask for approval. Check your connection and try again.') : undefined} />
    </ReviewControls>
  </Animated.View>;
}
