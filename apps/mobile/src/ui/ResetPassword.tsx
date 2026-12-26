import { t } from '../i18n/index.ts';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, Keyboard, Linking, Text } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { scheme } from '../auth/deployment.ts';
import type { useAuth } from '../auth/useAuth';
import { resetRequest, validAddress } from '../onboarding/reset';
import { openPasswordRecovery } from '../onboarding/services';
import { Action, ErrorText, Heading, Page, useAir } from './Air';
import { FormField } from './FormField';
import { haptic } from './haptics';
import { Sentence } from './Words';

type Props = {
  auth: ReturnType<typeof useAuth>;
  /** What was typed in the sign-in form. */
  address: string;
  /** The browser is open with this address. */
  onOpen: (address: string) => void;
  onDone: () => void;
};

/**
 * Asks for a new password. The link in the email only works in the browser that
 * asked for it, so the website sends it and the app only hands over the address.
 */
export function ResetPassword({ auth, address, onOpen, onDone }: Props) {
  const air = useAir();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const [ask] = useState(() => resetRequest());
  const [email, setEmail] = useState(address);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [problem, setProblem] = useState<{ message: string; field?: boolean }>();
  const title = t('Finish in your browser');
  const detail = t('Open the link from the email in that same browser, on this phone. Then sign in here with your new password.');

  // The website's way back only leads to the form. It never says who somebody
  // is, or that the password was changed.
  useEffect(() => {
    if (!opened || !focused) return;
    const link = Linking.addEventListener('url', ({ url }) => {
      if (url === scheme + '://password/return') onDone();
    });
    return () => link.remove();
  }, [opened, focused, onDone]);
  // This page changes while the browser is in front, where nothing of it is read
  // aloud. So it is said once, when the person is back.
  useEffect(() => {
    if (!opened) return;
    const app = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      app.remove();
      AccessibilityInfo.announceForAccessibility(title + '. ' + detail);
    });
    return () => app.remove();
  }, [opened, title, detail]);

  function fail(message: string, field?: boolean) {
    haptic.error();
    setProblem({ message, field });
  }

  async function open() {
    Keyboard.dismiss();
    const to = email.trim();
    if (!validAddress(to)) return fail(t('Enter a valid email address.'), true);
    setProblem(undefined);
    setBusy(true);
    const result = await ask(async () => navigation.isFocused() && openPasswordRecovery(auth, to));
    if (!result || !navigation.isFocused()) return;
    setBusy(false);
    if (result === 'offline') return fail(t('Couldn’t open this page. Check your connection and try again.'));
    if (result === 'failed') return fail(t('Couldn’t open your browser. Try again.'));
    setOpened(true);
    onOpen(to);
  }

  return (
    <Page form environment={auth.environment}>
      {opened ? <Heading title={title} detail={detail} /> : (
        <Sentence style={{ fontSize: 16, lineHeight: 22, color: air.body, textAlign: 'center' }}>
          {t('Your browser opens with this address filled in. Send the reset link from there.')}</Sentence>
      )}
      <FormField
        label={t('Email address')}
        error={problem?.field ? problem.message : null}
        testID="reset-email"
        autoComplete="email"
        keyboardType="email-address"
        returnKeyType="go"
        autoFocus={!address}
        onSubmitEditing={open}
        value={email}
        onChangeText={text => { setProblem(undefined); setEmail(text); }}
        editable={!busy}
      />
      <ErrorText id="auth-notice" message={problem?.field ? null : problem?.message} />
      {opened && <Action testID="recovery-sign-in" label={t('Back to sign in')} onPress={onDone} disabled={busy} />}
      <Action testID="request-password-reset" label={opened ? t('Open browser again') : t('Continue in your browser')}
        secondary={opened} busy={busy} onPress={open} />
    </Page>
  );
}
