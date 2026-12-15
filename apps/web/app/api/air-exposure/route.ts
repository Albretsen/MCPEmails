import { publicRequestUrl } from '@/lib/deploy/direct-staging';
import { isStaging } from '@/lib/env/app-env';
import { JOURNEY_KEY, journeyDecision } from '@/lib/experiments/air-journey';
import { createExperimentStore } from '@/lib/experiments/store';

export async function POST(request: Request) {
  if (!isStaging()) return new Response(null, { status: 404 });
  const url = publicRequestUrl(request.url);
  if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });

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
