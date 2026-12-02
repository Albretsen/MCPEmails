import { NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { zohoAuthorizeUrl, zohoOAuthConfigured } from '@/lib/email-providers/zoho-oauth';

/**
 * GET /auth/zoho
 *
 * Starts "Sign in with Zoho". Same shape as /auth/outlook: a 32-byte state
 * nonce in oauth_states (10 minutes, single use), then a redirect to Zoho's
 * accounts server. Every sign-in starts at accounts.zoho.com; Zoho sends the
 * person on to their own data center and names it on the callback.
 *
 * Answers 404 while ZOHO_CLIENT_ID / ZOHO_CLIENT_SECRET are unset, so the
 * route is inert until the Zoho client is registered (the dashboard hides the
 * button on the same check).
 *
 * Scopes and the IMAP-plus-REST design: src/lib/email-providers/zoho-oauth.ts.
 */
export async function GET(): Promise<NextResponse> {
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
  const state = randomBytes(32).toString('base64url');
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

  return NextResponse.redirect(
    zohoAuthorizeUrl({ clientId: process.env.ZOHO_CLIENT_ID!.trim(), redirectUri, state }),
  );
}
