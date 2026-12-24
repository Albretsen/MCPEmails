import { clearBrowser, recovery } from './recovery.ts';
import { markerCookie, sealMarker } from '@/lib/mobile/assistant-attempt';
import { openingPage, stylePolicy } from './opening.ts';
import { NextResponse, type NextRequest } from 'next/server';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { directStagingReady } from '@/lib/deploy/direct-staging';
import { managedMobileReady, mobileOrigin, mobileScheme } from '@/lib/mobile/deployment';
import { admit, mobileContext, MobileError, type MobileContext } from '@/lib/mobile/auth';
import { workspaceHeader } from '@/lib/mobile/workspace';
import { createClient } from '@/lib/supabase/server';
import { canManageInboxes, canManageMailbox } from '@/lib/workspace/roles';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { readBody } from '../settings/handler';
import { taskCookie } from '@/lib/mobile/task-tab.mjs';
import { browserCookie, pairCookie, targets, unseal, seal, type Bridge } from '@/lib/mobile/browser';
import { createServiceRoleClient } from '@/lib/supabase/service';

const headers = {
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", 'X-Frame-Options': 'DENY',
  'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
  'X-MCPEmails-Mobile': 'settings-v1', 'X-Robots-Tag': 'noindex',
};
// How long an unopened link stays valid.
const lifetime = 5 * 60_000;
// Connecting a mailbox means finding or creating an app password on another
// site, which takes longer than opening a link. These two can only add a
// mailbox, so they get a longer browser session. Wider targets do not. It still ends with the app's own access token,
// and every request rechecks the session, workspace and target path.
const mailboxLifetime = 30 * 60_000;
const mailboxTargets = new Set<keyof typeof targets>(['inbox', 'microsoft']);
const handoffPath = '/api/mobile/handoff';
const challengePath = handoffPath + '/challenge/';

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

// Bind the selected subtask without adding personal identifiers to a launch URL.
// A plain dashboard launch retains the original v1 context and ticket shape.
function scoped(prefix: string, detail: { mailboxId?: string; assistantClient?: string }) {
  if (detail.mailboxId) return prefix + ':repair:' + detail.mailboxId;
  if (detail.assistantClient) return prefix + ':client:' + detail.assistantClient;
  return prefix;
}

