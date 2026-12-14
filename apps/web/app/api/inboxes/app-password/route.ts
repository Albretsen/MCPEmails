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
import { yandexLoginUsername } from '@/lib/email/connection-config';
import { detectTransport, transportPlan } from '@/lib/email/transport-autodetect';
import { guardMailHost } from '@/lib/email/host-guard';
import { connectFailureContext } from '@/lib/email/auth-failure-help';
import { findConflictingInbox } from '@/lib/email/imap-login-collision';
import { explainAuthFailure } from '@/lib/email/auth-failure';
import { captureError } from '@/lib/errors/capture';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { canManageInboxes, fetchWorkspaceRole, insufficientRoleBody, mailboxManageRefusal } from '@/lib/workspace/roles';
import {
  IMAP_PRESETS,
  isBrandedImapService,
  isZohoAccountType,
  zohoHosts,
  DEFAULT_ZOHO_ACCOUNT_TYPE,
} from '@/lib/email-providers/imap-presets';
import { isMicrosoftConsumerAddress, microsoftAccountErrorBody } from '@/lib/email-providers/microsoft-accounts';
import { isYahooJapanAddress, YAHOO_JAPAN_USE_GENERIC } from '@/lib/email-providers/host-presets';
import { connectedInAnotherAccount } from '@/lib/accounts/other-accounts';

// ---------------------------------------------------------------------------
// Route config
// ---------------------------------------------------------------------------

/**
 * Validating the app password requires a live IMAP round trip to the
 * provider before anything is persisted, which can be slow.
 *
 * Declared here rather than in a `functions` block in vercel.json: the Vercel
 * project's Root Directory is apps/web, so a repo-root vercel.json is never
 * loaded and its maxDuration values silently do nothing.
 */
export const maxDuration = 60;

