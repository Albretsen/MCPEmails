import { JOURNEY_KEY, journeyDecision, consentChoice, siteEnabled } from '@/lib/experiments/air-journey';
import { preferenceCookie } from '@/lib/experiments/air-preference';
import { createExperimentStore } from '@/lib/experiments/store';

export async function POST(request: Request) {
  if (!siteEnabled()) return new Response(null, { status: 404 });
  const url = new URL(request.url);
  if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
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
  const { subject, air } = await journeyDecision();
  const arm = air ? 'air' : 'control';
  if (subject && url.searchParams.get('arm') === arm) {
    try {
      await createExperimentStore().assign(JOURNEY_KEY, subject, arm);
    } catch {
      console.error('[air-journey] exposure unavailable');
    }
  }
  return new Response(null, { status: 204 });
}
