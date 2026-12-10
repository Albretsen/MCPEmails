import { mailboxReturn } from '@/lib/mobile/mailbox-task';
import { directoryReturn, oauthApproval } from '@/lib/stripe/mailbox-oauth';
import { mailboxConsent, type MailboxApproval } from '@/lib/stripe/mailbox-consent';
import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { encryptToken } from '@/lib/crypto';
import { openImapSession, ImapAuthError, McpEmailsError } from '@/lib/email/imap';
import { findOtherProviderInbox, INBOX_EXISTS_OTHER_PROVIDER } from '@/lib/inboxes/provider-conflict';
import { checkInboxLimit, inboxExistsForEmail } from '@/lib/plans/check-inbox-limit';
import { checkConnectTarget, INBOX_OWNED_BY_OTHER_CODE, PRIVATE_INBOX_LIMIT_CODE } from '@/lib/inboxes/visibility';
import { checkPrivateInboxLimit } from '@/lib/plans/check-private-inbox-limit';
import { recordInboxCapHit } from '@/lib/plans/inbox-cap-events';
import { syncMailboxAddonForWorkspace } from '@/lib/stripe/mailbox-addon';
import { canManageInboxes, fetchWorkspaceRole, INSUFFICIENT_ROLE_REDIRECT_CODE } from '@/lib/workspace/roles';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { clientGuidePath } from '@/lib/onboarding/state';
import { ONBOARDING_RETURN_COOKIE, onboardingReturnLocation, onboardingReturnTarget } from '@/lib/onboarding/outlook-return';
import { connectedInAnotherAccount, CONNECTED_ELSEWHERE_PARAM } from '@/lib/accounts/other-accounts';
import {
  exchangeMailOAuthCode,
  MAIL_OAUTH_EMAIL_MISSING,
  MAIL_OAUTH_NO_MAIL_ACCESS,
  MAIL_OAUTH_PROVIDERS,
  MailOAuthEmailMissingError,
  type MailOAuthProvider,
  mailOAuthEnabled,
  mailOAuthRedirectUri,
  pkceVerifierForState,
} from '@/lib/email-providers/mail-oauth';

export const maxDuration = 20;

const dashboard = () => `${process.env.NEXT_PUBLIC_APP_URL}/dashboard`;
const redirectWithError = (code: string) => NextResponse.redirect(`${dashboard()}?error=${code}`);

