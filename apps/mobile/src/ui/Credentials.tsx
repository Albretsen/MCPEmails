import { t } from '../i18n/index.ts';
import { validAddress } from '../onboarding/reset';
import { openSignupPage } from '../onboarding/services';
import { isHosted } from '../auth/deployment.ts';
import { forgetTyped } from './autofill';
import { FormField } from './FormField';
import { haptic } from './haptics';
import { watchLeaving } from './leaving';
import { Policies } from './Policies';
import { Touch, space } from './Touch';
import { SymbolView } from './Symbol';
import { Sentence } from './Words';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, StyleSheet, Text, TextInput, View } from 'react-native';
import type { useAuth } from '../auth/useAuth';
import { type ParamListBase, useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Action, ErrorText, Heading, Page, useAir } from './Air';

type Props = {
  auth: ReturnType<typeof useAuth>;
  openPreview?: () => void;
  openRegistration?: () => void;
  openReset?: (email: string) => void;
  /** The address a new password was asked for. */
  resetFor?: string;
  registration?: boolean;
  onSignIn?: () => void;
  signupStartedAt?: number;
};

export function Credentials({ auth, ...props }: Omit<Props, 'auth'> & { auth: Props['auth'] | null }) {
  if (!auth) return (
    <Page form environment="sample">
      <Heading title={t("Preview only")} detail={t("Password entry is unavailable in the sample.")} />
      {props.onSignIn && <Action testID="register-sign-in" label={t("Back to sign in")} onPress={props.onSignIn} />}
    </Page>
  );
  return <CredentialsForm auth={auth} {...props} />;
}

