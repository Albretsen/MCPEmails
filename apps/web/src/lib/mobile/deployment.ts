import { managedStagingReady } from '@/lib/env/app-env';

export const productionProject = 'swvaxorwumispmjaaszb';
const productionAuth = 'https://' + productionProject + '.supabase.co';

// Do not inherit appEnv's production default. The release requires the
// complete production tuple and a separate opt-in on the hosted deployment.
export function productionMobileReady() {
  const env = process.env;
  return env.MOBILE_PRODUCTION_API === 'enabled' &&
    env.APP_ENV === 'production' && env.NEXT_PUBLIC_APP_ENV === 'production' &&
    env.VERCEL === '1' && env.VERCEL_ENV === 'production' && env.VERCEL_REGION === 'arn1' &&
    env.NEXT_PUBLIC_APP_URL === 'https://mcpemails.com' &&
    env.NEXT_PUBLIC_SUPABASE_URL === productionAuth && (!env.SUPABASE_URL || env.SUPABASE_URL === productionAuth) &&
    env.EU_DIRECT_STAGING !== '1' && env.EU_SELF_HOSTED !== '1';
}

export function managedMobileReady() {
  return managedStagingReady() || productionMobileReady();
}

// Called only behind the admission gates. Direct staging shares the staging URLs.
export function mobileOrigin() {
  return productionMobileReady() ? 'https://mcpemails.com' : 'https://staging.mcpemails.com';
}

export function mobileScheme() {
  return productionMobileReady() ? 'mcpemails' : 'mcpemails-dev';
}

export function productionWakeSecret() {
  const secret = process.env.MOBILE_PRODUCTION_PUSH_WAKE_SECRET;
  return productionMobileReady() && process.env.MOBILE_PRODUCTION_PUSH === 'enabled' &&
    secret && /^[a-f0-9]{64}$/.test(secret) ? secret : undefined;
}
