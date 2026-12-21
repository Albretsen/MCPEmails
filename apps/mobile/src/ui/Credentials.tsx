import { openPasswordRecovery, openSignupPage } from '../onboarding/services';
import { present } from '../onboarding/browser';
import { isHosted, scheme, webOrigin } from '../auth/deployment.ts';
import { Touch, space } from './Touch';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  AppState, Keyboard, Linking, StyleSheet, Text, TextInput, View,
} from 'react-native';
import type { useAuth } from '../auth/useAuth';
import { useIsFocused } from '@react-navigation/native';
import { AuthNotice } from './AuthNotice';
import { Action, Heading, Page, rounded, useAir } from './Air';

type Props = {
  auth: ReturnType<typeof useAuth>;
  openPreview?: () => void;
  openRegistration?: () => void;
  registration?: boolean;
  onSignIn?: () => void;
  signupStartedAt?: number;
};

export function Credentials({ auth, ...props }: Omit<Props, 'auth'> & { auth: Props['auth'] | null }) {
  if (!auth) return (
    <Page form environment="sample">
      <Heading title="Preview only" detail="Password entry is unavailable in the sample." />
      {props.onSignIn && <Action testID="register-sign-in" label="Back to sign in" onPress={props.onSignIn} />}
    </Page>
  );
  return <CredentialsForm auth={auth} {...props} />;
}

