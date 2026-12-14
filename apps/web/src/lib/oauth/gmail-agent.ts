// Isolated staging-only agent grant. No mailbox rows, refresh tokens or
// legacy Gmail client fallbacks. All session helpers run on the server.
import {
  createCipheriv, createDecipheriv, createHash, createHmac,
  hkdfSync, randomBytes, timingSafeEqual,
} from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { mayUseThisDeployment } from '@/lib/env/app-env';
import { createClient } from '@/lib/supabase/server';
import { GMAIL_AGENT_SCOPES } from '../gmail-agent/constants.ts';

const ORIGIN = 'https://staging.mcpemails.com';
const START = ORIGIN + '/auth/gmail-agent';
const CALLBACK = START + '/callback';
const DASHBOARD = ORIGIN + '/dashboard/gmail-agent';
const STATE = '__Host-gmail-agent-check';
const SESSION = '__Host-gmail-agent-session';
const STATE_SECONDS = 600;
const SESSION_SECONDS = 900;
const cookie = { secure: true, httpOnly: true, sameSite: 'strict', path: '/' } as const;
// Only the challenge seed has to travel on the cross-site return from Google.
const stateCookie = { ...cookie, sameSite: 'lax' } as const;
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

type Env = Record<string, string | undefined>;
type Config = { clientId: string; secret: string; email: string };
export type GmailAgentOperator = { userId: string; email: string; sessionId: string };
export type GmailAgentSession = { accessToken: string; scope: string; expiresAt: number; csrf: string };
type Dependencies = {
  env?: Env;
  getUser?: typeof currentUser;
  requestGoogle?: typeof fetch;
};

async function currentUser() {
  const { auth } = await createClient();
  const user = await auth.getUser();
  if (user.error || !user.data.user?.email_confirmed_at || !user.data.user.email) return null;
  const { data, error } = await auth.getClaims();
  if (error || !data?.claims.session_id || data.claims.sub !== user.data.user.id) return null;
  return {
    userId: user.data.user.id,
    email: user.data.user.email.toLowerCase(),
    sessionId: data.claims.session_id,
  };
}

function project(client: string | undefined) {
  return client?.match(/^(\d+)-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/)?.[1];
}

function config(request: Request, env: Env): Config | null {
  const clientId = env.GMAIL_AGENT_CLIENT_ID;
  const secret = env.GMAIL_AGENT_CLIENT_SECRET;
  const email = env.GMAIL_AGENT_STAGING_EMAIL?.trim().toLowerCase();
  if (env.APP_ENV !== 'staging' || env.NEXT_PUBLIC_APP_ENV !== 'staging' ||
      env.GMAIL_AGENT_STAGING_ENABLED !== 'true' || env.NEXT_PUBLIC_APP_URL !== ORIGIN ||
      new URL(request.url).origin !== ORIGIN || !email || !mayUseThisDeployment(email, env) ||
      !clientId || !secret || !project(clientId) || project(clientId) !== project(env.GMAIL_CLIENT_ID) ||
      clientId === env.GMAIL_CLIENT_ID || clientId === env.CLOUD_STORAGE_GOOGLE_CLIENT_ID ||
      secret === env.GMAIL_CLIENT_SECRET || secret === env.CLOUD_STORAGE_GOOGLE_CLIENT_SECRET) return null;
  return { clientId, secret, email };
}

function authorized(operator: GmailAgentOperator, cfg: Config, env: Env) {
  return !!operator.userId && !!operator.sessionId && operator.email === cfg.email &&
    (!env.GMAIL_AGENT_STAGING_USER_ID || env.GMAIL_AGENT_STAGING_USER_ID === operator.userId);
}

export async function getGmailAgentOperator(
  request: Request,
  { env = process.env, getUser = currentUser }: Dependencies = {},
): Promise<GmailAgentOperator | null> {
  const cfg = config(request, env);
  if (!cfg) return null;
  try {
    const operator = await getUser();
    return operator && authorized(operator, cfg, env) ? operator : null;
  } catch {
    return null;
  }
}

