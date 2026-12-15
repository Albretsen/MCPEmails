import { createHmac, timingSafeEqual } from 'node:crypto';
import { isValidSubjectId } from './bucketing.ts';
import { generateSubjectId } from './cookies.ts';

export const AIR_COOKIE = '__Host-mcpe_air';
export const MAX_AGE = 30 * 86400;

// Isolated from the rotating subject for unrelated tests. Bind expiry as well
// as the random id so a modified cookie cannot select another subject.
function signature(payload: string, secret: string) {
  return createHmac('sha256', secret).update('air:v1:' + payload).digest('hex');
}

export function airSubject(raw: string | undefined, now = Date.now()): string | null {
  const secret = process.env.EXPERIMENT_SUBJECT_SECRET;
  if (!secret || !raw || !/^[a-f0-9]{32}\.\d{13}\.[a-f0-9]{64}$/.test(raw)) return null;
  const [id, until, mac] = raw.split('.');
  if (!isValidSubjectId(id) || Number(until) <= now) return null;
  const expected = signature(id + '.' + until, secret);
  return timingSafeEqual(Buffer.from(mac), Buffer.from(expected)) ? id : null;
}

export function preferenceCookie(accept: boolean, now = Date.now()) {
  const secret = process.env.EXPERIMENT_SUBJECT_SECRET;
  let value = 'declined';
  if (accept) {
    if (!secret) throw new Error('Missing Air signing secret');
    const payload = generateSubjectId() + '.' + (now + MAX_AGE * 1000);
    value = payload + '.' + signature(payload, secret);
  }
  return AIR_COOKIE + '=' + value + '; Max-Age=' + MAX_AGE + '; Path=/; Secure; HttpOnly; SameSite=Lax';
}

// Per connection, independent of locale or workspace ownership.
export function norwayAir(headers: Pick<Headers, 'get'>) {
  return headers.get('x-vercel-ip-country') === 'NO';
}

// Only issue on a real document visit. Never rotate an existing assignment
// on navigation, or overwrite an explicit refusal from Privacy or the pilot.
export function automaticAirCookie(method: string, headers: Headers, raw?: string) {
  if (process.env.AIR_JOURNEY_RELEASE !== 'enabled' || !process.env.EXPERIMENT_SUBJECT_SECRET ||
      method !== 'GET' || norwayAir(headers) || raw === 'declined' || airSubject(raw) ||
      headers.has('rsc') || headers.has('next-router-prefetch') ||
      /prefetch|prerender/i.test([headers.get('purpose'), headers.get('sec-purpose')].join(' ')) ||
      !(headers.get('accept') ?? '').includes('text/html')) return null;
  return preferenceCookie(true);
}