function taskPath(target: keyof typeof targets, detail?: Pick<Bridge, 'assistantClient' | 'mailboxId'>) {
  if (target === 'mailbox' && detail?.mailboxId)
    return targets.mailbox + '&repair=' + encodeURIComponent(detail.mailboxId);
  if (target === 'assistant' && detail?.assistantClient)
    return targets.assistant + '?client=' + encodeURIComponent(detail.assistantClient);
  return targets[target];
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

// The launch ticket identifies an authenticated request, never a grant.
// Verify it before doing any waiting or database work for a browser.
function ticket(context: string) {
  return context + '.' + fingerprint('safari-launch-v1', context, '');
}
function verifyTicket(value: unknown) {
  if (!managedMobileReady() || typeof value !== 'string' ||
      !/^[a-zA-Z]+\.\d{13}\.[\w-]{22}\.[\w-]{43}\.[\w-]{43}$/.test(value)) throw new MobileError(400);
  const context = value.slice(0, -44);
  const [target, deadline] = context.split('.');
  const age = Date.now() + lifetime - Number(deadline);
  if (!destination(target) || age < -5000 || age > 60000 ||
      !timingSafeEqual(Buffer.from(value), Buffer.from(ticket(context)))) throw new MobileError(403);
  return context;
}

async function canRepair(account: MobileContext, id: string) {
  if (!account.inboxIds.includes(id) || !canManageInboxes(account.role)) return false;
  const { data, error } = await account.db.from('inboxes').select('owner_user_id,visibility')
    .eq('id', id).eq('workspace_id', account.workspaceId)
    .is('deleted_at', null).is('parked_at', null).maybeSingle();
  return !error && canManageMailbox(account.role, data, account.userId);
}

export async function POST(request: Request) {
  try {
    if (new URL(request.url).search === '?recover=1') return await clearBrowser(request);
    const ctx = await mobileContext(request);
    if (ctx.fixture) throw new MobileError(403);
    const body = await readBody(request, 512) as Record<string, unknown>;
    if (!body || !destination(body.target) ||
        !Object.hasOwn(body, 'workspaceId') || Object.keys(body).some(k => !['workspaceId','target','proof','safari','launch','mailboxId','assistantClient'].includes(k))) throw new MobileError(400);
    if (body.workspaceId !== null && body.workspaceId !== ctx.workspaceId) throw new MobileError(409);
    const detail: Pick<Bridge, 'assistantClient' | 'mailboxId'> = {};
    if (body.mailboxId !== undefined) {
      if (body.target !== 'mailbox' || body.workspaceId !== ctx.workspaceId || typeof body.mailboxId !== 'string' ||
          !await canRepair(ctx, body.mailboxId)) throw new MobileError(403);
      detail.mailboxId = body.mailboxId;
    }
    if (body.assistantClient !== undefined) {
      if (body.target !== 'assistant' || typeof body.assistantClient !== 'string' ||
          !['claude', 'chatgpt', 'chatgpt_existing', 'muse'].includes(body.assistantClient)) throw new MobileError(400);
      detail.assistantClient = body.assistantClient;
    }
    const setup = body.target === 'assistant' || body.target === 'inbox';
    if (setup && (!managedMobileReady() || body.workspaceId !== ctx.workspaceId ||
        (!body.proof && body.safari !== true) || (body.target === 'inbox' && !canManageInboxes(ctx.role))))
      throw new MobileError(403);
    if (body.target === 'microsoft' && (!managedMobileReady() || body.workspaceId !== ctx.workspaceId || !canManageInboxes(ctx.role) ||
        !body.proof || body.safari !== undefined || body.launch !== undefined)) throw new MobileError(403);
    const prefix = [body.target, Date.now() + lifetime, randomBytes(16).toString('base64url')].join('.');
    let context = prefix + '.' + fingerprint(scoped(prefix, detail), ctx.userId, ctx.workspaceId);
    if (body.safari !== undefined) {
      if (body.safari !== true || !managedMobileReady() || body.launch !== undefined || body.proof !== undefined ||
          !body.workspaceId) throw new MobileError(400);
      return Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, context, paired: false,
        launch: ticket(context) }, { headers });
    }
    if (body.launch !== undefined) {
      context = verifyTicket(body.launch);
      const signedPrefix = context.slice(0, -44);
      if (!body.proof || !context.startsWith(body.target + '.') ||
          !timingSafeEqual(Buffer.from(context.slice(-43)), Buffer.from(fingerprint(scoped(signedPrefix, detail), ctx.userId, ctx.workspaceId))))
        throw new MobileError(403);
    }
    let paired = false;
    if (body.proof !== undefined) {
      if (typeof body.proof !== 'string' || !/^[\w-]{43}$/.test(body.proof) || !body.workspaceId)
        throw new MobileError(400);
      if (managedMobileReady()) {
        // mobileContext already authenticated this exact bearer and checked revocation.
        const token = request.headers.get('authorization')!.slice(7);
        const exp = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp;
        const expires = Math.min(Date.now() + (mailboxTargets.has(body.target) ? mailboxLifetime : lifetime), exp * 1000);
        if (Number.isSafeInteger(expires) && expires > Date.now() + 120000) {
          const bridge: Bridge = { ...detail, target: body.target, user: ctx.userId, workspace: ctx.workspaceId,
            session: ctx.sessionId, token, expires };
          const key = grantKey(body.launch ? 'safari.' + context : context, body.proof);
          paired = await grant(key, seal(bridge, 'exchange')) === 'ok';
        }
      }
    }
    if ((body.launch || setup || body.target === 'microsoft') && !paired) throw new MobileError(409);
    const attempt = setup && paired ? fingerprint('attempt:' + context, ctx.userId, ctx.workspaceId) : undefined;
    return Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, context, paired, attempt }, { headers });
  } catch (error) {
    return Response.json({}, { headers, status: error instanceof MobileError ? error.status : 503 });
  }
}

function redirect(path: string) {
  return new NextResponse(null, { status: 303, headers: { ...headers, Location: mobileOrigin() + path } });
}

