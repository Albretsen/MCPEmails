import { publicRequestUrl } from '@/lib/deploy/direct-staging';
import { journeyDecision, consentChoice, siteEnabled } from '@/lib/experiments/air-journey';
import { preferenceCookie } from '@/lib/experiments/air-preference';
import { recordAirVisit } from '@/lib/experiments/store';
import { deviceClassFromHeaders } from '@/lib/acquisition-device.mjs';
import { safeLandingPath, SOURCES } from '@/lib/acquisition-context.mjs';

export async function POST(request: Request) {
  if (!siteEnabled()) return new Response(null, { status: 404 });
  const url = publicRequestUrl(request.url);
  if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
  if (url.searchParams.get('connector') === 'chatgpt') {
    const step = request.headers.get('x-connector-step') ?? '';
    const { isClientStep, noteChatGPTStep } = await import('@/lib/experiments/chatgpt-step');
    if (!isClientStep(step)) return new Response(null, { status: 400 });
    await noteChatGPTStep(step);
    return new Response(null, { status: 204 });
  }
  const choice = url.searchParams.get('choice');
  if (choice !== null) {
    if (choice !== 'accept' && choice !== 'decline') return new Response(null, { status: 400 });
    if (choice === 'accept') {
      const existing = await consentChoice();
      if (!existing) return new Response(null, { status: 409 });
      if (existing === 'accepted') return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 204, headers: {
      'Cache-Control': 'private, no-store', 'Set-Cookie': preferenceCookie(choice === 'accept'),
    } });
  }
  // A tab opened before the redesign can become visible after the restart.
  // Ignore its beacon without changing consent or the dashboard experiment.
  if (url.searchParams.get('revision') !== '2') return new Response(null, { status: 204 });
  const { subject, air } = await journeyDecision();
  const arm = air ? 'air' : 'control';
  if (subject && url.searchParams.get('arm') === arm) {
    try {
      const fields = new URLSearchParams(await request.text());
      const path = fields.get('landing') ?? '';
      const source = fields.get('source') ?? '';
      const landing = ['/signup', '/login', '/invoice-collection', '/trust', '/status'].includes(path)
        ? path : path.startsWith('/') ? safeLandingPath(path) : '/other';
      await recordAirVisit(subject, arm, deviceClassFromHeaders(request.headers) ?? 'unknown',
        landing.length <= 181 ? landing : '/other', SOURCES.has(source) ? source : 'unknown');
    } catch {
      console.error('[air-journey] exposure unavailable');
      return new Response(null, { status: 503 });
    }
  }
  return new Response(null, { status: 204 });
}
