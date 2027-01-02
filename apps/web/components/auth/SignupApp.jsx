'use client';

import { usesMailboxCode } from '@/lib/email-providers/authorization-code';
import { safeReturnPath } from '@/lib/auth/safe-path.mjs';
import { reportConnectorStep } from '@/lib/experiments/chatgpt-client';
import { takeAssistantLaunch } from '@/lib/mobile/assistant-launch';
import { chipClientFromUrl } from '@/lib/onboarding/clients.mjs';
import Wordmark from '../Wordmark';
import { useState, useEffect, useRef } from 'react';
import { useAir } from '@/components/AirProvider';
import { useLocale, useTranslations } from 'next-intl';
import { trackProductEvent } from '@/lib/analytics.mjs';
import { createClient } from '@/lib/supabase/client';
import { readAcquisitionContext } from '../analytics/AcquisitionCapture';
import { appendAcquisitionParams } from '@/lib/acquisition-context.mjs';
import { rememberOAuthConsent, signupConsentMetadata } from '@/lib/marketing-consent.mjs';
import {
  connectIntentStorage,
  rememberConnectIntent,
  withClientIntent,
  withConnectIntent,
} from '@/lib/connect/intent-carry.mjs';
import { MIcon, MBtn } from '../MarketingPrimitives';
import { isSsoRequiredError } from '@/lib/sso/enforcement';
import { ThemeBtn, Spinner, GoogleIcon, GitHubIcon, MicrosoftIcon, SocialButton, OrDivider } from './AuthShared';
import { microsoftSignInEnabled } from '@/lib/auth/microsoft-flag.mjs';
import { useDocumentTitle } from '../i18n/useDocumentTitle';
import { localizedHref } from '@/i18n/language-switcher.mjs';
import { useSocialSignIn } from './useSocialSignIn';

