import { mailboxAddress, outlookTarget } from '@/lib/email-providers/outlook-shared';
import { mobileOrigin, productionMobileReady, productionProject } from './deployment';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { createBearerClient } from '@/lib/supabase/bearer';
import { admittedAccount } from '@/lib/mobile/apple-admission';
import type { NextRequest } from 'next/server';

export const browserCookie = '__Host-mcpe-browser';
export const pairCookie = '__Host-mcpe-pair';
const project = 'wwsstwvvkjfqmuuasecu';
export const targets = {
  inbox: '/onboarding/mobile/inbox', assistant: '/onboarding/mobile/assistant',
  microsoft: '/auth/outlook?from=mobile',
  attention: '/dashboard?view=task', security: '/dashboard/security?view=task', mailbox: '/dashboard/inboxes?view=task',
  keys: '/dashboard/keys?view=task', members: '/dashboard/members?view=task', automations: '/dashboard/automations?view=task', deleteAccount: '/delete-account',
  gmail: '/dashboard/inboxes?provider=gmail&view=task', outlook: '/dashboard/inboxes?provider=outlook&view=task',
  icloud: '/dashboard/inboxes?provider=icloud&view=task', imap: '/dashboard/inboxes?provider=imap&view=task',
} as const;
export type Target = keyof typeof targets;
export type Bridge = {
  mailboxId?: string; assistantClient?: string;
  target: Target; user: string; workspace: string; session: string; token: string; expires: number;
};

export function seal(bridge: Bridge, purpose: 'exchange' | 'browser') {
  return encryptToken(JSON.stringify({ ...bridge, purpose: 'mobile-v1-' + purpose }));
}

export function unseal(raw: string, purpose: 'exchange' | 'browser'): Bridge {
  const bridge = JSON.parse(decryptToken(raw));
  if (bridge.purpose !== 'mobile-v1-' + purpose || !Object.hasOwn(targets, bridge.target) ||
      !Number.isSafeInteger(bridge.expires) || bridge.expires <= Date.now()) throw Error('Expired handoff');
  return bridge;
}

function accepts(target: Target, request: NextRequest) {
  const { pathname: path, searchParams: query } = request.nextUrl;
  // New onboarding grants do not confer dashboard access. OAuth permission
  // review is separately checked and never inherits this cookie as a login.
  if (target === 'assistant') return path === targets.assistant && request.method === 'GET';
  if (target === 'inbox') {
    if (request.method === 'POST') return !query.size && [
      '/api/inboxes/imap', '/api/inboxes/app-password', '/api/inboxes/fastmail-app-password',
    ].includes(path);
    if (request.method !== 'GET') return false;
    if (path === targets.inbox || path === '/api/onboarding/detect') return true;
    if (path === '/auth/outlook') {
      if (query.get('from') !== 'onboarding' || query.get('return_to') !== targets.inbox) return false;
      // Invalid addresses throw and are rejected by applyBrowserGrant.
      return query.size === 2 || (query.size === 3 && query.has('shared') && !!mailboxAddress(query.get('shared')!));
    }
    if (path === '/auth/outlook/admin-consent/link') return !query.size || (query.size === 1 && query.get('shared') === '1');
    if (path !== '/auth/outlook/callback' || query.getAll('state').length !== 1 || query.has('admin_consent')) return false;
    const state = query.get('state')!;
    return /^[\w-]{43}$/.test(state) || (/^shared\.[\w-]{43}\.[\w-]{40,380}$/.test(state) && !!outlookTarget(state));
  }
  if (target === 'mailbox' && request.method === 'GET' && (path === '/api/onboarding/detect' || path === targets.inbox)) return true;
  if (path === targets[target].split('?')[0]) return true;
  switch (target) {
    case 'microsoft': return path === '/auth/outlook/callback';
    // That page also shows which forwards skip approval, and counts the waiting
    // ones before a delete. Both are only read: changing them is the dashboard's.
    case 'automations': return /^\/api\/automations(\/|$)/.test(path) ||
      (request.method === 'GET' && ['/api/no-approval-rules', '/api/approvals'].includes(path));
    case 'keys': return /^\/api\/api-keys(\/|$)/.test(path);
    case 'security': return /^\/api\/security(\/|$)/.test(path);
    case 'deleteAccount': return path === '/api/user/delete-account';
    case 'members': return /^\/api\/workspaces\/(members|invite|invite-resend|invite-cancel)(\/|$)/.test(path);
    case 'attention': return false;
    default: return /^\/(api\/inboxes|auth\/(gmail|outlook|fastmail|zoho|mail-oauth))(\/|$)/.test(path);
  }
}

