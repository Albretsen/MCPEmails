import { NextRequest } from 'next/server';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { decryptToken } from '@/lib/crypto';
import { fastmailAuthorizeUrl, fastmailClientId, fastmailPkceVerifier } from '@/lib/email-providers/fastmail-oauth';
import { OUTLOOK_SCOPES, outlookAuthorizeEndpoint, outlookAuthorizePrompt } from '@/lib/email-providers/outlook-oauth';
import { outlookCredential } from '@/lib/email-providers/outlook-shared';
import { zohoAuthorizeUrl, zohoStartDataCenter } from '@/lib/email-providers/zoho-oauth';
import { appUrl, origin } from '@/lib/inbox-host/config';
import { keepReturn, redirectTo, returnPath, takeReturn } from '@/lib/inbox-host/flow';
import { FAILURES, listMailboxes, PROVIDERS, type ProviderSlug } from '@/lib/inbox-host/mailboxes';
import { isInboxState, newState } from '@/lib/inbox-host/provider-state';
import { currentUser, signInUrl } from '@/lib/inbox-host/signin';
import { businessSeatPricingOn } from '@/lib/stripe/business-seats';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';

/**
 * Connecting a mailbox. Microsoft, Fastmail and Zoho only return to the
 * callbacks registered on mcpemails.com, so that is the redirect_uri here too;
 * a redirects() rule sends states of ours on to this host, and the main
 * product's own callback code finishes the work.
 */

const slugOf = (request: NextRequest) =>
  /\/auth\/(\w+)/.exec(new URL(request.url).pathname)![1] as ProviderSlug;

function failed(code: string, slug: ProviderSlug, next: string, workspace?: string): Response {
  return redirectTo(`/connect?${new URLSearchParams({
    failed: code, provider: slug, ...(next !== '/connect' && { next }), ...(workspace && { workspace }),
  })}`);
}

export async function start(request: NextRequest): Promise<Response> {
  // A link on another site must not begin a connect the person did not ask for.
  if (request.headers.get('sec-fetch-site') === 'cross-site') return redirectTo('/connect');
  const slug = slugOf(request);
  const query = new URL(request.url).searchParams;
  const next = returnPath(query.get('next'));
  const user = await currentUser();
  if (!user) return redirectTo(signInUrl(next));
  if (!PROVIDERS[slug].on()) return failed('unavailable', slug, next);

  const { workspaces } = await listMailboxes(user.id);
  const again = query.get('mailbox');
  const mailbox = workspaces.flatMap(({ mailboxes }) => mailboxes).find(({ id }) => id === again);
  if (again && !mailbox) return failed('insufficient_role', slug, next);
  // The consent page puts the workspace it shows in its own address.
  const wanted = query.get('workspace') ?? new URL(next, origin()).searchParams.get('workspace');
  const workspace = mailbox
    ? workspaces.find(({ mailboxes }) => mailboxes.includes(mailbox))
    : workspaces.find(({ id, canConnect }) => (wanted ? id === wanted : canConnect));
  if (!workspace?.canConnect) return failed('insufficient_role', slug, next);

  const service = createServiceRoleClient();
  if (await changesBill(service, workspace.id, user.id)) return failed('changes_bill', slug, next);
  if (mailbox && slug === 'outlook' && await isDelegated(service, mailbox.id, mailbox.address).catch(() => true)) {
    return failed('outlook_shared_access', slug, next);
  }

  const state = newState(query.get('switch') === '1');
  const redirectUri = `${appUrl()}/auth/${slug}/callback`;
  const { error } = await (await createClient()).from('oauth_states').insert({
    workspace_id: workspace.id, user_id: user.id, provider: slug, state, redirect_uri: redirectUri,
    // As the main product: Microsoft's own steps can take a while.
    expires_at: new Date(Date.now() + (slug === 'outlook' ? 60 : 10) * 60_000).toISOString(),
  });
  if (error) return failed('oauth_error', slug, next);
  await recordProductFunnelEvent(service, {
    workspaceId: workspace.id, stage: 'inbox_connection', outcome: 'started', category: slug, phase: 'authorization',
    connectionType: mailbox ? 'reconnect' : 'first_connect',
  });
  await keepReturn('inbox_connect_return', next);
  return redirectTo(providerUrl(slug, state, redirectUri, request, mailbox?.address));
}

