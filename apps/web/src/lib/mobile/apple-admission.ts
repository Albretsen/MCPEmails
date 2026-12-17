import { createHash } from 'node:crypto';
import type { User } from '@supabase/supabase-js';
import { mayUseThisDeployment } from '@/lib/env/app-env';

export type VerifiedAccount = Pick<User, 'id' | 'email' | 'email_confirmed_at' | 'is_anonymous' | 'identities' | 'app_metadata'>;

// Only call with the server's Auth user. One staging operator-approved Apple
// alias, independent of every recipient list. Never trust user_metadata,
// the Apple credential supplied by the client or a self-decoded JWT here.
export function admittedAccount(user: VerifiedAccount): boolean {
  if (mayUseThisDeployment(user.email)) return true;
  const pin = process.env.STAGING_APPLE_RELAY_SHA256;
  if (!pin || !/^[0-9a-f]{64}$/.test(pin) ||
      process.env.APP_ENV !== 'staging' || process.env.NEXT_PUBLIC_APP_ENV !== 'staging' ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://wwsstwvvkjfqmuuasecu.supabase.co' ||
      process.env.NEXT_PUBLIC_APP_URL !== 'https://staging.mcpemails.com' ||
      process.env.EU_DIRECT_STAGING === '1' || process.env.EU_SELF_HOSTED === '1' ||
      !['arn1', 'cdg1', 'dub1', 'fra1'].includes(process.env.VERCEL_REGION ?? '')) return false;

  const email = user.email?.toLowerCase();
  if (!email || !/^[a-z0-9._+-]{1,64}@(privaterelay\.appleid\.com|private\.icloud\.com)$/.test(email) ||
      !user.id || user.is_anonymous || !user.email_confirmed_at || user.app_metadata?.provider !== 'apple' ||
      createHash('sha256').update(email).digest('hex') !== pin) return false;

  return user.identities?.some(identity => {
    const claims = identity.identity_data;
    return identity.user_id === user.id && identity.provider === 'apple' &&
      typeof claims?.sub === 'string' && !!claims.sub && typeof claims.email === 'string' &&
      claims.email.toLowerCase() === email && (claims.email_verified === true || claims.email_verified === 'true');
  }) === true;
}
