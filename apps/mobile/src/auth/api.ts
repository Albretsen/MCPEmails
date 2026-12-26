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
/** The server said no to this email address and password. Not: it couldn't be asked. */
export class Refused extends AuthError {}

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
