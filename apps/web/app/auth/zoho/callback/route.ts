import { mailboxReturn } from '@/lib/mobile/mailbox-task';
import { directoryReturn, oauthApproval } from '@/lib/stripe/mailbox-oauth';
import { mailboxConsent, type MailboxApproval } from '@/lib/stripe/mailbox-consent';
import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { encryptToken } from '@/lib/crypto';
import { openImapSession, ImapAuthError, McpEmailsError } from '@/lib/email/imap';
import { exchangeZohoCode, fetchZohoMailbox, ZohoAuthError, type ZohoTokens } from '@/lib/email-providers/zoho';
import {
  classifyZohoAuthError,
  ZOHO_SCOPES,
  zohoDataCenterFromCallback,
  zohoHostsFor,
  zohoOAuthConfigured,
} from '@/lib/email-providers/zoho-oauth';
import { findOtherProviderInbox, INBOX_EXISTS_OTHER_PROVIDER } from '@/lib/inboxes/provider-conflict';
import { INBOX_EXISTS_OTHER_LOGIN, replacesStoredLogin } from '@/lib/inbox-host/provider-state';
import { checkInboxLimit, inboxExistsForEmail } from '@/lib/plans/check-inbox-limit';
import { checkConnectTarget, INBOX_OWNED_BY_OTHER_CODE, PRIVATE_INBOX_LIMIT_CODE } from '@/lib/inboxes/visibility';
import { checkPrivateInboxLimit } from '@/lib/plans/check-private-inbox-limit';
import { recordInboxCapHit } from '@/lib/plans/inbox-cap-events';
import { syncMailboxAddonForWorkspace } from '@/lib/stripe/mailbox-addon';
import { canManageInboxes, fetchWorkspaceRole, INSUFFICIENT_ROLE_REDIRECT_CODE } from '@/lib/workspace/roles';
import { recordOAuthCallbackFailure, recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { clientGuidePath } from '@/lib/onboarding/state';
import { connectedInAnotherAccount, CONNECTED_ELSEWHERE_PARAM } from '@/lib/accounts/other-accounts';

/** Code exchange, one REST call, one IMAP sign-in and a few writes. */
export const maxDuration = 20;

/**
 * GET /auth/zoho/callback
 *
 * Zoho redirects here after the consent screen, with `code`, `state`,
 * `location` and `accounts-server`. Mirrors /auth/outlook/callback:
 *
 *  1. Zoho's own error (access_denied = the person declined).
 *  2. State nonce: unexpired, this provider, this user, deleted before use.
 *  3. Exact redirect_uri, then the caller's role (viewers may not connect).
 *  4. The data center from `accounts-server`, ONLY through the allow-list in
 *     zoho-oauth.ts: the code is redeemed there with our client secret, so a
 *     forged value must never be dialled.
 *  5. Code exchange (access + refresh token), then the mailbox from the REST
 *     account list: its address, and whether IMAP access is on (Zoho's free
 *     plan has no IMAP; a paid plan can switch it off).
 *  6. One real IMAP sign-in with XOAUTH2, so an inbox is only saved if the
 *     MCP server will be able to open it.
 *  7. The same conflict, privacy and plan checks as every connect, then an
 *     upsert of a provider 'imap' / service 'zoho' row with encrypted tokens
 *     and no password.
 *
 * Tokens are never logged.
 */

const DASHBOARD = `${process.env.NEXT_PUBLIC_APP_URL}/dashboard`;

function redirectWithError(errorCode: string): NextResponse {
  return NextResponse.redirect(`${DASHBOARD}?error=${errorCode}`);
}

/** The redirect code for a Zoho account whose IMAP the connection cannot use. */
const ZOHO_IMAP_UNAVAILABLE = 'zoho_imap_disabled';

export async function GET(request: NextRequest): Promise<NextResponse> {
  return mailboxReturn(request, directoryReturn(request, await complete(request)));
}

async function complete(request: NextRequest): Promise<NextResponse> {
  if (!zohoOAuthConfigured()) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const serviceClient = createServiceRoleClient();

  // 1. Zoho reported an error instead of a code.
  const providerError = classifyZohoAuthError(searchParams.get('error'));
  if (providerError === 'zoho_cancelled') {
    await recordOAuthCallbackFailure(serviceClient, state, 'zoho', 'provider_denied');
    return redirectWithError('cancelled');
  }
  if (providerError) {
    await recordOAuthCallbackFailure(serviceClient, state, 'zoho', 'unknown');
    return redirectWithError('oauth_error');
  }
  if (!code || !state) return redirectWithError('invalid_callback');

  // 2. Same browser, same user, single-use state.
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return redirectWithError('session_expired');

  const { data: oauthState, error: stateError } = await supabase
    .from('oauth_states')
    .select('*')
    .eq('state', state)
    .eq('provider', 'zoho')
    .gt('expires_at', new Date().toISOString())
    .single();
  if (stateError || !oauthState) return redirectWithError('invalid_state');
  if (oauthState.user_id !== user.id) return redirectWithError('session_mismatch');
  await supabase.from('oauth_states').delete().eq('id', oauthState.id);

  // 3. Exact redirect URI, then permission to attach a mailbox at all.
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/auth/zoho/callback`;
  if (oauthState.redirect_uri !== redirectUri) return redirectWithError('redirect_uri_mismatch');
  const callerRole = await fetchWorkspaceRole(supabase, oauthState.workspace_id, user.id);
  if (!canManageInboxes(callerRole)) return redirectWithError(INSUFFICIENT_ROLE_REDIRECT_CODE);

  const workspaceId = oauthState.workspace_id;
  const fail = async (
    errorCategory: 'validation_failed' | 'token_exchange_failed' | 'auth_failed' | 'conflict' | 'persistence_failed',
    phase: 'token_exchange' | 'authentication' | 'persistence',
    redirectCode: string,
  ) => {
    await recordProductFunnelEvent(serviceClient, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'zoho', errorCategory, phase });
    return redirectWithError(redirectCode);
  };

  // 4. The person's data center, from the allow-list only.
  const dataCenter = zohoDataCenterFromCallback(searchParams.get('accounts-server'), searchParams.get('location'));
  if (!dataCenter) {
    console.error('[zoho/callback] unknown data center on the callback');
    return fail('validation_failed', 'token_exchange', 'oauth_error');
  }

  // 5. Tokens, then the mailbox they belong to.
  //    A Zoho account without a Zoho Mail mailbox signs in fine and then
  //    fails the lookup (HTTP 500, or no ZOHO_ACCOUNT in the list):
  //    fetchZohoMailbox answers null for both, and that is zoho_no_mailbox,
  //    not a token failure. Errors carry the HTTP status, never a token.
  let tokens: ZohoTokens;
  try {
    tokens = await exchangeZohoCode(code, redirectUri, dataCenter);
  } catch (err) {
    console.error('[zoho/callback] token exchange failed:', err instanceof Error ? err.message : String(err));
    return fail('token_exchange_failed', 'token_exchange', 'token_exchange_failed');
  }
  let mailbox;
  try {
    mailbox = await fetchZohoMailbox(tokens.accessToken, dataCenter);
  } catch (err) {
    console.error('[zoho/callback] account lookup failed:', err instanceof Error ? err.message : String(err));
    return fail('token_exchange_failed', 'token_exchange', 'token_exchange_failed');
  }
  if (!mailbox) {
    console.warn(`[zoho/callback] no Zoho Mail mailbox at data center ${dataCenter.location}`);
    return fail('validation_failed', 'token_exchange', 'zoho_no_mailbox');
  }
  if (!mailbox.imapAvailable) return fail('validation_failed', 'authentication', ZOHO_IMAP_UNAVAILABLE);

  // 6. One real IMAP sign-in. A refusal here means the token cannot open
  //    IMAP (switched off, or the plan has none): saving would make an inbox
  //    that can never read mail. A network failure is not a verdict, so it
  //    does not block the connect; the MCP server retries on first use.
  const { imapHost, smtpHost } = zohoHostsFor(dataCenter, mailbox.email);
  try {
    const session = await openImapSession({
      host: imapHost,
      port: 993,
      email: mailbox.email,
      authMethod: 'XOAUTH2',
      accessToken: tokens.accessToken,
    });
    await session.logout().catch(() => {});
  } catch (err) {
    if (err instanceof ImapAuthError || err instanceof ZohoAuthError || (err instanceof McpEmailsError && err.code === 'AUTH_FAILED')) {
      console.error('[zoho/callback] IMAP refused the Zoho token');
      return fail('auth_failed', 'authentication', ZOHO_IMAP_UNAVAILABLE);
    }
    console.warn('[zoho/callback] IMAP check inconclusive:', err instanceof Error ? err.message : String(err));
  }

  // 7. Conflict, privacy and plan checks, as every connect runs them.
  const otherProvider = await findOtherProviderInbox(serviceClient, workspaceId, mailbox.email, 'imap');
  if (otherProvider.conflict) return fail('conflict', 'persistence', INBOX_EXISTS_OTHER_PROVIDER);

  const target = await checkConnectTarget(serviceClient, workspaceId, mailbox.email, user.id, callerRole);
  if (!target.ok) {
    if (target.reason === 'not_admin') return redirectWithError(INSUFFICIENT_ROLE_REDIRECT_CODE);
    return redirectWithError(target.reason === 'owned_by_other' ? INBOX_OWNED_BY_OTHER_CODE : 'save_failed');
  }
  // Only for a sign-in started on the inbox host; false for every other state.
  if (await replacesStoredLogin(serviceClient, state, workspaceId, mailbox.email)) return fail('conflict', 'persistence', INBOX_EXISTS_OTHER_LOGIN);

  let approval: MailboxApproval | undefined;
  const alreadyConnected = await inboxExistsForEmail(serviceClient, workspaceId, mailbox.email);
  if (!alreadyConnected) {
    const inboxLimit = await checkInboxLimit(supabase, workspaceId, serviceClient);
    if (inboxLimit.atLimit) {
      await recordProductFunnelEvent(serviceClient, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'zoho', errorCategory: 'plan_limit', phase: 'persistence', connectionType: 'first_connect' });
      await recordInboxCapHit(workspaceId, inboxLimit);
      return redirectWithError('inbox_limit_reached');
    }
    const privateLimit = await checkPrivateInboxLimit({ db: serviceClient, workspaceId, userId: user.id });
    if (privateLimit.atLimit) return redirectWithError(PRIVATE_INBOX_LIMIT_CODE);
    if (inboxLimit.plan === 'pro') {
      const gate = await mailboxConsent({ db: serviceClient, workspaceId: workspaceId, userId: user.id, target: 'zoho', token: oauthApproval(request, state) });
      if (gate.error || gate.quote) return redirectWithError('mailbox_confirmation_required');
      approval = gate.approval;
    }
  }

  // An app-password Zoho row for the same address becomes an OAuth row: the
  // password is cleared, the UUID is kept (upsert on workspace + address).
  const { error: upsertError } = await serviceClient.from('inboxes').upsert(
    {
      workspace_id: workspaceId,
      owner_user_id: user.id,
      provider: 'imap',
      service: 'zoho',
      email_address: mailbox.email,
      imap_username: null,
      imap_host: imapHost,
      imap_port: 993,
      imap_tls: true,
      imap_security: 'tls',
      // Stored so the row reads as send-and-receive. Sending goes through the
      // Zoho Mail REST API (Zoho SMTP has no XOAUTH2), never this host.
      smtp_host: smtpHost,
      smtp_port: 465,
      smtp_tls: true,
      smtp_security: 'tls',
      imap_password: null,
      oauth_access_token: encryptToken(tokens.accessToken),
      oauth_refresh_token: encryptToken(tokens.refreshToken),
      oauth_token_expires_at: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
      oauth_scope: tokens.scope ?? ZOHO_SCOPES.join(','),
      status: 'active',
      last_error: null,
      deleted_at: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'workspace_id, email_address', ignoreDuplicates: false },
  );
  if (upsertError) {
    console.error('[zoho/callback] upsert failed:', upsertError.message);
    return fail('persistence_failed', 'persistence', 'save_failed');
  }

  await recordProductFunnelEvent(serviceClient, { workspaceId, stage: 'inbox_connection', outcome: 'success', category: 'zoho', phase: 'complete', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
  if (!alreadyConnected) after(() => syncMailboxAddonForWorkspace(workspaceId, undefined, approval).then(() => undefined));
  const { data: onboarding } = await serviceClient.from('workspaces').select('onboarding_client').eq('id', workspaceId).maybeSingle();
  const guide = new URL(clientGuidePath(onboarding?.onboarding_client), DASHBOARD);
  guide.searchParams.set('connected', 'zoho');
  if (await connectedInAnotherAccount(serviceClient, user.id, mailbox.email)) {
    guide.searchParams.set(CONNECTED_ELSEWHERE_PARAM, '1');
  }
  return NextResponse.redirect(guide.toString());
}
