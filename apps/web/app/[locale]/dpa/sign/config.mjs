import { DPA_VERSION } from '../content.mjs';

// Only this exact edition is authorized for automatic countersignature.
// The API checks the PDF bytes before both signing and retrieval.
export const approvedVersion = '2026-12-27';
export const approvedDigest = 'd7a894c50f65dec7cf21a28a563727742fbdec29c3dd280fe10b1afe591bf5ca';

/** @param {Record<string, string | undefined>} [env] */
export function signingMode(env = process.env) {
  if (DPA_VERSION !== approvedVersion || env.DPA_SIGNING_DISABLED === '1') return 'off';
  if (env.APP_ENV === 'staging' && env.NEXT_PUBLIC_APP_ENV === 'staging' &&
      env.NEXT_PUBLIC_APP_URL === 'https://staging.mcpemails.com') return 'preview';
  if (env.VERCEL_ENV === 'production' && env.NEXT_PUBLIC_APP_URL === 'https://mcpemails.com' &&
      [env.APP_ENV, env.NEXT_PUBLIC_APP_ENV].every(flag => !flag || flag === 'production')) return 'live';
  return 'off';
}

/** @param {string} locale @param {Record<string, string | undefined>} [env] */
export function signingPath(locale, env = process.env) {
  if (signingMode(env) === 'off') return null;
  return locale === 'en' ? '/dpa/sign' : '/' + locale + '/dpa/sign';
}
