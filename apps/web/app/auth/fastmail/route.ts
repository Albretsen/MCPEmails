import { beginMailboxOAuth } from '@/lib/stripe/mailbox-oauth';
import { NextResponse } from 'next/server';
import { mailboxStart, mailboxNonce } from '@/lib/mobile/mailbox-task';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { fastmailAuthorizeUrl, fastmailClientId, fastmailPkceVerifier } from '@/lib/email-providers/fastmail-oauth';

/**
 * GET /auth/fastmail
 *
 * Starts "Sign in with Fastmail". Same shape as /auth/zoho: a 32-byte state
 * nonce in oauth_states (10 minutes, single use), then a redirect to Fastmail
 * with a PKCE S256 challenge. The verifier is derived from the state
 * (fastmailPkceVerifier), so nothing else is stored.
 *
 * Answers 404 while FASTMAIL_CLIENT_ID is unset, so the route is inert until
 * the client is configured (the dashboard hides the button on the same check).
 * The app-password form at /auth/fastmail/app-password is unaffected.
 */
export async function GET(request: Request): Promise<NextResponse> {
  return mailboxStart(request, await start(request));
}

async function start(request: Request): Promise<NextResponse> {
  const clientId = fastmailClientId();
  if (!clientId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.redirect(`${appUrl}/login?next=/dashboard`);
  }

  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) {
    return NextResponse.redirect(`${appUrl}/dashboard?error=no_workspace`);
  }

  // The plan inbox cap is enforced in the callback, where the address is known.
  const consent = await beginMailboxOAuth(request, createServiceRoleClient(), workspaceId, user.id, 'fastmail');
  if (consent.response) return consent.response;
  const state = mailboxNonce(request);
  const redirectUri = `${appUrl}/auth/fastmail/callback`;
  const { error: stateError } = await supabase.from('oauth_states').insert({
    workspace_id: workspaceId,
    user_id: user.id,
    provider: 'fastmail',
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
    category: 'fastmail',
    phase: 'authorization',
  });

  return consent.redirect(
    fastmailAuthorizeUrl({ clientId, redirectUri, state, verifier: fastmailPkceVerifier(state) }), state);
}

export const POST = GET;
