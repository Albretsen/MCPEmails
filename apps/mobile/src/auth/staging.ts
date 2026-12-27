import { production, productionProject, webOrigin } from './deployment.ts';
import { fromByteArray, toByteArray } from 'base64-js';
import { AuthError, InvalidSession, Refused, readSession, type Session } from './api.ts';

export const callback = process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'production-release'
  ? 'mcpemails://auth/callback' : 'mcpemails-dev://auth/callback';
const euOrigin = webOrigin;
const guard = process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'production-release'
  ? '' : 'https://staging.mcpemails.com/api/security/sessions';
const denied = production ? 'This account can’t use MCPEmails.' : 'This account isn’t permitted on staging.';
const appleRestricted = 'Apple verified your identity, but the MCPEmails test app is invite-only. Check which email Apple shared in Settings → your name → Sign in with Apple → MCPEmails.';
const hookDenial = 'Staging is limited to allowlisted test accounts.';
const unavailable = 'Couldn’t reach MCPEmails. Try again in a moment.';
const invalid = 'You’ve been signed out. Sign in again.';

type Config = { project?: string; url?: string; key?: string };
// SHA-256 of the independent staging pin in scripts/staging-lib.mjs.
// Public environment values alone must never select another Supabase project.
export async function assertPinnedProject(project: string | undefined, hash: (value: string) => Promise<string>) {
  if (productionProject) {
    if (production && project === productionProject) return;
    throw new AuthError('You can’t sign in with this version of the app.');
  }
  if (project === 'eustaging') return; // Fixed origin and anon role checked in endpoint().
  if (!project || await hash(project) !== '2aca77c8801b088e0f953c1e80ac1483d04e555127f7025a21eaa0db4da3a3ca') {
    throw new AuthError('You can’t sign in with this version of the app.');
  }
}

type Identity = { provider?: string; id?: string; identity_data?: { sub?: string } };
type ExpectedIdentity = { provider: 'google' | 'github' } | { provider: 'apple'; subject: string };
type Transport = (url: string, options: RequestInit) => Promise<Response>;

function claims(jwt: string) {
  const payload = jwt.split('.')[1];
  const bytes = toByteArray(payload.padEnd(Math.ceil(payload.length / 4) * 4, '='));
  return JSON.parse(String.fromCharCode(...bytes));
}

function endpoint({ project, url, key }: Config) {
  if (productionProject && (!production || project !== productionProject))
    throw new AuthError('You can’t sign in with this version of the app.');
  try {
    if (project === 'eustaging' && url === euOrigin && key) {
      const payload = claims(key);
      if (payload.role === 'anon' && (!payload.ref || payload.ref === project)) return euOrigin + '/auth/v1';
    }
    if (project && /^[a-z]{20}$/.test(project) && url === 'https://' + project + '.supabase.co' && key) {
      if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return url + '/auth/v1';
      const payload = claims(key);
      if (payload.role === 'anon' && payload.ref === project) return url + '/auth/v1';
    }
  } catch {
    // Do not forward parsing errors containing key material.
  }
  throw new AuthError('You can’t sign in with this version of the app.');
}

export function oauthUrl(config: Config, provider: 'google' | 'github', challenge: string) {
  const params = new URLSearchParams({
    provider, redirect_to: callback,
    ...(provider === 'google' ? { prompt: 'select_account' } : {}),
    code_challenge: challenge, code_challenge_method: 's256',
  });
  return endpoint(config) + '/authorize?' + params.toString();
}

