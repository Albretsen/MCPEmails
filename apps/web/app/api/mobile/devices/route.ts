import { deviceAlert } from '@/lib/mobile/device-alert';
import { mobileContext, MobileError } from '@/lib/mobile/auth';
import { registerDevice, pushReady } from '@/lib/mobile/push';
import { readBody } from '../settings/handler';

const headers = { 'x-mcpemails-mobile': 'settings-v1', 'Cache-Control': 'private, no-store', Vary: 'Authorization' };

async function handle(request: Request, remove: boolean) {
  try {
    if (!pushReady()) throw new MobileError(404);
    const ctx = await mobileContext(request);
    const body = await readBody(request, 4096);
    if (!remove && body && typeof body === 'object' && 'action' in body)
      return Response.json(await deviceAlert(ctx, body as Record<string, unknown>), { headers });
    return Response.json(await registerDevice(ctx, body, remove), { headers });
  } catch (error) {
    return Response.json({ error: 'Mobile request unavailable' }, {
      headers, status: error instanceof MobileError ? error.status : 503,
    });
  }
}

export const POST = (request: Request) => handle(request, false);
export const DELETE = (request: Request) => handle(request, true);