export function SignupApp({ pilot = false, redirectTo = null, connectProvider = null, connectClient = null, authorizing = null, emailFirst = false }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const air = useAir();
  useDocumentTitle(t('signup.title'));
  const SIGNUP_LOADING_MESSAGES = [
    t('signup.loading1'),
    t('signup.loading2'),
    t('signup.loading4'),
    t('signup.loading5'),
  ];
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [step, setStep] = useState('form'); // 'form' | 'submitting' | 'sent' | 'error'
  const [serverError, setServerError] = useState('');
  const [loadingMsg, setLoadingMsg] = useState(SIGNUP_LOADING_MESSAGES[0]);
  const { loading: socialLoading, stalled: socialStalled, leave } = useSocialSignIn();
  // Marketing email consent. UNTICKED by default and never pre-filled: consent
  // under markedsføringsloven § 15 / GDPR has to be an active choice. What the
  // box says is versioned in src/lib/marketing-consent.mjs.
  const [marketingConsent, setMarketingConsent] = useState(false);
  const loadingTimerRef = useRef(null);

  // A tick left over from an abandoned Google/GitHub attempt must not ride
  // along with whatever this visit does, so start every visit from no cookie.
  useEffect(() => { rememberOAuthConsent(false); }, []);
  useEffect(() => {
    if (!authorizing || !redirectTo) return;
    try {
      const target = takeAssistantLaunch(window.sessionStorage, redirectTo, chipClientFromUrl(new URL(redirectTo, window.location.origin).searchParams.get('redirect_uri') ?? ''), window.opener ? '' : document.referrer);
      if (target) {
        reportConnectorStep('app_handoff');
        window.location.replace(target);
      }
    } catch {
      // Storage unavailable or malformed. Continue with web signup.
    }
  }, [authorizing, redirectTo]);

  // The provider this visitor came for, from a /connect/<slug> page's button
  // (`/signup?provider=ionos`). It is carried on in the destination URL below,
  // and also remembered here for the routes that cannot carry a URL: an email
  // confirmation link, an invite redirect, a detour through /login. A UI hint
  // only: it is not attribution and is never sent with the signup.
  useEffect(() => {
    if (connectProvider) rememberConnectIntent(connectIntentStorage(), connectProvider);
  }, [connectProvider]);

  useEffect(() => {
    if (step !== 'submitting') {
      clearTimeout(loadingTimerRef.current);
      // Resets the cycling loading message once the form leaves 'submitting'.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoadingMsg(SIGNUP_LOADING_MESSAGES[0]);
      return;
    }
    let index = 1;
    function cycle() {
      const delay = 2000 + Math.random() * 3000;
      loadingTimerRef.current = setTimeout(() => {
        setLoadingMsg(SIGNUP_LOADING_MESSAGES[index % SIGNUP_LOADING_MESSAGES.length]);
        index++;
        cycle();
      }, delay);
    }
    cycle();
    return () => clearTimeout(loadingTimerRef.current);
  // SIGNUP_LOADING_MESSAGES is rebuilt from translations every render, so listing it would
  // restart the cycle continuously.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Preserve a `?redirect=/path` query param (e.g. when arriving from an invite
  // link) so the user lands back where they started after confirming/signing in,
  // instead of always being dropped on /dashboard. Only relative paths are honored.
  function getSafeRedirect() {
    return safeReturnPath(redirectTo);
  }

  function buildCallbackUrl() {
    const callbackUrl = new URL('/auth/callback', process.env.NEXT_PUBLIC_APP_URL || window.location.origin);
    const redirect = getSafeRedirect();
    if (redirect) callbackUrl.searchParams.set('next', redirect);
    else if (connectClient) callbackUrl.searchParams.set('next', firstRunDestination());
    return callbackUrl.toString();
  }

  // The first-run dashboard, with the provider and AI-app hints this visitor
  // came with (`?provider=`, `?client=`). A workspace in the new onboarding
  // flow is sent on from there to /onboarding (src/lib/onboarding/entry.ts).
  function firstRunDestination() {
    return withClientIntent(withConnectIntent('/dashboard?firstrun=1', connectProvider), connectClient);
  }

  // Where a freshly-signed-up user lands once they have a session. Honor an
  // invite/`?redirect=` target if present; otherwise drop them into the
  // first-run connect flow (`firstrun=1` auto-opens the Connect Inbox modal).
  function getRedirectDestination() {
    return getSafeRedirect() ?? firstRunDestination();
  }

  function buildOAuthUrl(provider) {
    const url = new URL(`/auth/${provider}`, window.location.origin);
    // The connect hint, unlike attribution, belongs INSIDE `next`: the
    // dashboard is the thing that reads it, and the callback has no use for it.
    const redirect = getSafeRedirect() ?? firstRunDestination();
    const destination = new URL(redirect, window.location.origin);
    destination.searchParams.set('signup_method', provider);
    const acquisition = readAcquisitionContext();
    // Attribution belongs on the account-auth request so the provider route
    // can preserve it across the external OAuth round trip. Keeping it inside
    // `next` would expose it on the dashboard and the callback would miss it.
    appendAcquisitionParams(url.searchParams, acquisition);
    url.searchParams.set('next', `${destination.pathname}${destination.search}`);
    return url.toString();
  }

  function handleGoogleSignIn() {
    rememberOAuthConsent(marketingConsent);
    trackProductEvent('signup_started', { method: 'google' });
    reportConnectorStep('google');
    leave('google', buildOAuthUrl('google'));
  }

  function handleMicrosoftSignIn() {
    rememberOAuthConsent(marketingConsent);
    trackProductEvent('signup_started', { method: 'microsoft' });
    reportConnectorStep('microsoft');
    leave('microsoft', buildOAuthUrl('microsoft'));
  }

  function handleGitHubSignIn() {
    rememberOAuthConsent(marketingConsent);
    trackProductEvent('signup_started', { method: 'github' });
    reportConnectorStep('github');
    leave('github', buildOAuthUrl('github'));
  }

  function validateEmail(value) {
    if (!value || value.trim() === '') return t('login.errorEmailRequired');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim())) return t('signup.errorEmailInvalid');
    return '';
  }

  function validatePassword(value) {
    if (!value || value.trim() === '') return t('login.errorPasswordRequired');
    if (value.length < 8) return t('signup.errorPasswordLength');
    return '';
  }

  async function handleSubmit(e) {
    e?.preventDefault();
    // Autofill can run before hydration and skip React's change handlers.
    // Validate and send the same values the visitor can see on the form.
    const email = e.currentTarget.querySelector('input[type=email]').value;
    const password = e.currentTarget.querySelector('input[type=password]').value;
    setEmail(email);
    setPassword(password);
    const emailErr = validateEmail(email);
    const passErr = validatePassword(password);
    setEmailError(emailErr);
    setPasswordError(passErr);
    if (emailErr || passErr) {
      reportConnectorStep('password_invalid');
      return;
    }

    setStep('submitting');
    setServerError('');
    // The password path carries consent in the signUp metadata instead, so a
    // cookie from an earlier Google/GitHub attempt has no business surviving.
    rememberOAuthConsent(false);
    reportConnectorStep('password');
    trackProductEvent('signup_started', { method: 'password' });

    const supabase = createClient();
    const acquisition = readAcquisitionContext();
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: buildCallbackUrl(),
        data: {
          acquisition_source: acquisition.source,
          acquisition_landing: acquisition.landing,
          acquisition_landing_path: acquisition.landingPath,
          acquisition_locale: acquisition.locale,
          acquisition_referrer: acquisition.referrer,
          acquisition_utm_source: acquisition.utmSource,
          acquisition_utm_medium: acquisition.utmMedium,
          acquisition_utm_campaign: acquisition.utmCampaign,
          // Only present when the box is ticked. The database trigger stamps
          // the time; nothing here sends one.
          ...signupConsentMetadata(marketingConsent),
        },
      },
    });

    if (error) {
      reportConnectorStep('password_error');
      setServerError(isSsoRequiredError(error) ? t('shared.ssoRequired') : (error.message ?? t('signup.errorGeneric')));
      setStep('error');
    } else if (data?.session) {
      // Email confirmation is disabled, so signUp returns an active session.
      // Skip the "check your email" wall and send the user straight into the
      // first-run connect flow — the moment of highest intent for activation.
      trackProductEvent('signup_completed', { method: 'password' });
      if (pilot) {
        // Keep the authenticated request alive across a direct checkout redirect.
        void fetch('/api/home-pilot/signup', { method: 'POST', keepalive: true }).catch(() => {});
      }
      window.location.href = getRedirectDestination();
    } else {
      // Confirmation is still required (e.g. the project setting was
      // re-enabled): fall back to the check-your-email screen.
      reportConnectorStep('confirmation');
      setStep('sent');
    }
  }

  function handleEmailChange(e) {
    setEmail(e.target.value);
    if (emailError) setEmailError('');
    if (serverError) { setServerError(''); setStep('form'); }
  }

  function handlePasswordChange(e) {
    setPassword(e.target.value);
    if (passwordError) setPasswordError('');
  }

  function handleRetry() { setServerError(''); setStep('form'); }

  const showCodeHint = usesMailboxCode(email);
  const anyBusy = step === 'submitting' || socialLoading !== null;

  // One box for all three ways in. It sits just above the submit button, the
  // conventional spot, and still governs Google/GitHub: the password path
  // reads it into the signUp metadata, the OAuth handlers hand it to
  // rememberOAuthConsent before the redirect.
  const consentBox = (
    <label className="auth-consent" htmlFor="signup-marketing-consent">
      <input
        id="signup-marketing-consent"
        name="marketing_consent"
        type="checkbox"
        autoComplete="off"
        checked={marketingConsent}
        onChange={(e) => setMarketingConsent(e.target.checked)}
      />
      <span>{t('signup.marketingConsent')}</span>
    </label>
  );

  const googleButton = (
    <SocialButton
      icon={<GoogleIcon />}
      label={t('shared.continueWithGoogle')}
      loading={socialLoading === 'google'}
      onClick={handleGoogleSignIn}
      disabled={anyBusy}
    />
  );
  const otherButtons = (
    <>
      {microsoftSignInEnabled() && (
        <SocialButton
          icon={<MicrosoftIcon />}
          label={t('shared.signInWithMicrosoft')}
          loading={socialLoading === 'microsoft'}
          onClick={handleMicrosoftSignIn}
          disabled={anyBusy}
        />
      )}
      <SocialButton
        icon={<GitHubIcon />}
        label={t('shared.continueWithGitHub')}
        loading={socialLoading === 'github'}
        onClick={handleGitHubSignIn}
        disabled={anyBusy}
      />
    </>
  );
  // Always in the page, so a screen reader hears the line when it is filled.
  const socialNote = (
    <p className="auth-social-note" role="status">
      {socialStalled && t('shared.socialStalled', { provider: socialStalled })}
    </p>
  );
  // Above the form, Google first. Where Google's sign-in page does not load
  // (src/lib/auth/signin-order.mjs) they go below it instead, Google last.
  const socialButtons = emailFirst
    ? <><OrDivider />{otherButtons}{googleButton}{socialNote}</>
    : <>{googleButton}{otherButtons}{socialNote}<OrDivider /></>;

  return (
    <div className="auth-shell auth-entry">
      <ThemeBtn />
      <div className="auth-wrap">
        {/* Inside an AI app's connect flow, Back to home would drop the request. */}
        {!authorizing && (
          <a className="auth-back" href={localizedHref(locale, '/')}>
            <MIcon name="arrow" size={14} color="currentColor" strokeWidth={2} />
            {t('shared.backToHome')}
          </a>
        )}

        <div className="auth-brand">
          <Wordmark />
        </div>

        {/* ── Form ──────────────────────────────────────────────────── */}
        {(step === 'form' || step === 'error') && (
          <div className="auth-card">
            <h1>{t('signup.title')}</h1>
            {authorizing && (
              <p className="sub" data-testid="signup-authorize-lead">
                {authorizing.app ? t('signup.authorizeLead', { app: authorizing.app }) : t('signup.authorizeLeadAny')}
              </p>
            )}
            {air && !authorizing && <p className="sub">{t('signup.airLead')}</p>}
            {!emailFirst && socialButtons}
            {serverError && (
              <div
                role="alert"
                style={{
                  background: 'var(--red-100)', border: '1px solid rgba(229,72,77,0.25)',
                  borderRadius: 8, padding: '10px 14px', marginBottom: 16,
                  fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--red-700)', lineHeight: 1.5,
                }}
              >
                {serverError}
              </div>
            )}
            <form className="auth-fields" onSubmit={handleSubmit} noValidate>
              <div className="field">
                <label htmlFor="signup-email">{t('signup.emailLabel')}</label>
                <input
                  id="signup-email"
                  className={'input' + (emailError ? ' err' : '')}
                  type="email" placeholder={t('signup.emailPlaceholder')} autoComplete="email"
                  defaultValue={email} onChange={handleEmailChange}
                  aria-invalid={emailError ? 'true' : undefined}
                  aria-describedby={emailError ? 'signup-email-error' : undefined}
                />
                {emailError && <div id="signup-email-error" className="err-msg" role="alert">{emailError}</div>}
              </div>
              <div className="field">
                <label htmlFor="signup-password">{t('signup.passwordLabel')}</label>
                <input
                  id="signup-password"
                  className={'input' + (passwordError ? ' err' : '')}
                  type="password" placeholder={t('signup.passwordPlaceholder')} autoComplete="new-password"
                  defaultValue={password} onChange={handlePasswordChange}
                  aria-invalid={passwordError ? 'true' : undefined}
                  aria-describedby={passwordError ? 'signup-password-error' : showCodeHint ? 'signup-code-hint' : undefined}
                />
                {showCodeHint && <small id="signup-code-hint">{t('signup.mailboxCodeHint')}</small>}
                {passwordError && <div id="signup-password-error" className="err-msg" role="alert">{passwordError}</div>}
              </div>
              {consentBox}
              <MBtn variant="primary" className="auth-submit" type="submit" disabled={anyBusy}>
                {t('signup.submit')}
              </MBtn>
              <p className="auth-legal">
                {t.rich('signup.legalNotice', {
                  terms: (c) => <a href={redirectTo === '/onboarding/mobile/return' ? '/terms?view=reader' : localizedHref(locale, '/terms')} target="_blank" rel="noopener noreferrer">{c}</a>,
                  privacy: (c) => <a href={redirectTo === '/onboarding/mobile/return' ? '/privacy?view=reader' : localizedHref(locale, '/privacy')} target="_blank" rel="noopener noreferrer">{c}</a>,
                })}
              </p>
            </form>
            {emailFirst && socialButtons}
            <div className="auth-footer">
              {t('signup.haveAccountPrefix')}<a href={withClientIntent(withConnectIntent(getSafeRedirect() ? `/login?redirect=${encodeURIComponent(getSafeRedirect())}` : '/login', connectProvider), connectClient)}>{t('signup.signIn')}</a>
            </div>
          </div>
        )}

        {/* ── Submitting ────────────────────────────────────────────── */}
        {step === 'submitting' && (
          <div className="auth-card" style={{ textAlign: 'center', padding: '48px 32px' }}>
            <div style={{ width: 48, height: 48, borderRadius: 999, background: 'var(--cobalt-50)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
              <Spinner />
            </div>
            <h1 style={{ fontSize: 20, fontWeight: 600, margin: '0 0 6px' }}>{loadingMsg}</h1>
            <p className="sub" style={{ margin: 0, color: 'var(--fg-3)', fontSize: 13 }}>
              {t('signup.submittingSub')}
            </p>
          </div>
        )}

        {/* ── Sent ──────────────────────────────────────────────────── */}
        {step === 'sent' && (
          <div className="auth-card auth-check-email" role="status">
            <div style={{ width: 48, height: 48, borderRadius: 999, background: 'var(--mint-50)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
              <MIcon name="mail" size={22} color="var(--mint-600)" />
            </div>
            <h1>{t('shared.checkYourEmail')}</h1>
            <p className="sub">
              {t.rich('signup.sentLead', {
                email,
                strong: (c) => <strong style={{ color: 'var(--fg-1)', fontWeight: 600 }}>{c}</strong>,
              })}
            </p>
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-3)', marginTop: 8, lineHeight: 1.6 }}>
              {t('shared.didntGetItPrefix')}
              <button onClick={handleRetry} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--brand)', fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500, textDecoration: 'underline' }}>
                {t('shared.tryDifferentAddress')}
              </button>.
            </div>
          </div>
        )}

        {(step === 'form' || step === 'error') && (
          <div className="auth-microcopy">
            <MIcon name="shield" size={13} color="var(--mint-600)" />
            {t(air ? 'signup.airMicrocopy' : 'shared.microcopy')}
          </div>
        )}
      </div>
    </div>
  );
}