export function callbackCode(url: string) {
  // Only the exact callback and one PKCE code are exchangeable. A browser
  // may retain an empty/placeholder fragment. Never parse tokens from it.
  if (!url.startsWith(callback + '?')) {
    throw new AuthError('Couldn’t sign in. Try again.');
  }
  const suffix = url.slice(callback.length);
  if (/[?&]error(?:_code|_description)?=/.test(suffix)) {
    throw new AuthError(production ? 'Couldn’t sign in. Try again or choose another way to sign in.' : 'Sign-in was declined. Check your staging account.');
  }
  const match = /^\?code=([A-Za-z0-9_-]{16,256})(?:#(?:_|sb=)?)?$/.exec(suffix);
  if (!match) throw new AuthError('Couldn’t sign in. Try again.');
  return match[1];
}

function accessCookie(project: string, session: Session) {
  // Same SSR cookie format as scripts/staging-lib.mjs. Only send an access
  // token to staging middleware. Web routes cannot rotate the mobile session.
  const json = JSON.stringify({
    access_token: session.access, expires_at: Math.floor(session.expiresAt / 1000), refresh_token: '',
  });
  const encoded = fromByteArray(Uint8Array.from(json, c => c.charCodeAt(0)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const chunks = ('base64-' + encoded).match(/.{1,3180}/g)!;
  return chunks.map((chunk, i) =>
    'sb-' + project + '-auth-token' + (chunks.length > 1 ? '.' + i : '') + '=' + chunk
  ).join('; ');
}

export function stagingAuth(config: Config, transport: Transport) {
  async function request(url: string, options: RequestInit) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      return await transport(url, {
        ...options, signal: controller.signal, credentials: 'omit', redirect: 'error',
      });
    } finally {
      clearTimeout(timer);
    }
  }
  function post(path: string, data: object, access?: string) {
    return request(endpoint(config) + path, {
      method: 'POST',
      headers: {
        apikey: config.key!, 'Content-Type': 'application/json',
        ...(access ? { Authorization: 'Bearer ' + access } : {}),
      },
      body: JSON.stringify(data),
    });
  }

  async function revoke(access: string) {
    const path = '/logout?scope=local';
    const response = await post(path, {}, access);
    if (response.ok) return;
    // Browser deletion can invalidate the session before the app returns.
    // Expired JWTs and generic denials do not prove that refresh access ended.
    if (response.status === 403 && !response.redirected &&
        response.url === endpoint(config) + path &&
        response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() === 'application/json') {
      const error = await response.json();
      if (error?.code === 403 && error.error_code === 'user_banned' &&
          response.headers.get('x-sb-error-code') === 'user_banned') {
        throw new InvalidSession('This account can’t be used anymore.');
      }
    }
    throw new Error();
  }

  const mobileSettings = euOrigin + '/api/mobile/settings';
  const direct = production || config.project === 'eustaging';
  const probeSettings = () => request(mobileSettings, { method: 'GET' }).catch(() => null);

  async function validate(session: Session, checking?: ReturnType<typeof probeSettings>) {
    const payload = claims(session.access);
    if (payload.sub !== session.id || typeof payload.session_id !== 'string'
        || payload.role !== 'authenticated' || payload.app_metadata?.provider?.startsWith('sso:')) {
      throw new InvalidSession(denied);
    }
    if (direct) {
      const url = mobileSettings;
      const probe = await (checking ?? probeSettings());
      if (!probe || probe.url !== url || probe.redirected || probe.status !== 401 ||
          probe.headers.get('x-mcpemails-mobile') !== 'settings-v1') throw new AuthError(unavailable);
      const result = await request(url, {
        method: 'GET', headers: { Authorization: 'Bearer ' + session.access, 'Cache-Control': 'no-store' },
      });
      if (result.redirected || result.url !== url || result.headers.get('x-mcpemails-mobile') !== 'settings-v1')
        throw new AuthError(unavailable);
      if (result.status === 401 || result.status === 403) throw new InvalidSession(denied);
      if (!result.ok || (await result.json())?.user?.id !== session.id) throw new AuthError(unavailable);
      return undefined;
    }
    const response = await request(guard, {
      method: 'GET',
      headers: { Cookie: accessCookie(config.project!, session), 'Cache-Control': 'no-store' },
    });
    if (response.redirected || response.url !== guard) throw new AuthError(unavailable);
    if (response.status === 403) throw new InvalidSession(denied);
    if (response.status === 401) throw new InvalidSession(invalid);
    const region = response.headers.get('x-staging-proxy-region');
    if (!response.ok || !region || !['arn1', 'cdg1', 'dub1', 'fra1'].includes(region)) {
      throw new AuthError(unavailable);
    }
    const data = await response.json();
    if (!Array.isArray(data.sessions) ||
      !data.sessions.some((row: { isCurrent?: boolean; id?: string }) =>
        row.isCurrent === true && row.id === payload.session_id)) {
      throw new InvalidSession(invalid);
    }
    // Only a sole verified session supplies conservative first-run evidence.
    return data.sessions.length === 1 ? data.sessions[0].createdAt : undefined;
  }

  async function grant(type: 'signup' | 'password' | 'pkce' | 'id_token' | 'refresh_token', data: object, expected?: ExpectedIdentity, signupStartedAt?: number) {
    const exchange = post(type === 'signup' ? '/signup' : '/token?grant_type=' + type, data);
    // The anonymous route check needs no identity. Overlap it with the
    // provider exchange, then verify both before sending a bearer.
    const checking = expected && direct ? probeSettings() : undefined;
    const response = await exchange;
    if (response.status === 429) throw new AuthError('Couldn’t continue. Wait a moment and try again.');
    if (!response.ok) {
      const reason = await response.json().catch(() => null);
      if ([reason?.message, reason?.msg, reason?.error_description].includes('sso_required')) {
        throw new InvalidSession('Your organization requires single sign-on, which works only on the web.');
      }
      if (response.status >= 500 || response.status === 408) throw new AuthError(unavailable);
      // Only the server's own answer ends a session, and with it what was typed. Something in between can answer anything.
      if (type === 'refresh_token') throw reason && typeof reason === 'object' ? new InvalidSession(invalid) : new AuthError(unavailable);
      // Show only fixed copy. Auth errors can include an email or raw details.
      if ([reason?.message, reason?.msg, reason?.error_description].includes(hookDenial))
        throw new AuthError(expected?.provider === 'apple' ? appleRestricted : denied);
      if (expected?.provider === 'apple')
        throw new AuthError('Couldn’t sign in with Apple. Try again.');
      if (type === 'signup')
        throw new AuthError('Couldn’t create your account. Try signing in or use another email address.');
      if (type === 'password')
        throw new Refused('Couldn’t sign in. Check your email address and password.');
      throw new AuthError('Couldn’t sign in. Try again.');
    }
    const result = await response.json();
    // Confirmation policy can change while the form is open. Never treat
    // a user-only response as proof of registration or an active session.
    if (type === 'signup' && !result?.access_token)
      throw new AuthError('Open the link in the email we sent you, then sign in.');
    const session = readSession(result);
    try {
      // A linked identity may differ from the user's original provider.
      if (expected) {
        const identities = result.user.identities;
        const matches = Array.isArray(identities) && identities.some((identity: Identity) =>
          identity.provider === expected.provider && (expected.provider !== 'apple' ||
            (identity.identity_data?.sub ?? identity.id) === expected.subject));
        if (!matches) throw new InvalidSession('Couldn’t sign in. Try again.');
      }
      const sessionCreated = await validate(session, checking);
      if (type === 'signup') session.newAccount = true;
      // Browser registration may leave a second session. Compare the server's
      // account age to elapsed time in this signup flow, avoiding clock skew.
      // This hint only opens setup. It never changes permissions or policies.
      const fromSignup = type === 'password' && signupStartedAt !== undefined;
      const started = production || config.project === 'eustaging' || fromSignup
        ? result.user.last_sign_in_at : sessionCreated;
      const created = result.user.created_at;
      if ((expected || fromSignup) && typeof started === 'string' && typeof created === 'string') {
        const age = Date.parse(started) - Date.parse(created);
        const windowMs = fromSignup ? Math.min(Date.now() - signupStartedAt, 60 * 60_000) : 5000;
        if (age >= 0 && age < windowMs) session.newAccount = true;
      }
    } catch (error) {
      if (type !== 'refresh_token' || error instanceof InvalidSession) {
        await revoke(session.access).catch(() => {});
      }
      throw error;
    }
    return session;
  }

  async function methods() {
    const response = await request(endpoint(config) + '/settings', {
      method: 'GET', headers: { apikey: config.key! },
    });
    if (!response.ok) throw new AuthError(unavailable);
    const { external, disable_signup, mailer_autoconfirm } = await response.json();
    return {
      google: external?.google === true, github: external?.github === true,
      apple: external?.apple === true, email: external?.email === true,
      signup: disable_signup === false,
      // Confirmation links belong to the browser flow that starts PKCE.
      nativeSignup: external?.email === true && disable_signup === false && mailer_autoconfirm === true,
    };
  }

  async function register(email: string, password: string) {
    // Recheck before transmitting a password, including after a background
    // resume. Server-side signup, invitation and SSO policy still apply.
    if (!(await methods()).nativeSignup)
      throw new AuthError('Couldn’t create your account. Go back and try again.');
    return grant('signup', { email, password });
  }

  return {
    methods,
    async appleEnabled() { return (await methods()).apple; },
    exchangeApple(identityToken: string, nonce: string, subject: string) {
      return grant('id_token', { provider: 'apple', id_token: identityToken, nonce }, { provider: 'apple', subject });
    },
    authenticate(create: boolean, email: string, password: string, signupStartedAt?: number) {
      if (create) {
        if (!password.trim() || password.length < 8) throw new AuthError('Choose a password with at least 8 characters.');
        return register(email.trim(), password);
      }
      return grant('password', { email: email.trim(), password }, undefined, signupStartedAt);
    },
    exchange(provider: 'github' | 'google', url: string, verifier: string) {
      return grant('pkce', { auth_code: callbackCode(url), code_verifier: verifier }, { provider });
    },
    refresh: (token: string) => grant('refresh_token', { refresh_token: token }),
    revoke,
  };
}
