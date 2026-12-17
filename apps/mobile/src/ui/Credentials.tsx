import { isHosted } from '../auth/deployment.ts';
import { Touch, space } from './Touch';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  AppState, Keyboard, StyleSheet, Text, TextInput, View,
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
  afterBrowserSignup?: boolean;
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
  auth, openRegistration, openPreview, registration: create, onSignIn, afterBrowserSignup,
}: Props) {
  const air = useAir();
  const focused = useIsFocused();
  const staging = isHosted(auth.environment);
  const registration = !staging && (create ?? !openRegistration);
  const busy = auth.status === 'submitting';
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

  function clearError() {
    if (invalid) setInvalid('');
    if (auth.error) auth.clearError();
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
    if (registration) auth.signUp(address, password);
    else auth.signIn(address, password);
  }

  function frame(name: string) {
    return [styles.field, { borderColor: focus === name ? air.blue : air.line, backgroundColor: air.paper }];
  }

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
            autoComplete={staging ? 'current-password' : 'off'}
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
        label={registration ? (busy ? 'Creating account…' : 'Create account') : (busy ? 'Signing in…' : 'Sign in')}
        onPress={submit}
        busy={busy}
        testID="submit"
      />
      {afterBrowserSignup && onSignIn && (
        <Action testID="cancel-email-signup" label="Back to sign in" secondary disabled={busy} onPress={onSignIn} />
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
