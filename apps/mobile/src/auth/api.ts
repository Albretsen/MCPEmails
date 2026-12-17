// Standalone GoTrue. Only the local debug build may use this transport.
const endpoint = 'http://127.0.0.1:55471';

export type Session = {
  id: string;
  email: string;
  access: string;
  refresh: string;
  expiresAt: number;
  // Transient UI hint only. Never serialized into a saved session.
  newAccount?: boolean;
};

export class AuthError extends Error {}
export class InvalidSession extends AuthError {}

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
    if (response.status === 429) throw new AuthError('Please wait a moment before trying again.');
    if (response.status >= 500 || response.status === 408) throw new Error();
    return response;
  } finally {
    clearTimeout(timer);
  }
}

export function readSession(data: {
  user?: { id?: string; email?: string }; access_token?: string; refresh_token?: string; expires_in?: number;
}): Session {
  const { user, access_token, refresh_token, expires_in } = data;
  if (
    typeof user?.email !== 'string' || typeof user.id !== 'string' ||
    typeof access_token !== 'string' || !access_token ||
    typeof refresh_token !== 'string' || !refresh_token ||
    typeof expires_in !== 'number' || !Number.isFinite(expires_in) || expires_in <= 0
  ) throw new Error('Invalid session response');
  return {
    id: user.id, email: user.email, access: access_token, refresh: refresh_token,
    expiresAt: Date.now() + expires_in * 1000,
  };
}

export const localAuth = {
  async authenticate(create: boolean, address: string, password: string): Promise<Session> {
    const email = address.trim().toLowerCase();
    if (!/^[^\s@]+@example\.com$/.test(email)) {
      throw new AuthError('Use an @example.com address for this local build.');
    }
    if (!password.trim() || (create && password.length < 8)) {
      throw new AuthError(create ? 'Use at least 8 characters.' : 'Enter your password.');
    }
    const response = await post(create ? '/signup' : '/token?grant_type=password', { email, password });
    if (!response.ok) {
      throw new AuthError(create
        ? 'Couldn’t create this account. Try signing in or use another address.'
        : 'Check your email and password and try again.');
    }
    return { ...readSession(await response.json()), newAccount: create };
  },

  async refresh(token: string) {
    const response = await post('/token?grant_type=refresh_token', { refresh_token: token });
    if ([400, 401, 403, 422].includes(response.status)) {
      throw new InvalidSession('Your session has ended. Please sign in again.');
    }
    if (!response.ok) throw new Error();
    return readSession(await response.json());
  },

  async revoke(access: string) {
    const response = await post('/logout?scope=local', {}, access);
    if (!response.ok) throw new Error();
  },
};