// Called only after the EU regional middleware guard. Inject an access-only
// session into this internal request. Never set an sb-* cookie on the browser.
// A real browser login always wins, even when its auth cookie is stale.
export async function applyBrowserGrant(request: NextRequest) {
  const raw = request.cookies.get(browserCookie)?.value;
  const production = productionMobileReady();
  const origin = mobileOrigin();
  const sessionName = 'sb-' + (production ? productionProject : project) + '-auth-token';
  if (!production && (process.env.APP_ENV !== 'staging' || process.env.NEXT_PUBLIC_APP_ENV !== 'staging' ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://' + project + '.supabase.co' ||
      process.env.NEXT_PUBLIC_APP_URL !== origin || process.env.EU_DIRECT_STAGING === '1' ||
      process.env.EU_SELF_HOSTED === '1' || !['arn1','cdg1','dub1','fra1'].includes(process.env.VERCEL_REGION ?? ''))) return;
  if (!raw || request.nextUrl.origin !== origin || request.cookies.getAll().some(c => c.name.startsWith(sessionName))) return;
  try {
    const grant = unseal(raw, 'browser');
    const path = request.nextUrl.pathname;
    if (grant.target === 'microsoft') {
      const query = request.nextUrl.searchParams;
      if (request.method !== 'GET' || (path === '/auth/outlook'
        ? query.size !== 1 || query.get('from') !== 'mobile'
        : !/^[\w-]{43}$/.test(query.get('state') ?? '') || query.has('admin_consent'))) return;
    }
    if (request.headers.has('next-action') || !accepts(grant.target, request)) return;
    if (!path.startsWith('/api/') && request.method !== 'GET' && request.method !== 'HEAD') return;
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.headers.get('origin') !== origin) return;
    const client = createBearerClient(grant.token);
    const { data, error } = await client.auth.getUser(grant.token);
    const user = data.user;
    if (error || !user || user.id !== grant.user || user.is_anonymous || !user.email_confirmed_at ||
        user.app_metadata?.fixture || !admittedAccount(user)) return;
    // Use the bearer client's RLS view, never a privileged database client
    // inside middleware. Refuse missing/deleted profiles and workspace drift.
    const [sessions, membership, oldest, profile] = await Promise.all([
      client.rpc('get_current_user_sessions'),
      client.from('workspace_members').select('workspace_id').eq('user_id', grant.user)
        .eq('workspace_id', grant.workspace).maybeSingle(),
      client.from('workspaces').select('id').is('deleted_at', null)
        .order('created_at', { ascending: true }).limit(1).maybeSingle(),
      client.from('users').select('id').eq('id', grant.user).is('deleted_at', null).maybeSingle(),
    ]);
    if (sessions.error || !sessions.data?.some(row => row.id === grant.session &&
        (!row.not_after || Date.parse(row.not_after) > Date.now()))) return;
    if (membership.error || membership.data?.workspace_id !== grant.workspace || oldest.error ||
        oldest.data?.id !== grant.workspace || profile.error || profile.data?.id !== grant.user ||
        grant.expires <= Date.now() + 90000) return;
    const payload = JSON.stringify({ access_token: grant.token, refresh_token: '', expires_at: Math.floor(grant.expires / 1000) });
    request.cookies.delete(browserCookie);
    request.cookies.set(sessionName, 'base64-' + Buffer.from(payload).toString('base64url'));
    request.cookies.set('mcpe_active_ws', grant.workspace);
  } catch {
    // Expired, altered or revoked grants never contribute authentication.
  }
}
