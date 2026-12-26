import { mailboxReturn } from '@/lib/mobile/mailbox-task';
import { directoryReturn, oauthApproval } from '@/lib/stripe/mailbox-oauth';
import { mailboxConsent, type MailboxApproval } from '@/lib/stripe/mailbox-consent';
import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { encryptToken } from '@/lib/crypto';
import { openImapSession, ImapAuthError, McpEmailsError } from '@/lib/email/imap';
import {
  classifyFastmailAuthError,
  exchangeFastmailCode,
  FASTMAIL_IMAP_HOST,
  FASTMAIL_SCOPES,
  FASTMAIL_SMTP_HOST,
  fastmailClientId,
  fastmailPkceVerifier,
  fetchFastmailAddress,
  type FastmailTokens,
} from '@/lib/email-providers/fastmail-oauth';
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

/** Code exchange, one JMAP session call, one IMAP sign-in and a few writes. */
export const maxDuration = 20;

/**
 * GET /auth/fastmail/callback
 *
 * Fastmail redirects here after the consent screen with `code` and `state`.
 * Mirrors /auth/zoho/callback:
 *
 *  1. Fastmail's own error (access_denied = the person declined).
 *  2. State nonce: unexpired, this provider, this user, deleted before use.
 *  3. Exact redirect_uri, then the caller's role (viewers may not connect).
 *  4. Code exchange with the PKCE verifier recomputed from the state.
 *  5. The address, from the JMAP session object (the mail scope includes
 *     JMAP core).
 *  6. One real IMAP sign-in with XOAUTH2, so an inbox is only saved if the
 *     MCP server will be able to open it.
 *  7. The same conflict, privacy and plan checks as every connect, then an
 *     upsert of a provider 'imap' / service 'fastmail' row with encrypted
 *     tokens and no password. An app-password Fastmail row for the same
 *     address becomes an OAuth row and keeps its id.
 *
 * Tokens are never logged.
 */

const DASHBOARD = `${process.env.NEXT_PUBLIC_APP_URL}/dashboard`;

function redirectWithError(errorCode: string): NextResponse {
  return NextResponse.redirect(`${DASHBOARD}?error=${errorCode}`);
}

/** The token cannot open IMAP (most likely the client's scopes). */
const FASTMAIL_IMAP_REFUSED = 'fastmail_imap_refused';

export async function GET(request: NextRequest): Promise<NextResponse> {
  return mailboxReturn(request, directoryReturn(request, await complete(request)));
}

