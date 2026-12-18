import { isStaging } from '@/lib/env/app-env';
import { mailboxReturn } from '@/lib/mobile/mailbox-task';
import { oauthApproval } from '@/lib/stripe/mailbox-oauth';
import { mailboxConsent, type MailboxApproval } from '@/lib/stripe/mailbox-consent';
import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { encryptToken } from '@/lib/crypto';
import { exchangeGmailCode } from '@/lib/email-providers/gmail';
import { checkInboxLimit, inboxExistsForEmail } from '@/lib/plans/check-inbox-limit';
import { checkConnectTarget, INBOX_OWNED_BY_OTHER_CODE, PRIVATE_INBOX_LIMIT_CODE } from '@/lib/inboxes/visibility';
import { checkPrivateInboxLimit } from '@/lib/plans/check-private-inbox-limit';
import { recordInboxCapHit } from '@/lib/plans/inbox-cap-events';
import { syncMailboxAddonForWorkspace } from '@/lib/stripe/mailbox-addon';
import { findOtherProviderInbox, INBOX_EXISTS_OTHER_PROVIDER } from '@/lib/inboxes/provider-conflict';
import { captureError } from '@/lib/errors/capture';
import { recordOAuthCallbackFailure, recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { clientGuidePath } from '@/lib/onboarding/state';
import { matchesGmailReconnect } from '@/lib/oauth/gmail-grant';
import { resolveEffectiveWorkspacePlan } from '@/lib/plans/effective-plan';
import { alertGmailOAuthCapClosed, resolveGmailOAuthAccess, loadGmailOAuthCapState } from '@/lib/oauth/gmail-oauth-gate';
import { canManageInboxes, fetchWorkspaceRole, INSUFFICIENT_ROLE_REDIRECT_CODE } from '@/lib/workspace/roles';
import { connectedInAnotherAccount, CONNECTED_ELSEWHERE_PARAM } from '@/lib/accounts/other-accounts';
import { contactCallback } from '../../../dashboard/contacts/store';
import { googleCalendarCallback } from '../../../dashboard/calendars/store';
import { isCloudStorageState } from '@/lib/cloud-storage/config';
import { handleCloudStorageCallback } from '@/lib/cloud-storage/oauth';

// ---------------------------------------------------------------------------
// Route config
// ---------------------------------------------------------------------------

/**
 * The OAuth code exchange is an outbound call to Google plus a handful of
 * database writes; 15s is generous but bounded.
 *
 * Declared here rather than in a `functions` block in vercel.json: the Vercel
 * project's Root Directory is apps/web, so a repo-root vercel.json is never
 * loaded and its maxDuration values silently do nothing.
 */
export const maxDuration = 15;

/**
 * GET /auth/gmail/callback
 *
 * Google redirects here after the user approves (or denies) the Gmail
 * permission request. This handler:
 *
 *  1. Handles user denial gracefully.
 *  2. Validates the `state` nonce against the `oauth_states` table
 *     (CSRF protection) and deletes it immediately (single-use).
 *  3. Validates the stored `redirect_uri` by exact string equality.
 *  4. Exchanges the authorization code for access + refresh tokens.
 *  5. AES-256-GCM encrypts the tokens before writing to the database.
 *  6. Upserts the inbox row so reconnection replaces the existing record
 *     without changing the inbox's UUID (preserving activity_log references).
 *  7. Redirects to the Inboxes dashboard page with a success or error flag.
 *
 * Token security:
 *   - Tokens are never logged.
 *   - Encrypted immediately after receipt; only ciphertext touches the DB.
 *   - State nonce is single-use and expires in 10 minutes.
 *
 * References:
 *   Documents/Architecture/email-provider-oauth-flows.md §2
 */

const DASHBOARD_INBOXES = `${process.env.NEXT_PUBLIC_APP_URL}/dashboard`;

function redirectWithError(error: string): NextResponse {
  return NextResponse.redirect(`${DASHBOARD_INBOXES}?error=${error}`);
}

async function recordDeniedAuthorization(state: string | null): Promise<void> {
  if (!state) return;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { data: oauthState } = await supabase.from('oauth_states').select('id,workspace_id,user_id').eq('state', state).eq('provider', 'gmail').gt('expires_at', new Date().toISOString()).maybeSingle();
  if (!oauthState || oauthState.user_id !== user.id) return;
  await supabase.from('oauth_states').delete().eq('id', oauthState.id);
  await recordProductFunnelEvent(createServiceRoleClient(), { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'gmail', errorCategory: 'provider_denied' });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return mailboxReturn(request, await complete(request));
}

async function complete(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  // 0. A Google Drive connect (MCPE-33) shares this redirect URI; its state
  //    carries the `cs.` prefix, which a mailbox state never has.
  if (new URL(request.url).searchParams.get('state')?.startsWith('gcontacts.')) {
    return contactCallback(request, 'google');
  }
  if (searchParams.get('state')?.startsWith('gcalendar.')) {
    return googleCalendarCallback(request);
  }
  if (isCloudStorageState(searchParams.get('state'))) {
    return handleCloudStorageCallback(request, 'google_drive');
  }
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');
  const serviceClientForFailure = createServiceRoleClient();

  // 1. Handle user denial: Google sends error=access_denied.
  if (error === 'access_denied') {
    await recordOAuthCallbackFailure(serviceClientForFailure, state, 'gmail', 'provider_denied');
    await recordDeniedAuthorization(state);
    return NextResponse.redirect(`${DASHBOARD_INBOXES}?error=cancelled`);
  }

  // Surface any other OAuth error from Google.
  if (error) {
    await recordOAuthCallbackFailure(serviceClientForFailure, state, 'gmail', 'unknown');
    return redirectWithError('oauth_error');
  }

  // 2. Both code and state are required.
  if (!code || !state) {
    return redirectWithError('invalid_callback');
  }

  const supabase = await createClient();

  // 3. Verify the user still has an active session. The OAuth callback must
  //    come from the same authenticated browser that initiated the flow.
  //    RLS on oauth_states already enforces user_id = auth.uid(), but this
  //    explicit check makes the contract readable and returns a clear error
  //    rather than a generic invalid_state when the session has expired.
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return redirectWithError('session_expired');
  }

  // 4. Look up the state nonce. Filter by provider and check expiry.
  //    The nonce is single-use: we delete it before doing anything else so
  //    a replayed callback cannot succeed even if it arrives before we finish.
  const { data: oauthState, error: stateError } = await supabase
    .from('oauth_states')
    .select('*')
    .eq('state', state)
    .eq('provider', 'gmail')
    .gt('expires_at', new Date().toISOString())
    .single();

  if (stateError || !oauthState) {
    return redirectWithError('invalid_state');
  }

  // Verify the state row belongs to the currently authenticated user.
  // Guards against a stolen state value being replayed from a different session.
  if (oauthState.user_id !== user.id) {
    return redirectWithError('session_mismatch');
  }

  // 5. Delete the nonce immediately (single-use).
  await supabase.from('oauth_states').delete().eq('id', oauthState.id);

  // 6. Validate redirect_uri by exact string equality.
  //    This prevents a crafted state from redirecting token exchange to a
  //    different URI.
  const expectedRedirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/auth/gmail/callback`;
  if (oauthState.redirect_uri !== expectedRedirectUri) {
    return redirectWithError('redirect_uri_mismatch');
  }

  // 6b. Membership is not permission. Everything above proves the callback came
  //     from the same authenticated browser that started the flow; none of it
  //     says the caller may attach a mailbox to `oauthState.workspace_id`. A
  //     workspace VIEWER is read-only, and connecting a mailbox hands every
  //     other member of that workspace a live credential through the MCP
  //     server. Refused here, BEFORE the code is exchanged, so no tokens are
  //     ever minted for a connection that will not be made.
  //
  //     This surface answers with a redirect rather than JSON, so the refusal
  //     follows the file's existing convention (redirectWithError) instead of
  //     inventing a second one. The dashboard falls back to its generic
  //     connection-failed toast for a code it does not recognise, and a
  //     dedicated string is wired up for this one.
  const callerRole = await fetchWorkspaceRole(supabase, oauthState.workspace_id, user.id);
  if (!canManageInboxes(callerRole)) {
    // Deliberately NOT recorded as a funnel failure. product_funnel_events
    // constrains error_category to a fixed list that has no value for this,
    // and folding a refused viewer into an existing one would count an
    // authorization refusal as a connection attempt that went wrong. Same
    // reasoning as the SSRF host guard on the generic IMAP route: a request
    // we decline up front should leave no trace that reads as real demand.
    return redirectWithError(INSUFFICIENT_ROLE_REDIRECT_CODE);
  }

  // 7. Exchange the authorization code for tokens.
  let tokens: Awaited<ReturnType<typeof exchangeGmailCode>>;
  try {
    tokens = await exchangeGmailCode(code, expectedRedirectUri);
  } catch (err) {
    if (isStaging()) console.error('[gmail/callback] token exchange failed:');
    else console.error('[gmail/callback] token exchange failed:', err);
    // Recorded so the activation-funnel drop-off at this step is measurable
    // (this table previously had zero writes anywhere in the codebase).
    await captureError(err, {
      severity: 'medium',
      route: 'auth/gmail/callback',
      reason: 'token_exchange_failed',
      workspaceId: oauthState.workspace_id,
      userId: user.id,
    });
    await recordProductFunnelEvent(createServiceRoleClient(), { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'gmail', errorCategory: 'token_exchange_failed', phase: 'token_exchange' });
    return redirectWithError('token_exchange_failed');
  }

  const serviceClient = createServiceRoleClient();

  // login_hint does not constrain Google's account chooser. Only the
  // original active Gmail row may bypass the new-connection gate.
  if (state.includes('.')) {
    const { data: target } = await supabase.from('inboxes')
      .select('id')
      .eq('workspace_id', oauthState.workspace_id)
      .eq('provider', 'gmail')
      .eq('email_address', tokens.email)
      .is('deleted_at', null)
      .maybeSingle();
    if (!matchesGmailReconnect(state, target?.id ?? null)) {
      return redirectWithError('gmail_oauth_unavailable');
    }
  }

  // 7b. Never convert another provider's inbox. The upsert below keys on
  //     (workspace_id, email_address), so a Gmail address already connected
  //     over IMAP (an app password) or any other method would be silently
  //     rewritten into an OAuth row. A Gmail reconnect of a Gmail row is
  //     unaffected. See lib/inboxes/provider-conflict.ts.
  const otherProvider = await findOtherProviderInbox(serviceClient, oauthState.workspace_id, tokens.email, 'gmail');
  if (otherProvider.conflict) {
    await recordProductFunnelEvent(serviceClient, { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'gmail', errorCategory: 'conflict', phase: 'persistence' });
    return redirectWithError(INBOX_EXISTS_OTHER_PROVIDER);
  }

  // 8. Enforce the plan inbox cap, but only for a brand-new address. A
  //    reconnect (the email already has a non-deleted inbox) reuses the
  //    existing row via upsert, so it must be allowed even at the cap.
  // Business privacy model: an address already connected in this workspace
  // as somebody else's PRIVATE inbox is refused, never overwritten (the upsert
  // below would replace that person's tokens). Service role: the RLS read
  // cannot see that row at all.
  const target = await checkConnectTarget(serviceClient, oauthState.workspace_id, tokens.email, user.id, callerRole);
  if (!target.ok) {
    // 'not_admin': the address is a company mailbox, and only owners and
    // admins may reconnect one (it replaces the login for everyone).
    if (target.reason === 'not_admin') return redirectWithError(INSUFFICIENT_ROLE_REDIRECT_CODE);
    return redirectWithError(target.reason === 'owned_by_other' ? INBOX_OWNED_BY_OTHER_CODE : 'save_failed');
  }

  // The service role here too: a hidden inbox still holds a plan slot.
  let approval: MailboxApproval | undefined;
  const alreadyConnected = await inboxExistsForEmail(
    serviceClient,
    oauthState.workspace_id,
    tokens.email
  );
  if (!alreadyConnected) {
    if (state.includes('.')) return redirectWithError('gmail_oauth_unavailable');
    const [plan, cap] = await Promise.all([
      resolveEffectiveWorkspacePlan(supabase, oauthState.workspace_id),
      loadGmailOAuthCapState(serviceClient),
    ]);
    const access = await resolveGmailOAuthAccess(serviceClient, {
      plan: plan.resolved ? plan.plan : null,
      cap, workspaceId: oauthState.workspace_id, user, returnedEmail: tokens.email,
    });
    if (!access.allowed) return redirectWithError('gmail_oauth_unavailable');
    const inboxLimit = await checkInboxLimit(supabase, oauthState.workspace_id, serviceClient);
    if (inboxLimit.atLimit) {
      await recordProductFunnelEvent(createServiceRoleClient(), { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'gmail', errorCategory: 'plan_limit', phase: 'persistence', connectionType: 'first_connect' });
      await recordInboxCapHit(oauthState.workspace_id, inboxLimit);
      return redirectWithError('inbox_limit_reached');
    }
    // Business per person: at most ten PRIVATE mailboxes each. A new
    // connection starts private, so it counts. A reconnect adds nothing.
    const privateLimit = await checkPrivateInboxLimit({ db: serviceClient, workspaceId: oauthState.workspace_id, userId: user.id });
    if (privateLimit.atLimit) return redirectWithError(PRIVATE_INBOX_LIMIT_CODE);
    if (inboxLimit.plan === 'pro') {
      const gate = await mailboxConsent({ db: serviceClient, workspaceId: oauthState.workspace_id, userId: user.id, target: 'gmail', token: oauthApproval(request, state) });
      if (gate.error || gate.quote) return redirectWithError('mailbox_confirmation_required');
      approval = gate.approval;
    }
  }

  // 9. Encrypt tokens before they touch the database.
  //    encryptToken returns a base64url string (AES-256-GCM: IV || ciphertext || tag).
  const encryptedAccessToken = encryptToken(tokens.accessToken);
  const encryptedRefreshToken = encryptToken(tokens.refreshToken);
  const tokenExpiresAt = new Date(Date.now() + tokens.expiresIn * 1000).toISOString();

  // 9. Upsert the inbox row.
  //    Using workspace_id + email_address as the conflict target means that:
  //    - A first connection inserts a new row.
  //    - Reconnection (including after an error or revocation) updates the
  //      same row, preserving the inbox UUID and its activity_log references.
  //    - deleted_at is cleared so a previously disconnected inbox comes back.
  //
  //    This write uses the service-role client: reconnecting a previously
  //    disconnected inbox means the ON CONFLICT path must UPDATE a soft-deleted
  //    row (deleted_at IS NOT NULL), but the inboxes SELECT/UPDATE RLS policies
  //    hide such rows, so the user-scoped client would fail with save_failed.
  //    Safe here because the user, oauth_state ownership, and workspace have
  //    already been validated above; the write is scoped to workspace_id + email.
  const { error: upsertError } = await serviceClient.from('inboxes').upsert(
    {
      workspace_id: oauthState.workspace_id,
      provider: 'gmail',
      // The person connecting owns it. visibility is left to the column default
      // (company while business_seat_pricing is off, private when on). A DB
      // trigger keeps the owner of a live row on reconnect, and gives another
      // person reconnecting a disconnected address a fresh row.
      owner_user_id: user.id,
      email_address: tokens.email,
      oauth_access_token: encryptedAccessToken,
      oauth_refresh_token: encryptedRefreshToken,
      oauth_token_expires_at: tokenExpiresAt,
      oauth_scope: tokens.scope,
      status: 'active',
      last_error: null,
      deleted_at: null,
      updated_at: new Date().toISOString(),
    },
    {
      onConflict: 'workspace_id, email_address',
      ignoreDuplicates: false,
    }
  );

  if (upsertError) {
    if (isStaging()) console.error('[gmail/callback] inbox upsert failed:');
    else console.error('[gmail/callback] inbox upsert failed:', upsertError);
    await captureError(new Error(upsertError.message), {
      severity: 'high',
      route: 'auth/gmail/callback',
      reason: 'inbox_upsert_failed',
      workspaceId: oauthState.workspace_id,
      userId: user.id,
    });
    await recordProductFunnelEvent(serviceClient, { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'gmail', errorCategory: 'persistence_failed', phase: 'persistence', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
    return redirectWithError('save_failed');
  }

  // 9. Redirect to the Inboxes page with a success indicator.
  await recordProductFunnelEvent(serviceClient, { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'success', category: 'gmail', phase: 'complete', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
  // Business bills mailboxes past ten: bring the add-on quantity in step.
  // After the response, never awaited by it (src/lib/stripe/mailbox-addon.ts).
  if (!alreadyConnected) after(() => syncMailboxAddonForWorkspace(oauthState.workspace_id, undefined, approval).then(() => undefined));
  // A new address may have been a new Google grant against the unverified
  // client's 100-user lifetime cap. Recount after the response and alert the
  // owner once if this grant closed the gate (src/lib/oauth/gmail-oauth-gate.ts).
  if (!alreadyConnected) {
    after(async () => {
      const cap = await loadGmailOAuthCapState(serviceClient);
      if (cap.closed) await alertGmailOAuthCapClosed(serviceClient, cap);
    });
  }
  const { data: onboarding } = await serviceClient.from('workspaces').select('onboarding_client').eq('id', oauthState.workspace_id).maybeSingle();
  const guide = new URL(clientGuidePath(onboarding?.onboarding_client), DASHBOARD_INBOXES);
  guide.searchParams.set('connected', 'gmail');
  // MCPE-16: also live in an account this person is not a member of (usually
  // their own second account). The dashboard warns; the connect stands.
  if (await connectedInAnotherAccount(serviceClient, user.id, tokens.email)) {
    guide.searchParams.set(CONNECTED_ELSEWHERE_PARAM, '1');
  }
  return NextResponse.redirect(guide.toString());
}
