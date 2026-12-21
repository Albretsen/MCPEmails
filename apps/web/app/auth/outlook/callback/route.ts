import { isStaging } from '@/lib/env/app-env';
import { isMailboxTaskReturn, mailboxReturn } from '@/lib/mobile/mailbox-task';
import { managedMobileReady, mobileScheme } from '@/lib/mobile/deployment';
import { directoryReturn, oauthApproval } from '@/lib/stripe/mailbox-oauth';
import { mailboxConsent, type MailboxApproval } from '@/lib/stripe/mailbox-consent';
import { delegatedTokens, outlookTarget } from '@/lib/email-providers/outlook-shared';
import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { encryptToken } from '@/lib/crypto';
import { verifyOutlookAccess, exchangeOutlookCode, OutlookEmailMissingError, probeOutlookMailboxAtConnect, type OutlookTokens } from '@/lib/email-providers/outlook';
import { findOtherProviderInbox, INBOX_EXISTS_OTHER_PROVIDER } from '@/lib/inboxes/provider-conflict';
import { checkInboxLimit, inboxExistsForEmail } from '@/lib/plans/check-inbox-limit';
import { checkConnectTarget, INBOX_OWNED_BY_OTHER_CODE, PRIVATE_INBOX_LIMIT_CODE } from '@/lib/inboxes/visibility';
import { checkPrivateInboxLimit } from '@/lib/plans/check-private-inbox-limit';
import { recordInboxCapHit } from '@/lib/plans/inbox-cap-events';
import { syncMailboxAddonForWorkspace } from '@/lib/stripe/mailbox-addon';
import { canManageInboxes, fetchWorkspaceRole, INSUFFICIENT_ROLE_REDIRECT_CODE } from '@/lib/workspace/roles';
import { recordOAuthCallbackFailure, recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { clientGuidePath } from '@/lib/onboarding/state';
import { ONBOARDING_RETURN_COOKIE, onboardingReturnLocation, onboardingReturnTarget } from '@/lib/onboarding/outlook-return';
import {
  ADMIN_CONSENT_STATE_COOKIE,
  adminConsentCallbackRedirect,
  adminConsentResultUrl,
  stateCookieMatches,
} from '@/lib/email-providers/outlook-admin-link';
import {
  classifyAdminConsentCallback,
  classifyMicrosoftAuthError,
  isAdminConsentCallback,
  isAdminConsentState,
  OUTLOOK_SCOPES,
} from '@/lib/email-providers/outlook-oauth';
import { connectedInAnotherAccount, CONNECTED_ELSEWHERE_PARAM } from '@/lib/accounts/other-accounts';
import { isCloudStorageState } from '@/lib/cloud-storage/config';
import { contactCallback } from '../../../dashboard/contacts/store';
import { calendarCallback } from '../../../dashboard/calendars/store';
import { handleCloudStorageCallback } from '@/lib/cloud-storage/oauth';

// ---------------------------------------------------------------------------
// Route config
// ---------------------------------------------------------------------------

/**
 * The OAuth code exchange is an outbound call to Microsoft plus a handful
 * of database writes; 15s is generous but bounded.
 *
 * Declared here rather than in a `functions` block in vercel.json: the Vercel
 * project's Root Directory is apps/web, so a repo-root vercel.json is never
 * loaded and its maxDuration values silently do nothing.
 */
export const maxDuration = 15;

/**
 * GET /auth/outlook/callback
 *
 * Microsoft redirects here after the user approves (or denies) the Outlook
 * permission request. This handler:
 *
 *  1. Handles user denial gracefully (error=access_denied).
 *  2. Validates the `state` nonce against the `oauth_states` table
 *     (CSRF protection) and deletes it immediately (single-use).
 *  3. Validates the stored `redirect_uri` by exact string equality.
 *  4. Exchanges the authorization code for access + refresh tokens.
 *  5. AES-256-GCM encrypts the tokens before writing to the database.
 *  6. Refuses an address already connected through another provider, and an
 *     account with no Exchange Online mailbox (probed with the new token).
 *  7. Upserts the inbox row so reconnection replaces the existing record
 *     without changing the inbox's UUID (preserving activity_log references).
 *  8. Redirects to the Inboxes dashboard page with a success or error flag.
 *
 * It ALSO receives the tenant admin-consent response started by
 * /auth/outlook/admin-consent, because that is the only registered redirect
 * URI. Those responses carry `admin_consent=True&tenant=...` (or an error)
 * and a state with ADMIN_CONSENT_STATE_PREFIX, never a code, and are handled
 * by `handleAdminConsent` before anything below runs. That branch needs no
 * MCPEmails session: the admin usually has none.
 *
 * Token security:
 *   - Tokens are never logged.
 *   - Encrypted immediately after receipt; only ciphertext touches the DB.
 *   - State nonce is single-use and expires in 10 minutes.
 *
 * References:
 *   https://learn.microsoft.com/en-us/azure/active-directory/develop/v2-oauth2-auth-code-flow
 *   Documents/Architecture/email-provider-oauth-flows.md §3
 */

const DASHBOARD_INBOXES = `${process.env.NEXT_PUBLIC_APP_URL}/dashboard`;

function redirectWithError(errorCode: string): NextResponse {
  return NextResponse.redirect(`${DASHBOARD_INBOXES}?error=${errorCode}`);
}

async function recordDeniedAuthorization(state: string | null): Promise<void> {
  if (!state) return;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { data: oauthState } = await supabase.from('oauth_states').select('id,workspace_id,user_id').eq('state', state).eq('provider', 'outlook').gt('expires_at', new Date().toISOString()).maybeSingle();
  if (!oauthState || oauthState.user_id !== user.id) return;
  await supabase.from('oauth_states').delete().eq('id', oauthState.id);
  await recordProductFunnelEvent(createServiceRoleClient(), { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'outlook', errorCategory: 'provider_denied' });
}

/**
 * Tenant admin consent came back. Nothing is exchanged or stored: the grant
 * lives inside Microsoft.
 *
 * The person here is usually an administrator who opened a shared link and
 * has no MCPEmails session, so nothing below may depend on one. Integrity
 * comes from two things instead: the state must be an unexpired, single-use
 * oauth_states row (minted when the link was opened), AND it must equal the
 * HttpOnly cookie set on the same browser at that moment. Without the cookie
 * check, a callback URL carrying somebody's live state could be replayed in
 * another browser to show a false "approved" page.
 *
 * The admin lands on the public result page. Only when the signed-in user is
 * the one who created the link (they are their own admin) does it return to
 * the dashboard, whose toasts offer the mailbox connect. No inbox_connection
 * funnel event is recorded, because no mailbox was connected.
 */
async function handleAdminConsent(request: NextRequest, searchParams: URLSearchParams): Promise<NextResponse> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL!;
  const state = searchParams.get('state');
  const cookieState = request.cookies.get(ADMIN_CONSENT_STATE_COOKIE)?.value ?? null;

  const finish = (url: string): NextResponse => {
    const response = NextResponse.redirect(url);
    response.cookies.set(ADMIN_CONSENT_STATE_COOKIE, '', { path: '/auth/outlook', maxAge: 0 });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  };

  if (!isAdminConsentState(state) || !stateCookieMatches(cookieState, state)) {
    return finish(adminConsentResultUrl(appUrl, 'timed_out'));
  }

  const db = createServiceRoleClient();
  const { data: oauthState } = await db
    .from('oauth_states')
    .select('id,user_id,workspace_id,redirect_uri')
    .eq('state', state!)
    .eq('provider', 'outlook')
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (!oauthState || oauthState.redirect_uri !== `${appUrl}/auth/outlook/callback`) {
    return finish(adminConsentResultUrl(appUrl, 'timed_out'));
  }
  // Single-use. The delete is filtered on the id AND the state so a
  // concurrent replay cannot race it into a second success.
  await db.from('oauth_states').delete().eq('id', oauthState.id).eq('state', state!);

  const outcome = classifyAdminConsentCallback(searchParams);
  if (outcome === 'admin_consent_granted') {
    // The only record there is of an approval. The tenant id is Microsoft's
    // directory id for the organisation, not personal data.
    console.info('[outlook/callback] admin consent granted', {
      workspace_id: oauthState.workspace_id,
      tenant: (searchParams.get('tenant') ?? '').slice(0, 64),
    });
  } else if (outcome === 'admin_consent_failed') {
    // Codes only, never Microsoft's description: it is attacker-influenced text.
    if (isStaging()) console.error('[outlook/callback] admin consent failed:');
    else console.error('[outlook/callback] admin consent failed:', searchParams.get('error'));
  }

  // Optional: a session only decides WHERE the result is shown, never whether.
  let sessionUserId: string | null = null;
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    sessionUserId = user?.id ?? null;
  } catch {
    sessionUserId = null;
  }

  return finish(
    adminConsentCallbackRedirect({
      appUrl,
      outcome,
      sessionUserId,
      inviterUserId: oauthState.user_id,
    }),
  );
}

