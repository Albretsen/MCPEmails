import { t } from '../i18n/index.ts';
import { decisionForeground } from './foreground';
import { createVerification } from './verification';
import * as Local from 'expo-local-authentication';
import { useLayoutEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';

type Request = { id: string; revision: number; simulation: boolean };

// Offered before a device prompt for fictional guest samples only. A failed
// or cancelled OS challenge always ends the attempt.
type Method = 'device' | 'simulate' | 'cancel';
function chooseMethod(prompt: string) {
  return new Promise<Method>(resolve => {
    const ios = Platform.OS === 'ios';
    Alert.alert(ios ? t('Verify sample decision') : t('Simulate device verification?'),
      prompt + '\n\n' + (ios ? '' : t('Device verification isn’t set up.') + ' ') + t('Only sample data will change.'), [
        ...(ios ? [{ text: t('Use device authentication'), onPress: () => resolve('device') }] : []),
        { text: t('Cancel'), style: 'cancel', onPress: () => resolve('cancel') },
        { text: t('Simulate verification'), onPress: () => resolve('simulate') },
      ], { cancelable: true, onDismiss: () => resolve('cancel') });
  });
}

export function useVerification({ id, revision, simulation }: Request,
  words?: { incomplete: string; interrupted: string; uncertain: string; failed: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gate = useRef<ReturnType<typeof createVerification> | null>(null);

  useLayoutEffect(() => {
    setError(null);
    setBusy(false);
    const attempt = createVerification(decisionForeground, result => {
      setBusy(result === 'busy');
      setError({
        busy: null, done: null,
        incomplete: t('Verification incomplete. No decision was made.'),
        interrupted: t('Verification interrupted. No decision was made.'),
        uncertain: t('Check Attention for the latest decision before retrying.'),
        failed: t('Couldn’t confirm this decision. Check Attention for the latest status.'),
        ...words,
      }[result]);
    });
    gate.current = attempt;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') attempt.interrupt();
    });
    return () => {
      attempt.dispose();
      gate.current = null;
      listener.remove();
    };
  }, [id, revision, simulation]);

  function verify(prompt: string, action: () => Promise<boolean> | void, requireVerification = true, afterAlert = false) {
    const attempt = gate.current;
    if (!attempt || AppState.currentState === 'background') return;
    // RCTAlertManager invokes onPress before hiding the alert window. Give
    // UIKit time to dismiss it, then check native foreground before Face ID.
    const dismiss = () => new Promise<void>(resolve => setTimeout(resolve, 350));
    async function authenticate(current: () => boolean) {
      const demo = __DEV__ && simulation && (Platform.OS === 'ios' ||
        (Platform.OS === 'android' && Platform.constants.Fingerprint.startsWith('Android/sdk_phone64_arm64/emu64a:')
          && await Local.getEnrolledLevelAsync() === Local.SecurityLevel.NONE));
      if (!current()) return false;
      const method = demo ? await chooseMethod(prompt) : 'device';
      if (demo && Platform.OS === 'ios' && method === 'device') await dismiss();
      if (!current()) return false;
      return method === 'simulate' || method === 'device' && (await Local.authenticateAsync({
        promptMessage: prompt, biometricsSecurityLevel: 'strong', disableDeviceFallback: false,
      })).success;
    }
    return attempt.verify(requireVerification ? authenticate : undefined, action,
      requireVerification && afterAlert && Platform.OS === 'ios' ? dismiss : undefined);
  }

  return { verify, busy, error };
}
