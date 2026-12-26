import { managedMobileReady, mobileScheme } from '@/lib/mobile/deployment';
import { beginMailboxOAuth } from '@/lib/stripe/mailbox-oauth';
import { decryptToken } from '@/lib/crypto';
import { mailboxAddress, outlookCredential, outlookState, SHARED_SCOPES } from '@/lib/email-providers/outlook-shared';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { mailboxStart, mailboxNonce } from '@/lib/mobile/mailbox-task';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { OUTLOOK_SCOPES, outlookAuthorizeEndpoint, outlookAuthorizePrompt } from '@/lib/email-providers/outlook-oauth';
import { ONBOARDING_RETURN_COOKIE, ONBOARDING_RETURN_TTL_SECONDS, onboardingReturnCookieValue } from '@/lib/onboarding/outlook-return';

/**
 * GET /auth/outlook
 *
 * Initiates the Outlook (Microsoft) OAuth 2.0 flow. Generates a
 * cryptographically random state nonce, persists it in the `oauth_states`
 * table (expires in an hour), and redirects the user to Microsoft's
 * authorization endpoint.
 *
 * Tenant: OUTLOOK_TENANT_ID, default "common", which accepts both personal
 * Microsoft accounts (Outlook.com, Hotmail.com) and work/school accounts
 * (Microsoft 365). The Azure AD app registration must set "Supported account
 * types" to match. The token and refresh endpoints use the same authority.
 *
 * Scopes requested:
 *   - Mail.ReadWrite   : list/read messages AND mutate them (mark read, flag,
 *                        move, archive, copy, delete, drafts, folders) via Graph
 *   - Mail.Send        : send messages via Microsoft Graph
 *   - offline_access   : causes Microsoft to issue a refresh token
 *   - openid           : required for OIDC; provides id_token with user info
 *   - profile          : adds display name to id_token
 *   - email            : ensures the email claim is present in id_token
 *
 * Optional query param:
 *   ?inbox=<uuid>  → Reconnect flow. If the id resolves to an inbox in the
 *                    user's active workspace, its email address is passed to
 *                    Microsoft as `login_hint` so the account chooser
 *                    pre-selects the correct account. Used by the deep link the
 *                    MCP server surfaces to agents when an inbox's token fails.
 *
 * References:
 *   https://learn.microsoft.com/en-us/azure/active-directory/develop/v2-oauth2-auth-code-flow
 *   Documents/Architecture/email-provider-oauth-flows.md §3
 */

// IMPORTANT: Existing Outlook inboxes connected before the scope widening must
// RECONNECT (re-consent) to receive Mail.ReadWrite: a silent token refresh will
// NOT grant it. The reconnect path sets `prompt=consent` so reconnection
// re-prompts for the new scope. A first connect deliberately does not.
//
// The scope list and both of those decisions live in `outlook-oauth.ts` so they
// can be unit tested; do not re-declare them here.

export async function GET(request: Request): Promise<NextResponse> {
  const response = mailboxStart(request, await startOutlook(request));
  if (new URL(request.url).searchParams.get('from') !== 'mobile' || !managedMobileReady()) return response;
  // Only provider consent leaves the app. A denied start or paid mailbox
  // confirmation must never fall through to the dashboard or alter billing.
  const location = response.headers.get('location');
  const state = location && new URL(location).searchParams.get('state');
  if (!location?.startsWith(outlookAuthorizeEndpoint() + '?') || !state || !/^[\w-]{43}$/.test(state))
    return NextResponse.redirect(mobileScheme() + '://browser/complete', 303);
  response.cookies.set('__Host-mcpe-outlook', state, {
    path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: ONBOARDING_RETURN_TTL_SECONDS,
  });
  return response;
}