function binding(cfg: Config, operator: GmailAgentOperator) {
  return JSON.stringify([ORIGIN, cfg.clientId, operator.userId, operator.sessionId, operator.email]);
}

function challenges(seed: string, cfg: Config, operator: GmailAgentOperator) {
  const derive = (purpose: string) => createHmac('sha256', cfg.secret)
    .update(JSON.stringify([purpose, seed, binding(cfg, operator)]))
    .digest('base64url');
  return { state: derive('state'), verifier: derive('pkce') };
}

// Enforce the same exact grant at exchange and cookie read. Previously
// issued broad sessions must reconnect, even with a valid signature.
function matchesGrant(scope: unknown) {
  if (typeof scope !== 'string') return false;
  const granted = new Set(scope.trim().split(/\s+/).map(s =>
    s === 'https://www.googleapis.com/auth/userinfo.email' ? 'email' : s));
  return granted.size === GMAIL_AGENT_SCOPES.length && GMAIL_AGENT_SCOPES.every(s => granted.has(s));
}

function matchesSecret(value: string | null, expected: string) {
  return !!value && /^[\w-]{43}$/.test(value) && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

function sessionKey(cfg: Config) {
  return Buffer.from(hkdfSync('sha256', cfg.secret, cfg.clientId, 'gmail-agent/staging/session/v1', 32));
}

function seal(session: GmailAgentSession, cfg: Config, operator: GmailAgentOperator) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sessionKey(cfg), iv);
  cipher.setAAD(Buffer.from(binding(cfg, operator)));
  const body = Buffer.concat([cipher.update(JSON.stringify(session)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

// Always obtain operator via getGmailAgentOperator on this request. Rechecking
// the Supabase session prevents a later sign-in from reusing the same cookie.
export function readGmailAgentSession(
  request: NextRequest, operator: GmailAgentOperator, env: Env = process.env,
): GmailAgentSession | null {
  const cfg = config(request, env);
  const value = request.cookies.get(SESSION)?.value;
  if (!cfg || !authorized(operator, cfg, env) || !value || !/^[\w-]{40,3800}$/.test(value)) return null;
  try {
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.toString('base64url') !== value) return null;
    const decipher = createDecipheriv('aes-256-gcm', sessionKey(cfg), bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(binding(cfg, operator)));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const session: GmailAgentSession = JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'),
    );
    const now = Date.now();
    if (!Number.isSafeInteger(session.expiresAt) || session.expiresAt <= now ||
        session.expiresAt > now + SESSION_SECONDS * 1000 || !matchesGrant(session.scope) ||
        typeof session.accessToken !== 'string' || !session.accessToken ||
        !/^[\w-]{43}$/.test(session.csrf)) return null;
    return session;
  } catch {
    return null;
  }
}

export function clearGmailAgentSession(response: NextResponse): void {
  response.cookies.set(SESSION, '', { ...cookie, maxAge: 0 });
  response.cookies.set(STATE, '', { ...stateCookie, maxAge: 0 });
}

function sameOriginPost(request: Request) {
  return request.method === 'POST' && new URL(request.url).origin === ORIGIN &&
    request.headers.get('origin') === ORIGIN &&
    (request.headers.get('sec-fetch-site') ?? 'same-origin') === 'same-origin';
}

export function validGmailAgentPost(request: Request, session: GmailAgentSession): boolean {
  return sameOriginPost(request) && session.expiresAt > Date.now() &&
    matchesSecret(request.headers.get('x-gmail-agent-csrf'), session.csrf);
}

export async function gmailAgentCheck(
  request: NextRequest,
  phase: 'start' | 'callback',
  { env = process.env, getUser = currentUser, requestGoogle = fetch }: Dependencies = {},
): Promise<NextResponse> {
  const url = new URL(request.url);
  const start = phase === 'start';
  const cfg = config(request, env);
  if (!cfg || url.pathname !== new URL(start ? START : CALLBACK).pathname ||
      request.method !== (start ? 'POST' : 'GET')) {
    return new NextResponse(null, { status: 404, headers });
  }
  const failure = () => NextResponse.redirect(DASHBOARD + '?error=consent', { status: 303, headers });
  try {
    if (start && (!sameOriginPost(request) ||
        request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded' ||
        (await request.formData()).get('confirm') !== 'gmail-agent-check')) {
      return new NextResponse(null, { status: 403, headers });
    }
    const operator = await getGmailAgentOperator(request, { env, getUser });
    if (!operator) return failure();
    if (start) {
      const seed = Date.now() + '.' + randomBytes(32).toString('base64url');
      const { state, verifier } = challenges(seed, cfg, operator);
      const consent = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      consent.search = new URLSearchParams({
        client_id: cfg.clientId, response_type: 'code', redirect_uri: CALLBACK,
        scope: GMAIL_AGENT_SCOPES.join(' '), access_type: 'online', include_granted_scopes: 'false',
        prompt: 'consent', state, code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      }).toString();
      const response = NextResponse.redirect(consent, { status: 303, headers });
      response.cookies.set(SESSION, '', { ...cookie, maxAge: 0 });
      response.cookies.set(STATE, seed, { ...stateCookie, maxAge: STATE_SECONDS });
      return response;
    }

    const seed = request.cookies.get(STATE)?.value;
    const states = url.searchParams.getAll('state');
    const codes = url.searchParams.getAll('code');
    if (!seed || !/^\d{13}\.[\w-]{43}$/.test(seed) || states.length !== 1) return failure();
    const age = Date.now() - Number(seed.split('.')[0]);
    const { state, verifier } = challenges(seed, cfg, operator);
    if (age < 0 || age >= STATE_SECONDS * 1000 || !matchesSecret(states[0], state)) return failure();

    // Only consume a seed for the current operator's valid state.
    const response = failure();
    response.cookies.set(STATE, '', { ...stateCookie, maxAge: 0 });
    if (url.searchParams.has('error') || codes.length !== 1 || !codes[0]) return response;
    const options = { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000) } as const;
    const exchange = await requestGoogle('https://oauth2.googleapis.com/token', {
      ...options, method: 'POST', body: new URLSearchParams({
        client_id: cfg.clientId, client_secret: cfg.secret, code: codes[0], code_verifier: verifier,
        grant_type: 'authorization_code', redirect_uri: CALLBACK,
      }),
    });
    if (!exchange.ok) return response;
    const token = await exchange.json();
    if (typeof token?.access_token !== 'string' || !token.access_token || token.refresh_token ||
        token.token_type !== 'Bearer' || !matchesGrant(token.scope) ||
        !Number.isSafeInteger(token.expires_in) || token.expires_in < 2) return response;
    const expiresAt = Date.now() + Math.min(SESSION_SECONDS, token.expires_in - 1) * 1000;

    // Check the actual selected account using the granted access token.
    const info = await requestGoogle('https://openidconnect.googleapis.com/v1/userinfo', {
      ...options, headers: { Authorization: 'Bearer ' + token.access_token },
    });
    if (!info.ok) return response;
    const identity = await info.json();
    const maxAge = Math.floor((expiresAt - Date.now()) / 1000);
    if (identity?.email_verified !== true || typeof identity.email !== 'string' ||
        identity.email.toLowerCase() !== operator.email || maxAge <= 0) return response;

    const sealed = seal({
      accessToken: token.access_token, scope: token.scope, expiresAt,
      csrf: randomBytes(32).toString('base64url'),
    }, cfg, operator);
    if (sealed.length > 3800) return response;
    response.headers.set('location', DASHBOARD);
    response.cookies.set(SESSION, sealed, { ...cookie, maxAge });
    return response;
  } catch {
    // Never forward provider errors, parameters or exceptions to the browser.
    return failure();
  }
}
