import { AuthError, type Session } from './api.ts';

type AppleFlow = {
  enabled: () => Promise<boolean>;
  random: () => Promise<string>;
  digest: (nonce: string) => Promise<string>;
  authorize: (options: { state: string; nonce: string }) =>
    Promise<{ state: string | null; identityToken: string | null; user: string }>;
  exchange: (identityToken: string, nonce: string, subject: string) => Promise<Session>;
};

export async function appleSignIn(flow: AppleFlow) {
  if (!await flow.enabled()) {
    throw new AuthError('Sign in with Apple isn’t available right now. Choose another way to sign in.');
  }
  const state = await flow.random();
  const raw = await flow.random();
  const nonce = await flow.digest(raw);
  let credential;
  try {
    credential = await flow.authorize({ state, nonce });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ERR_REQUEST_CANCELED') {
      return null;
    }
    throw new AuthError('Check that you’re signed in to your Apple Account in Settings, then try again.');
  }
  if (!credential.user || !credential.identityToken || credential.state !== state) {
    throw new AuthError('Couldn’t sign in with Apple. Try again.');
  }
  return flow.exchange(credential.identityToken, raw, credential.user);
}
