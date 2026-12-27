/**
 * POST /api/internal/newsletters/dispatch
 *
 * Called every minute by pg_cron (public.dispatch_newsletters), only when a
 * notice or a look at a platform is due. runDispatch claims the work; the
 * emails are in src/lib/newsletters/notices.ts.
 *
 * AUTH. `X-Dispatch-Secret`, constant-time compared against DISPATCH_SECRET. No
 * body is read, so a caller holding the secret cannot choose who gets mail.
 *
 * OUTPUT. Counts only.
 */
import { timingSafeEqual } from 'node:crypto';

import { SupabaseRequestStore } from '@/lib/approvals/request-notices-store';
import { postToSlack } from '@/lib/approvals/slack';
import { newsletterDeps } from '@/lib/newsletters/context';
import { deliverNotice, resendSender } from '@/lib/newsletters/notices';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { runDispatch } from '../../../../../../../supabase/functions/mcp-server/newsletters/core.ts';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

function authorised(request: Request): boolean {
  const expected = process.env.DISPATCH_SECRET;
  if (!expected) {
    console.error('[newsletters] DISPATCH_SECRET is not set; refusing every request.');
    return false;
  }
  const provided = request.headers.get('x-dispatch-secret') ?? '';
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request): Promise<Response> {
  if (!authorised(request)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  try {
    const deps = newsletterDeps();
    const channels = {
      store: new SupabaseRequestStore(createServiceRoleClient()),
      send: resendSender,
      slack: postToSlack,
      appUrl: deps.appUrl,
    };
    const summary = await runDispatch(deps, (notice) => deliverNotice(notice, channels));
    return Response.json({ ok: true, ...summary });
  } catch (error) {
    console.error('[newsletters] dispatch failed:', error instanceof Error ? error.name : 'unknown');
    return Response.json({ ok: false, notices: 0, checked: 0, failed: 1 });
  }
}
