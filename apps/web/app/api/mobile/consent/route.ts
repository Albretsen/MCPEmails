import { assistantReview } from '@/lib/mobile/assistant-review';
import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { managedMobileReady, mobileOrigin, mobileScheme } from '@/lib/mobile/deployment';
import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { begin, browserSecret, consentCookie, exchange, random, recoverRequest, rememberRequest, resumeCode, sameSession, validRandom, verify } from '@/lib/mobile/consent';
import { readBody } from '../settings/handler';

const headers = {
  'Cache-Control': 'private, no-store', Vary: 'Authorization, Cookie',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
  'X-MCPEmails-Mobile': 'settings-v1', 'X-Content-Type-Options': 'nosniff',
};
const cookie = { secure: true, sameSite: 'lax', httpOnly: true, path: '/', maxAge: 120 } as const;
function guard(request: NextRequest) {
  if (!managedMobileReady() || request.nextUrl.origin !== mobileOrigin()) throw new MobileError(404);
  if (['iframe', 'frame', 'embed', 'object'].includes(request.headers.get('sec-fetch-dest') ?? '')) throw new MobileError(403);
}

// Both tabs contend for the same atomic redemption. Neither issues a code.
async function present(ticket: string, digest: string, path?: string) {
  const record = await exchange(['paired', ticket]);
  if (!record) throw new MobileError(409);
  const secret = random();
  await exchange(['view', secret, digest], record);
  const reply = path ? NextResponse.redirect(new URL(path, mobileOrigin()), { status: 303, headers })
    : NextResponse.json({ ready: true }, { headers });
  reply.cookies.set(consentCookie, secret, cookie);
  return reply;
}

// A deep link alone proves nothing. The OS auth session must return with
// the original first-party browser cookie AND the app's freshly enrolled nonce.
export async function GET(request: NextRequest) {
  const callback = (path: string) => new NextResponse(null, { status: 303,
    headers: { ...headers, Location: mobileScheme() + '://consent/' + path } });
  try {
    guard(request);
    const query = request.nextUrl.searchParams;
    if (query.has('resume')) {
      if (query.size !== 1 || request.headers.has('purpose') || request.headers.has('sec-purpose')) throw new MobileError(403);
      const { ticket, digest, path } = recoverRequest(request.cookies, query.get('resume'));
      return await present(ticket, digest, path);
    }
    const nonce = query.get('nonce');
    const { ticket } = verify(query.get('ticket'), 'ticket', browserSecret(request.cookies));
    if (query.size !== 2 || !validRandom(nonce)) throw new MobileError(400);
    const prepared = await exchange(['prepare', ticket, nonce]);
    if (!prepared) throw new MobileError(403);
    const proof = random();
    if (request.cookies.get(consentCookie)?.value.includes('.')) {
      // Only offer the app a fallback when this browser can recover the request.
      recoverRequest(request.cookies, resumeCode(ticket));
      prepared.request = resumeCode(ticket);
    }
    await exchange(['proof', ticket, nonce, proof], prepared);
    return callback('complete?ticket=' + ticket + '&nonce=' + nonce + '&proof=' + proof);
  } catch (error) {
    if (error instanceof MobileError && error.status === 404) return new Response(null, { status: 404, headers });
    if (request.nextUrl.searchParams.has('resume')) {
      const style = `body{font:17px/1.45 system-ui,sans-serif;margin:0;min-height:100svh;display:grid;place-items:center;color:#0b2445;background:linear-gradient(#c1e6ff,#fff 45%)}
main{max-width:24rem;padding:1.5rem}h1{font-size:1.6rem;line-height:1.2;letter-spacing:-.03em}
@media(prefers-color-scheme:dark){body{background:linear-gradient(#19365c,#0b1020 45%);color:#eff5ff}}`;
      const hash = createHash('sha256').update(style).digest('base64');
      return new Response(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MCPEmails</title><style>${style}</style><main><h1>Return to your original tab</h1>
<p>Open the tab where you started connecting MCPEmails. If the request expired, start again in your assistant.</p></main></html>`,
        { status: 403, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': headers['Content-Security-Policy'] + "; style-src 'sha256-" + hash + "'" } });
    }
    return callback('denied');
  }
}

export async function POST(request: NextRequest) {
  try {
    guard(request);
    if (request.nextUrl.search) throw new MobileError(400);
    const body = await readBody(request, request.headers.has('authorization') ? 1024 : 3072) as Record<string, unknown>;
    if (!body || typeof body !== 'object') throw new MobileError(400);
    if (request.headers.has('authorization')) {
      const ctx = await mobileContext(request);
      if (ctx.fixture || !body.workspaceId || body.workspaceId !== ctx.workspaceId) throw new MobileError(403);
      if (body.action === 'launch' && (body.client === 'claude' || body.client === 'chatgpt')) {
        const launch = random();
        await exchange(['launch', body.client, launch], { user: ctx.userId, workspace: ctx.workspaceId, session: ctx.sessionId });
        return Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, launch }, { headers });
      }
      const { ticket, client } = verify(body.ticket, 'ticket');
      const { nonce, proof, prepare } = body;
      if (!validRandom(nonce) || Object.keys(body).length !== 4) throw new MobileError(400);
      const response = { user: { id: ctx.userId }, workspaceId: ctx.workspaceId, client };
      const binding = { user: ctx.userId, workspace: ctx.workspaceId, session: ctx.sessionId };
      if (prepare === true) {
        sameSession(await exchange(['started', ticket]), ctx);
        await exchange(['prepare', ticket, nonce], binding);
        return Response.json({ ...response, prepared: true }, { headers });
      }
      if (!validRandom(proof)) throw new MobileError(400);
      const verified = await exchange(['proof', ticket, nonce, proof]);
      sameSession(verified, ctx);
      await exchange(['paired', ticket], { ...binding, token: request.headers.get('authorization')!.slice(7) });
      return Response.json({ ...response, paired: true, resume: verified?.request }, { headers });
    }

    if (request.headers.get('origin') !== mobileOrigin()) throw new MobileError(403);
    const previous = browserSecret(request.cookies);
    if (body.action === 'start') {
      const secret = random();
      const ticket = begin(body.intent, secret);
      const remembered = rememberRequest(secret, ticket, body.path);
      const launch = await exchange(['intent', body.intent as string]);
      if (!launch) throw new MobileError(403);
      await exchange(['started', ticket], launch);
      const reply = NextResponse.json({ ticket }, { headers });
      reply.cookies.set(consentCookie, remembered, cookie);
      return reply;
    }
    if (body.action === 'cancel') {
      const key = assistantReview(request.cookies)?.secret ?? previous;
      if (!key || !validRandom(body.review)) throw new MobileError(403);
      await exchange(['form', key, body.review]);
      const reply = NextResponse.json({}, { headers });
      reply.cookies.set(consentCookie, '', { ...cookie, maxAge: 0 });
      return reply;
    }
    if (body.action !== 'review') throw new MobileError(400);
    const { ticket, digest } = verify(body.ticket, 'ticket', previous);
    return await present(ticket, digest);
  } catch (error) {
    return Response.json({}, { status: error instanceof MobileError ? error.status : 503, headers });
  }
}