function providerUrl(slug: ProviderSlug, state: string, redirectUri: string, request: NextRequest, hint?: string): string {
  if (slug === 'fastmail') {
    return fastmailAuthorizeUrl({ clientId: fastmailClientId()!, redirectUri, state, verifier: fastmailPkceVerifier(state) });
  }
  if (slug === 'zoho') {
    return zohoAuthorizeUrl({
      clientId: process.env.ZOHO_CLIENT_ID!.trim(), redirectUri, state,
      dataCenter: zohoStartDataCenter(null, countryFromHeaders(request.headers)),
    });
  }
  return `${outlookAuthorizeEndpoint()}?${new URLSearchParams({
    client_id: process.env.OUTLOOK_CLIENT_ID!, redirect_uri: redirectUri, response_type: 'code',
    scope: OUTLOOK_SCOPES.join(' '), response_mode: 'query', state,
    prompt: outlookAuthorizePrompt(!!hint), ...(hint && { login_hint: hint }),
  })}`;
}

type Service = ReturnType<typeof createServiceRoleClient>;

/**
 * On a plan billed per person, a member's first mailbox adds them to the
 * owner's bill at once (business-seats.ts). Nothing on this host may do that.
 */
async function changesBill(service: Service, workspaceId: string, userId: string): Promise<boolean> {
  if (!await businessSeatPricingOn({ db: service })) return false;
  const { data } = await service.from('workspaces').select('owner_id, plan').eq('id', workspaceId).maybeSingle();
  if (data?.plan !== 'pro' || data.owner_id === userId) return false;
  const { count } = await service.from('inboxes').select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId).eq('owner_user_id', userId).is('deleted_at', null);
  return !count;
}

/** A shared Microsoft mailbox is reached through someone's own account, so signing in to it would connect that account instead. */
async function isDelegated(service: Service, id: string, address: string): Promise<boolean> {
  const { data } = await service.from('inboxes').select('oauth_refresh_token').eq('id', id).maybeSingle();
  return !!data?.oauth_refresh_token && !!outlookCredential(decryptToken(data.oauth_refresh_token), address).delegation;
}

const CALLBACKS = {
  outlook: () => import('../../../app/auth/outlook/callback/route.ts'),
  fastmail: () => import('../../../app/auth/fastmail/callback/route.ts'),
  zoho: () => import('../../../app/auth/zoho/callback/route.ts'),
};
/** What a mailbox sign-in returns. Anything else would reach another flow in the same handler. */
const PASSED_ON = ['code', 'state', 'error', 'error_description', 'accounts-server', 'location'];

export async function callback(request: NextRequest): Promise<Response> {
  const slug = slugOf(request);
  const query = new URL(request.url).searchParams;
  const next = await takeReturn('inbox_connect_return');
  const state = query.get('state');
  if (!state || !isInboxState(state)) return failed('invalid_state', slug, next);
  // Read now, because the handler deletes the row.
  const { data: started } = await (await createClient()).from('oauth_states').select('workspace_id').eq('state', state).maybeSingle();

  // No cookies either: the ones the handler reads itself belong to flows of
  // the main site. The session comes from the real request.
  const sent = new URLSearchParams([...query].filter(([name]) => PASSED_ON.includes(name)));
  let answer: Response | null = null;
  try {
    answer = await (await CALLBACKS[slug]()).GET(new NextRequest(`${origin()}/auth/${slug}/callback?${sent}`));
  } catch (error) {
    console.error('[inbox-connect] callback failed:', error instanceof Error ? error.message : String(error));
  }
  const code = failureOf(answer?.headers.get('location'), slug);
  if (code) return failed(code, slug, next, started?.workspace_id);
  return redirectTo(next === '/connect' ? '/connect?connected=1' : next);
}

/** The callback answers with a main-site address. Only what it means is used: null is a connected mailbox. */
export function failureOf(location: string | null | undefined, slug: ProviderSlug): string | null {
  if (!location || !URL.canParse(location, appUrl())) return 'other';
  const { searchParams } = new URL(location, appUrl());
  const error = searchParams.get('error');
  if (!error && searchParams.get('connected') === slug) return null;
  return error && Object.hasOwn(FAILURES, error) ? error : 'other';
}
