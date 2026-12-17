import { isHosted } from '../auth/deployment.ts';
import type { Provider } from '../auth/session.ts';

type Providers = {
  environment: string;
  status: string;
  signInWithGoogle: () => Promise<void>;
  signInWithGitHub: () => Promise<void>;
  signInWithApple: () => Promise<void>;
};

// Signup and returning users share the same guarded provider exchange.
// A demo has no auth object. Fixture registration is local email only.
export function providerAction(auth: Providers | null, id: Provider) {
  if (!auth || !isHosted(auth.environment) || auth.status !== 'signedOut') return null;
  switch (id) {
    case 'apple': return auth.signInWithApple;
    case 'google': return auth.signInWithGoogle;
    case 'github': return auth.signInWithGitHub;
    default: return null;
  }
}

// A development entry must never restore a personal session or exchange provider credentials.
export function testSignInEnabled(development: boolean, environment?: string, flag?: string) {
  return development && environment === 'staging' && (flag === undefined || flag === 'enabled');
}

export function developmentEntry(enabled: boolean, available: boolean, automatic: boolean) {
  if (!enabled || !available) return 'regular';
  return automatic ? 'automatic' : 'buttons';
}

export function testSignInAction(enabled: boolean, auth: Providers | null, enter?: () => void) {
  return enabled && auth === null && enter ? enter : null;
}
