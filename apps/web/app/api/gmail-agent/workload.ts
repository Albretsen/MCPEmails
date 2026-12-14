import { getVercelOidcToken } from '@vercel/functions/oidc';

// Only the staging project's deployed web functions can exchange this identity.
// The Google provider also pins issuer, team, Vercel project, environment and subject.
const audience = '//iam.googleapis.com/projects/159776813561/locations/global/workloadIdentityPools/vercel-armor-staging/providers/staging-web';

export async function exchangeIdentity(
  token: string, send: typeof fetch = fetch,
): Promise<string> {
  if (!token) throw new Error('Missing runtime identity');
  const response = await send('https://sts.googleapis.com/v1/token', {
    method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audience, subjectToken: token, scope: 'https://www.googleapis.com/auth/cloud-platform',
      grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
      requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
      subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
    }),
  });
  if (!response.ok) {
    console.warn('Gmail staging workload exchange rejected', response.status);
    throw new Error('Workload identity unavailable');
  }
  const data = await response.json();
  if (data?.token_type !== 'Bearer' || typeof data.access_token !== 'string' ||
      !data.access_token || /\s/.test(data.access_token)) throw new Error('Invalid workload identity');
  return data.access_token;
}

// Cache only for this request. Never substitute a mailbox token.
export function workloadForRequest() {
  let pending: Promise<string> | undefined;
  return () => pending ??= getVercelOidcToken().then(token => exchangeIdentity(token));
}
