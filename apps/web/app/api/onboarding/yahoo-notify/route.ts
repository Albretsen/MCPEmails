import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';

/**
 * POST /api/onboarding/yahoo-notify  { provider: 'yahoo' | 'aol' }
 *
 * "Email me if it opens" on the Yahoo and AOL connect screens: the account has
 * no app password option, so the mailbox cannot connect until Yahoo approves
 * our sign-in. One row per user in yahoo_signin_waitlist (20261222150000);
 * asking again changes nothing. No mailbox address is accepted or stored.
 */
function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: 'Unauthorized.' }, 401);

  const body = await request.json().catch(() => null);
  const provider = body?.provider;
  if (provider !== 'yahoo' && provider !== 'aol') return json({ error: 'Invalid request.' }, 400);

  const { error } = await createServiceRoleClient()
    .from('yahoo_signin_waitlist')
    .upsert({ user_id: user.id, provider }, { onConflict: 'user_id', ignoreDuplicates: true });
  if (error) {
    console.error('[yahoo-notify] save failed', { error: error.message });
    return json({ error: 'Could not save.' }, 500);
  }
  return json({ ok: true });
}
