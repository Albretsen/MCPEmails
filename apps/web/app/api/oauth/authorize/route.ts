import { DIRECTORY_CLIENT, directoryIds } from '@/lib/oauth/directory';
import { managedMobileReady, mobileOrigin } from '@/lib/mobile/deployment';
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { validateCsrfToken } from '@/lib/oauth/csrf';
import { consumeStateNonce } from '@/lib/oauth/state';
import { validateResourceIndicator } from '@/lib/oauth/resource';
import { isClaudeMetadataUnavailable, looksLikeUrlClientId, redirectUriAllowed, registeredRedirectUriAllowed, resolveCimdClient } from '@/lib/oauth/cimd';
import { isSafeRedirectScheme } from '@/lib/oauth/redirect-scheme';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { IDENTITY_SCOPES, issuerBase } from '@/lib/oauth/metadata';
import { authorizationResponseUrl } from '@/lib/oauth/authorization-response';
import { lookupWorkspaceRole, scopesAllowedForRole } from '@/lib/oauth/grant-role';
import { viewerScopeList } from '@/lib/api-keys/scopes';

/**
 * POST /api/oauth/authorize
 *
 * Called by the AuthorizeApp client component when the user clicks "Allow access"
 * on the /authorize consent page. Validates CSRF + state nonce, generates a
 * short-lived PKCE authorization code, upserts the consent record, and returns
 * the redirect URL for the client to follow.
 *
 * Security: CSRF token and state nonce are consumed (single-use) on success.
 */

const VALID_SCOPES = new Set([
  'read:email',
  'search:email',
  'send:email',
  'manage:folders',
  'delete:email',
  'manage:drafts',
  'manage:contacts',
  'schedule:email',
  'manage:automations',
]);

/**
 * The identity scopes, handled apart from the tool scopes above on purpose.
 *
 * They authorize no tool and no mailbox: all they unlock is `sub`, `email` and
 * `email_verified` at /api/oauth/userinfo, which is what lets a ChatGPT
 * Business or Enterprise admin restrict this connector to their own email
 * domain. So they are not offered as checkboxes on the consent screen, are not
 * subject to the client's tool-scope allow-list, and never satisfy the
 * "grant at least one permission" rule below — a connection that carried only
 * these could read nothing and would be a pointless grant.
 *
 * They are granted only when the CLIENT asked for them in its authorization
 * request; the consent page forwards that request verbatim, and the screen
 * says in one line that the account's email address is included.
 */
const IDENTITY_SCOPE_SET = new Set<string>(IDENTITY_SCOPES);

