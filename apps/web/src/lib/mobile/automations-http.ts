import { mobileContext, MobileError, type MobileContext } from './auth';

const headers = { 'x-mcpemails-mobile': 'settings-v1', 'Cache-Control': 'private, no-store', Vary: 'Authorization',
  'X-Content-Type-Options': 'nosniff' };

/** The signed-in reader, then the answer. Never a cookie, never a raw error. */
export async function automationsReply(request: Request, answer: (ctx: MobileContext) => Promise<object>) {
  try {
    const ctx = await mobileContext(request);
    if (request.signal.aborted) throw new MobileError(408);
    return Response.json(await answer(ctx), { headers });
  } catch (error) {
    return Response.json({ error: 'Mobile request unavailable' }, { headers, status: error instanceof MobileError ? error.status : 503 });
  }
}