async function complete(request: NextRequest): Promise<NextResponse> {
  const clientId = fastmailClientId();
  if (!clientId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const serviceClient = createServiceRoleClient();

  // 1. Fastmail reported an error instead of a code.
  const providerError = classifyFastmailAuthError(searchParams.get('error'));
  if (providerError === 'fastmail_cancelled') {
    await recordOAuthCallbackFailure(serviceClient, state, 'fastmail', 'provider_denied');
    return redirectWithError('cancelled');
  }
  if (providerError) {
    console.error('[fastmail/callback] provider error:', searchParams.get('error'));
    await recordOAuthCallbackFailure(serviceClient, state, 'fastmail', 'unknown');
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
    .eq('provider', 'fastmail')
    .gt('expires_at', new Date().toISOString())
    .single();
  if (stateError || !oauthState) return redirectWithError('invalid_state');
  if (oauthState.user_id !== user.id) return redirectWithError('session_mismatch');
  await supabase.from('oauth_states').delete().eq('id', oauthState.id);

  // 3. Exact redirect URI, then permission to attach a mailbox at all.
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/auth/fastmail/callback`;
  if (oauthState.redirect_uri !== redirectUri) return redirectWithError('redirect_uri_mismatch');
  const callerRole = await fetchWorkspaceRole(supabase, oauthState.workspace_id, user.id);
  if (!canManageInboxes(callerRole)) return redirectWithError(INSUFFICIENT_ROLE_REDIRECT_CODE);

  const workspaceId = oauthState.workspace_id;
  const fail = async (
    errorCategory: 'validation_failed' | 'token_exchange_failed' | 'auth_failed' | 'conflict' | 'persistence_failed',
    phase: 'token_exchange' | 'authentication' | 'persistence',
    redirectCode: string,
  ) => {
    await recordProductFunnelEvent(serviceClient, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'fastmail', errorCategory, phase });
    return redirectWithError(redirectCode);
  };

  // 4. Tokens.
  let tokens: FastmailTokens;
  try {
    tokens = await exchangeFastmailCode({ clientId, code, redirectUri, verifier: fastmailPkceVerifier(state) });
  } catch (err) {
    console.error('[fastmail/callback] token exchange failed:', err instanceof Error ? err.message : String(err));
    return fail('token_exchange_failed', 'token_exchange', 'token_exchange_failed');
  }

  // 5. The address the tokens belong to.
  let email: string | null;
  try {
    email = await fetchFastmailAddress(tokens.accessToken);
  } catch (err) {
    console.error('[fastmail/callback] session lookup failed:', err instanceof Error ? err.message : String(err));
    return fail('token_exchange_failed', 'token_exchange', 'token_exchange_failed');
  }
  if (!email) {
    console.error('[fastmail/callback] session object had no usable username');
    return fail('validation_failed', 'token_exchange', 'token_exchange_failed');
  }

  // 6. One real IMAP sign-in. A refusal means the token cannot open IMAP:
  //    saving would make an inbox that can never read mail. A network failure
  //    is not a verdict, so it does not block the connect.
  try {
    const session = await openImapSession({
      host: FASTMAIL_IMAP_HOST,
      port: 993,
      email,
      authMethod: 'XOAUTH2',
      accessToken: tokens.accessToken,
    });
    await session.logout().catch(() => {});
  } catch (err) {
    if (err instanceof ImapAuthError || (err instanceof McpEmailsError && err.code === 'AUTH_FAILED')) {
      console.error('[fastmail/callback] IMAP refused the Fastmail token (granted scope:', tokens.scope ?? 'unknown', ')');
      return fail('auth_failed', 'authentication', FASTMAIL_IMAP_REFUSED);
    }
    console.warn('[fastmail/callback] IMAP check inconclusive:', err instanceof Error ? err.message : String(err));
  }

  // 7. Conflict, privacy and plan checks, as every connect runs them.
  const otherProvider = await findOtherProviderInbox(serviceClient, workspaceId, email, 'imap');
  if (otherProvider.conflict) return fail('conflict', 'persistence', INBOX_EXISTS_OTHER_PROVIDER);

  const target = await checkConnectTarget(serviceClient, workspaceId, email, user.id, callerRole);
  if (!target.ok) {
    if (target.reason === 'not_admin') return redirectWithError(INSUFFICIENT_ROLE_REDIRECT_CODE);
    return redirectWithError(target.reason === 'owned_by_other' ? INBOX_OWNED_BY_OTHER_CODE : 'save_failed');
  }
  // Only for a sign-in started on the inbox host; false for every other state.
  if (await replacesStoredLogin(serviceClient, state, workspaceId, email)) return fail('conflict', 'persistence', INBOX_EXISTS_OTHER_LOGIN);

  let approval: MailboxApproval | undefined;
  const alreadyConnected = await inboxExistsForEmail(serviceClient, workspaceId, email);
  if (!alreadyConnected) {
    const inboxLimit = await checkInboxLimit(supabase, workspaceId, serviceClient);
    if (inboxLimit.atLimit) {
      await recordProductFunnelEvent(serviceClient, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'fastmail', errorCategory: 'plan_limit', phase: 'persistence', connectionType: 'first_connect' });
      await recordInboxCapHit(workspaceId, inboxLimit);
      return redirectWithError('inbox_limit_reached');
    }
    const privateLimit = await checkPrivateInboxLimit({ db: serviceClient, workspaceId, userId: user.id });
    if (privateLimit.atLimit) return redirectWithError(PRIVATE_INBOX_LIMIT_CODE);
    if (inboxLimit.plan === 'pro') {
      const gate = await mailboxConsent({ db: serviceClient, workspaceId: workspaceId, userId: user.id, target: 'fastmail', token: oauthApproval(request, state) });
      if (gate.error || gate.quote) return redirectWithError('mailbox_confirmation_required');
      approval = gate.approval;
    }
  }

  const { error: upsertError } = await serviceClient.from('inboxes').upsert(
    {
      workspace_id: workspaceId,
      owner_user_id: user.id,
      provider: 'imap',
      service: 'fastmail',
      email_address: email,
      imap_username: null,
      imap_host: FASTMAIL_IMAP_HOST,
      imap_port: 993,
      imap_tls: true,
      imap_security: 'tls',
      smtp_host: FASTMAIL_SMTP_HOST,
      smtp_port: 465,
      smtp_tls: true,
      smtp_security: 'tls',
      imap_password: null,
      oauth_access_token: encryptToken(tokens.accessToken),
      oauth_refresh_token: encryptToken(tokens.refreshToken),
      oauth_token_expires_at: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
      oauth_scope: tokens.scope ?? FASTMAIL_SCOPES.join(' '),
      oauth_refresh_lock_until: null,
      status: 'active',
      last_error: null,
      deleted_at: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'workspace_id, email_address', ignoreDuplicates: false },
  );
  if (upsertError) {
    console.error('[fastmail/callback] upsert failed:', upsertError.message);
    return fail('persistence_failed', 'persistence', 'save_failed');
  }

  await recordProductFunnelEvent(serviceClient, { workspaceId, stage: 'inbox_connection', outcome: 'success', category: 'fastmail', phase: 'complete', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
  if (!alreadyConnected) after(() => syncMailboxAddonForWorkspace(workspaceId, undefined, approval).then(() => undefined));
  const { data: onboarding } = await serviceClient.from('workspaces').select('onboarding_client').eq('id', workspaceId).maybeSingle();
  const guide = new URL(clientGuidePath(onboarding?.onboarding_client), DASHBOARD);
  guide.searchParams.set('connected', 'fastmail');
  if (await connectedInAnotherAccount(serviceClient, user.id, email)) {
    guide.searchParams.set(CONNECTED_ELSEWHERE_PARAM, '1');
  }
  return NextResponse.redirect(guide.toString());
}
