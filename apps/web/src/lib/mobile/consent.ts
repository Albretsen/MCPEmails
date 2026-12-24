// Managed deployments only. This capability is separate from the Settings browser
// bridge. No web session is created. Only a single validated OAuth request and
// its explicit consent form can redeem it. Each RPC read atomically deletes
// the encrypted value, and unclaimed entries expire after 60 seconds.
import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { managedMobileReady, mobileOrigin } from '@/lib/mobile/deployment';
import { assistantReview } from '@/lib/mobile/assistant-review';
import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { workspaceHeader } from '@/lib/mobile/workspace';
import { identifyStepUpLimitedClient } from '@/lib/oauth/consent-presets';
import { createBearerClient } from '@/lib/supabase/bearer';
import { createServiceRoleClient } from '@/lib/supabase/service';

export const consentCookie = '__Host-mcpe-consent';
export const random = () => randomBytes(32).toString('base64url');
export const validRandom = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{43}$/.test(value);
type Cookies = { getAll(): { name: string; value: string }[] };
export function browserSecret(cookies: Cookies) {
  const entries = cookies.getAll();
  if (entries.some(c => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))) throw new MobileError(403);
  const secret = entries.find(c => c.name === consentCookie)?.value.split('.')[0];
  return validRandom(secret) ? secret : null;
}

