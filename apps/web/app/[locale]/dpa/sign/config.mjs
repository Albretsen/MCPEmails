import { DPA_VERSION } from '../content.mjs';

// Server-only. The partner template collects and verifies real signatures.
// Staging has no handoff, including if production flags were copied by mistake.
export function signingTemplate(env = process.env) {
  if (env.APP_ENV !== 'production' || env.NEXT_PUBLIC_APP_ENV !== 'production' ||
      env.NEXT_PUBLIC_APP_URL !== 'https://mcpemails.com' ||
      env.DPA_SIGNING_APPROVED_VERSION !== DPA_VERSION) return null;

  // Only public, reusable links. No secret, per-customer or prepopulated URLs.
  const link = env.DPA_SIGNING_TEMPLATE_URL;
  if (!link || !URL.canParse(link)) return null;
  const url = new URL(link);
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      !url.hostname.includes('.') || url.origin !== env.DPA_SIGNING_APPROVED_ORIGIN ||
      url.search || url.hash || url.href !== link ||
      !/^\/[a-zA-Z0-9_/-]*[a-zA-Z0-9_-]$/.test(url.pathname)) return null;
  return url;
}

export function signingMode(env = process.env) {
  if (env.APP_ENV === 'staging' && env.NEXT_PUBLIC_APP_ENV === 'staging' &&
      env.NEXT_PUBLIC_APP_URL === 'https://staging.mcpemails.com') return 'preview';
  return signingTemplate(env) ? 'live' : 'off';
}

export function signingPath(locale, env = process.env) {
  if (signingMode(env) === 'off') return null;
  return locale === 'en' ? '/dpa/sign' : '/' + locale + '/dpa/sign';
}