function generateAuthCode(): string {
  return crypto.randomBytes(32).toString('hex');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let supabase = await createClient();
  const { data: { user: signedIn }, error: authError } = await supabase.auth.getUser();
  let user: { id: string } | null = authError ? null : signedIn;
  let mobileWorkspace: string | undefined;
  const mobileRequest = request.headers.get('x-mcpemails-consent') === 'mobile-v1' && managedMobileReady() &&
    !signedIn && request.headers.get('origin') === mobileOrigin() &&
    request.nextUrl.origin === mobileOrigin() && !request.nextUrl.search;
  if (!user && !mobileRequest) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = mobileRequest
      ? await (await import('../../mobile/settings/handler.ts')).readBody(request, 32768)
      : await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }

  if (mobileRequest || Object.hasOwn(body, 'mobile_review')) {
    const deny = () => NextResponse.json({ error: 'Restart the connection.', code: 'consent_expired' }, { status: 403 });
    if (!mobileRequest) return deny();
    try {
      const { submitConsent } = await import('@/lib/mobile/consent');
      const account = await submitConsent(request.cookies, body as Record<string, unknown>);
      user = account.user;
      supabase = account.db;
      mobileWorkspace = account.workspace;
    } catch { return deny(); }
  }
  if (!user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  const {
    csrf_token,
    client_id,
    redirect_uri,
    state,
    code_challenge,
    challenge_method,
    resource,
    scopes,
    identity_scopes,
    inbox_ids,
    all_inboxes,
  } = body as Record<string, unknown>;

  // ── CSRF token validation ─────────────────────────────────────────────────
  if (!csrf_token || typeof csrf_token !== 'string') {
    return NextResponse.json({ error: 'Missing CSRF token.', code: 'consent_expired' }, { status: 403 });
  }
  const csrfValid = await validateCsrfToken(csrf_token, user.id);
  if (!csrfValid) {
    // `consent_expired` tells the consent page to offer a reload: the token is
    // expired or already spent, so resubmitting the same page can never pass.
    return NextResponse.json({ error: 'Invalid or expired CSRF token.', code: 'consent_expired' }, { status: 403 });
  }

  // ── Required field validation ─────────────────────────────────────────────
  if (!client_id || typeof client_id !== 'string') {
    return NextResponse.json({ error: 'client_id is required.' }, { status: 400 });
  }
  if (!redirect_uri || typeof redirect_uri !== 'string') {
    return NextResponse.json({ error: 'redirect_uri is required.' }, { status: 400 });
  }
  // PKCE is required for every client except a confidential one (checked
  // after the client is resolved below). When a challenge is sent, it is S256.
  if (code_challenge !== undefined && code_challenge !== null && code_challenge !== '' && typeof code_challenge !== 'string') {
    return NextResponse.json({ error: 'code_challenge must be a string.' }, { status: 400 });
  }
  const challenge = typeof code_challenge === 'string' && code_challenge !== '' ? code_challenge : null;
  if (challenge && challenge_method !== 'S256') {
    return NextResponse.json({ error: 'Only code_challenge_method=S256 is supported.' }, { status: 400 });
  }

  // ── RFC 8707 resource indicator ───────────────────────────────────────────
  // Re-validated here (never trust the page's forwarded value): optional, but
  // when present it must be the one resource this server issues tokens for.
  const resourceCheck = validateResourceIndicator(resource);
  if (!resourceCheck.ok) {
    return NextResponse.json(
      { error: resourceCheck.error, error_description: resourceCheck.description },
      { status: 400 },
    );
  }
  const boundResource = resourceCheck.resource;

  const oauthState  = typeof state    === 'string' ? state    : '';

  // ── State nonce validation ────────────────────────────────────────────────
  // Only validate if the client sent a state param (some clients omit it).
  if (oauthState) {
    const stateValid = await consumeStateNonce(user.id, oauthState);
    if (!stateValid) {
      // Same code as the CSRF token above: the page answers it with its own
      // "open too long" text and a reload, not this sentence.
      return NextResponse.json({ error: 'Invalid or expired state parameter.', code: 'consent_expired' }, { status: 403 });
    }
  }

  // ── Scope validation ──────────────────────────────────────────────────────
  if (!Array.isArray(scopes)) {
    return NextResponse.json({ error: 'scopes must be an array.' }, { status: 400 });
  }
  const requestedScopes = (scopes as unknown[]).filter(
    (s): s is string => typeof s === 'string' && VALID_SCOPES.has(s)
  );

  const requestedInboxIds = Array.isArray(inbox_ids)
    ? (inbox_ids as unknown[]).filter((id): id is string => typeof id === 'string')
    : [];

  // Inbox access mode. "All inboxes" is stored as inbox_ids = null, which the MCP
  // server treats as access to every inbox in the workspace (including ones
  // connected later). In "specific" mode at least one inbox must be selected —
  // an empty list would otherwise be indistinguishable from "all" and silently
  // over-grant.
  const wantsAllInboxes = all_inboxes === true;
  if (client_id === DIRECTORY_CLIENT && (wantsAllInboxes || !Array.isArray(inbox_ids) ||
    !requestedInboxIds.length || requestedInboxIds.length !== inbox_ids.length)) {
    return NextResponse.json({ error: 'Select an OAuth inbox.' }, { status: 400 });
  }
  if (!wantsAllInboxes && requestedInboxIds.length === 0) {
    return NextResponse.json(
      { error: 'Select at least one inbox, or choose all inboxes.' },
      { status: 400 },
    );
  }
  const effectiveInboxIds: string[] | null = wantsAllInboxes ? null : requestedInboxIds;

  // ── Client validation (re-validate server-side) ───────────────────────────
  // Mirrors section 3 of app/authorize/page.js: a client_id that is an HTTPS
  // URL is a Client ID Metadata Document and is resolved by fetching it, and
  // anything else is a row in oauth_clients. Re-done here rather than trusted
  // from the page, exactly like the resource indicator above: this route is a
  // plain authenticated POST and nothing stops a caller reaching it directly.
  //
  // The document is normally still in the in-process cache from the render
  // that produced this form, so the common case costs no second fetch.
  const isCimd = looksLikeUrlClientId(client_id);

  let oauthClient: { client_id: string; client_name: string; redirect_uris: string[]; scopes_allowed: string[] };
  let isConfidential = false;

  if (isCimd) {
    const resolved = await resolveCimdClient(client_id);
    if (!resolved.ok) {
      if (isClaudeMetadataUnavailable(client_id, resolved)) {
        return NextResponse.json({
          code: 'claude_unavailable', error: 'We couldn’t verify Claude. Try again to review access.',
        }, { status: 503 });
      }
      return NextResponse.json({ error: resolved.message }, { status: 400 });
    }

    // The hand-inserted kill switch for a client that has no row of its own.
    const { data: blocked } = await supabase
      .from('oauth_clients')
      .select('deactivated_at')
      .eq('client_id', resolved.value.client_id)
      .not('deactivated_at', 'is', null)
      .maybeSingle();

    if (blocked) {
      return NextResponse.json({ error: 'Unknown or deactivated client.' }, { status: 400 });
    }

    oauthClient = {
      // The NORMALISED URL, which is what gets written to oauth_auth_codes and
      // oauth_consents below, so the token endpoint's client_id comparison and
      // a later consent lookup both hit the same string.
      client_id:      resolved.value.client_id,
      // The host of the client_id URL. Never the document's client_name: this
      // string reaches the consent screen and the API key label.
      client_name:    resolved.value.client_name,
      redirect_uris:  resolved.value.redirect_uris,
      scopes_allowed: resolved.value.scopes_allowed,
    };
  } else {
    const { data: registered, error: clientError } = await supabase
      .from('oauth_clients')
      .select('client_id, client_name, redirect_uris, scopes_allowed, deactivated_at, client_type')
      .eq('client_id', client_id)
      .is('deactivated_at', null)
      .single();

    if (clientError || !registered) {
      return NextResponse.json({ error: 'Unknown or deactivated client.' }, { status: 400 });
    }

    oauthClient = registered;
    isConfidential = registered.client_type === 'confidential';
  }

  // Only a confidential client (which proves itself with its secret at the
  // token endpoint) may skip PKCE.
  if (!challenge && !isConfidential) {
    return NextResponse.json({ error: 'code_challenge is required.' }, { status: 400 });
  }

  // CIMD: same origin as the document. A registered client: exact membership.
  // Both accept a loopback redirect on any port (RFC 8252 §7.3).
  const redirectOk = isCimd
    ? redirectUriAllowed(oauthClient.client_id, oauthClient.redirect_uris, redirect_uri)
    : registeredRedirectUriAllowed(oauthClient.redirect_uris, redirect_uri);

  if (!redirectOk) {
    return NextResponse.json({ error: 'redirect_uri does not match registered URIs.' }, { status: 400 });
  }

  // Before any code is minted: never hand back a javascript:, data:, file:, ...
  // redirect_to, even for a row that was registered before register/route.ts
  // refused those schemes. Checked on the REGISTERED redirect_uri, never on
  // the composed redirect_to below: that carries the client's own `state`,
  // which may legitimately hold a URL. The consent component navigates to redirect_to on
  // our own origin. See lib/oauth/redirect-scheme.ts.
  if (!isSafeRedirectScheme(redirect_uri)) {
    return NextResponse.json({ error: 'redirect_uri uses a URL scheme that is not allowed.' }, { status: 400 });
  }

  const clientApprovedScopes = requestedScopes.filter((s) => oauthClient.scopes_allowed.includes(s));

  // At least one scope must be granted — a connection with no scopes can call
  // zero tools, so it is never a useful grant. (The consent UI also disables the
  // Allow button in this case; this is the server-side backstop.)
  //
  // Checked BEFORE the identity scopes are appended, so `openid` alone can
  // never stand in for a real permission.
  if (clientApprovedScopes.length === 0) {
    return NextResponse.json(
      { error: 'Select at least one permission to grant.' },
      { status: 400 },
    );
  }

  // ── Workspace resolution ──────────────────────────────────────────────────
  // Use the active workspace (cookie-aware) so the key is minted for the
  // workspace the user is actually viewing, not an arbitrary first one.
  const workspaceId = mobileWorkspace ?? await resolveActiveWorkspaceId(supabase, user.id);

  if (!workspaceId) {
    return NextResponse.json({ error: 'No workspace found for this user.' }, { status: 400 });
  }

  // ── Role cap ──────────────────────────────────────────────────────────────
  // The grant becomes an api_keys row at /api/oauth/token, so it must obey the
  // same role rule as a key made on the API keys page: a viewer may hold only
  // the read-only allow-list. The consent page already offers a viewer nothing
  // else; this is the server-side rule for a POST that asks for more anyway.
  // Owner, admin and member are unaffected (scopesAllowedForRole returns the
  // list unchanged for them).
  const { role: callerRole, error: roleError } = await lookupWorkspaceRole(supabase, workspaceId, user.id);
  if (roleError) {
    console.error('oauth_authorize_role_lookup_error', roleError.message);
    return NextResponse.json({ error: 'Could not check your workspace role. Try again.' }, { status: 500 });
  }
  if (!callerRole) {
    return NextResponse.json({ error: 'No workspace found for this user.' }, { status: 400 });
  }

  const approvedScopes = scopesAllowedForRole(callerRole, clientApprovedScopes);
  if (approvedScopes.length === 0) {
    return NextResponse.json(
      {
        error: `You are a viewer in this workspace, so you can only grant read-only access (${viewerScopeList()}). Ask a workspace owner or admin to connect this app with more access.`,
        error_code: 'insufficient_role',
      },
      { status: 403 },
    );
  }

  // Identity scopes, appended after those checks. Taken from what the client
  // asked for rather than from the consent checkboxes, because they are not
  // checkboxes: see IDENTITY_SCOPE_SET.
  const grantedIdentityScopes = Array.isArray(identity_scopes)
    ? (identity_scopes as unknown[]).filter(
        (s): s is string => typeof s === 'string' && IDENTITY_SCOPE_SET.has(s),
      )
    : [];
  for (const scope of grantedIdentityScopes) {
    if (!approvedScopes.includes(scope)) approvedScopes.push(scope);
  }

  // All includes future inboxes, even when there are none today. Only an
  // explicit allowlist needs active, accessible inboxes at grant time.
  if (!wantsAllInboxes) {
    const { data: available, error: inboxError } = await supabase.from('inboxes').select('id')
      .eq('workspace_id', workspaceId).eq('status', 'active').is('deleted_at', null)
      .in('id', requestedInboxIds);
    if (inboxError) {
      return NextResponse.json({ error: 'Could not verify inbox access.' }, { status: 503 });
    }
    const visible = (available ?? []).map(row => row.id);
    const activeIds = oauthClient.client_id === DIRECTORY_CLIENT
      ? await directoryIds(workspaceId, visible) : new Set(visible);
    if (requestedInboxIds.some(id => !activeIds.has(id))) {
      return NextResponse.json({ code: 'inbox_required', error: 'Select an active inbox.' }, { status: 409 });
    }
  }

  // ── Generate and store auth code ──────────────────────────────────────────
  const plainCode = generateAuthCode();
  const codeHash  = sha256Hex(plainCode);
  const service   = createServiceRoleClient();

  const { error: insertError } = await service.from('oauth_auth_codes').insert({
    code_hash:            codeHash,
    client_id:            oauthClient.client_id,
    workspace_id:         workspaceId,
    user_id:              user.id,
    client_name:          oauthClient.client_name,
    redirect_uri,
    code_challenge:       challenge,
    code_challenge_method: challenge ? 'S256' : null,
    scopes:               approvedScopes,
    inbox_ids:            effectiveInboxIds,
    // null records "the client sent no resource" (pre-2025-06-18 MCP clients);
    // the token endpoint compares its own `resource` against this.
    resource:             boundResource,
  });

  if (insertError) {
    console.error('oauth_authorize_insert_error', insertError.message);
    return NextResponse.json({ error: 'Failed to create authorization code.' }, { status: 500 });
  }

  if (managedMobileReady() && request.cookies?.has('__Host-mcpe-assistant')) {
    try {
      const { approvedAttempt, markerCookie } = await import('@/lib/mobile/assistant-attempt');
      await approvedAttempt(request.cookies.get(markerCookie)?.value, user.id, workspaceId, codeHash,
        redirect_uri, mobileRequest, async () => mobileRequest
          ? crypto.createHash('sha256').update(request.cookies.get('__Host-mcpe-browser')?.value ?? '').digest('base64url')
          : (await supabase.auth.getClaims()).data?.claims.session_id);
    } catch { /* Optional browser dismissal must never affect OAuth. */ }
  }

  // ── Upsert consent record ─────────────────────────────────────────────────
  await service.from('oauth_consents').upsert(
    {
      user_id:   user.id,
      client_id: oauthClient.client_id,
      scopes:    approvedScopes,
      inbox_ids: effectiveInboxIds,
    },
    { onConflict: 'user_id, client_id' }
  );

  // ── Audit log ─────────────────────────────────────────────────────────────
  const ip        = request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? null;
  const userAgent = request.headers.get('user-agent') ?? null;
  await service.from('auth_logs').insert({
    event_type:   'oauth_code_issued',
    user_id:      user.id,
    workspace_id: workspaceId,
    ip_address:   ip,
    user_agent:   userAgent,
    metadata: {
      client_id:  oauthClient.client_id,
      scopes:     approvedScopes,
      inbox_ids:  effectiveInboxIds,
      resource:   boundResource,
    },
  });

  // ── Build redirect URL ────────────────────────────────────────────────────
  let redirectTo: string;
  try {
    redirectTo = authorizationResponseUrl(redirect_uri, issuerBase(), {
      code: plainCode,
      state: oauthState,
    });
  } catch {
    return NextResponse.json({ error: 'redirect_uri is not a valid URL.' }, { status: 400 });
  }

  return NextResponse.json({ redirect_to: redirectTo });
}
