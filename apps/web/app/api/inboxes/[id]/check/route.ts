import { VerifiedInboxRequest } from '@/lib/inboxes/session';
import { isStaging } from '@/lib/env/app-env';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { withFreshGmailToken, verifyGmailAccess, InboxAuthError } from '@/lib/email-providers/gmail';
import { checkOutlookMailbox, OutlookAuthError } from '@/lib/email-providers/outlook';
import { OUTLOOK_NO_MAILBOX_REASON } from '@/lib/email-providers/outlook-oauth';
import { freshZohoAccessToken, ZohoAuthError } from '@/lib/email-providers/zoho';
import { zohoDataCenterForImapHost } from '@/lib/email-providers/zoho-oauth';
import {
  FastmailAuthError,
  fastmailClientId,
  isFastmailOAuthRow,
  refreshFastmailUnderLease,
} from '@/lib/email-providers/fastmail-oauth';
import { freshYahooAccessToken, isYahooOAuthRow, MailOAuthRevokedError } from '@/lib/email-providers/mail-oauth';
import { openImapSession, McpEmailsError, ImapAuthError } from '@/lib/email/imap';
import { guardMailHost } from '@/lib/email/host-guard';
import { validateSmtpCredential } from '@/lib/email/validate-smtp';
import { legacySecurityForPort } from '@/lib/email/connection-config';
import {
  mailRelayConfigFromEnv,
  MailRelayTargetRefusedError,
  MailRelayUnavailableError,
  openMailRelayTunnel,
} from '@/lib/email/mail-relay';
import { explainAuthFailure } from '@/lib/email/auth-failure';
import { isIP } from 'net';
import {
  describeDirectFailure,
  learnRelayHost,
  RELAYED_TRANSPORTS,
  recordRelayUse,
  refreshLearnedRelayHosts,
  relayRouteForHost,
  shouldTryRelayAfter,
} from '@/lib/email/relay-fallback';
import type { Tables } from '@/types/database.types';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { normalizeRelayMode } from '@/lib/email/relay-mode';
import {
  canManageInboxes,
  fetchWorkspaceRole,
  insufficientRoleBody,
} from '@/lib/workspace/roles';

/**
 * POST /api/inboxes/[id]/check
 *
 * Verifies that an inbox's stored credentials still grant access right now.
 * This is the action behind the "Check connection" button on the Inboxes page.
 *
 * For OAuth inboxes (Gmail / Outlook / Fastmail): refresh the access token if
 * it is near expiry (which also detects a revoked refresh token), then make a
 * lightweight authenticated request to the provider to confirm the token is
 * still accepted server-side.
 *
 * For Fastmail app-password (IMAP) inboxes: open an IMAP session and log out.
 *
 * For a send-only (SMTP-only) inbox: authenticate to the SMTP server without
 * sending anything. There is no IMAP server to log in to, and answering
 * "Unsupported provider" for a mailbox that works was the old behaviour.
 *
 * Three outcomes:
 *  - healthy  → status set to 'active', last_error cleared, last_sync_at stamped.
 *  - rejected → status set to 'error', last_error set (user must reconnect).
 *  - inconclusive (network / provider outage) → status left unchanged; the
 *    client is told to try again rather than flipping a working inbox to error.
 */