async function startOutlook(request: Request): Promise<NextResponse> {
  const supabase = await createClient();

  // Verify the user is authenticated before starting the OAuth flow.
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.redirect(
      `${process.env.NEXT_PUBLIC_APP_URL}/login?next=/dashboard`
    );
  }

  // Resolve the active workspace for this user (cookie-aware, multi-workspace safe).
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);

  if (!workspaceId) {
    return NextResponse.redirect(
      `${process.env.NEXT_PUBLIC_APP_URL}/dashboard?error=no_workspace`
    );
  }

  // Note: the plan inbox cap is enforced in the callback, where the email
  // address is known. That lets reconnecting an existing inbox proceed even
  // at the cap while still blocking brand-new connections.

  const query = new URL(request.url).searchParams;
  const inboxId = query.get('inbox');
  let loginHint: string | null = null;
  let shared: string | undefined;
  try {
    if (inboxId) {
      const { data: inbox } = await supabase.from('inboxes')
        .select('email_address')
        .eq('id', inboxId).eq('workspace_id', workspaceId)
        .eq('provider', 'outlook').maybeSingle();
      if (!inbox || query.has('shared')) throw new Error('Invalid reconnect');
      // First check visibility with RLS. Only the service role may read
      // encrypted columns. Never disclose the delegate to another member.
      const { data: stored } = await createServiceRoleClient().from('inboxes')
        .select('oauth_refresh_token').eq('id', inboxId).eq('workspace_id', workspaceId)
        .eq('provider', 'outlook').maybeSingle();
      if (!stored?.oauth_refresh_token) throw new Error('Missing Outlook credentials');
      shared = outlookCredential(decryptToken(stored.oauth_refresh_token), inbox.email_address).delegation?.target;
      if (!shared) loginHint = inbox.email_address;
    } else if (query.has('shared')) {
      shared = mailboxAddress(query.get('shared') ?? '');
    }
  } catch {
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/dashboard?error=outlook_shared_access`);
  }

  // Generate a 32-byte cryptographically random state nonce.
  // This ties the callback to this specific authorization request and
  // prevents CSRF attacks on the OAuth callback route.
  const consent = await beginMailboxOAuth(request, createServiceRoleClient(), workspaceId, user.id, 'outlook');
  if (consent.response) return consent.response;
  const state = outlookState(mailboxNonce(request), shared);
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/auth/outlook/callback`;
  const expiresAt = new Date(Date.now() + ONBOARDING_RETURN_TTL_SECONDS * 1000).toISOString();

  // Persist the state nonce. The callback handler looks this up and deletes
  // it immediately (single-use) before processing the authorization code.
  const { error: stateError } = await supabase.from('oauth_states').insert({
    workspace_id: workspaceId,
    user_id: user.id,
    provider: 'outlook',
    state,
    redirect_uri: redirectUri,
    expires_at: expiresAt,
  });

  if (stateError) {
    return NextResponse.redirect(
      `${process.env.NEXT_PUBLIC_APP_URL}/dashboard?error=state_store_failed`
    );
  }
  await recordProductFunnelEvent(createServiceRoleClient(), { workspaceId, stage: 'inbox_connection', outcome: 'started', category: 'outlook', phase: 'authorization', connectionType: inboxId ? 'reconnect' : 'first_connect' });

  // Build the Microsoft authorization URL.
  const params = new URLSearchParams({
    client_id: process.env.OUTLOOK_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: (shared ? SHARED_SCOPES : OUTLOOK_SCOPES).join(' '),
    response_mode: 'query',
    state,
  });

  // A reconnect is exactly the case where we already know which address we are
  // reattaching, which is why the login hint doubles as the reconnect signal.
  const isReconnect = loginHint !== null;

  params.set('prompt', outlookAuthorizePrompt(isReconnect));
  if (loginHint) {
    params.set('login_hint', loginHint);
  }

  const response = consent.redirect(`${outlookAuthorizeEndpoint()}?${params.toString()}`, state);
  // Started on /onboarding: the callback sends the user back there
  // (lib/onboarding/outlook-return.ts). Scoped to /auth/outlook, gone in an hour.
  // With ?return_to=/authorize?… (the inbox step inside OAuth consent) it goes
  // back to that consent screen instead; anything but an /authorize path is
  // ignored.
  const startUrl = new URL(request.url);
  if (startUrl.searchParams.get('from') === 'onboarding') {
    response.cookies.set(ONBOARDING_RETURN_COOKIE, onboardingReturnCookieValue(startUrl.searchParams.get('return_to')), {
      path: '/auth/outlook',
      maxAge: ONBOARDING_RETURN_TTL_SECONDS,
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
    });
  }
  return response;
}

export const POST = GET;