function CredentialsForm({
  auth, openRegistration, openPreview, openReset, resetFor, registration: create, onSignIn, signupStartedAt,
}: Props) {
  const air = useAir();
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const focused = useIsFocused();
  const staging = isHosted(auth.environment);
  const registration = create ?? (!staging && !openRegistration);
  const afterBrowserSignup = signupStartedAt !== undefined;
  const [opening, setOpening] = useState(false);
  const submitting = auth.status === 'submitting';
  const busy = opening || submitting;
  const [email, setEmail] = useState(resetFor ?? '');
  const [password, setPassword] = useState('');
  // While the page is going or covered, the password is kept here and not in its field.
  const [away, setAway] = useState(false);
  const typed = away ? '' : password;
  const [revealed, setRevealed] = useState(false);
  const [invalid, setInvalid] = useState<{ message: string; field?: 'email' | 'password' }>();
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') setRevealed(false);
    });
    return () => subscription.remove();
  }, []);

  // The phone offers to save a password when its field leaves the screen with
  // text in it. That is right after signing in, which takes this whole page away.
  // In every other case the text goes out of the field first. Setting the state
  // alone is too late: Field then starts a new field, and the old one leaves with
  // what was typed.
  const empty = useCallback(() => {
    passwordRef.current?.clear();
    forgetTyped();
    setRevealed(false);
  }, []);
  const forget = useCallback(() => {
    empty();
    setPassword('');
  }, [empty]);
  const leave = useCallback(() => {
    empty();
    setAway(true);
  }, [empty]);
  useEffect(() => watchLeaving(navigation, leave, () => setAway(false)), [navigation, leave]);
  useEffect(() => {
    if (auth.refused) forget();
  }, [auth.refused, forget]);
  useEffect(() => {
    if (!resetFor) return;
    setEmail(resetFor);
    forget();
  }, [resetFor, forget]);

  function clearError() {
    if (invalid) setInvalid(undefined);
    if (auth.error) auth.clearError();
  }

  function fail(message: string, field?: 'email' | 'password') {
    haptic.error();
    setInvalid({ message, field });
  }

  function go(next: () => void) {
    Keyboard.dismiss();
    clearError();
    forget();
    next();
  }

  async function resumeSignup() {
    if (busy) return;
    Keyboard.dismiss();
    clearError();
    forget();
    setOpening(true);
    const opened = await openSignupPage(auth);
    setOpening(false);
    if (!opened) fail(t("Couldn’t open your browser. Try again."));
  }

  function submit() {
    if (busy) return;
    Keyboard.dismiss();
    setRevealed(false);
    const address = email.trim();
    const badEmail = !validAddress(address);
    const problem = badEmail ? t("Enter a valid email address.")
      : !typed ? t("Enter your password.")
      : registration && typed.length < 8 ? t("Choose a password with at least 8 characters.") : '';
    if (problem) {
      fail(problem, badEmail ? 'email' : 'password');
      if (!badEmail) passwordRef.current?.focus();
      return;
    }
    if (registration && staging && !auth.methods?.nativeSignup) {
      fail(t("Couldn’t create your account. Go back and try again."));
      return;
    }
    if (registration) auth.signUp(address, typed);
    else auth.signIn(address, typed, signupStartedAt);
  }

  const general = focused && !busy ? !invalid ? auth.error : !invalid.field ? invalid.message : null : null;
  const wrong = (name: 'email' | 'password') => focused && invalid?.field === name ? invalid.message : null;

  return (
    <Page openPreview={openPreview} form environment={auth.environment}>
      {(resetFor || afterBrowserSignup) && (
        <Sentence style={{ fontSize: 16, lineHeight: 22, color: air.body, textAlign: 'center' }}>
          {resetFor ? t("Once you’ve chosen a new password, sign in with it here.")
            : t("If you created an account in your browser, enter the same email and password here.")}</Sentence>
      )}
      {!staging && <Heading
        title={registration ? t("Ready to try it with your own email?") : t("Sign in")}
        detail={registration ? t("Use an @example.com address for this local test.")
          : t("Your assistant drafts the email.\nYou decide what gets sent.")}
      />}
      <FormField
        label={t("Email address")}
        error={wrong('email')}
        testID="email"
        placeholder={staging ? undefined : 'you@example.com'}
        autoComplete={staging ? 'username' : 'off'}
        importantForAutofill={staging ? 'yes' : 'no'}
        keyboardType="email-address"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
        value={email}
        onChangeText={text => { clearError(); setEmail(text); }}
        editable={!busy}
      />
      <FormField
        label={t("Password")}
        error={wrong('password')}
        ref={passwordRef}
        testID="password"
        placeholder={registration ? t("At least 8 characters") : undefined}
        autoComplete={!staging ? 'off' : registration ? 'new-password' : 'current-password'}
        importantForAutofill={staging ? 'yes' : 'no'}
        secureTextEntry={!revealed}
        returnKeyType="go"
        onSubmitEditing={submit}
        value={typed}
        onChangeText={text => { clearError(); setAway(false); setPassword(text); }}
        editable={!busy}
      >
        <Touch
          accessibilityRole="button"
          accessibilityLabel={revealed ? t("Hide password") : t("Show password")}
          disabled={busy}
          style={styles.eye}
          onPress={() => setRevealed(!revealed)}
        >
          <SymbolView
            name={revealed ? { ios: 'eye.slash', android: 'visibility_off' } : { ios: 'eye', android: 'visibility' }}
            size={21} tintColor={air.body}
          />
        </Touch>
      </FormField>
      <ErrorText id="auth-notice" message={general} />
      <Action
        label={registration ? t("Create account") : t("Sign in")}
        onPress={submit}
        busy={submitting}
        disabled={opening}
        testID="submit"
      />
      {staging && registration && <Policies disabled={busy} onOpen={() => setRevealed(false)} />}
      {((staging && !auth.automatic && !registration) || afterBrowserSignup) && (
        <View>
          {staging && !auth.automatic && openReset && (
            <Action testID="forgot-password" label={t("Forgot password?")} secondary disabled={busy}
              onPress={() => {
                Keyboard.dismiss();
                clearError();
                leave();
                openReset(email.trim());
              }} />
          )}
          {afterBrowserSignup && openRegistration && !auth.automatic && (
            <Action testID="resume-email-signup" label={t("Resume signup in browser")} secondary disabled={busy} busy={opening}
              onPress={resumeSignup} />
          )}
          {afterBrowserSignup && onSignIn && (
            <Action testID="cancel-email-signup" label={t("Back to sign in")} secondary disabled={busy} onPress={onSignIn} />
          )}
        </View>
      )}
      {registration && onSignIn && (
        <Action label={t("Already have an account? Sign in")} testID="register-sign-in" disabled={busy} secondary
          onPress={() => go(onSignIn)} />
      )}
      {openRegistration && !registration && !afterBrowserSignup && (
        <Action
          label={t("Create account")}
          onPress={() => go(openRegistration)}
          secondary
          testID="create-account"
          disabled={busy}
        />
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  eye: { width: 48, minHeight: space[48], alignItems: 'center', justifyContent: 'center' },
});
