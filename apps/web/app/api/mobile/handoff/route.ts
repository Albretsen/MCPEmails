import { NextResponse, type NextRequest } from 'next/server';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { DIRECT_ORIGIN, directStagingReady } from '@/lib/deploy/direct-staging';
import { managedStagingReady } from '@/lib/env/app-env';
import { admit, mobileContext, MobileError } from '@/lib/mobile/auth';
import { createClient } from '@/lib/supabase/server';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { readBody } from '../settings/handler';
import { browserCookie, pairCookie, targets, unseal, seal, type Bridge } from '@/lib/mobile/browser';
import { createServiceRoleClient } from '@/lib/supabase/service';

const headers = {
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", 'X-Frame-Options': 'DENY',
  'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
  'X-MCPEmails-Mobile': 'settings-v1', 'X-Robots-Tag': 'noindex',
};
const lifetime = 5 * 60_000;

function destination(key: unknown): key is keyof typeof targets {
  return typeof key === 'string' && Object.hasOwn(targets, key);
}

// A randomized comparison value, never a login grant. A valid browser session
// or a matching single-use pairing cookie is still required. No token, email or workspace ID in the URL.
function fingerprint(prefix: string, user: string, workspace: string) {
  const key = process.env.ENCRYPTION_KEY;
  if (!key || !/^[\da-f]{64}$/i.test(key)) throw new MobileError(503);
  const domainKey = createHmac('sha256', Buffer.from(key, 'hex')).update('mobile-browser-context-v1').digest();
  return createHmac('sha256', domainKey).update(JSON.stringify([
    process.env.NEXT_PUBLIC_SUPABASE_URL, prefix, user, workspace,
  ])).digest('base64url');
}

const cookie = { secure: true, httpOnly: true, sameSite: 'lax', path: '/' } as const;
const hash = (raw: string) => createHash('sha256').update(raw).digest('base64url');
function grantKey(context: string, proof: string) {
  return createHash('sha256').update(context + ':' + proof).digest('hex');
}
type GrantDB = {
  rpc(name: 'mobile_browser_handoff', args: { p_key: string; p_sealed: string | null }):
    PromiseLike<{ data: string | null; error: unknown }>;
};
async function grant(key: string, value: string | null) {
  const db = createServiceRoleClient() as unknown as GrantDB;
  const result = await db.rpc('mobile_browser_handoff', { p_key: key, p_sealed: value });
  if (result.error) throw new MobileError(503);
  return result.data;
}

export async function POST(request: Request) {
  try {
    const ctx = await mobileContext(request);
    if (ctx.fixture) throw new MobileError(403);
    const body = await readBody(request, 512) as Record<string, unknown>;
    if (!body || !destination(body.target) ||
        !Object.hasOwn(body, 'workspaceId') || Object.keys(body).some(k => !['workspaceId','target','proof'].includes(k))) throw new MobileError(400);
    if (body.workspaceId !== null && body.workspaceId !== ctx.workspaceId) throw new MobileError(409);
    const prefix = [body.target, Date.now() + lifetime, randomBytes(16).toString('base64url')].join('.');
    const context = prefix + '.' + fingerprint(prefix, ctx.userId, ctx.workspaceId);
    let paired = false;
    if (body.proof !== undefined) {
      if (typeof body.proof !== 'string' || !/^[\w-]{43}$/.test(body.proof) || !body.workspaceId)
        throw new MobileError(400);
      if (managedStagingReady()) {
        // mobileContext already authenticated this exact bearer and checked revocation.
        const token = request.headers.get('authorization')!.slice(7);
        const exp = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp;
        const expires = Math.min(Date.now() + lifetime, exp * 1000);
        if (Number.isSafeInteger(expires) && expires > Date.now() + 120000) {
          const bridge: Bridge = { target: body.target, user: ctx.userId, workspace: ctx.workspaceId,
            session: ctx.sessionId, token, expires };
          paired = await grant(grantKey(context, body.proof), seal(bridge, 'exchange')) === 'ok';
        }
      }
    }
    return Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, context, paired }, { headers });
  } catch (error) {
    return Response.json({}, { headers, status: error instanceof MobileError ? error.status : 503 });
  }
}

