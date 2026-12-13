import { NextRequest } from 'next/server';
import { isSameOrigin } from '@/lib/http/same-origin';
import { createServiceRoleClient } from '@/lib/supabase/service';

export async function POST(request: NextRequest) {
  const empty = new Response(null, { status: 204 });
  if (!isSameOrigin(request) || /bot|spider|headless|crawler/i.test(request.headers.get('user-agent') ?? ''))
    return empty;
  try {
    const text = await request.text();
    if (text.length > 160) return empty;
    const { event, region } = JSON.parse(text);
    if (event === 'invoice_landing_view' || event === 'invoice_landing_cta') {
      await createServiceRoleClient()
        .from('invoice_events')
        .insert({
          event,
          region: typeof region === 'string' && /^[A-Z]{2}$/.test(region) ? region : null,
        });
    }
  } catch {
    /* An optional anonymous beacon must never block navigation. */
  }
  return empty;
}
