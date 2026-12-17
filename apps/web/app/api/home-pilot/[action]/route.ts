import { publicRequestUrl } from '@/lib/deploy/direct-staging';
import { HOME_KEY, homePilot } from '@/lib/experiments/home-pilot';
import { createExperimentStore } from '@/lib/experiments/store';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { linkExperimentSubjectForRequest } from '@/lib/experiments/link-request';
import { isNewAccountSignup } from '@/lib/acquisition-context.mjs';

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const done = () => new Response(null, { status: 204 });
  if (req.headers.get('origin') !== publicRequestUrl(req.url).origin) return new Response(null, { status: 403 });
  const { action } = await params;
  // A signup already has an authenticated session. The old pilot is disabled
  // for the journey, so never require an anonymous pilot decision here.
  if (action === 'signup' && (process.env.AIR_JOURNEY_RELEASE === 'enabled' || (await homePilot())?.subject)) {
    const {
      data: { user },
    } = await (await createClient()).auth.getUser();
    if (!user || !isNewAccountSignup(user.created_at)) return done();
    const { data } = await createServiceRoleClient()
      .from('workspaces')
      .select('id')
      .eq('owner_id', user.id)
      .is('deleted_at', null)
      .order('created_at')
      .limit(1)
      .maybeSingle();
    if (data)
      await linkExperimentSubjectForRequest({
        workspaceId: data.id,
        userId: user.id,
        userCreatedAt: user.created_at,
      });
  } else if (action !== 'signup') {
    const pilot = await homePilot();
    if (pilot?.subject && action === pilot.arm) {
      await createExperimentStore().assign(HOME_KEY, pilot.subject, pilot.arm);
    }
  }
  return done();
}