function redirect(path: string) {
  return new NextResponse(null, { status: 303, headers: { ...headers, Location: DIRECT_ORIGIN + path } });
}

export async function GET(request: NextRequest) {
  if (!directStagingReady() && !managedStagingReady()) return new Response(null, { status: 404, headers });
  const refused = () => redirect('/auth/error?reason=mobile_context');
  try {
    if (['iframe', 'frame', 'object', 'embed'].includes(request.headers.get('sec-fetch-dest') ?? '')) return refused();
    const params = new URL(request.url).searchParams;
    if (params.size !== 1) return refused();
    const state = params.get('pair');
    if (state && /^[\w-]{43}$/.test(state)) {
      // Only the initiating system browser holds the preimage. The callback
      // cannot authenticate anything and is distinct from the OAuth callback.
      const secret = randomBytes(32).toString('base64url');
      const location = 'mcpemails-dev://browser/paired?state=' + state + '&proof=' + hash(secret);
      const reply = new NextResponse(null, { status: 303, headers: { ...headers, Location: location } });
      reply.cookies.set(pairCookie, secret, { ...cookie, maxAge: 90 });
      return reply;
    }
    const context = params.get('context') ?? '';
    const [target, expires, salt, digest] = context.split('.');
    if (!destination(target) || !/^[a-zA-Z]+\.\d{13}\.[\w-]{22}\.[\w-]{43}$/.test(context) ||
        Number(expires) <= Date.now() || Number(expires) > Date.now() + lifetime) return refused();
    const client = await createClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) {
      const secret = request.cookies.get(pairCookie)?.value;
      if (managedStagingReady() && secret && /^[\w-]{43}$/.test(secret)) {
        const value = await grant(grantKey(context, hash(secret)), null);
        if (value) {
          const bridge = unseal(value, 'exchange');
          const expected = fingerprint([target, expires, salt].join('.'), bridge.user, bridge.workspace);
          if (target !== bridge.target || !timingSafeEqual(Buffer.from(digest), Buffer.from(expected))) return refused();
          if (request.cookies.getAll().some(c => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))) return refused();
          const previous = request.cookies.get(browserCookie)?.value;
          if (previous) {
            const prior = unseal(previous, 'browser');
            if (prior.user !== bridge.user || prior.workspace !== bridge.workspace) return refused();
          }
          const check = await mobileContext(new Request(DIRECT_ORIGIN, {
            headers: { Authorization: 'Bearer ' + bridge.token },
          }));
          if (check.fixture || check.userId !== bridge.user || check.workspaceId !== bridge.workspace ||
              check.sessionId !== bridge.session) return refused();
          const reply = redirect(targets[target]);
          const maxAge = Math.floor((bridge.expires - Date.now()) / 1000);
          const sealed = seal(bridge, 'browser');
          if (maxAge <= 90 || sealed.length > 3800) return refused();
          reply.cookies.set(browserCookie, sealed, { ...cookie, maxAge });
          reply.cookies.set(pairCookie, '', { ...cookie, maxAge: 0 });
          return reply;
        }
      }
      const next = '/api/mobile/handoff?context=' + context;
      return redirect('/login?redirect=' + encodeURIComponent(next));
    }
    if (!user.email || !user.email_confirmed_at || user.is_anonymous || admit(user.email, user.app_metadata?.fixture))
      return refused();
    const { data, error } = await client.auth.getClaims();
    const claims = data?.claims;
    if (error || claims?.sub !== user.id || !claims.session_id || claims.role !== 'authenticated') return refused();
    const sessions = await client.rpc('get_current_user_sessions');
    if (sessions.error || !sessions.data?.some(s => s.id === claims.session_id &&
      (!s.not_after || Date.parse(s.not_after) > Date.now()))) return refused();
    const workspace = await resolveActiveWorkspaceId(client, user.id);
    if (!workspace || Number(expires) <= Date.now()) return refused();
    const expected = fingerprint([target, expires, salt].join('.'), user.id, workspace);
    if (!timingSafeEqual(Buffer.from(digest), Buffer.from(expected))) return refused();
    return redirect(targets[target]);
  } catch {
    return refused();
  }
}
