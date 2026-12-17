import { directBackendUrl } from './direct-staging.ts';

// Construct new headers from trusted values. Never relay caller routing controls.
export function mailEdgeHeaders(key: string, environment = process.env.APP_ENV): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${key}`,
    ...(environment === 'staging' || process.env.MCP_EU_ROUTING === '1' ? { 'x-region': 'eu-central-1' } : {}),
  };
}

// Keep the existing per-operation deadlines. Never send a private service
// credential via public DNS on the direct deployment, even during cutover.
export function mailEdgeFetch(url: string, options: RequestInit) {
  if (process.env.EU_DIRECT_STAGING !== '1') return fetch(url, options);
  return fetch(directBackendUrl(url), { ...options, redirect: 'error' });
}