const RECONNECT_HINT = 'Reconnect this inbox to restore access.';

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id: inboxId } = await params;

  if (!inboxId || typeof inboxId !== 'string' || inboxId.length > 100) {
    return NextResponse.json({ error: 'Invalid inbox ID.' }, { status: 400 });
  }

  const verified = _request instanceof VerifiedInboxRequest ? _request.account : null;
  const supabase = verified?.supabase ?? await createClient();

  // 1. Authenticate the requesting user.
  const {
    data: { user },
    error: authError,
  } = verified ? { data: { user: verified.user }, error: null } : await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  // 2. Authorize through the RLS-scoped client. The inboxes SELECT policy only
  //    returns rows in the caller's workspaces that are not soft-deleted, so a
  //    returned row proves membership, and it is correct even when the user
  //    belongs to several workspaces. Only non-secret columns: authenticated
  //    cannot read the encrypted credentials at all (20261016160200).
  const { data: visible, error: fetchError } = await supabase
    .from('inboxes')
    .select('id, workspace_id')
    .eq('id', inboxId)
    .is('deleted_at', null)
    .single();

  if (fetchError || !visible || (verified && visible.workspace_id !== verified.workspaceId)) {
    return NextResponse.json({ error: 'Inbox not found.' }, { status: 404 });
  }

  const workspaceId = visible.workspace_id;

  // 3. Membership is not permission. This handler decrypts the stored
  //    credentials, dials the stored host and rewrites the inbox's status for
  //    everyone in the workspace. It sits with connect / disconnect on the
  //    operator side of the line (lib/workspace/roles.ts); viewers are read
  //    only, and the dashboard disables the button for them.
  const callerRole = await fetchWorkspaceRole(supabase, workspaceId, user.id);
  if (!canManageInboxes(callerRole)) {
    return NextResponse.json(
      insufficientRoleBody('Workspace viewers cannot run a connection check.'),
      { status: 403 },
    );
  }

  // 3b. The full row, credentials included, through the service-role client,
  //     scoped to the id AND the workspace step 2 authorized. The credentials
  //     never leave this handler.
  const service = createServiceRoleClient();
  const { data: inbox, error: rowError } = await service
    .from('inboxes')
    .select('*')
    .eq('id', inboxId)
    .eq('workspace_id', workspaceId)
    .is('deleted_at', null)
    .single<Tables<'inboxes'>>();

  if (rowError || !inbox) {
    return NextResponse.json({ error: 'Inbox not found.' }, { status: 404 });
  }

  // No real credential or remote endpoint exists for this transport.
  if (inbox.smtp_host === 'sink.store-review.invalid' && inbox.imap_password === 'store-review-no-credential-v1') {
    return NextResponse.json({
      ok: inbox.status === 'active', status: inbox.status, lastError: null,
      message: 'Isolated review mailbox. Messages are never delivered.',
    });
  }

  // 4. Run the credential check. `healthy` is null while inconclusive.
  let healthy: boolean | null = null;
  let reason: string | null = null;

  const isAppPassword =
    !!inbox.imap_host && !!inbox.imap_password && !inbox.oauth_access_token;
  const isSendOnly =
    !inbox.imap_host && !!inbox.smtp_host && !!inbox.imap_password && !inbox.oauth_access_token;

  // Hosts the relay registry learned are checked through the relay, like the
  // relay-only list (relay-fallback.ts). Best-effort and bounded
  // (RELAY_REGISTRY_TIMEOUT_MS): a failed read leaves the previous list in place.
  if ((isAppPassword || isSendOnly) && mailRelayConfigFromEnv()) {
    await refreshLearnedRelayHosts(service);
  }

  // Sign in with Zoho: an IMAP row with OAuth tokens and no password
  // (lib/email-providers/zoho-oauth.ts).
  const isZohoOAuth =
    inbox.provider === 'imap' &&
    !inbox.imap_password &&
    !!inbox.oauth_refresh_token &&
    zohoDataCenterForImapHost(inbox.imap_host) !== null;
  // Sign in with Yahoo (Yahoo and AOL): same shape on the Yahoo/AOL hosts
  // (lib/email-providers/mail-oauth.ts).
  const isYahooOAuth = isYahooOAuthRow(inbox);

  // Sign in with Fastmail: same shape, but its refresh tokens rotate, so a
  // refresh here takes the same row lease as the MCP server
  // (lib/email-providers/fastmail-oauth.ts).
  const isFastmailOAuth = isFastmailOAuthRow(inbox);

  try {
    if (isFastmailOAuth) {
      const clientId = fastmailClientId();
      if (!clientId) throw new FastmailAuthError('FASTMAIL_CLIENT_ID is not configured', false);
      const accessToken = await refreshFastmailUnderLease({
        clientId,
        decrypt: decryptToken,
        encrypt: encryptToken,
        store: {
          reload: async () => {
            const { data } = await service
              .from('inboxes')
              .select('oauth_access_token, oauth_refresh_token, oauth_token_expires_at')
              .eq('id', inboxId)
              .eq('workspace_id', workspaceId)
              .maybeSingle();
            return data;
          },
          claim: async (expected, untilIso, nowIso) => {
            const { data } = await service
              .from('inboxes')
              .update({ oauth_refresh_lock_until: untilIso })
              .eq('id', inboxId)
              .eq('workspace_id', workspaceId)
              .eq('oauth_refresh_token', expected)
              .or(`oauth_refresh_lock_until.is.null,oauth_refresh_lock_until.lt."${nowIso}"`)
              .select('id');
            return (data ?? []).length === 1;
          },
          commit: async (expected, patch) => {
            const { data } = await service
              .from('inboxes')
              .update({ ...patch, oauth_refresh_lock_until: null, updated_at: new Date().toISOString() })
              .eq('id', inboxId)
              .eq('workspace_id', workspaceId)
              .eq('oauth_refresh_token', expected)
              .select('id');
            return (data ?? []).length === 1;
          },
          release: async (expected) => {
            await service
              .from('inboxes')
              .update({ oauth_refresh_lock_until: null })
              .eq('id', inboxId)
              .eq('workspace_id', workspaceId)
              .eq('oauth_refresh_token', expected);
          },
        },
      });
      const session = await openImapSession({
        host: inbox.imap_host!,
        port: inbox.imap_port ?? 993,
        email: inbox.email_address,
        relayMode: normalizeRelayMode(inbox.relay_mode),
        authMethod: 'XOAUTH2',
        accessToken,
      });
      await session.logout();
      healthy = true;
    } else if (isZohoOAuth) {
      const { accessToken, patch } = await freshZohoAccessToken(inbox);
      if (patch) {
        await service.from('inboxes').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', inboxId).eq('workspace_id', workspaceId);
      }
      const session = await openImapSession({
        host: inbox.imap_host!,
        port: inbox.imap_port ?? 993,
        email: inbox.email_address,
        // The connection route (lib/email/relay-mode.ts): the check dials the
        // way the edge function will.
        relayMode: normalizeRelayMode(inbox.relay_mode),
        authMethod: 'XOAUTH2',
        accessToken,
      });
      await session.logout();
      healthy = true;
    } else if (isYahooOAuth) {
      const { accessToken, patch } = await freshYahooAccessToken(inbox);
      if (patch) {
        await service.from('inboxes').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', inboxId).eq('workspace_id', workspaceId);
      }
      const session = await openImapSession({
        host: inbox.imap_host!,
        port: inbox.imap_port ?? 993,
        email: inbox.email_address,
        relayMode: normalizeRelayMode(inbox.relay_mode),
        authMethod: 'XOAUTH2',
        accessToken,
      });
      await session.logout();
      healthy = true;
    } else if (isAppPassword) {
      // SSRF guard on a STORED host. The row was written by a request body, and
      // rows predating the guard were never checked at all; a name that was a
      // real mail host when it was saved can also be repointed at 127.0.0.1 or
      // 169.254.169.254 afterwards, and this button is a user-triggered way to
      // make the function dial it.
      //
      // Answered as a 422 rather than by flipping the inbox to 'error': a DNS
      // answer is transient, and a momentary bad resolution must not persist a
      // permanent failure onto an inbox that is otherwise fine.
      const guard = await guardMailHost(inbox.imap_host!, {
        protocol: 'imap',
        port: inbox.imap_port ?? 993,
      });
      if (!guard.ok) {
        return NextResponse.json({ error: guard.message, error_code: guard.code }, { status: 422 });
      }
      const session = await openImapSession({
        host: inbox.imap_host!,
        // Dial the address the guard approved, not the name: re-resolving here
        // would reopen the rebinding window the check just closed.
        pinnedAddress: guard.address,
        port: inbox.imap_port ?? 993,
        email: inbox.email_address,
        // The connection route (lib/email/relay-mode.ts): the check dials the
        // way the edge function will.
        relayMode: normalizeRelayMode(inbox.relay_mode),
        authMethod: 'PLAIN',
        appPassword: decryptToken(inbox.imap_password!),
      });
      await session.logout();
      healthy = true;
    } else if (isSendOnly) {
      const smtpHost = inbox.smtp_host!;
      // A host that refuses this app's own address (relay-only, or learned by
      // the relay registry) is checked the way it was connected: through the
      // relay, on the one transport it carries (see relay-fallback.ts).
      const relay = relayRouteForHost(smtpHost, 'smtp') ? mailRelayConfigFromEnv() : null;
      const smtpPort = relay ? RELAYED_TRANSPORTS.smtp.port : inbox.smtp_port ?? 465;
      // Same SSRF guard as the IMAP branch, on the host this branch dials.
      const guard = await guardMailHost(smtpHost, { protocol: 'smtp', port: smtpPort });
      if (!guard.ok) {
        return NextResponse.json({ error: guard.message, error_code: guard.code }, { status: 422 });
      }
      const password = decryptToken(inbox.imap_password!);
      let relayDown = false;
      const viaRelay = (config: NonNullable<ReturnType<typeof mailRelayConfigFromEnv>>) =>
        validateSmtpCredential({
          host: smtpHost,
          port: RELAYED_TRANSPORTS.smtp.port,
          email: inbox.email_address,
          username: inbox.imap_username || undefined,
          password,
          security: RELAYED_TRANSPORTS.smtp.security,
          timeoutMs: 15_000,
          tunnel: async () => {
            try {
              return await openMailRelayTunnel(config, smtpHost, RELAYED_TRANSPORTS.smtp.port);
            } catch (err) {
              if (err instanceof MailRelayUnavailableError && !(err instanceof MailRelayTargetRefusedError)) {
                relayDown = true;
              }
              throw err;
            }
          },
        });
      let result = relay
        ? await viaRelay(relay)
        : await validateSmtpCredential({
            host: smtpHost,
            pinnedAddress: guard.address,
            port: smtpPort,
            email: inbox.email_address,
            username: inbox.imap_username || undefined,
            password,
            security:
              inbox.smtp_security === 'starttls' || inbox.smtp_security === 'tls'
                ? inbox.smtp_security
                : legacySecurityForPort(smtpPort, 'smtp'),
          });
      // The same one relay retry the connect form gives (relay-fallback.ts): a
      // host that refuses this app's address, such as Telenor's "threshold
      // limitation", would otherwise read as a rejected password here.
      const fallbackRelay = relay ? null : mailRelayConfigFromEnv();
      const authReason =
        !result.ok && result.code === 'AUTH_FAILED'
          ? explainAuthFailure({
              detail: result.detail,
              email: inbox.email_address,
              host: smtpHost,
              secret: password,
              usernameProvided: Boolean(inbox.imap_username),
            }).reason
          : null;
      if (!result.ok && fallbackRelay && !isIP(smtpHost) && shouldTryRelayAfter(result, authReason)) {
        const startedMs = Date.now();
        const retried = await viaRelay(fallbackRelay);
        await recordRelayUse(service, {
          protocol: 'smtp',
          host: smtpHost,
          route: 'fallback',
          outcome: retried.ok ? 'ok' : relayDown ? 'relay_down' : 'host_refused',
          ms: Date.now() - startedMs,
          detail: retried.ok ? null : describeDirectFailure(retried),
        });
        if (retried.ok) {
          await learnRelayHost(service, smtpHost, 'smtp', describeDirectFailure(result));
          result = retried;
        } else if (!relayDown && retried.code === 'AUTH_FAILED') {
          // The relayed attempt reached the server and it judged the password.
          result = retried;
        }
      }
      if (result.ok) {
        healthy = true;
      } else if (result.code === 'AUTH_FAILED') {
        healthy = false;
        reason = `The SMTP server rejected the saved password. ${RECONNECT_HINT}`;
      } else {
        // Anything short of a rejected login is inconclusive, as for IMAP.
        throw new Error(result.message);
      }
    } else if (inbox.provider === 'gmail') {
      const token = await withFreshGmailToken(inbox);
      healthy = await verifyGmailAccess(token);
      if (!healthy) reason = `Google rejected the saved access. ${RECONNECT_HINT}`;
    } else if (inbox.provider === 'outlook') {
      // checkOutlookMailbox refreshes once and re-probes on a 401, and reads
      // a 401 that survives a fresh token as 'no_mailbox': an account with no
      // Exchange Online mailbox gets a valid token and a 401 on every mailbox
      // call. Only a failed refresh (invalid_grant) means the saved sign-in is
      // dead, and that arrives as an OutlookAuthError in the catch below.
      const access = await checkOutlookMailbox(inbox);
      healthy = access === 'ok';
      // A 403 or a missing mailbox come back identically after a reconnect, so
      // telling the user to reconnect would send them round in a loop; name the
      // real cause.
      if (access === 'unauthorized') {
        reason = `Microsoft rejected the saved access. ${RECONNECT_HINT}`;
      } else if (access === 'forbidden') {
        reason =
          'Microsoft accepted the sign-in but refused access to this mailbox. ' +
          'An administrator of this Microsoft 365 organisation may be blocking mailbox access for this app.';
      } else if (access === 'no_mailbox') {
        reason = OUTLOOK_NO_MAILBOX_REASON;
      }
    } else {
      return NextResponse.json(
        { error: `Unsupported provider: ${inbox.provider}` },
        { status: 422 }
      );
    }
  } catch (err) {
    // An auth-class error is a definitive failure: the credentials are no
    // longer valid and the user must reconnect. The token-refresh helpers
    // already mark the inbox as errored in the database for these cases.
    if (
      err instanceof InboxAuthError ||
      err instanceof OutlookAuthError ||
      err instanceof ZohoAuthError ||
      (err instanceof FastmailAuthError && err.permanent) ||
      err instanceof MailOAuthRevokedError ||
      err instanceof ImapAuthError ||
      (err instanceof McpEmailsError &&
        (err.code === 'AUTH_FAILED' ||
          err.code === 'AUTH_TOKEN_EXPIRED' ||
          err.code === 'AUTH_SCOPE_INSUFFICIENT'))
    ) {
      healthy = false;
      reason = isAppPassword
        ? `The app password was rejected. ${RECONNECT_HINT}`
        : `The saved sign-in is no longer valid. ${RECONNECT_HINT}`;
    } else {
      // Network / TLS / provider-outage errors are inconclusive: leave the
      // inbox status untouched and ask the user to retry.
      if (isStaging()) console.error('[check-inbox] operation failed');
      else console.error(`[check-inbox] Inconclusive check for inbox ${inboxId}:`, (err as Error).message);
      return NextResponse.json({
        ok: false,
        transient: true,
        status: inbox.status,
        lastError: inbox.last_error ?? null,
        message: 'Could not reach the mail provider. Please try again.',
      });
    }
  }

  const now = new Date().toISOString();

  // The status writes go through the service-role client: authenticated has no
  // UPDATE on inboxes (20261016160200). Scoped to id AND workspace_id.
  if (healthy) {
    await service
      .from('inboxes')
      .update({ status: 'active', last_error: null, last_sync_at: now, updated_at: now })
      .eq('id', inboxId)
      .eq('workspace_id', workspaceId);

    const { data: claimed } = await service.from('workspaces').update({ onboarding_connection_verified_at: now }).eq('id', workspaceId).is('onboarding_connection_verified_at', null).select('id');
    const category = (inbox.provider === 'imap' ? 'generic_imap' : inbox.provider) as Parameters<typeof recordProductFunnelEvent>[1]['category'];
    if (claimed?.length) await recordProductFunnelEvent(service, { workspaceId, stage: 'connection_verified', outcome: 'success', category });

    return NextResponse.json({
      ok: true,
      status: 'active',
      lastError: null,
      message: 'Connection is healthy.',
    });
  }

  // Definitive failure: ensure the row reflects the errored state. (OAuth
  // refresh-token failures are already persisted by the provider helper; this
  // also covers live-ping rejections and IMAP auth failures.)
  await service
    .from('inboxes')
    .update({ status: 'error', last_error: reason, updated_at: now })
    .eq('id', inboxId)
    .eq('workspace_id', workspaceId);

  return NextResponse.json({
    ok: false,
    status: 'error',
    lastError: reason,
    message: reason ?? `Connection check failed. ${RECONNECT_HINT}`,
  });
}