function CredentialsForm({
  auth, openRegistration, openPreview, registration: create, onSignIn, signupStartedAt,
}: Props) {
  const air = useAir();
  const focused = useIsFocused();
  const staging = isHosted(auth.environment);
  const registration = create ?? (!staging && !openRegistration);
  const afterBrowserSignup = signupStartedAt !== undefined;
  const [opening, setOpening] = useState<'recovery' | 'signup' | null>(null);
  const submitting = auth.status === 'submitting';
  const busy = !!opening || submitting;
  const [recovery, setRecovery] = useState<'request' | 'browser' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [invalid, setInvalid] = useState('');
  const [focus, setFocus] = useState('');
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') setRevealed(false);
    });
    return () => subscription.remove();
  }, []);

  // A browser return only restores the sign-in form. It never establishes
  // identity or reports that the password was changed.
  useEffect(() => {
    if (!recovery || !focused) return;
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (url === scheme + '://password/return') setRecovery(null);
    });
    return () => subscription.remove();
  }, [focused, recovery]);

  function clearError() {
    if (invalid) setInvalid('');
    if (auth.error) auth.clearError();
  }

  async function openBrowser(task: 'recovery' | 'signup') {
    if (busy) return;
    Keyboard.dismiss();
    clearError();
    setRevealed(false);
    setPassword('');
    setOpening(task);
    const opened = await (task === 'recovery' ? openPasswordRecovery(auth) : openSignupPage(auth));
    setOpening(null);
    if (opened && task === 'recovery') setRecovery('browser');
    if (!opened) setInvalid('Couldn’t open your browser. Try again.');
  }

  function readPolicy(path: '/terms' | '/privacy') {
    if (busy) return;
    Keyboard.dismiss();
    setRevealed(false);
    void present(webOrigin + path, 'browser').catch(() => setInvalid('Couldn’t open your browser. Try again.'));
  }

  function submit() {
    if (busy) return;
    Keyboard.dismiss();
    setRevealed(false);
    const address = email.trim();
    const badEmail = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address);
    const problem = badEmail ? 'Enter a valid email address.'
      : !password ? 'Enter your password.'
      : registration && password.length < 8 ? 'Choose a password with at least 8 characters.' : '';
    if (problem) {
      setInvalid(problem);
      return;
    }
    if (registration && staging && !auth.methods?.nativeSignup) {
      setInvalid('Registration options changed. Go back and try again.');
      return;
    }
    if (registration) auth.signUp(address, password);
    else auth.signIn(address, password, signupStartedAt);
  }

  function frame(name: string) {
    return [styles.field, { borderColor: focus === name ? air.blue : air.line, backgroundColor: air.paper }];
  }

  if (recovery) return (
    <Page form environment={auth.environment}>
      <Heading title={recovery === 'request' ? 'Reset your password' : 'Finish in your browser'}
        detail={recovery === 'request'
          ? 'Enter your account email in your browser to request a reset link. Open the email link in that same browser on this phone.'
          : 'If you requested a link, open it in the browser you used to request it. After choosing a new password, sign in here.'} />
      {focused && !busy && <AuthNotice message={invalid || auth.error} dismiss={clearError} />}
      <Action testID="request-password-reset"
        label={opening ? 'Opening…' : recovery === 'request' ? 'Request link in browser' : 'Request another link'}
        secondary={recovery === 'browser'} busy={!!opening} disabled={busy} onPress={() => openBrowser('recovery')} />
      <Action testID="recovery-sign-in" label="Back to sign in" secondary={recovery === 'request'}
        disabled={busy} onPress={() => { clearError(); setRecovery(null); }} />
    </Page>
  );

  return (
    <Page openPreview={openPreview} form environment={auth.environment}>
      {afterBrowserSignup && (
        <Text style={{ fontSize: 16, lineHeight: 22, color: air.body, textAlign: 'center' }}>
          If you created an account in your browser, enter the same email and password here.
        </Text>
      )}
      {!staging && <Heading
        title={registration ? 'Ready to try it with your own email?' : 'Sign in'}
        detail={registration ? 'Use an @example.com address for this local test.'
          : 'Your assistant drafts the email.\nYou decide what gets sent.'}
      />}
      <View style={styles.group}>
        <Text style={[styles.label, { color: focus === 'email' ? air.blue : air.ink }]}>Email address</Text>
        <View style={frame('email')}>
          <TextInput
            selectionColor={air.blue}
            testID="email"
            accessibilityLabel="Email address"
            style={[styles.input, { color: air.ink }]}
            placeholder={staging ? undefined : 'you@example.com'}
            placeholderTextColor={air.body}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={staging ? 'username' : 'off'}
            importantForAutofill={staging ? 'yes' : 'no'}
            keyboardType="email-address"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
            value={email}
            onChangeText={text => { clearError(); setEmail(text); }}
            editable={!busy}
            onFocus={() => setFocus('email')}
            onBlur={() => setFocus(current => current === 'email' ? '' : current)}
          />
        </View>
      </View>
      <View style={styles.group}>
        <Text style={[styles.label, { color: focus === 'password' ? air.blue : air.ink }]}>Password</Text>
        <View style={frame('password')}>
          <TextInput
            selectionColor={air.blue}
            ref={passwordRef}
            testID="password"
            accessibilityLabel="Password"
            style={[styles.input, { color: air.ink }]}
            placeholder={registration ? 'At least 8 characters' : undefined}
            placeholderTextColor={air.body}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={!staging ? 'off' : registration ? 'new-password' : 'current-password'}
            importantForAutofill={staging ? 'yes' : 'no'}
            secureTextEntry={!revealed}
            returnKeyType="go"
            onSubmitEditing={submit}
            value={password}
            onChangeText={text => { clearError(); setPassword(text); }}
            editable={!busy}
            onFocus={() => setFocus('password')}
            onBlur={() => setFocus(current => current === 'password' ? '' : current)}
          />
          <Touch
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
            disabled={busy}
            style={styles.eye}
            onPress={() => setRevealed(!revealed)}
          >
            <SymbolView
              name={revealed ? { ios: 'eye.slash', android: 'visibility_off' } : { ios: 'eye', android: 'visibility' }}
              size={21} tintColor={air.body}
            />
          </Touch>
        </View>
      </View>
      {focused && !busy && <AuthNotice message={invalid || auth.error} dismiss={clearError} />}
      <Action
        label={registration ? (submitting ? 'Creating account…' : 'Create account') : (submitting ? 'Signing in…' : 'Sign in')}
        onPress={submit}
        busy={submitting}
        disabled={!!opening}
        testID="submit"
      />
      {staging && registration && (
        <Text style={{ color: air.body, textAlign: 'center', fontSize: 15 }}>
          By creating an account you agree to our{' '}
          <Text accessibilityRole="link" style={{ color: air.blue }} onPress={() => readPolicy('/terms')}>Terms</Text>.
          {' '}Our <Text accessibilityRole="link" style={{ color: air.blue }} onPress={() => readPolicy('/privacy')}>Privacy Policy</Text>
          {' '}explains how we handle your data.
        </Text>
      )}
      {((staging && !auth.automatic && !registration) || afterBrowserSignup) && (
        <View>
          {staging && !auth.automatic && (
            <Action testID="forgot-password" label="Forgot password?" secondary disabled={busy} busy={opening === 'recovery'}
              onPress={() => {
                Keyboard.dismiss();
                clearError();
                setPassword('');
                setRevealed(false);
                setRecovery('request');
              }} />
          )}
          {afterBrowserSignup && openRegistration && !auth.automatic && (
            <Action testID="resume-email-signup" label="Resume signup in browser" secondary disabled={busy} busy={opening === 'signup'}
              onPress={() => openBrowser('signup')} />
          )}
          {afterBrowserSignup && onSignIn && (
            <Action testID="cancel-email-signup" label="Back to sign in" secondary disabled={busy} onPress={onSignIn} />
          )}
        </View>
      )}
      {registration && onSignIn && (
        <Action label="Already have an account? Sign in" testID="register-sign-in" disabled={busy} secondary
          onPress={() => {
            Keyboard.dismiss();
            clearError();
            setPassword('');
            setRevealed(false);
            onSignIn();
          }} />
      )}
      {openRegistration && !registration && !afterBrowserSignup && (
        <Action
          label="Create account"
          onPress={() => {
            Keyboard.dismiss();
            clearError();
            setPassword('');
            setRevealed(false);
            openRegistration();
          }}
          secondary
          testID="create-account"
          disabled={busy}
        />
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[8] },
  label: { fontSize: 15, fontWeight: '500', marginLeft: space[2] },
  field: { flexDirection: 'row', borderWidth: 1, ...rounded, overflow: 'hidden', alignItems: 'center' },
  input: { flex: 1, minHeight: 50, paddingLeft: 15, paddingRight: space[8], paddingVertical: space[12], fontSize: 17 },
  eye: { width: 48, minHeight: space[48], alignItems: 'center', justifyContent: 'center' },
});
