import { createHash } from 'node:crypto';
import { managedMobileReady } from '@/lib/mobile/deployment';
import { browserCookie, unseal } from '@/lib/mobile/browser';
import { MobileError } from '@/lib/mobile/auth';

type Cookies = { getAll(): { name: string; value: string }[] };

// A setup browser is not logged in. Its assistant-only handoff can open a
// registered vendor review after /authorize checks redirect, PKCE and state.
// Never inject an access cookie into the proxy for either OAuth endpoint.
export function assistantReview(cookies: Cookies) {
  if (!managedMobileReady()) return null;
  const entries = cookies.getAll();
  const matches = entries.filter(c => c.name === browserCookie);
  if (!matches.length) return null;
  if (matches.length !== 1 || entries.some(c => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))) throw new MobileError(403);
  const raw = matches[0].value;
  let bridge;
  try { bridge = unseal(raw, 'browser'); } catch { return null; }
  if (bridge.target !== 'assistant') return null;
  if (entries.some(c => c.name === '__Host-mcpe-consent') ||
      bridge.expires > Date.now() + 300000) throw new MobileError(403);
  // The cookie has an authenticated random IV. Rotating it, even to another
  // grant on this account, must invalidate every outstanding review handle.
  const secret = createHash('sha256').update('assistant-review-v1:').update(raw).digest('base64url');
  const { user, workspace, session, token } = bridge;
  return { secret, record: { user, workspace, session, token } };
}
