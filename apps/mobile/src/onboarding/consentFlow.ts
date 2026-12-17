import { scheme, webOrigin } from '../auth/deployment.ts';
import type { Access } from '../auth/Account';
import { isRecord } from '../settings/contract.ts';

const start = scheme + '://consent/start?ticket=';
export const consentCallback = scheme + '://consent/complete';
const server = webOrigin + '/api/mobile/consent';
const part = /^[a-zA-Z0-9_-]{43}$/;
const format = /^(claude|chatgpt)\.(\d{13})\.[a-zA-Z0-9_-]{43}\.[a-zA-Z0-9_-]{43}\.[a-zA-Z0-9_-]{43}$/;
export type Vendor = 'claude' | 'chatgpt';
export type Ticket = { value: string; expires: number; vendor: Vendor };

export function parseTicket(url: string | null, now = Date.now()): Ticket | undefined {
  if (!url?.startsWith(start)) return;
  const value = url.slice(start.length);
  const match = format.exec(value);
  if (!match || match[0] !== value) return;
  const expires = Number(match[2]);
  if (expires <= now || expires > now + 125000) return;
  return { value, expires, vendor: match[1] as Vendor };
}

type Dependencies = {
  userId: string;
  workspaceId: string;
  request: Access['request'];
  nonce(): Promise<string>;
  foreground(current: () => boolean): Promise<boolean>;
  verify(vendor: Vendor): Promise<boolean>;
  browser(url: string): Promise<string | undefined>;
  signal: AbortSignal;
  now?(): number;
  elapsed?(): number;
};

// This flow proves possession of one vendor browser request. It never returns
// a login credential or chooses scopes. Permission review stays in that tab.
export async function prepareConsent(ticket: Ticket, {
  userId, workspaceId, request, nonce, foreground, verify, browser, signal,
  now = Date.now, elapsed = () => performance.now(),
}: Dependencies) {
  const fail = () => new Error('Connector request unavailable');
  const created = elapsed();
  const current = () => !signal.aborted && ticket.expires > now() && elapsed() - created < 60000;
  const incoming = parseTicket(start + ticket.value, now());
  if (!current() || !userId || !workspaceId || incoming?.vendor !== ticket.vendor ||
      incoming.expires !== ticket.expires) throw fail();
  const challenge = await nonce();
  if (!current() || challenge.length !== 43 || !part.test(challenge)) throw fail();
  const post = async (action: { prepare: true } | { proof: string }) => {
    const result = await request<unknown>('/consent', {
      method: 'POST', signal, body: { ticket: ticket.value, nonce: challenge, workspaceId, ...action },
    });
    if (!current() || !isRecord(result) || !isRecord(result.user) || result.user.id !== userId ||
        result.workspaceId !== workspaceId || result.client !== ticket.vendor) throw fail();
    return result;
  };
  // Treat even the vendor in an incoming link as untrusted until the server
  // validates the signature and binds this nonce to the active mobile session.
  if ((await post({ prepare: true })).prepared !== true) throw fail();
  let used = false;
  return {
    vendor: ticket.vendor,
    async confirm() {
      if (used || !current()) throw fail();
      used = true;
      if (!await foreground(current) || !current() || !await verify(ticket.vendor) || !current()) throw fail();
      const verifiedAt = elapsed();
      const fresh = () => current() && elapsed() - verifiedAt < 30000;
      if (!await foreground(fresh) || !fresh()) throw fail();
      const query = '?ticket=' + ticket.value + '&nonce=' + challenge;
      const callback = await browser(server + query);
      const prefix = consentCallback + query + '&proof=';
      if (!fresh() || !callback?.startsWith(prefix)) throw fail();
      const proof = callback.slice(prefix.length);
      if (proof.length !== 43 || !part.test(proof) || !await foreground(fresh) || !fresh()) throw fail();
      const receipt = await post({ proof });
      if (receipt.paired !== true) throw fail();
      // Never navigate to a server-provided URL. A resume handle alone has
      // no authority without the originating browser's signed-request cookie.
      const code = receipt.resume;
      if (typeof code === 'string' && code.length === 43 && part.test(code)) {
        return server + '?resume=' + code;
      }
    },
  };
}
