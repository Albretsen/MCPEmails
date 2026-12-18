import { beginMailboxOAuth } from '@/lib/stripe/mailbox-oauth';
import { NextResponse } from 'next/server';
import { mailboxStart, mailboxNonce } from '@/lib/mobile/mailbox-task';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { zohoAuthorizeUrl, zohoOAuthConfigured, zohoStartDataCenter } from '@/lib/email-providers/zoho-oauth';

/**
 * GET /auth/zoho
 *
 * Starts "Sign in with Zoho". Same shape as /auth/outlook: a 32-byte state
 * nonce in oauth_states (10 minutes, single use), then a redirect to Zoho's
 * accounts server.
 *
 * Which accounts server: `?dc=<location>` when the person picked their Zoho
 * region in the connect modal (only values in ZOHO_DATA_CENTERS count), else a
 * guess from the request's country. Starting at the wrong one broke Google
 * sign-in for an EU account (zoho-oauth.ts, zohoDefaultDataCenter). The
 * callback still reads the real data center from Zoho's `accounts-server`, so
 * the token exchange does not depend on this choice.
 *
 * Answers 404 while ZOHO_CLIENT_ID / ZOHO_CLIENT_SECRET are unset, so the
 * route is inert until the Zoho client is registered (the dashboard hides the
 * button on the same check).
 *
 * Scopes and the IMAP-plus-REST design: src/lib/email-providers/zoho-oauth.ts.
 */
export async function GET(request: Request): Promise<NextResponse> {
  return mailboxStart(request, await start(request));
}

async function start(request: Request): Promise<NextResponse> {
  if (!zohoOAuthConfigured()) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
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
  const consent = await beginMailboxOAuth(request, createServiceRoleClient(), workspaceId, user.id, 'zoho');
  if (consent.response) return consent.response;
  const state = mailboxNonce(request);
  const redirectUri = `${appUrl}/auth/zoho/callback`;
  const { error: stateError } = await supabase.from('oauth_states').insert({
    workspace_id: workspaceId,
    user_id: user.id,
    provider: 'zoho',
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
    category: 'zoho',
    phase: 'authorization',
  });

  const dataCenter = zohoStartDataCenter(
    new URL(request.url).searchParams.get('dc'),
    countryFromHeaders(request.headers),
  );
  return consent.redirect(
    zohoAuthorizeUrl({ clientId: process.env.ZOHO_CLIENT_ID!.trim(), redirectUri, state, dataCenter }), state);
}

export const POST = GET;
