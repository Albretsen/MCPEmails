import { createServiceRoleClient } from '@/lib/supabase/service';
import { readBody } from '../settings/handler';

const headers = { 'Cache-Control': 'no-store' };
const reply = (status: number) => new Response(null, { status, headers });
const options = {
  platform: ['ios', 'android'],
  event: ['consent_granted', 'sample_started', 'sample_completed', 'signup_started',
    'signup_completed', 'inbox_connected', 'assistant_connected', 'activated', 'review_completed'],
  intent: ['none', 'reply', 'invoice', 'summary', 'followup'],
  elapsed: ['unknown', 'under_15s', '15_29s', '30_59s', '1_4m', '5m_plus'],
};

function parse(value: unknown) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 5) return null;
  const body = value as Record<string, unknown>;
  if (body.v !== 1) return null;
  for (const [key, allowed] of Object.entries(options)) {
    const field = body[key];
    if (!Object.hasOwn(body, key) || typeof field !== 'string' || !allowed.includes(field)) return null;
  }
  return {
    p_platform: String(body.platform), p_event: String(body.event),
    p_intent: String(body.intent), p_elapsed: String(body.elapsed),
  };
}

type Counter = {
  rpc(name: 'count_mobile_metric', args: NonNullable<ReturnType<typeof parse>>):
    PromiseLike<{ data: boolean | null; error: unknown }>;
};

// Anonymous, best-effort signals only. Never read a session, log the request
// or treat this untrusted counter as evidence that an account exists.
export async function POST(request: Request) {
  if (process.env.MOBILE_METRICS_ENABLED !== '1') return reply(204);
  if (new URL(request.url).search || ['authorization', 'cookie', 'origin'].some(key => request.headers.has(key))) {
    return reply(400);
  }
  const args = parse(await readBody(request, 256).catch(() => null));
  if (!args) return reply(400);
  try {
    const db = createServiceRoleClient() as unknown as Counter;
    const { data, error } = await db.rpc('count_mobile_metric', args);
    if (error || data == null) return reply(503);
    return reply(data ? 204 : 429);
  } catch {
    return reply(503);
  }
}