export async function GET(request: NextRequest) {
  if (!directStagingReady() && !managedMobileReady()) return new Response(null, { status: 404, headers });
  if (managedMobileReady() && request.nextUrl.origin !== mobileOrigin()) return new Response(null, { status: 404, headers });
  let failedTask: keyof typeof targets | undefined;
  let retry = '';
  const refused = () => failedTask && managedMobileReady()
    ? recovery(request, failedTask, retry) : redirect('/auth/error?reason=mobile_context');
  try {
    if (['iframe', 'frame', 'object', 'embed'].includes(request.headers.get('sec-fetch-dest') ?? '')) return refused();
    const { pathname, searchParams: params } = new URL(request.url);
    // Safari omits the query in its delegate callback. The path contains
    // only public comparisons. Neither the cookie nor the grant leaves HTTPS.
    if (pathname.startsWith(challengePath)) {
      if (params.size) return refused();
      params.set('challenge', pathname.slice(challengePath.length));
    } else if (pathname !== handoffPath || params.has('challenge')) return refused();
    if (params.size !== 1) return refused();
    // The proxy sends an app task here once its browser session has ended.
    // It carries no authority and only explains how to start again.
    const ended = params.get('ended');
    if (ended !== null) {
      if (ended === 'inbox' || ended === 'assistant') failedTask = ended;
      return refused();
    }
    const state = params.get('pair');
    if (state && /^[\w-]{43}$/.test(state)) {
      // Only the initiating system browser holds the preimage. The callback
      // cannot authenticate anything and is distinct from the OAuth callback.
      const secret = randomBytes(32).toString('base64url');
      const location = mobileScheme() + '://browser/paired?state=' + state + '&proof=' + hash(secret);
      const reply = new NextResponse(null, { status: 303, headers: { ...headers, Location: location } });
      reply.cookies.set(pairCookie, secret, { ...cookie, maxAge: 90 });
      return reply;
    }
    let context = params.get('context') ?? '';
    const hint = (params.get('wait') ?? context).split('.');
    if (destination(hint[0]) && /^[\w-]{22}$/.test(hint[2] ?? '')) {
      failedTask = hint[0];
      retry = hint[2];
    }
    let approved: string | null = null;
    if (params.has('launch') || params.has('challenge') || params.has('wait')) {
      const launch = params.get('launch') ?? params.get('challenge')?.slice(0, -44) ?? params.get('wait');
      context = verifyTicket(launch);
      const secret = params.has('launch') ? randomBytes(32).toString('base64url') : request.cookies.get(pairCookie)?.value;
      if (!secret || !/^[\w-]{43}$/.test(secret)) return refused();
      const proof = hash('safari.' + secret + ':' + context);
      if (params.has('launch')) {
        const reply = redirect(challengePath + launch + '.' + proof);
        reply.cookies.set(pairCookie, secret, { ...cookie, maxAge: 60 });
        return reply;
      }
      if (params.has('challenge')) {
        if (params.get('challenge') !== launch + '.' + proof) return refused();
        // Complete the initial navigation so Safari can notify its delegate
        // before waiting for app approval. No page scripts, analytics or embeds.
        return new Response(openingPage(launch!), { headers: {
          ...headers,
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': headers['Content-Security-Policy'] + '; ' + stylePolicy,
        } });
      }
      const key = grantKey('safari.' + context, proof);
      const deadline = Date.now() + 14000;
      for (const delay of [0, 250, 500, 750, 1000, 1500, 2000, 2500, 3000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (request.signal.aborted || Date.now() > deadline) return refused();
        approved = await grant(key, null);
        if (approved) break;
      }
      if (!approved) return refused();
    }
    const [target, expires, salt, digest] = context.split('.');
    if (!destination(target) || !/^[a-zA-Z]+\.\d{13}\.[\w-]{22}\.[\w-]{43}$/.test(context) ||
        Number(expires) <= Date.now() || Number(expires) > Date.now() + lifetime) return refused();
    const setup = target === 'assistant' || target === 'inbox';
    if (setup && !managedMobileReady()) return refused();
    function mark(reply: NextResponse, bridge: Bridge, source: string, web: boolean) {
      if (bridge.target !== 'assistant' && bridge.target !== 'inbox') return;
      const attempt = fingerprint('attempt:' + context, bridge.user, bridge.workspace);
      reply.cookies.set(bridge.target === 'assistant' ? markerCookie : '__Host-mcpe-inbox', sealMarker({ attempt, user: bridge.user, workspace: bridge.workspace,
        session: bridge.session, source, web, safari: params.has('wait'), expires: bridge.expires }),
        { ...cookie, maxAge: Math.floor((bridge.expires - Date.now()) / 1000) });
    }
    const client = await createClient();
    const { data: { user } } = await client.auth.getUser();
    const secret = request.cookies.get(pairCookie)?.value;
    let task: Bridge | undefined;
    const pairingRequired = setup || target === 'microsoft';
    if (approved || ((!user || pairingRequired) && managedMobileReady() && secret && /^[\w-]{43}$/.test(secret))) {
      const value = approved ?? await grant(grantKey(context, hash(secret!)), null);
      if (value) {
        approved = value;
        const bridge = unseal(value, 'exchange');
        const expected = fingerprint(scoped([target, expires, salt].join('.'), bridge), bridge.user, bridge.workspace);
        if (target !== bridge.target || !timingSafeEqual(Buffer.from(digest), Buffer.from(expected))) return refused();
        const check = await mobileContext(new Request(mobileOrigin(), {
          headers: { Authorization: 'Bearer ' + bridge.token, [workspaceHeader]: bridge.workspace },
        }));
        if ((target === 'inbox' && !canManageInboxes(check.role)) || check.fixture || check.userId !== bridge.user || check.workspaceId !== bridge.workspace ||
            check.sessionId !== bridge.session) return refused();
        if (bridge.mailboxId && !await canRepair(check, bridge.mailboxId)) return refused();
        task = bridge;
        // If already signed into the site, continue with the full independent
        // session and workspace checks below. Never overwrite a web login.
        if (!user) {
          if (request.cookies.getAll().some(c => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))) return refused();
          const previous = request.cookies.get(browserCookie)?.value;
          if (previous) {
            const prior = unseal(previous, 'browser');
            // Another workspace of the same person: they switched in the app. The
            // new bridge was just verified live and replaces this cookie. A tab
            // still open for the old one stops itself (task-tab.mjs).
            if (prior.user !== bridge.user) return refused();
          }
          const reply = redirect(taskPath(target, bridge));
          const maxAge = Math.floor((bridge.expires - Date.now()) / 1000);
          const sealed = seal(bridge, 'browser');
          if (maxAge <= 90 || sealed.length > 3800) return refused();
          reply.cookies.set(browserCookie, sealed, { ...cookie, maxAge });
          reply.cookies.set(taskCookie, fingerprint('task-tab', bridge.user, bridge.workspace), { ...cookie, httpOnly: false, maxAge });
          mark(reply, bridge, hash(sealed), false);
          if (target === 'assistant') reply.cookies.set('__Host-mcpe-consent', '', { ...cookie, maxAge: 0 });
          reply.cookies.set(pairCookie, '', { ...cookie, maxAge: 0 });
          return reply;
        }
      }
    }
    if (pairingRequired && !approved) return refused();
    if (!user) {
      const next = '/api/mobile/handoff?context=' + context;
      return redirect('/login?redirect=' + encodeURIComponent(next));
    }
    if (!user.email || !user.email_confirmed_at || user.is_anonymous || admit(user))
      return refused();
    const { data, error } = await client.auth.getClaims();
    const claims = data?.claims;
    if (error || claims?.sub !== user.id || !claims.session_id || claims.role !== 'authenticated') return refused();
    const sessions = await client.rpc('get_current_user_sessions');
    if (sessions.error || !sessions.data?.some(s => s.id === claims.session_id &&
      (!s.not_after || Date.parse(s.not_after) > Date.now()))) return refused();
    const workspace = await resolveActiveWorkspaceId(client, user.id);
    if (!workspace || Number(expires) <= Date.now()) return refused();
    const prefix = [target, expires, salt].join('.');
    const matches = (detail: Pick<Bridge, 'assistantClient' | 'mailboxId'>) =>
      timingSafeEqual(Buffer.from(digest), Buffer.from(fingerprint(scoped(prefix, detail), user.id, workspace)));
    let destinationPath = taskPath(target, task);
    if (!matches(task ?? {})) {
      // External browser launches have no sealed bridge. Resolve a repair
      // only against this verified actor's currently visible mailboxes.
      if (task || target !== 'mailbox') return refused();
      const { reviewerContext } = await import('@/lib/mobile/auth');
      const account = await reviewerContext(user, workspace);
      if (account.fixture || workspace !== account.workspaceId || !canManageInboxes(account.role)) return refused();
      const mailboxId = account.inboxIds.find(id => matches({ mailboxId: id }));
      if (!mailboxId || !await canRepair(account, mailboxId) || Number(expires) <= Date.now()) return refused();
      destinationPath = taskPath(target, { mailboxId });
    }
    const reply = redirect(destinationPath);
    if (approved) {
      mark(reply, unseal(approved, 'exchange'), claims.session_id, true);
      reply.cookies.set(pairCookie, '', { ...cookie, maxAge: 0 });
    }
    return reply;
  } catch {
    return refused();
  }
}