function consentKey(purpose: string) {
  const key = process.env.ENCRYPTION_KEY;
  if (!managedMobileReady() || !key || !/^[a-f\d]{64}$/i.test(key)) throw new MobileError(404);
  // Keep ticket signatures, request bindings and database identifiers in
  // separate key domains, independent of the encryption key itself.
  return Buffer.from(hkdfSync('sha256', Buffer.from(key, 'hex'), 'mobile-consent-v1', purpose, 32));
}
function mac(purpose: 'cookie' | 'record' | 'resume' | 'form', ...fields: string[]) {
  return createHmac('sha256', consentKey(purpose)).update(JSON.stringify(fields)).digest('base64url');
}
function signatureFor(kind: 'intent' | 'ticket', payload: string) {
  return createHmac('sha256', consentKey(kind)).update(payload).digest('base64url');
}
function equal(a: string, b: string) {
  return validRandom(a) && validRandom(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
function sign(kind: 'intent' | 'ticket', client: string, randomPart: string, requestBinding: string) {
  const raw = [client, Date.now() + 120000, randomPart, requestBinding].join('.');
  return raw + '.' + signatureFor(kind, raw);
}

// Called only after the authorize page has checked the registered redirect,
// resource and PKCE. Require the exact vendor callback, never a client name.
export function offerConsent(params: Record<string, unknown>) {
  if (!managedMobileReady() || !process.env.ENCRYPTION_KEY) return null;
  const { client_id, redirect_uri, state, code_challenge, code_challenge_method, scope = '', resource = '' } = params;
  if (typeof client_id !== 'string' || !client_id || typeof redirect_uri !== 'string' ||
      typeof state !== 'string' || !state || !validRandom(code_challenge) || code_challenge_method !== 'S256' ||
      typeof scope !== 'string' || typeof resource !== 'string' ||
      (resource && resource !== mobileOrigin() + '/api/mcp') ||
      (params.response_type !== undefined && params.response_type !== 'code')) return null;
  const client = /^https:\/\/claude\.(ai|com)\/api\/mcp\/(?:auth_callback|oauth\/callback)$/.test(redirect_uri) ? 'claude'
    : identifyStepUpLimitedClient({ clientId: null, redirectUri: redirect_uri }) === 'chatgpt' &&
      new URL(redirect_uri).href === redirect_uri && !/[?#]/.test(redirect_uri) ? 'chatgpt' : null;
  if (!client) return null;
  // Bind the exact public OAuth request to the signed intent. The signature
  // authenticates the binding. No user password enters this protocol.
  const requestFields = JSON.stringify([client_id, redirect_uri, state, code_challenge, code_challenge_method, scope, resource]);
  const requestBinding = createHmac('sha256', consentKey('oauth')).update(requestFields).digest('base64url');
  return { client, digest: requestBinding, intent: sign('intent', client, random(), requestBinding) };
}

export function verify(value: unknown, kind: 'intent' | 'ticket', secret?: string | null) {
  if (typeof value !== 'string' || !/^(claude|chatgpt)\.\d{13}(\.[\w-]{43}){3}$/.test(value)) throw new MobileError(400);
  const [client, expiry, binding, digest, signature] = value.split('.');
  if (Number(expiry) <= Date.now() || Number(expiry) > Date.now() + 120000 ||
      !equal(signature, signatureFor(kind, value.slice(0, -44))) ||
      (secret !== undefined && (!secret || !equal(binding, mac('cookie', secret))))) throw new MobileError(403);
  return { client, digest, ticket: value };
}

export function begin(intent: unknown, secret: string) {
  const { client, digest } = verify(intent, 'intent');
  return sign('ticket', client, mac('cookie', secret), digest);
}

// Only the original HttpOnly cookie carries the encrypted request. The
// app can reopen a review, but cannot supply its fields or a destination.
export function resumeCode(ticket: string) { return mac('resume', ticket); }
function reviewPath(path: unknown, digest: string) {
  if (typeof path !== 'string' || !path.startsWith('/authorize?') || path.length > 2450) throw new MobileError(400);
  const query = new URLSearchParams(path.slice('/authorize?'.length));
  const fields = Object.fromEntries(query);
  const allowed = ['client_id', 'redirect_uri', 'state', 'scope', 'code_challenge', 'code_challenge_method', 'resource'];
  if (query.size !== Object.keys(fields).length || Object.keys(fields).some(k => !allowed.includes(k)) ||
      offerConsent(fields)?.digest !== digest) throw new MobileError(403);
  return '/authorize?' + query.toString();
}

export function rememberRequest(secret: string, ticket: string, path: unknown) {
  if (path === undefined) return secret; // Original-tab-only clients.
  const { digest } = verify(ticket, 'ticket', secret);
  const canonical = reviewPath(path, digest);
  return secret + '.' + encryptToken(JSON.stringify({ ticket, path: canonical }));
}

export function recoverRequest(cookies: Cookies, code: unknown) {
  const secret = browserSecret(cookies);
  const encrypted = cookies.getAll().find(c => c.name === consentCookie)?.value.split('.')[1];
  if (!secret || !encrypted || !validRandom(code)) throw new MobileError(403);
  const record = JSON.parse(decryptToken(encrypted));
  const { ticket, digest } = verify(record.ticket, 'ticket', secret);
  if (!equal(code, resumeCode(ticket))) throw new MobileError(403);
  return { ticket, digest, path: reviewPath(record.path, digest) };
}

type RecordDB = {
  rpc(name: 'mobile_browser_handoff', args: { p_key: string; p_sealed: string | null }):
    PromiseLike<{ data: string | null; error: unknown }>;
};
type Binding = { user: string; workspace: string; session: string; token?: string; request?: string };
export async function exchange(parts: string[], put?: Binding) {
  // The domain-separated MAC already supplies a 256-bit opaque lookup ID.
  const key = Buffer.from(mac('record', ...parts), 'base64url').toString('hex');
  const db = createServiceRoleClient() as unknown as RecordDB;
  const { data, error } = await db.rpc('mobile_browser_handoff', {
    p_key: key, p_sealed: put ? encryptToken(JSON.stringify({ ...put, key })) : null,
  });
  if (error || (put && data !== 'ok')) throw new MobileError(409);
  if (put || !data) return null;
  const record = JSON.parse(decryptToken(data));
  if (record.key !== key) throw new MobileError(403);
  const { user, workspace, session, token, request } = record;
  return { user, workspace, session, token, request } as Binding;
}

export function sameSession(record: Binding | null, ctx: Awaited<ReturnType<typeof mobileContext>>) {
  if (ctx.fixture || !record || record.user !== ctx.userId || record.workspace !== ctx.workspaceId ||
      record.session !== ctx.sessionId) throw new MobileError(403);
}

async function resume(record: Binding) {
  if (!record.token) throw new MobileError(403);
  const ctx = await mobileContext(new Request(mobileOrigin(), {
    headers: { Authorization: 'Bearer ' + record.token, [workspaceHeader]: record.workspace },
  }));
  sameSession(record, ctx);
  return { db: createBearerClient(record.token), user: { id: ctx.userId, email: ctx.email }, workspace: ctx.workspaceId };
}

// Only an authenticated app can create this record. The RPC deletes it
// atomically and rejects entries older than 60 seconds. This grants no access.
export async function claimLaunch(offer: NonNullable<ReturnType<typeof offerConsent>>, launch: unknown) {
  if (!validRandom(launch)) return false;
  const record = await exchange(['launch', offer.client, launch]);
  if (!record) return false;
  await exchange(['intent', offer.intent], record);
  return true;
}

export async function reviewConsent(cookies: Cookies, digest: string, assistantOnly = false) {
  const assistant = assistantReview(cookies);
  if (assistantOnly && !assistant) return null;
  const secret = assistant?.secret ?? browserSecret(cookies);
  if (!secret) return null;
  const record = assistant?.record ?? await exchange(['view', secret, digest]);
  if (!record) return null;
  const account = await resume(record);
  return { ...account, async form(fields: Record<string, unknown>) {
    const id = random();
    await exchange(['form', secret, id], { ...record, request: formDigest(fields) });
    return id;
  } };
}

// The selected mailbox IDs and tool scope checkboxes remain editable by the
// user. All immutable fields, including identity scopes and CSRF, must come
// from the exact same consent form.
function formDigest(fields: Record<string, unknown>) {
  const keys = ['csrf_token', 'client_id', 'redirect_uri', 'state', 'code_challenge', 'challenge_method', 'resource', 'identity_scopes'];
  return mac('form', JSON.stringify(keys.map(key => fields[key])));
}

export async function submitConsent(cookies: Cookies, body: Record<string, unknown>) {
  const secret = assistantReview(cookies)?.secret ?? browserSecret(cookies);
  if (!secret || !validRandom(body.mobile_review)) throw new MobileError(403);
  const record = await exchange(['form', secret, body.mobile_review]);
  if (!record?.request || !equal(record.request, formDigest(body))) throw new MobileError(403);
  return resume(record);
}
