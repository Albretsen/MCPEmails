/**
 * POST /api/internal/account-erasure-notices/dispatch
 *
 * Finishes erased accounts: Stripe customer (deleted when it never paid), the
 * "your account data is erased" email, then the address is blanked. All rules
 * in src/lib/account/erasure-notices.ts. Called by pg_cron every 15 minutes
 * through public.dispatch_account_erasure_notices() (migration
 * 20261208150000), which makes no call when nothing is pending.
 *
 * AUTH. `X-Dispatch-Secret`, constant-time compared against DISPATCH_SECRET.
 * No body is read: the route selects its own work.
 *
 * OUTPUT. Counts only. No addresses, no ids.
 */
import { timingSafeEqual } from 'node:crypto';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { stripe } from '@/lib/stripe/client';
import { runErasureNotices } from '@/lib/account/erasure-notices';
import { liveStripeOps, pauseBetweenSends, resendErasureSender, supabaseNoticeStore } from '@/lib/account/erasure-notices-live';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

function authorised(request: Request): boolean {
  const expected = process.env.DISPATCH_SECRET;
  if (!expected) {
    console.error('[account-erasure-notices] DISPATCH_SECRET is not set; refusing every request.');
    return false;
  }
  const a = Buffer.from(expected);
  const b = Buffer.from(request.headers.get('x-dispatch-secret') ?? '');
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request): Promise<Response> {
  if (!authorised(request)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  try {
    const report = await runErasureNotices({
      store: supabaseNoticeStore(createServiceRoleClient()),
      stripe: liveStripeOps(stripe),
      send: resendErasureSender,
      pause: pauseBetweenSends,
      limit: 20,
    });
    console.log('[account-erasure-notices]', JSON.stringify(report));
    return Response.json({ ok: true, ...report }, { status: 200 });
  } catch (err) {
    console.error('[account-erasure-notices] run failed:', err instanceof Error ? err.message : String(err));
    return Response.json({ ok: false, error: 'run_failed' }, { status: 500 });
  }
}
