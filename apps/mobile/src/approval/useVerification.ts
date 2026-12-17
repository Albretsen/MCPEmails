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
    Alert.alert(ios ? 'Verify sample decision' : 'Simulate device verification?',
      prompt + '\n\n' + (ios ? '' : 'Device verification isn’t set up. ') + 'Only sample data will change.', [
        ...(ios ? [{ text: 'Use device authentication', onPress: () => resolve('device') }] : []),
        { text: 'Cancel', style: 'cancel', onPress: () => resolve('cancel') },
        { text: 'Simulate verification', onPress: () => resolve('simulate') },
      ], { cancelable: true, onDismiss: () => resolve('cancel') });
  });
}

// Face ID can resolve before iOS restores focus and resumes account writes.
async function waitForForeground() {
  if (AppState.currentState !== 'inactive') return;
  await new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timeout);
      subscription.remove();
      resolve();
    };
    const timeout = setTimeout(finish, 2000);
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'inactive') finish();
    });
  });
}

export function useVerification({ id, revision, simulation }: Request) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);
  const pending = useRef<symbol | null>(null);
  const submitted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    setError(null);
    setBusy(false);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background' && pending.current) {
        pending.current = null;
        setBusy(false);
        setError(submitted.current ? 'Check Attention for the latest decision before retrying.' :
          'Verification interrupted. No decision was made.');
      }
    });
    return () => {
      mounted.current = false;
      pending.current = null;
      listener.remove();
    };
  }, [id, revision, simulation]);

  async function verify(prompt: string, action: () => Promise<boolean> | void, requireVerification = true) {
    if (!mounted.current || pending.current || AppState.currentState !== 'active') return;
    const token = Symbol();
    pending.current = token;
    submitted.current = false;
    setError(null);
    setBusy(true);
    let verified = !requireVerification;
    if (requireVerification) try {
      const demo = __DEV__ && simulation && (Platform.OS === 'ios' ||
        (Platform.OS === 'android' && Platform.constants.Fingerprint.startsWith('Android/sdk_phone64_arm64/emu64a:')
          && await Local.getEnrolledLevelAsync() === Local.SecurityLevel.NONE));
      if (pending.current !== token) return;
      const method = demo ? await chooseMethod(prompt) : 'device';
      if (pending.current !== token) return;
      verified = method === 'simulate' || method === 'device' && (await Local.authenticateAsync({
        promptMessage: prompt, biometricsSecurityLevel: 'strong', disableDeviceFallback: false,
      })).success;
    } catch {
      verified = false;
    }
    if (pending.current !== token) return;
    if (!verified) {
      pending.current = null;
      setBusy(false);
      setError('Verification incomplete. No decision was made.');
      return;
    }
    await waitForForeground();
    if (pending.current !== token) return;
    if (AppState.currentState !== 'active') {
      pending.current = null;
      setBusy(false);
      setError('Verification interrupted. Try again.');
      return;
    }
    submitted.current = true;
    let accepted = false;
    try {
      accepted = (await action()) !== false;
    } catch {
      // The sample transport may be unavailable, including while reconnecting.
    }
    if (pending.current !== token) return;
    pending.current = null;
    setBusy(false);
    if (!accepted) setError('Couldn’t confirm this decision. Check Attention for the latest status.');
  }

  return { verify, busy, error };
}