/**
 * POST /api/inboxes/app-password
 *
 * Connects a branded IMAP provider (Gmail, iCloud, Yahoo, Zoho, Yandex) using
 * an app-specific password. Host/port settings come from the preset registry
 * (lib/email-providers/imap-presets.ts); the credential is validated against
 * the provider's IMAP server before anything is persisted.
 *
 * All such inboxes are stored with provider = 'imap' and a `service` tag; the
 * edge function serves them through its generic IMAP/SMTP path (Phase 1).
 *
 * Body: { service, email, appPassword, region?, zohoAccountType?, loginUsername? }
 *   region/zohoAccountType apply to Zoho only and select the data-center host
 *   and the personal vs organization (imappro/smtppro) host variant.
 *   loginUsername is an optional IMAP/SMTP login distinct from the email address
 *   (e.g. Yandex 360 custom-domain accounts). When present it is persisted to
 *   inboxes.imap_username and the edge function authenticates with it instead of
 *   the email address. When absent/blank, authentication uses the email address.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  // 1. Authenticate.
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

  // 2. Resolve the active workspace.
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
  let service: string;
  let email: string;
  let appPassword: string;
  let region: string | undefined;
  // Zoho only. Whitelisted to the two known values; anything else (absent,
  // unknown, malformed) falls back to 'personal' so behavior is unchanged.
  let zohoAccountType = DEFAULT_ZOHO_ACCOUNT_TYPE;
  let yandexAccountType: 'personal' | 'business' = 'personal';
  // Optional login override (e.g. Yandex 360 custom-domain accounts whose IMAP
  // login differs from the email address). null = use the email address.
  let loginUsername: string | null = null;

  try {
    const body = (await request.json()) as {
      service?: unknown;
      email?: unknown;
      appPassword?: unknown;
      region?: unknown;
      zohoAccountType?: unknown;
      loginUsername?: unknown;
      yandexAccountType?: unknown;
    };
    service = typeof body.service === 'string' ? body.service.trim().toLowerCase() : '';
    email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    appPassword = typeof body.appPassword === 'string' ? body.appPassword.trim() : '';
    region = typeof body.region === 'string' ? body.region : undefined;
    if (isZohoAccountType(body.zohoAccountType)) zohoAccountType = body.zohoAccountType;
    if (body.yandexAccountType === 'business') yandexAccountType = 'business';
    // Optional login override: trim, drop if empty/whitespace, reject control
    // chars/newlines, cap at 255. Anything invalid falls back to null (use the
    // email address) so a malformed value never breaks the connect flow.
    if (typeof body.loginUsername === 'string') {
      const trimmed = body.loginUsername.trim();
      if (trimmed && trimmed.length <= 255 && !/[\x00-\x1f\x7f]/.test(trimmed)) {
        loginUsername = trimmed;
      }
    }
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  if (!isBrandedImapService(service)) {
    return NextResponse.json({ error: 'Unsupported provider.' }, { status: 422 });
  }
  if (!email || !email.includes('@')) {
    return NextResponse.json({ error: 'A valid email address is required.' }, { status: 422 });
  }
  // A personal Microsoft address (outlook.com, hotmail.*, live.*, msn.com)
  // cannot log in with a password at all: Microsoft turned basic auth off for
  // those accounts on 2024-09-16. Refused before any mail server is dialled
  // or any funnel event is written, with a code the connect modal turns into a
  // pointer to the Outlook card. Custom domains are never matched here, even
  // when their mail is hosted by Microsoft.
  if (isMicrosoftConsumerAddress(email)) {
    return NextResponse.json(microsoftAccountErrorBody(), { status: 422 });
  }
  // A Yahoo! JAPAN address on the Yahoo card would send a Yahoo! JAPAN
  // password to Yahoo's US servers, which can never accept it. Refused before
  // anything is dialled; the modal points at the generic form instead.
  if (service === 'yahoo' && isYahooJapanAddress(email)) {
    return NextResponse.json(
      {
        error: 'Yahoo! JAPAN mail is a separate service from Yahoo Mail. Connect it with the generic IMAP form instead.',
        error_code: YAHOO_JAPAN_USE_GENERIC,
      },
      { status: 422 },
    );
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

  const preset = IMAP_PRESETS[service];
  if (service === 'yandex' && !loginUsername) {
    loginUsername = yandexLoginUsername(email, yandexAccountType);
  }

  // Zoho's host depends on the account's data center region AND account type:
  // personal (@zohomail.com) uses imap.zoho.<tld>; organization/custom-domain
  // accounts use the imappro.zoho.<tld> / smtppro.zoho.<tld> variants.
  const zoho = service === 'zoho' ? zohoHosts(region, zohoAccountType) : null;
  const imapHost = zoho ? zoho.imapHost : preset.imapHost;
  const smtpHost = zoho ? zoho.smtpHost : preset.smtpHost;

  // SSRF guard. Unlike the generic connector these hosts come from the preset
  // registry rather than the request body, so this is not the route the attack
  // lands on. It runs anyway for two reasons: the guard is the single place the
  // policy lives, and duplicating "this one is safe because the constant is
  // ours" across three routes is how the next preset gets added without one.
  //
  // The real payoff here is the second return value: `address` pins the socket
  // to the address that was checked, so a poisoned or rebound DNS answer for
  // imap.gmail.com cannot redirect an otherwise-legitimate connection.
  const imapGuard = await guardMailHost(imapHost, { protocol: 'imap', port: preset.imapPort });
  if (!imapGuard.ok) {
    return NextResponse.json({ error: imapGuard.message, error_code: imapGuard.code }, { status: 422 });
  }
  const smtpGuard = await guardMailHost(smtpHost, { protocol: 'smtp', port: preset.smtpPort });
  if (!smtpGuard.ok) {
    return NextResponse.json({ error: smtpGuard.message, error_code: smtpGuard.code }, { status: 422 });
  }

  // 4. Enforce the plan inbox cap for brand-new addresses only (reconnects reuse
  //    the existing row via upsert and must be allowed even at the cap).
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
  await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'started', category: funnelProvider(service), phase: 'tcp', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
  // Never convert another provider's inbox: the upsert keys on (workspace_id,
  // email_address), so an address connected through Gmail or Outlook OAuth
  // would be silently rewritten into an IMAP row. Checked before any login is
  // attempted. Another IMAP flavour of the same address is a normal reconnect.
  // See lib/inboxes/provider-conflict.ts.
  const otherProvider = await findOtherProviderInbox(db, workspaceId, email, 'imap');
  if (otherProvider.conflict) {
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: funnelProvider(service), errorCategory: 'conflict', phase: 'persistence' });
    return NextResponse.json(otherProviderErrorBody(otherProvider.existingProvider), { status: 409 });
  }
  if (!alreadyConnected) {
    const inboxLimit = await checkInboxLimit(supabase, workspaceId, db);
    if (inboxLimit.atLimit) {
      await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: funnelProvider(service), errorCategory: 'plan_limit' });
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

  // 5. Validate the credential against the provider's IMAP server. The SASL
  //    login uses the override when supplied (mirrors the edge function's
  //    imap_username || email_address resolution), otherwise the email address.
  //    The preset's transport is the documented one, so it leads; the standard
  //    alternatives are only reached when it fails without ever presenting the
  //    credential (a network that blocks 993, say). A rejected password, which
  //    is what nearly every failure here actually is, stops immediately rather
  //    than spending two more logins against the provider's lockout counter.
  const imapDetection = await detectTransport(
    transportPlan('imap', { port: preset.imapPort, security: 'tls' }),
    (candidate, timeoutMs) =>
      validateImapCredential({
        host: imapHost,
        pinnedAddress: imapGuard.address,
        port: candidate.port,
        email,
        username: loginUsername ?? undefined,
        password: appPassword,
        security: candidate.security,
        timeoutMs,
      })
  );
  const validation = imapDetection.result;
  const resolvedImapPort = validation.ok ? imapDetection.candidate.port : preset.imapPort;
  const resolvedImapSecurity = validation.ok ? imapDetection.candidate.security : 'tls';

  if (!validation.ok) {
    // Computed BEFORE the funnel row, not after, because the row now carries
    // the sub-case. `explainAuthFailure` is a pure classification of values
    // already in hand, so hoisting it changes nothing but the order.
    const authFailure =
      validation.code === 'AUTH_FAILED'
        ? explainAuthFailure({
            detail: validation.detail,
            service,
            email,
            host: imapHost,
            secret: appPassword,
            usernameProvided: Boolean(loginUsername),
          })
        : null;
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: funnelProvider(service), errorCategory: validation.code === 'AUTH_FAILED' ? 'auth_failed' : 'validation_failed', phase: validation.phase, connectionType: alreadyConnected ? 'reconnect' : 'first_connect', authReason: authFailure?.reason ?? null });
    // Every validator code is surfaced in the same lower-cased form the SMTP
    // branch below uses, not AUTH_FAILED alone. The message being "actionable"
    // was never the point: the client picks a short headline from the code and
    // decides whether the fix lives in Advanced settings, and a timeout or TLS
    // failure with no code reads to it exactly like a rejected password.
    const body: Record<string, string | boolean> = {
      error: validation.message,
      error_code: validation.code.toLowerCase(),
      // The fix panel's row keys. This route never relays.
      ...connectFailureContext({ host: imapHost, phase: validation.phase, viaRelay: false }),
    };
    // Which of the credential situations this rejection actually is. The
    // branded providers all mandate an app password, so a bare "wrong
    // password" here is advice the user cannot act on: their account password
    // will never authenticate, no matter how carefully they retype it.
    // `loginUsername` counts as a supplied login (Yandex derives one), so an
    // "unknown user" answer is not read as a missing one.
    if (authFailure) Object.assign(body, authFailure.fields);
    // Every failure is recorded, AUTH_FAILED included. Skipping it used to look
    // like the right call (a wrong password is user-driven noise), but it left
    // a service that rejects *every* login indistinguishable from a typo, and
    // Yandex sat at 21 failures / 0 successes with nothing on file explaining
    // why. `detail` carries the sanitized server rejection (status + reason,
    // credential and address stripped, truncated), which is what separates
    // "this user mistyped" from "this provider never works": grouping
    // app_errors by service + reason + detail makes a systemic 100%-failure
    // provider visible immediately.
    await captureError(new Error(validation.message), {
      severity: 'low',
      route: 'api/inboxes/app-password',
      reason: validation.code,
      service,
      phase: validation.phase,
      detail: validation.detail ?? null,
      // The sub-case, so the effect of naming it is measurable against the
      // repeat-attempt count rather than against a bare AUTH_FAILED total.
      authReason: authFailure?.reason ?? null,
      attempts: imapDetection.attempts,
      workspaceId,
    });
    return NextResponse.json(body, { status: 422 });
  }


  const smtpDetection = await detectTransport(
    transportPlan('smtp', { port: preset.smtpPort, security: preset.smtpSecurity }),
    (candidate, timeoutMs) =>
      validateSmtpCredential({
        host: smtpHost,
        pinnedAddress: smtpGuard.address,
        port: candidate.port,
        email,
        username: loginUsername ?? undefined,
        password: appPassword,
        security: candidate.security,
        timeoutMs,
      })
  );
  const smtpValidation = smtpDetection.result;
  const resolvedSmtpPort = smtpValidation.ok ? smtpDetection.candidate.port : preset.smtpPort;
  const resolvedSmtpSecurity = smtpValidation.ok ? smtpDetection.candidate.security : preset.smtpSecurity;
  if (!smtpValidation.ok) {
    // Computed BEFORE the funnel row, not after, because the row now carries
    // the sub-case. `explainAuthFailure` is a pure classification of values
    // already in hand, so hoisting it changes nothing but the order.
    const smtpAuthFailure =
      smtpValidation.code === 'AUTH_FAILED'
        ? explainAuthFailure({
            detail: smtpValidation.detail,
            service,
            email,
            host: smtpHost,
            secret: appPassword,
            usernameProvided: Boolean(loginUsername),
          })
        : null;
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: funnelProvider(service), errorCategory: smtpValidation.code === 'AUTH_FAILED' ? 'auth_failed' : 'validation_failed', phase: `smtp_${smtpValidation.phase}`, connectionType: alreadyConnected ? 'reconnect' : 'first_connect', authReason: smtpAuthFailure?.reason ?? null });
    // The IMAP half of this route records every failure; the SMTP half
    // recorded none, so a provider that reads fine but cannot send looked
    // identical to a clean success in app_errors.
    await captureError(new Error(smtpValidation.message), {
      severity: 'low',
      route: 'api/inboxes/app-password',
      reason: smtpValidation.code,
      service,
      phase: `smtp_${smtpValidation.phase}`,
      detail: smtpValidation.detail ?? null,
      authReason: smtpAuthFailure?.reason ?? null,
      attempts: smtpDetection.attempts,
      workspaceId,
    });
    return NextResponse.json(
      {
        error: smtpValidation.message,
        error_code: smtpValidation.code.toLowerCase(),
        ...(smtpAuthFailure?.fields ?? {}),
        ...connectFailureContext({ host: smtpHost, phase: `smtp_${smtpValidation.phase}`, viaRelay: false, imapOk: true }),
      },
      { status: 422 },
    );
  }

  // 6. Defense-in-depth: reject if another active inbox in this workspace
  //    already uses the same IMAP server + same effective login (imap_username
  //    || email_address) but a DIFFERENT address. Guards against the
  //    company-161 incident, where an autofilled login pointed a new address at
  //    an existing mailbox. Runs AFTER validation (so we only block real
  //    credentials) and BEFORE the upsert. Uses the service-role `db` (created
  //    here, also reused for the upsert) so the read sees every workspace row.
  const conflict = await findConflictingInbox(db, workspaceId, {
    host: imapHost,
    effectiveLogin: loginUsername || email,
    email,
  });
  if (conflict.conflict) {
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: funnelProvider(service), errorCategory: 'conflict' });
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

  // 8. Upsert. provider = 'imap' (transport), service = brand (UX/serve hint).
  //    smtp_tls is always true; the edge function infers implicit-TLS vs
  //    STARTTLS from smtp_port (587 → STARTTLS, otherwise implicit TLS).
  //    Use the service-role client: reconnecting a previously-disconnected
  //    address conflicts with its soft-deleted row, and the ON CONFLICT DO
  //    UPDATE would target a deleted_at-set row that the user RLS UPDATE policy
  //    (USING deleted_at IS NULL) rejects ("new row violates row-level security
  //    policy"). The workspace was already authorised, so the write is safe.
  const { error: upsertError } = await db.from('inboxes').upsert(
    {
      workspace_id: workspaceId,
      // The person connecting owns it. visibility is left to the column default
      // (company while business_seat_pricing is off, private when on). A DB
      // trigger keeps the owner of a live row on reconnect, and gives another
      // person reconnecting a disconnected address a fresh row.
      owner_user_id: user.id,
      provider: 'imap',
      service,
      email_address: email,
      // Distinct SASL login when provided (e.g. Yandex 360 custom domains);
      // null restores the default of authenticating with the email address.
      imap_username: loginUsername,
      imap_host: imapHost,
      imap_port: resolvedImapPort,
      imap_tls: true,
      imap_security: resolvedImapSecurity,
      smtp_host: smtpHost,
      smtp_port: resolvedSmtpPort,
      smtp_tls: true,
      smtp_security: resolvedSmtpSecurity,
      imap_password: encryptedPassword,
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
    await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'failure', category: funnelProvider(service), errorCategory: 'persistence_failed' });
    if (isStaging()) console.error('[app-password] Upsert failed:');
    else console.error('[app-password] Upsert failed:', upsertError.message);
    await captureError(new Error(upsertError.message), {
      severity: 'high',
      route: 'api/inboxes/app-password',
      reason: 'inbox_upsert_failed',
      service,
      workspaceId,
    });
    return NextResponse.json({ error: 'Failed to save inbox. Please try again.', error_code: 'save_failed' }, { status: 500 });
  }

  await recordProductFunnelEvent(db, { workspaceId, stage: 'inbox_connection', outcome: 'success', category: funnelProvider(service), phase: 'complete', connectionType: alreadyConnected ? 'reconnect' : 'first_connect' });
  // Business bills mailboxes past ten: bring the add-on quantity in step.
  // After the response, never awaited by it (src/lib/stripe/mailbox-addon.ts).
  if (!alreadyConnected) after(() => syncMailboxAddonForWorkspace(workspaceId, undefined, approval).then(() => undefined));
  // The same success shape /api/inboxes/imap answers with. A branded card hides
  // its ports rather than showing them, so nobody typed the numbers here, but
  // the autodetect loop can still land somewhere other than the preset (a
  // network that blocks 993 falls through to 143/STARTTLS), and what is stored
  // is what worked. One shape across all three connect routes is what lets the
  // dashboard say so with one code path instead of three.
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

/**
 * The funnel category for a branded service.
 *
 * Gmail maps to the same 'gmail' category the OAuth route records, so the two
 * ways of connecting a Google mailbox are counted together. That is a real
 * limitation while the app-password path is being introduced as the default:
 * the funnel cannot say which of the two a connection used. The category
 * vocabulary is a database CHECK constraint, so separating them is a migration
 * and a decision about the existing rows, not a one-line change here.
 */
function funnelProvider(service: string): 'gmail' | 'icloud' | 'yahoo' | 'zoho' | 'yandex' | 'unknown' {
  return service === 'gmail' || service === 'icloud' || service === 'yahoo' || service === 'zoho' || service === 'yandex' ? service : 'unknown';
}
