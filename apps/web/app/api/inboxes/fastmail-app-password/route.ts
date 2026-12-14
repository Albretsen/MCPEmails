import { isStaging } from '@/lib/env/app-env';
import { mailboxConsent, type MailboxApproval } from '@/lib/stripe/mailbox-consent';
import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { encryptToken } from '@/lib/crypto';
import { checkInboxLimit, inboxExistsForEmail, inboxLimitErrorBody } from '@/lib/plans/check-inbox-limit';
import { checkConnectTarget, inboxOwnedByOtherBody, privateInboxLimitErrorBody } from '@/lib/inboxes/visibility';
import { checkPrivateInboxLimit } from '@/lib/plans/check-private-inbox-limit';
import { recordInboxCapHit } from '@/lib/plans/inbox-cap-events';
import { syncMailboxAddonForWorkspace } from '@/lib/stripe/mailbox-addon';
import { findOtherProviderInbox, otherProviderErrorBody } from '@/lib/inboxes/provider-conflict';
import { validateImapCredential } from '@/lib/email/validate-imap';
import { validateSmtpCredential } from '@/lib/email/validate-smtp';
import { detectTransport, transportPlan } from '@/lib/email/transport-autodetect';
import { guardMailHost } from '@/lib/email/host-guard';
import { findConflictingInbox } from '@/lib/email/imap-login-collision';
import { explainAuthFailure } from '@/lib/email/auth-failure';
import { captureError } from '@/lib/errors/capture';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { canManageInboxes, fetchWorkspaceRole, insufficientRoleBody, mailboxManageRefusal } from '@/lib/workspace/roles';
import { connectedInAnotherAccount } from '@/lib/accounts/other-accounts';

// ---------------------------------------------------------------------------
// Route config
// ---------------------------------------------------------------------------

/**
 * Validating the app password requires a live IMAP round trip to Fastmail
 * before anything is persisted, which can be slow.
 *
 * Declared here rather than in a `functions` block in vercel.json: the Vercel
 * project's Root Directory is apps/web, so a repo-root vercel.json is never
 * loaded and its maxDuration values silently do nothing.
 */
export const maxDuration = 60;

/**
 * POST /api/inboxes/fastmail-app-password
 *
 * Connects a Fastmail inbox using an app password (as an alternative to OAuth).
 * The handler:
 *
 *  1. Validates the authenticated user and resolves their workspace.
 *  2. Sanitises and validates the submitted email + app password fields.
 *  3. Opens a TLS socket to imap.fastmail.com:993 and attempts AUTH PLAIN via
 *     the shared `validateImapCredential` helper. If authentication fails the
 *     request is rejected with a 422 and no data is persisted.
 *  4. AES-256-GCM encrypts the app password before any database write.
 *  5. Upserts the inbox row (conflict target: workspace_id + email_address)
 *     so reconnection reuses the same UUID, preserving activity_log references.
 *
 * Security:
 *  - The app password is never logged.
 *  - The plaintext app password is only held in memory for the duration of
 *    the IMAP validation call and the encryptToken call.
 *  - The encrypted value is stored in imap_password; oauth_* columns are NULL.
 *
 * References:
 *   Documents/Architecture/email-provider-oauth-flows.md §4 (app-password section)
 *   Documents/Architecture/imap-smtp-connection-management.md §5 (Fastmail)
 */

const FASTMAIL_IMAP_HOST = 'imap.fastmail.com';
const FASTMAIL_IMAP_PORT = 993;
const FASTMAIL_SMTP_HOST = 'smtp.fastmail.com';
const FASTMAIL_SMTP_PORT = 465;

/**
 * Fastmail-specific override for the AUTH_FAILED message; all other codes fall
 * back to the validator's provider-neutral message. Includes the username hint
 * for custom-domain accounts whose IMAP login differs from their email address,
 * keeping parity with the generic provider message.
 */
const FASTMAIL_AUTH_FAILED_MESSAGE =
  'Fastmail needs an app password, not your main password. ' +
  'Custom domains may also need a separate IMAP username.';

