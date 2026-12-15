// Standalone Next constructs request.url with the private listener's host.
// Use only the configured, fixed public origin for sign-in and return URLs.
export const DIRECT_ORIGIN = 'https://staging.mcpemails.com';
const BACKEND = 'http://backend:8080';

export function directStagingReady(): boolean {
  return process.env.EU_DIRECT_STAGING === '1' && process.env.EU_SELF_HOSTED !== '1' &&
    process.env.APP_ENV === 'staging' && process.env.NEXT_PUBLIC_APP_ENV === 'staging' &&
    process.env.NEXT_PUBLIC_APP_URL === DIRECT_ORIGIN && process.env.NEXT_PUBLIC_SUPABASE_URL === DIRECT_ORIGIN &&
    process.env.SUPABASE_URL === BACKEND && !process.env.VERCEL && !process.env.VERCEL_REGION && !process.env.VERCEL_ENV;
}

export function directIngress(headers: Headers): boolean {
  // The reverse proxy must overwrite these headers and be the only peer
  // with access to Node. Nothing from a request selects a deployment mode.
  return directStagingReady() && headers.get('host') === 'staging.mcpemails.com' &&
    headers.get('x-forwarded-host') === 'staging.mcpemails.com' &&
    headers.get('x-forwarded-proto') === 'https' && !headers.has('forwarded');
}

export function publicOrigin(original: string): string {
  if (process.env.EU_DIRECT_STAGING !== '1') return original;
  if (!directStagingReady()) throw Error('Direct staging unavailable');
  return DIRECT_ORIGIN;
}

export function publicRequestUrl(input: string): URL {
  const url = new URL(input);
  if (process.env.EU_DIRECT_STAGING !== '1') return url;
  const result = new URL(publicOrigin(url.origin));
  result.pathname = url.pathname;
  result.search = url.search;
  return result;
}

// The public SDK origin must remain unchanged for browser redirects. Resolve
// only server-to-server calls over the dedicated backend network.
export function directBackendUrl(input: string | URL): string {
  const url = new URL(input);
  if (!directStagingReady() || url.origin !== DIRECT_ORIGIN || url.username || url.password ||
      !/^\/(auth|rest|storage|functions)\/v1\//.test(url.pathname) ||
      /%(?:2f|5c)/i.test(url.pathname)) throw Error('Unexpected direct staging backend request');
  return BACKEND + url.pathname + url.search;
}
