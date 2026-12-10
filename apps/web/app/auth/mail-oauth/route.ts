import { NextResponse } from 'next/server';
import { beginMailboxOAuth } from '@/lib/stripe/mailbox-oauth';
import { mailboxStart, mailboxNonce } from '@/lib/mobile/mailbox-task';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { ONBOARDING_RETURN_COOKIE, ONBOARDING_RETURN_TTL_SECONDS, onboardingReturnCookieValue } from '@/lib/onboarding/outlook-return';
import {
  buildMailOAuthAuthorizeUrl,
  isMailOAuthProvider,
  MAIL_OAUTH_PROVIDERS,
  mailOAuthClientId,
  mailOAuthEnabled,
  mailOAuthRedirectUri,
  mailOAuthScopes,
  pkceChallenge,
  pkceVerifierForState,
} from '@/lib/email-providers/mail-oauth';

/**
 * GET /auth/mail-oauth?provider=yahoo|aol[&inbox=<uuid>][&from=onboarding]
 *
 * Starts "Sign in with Yahoo" (or AOL) for an IMAP mailbox: a single-use state
 * row in oauth_states (10 minutes), PKCE S256 with a verifier derived from the
 * state (lib/email-providers/mail-oauth.ts), then a redirect to the provider.
 * The path is neutral on purpose: it is the redirect URI registered on the
 * Yahoo developer app, and Yahoo refuses its own brand in app fields.
 *
 * An extra paid mailbox is confirmed first (beginMailboxOAuth, which POSTs back
 * here), and ?view=task keeps the mobile connect flow in its own view.
 *
 * Dark until NEXT_PUBLIC_YAHOO_OAUTH_ENABLED is 'true': answers 404 otherwise.
 */
export async function GET(request: Request): Promise<NextResponse> {
  return mailboxStart(request, await start(request));
}

export const POST = GET;

async function start(request: Request): Promise<NextResponse> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  const url = new URL(request.url);
  const provider = url.searchParams.get('provider');
  if (!mailOAuthEnabled() || !isMailOAuthProvider(provider)) {
    return new NextResponse('Not found', { status: 404 });
  }
  const clientId = mailOAuthClientId(provider);
  if (!clientId) {
    return NextResponse.redirect(`${appUrl}/dashboard?error=oauth_error`);
  }

  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.redirect(`${appUrl}/login?next=/dashboard`);
  }
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) {
    return NextResponse.redirect(`${appUrl}/dashboard?error=no_workspace`);
  }

  // Reconnect hint: an inbox of this workspace on this provider's host.
  const inboxId = url.searchParams.get('inbox');
  let loginHint: string | null = null;
  if (inboxId) {
    const { data: inbox } = await supabase
      .from('inboxes')
      .select('email_address')
      .eq('id', inboxId)
      .eq('workspace_id', workspaceId)
      .eq('provider', 'imap')
      .eq('imap_host', MAIL_OAUTH_PROVIDERS[provider].imapHost)
      .maybeSingle();
    loginHint = inbox?.email_address ?? null;
  }

  // 'mail-oauth' is the route segment: it scopes the approval cookie to this
  // callback, and binds the quote to this flow for Yahoo and AOL alike.
  const consent = await beginMailboxOAuth(request, createServiceRoleClient(), workspaceId, user.id, 'mail-oauth');
  if (consent.response) return consent.response;
  const state = mailboxNonce(request);
  const redirectUri = mailOAuthRedirectUri(appUrl);
  const { error: stateError } = await supabase.from('oauth_states').insert({
    workspace_id: workspaceId,
    user_id: user.id,
    provider,
    state,
    redirect_uri: redirectUri,
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  });
  if (stateError) {
    return NextResponse.redirect(`${appUrl}/dashboard?error=state_store_failed`);
  }
  await recordProductFunnelEvent(createServiceRoleClient(), {
    workspaceId,
    stage: 'inbox_connection',
    outcome: 'started',
    category: provider,
    phase: 'authorization',
    connectionType: loginHint ? 'reconnect' : 'first_connect',
  });

  const response = consent.redirect(buildMailOAuthAuthorizeUrl({
    provider,
    clientId,
    redirectUri,
    state,
    codeChallenge: pkceChallenge(pkceVerifierForState(state)),
    scope: mailOAuthScopes(),
    loginHint,
  }), state);
  if (url.searchParams.get('from') === 'onboarding') {
    response.cookies.set(ONBOARDING_RETURN_COOKIE, onboardingReturnCookieValue(url.searchParams.get('return_to')), {
      path: '/auth/mail-oauth',
      maxAge: ONBOARDING_RETURN_TTL_SECONDS,
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
    });
  }
  return response;
}
