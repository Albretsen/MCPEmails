import { NextRequest, NextResponse } from 'next/server';
import { managedStagingReady } from '@/lib/env/app-env';
import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { begin, browserSecret, consentCookie, exchange, origin, random, sameSession, validRandom, verify } from '@/lib/mobile/consent';
import { readBody } from '../settings/handler';

const headers = {
  'Cache-Control': 'private, no-store', Vary: 'Authorization, Cookie',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
  'X-MCPEmails-Mobile': 'settings-v1', 'X-Content-Type-Options': 'nosniff',
};
const cookie = { secure: true, sameSite: 'lax', httpOnly: true, path: '/', maxAge: 120 } as const;
function guard(request: NextRequest) {
  if (!managedStagingReady() || request.nextUrl.origin !== origin) throw new MobileError(404);
  if (['iframe', 'frame', 'embed', 'object'].includes(request.headers.get('sec-fetch-dest') ?? '')) throw new MobileError(403);
}

// A deep link alone proves nothing. The OS auth session must return with
// the original first-party browser cookie AND the app's freshly enrolled nonce.
export async function GET(request: NextRequest) {
  const callback = (path: string) => new NextResponse(null, { status: 303,
    headers: { ...headers, Location: 'mcpemails-dev://consent/' + path } });
  try {
    guard(request);
    const query = request.nextUrl.searchParams;
    const nonce = query.get('nonce');
    const { ticket } = verify(query.get('ticket'), 'ticket', browserSecret(request.cookies));
    if (query.size !== 2 || !validRandom(nonce)) throw new MobileError(400);
    const prepared = await exchange(['prepare', ticket, nonce]);
    if (!prepared) throw new MobileError(403);
    const proof = random();
    await exchange(['proof', ticket, nonce, proof], prepared);
    return callback('complete?ticket=' + ticket + '&nonce=' + nonce + '&proof=' + proof);
  } catch (error) {
    if (error instanceof MobileError && error.status === 404) return new Response(null, { status: 404, headers });
    return callback('denied');
  }
}

export async function POST(request: NextRequest) {
  try {
    guard(request);
    if (request.nextUrl.search) throw new MobileError(400);
    const body = await readBody(request, 1024) as Record<string, unknown>;
    if (!body || typeof body !== 'object') throw new MobileError(400);
    if (request.headers.has('authorization')) {
      const ctx = await mobileContext(request);
      if (ctx.fixture || !body.workspaceId || body.workspaceId !== ctx.workspaceId) throw new MobileError(403);
      const { ticket, client } = verify(body.ticket, 'ticket');
      const { nonce, proof, prepare } = body;
      if (!validRandom(nonce) || Object.keys(body).length !== 4) throw new MobileError(400);
      const response = { user: { id: ctx.userId }, workspaceId: ctx.workspaceId, client };
      const binding = { user: ctx.userId, workspace: ctx.workspaceId, session: ctx.sessionId };
      if (prepare === true) {
        await exchange(['prepare', ticket, nonce], binding);
        return Response.json({ ...response, prepared: true }, { headers });
      }
      if (!validRandom(proof)) throw new MobileError(400);
      sameSession(await exchange(['proof', ticket, nonce, proof]), ctx);
      await exchange(['paired', ticket], { ...binding, token: request.headers.get('authorization')!.slice(7) });
      return Response.json({ ...response, paired: true }, { headers });
    }

    if (request.headers.get('origin') !== origin) throw new MobileError(403);
    const previous = browserSecret(request.cookies);
    const secret = random();
    if (body.action === 'start') {
      const reply = NextResponse.json({ ticket: begin(body.intent, secret) }, { headers });
      reply.cookies.set(consentCookie, secret, cookie);
      return reply;
    }
    if (body.action === 'cancel' && previous) {
      if (validRandom(body.review)) await exchange(['form', previous, body.review]);
      const reply = NextResponse.json({}, { headers });
      reply.cookies.set(consentCookie, '', { ...cookie, maxAge: 0 });
      return reply;
    }
    if (body.action !== 'review') throw new MobileError(400);
    const { ticket, digest } = verify(body.ticket, 'ticket', previous);
    const record = await exchange(['paired', ticket]);
    if (!record) throw new MobileError(409);
    await exchange(['view', secret, digest], record);
    const reply = NextResponse.json({ ready: true }, { headers });
    reply.cookies.set(consentCookie, secret, cookie);
    return reply;
  } catch (error) {
    return Response.json({}, { status: error instanceof MobileError ? error.status : 503, headers });
  }
}
