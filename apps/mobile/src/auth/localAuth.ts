import { AuthError, InvalidSession, Refused, readSession, type Session } from './api.ts';

// Standalone GoTrue. Only the local debug build may use this transport.
const endpoint = 'http://127.0.0.1:55471';

async function post(path: string, body: object, access?: string) {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) {
    throw new AuthError('Local authentication requires a development build.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), access ? 3000 : 10000);
  try {
    const response = await fetch(endpoint + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(access ? { Authorization: 'Bearer ' + access } : {}),
      },
      credentials: 'omit',
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (response.status === 429) throw new AuthError('Couldn’t continue. Wait a moment and try again.');
    if (response.status >= 500 || response.status === 408) throw new Error();
    return response;
  } finally {
    clearTimeout(timer);
  }
}

export const localAuth = {
  async authenticate(create: boolean, address: string, password: string, _signupStartedAt?: number): Promise<Session> {
    const email = address.trim().toLowerCase();
    if (!/^[^\s@]+@example\.com$/.test(email)) {
      throw new AuthError('Use an @example.com address for this local build.');
    }
    if (!password.trim() || (create && password.length < 8)) {
      throw new AuthError(create ? 'Choose a password with at least 8 characters.' : 'Enter your password.');
    }
    const response = await post(create ? '/signup' : '/token?grant_type=password', { email, password });
    if (!response.ok) {
      if (create) throw new AuthError('Couldn’t create your account. Try signing in or use another email address.');
      throw new Refused('Couldn’t sign in. Check your email address and password.');
    }
    return { ...readSession(await response.json()), newAccount: create };
  },

  async refresh(token: string) {
    const response = await post('/token?grant_type=refresh_token', { refresh_token: token });
    if ([400, 401, 403, 422].includes(response.status)) {
      throw new InvalidSession('You’ve been signed out. Sign in again.');
    }
    if (!response.ok) throw new Error();
    return readSession(await response.json());
  },

  async revoke(access: string) {
    const response = await post('/logout?scope=local', {}, access);
    if (!response.ok) throw new Error();
  },
};