/**
 * A sign-in started on /onboarding (cookie set by /auth/outlook?from=onboarding)
 * returns there instead of to the dashboard. See lib/onboarding/outlook-return.ts.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  // A OneDrive connect (MCPE-33) shares this redirect URI; its state carries
  // the `cs.` prefix, which a mailbox state never has. Routed away before the
  // onboarding-return handling, which is about mailboxes only.
  if (new URL(request.url).searchParams.get('state')?.startsWith('contacts.')) {
    return contactCallback(request, 'graph');
  }
  if (new URL(request.url).searchParams.get('state')?.startsWith('calendar.')) {
    return calendarCallback(request);
  }
  if (isCloudStorageState(new URL(request.url).searchParams.get('state'))) {
    return handleCloudStorageCallback(request, 'onedrive');
  }
  const response = directoryReturn(request, await handleCallback(request));
  if (isMailboxTaskReturn(request)) return mailboxReturn(request, response);
  const state = new URL(request.url).searchParams.get('state');
  if (state && /^[\w-]{43}$/.test(state) &&
      request.cookies.get('__Host-mcpe-outlook')?.value === state && managedMobileReady()) {
    // No provider credential, tenant, address or status goes into the link.
    // The phone independently verifies the connection on its own account.
    const back = NextResponse.redirect(mobileScheme() + '://browser/complete', 303);
    back.headers.set('Cache-Control', 'private, no-store');
    back.headers.set('Referrer-Policy', 'no-referrer');
    back.cookies.set('__Host-mcpe-outlook', '', { path: '/', secure: true, httpOnly: true, maxAge: 0 });
    return back;
  }
  const returnCookie = request.cookies.get(ONBOARDING_RETURN_COOKIE)?.value;
  if (!returnCookie) return response;
  const target = onboardingReturnLocation(
    response.headers.get('location'),
    process.env.NEXT_PUBLIC_APP_URL!,
    onboardingReturnTarget(returnCookie),
  );
  if (!target) return response;
  const redirect = NextResponse.redirect(target);
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.cookies.set(ONBOARDING_RETURN_COOKIE, '', { path: '/auth/outlook', maxAge: 0 });
  redirect.headers.set('Cache-Control', 'no-store');
  return redirect;
}

async function handleCallback(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);

  // 0. Tenant admin consent shares this redirect URI; route it away first so
  //    its responses are never read as (failed) mailbox connections.
  if (isAdminConsentCallback(searchParams)) {
    return handleAdminConsent(request, searchParams);
  }

  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');
  const serviceClientForFailure = createServiceRoleClient();

  // 1. Classify whatever Microsoft reported. The three outcomes are deliberately
  //    kept apart because they mean completely different things to the person:
  //
  //    admin_consent_required — their organisation's policy refused before they
  //      were ever shown a consent screen. Since late 2025 the Microsoft-managed
  //      default consent policy excludes Mail.Read / Mail.ReadWrite from what an
  //      end user may consent to, so this is the normal outcome for a Microsoft
  //      365 employee. Only an administrator can clear it.
  //    cancelled — they saw the screen and declined.
  //    oauth_error — anything else.
  //
  //    Recording the first as `provider_denied` would read in the funnel as
  //    people rejecting the product, when they were never offered the choice.
  const providerError = classifyMicrosoftAuthError(error, searchParams.get('error_description'));

  if (providerError === 'admin_consent_required') {
    await recordOAuthCallbackFailure(serviceClientForFailure, state, 'outlook', 'consent_required');
    return redirectWithError('admin_consent_required');
  }

  if (providerError === 'cancelled') {
    await recordOAuthCallbackFailure(serviceClientForFailure, state, 'outlook', 'provider_denied');
    await recordDeniedAuthorization(state);
    // Its own code (not the shared `cancelled`) so the dashboard can reopen
    // the connect modal on the Outlook card with a "you cancelled on
    // Microsoft's page" panel, rather than a toast that is gone in four
    // seconds. Not `?provider=`: that parameter is the landing-page connect
    // intent. Gmail's cancel keeps the shared code and its toast.
    return NextResponse.redirect(`${DASHBOARD_INBOXES}?error=outlook_cancelled`);
  }

  if (providerError) {
    await recordOAuthCallbackFailure(serviceClientForFailure, state, 'outlook', 'unknown');
    return redirectWithError('oauth_error');
  }

  // 2. Both code and state are required.
  if (!code || !state) {
    return redirectWithError('invalid_callback');
  }

  const supabase = await createClient();

  // 3. Verify the user still has an active session. The OAuth callback must
  //    come from the same authenticated browser that initiated the flow.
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
    .eq('provider', 'outlook')
    .gt('expires_at', new Date().toISOString())
    .single();

  if (stateError || !oauthState) {
    return redirectWithError('invalid_state');
  }

  // Verify the state row belongs to the currently authenticated user.
  if (oauthState.user_id !== user.id) {
    return redirectWithError('session_mismatch');
  }

  // 4. Delete the nonce immediately (single-use).
  const { data: consumed } = await supabase.from('oauth_states').delete()
    .eq('id', oauthState.id).eq('state', state).select('id').maybeSingle();
  if (!consumed) return redirectWithError('invalid_state');

  const expectedRedirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/auth/outlook/callback`;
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

  // 6. Exchange the authorization code for tokens.
  let tokens: OutlookTokens;
  try {
    tokens = await exchangeOutlookCode(code, expectedRedirectUri);
  } catch (err) {
    if (err instanceof OutlookEmailMissingError) {
      // Signed in fine, but Microsoft gave us no mailbox address to attach the
      // inbox to. Refused rather than saving an inbox keyed on a non-address.
      console.error('[outlook/callback] no usable email address in id_token');
      await recordProductFunnelEvent(createServiceRoleClient(), { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'outlook', errorCategory: 'validation_failed', phase: 'token_exchange' });
      return redirectWithError('outlook_email_missing');
    }
    if (isStaging()) console.error('[outlook/callback] token exchange failed:');
    else console.error('[outlook/callback] token exchange failed:', err);
    await recordProductFunnelEvent(createServiceRoleClient(), { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'outlook', errorCategory: 'token_exchange_failed', phase: 'token_exchange' });
    return redirectWithError('token_exchange_failed');
  }

  let shared: string | undefined;
  try {
    shared = outlookTarget(state);
    if (shared) {
      tokens = delegatedTokens(tokens, shared);
      // A transient or ambiguous response cannot establish access to another
      // mailbox. Never fall back to probing or connecting the principal.
      if (await verifyOutlookAccess(tokens.accessToken) !== 'ok') throw new Error('No access');
    }
  } catch {
    await recordProductFunnelEvent(serviceClientForFailure, { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'outlook', errorCategory: 'validation_failed', phase: 'token_exchange' });
    return redirectWithError('outlook_shared_access');
  }

  const serviceClient = createServiceRoleClient();

  // 6c. Never convert another provider's inbox. The upsert below keys on
  //     (workspace_id, email_address), so an address already connected over
  //     IMAP or Gmail would be silently rewritten into an Outlook row, breaking
  //     a working mailbox (live, 2026-09-25: a Migadu IMAP inbox overwritten by
  //     a Microsoft work account with the same address). An Outlook reconnect
  //     of an Outlook row is unaffected. See lib/inboxes/provider-conflict.ts.
  const otherProvider = await findOtherProviderInbox(serviceClient, oauthState.workspace_id, tokens.email, 'outlook');
  if (otherProvider.conflict) {
    await recordProductFunnelEvent(serviceClient, { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'outlook', errorCategory: 'conflict', phase: 'persistence' });
    return redirectWithError(INBOX_EXISTS_OTHER_PROVIDER);
  }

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

  // 6d. Is there a mailbox behind this account at all? A Microsoft account
  //     with no Exchange Online mailbox (an Entra admin without an Exchange
  //     licence, or a tenant whose mail is hosted elsewhere) signs in fine and
  //     gets a valid token, then Graph answers every mailbox call with 401.
  //     Saving it would produce an inbox that can never work and a "reconnect"
  //     that can never fix it, so it is refused here, before any row exists.
  //     Only a definite 'no_mailbox' refuses: a Graph hiccup ('inconclusive')
  //     connects as before, and a 403 is left to the connection check, which
  //     names the tenant policy.
  const mailbox = shared ? 'ok' : await probeOutlookMailboxAtConnect(tokens.accessToken);
  if (mailbox === 'no_mailbox') {
    console.error('[outlook/callback] signed-in Microsoft account has no Exchange Online mailbox');
    await recordProductFunnelEvent(serviceClient, { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'outlook', errorCategory: 'validation_failed', phase: 'token_exchange', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
    return redirectWithError('outlook_no_mailbox');
  }

  // 7. Enforce the plan inbox cap, but only for a brand-new address. A
  //    reconnect (the email already has a non-deleted inbox) reuses the
  //    existing row via upsert, so it must be allowed even at the cap.
  if (!alreadyConnected) {
    const inboxLimit = await checkInboxLimit(supabase, oauthState.workspace_id, serviceClient);
    if (inboxLimit.atLimit) {
      await recordProductFunnelEvent(createServiceRoleClient(), { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'outlook', errorCategory: 'plan_limit', phase: 'persistence', connectionType: 'first_connect' });
      await recordInboxCapHit(oauthState.workspace_id, inboxLimit);
      return redirectWithError('inbox_limit_reached');
    }
    // Business per person: at most ten PRIVATE mailboxes each. A new
    // connection starts private, so it counts. A reconnect adds nothing.
    const privateLimit = await checkPrivateInboxLimit({ db: serviceClient, workspaceId: oauthState.workspace_id, userId: user.id });
    if (privateLimit.atLimit) return redirectWithError(PRIVATE_INBOX_LIMIT_CODE);
    if (inboxLimit.plan === 'pro') {
      const gate = await mailboxConsent({ db: serviceClient, workspaceId: oauthState.workspace_id, userId: user.id, target: 'outlook', token: oauthApproval(request, state) });
      if (gate.error || gate.quote) return redirectWithError('mailbox_confirmation_required');
      approval = gate.approval;
    }
  }

  // 8. Encrypt tokens before they touch the database.
  //    encryptToken returns a base64url string (AES-256-GCM: IV || ciphertext || tag).
  const encryptedAccessToken = encryptToken(tokens.accessToken);
  const encryptedRefreshToken = encryptToken(tokens.refreshToken);
  const tokenExpiresAt = new Date(Date.now() + tokens.expiresIn * 1000).toISOString();

  // 8. Upsert the inbox row.
  //    Using workspace_id + email_address as the conflict target means that:
  //    - A first connection inserts a new row.
  //    - Reconnection (including after an error or revocation) updates the
  //      same row, preserving the inbox UUID and its activity_log references.
  //    - deleted_at is cleared so a previously disconnected inbox comes back.
  //    The write uses the service-role client (as the Gmail callback does):
  //    reconnecting a soft-deleted address makes ON CONFLICT DO UPDATE target a
  //    deleted_at-set row, which the user RLS UPDATE policy (USING deleted_at IS
  //    NULL) rejects. The workspace was already authorised via oauthState.
  const { error: upsertError } = await serviceClient.from('inboxes').upsert(
    {
      workspace_id: oauthState.workspace_id,
      provider: 'outlook',
      // The person connecting owns it. visibility is left to the column default
      // (company while business_seat_pricing is off, private when on). A DB
      // trigger keeps the owner of a live row on reconnect, and gives another
      // person reconnecting a disconnected address a fresh row.
      owner_user_id: user.id,
      email_address: tokens.email,
      oauth_access_token: encryptedAccessToken,
      oauth_refresh_token: encryptedRefreshToken,
      oauth_token_expires_at: tokenExpiresAt,
      // What Microsoft says it granted; the requested set if it does not say.
      oauth_scope: tokens.scope ?? OUTLOOK_SCOPES.join(' '),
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
    await recordProductFunnelEvent(serviceClient, { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'failure', category: 'outlook', errorCategory: 'persistence_failed', phase: 'persistence', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
    return redirectWithError('save_failed');
  }

  // Only a completed write from the paired setup flow may dismiss its sheet.
  if (request.cookies?.get(ONBOARDING_RETURN_COOKIE)?.value === 'mobile-inbox') {
    try {
      const marker = request.cookies?.get('__Host-mcpe-inbox')?.value;
      if (marker) await (await import('@/lib/mobile/inbox-receipt')).recordInbox(marker, user.id, oauthState.workspace_id, tokens.email);
    } catch { /* Cache unavailable. The user can still close the sheet. */ }
  }
  // 9. Redirect to the Inboxes page with a success indicator.
  await recordProductFunnelEvent(serviceClient, { workspaceId: oauthState.workspace_id, stage: 'inbox_connection', outcome: 'success', category: 'outlook', phase: 'complete', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
  // Business bills mailboxes past ten: bring the add-on quantity in step.
  // After the response, never awaited by it (src/lib/stripe/mailbox-addon.ts).
  if (!alreadyConnected) after(() => syncMailboxAddonForWorkspace(oauthState.workspace_id, undefined, approval).then(() => undefined));
  const { data: onboarding } = await serviceClient.from('workspaces').select('onboarding_client').eq('id', oauthState.workspace_id).maybeSingle();
  const guide = new URL(clientGuidePath(onboarding?.onboarding_client), DASHBOARD_INBOXES);
  guide.searchParams.set('connected', 'outlook');
  // MCPE-16: also live in an account this person is not a member of (usually
  // their own second account). The dashboard warns; the connect stands.
  if (await connectedInAnotherAccount(serviceClient, user.id, tokens.email)) {
    guide.searchParams.set(CONNECTED_ELSEWHERE_PARAM, '1');
  }
  return NextResponse.redirect(guide.toString());
}