/**
 * GET /auth/mail-oauth/callback
 *
 * Yahoo/AOL redirect here after "Sign in with Yahoo". Same order of checks as
 * /auth/outlook/callback: single-use state, exact redirect_uri, the caller's
 * role, then the code exchange (with the PKCE verifier derived from the
 * state), provider conflicts, private-inbox ownership and plan limits.
 *
 * Before anything is saved, the new token must open an IMAP session. Until
 * Yahoo grants the app its mail scopes, a sign-in succeeds but IMAP refuses
 * the token; that is reported as `mail_oauth_no_mail_access` and no inbox row
 * is written.
 *
 * The row is an ordinary `imap` inbox on the provider's hosts with
 * `imap_password` NULL and the OAuth columns set, which is how the edge
 * function knows to log in with XOAUTH2 (as for Sign in with Zoho). Reconnecting an app-password row
 * of the same address switches it to OAuth in place (same row id).
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!mailOAuthEnabled()) return new NextResponse('Not found', { status: 404 });
  const response = mailboxReturn(request, directoryReturn(request, await handleCallback(request)));
  const returnCookie = request.cookies.get(ONBOARDING_RETURN_COOKIE)?.value;
  if (!returnCookie) return response;
  const target = onboardingReturnLocation(
    response.headers.get('location'),
    process.env.NEXT_PUBLIC_APP_URL!,
    onboardingReturnTarget(returnCookie),
  );
  if (!target) return response;
  const redirect = NextResponse.redirect(target);
  redirect.cookies.set(ONBOARDING_RETURN_COOKIE, '', { path: '/auth/mail-oauth', maxAge: 0 });
  redirect.headers.set('Cache-Control', 'no-store');
  return redirect;
}

async function handleCallback(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const providerError = searchParams.get('error');
  const failureDb = createServiceRoleClient();

  if (providerError) {
    // Yahoo answers a declined consent with access_denied. The state row says
    // which provider and workspace it was; it is spent either way.
    const { data: row } = state
      ? await failureDb.from('oauth_states').select('id, provider, workspace_id').eq('state', state).in('provider', ['yahoo', 'aol']).maybeSingle()
      : { data: null };
    if (row) {
      await failureDb.from('oauth_states').delete().eq('id', row.id);
      await recordProductFunnelEvent(failureDb, {
        workspaceId: row.workspace_id,
        stage: 'inbox_connection',
        outcome: 'failure',
        category: row.provider === 'aol' ? 'aol' : 'yahoo',
        errorCategory: providerError === 'access_denied' ? 'provider_denied' : 'unknown',
      });
    }
    return redirectWithError(providerError === 'access_denied' ? 'cancelled' : 'oauth_error');
  }
  if (!code || !state) return redirectWithError('invalid_callback');

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return redirectWithError('session_expired');

  const { data: oauthState, error: stateError } = await supabase
    .from('oauth_states')
    .select('*')
    .eq('state', state)
    .in('provider', ['yahoo', 'aol'])
    .gt('expires_at', new Date().toISOString())
    .single();
  if (stateError || !oauthState) return redirectWithError('invalid_state');
  if (oauthState.user_id !== user.id) return redirectWithError('session_mismatch');
  await supabase.from('oauth_states').delete().eq('id', oauthState.id);

  const provider = oauthState.provider as MailOAuthProvider;
  const cfg = MAIL_OAUTH_PROVIDERS[provider];
  const redirectUri = mailOAuthRedirectUri();
  if (oauthState.redirect_uri !== redirectUri) return redirectWithError('redirect_uri_mismatch');

  const callerRole = await fetchWorkspaceRole(supabase, oauthState.workspace_id, user.id);
  if (!canManageInboxes(callerRole)) return redirectWithError(INSUFFICIENT_ROLE_REDIRECT_CODE);

  const workspaceId = oauthState.workspace_id;
  const db = createServiceRoleClient();
  const fail = async (
    errorCode: string,
    errorCategory: 'validation_failed' | 'token_exchange_failed' | 'conflict' | 'plan_limit' | 'persistence_failed',
    phase: 'token_exchange' | 'persistence',
  ) => {
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: provider, errorCategory, phase });
    return redirectWithError(errorCode);
  };

  let tokens: Awaited<ReturnType<typeof exchangeMailOAuthCode>>;
  try {
    tokens = await exchangeMailOAuthCode({ provider, code, redirectUri, codeVerifier: pkceVerifierForState(state) });
  } catch (err) {
    if (err instanceof MailOAuthEmailMissingError) return fail(MAIL_OAUTH_EMAIL_MISSING, 'validation_failed', 'token_exchange');
    console.error('[mail-oauth/callback] token exchange failed:', err instanceof Error ? err.message : err);
    return fail('token_exchange_failed', 'token_exchange_failed', 'token_exchange');
  }

  // The token must actually open the mailbox. Fixed provider hosts, so no
  // user-supplied host reaches the dial. A refusal means Yahoo has not given
  // the app its mail scopes: saving would make an inbox that can never read
  // mail. A network failure is not a verdict, so it does not block the
  // connect (the same rule as /auth/zoho/callback).
  try {
    const session = await openImapSession({
      host: cfg.imapHost,
      port: cfg.imapPort,
      email: tokens.email,
      authMethod: 'XOAUTH2',
      accessToken: tokens.accessToken,
    });
    await session.logout().catch(() => {});
  } catch (err) {
    if (err instanceof ImapAuthError || (err instanceof McpEmailsError && err.code === 'AUTH_FAILED')) {
      console.error('[mail-oauth/callback] IMAP refused the new token');
      return fail(MAIL_OAUTH_NO_MAIL_ACCESS, 'validation_failed', 'token_exchange');
    }
    console.warn('[mail-oauth/callback] IMAP check inconclusive:', err instanceof Error ? err.message.slice(0, 200) : String(err));
  }

  const otherProvider = await findOtherProviderInbox(db, workspaceId, tokens.email, 'imap');
  if (otherProvider.conflict) return fail(INBOX_EXISTS_OTHER_PROVIDER, 'conflict', 'persistence');

  const target = await checkConnectTarget(db, workspaceId, tokens.email, user.id, callerRole);
  if (!target.ok) {
    if (target.reason === 'not_admin') return redirectWithError(INSUFFICIENT_ROLE_REDIRECT_CODE);
    return redirectWithError(target.reason === 'owned_by_other' ? INBOX_OWNED_BY_OTHER_CODE : 'save_failed');
  }

  let approval: MailboxApproval | undefined;
  const alreadyConnected = await inboxExistsForEmail(db, workspaceId, tokens.email);
  if (!alreadyConnected) {
    const inboxLimit = await checkInboxLimit(supabase, workspaceId, db);
    if (inboxLimit.atLimit) {
      await recordInboxCapHit(workspaceId, inboxLimit);
      return fail('inbox_limit_reached', 'plan_limit', 'persistence');
    }
    const privateLimit = await checkPrivateInboxLimit({ db, workspaceId, userId: user.id });
    if (privateLimit.atLimit) return redirectWithError(PRIVATE_INBOX_LIMIT_CODE);
    if (inboxLimit.plan === 'pro') {
      const gate = await mailboxConsent({ db, workspaceId, userId: user.id, target: 'mail-oauth', token: oauthApproval(request, state) });
      if (gate.error || gate.quote) return redirectWithError('mailbox_confirmation_required');
      approval = gate.approval;
    }
  }

  const { error: upsertError } = await db.from('inboxes').upsert(
    {
      workspace_id: workspaceId,
      owner_user_id: user.id,
      provider: 'imap',
      service: provider,
      email_address: tokens.email,
      imap_username: null,
      imap_host: cfg.imapHost,
      imap_port: cfg.imapPort,
      imap_tls: true,
      imap_security: 'tls',
      smtp_host: cfg.smtpHost,
      smtp_port: cfg.smtpPort,
      smtp_tls: true,
      smtp_security: 'tls',
      imap_password: null,
      oauth_access_token: encryptToken(tokens.accessToken),
      oauth_refresh_token: encryptToken(tokens.refreshToken),
      oauth_token_expires_at: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
      oauth_scope: tokens.scope,
      status: 'active',
      last_error: null,
      deleted_at: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'workspace_id, email_address', ignoreDuplicates: false },
  );
  if (upsertError) return fail('save_failed', 'persistence_failed', 'persistence');

  await recordProductFunnelEvent(db, {
    workspaceId,
    stage: 'inbox_connection',
    outcome: 'success',
    category: provider,
    phase: 'complete',
    connectionType: alreadyConnected ? 'reconnect' : 'first_connect',
  });
  if (!alreadyConnected) after(() => syncMailboxAddonForWorkspace(workspaceId, undefined, approval).then(() => undefined));
  const { data: onboarding } = await db.from('workspaces').select('onboarding_client').eq('id', workspaceId).maybeSingle();
  const guide = new URL(clientGuidePath(onboarding?.onboarding_client), dashboard());
  guide.searchParams.set('connected', provider);
  if (await connectedInAnotherAccount(db, user.id, tokens.email)) {
    guide.searchParams.set(CONNECTED_ELSEWHERE_PARAM, '1');
  }
  return NextResponse.redirect(guide.toString());
}