export async function POST(request: NextRequest): Promise<NextResponse> {
  // 1. Verify the user is authenticated.
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  // The dashboard can only tell an expired session from a broken mail server if
  // this answer is machine-readable. Without a code it fell through to the
  // client's generic "Connection failed. Please try again.", which is advice
  // that can never work: the fix is signing in again, and the user retried the
  // mailbox instead. The `error` sentence is unchanged.
  if (userError || !user) {
    return NextResponse.json({ error: 'Unauthorized', error_code: 'session_expired' }, { status: 401 });
  }

  // 2. Resolve the active workspace (cookie-aware, multi-workspace safe).
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);

  if (!workspaceId) {
  // Same reason as the 401 above: a code the client can turn into a sentence
  // about the workspace rather than about the mail server.
    return NextResponse.json({ error: 'Workspace not found.', error_code: 'workspace_not_found' }, { status: 403 });
  }
  // 2b. Membership is not permission. resolveActiveWorkspaceId only proves the
  //     caller belongs to this workspace, and connecting a mailbox attaches a
  //     live credential that every other member of the workspace can then use
  //     through the MCP server. A real `viewer` member of somebody else's
  //     workspace was proven against production to get past authorization on
  //     the sibling generic-IMAP route, which answered 422 on credential
  //     validation: an answer from well beyond the point where it should have
  //     been refused. This route had the identical gap (the same membership-
  //     only check, no role consulted). Viewers are read-only.
  //     This runs before any funnel event and before any network
  //     call to a mail host, so a refused caller costs nothing and leaves no
  //     trace that would count as a real connection attempt.
  const callerRole = await fetchWorkspaceRole(supabase, workspaceId, user.id);
  if (!canManageInboxes(callerRole)) {
    return NextResponse.json(
      insufficientRoleBody('Workspace viewers cannot connect an inbox.'),
      { status: 403 },
    );
  }

  const db = createServiceRoleClient();

  // 3. Parse and validate the request body.
  let email: string;
  let appPassword: string;

  try {
    const body = (await request.json()) as { email?: unknown; appPassword?: unknown };
    email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    appPassword = typeof body.appPassword === 'string' ? body.appPassword.trim() : '';
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  if (!email || !email.includes('@')) {
    return NextResponse.json({ error: 'A valid email address is required.' }, { status: 422 });
  }

  // Two different situations, and the client can only say the right thing about
  // either if they are separated. An empty value is a field the user has not
  // filled in; anything shorter than 8 characters is a token that was cut off
  // in the copy, which is the case worth naming, because the value LOOKS
  // present in a field of dots. The single "App password is required." sentence
  // arrived with no code at all and rendered as the generic connection failure,
  // pointing the user at a mail server that was never contacted.
  if (!appPassword) {
    return NextResponse.json(
      { error: 'An app password is required.', error_code: 'password_required' },
      { status: 422 },
    );
  }
  if (appPassword.length < 8) {
    return NextResponse.json(
      {
        error:
          'That app password is too short to be a complete one. App passwords are at least 8 characters; paste the whole value.',
        error_code: 'app_password_too_short',
      },
      { status: 422 },
    );
  }

  // 4. Enforce the plan inbox cap, but only for a brand-new address. A
  //    reconnect (the email already has a non-deleted inbox) reuses the
  //    existing row via upsert, so it must be allowed even at the cap.
  //    Return 402 (Payment Required) so the client can distinguish a plan
  //    limit from a credential error.
  // Business privacy model: an address already connected in this workspace
  // as somebody else's PRIVATE inbox is refused, never overwritten (the
  // upsert below would replace that person's credentials). Read with the
  // service role, because the RLS read cannot see that row at all.
  const target = await checkConnectTarget(db, workspaceId, email, user.id, callerRole);
  if (!target.ok) {
    // An address that is already a company mailbox: reconnecting it replaces
    // its login for everyone, which only owners and admins may do.
    if (target.reason === 'not_admin') {
      return NextResponse.json(mailboxManageRefusal({ visibility: 'company' }), { status: 403 });
    }
    return target.reason === 'owned_by_other'
      ? NextResponse.json(inboxOwnedByOtherBody(), { status: 409 })
      : NextResponse.json({ error: 'Failed to save inbox. Please try again.', error_code: 'save_failed' }, { status: 500 });
  }
  // The service role here too: a hidden inbox still holds a plan slot.
  let approval: MailboxApproval | undefined;
  const alreadyConnected = await inboxExistsForEmail(db, workspaceId, email);
  await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'started', category: 'fastmail', phase: 'tcp', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
  // Never convert another provider's inbox: the upsert keys on (workspace_id,
  // email_address), so an address connected through Gmail or Outlook OAuth
  // would be silently rewritten into an IMAP row. Checked before any login is
  // attempted. Another IMAP flavour of the same address is a normal reconnect.
  // See lib/inboxes/provider-conflict.ts.
  const otherProvider = await findOtherProviderInbox(db, workspaceId, email, 'imap');
  if (otherProvider.conflict) {
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'fastmail', errorCategory: 'conflict', phase: 'persistence' });
    return NextResponse.json(otherProviderErrorBody(otherProvider.existingProvider), { status: 409 });
  }
  if (!alreadyConnected) {
    const inboxLimit = await checkInboxLimit(supabase, workspaceId, db);
    if (inboxLimit.atLimit) {
      await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'fastmail', errorCategory: 'plan_limit' });
      await recordInboxCapHit(workspaceId, inboxLimit);
      // 402 with a stable machine-readable body; the dashboard owns the
      // localised sentence. See inboxLimitErrorBody for why nothing here
      // interpolates the internal plan slug.
      return NextResponse.json(inboxLimitErrorBody(inboxLimit), { status: 402 });
    }
    // Business per person: at most ten PRIVATE mailboxes each. A new
    // connection starts private, so it counts. A reconnect adds nothing.
    const privateLimit = await checkPrivateInboxLimit({ db, workspaceId, userId: user.id });
    if (privateLimit.atLimit) {
      return NextResponse.json(privateInboxLimitErrorBody(privateLimit), { status: 402 });
    }
    if (inboxLimit.plan === 'pro') {
      const gate = await mailboxConsent({ db, workspaceId, userId: user.id, target: email,
        language: request.headers.get('Accept-Language'), token: request.headers.get('X-Mailbox-Consent') });
      if (gate.error || gate.quote) return NextResponse.json({
        error_code: 'mailbox_confirmation_required', error: gate.error, quote: gate.quote,
      }, { status: 409 });
      approval = gate.approval;
    }
  }

  // SSRF guard. Both hosts are module constants, so this cannot reject a real
  // request; it runs so that every route that opens a mail socket goes through
  // one policy, and so the connection is pinned to the checked address rather
  // than re-resolving imap.fastmail.com at connect time.
  const imapGuard = await guardMailHost(FASTMAIL_IMAP_HOST, { protocol: 'imap', port: FASTMAIL_IMAP_PORT });
  if (!imapGuard.ok) {
    return NextResponse.json({ error: imapGuard.message, error_code: imapGuard.code }, { status: 422 });
  }
  const smtpGuard = await guardMailHost(FASTMAIL_SMTP_HOST, { protocol: 'smtp', port: FASTMAIL_SMTP_PORT });
  if (!smtpGuard.ok) {
    return NextResponse.json({ error: smtpGuard.message, error_code: smtpGuard.code }, { status: 422 });
  }

  // 5. Validate via IMAP before persisting anything.
  // Fastmail's documented transport leads; the standard alternatives are only
  // reached when it never gets far enough to present the credential, e.g. a
  // network that blocks 993. A refused app password stops here.
  const imapDetection = await detectTransport(
    transportPlan('imap', { port: FASTMAIL_IMAP_PORT, security: 'tls' }),
    (candidate, timeoutMs) =>
      validateImapCredential({
        host: FASTMAIL_IMAP_HOST,
        pinnedAddress: imapGuard.address,
        port: candidate.port,
        email,
        password: appPassword,
        security: candidate.security,
        timeoutMs,
      })
  );
  const validation = imapDetection.result;
  const resolvedImapPort = validation.ok ? imapDetection.candidate.port : FASTMAIL_IMAP_PORT;
  const resolvedImapSecurity = validation.ok ? imapDetection.candidate.security : 'tls';

  if (!validation.ok) {
    // Computed BEFORE the funnel row, not after, because the row now carries
    // the sub-case. `explainAuthFailure` is a pure classification of values
    // already in hand, so hoisting it changes nothing but the order. The
    // `isAuthFailed` flag comes with it, since it is the same test read twice.
    const isAuthFailed = validation.code === 'AUTH_FAILED';
    const authFailure = isAuthFailed
      ? explainAuthFailure({
          detail: validation.detail,
          service: 'fastmail',
          email,
          secret: appPassword,
        })
      : null;
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'fastmail', errorCategory: validation.code === 'AUTH_FAILED' ? 'auth_failed' : 'validation_failed', phase: validation.phase, connectionType: alreadyConnected ? 'reconnect' : 'first_connect', authReason: authFailure?.reason ?? null });
    // AUTH_FAILED keeps the Fastmail-specific message with its app-password
    // hint; every other code keeps the validator's own message. The code itself
    // is always sent, lower-cased, matching the SMTP branch below: the client
    // needs it to tell a timeout or a TLS failure (fixable in Advanced
    // settings) from a rejected credential (not fixable there).
    const userMessage = isAuthFailed ? FASTMAIL_AUTH_FAILED_MESSAGE : validation.message;
    const body: Record<string, string> = {
      error: userMessage,
      error_code: validation.code.toLowerCase(),
    };
    // The sub-case behind the rejection, so the dashboard can say which of the
    // credential situations this is rather than repeating one sentence for all
    // of them. Fastmail's app password is 16 lowercase characters, so an
    // account password submitted here is visible in the string itself.
    if (authFailure) Object.assign(body, authFailure.fields);
    // Fastmail is the clearest case against skipping AUTH_FAILED here: it has
    // 6 connect attempts and 0 successes, every one of them an auth failure,
    // and because this branch dropped exactly those rows there was nothing on
    // file to say whether users were mistyping or the flow was broken outright.
    // A provider at a 100% failure rate is precisely what this table is for.
    // `detail` is sanitized before storage (credential, address and SASL token
    // stripped by sanitizeAuthDiagnostic), so recording it is safe.
    await captureError(new Error(validation.message), {
      severity: 'low',
      route: 'api/inboxes/fastmail-app-password',
      reason: validation.code,
      phase: validation.phase,
      detail: validation.detail ?? null,
      authReason: authFailure?.reason ?? null,
      workspaceId,
    });
    return NextResponse.json(body, { status: 422 });
  }

  const smtpDetection = await detectTransport(
    transportPlan('smtp', { port: FASTMAIL_SMTP_PORT, security: 'tls' }),
    (candidate, timeoutMs) =>
      validateSmtpCredential({ host: FASTMAIL_SMTP_HOST, pinnedAddress: smtpGuard.address, port: candidate.port, email, password: appPassword, security: candidate.security, timeoutMs })
  );
  const smtpValidation = smtpDetection.result;
  const resolvedSmtpPort = smtpValidation.ok ? smtpDetection.candidate.port : FASTMAIL_SMTP_PORT;
  const resolvedSmtpSecurity = smtpValidation.ok ? smtpDetection.candidate.security : 'tls';
  if (!smtpValidation.ok) {
    // Computed BEFORE the funnel row, not after, because the row now carries
    // the sub-case. `explainAuthFailure` is a pure classification of values
    // already in hand, so hoisting it changes nothing but the order.
    const smtpAuthFailure =
      smtpValidation.code === 'AUTH_FAILED'
        ? explainAuthFailure({
            detail: smtpValidation.detail,
            service: 'fastmail',
            email,
            secret: appPassword,
          })
        : null;
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'fastmail', errorCategory: smtpValidation.code === 'AUTH_FAILED' ? 'auth_failed' : 'validation_failed', phase: `smtp_${smtpValidation.phase}`, connectionType: alreadyConnected ? 'reconnect' : 'first_connect', authReason: smtpAuthFailure?.reason ?? null });
    await captureError(new Error(smtpValidation.message), {
      severity: 'low',
      route: 'api/inboxes/fastmail-app-password',
      reason: smtpValidation.code,
      phase: `smtp_${smtpValidation.phase}`,
      detail: smtpValidation.detail ?? null,
      authReason: smtpAuthFailure?.reason ?? null,
      workspaceId,
    });
    return NextResponse.json(
      {
        error: smtpValidation.message,
        error_code: smtpValidation.code.toLowerCase(),
        ...(smtpAuthFailure?.fields ?? {}),
      },
      { status: 422 },
    );
  }

  // 6. Defense-in-depth: reject if another active inbox in this workspace
  //    already uses the same IMAP server + same effective login but a DIFFERENT
  //    address. Guards against the company-161 incident, where an autofilled
  //    login pointed a new address at an existing mailbox. Fastmail has no
  //    username override, so the effective login is just the email address.
  //    Runs AFTER validation (so we only block real credentials) and BEFORE the
  //    upsert. Uses the service-role `db` (created here, also reused for the
  //    upsert) so the read sees every workspace row.
  const conflict = await findConflictingInbox(db, workspaceId, {
    host: FASTMAIL_IMAP_HOST,
    effectiveLogin: email,
    email,
  });
  if (conflict.conflict) {
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'fastmail', errorCategory: 'conflict' });
    return NextResponse.json(
      {
        error: `This mailbox login is already connected as ${conflict.address}. ` +
          `Each email address needs its own IMAP login — check the username field (it may have been autofilled with another account's login).`,
        error_code: 'login_already_connected',
      },
      { status: 422 },
    );
  }

  // 7. Encrypt the app password: never store plaintext.
  const encryptedPassword = encryptToken(appPassword);

  // 8. Upsert the inbox row.
  //    Conflict target: workspace_id + email_address. Reconnection reuses the
  //    same UUID, keeping activity_log references intact.
  //    Use the service-role client: when reconnecting a previously-disconnected
  //    address the conflict resolves to its soft-deleted row, and the ON
  //    CONFLICT DO UPDATE would touch a deleted_at-set row that the user RLS
  //    UPDATE policy (USING deleted_at IS NULL) rejects ("new row violates
  //    row-level security policy"). The workspace was already authorised above.
  const { error: upsertError } = await db.from('inboxes').upsert(
    {
      workspace_id: workspaceId,
      // The person connecting owns it. visibility is left to the column default
      // (company while business_seat_pricing is off, private when on). A DB
      // trigger keeps the owner of a live row on reconnect, and gives another
      // person reconnecting a disconnected address a fresh row.
      owner_user_id: user.id,
      // Fastmail app passwords grant IMAP/SMTP, not JMAP. Store as a branded
      // IMAP inbox (like iCloud/Yahoo/Zoho) so every operation routes over the
      // transport the credential actually grants; `service` carries the brand
      // for the dashboard label/logo. provider 'fastmail' = OAuth/JMAP only.
      provider: 'imap',
      service: 'fastmail',
      email_address: email,
      imap_host: FASTMAIL_IMAP_HOST,
      imap_port: resolvedImapPort,
      imap_tls: true,
      imap_security: resolvedImapSecurity,
      smtp_host: FASTMAIL_SMTP_HOST,
      smtp_port: resolvedSmtpPort,
      smtp_tls: true,
      smtp_security: resolvedSmtpSecurity,
      imap_password: encryptedPassword,
      // OAuth fields are NULL for app-password connections.
      oauth_access_token: null,
      oauth_refresh_token: null,
      oauth_token_expires_at: null,
      oauth_scope: null,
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
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: 'fastmail', errorCategory: 'persistence_failed' });
    if (isStaging()) console.error('[fastmail-app-password] Upsert failed:');
    else console.error('[fastmail-app-password] Upsert failed:', upsertError.message);
    await captureError(new Error(upsertError.message), {
      severity: 'high',
      route: 'api/inboxes/fastmail-app-password',
      reason: 'inbox_upsert_failed',
      workspaceId,
    });
    return NextResponse.json(
      { error: 'Failed to save inbox. Please try again.', error_code: 'save_failed' },
      { status: 500 }
    );
  }

  await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'success', category: 'fastmail', phase: 'complete', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
  // Business bills mailboxes past ten: bring the add-on quantity in step.
  // After the response, never awaited by it (src/lib/stripe/mailbox-addon.ts).
  if (!alreadyConnected) after(() => syncMailboxAddonForWorkspace(workspaceId, undefined, approval).then(() => undefined));
  // The same success shape the other two connect routes answer with. Fastmail's
  // documented transport leads and the standard alternatives are only reached
  // when it never gets far enough to present the credential, so `adjusted` is
  // rare here; when it is true the row holds a transport the user was never
  // shown, and the dashboard is the only place that can say so.
  // MCPE-16: the same address is also live in an account this person is not
  // a member of, usually their own second account. A warning, never a block.
  const connectedElsewhere = await connectedInAnotherAccount(db, user.id, email);
  return NextResponse.json({
    success: true,
    connected_elsewhere: connectedElsewhere,
    transport_adjusted: imapDetection.adjusted || smtpDetection.adjusted,
    imap_port: resolvedImapPort,
    imap_security: resolvedImapSecurity,
    smtp_port: resolvedSmtpPort,
    smtp_security: resolvedSmtpSecurity,
  });
}
