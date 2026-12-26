/**
 * The browser's side of GET /api/onboarding/detect: who runs the mail of a
 * domain the table (inbox-detect.ts) does not know. Shared by setup and by the
 * connect dialog, and asked once per domain and page load.
 *
 * Takes a DOMAIN, never an address. Rejects when there was no answer, and
 * forgets that it asked, so the next try asks again.
 */
import type { InboxDetection } from './inbox-detect.ts';

/** The route gives itself 7.5 seconds. Past this the request itself is stuck. */
const LIMIT_MS = 9000;

const answers = new Map<string, Promise<InboxDetection>>();

/** bjørnsen.no is xn--bjrnsen-r1a.no in DNS, and the route takes nothing else. */
function nameInDns(domain: string): string {
  try { return new URL(`https://${domain}`).hostname; } catch { return domain; }
}

async function ask(domain: string): Promise<InboxDetection> {
  const res = await fetch(`/api/onboarding/detect?domain=${encodeURIComponent(nameInDns(domain))}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout?.(LIMIT_MS),
  });
  if (!res.ok) throw new Error(String(res.status));
  const data = await res.json();
  if (!data?.detection?.kind) throw new Error('shape');
  return data.detection;
}

export function detectRemote(domain: string): Promise<InboxDetection> {
  const asked = answers.get(domain);
  if (asked) return asked;
  const answer = ask(domain);
  answers.set(domain, answer);
  answer.catch(() => { answers.delete(domain); });
  return answer;
}
