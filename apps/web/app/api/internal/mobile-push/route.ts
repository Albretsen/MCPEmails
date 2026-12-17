import { createHmac, timingSafeEqual } from 'node:crypto';
import { drain, managedPushReady } from '@/lib/mobile/push';

export const maxDuration = 60;
const response = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });

// The database only wakes a bounded drain. Job IDs, destinations, tokens and
// review content can never be supplied by the caller. Retries lease via SQL.
export async function POST(request: Request) {
  if (!managedPushReady()) return response(404);
  const stamp = request.headers.get('x-mobile-time') ?? '';
  const signature = request.headers.get('x-mobile-signature') ?? '';
  if (!/^\d{10}$/.test(stamp) || Math.abs(Date.now() / 1000 - Number(stamp)) > 60 ||
      !/^[a-f0-9]{64}$/.test(signature)) return response(401);
  const expected = createHmac('sha256', process.env.MOBILE_PUSH_WAKE_SECRET!).update('mobile-push:' + stamp).digest();
  if (!timingSafeEqual(Buffer.from(signature, 'hex'), expected)) return response(401);
  try {
    await drain();
    return response(204);
  } catch {
    return response(503);
  }
}
