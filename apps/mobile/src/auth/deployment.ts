// Expo substitutes public values at bundle time. Only the exact release tuple
// can select production. Never derive bearer destinations from a caller URL.
export const productionProject = process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'production-release'
  ? 'swvaxorwumispmjaaszb' : undefined;
export const production = !!productionProject && (typeof __DEV__ === 'undefined' || !__DEV__)
  && process.env.EXPO_PUBLIC_AUTH_ENV === 'production'
  && !process.env.EXPO_PUBLIC_STAGING_PROJECT_REF
  && process.env.EXPO_PUBLIC_SUPABASE_URL === 'https://' + productionProject + '.supabase.co'
  && !!process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  && process.env.EXPO_PUBLIC_TEST_SIGN_IN === 'disabled'
  && !process.env.EXPO_PUBLIC_PAIRED_FIXTURE && !process.env.EXPO_PUBLIC_MOBILE_ATTENTION;

export const webOrigin = process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'production-release'
  ? 'https://mcpemails.com' : 'https://staging.mcpemails.com';
export const scheme = process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'production-release'
  ? 'mcpemails' : 'mcpemails-dev';

export function isHosted(environment?: string) {
  return productionProject ? production && environment === 'production' : environment === 'staging';
}
