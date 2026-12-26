import { timingSafeEqual } from 'node:crypto';
import { recordToday } from '@/lib/analytics/projection/load';

/**
 * GET /api/internal/growth-projection
 *
 * Records the day for /admin/growth/projection. A schedule in vercel.json calls
 * it through the day and at 23:55 in Oslo, so months are compared with how
 * they really ended. Sends nothing.
 */

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (process.env.VERCEL_ENV !== 'production' || !secret || secret.length < 16
    || given.length !== expected.length || !timingSafeEqual(given, expected)) return new Response(null, { status: 401 });
  try {
    await recordToday();
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error('[growth-projection]', error instanceof Error ? error.message : 'The day was not recorded');
    return new Response(null, { status: 503 });
  }
}
