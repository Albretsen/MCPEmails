import { t } from '../i18n/index.ts';
import { webOrigin } from '../auth/deployment.ts';
export type Summary = {
  mailboxConnected: boolean;
  pendingCount: number;
  failedCount: number;
  disconnectedCount: number;
};
export type ReadSummary = (id: string, token: string, signal: AbortSignal, isCurrent: () => boolean) => Promise<Summary>;

export const summaryEndpoint = webOrigin + '/api/mobile/attention';

export function readerEnabled(development: boolean, environment?: string, flag?: string) {
  return development && environment === 'staging' && (flag === undefined || flag === 'enabled');
}

function matchesEndpoint(response: Response, status: number) {
  return response.status === status && !response.redirected && response.url === summaryEndpoint &&
    response.headers.get('x-mcpemails-mobile') === 'attention-v1' &&
    response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() === 'application/json';
}

export async function readSummary(
  request: typeof fetch, id: string, token: string, signal: AbortSignal, isCurrent: () => boolean,
): Promise<Summary> {
  const options = { credentials: 'omit', redirect: 'error', cache: 'no-store', signal } as const;
  const headers = { Accept: 'application/json', 'Cache-Control': 'no-store' };
  // A missing deployment, a sign-in page or a redirect must never receive
  // a bearer. Recheck the session after the anonymous capability probe.
  if (!id || !token || signal.aborted || !isCurrent()) throw new Error(t('Session unavailable'));
  const probe = await request(summaryEndpoint, { ...options, headers });
  if (signal.aborted || !isCurrent() || !matchesEndpoint(probe, 401)) throw new Error(t('Attention unavailable'));
  const response = await request(summaryEndpoint, {
    ...options, headers: { ...headers, Authorization: 'Bearer ' + token },
  });
  if (signal.aborted || !matchesEndpoint(response, 200)) throw new Error(t('Attention unavailable'));
  const data = await response.json();
  if (!id || data?.userId !== id || typeof data.mailboxConnected !== 'boolean' ||
      ![data.pendingCount, data.failedCount, data.disconnectedCount].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error(t('Invalid Attention summary'));
  }
  const { mailboxConnected, pendingCount, failedCount, disconnectedCount } = data;
  return { mailboxConnected, pendingCount, failedCount, disconnectedCount };
}
