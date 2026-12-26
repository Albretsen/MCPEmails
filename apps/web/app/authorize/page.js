import { sendingRollout } from '@/lib/approvals/sending-rollout';
import { resolveMode } from '@/lib/approvals/sending-rule.mjs';
import { DIRECTORY_CLIENT, directoryIds, directoryZohoEnabled } from '@/lib/oauth/directory';
import { fastmailOAuthConfigured } from '@/lib/email-providers/fastmail-oauth';
import { redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';
import { managedMobileReady, mobileScheme } from '@/lib/mobile/deployment';
import { MobileConsent } from '../../components/auth/MobileConsent';
import { after } from 'next/server';
import { noteConnectorFirstWorkspace } from '@/lib/onboarding/entry';
import { createClient } from '@/lib/supabase/server';
import { issueCsrfToken } from '@/lib/oauth/csrf';
import { storeStateNonce } from '@/lib/oauth/state';
import { isValidRedirectUri } from '@/lib/oauth/redirect-uri';
import { isSafeRedirectScheme } from '@/lib/oauth/redirect-scheme';
import { issuerBase } from '@/lib/oauth/metadata';
import { describeClientIdentity } from '@/lib/oauth/client-identity';
import { validateResourceIndicator } from '@/lib/oauth/resource';
import { isClaudeMetadataUnavailable, looksLikeUrlClientId, redirectUriAllowed, registeredRedirectUriAllowed, resolveCimdClient } from '@/lib/oauth/cimd';
import { identifyClaudeAiClient, identifyStepUpLimitedClient } from '@/lib/oauth/consent-presets';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { getOnboardingVariant, ENROLL_WINDOW_MS } from '@/lib/onboarding/variant';
import { chipClientFromUrl } from '@/lib/onboarding/clients.mjs';
import { deviceClassFromHeaders } from '@/lib/acquisition-device.mjs';
import { shouldStampDeviceOnDashboard, stampAcquisitionDevice } from '@/lib/acquisition-device-stamp';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { stampAcquisitionCountry } from '@/lib/acquisition-country-stamp';
import { stampArabicGuideBrowserLanguage } from '@/lib/acquisition-browser-language';
import { isYoungWorkspace, recordAuthorizeFunnelOnce, SIGNUP_ENTRY_PARAM, SIGNUP_ENTRY_VALUE } from '@/lib/onboarding/authorize-funnel';
import { checkRateLimit } from '@/lib/rate-limit';
import { linkExperimentSubjectForRequest } from '@/lib/experiments/link-request';
import { airJourney } from '@/lib/experiments/air-journey';
import { canManageMailbox, canManageWorkspace } from '@/lib/workspace/roles';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { isScopeLimitedRole, lookupWorkspaceRole, scopesAllowedForRole } from '@/lib/oauth/grant-role';
import { AuthorizeApp, ClaudeRetry } from '../../components/auth/AuthorizeApp';
import '../../styles/marketing.css';
import '../../styles/dashboard.css';
import '../../styles/theme.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Authorize',
  description: 'Authorize an agent to access your inboxes',
};

/** The OAuth request parameters the consent screen is rebuilt from. */
const OAUTH_PARAMS = ['client_id', 'redirect_uri', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'resource'];

/**
 * `/authorize?<the OAuth request>` plus `extra`, as ONE same-origin path: the
 * value every detour (signup, sign-in, a Microsoft mailbox sign-in) returns to.
 */
function authorizeReturnPath(params, extra = {}) {
  const qs = new URLSearchParams();
  OAUTH_PARAMS.forEach((k) => {
    if (typeof params[k] === 'string' && params[k]) qs.set(k, params[k]);
  });
  for (const [k, v] of Object.entries(extra)) if (v) qs.set(k, v);
  return `/authorize?${qs.toString()}`;
}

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

// The `desc` strings name the tools `tools/list` actually advertises, because a
// consent screen that names a tool the client never shows is unverifiable: the
// human is asked to trust a list they cannot check against their own client.
// Kept in sync with TOOL_REGISTRY in supabase/functions/mcp-server/index.ts.
// Scope assignments did not change when the read/write split shipped
// (2026-09-09), only the tool names the actions live under.
const SCOPE_META = {
  'read:email':      { icon: 'inbox',  title: 'Read your inbox', example: 'Open messages and list folders.',           desc: 'inbox_list, email_read (list/read/search), folder_list, signature_get.', required: false, destructive: false },
  'search:email':    { icon: 'search', title: 'Search your emails', example: 'Find messages by sender or topic.',        desc: 'email_read with action search (advanced search across your messages).', required: false, destructive: false },
  // email_organize's flag and archive actions are manage:folders, not
  // send:email. They were remapped in the 2026-07-28 scope bugfix and this
  // line still claimed them for two months afterwards. What send:email really
  // grants is mail leaving the mailbox, plus the From-line identity that
  // signature_set writes.
  'send:email':      { icon: 'mail',   title: 'Send email on your behalf', example: 'Send, reply, forward or edit your signature.',  desc: 'email_compose (send/reply/forward), draft (send), signature_set.', required: false, destructive: false },
  'manage:folders':  { icon: 'menu',   title: 'Manage folders & labels', example: 'Move mail, delete folders or save to connected drives.',    desc: 'folder (create/rename/delete), email_organize (move, copy, flag, archive), email_search_and_move, save to a connected Google Drive or OneDrive.', required: false, destructive: false },
  'delete:email':    { icon: 'trash',  title: 'Delete emails', example: 'Delete individual messages or many at once.',              desc: 'email_delete (delete and bulk-delete messages).', required: false, destructive: true },
  'manage:drafts':   { icon: 'copy',   title: 'Manage drafts', example: 'Write or delete drafts without sending.',              desc: 'draft_list, draft (create/reply/update/delete). Sending a draft also needs send:email.', required: false, destructive: false },
  'manage:contacts': { icon: 'users',  title: 'Manage contacts', example: 'Find people and propose edits for approval.',            desc: 'Find people in recent mail. For address books you separately enable for editing, request contact changes that require your approval.', required: false, destructive: false },
  'schedule:email':  { icon: 'bell',   title: 'Schedule emails', example: 'Schedule or cancel future sends.',            desc: 'schedule_list, schedule (create/cancel).', required: false, destructive: false },
  // Not marked destructive: an automation can never delete mail, and the two
  // actions that leave the mailbox (forward, draft_reply) are approval-gated or
  // produce a draft. It is still a standing, unattended capability rather than
  // a one-off call, which is what the description has to make plain.
  'manage:automations': { icon: 'zap', title: 'Run scheduled automations', example: 'Sort mail unattended. Forwarding requires approval.', desc: 'automation_read (list/get/runs/preview), automation (create/update/enable/disable/delete): rules that sort mail on a schedule with nobody watching. Never deletes; forwarding needs approval.', required: false, destructive: false },
};

export default async function AuthorizePage({ searchParams }) {
  const params = await searchParams;

  const clientId        = params.client_id             ?? '';
  const redirectUri     = params.redirect_uri           ?? '';
  const rawScope        = params.scope                  ?? '';
  const state           = params.state                  ?? '';
  const codeChallenge   = params.code_challenge         ?? '';
  const challengeMethod = params.code_challenge_method  ?? '';
  const rawResource     = params.resource               ?? '';

  // ── 1. Validate client_id is present ─────────────────────────────────────
  if (!clientId) {
    return <ErrorPage title="Missing client_id" message="The authorization request did not include a client_id parameter." />;
  }

  // ── 2. Reject non-S256 PKCE immediately ──────────────────────────────────
  // A missing code_challenge is refused after the client is resolved (3b):
  // only a confidential client may leave it out.
  if (challengeMethod && challengeMethod !== 'S256') {
    return <ErrorPage title="Unsupported PKCE method" message="Only code_challenge_method=S256 is supported. The plain method is rejected." />;
  }

  // ── 2b. RFC 8707 resource indicator ──────────────────────────────────────
  // Optional (older MCP clients omit it), but when present it must name the
  // one resource this server issues tokens for. The OAuth error is
  // `invalid_target`; rendered inline like every other request error here,
  // since we never redirect an error to a redirect_uri we have not validated.
  const resourceCheck = validateResourceIndicator(rawResource);
  if (!resourceCheck.ok) {
    return <ErrorPage title="Invalid resource (invalid_target)" message={resourceCheck.description} />;
  }
  const resource = resourceCheck.resource;

  // ── 3. Resolve the client ────────────────────────────────────────────────
  // There are two ways to be a client here, and the client_id itself says
  // which:
  //
  //   claude-desktop, dyn_…   a row in oauth_clients, put there by a seed
  //                           migration or by RFC 7591 dynamic registration.
  //   https://…               a Client ID Metadata Document: the URL
  //                           dereferences to the client's own OAuth metadata,
  //                           so there is no registration call and no row.
  //
  // Both produce the same client shape, so everything below this block, and
  // the consent component itself, is unaware of which one it is rendering. The
  // one place the difference must NOT be forgotten is the redirect_uri check
  // in section 4: a CIMD document is held to its own matching rule.
  //
  // For CIMD the client_name below is the HOST of the client_id URL, never the
  // document's self-asserted client_name. See lib/oauth/cimd.ts for why that
  // substitution is the security control and not a cosmetic choice.
  let supabase = await createClient();
  const isCimd = looksLikeUrlClientId(clientId);

  let oauthClient;

  if (isCimd) {
    // This is an unauthenticated GET and the URL is the requester's to choose,
    // so the outbound fetch is rate limited per IP on top of the in-process
    // document cache and the SSRF guard inside resolveCimdClient.
    const requestHeaders = await headers();
    const requestIp = requestHeaders.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
    if (await checkRateLimit(`oauth:cimd:${requestIp}`, 30, 600_000)) {
      return <ErrorPage title="Too many requests" message="Too many client metadata lookups from this address. Wait a few minutes and try again." />;
    }

    const resolved = await resolveCimdClient(clientId);
    if (!resolved.ok) {
      if (isClaudeMetadataUnavailable(clientId, resolved)) {
        return <div className="auth-shell"><div className="az-wrap"><div className="az-card">
          <ClaudeRetry />
        </div></div></div>;
      }
      return <ErrorPage title="Client metadata could not be verified" message={resolved.message} />;
    }
    oauthClient = resolved.value;

    // A CIMD client has no row of its own, so the only way to stop one is an
    // oauth_clients row inserted by hand for exactly that URL with
    // deactivated_at set. Nothing else on such a row is read: the document
    // still supplies the redirect_uris and the host still supplies the name.
    const { data: blocked } = await supabase
      .from('oauth_clients')
      .select('deactivated_at')
      .eq('client_id', oauthClient.client_id)
      .not('deactivated_at', 'is', null)
      .maybeSingle();

    if (blocked) {
      return <ErrorPage title="Application deactivated" message="This application has been deactivated and can no longer request authorization." />;
    }
  } else {
    const { data: registered, error: clientError } = await supabase
      .from('oauth_clients')
      .select('client_id, client_name, client_byline, redirect_uris, scopes_allowed, logo_url, is_first_party, deactivated_at, client_type')
      .eq('client_id', clientId)
      .single();

    if (clientError || !registered) {
      return <ErrorPage title="Unknown application" message={`No registered application found for client_id "${clientId}".`} />;
    }

    if (registered.deactivated_at) {
      return <ErrorPage title="Application deactivated" message="This application has been deactivated and can no longer request authorization." />;
    }

    oauthClient = registered;
  }

  // ── 3b. PKCE ─────────────────────────────────────────────────────────────
  // Required for every client except a confidential one, which authenticates
  // with its secret at the token endpoint (Copilot Studio cannot send PKCE).
  if (!codeChallenge && oauthClient.client_type !== 'confidential') {
    return <ErrorPage title="Missing code_challenge" message="PKCE is required. Include a code_challenge parameter." />;
  }

  // ── 4. Validate redirect_uri ──────────────────────────────────────────────
  let resolvedRedirectUri = redirectUri;
  if (!resolvedRedirectUri) {
    if (oauthClient.redirect_uris.length === 1) {
      resolvedRedirectUri = oauthClient.redirect_uris[0];
    } else {
      return <ErrorPage title="Missing redirect_uri" message="redirect_uri is required when the client has multiple registered URIs." />;
    }
  }

  // Never a script-running or browser-internal scheme (javascript:, data:,
  // file:, ...), whatever the client registered. The consent component assigns
  // this URI to window.location on Allow and on Deny, on our own origin. Rows
  // registered before this check existed are caught here too.
  if (!isSafeRedirectScheme(resolvedRedirectUri)) {
    return <ErrorPage title="Invalid redirect_uri" message="The redirect_uri uses a URL scheme that is not allowed for an OAuth redirect." />;
  }

  if (isCimd) {
    // Same origin as the client_id URL, or a loopback URI compared with the
    // PORT IGNORED (RFC 8252 §7.3). A plain `includes` would be wrong in both
    // directions here: it would refuse every native client, which binds an
    // ephemeral port its document cannot name in advance, and it would not
    // enforce the same-origin rule the document's own entries are held to.
    if (!redirectUriAllowed(oauthClient.client_id, oauthClient.redirect_uris, resolvedRedirectUri)) {
      return <ErrorPage title="Invalid redirect_uri" message="The redirect_uri is not listed in the client ID metadata document, or is not on the same origin as the client_id." />;
    }
    // No isValidRedirectUri here on purpose. redirectUriAllowed has already
    // narrowed a CIMD redirect to loopback or to the client_id's own origin,
    // and that origin was resolved and checked against the SSRF range tables
    // before the document was fetched. Running the older guard as well would
    // wrongly refuse http://[::1]/…, which the connector docs name explicitly
    // as a native-client redirect.
  } else {
    if (!registeredRedirectUriAllowed(oauthClient.redirect_uris, resolvedRedirectUri)) {
      return <ErrorPage title="Invalid redirect_uri" message="The redirect_uri does not match any URI registered for this application." />;
    }

    // SSRF guard: only for http/https URIs (custom schemes are safe)
    const looksLikeHttp = resolvedRedirectUri.startsWith('http://') || resolvedRedirectUri.startsWith('https://');
    if (looksLikeHttp) {
      const safe = await isValidRedirectUri(resolvedRedirectUri);
      if (!safe) {
        return <ErrorPage title="Invalid redirect_uri" message="The redirect_uri resolves to a disallowed host." />;
      }
    }
  }

  // ── 5. Resolve the selectable scope menu ──────────────────────────────────
  // Offer EVERY scope the client is permitted to use (its scopes_allowed, in our
  // canonical VALID_SCOPES order) so the user can choose what to grant — not just
  // whatever the client put in the `scope` param. Many MCP clients (especially
  // dynamically-registered ones) send no `scope` at all; without this they'd land
  // on a read-only default with nothing to select.
  let offeredScopes = [...VALID_SCOPES].filter((s) =>
    oauthClient.scopes_allowed.includes(s),
  );
  // Scopes the client explicitly asked for, narrowed to what it may hold. This
  // does NOT restrict what the user may select (the whole menu above stays
  // selectable); it decides which card the screen OPENS on, and it feeds the
  // "previously approved" hint below.
  //
  // Since 2026-09-09 the /api/mcp challenge (now mcp-server/web-ingress.ts) asks for
  // `read:email` alone rather than all nine scopes, so this is now a real
  // signal for the clients that send one: claude.ai's authorize request arrives
  // as `scope=read:email`, verified on the wire. The default-selection rule is
  // in lib/oauth/consent-presets.ts, which also explains why a request with no
  // `scope` param at all keeps the older, wider default.
  let clientRequestedScopes = rawScope
    .split(/[\s,]+/)
    .filter(Boolean)
    .filter((s) => offeredScopes.includes(s));

  // The OIDC identity scopes, kept apart from everything above. They are not
  // permissions in the sense this screen is about: they grant no mailbox
  // access, only `sub`, `email` and `email_verified` at /api/oauth/userinfo,
  // which is what lets a ChatGPT Business or Enterprise admin restrict this
  // connector to their own email domain. So they get no checkbox and no place
  // in the menu; the screen states them as a line of text, and the POST
  // forwards them so the grant records what the client actually asked for.
  const identityScopes = rawScope
    .split(/[\s,]+/)
    .filter((s) => s === 'openid' || s === 'email');

  // ── 6. Require authentication ─────────────────────────────────────────────
  let { data: { user } } = await supabase.auth.getUser();
  let mobile = null;
  if (!user && managedMobileReady()) {
    const jar = await cookies();
    const ios = /iPhone|iPad|iPod/i.test((await headers()).get('user-agent') ?? '');
    const setup = jar.has('__Host-mcpe-browser');
    // Only offer pairing after the normal client, resource and redirect checks.
    const { offerConsent, reviewConsent, claimLaunch } = await import('@/lib/mobile/consent');
    const offer = offerConsent(params);
    if (offer && (ios || setup)) {
      mobile = await reviewConsent(jar, offer.digest, !ios).catch(() => null);
      if (!mobile && ios && !setup && await claimLaunch(offer, params.app_launch).catch(() => false)) {
        const returnTo = authorizeReturnPath(params, { [SIGNUP_ENTRY_PARAM]: SIGNUP_ENTRY_VALUE });
        return <MobileConsent scheme={mobileScheme()} intent={offer.intent} client={offer.client} path={authorizeReturnPath(params)}
          fallback={`/signup?redirect=${encodeURIComponent(returnTo)}`} />;
      }
      if (mobile) {
        user = mobile.user;
        supabase = mobile.db;
      }
    }
  }

  if (!user) {
    // Encode the whole return path as ONE value. Without this, the nested query
    // string (redirect_uri, scope, state, code_challenge…) leaks into /signup's
    // own params and `redirect` truncates at the first `&`, so the user returns
    // to /authorize missing code_challenge etc. and the OAuth flow dies with a
    // "Missing code_challenge" error. This is the common path for a logged-out
    // user connecting a client (Claude/ChatGPT/Cursor/VS Code) before they have
    // a session.
    //
    // /signup, not /login (2026-10-26): 103 of 107 connector-first users had
    // no account yet. The signup page leads with Google, carries `redirect`
    // through Google, Microsoft, GitHub and email signup, and links "Have an
    // account? Sign in" to /login with the same redirect. The marker lets the
    // consent screen count a new account that came back this way
    // (authorize_signup_redirect).
    const returnTo = authorizeReturnPath(params, { [SIGNUP_ENTRY_PARAM]: SIGNUP_ENTRY_VALUE });
    redirect(`/signup?redirect=${encodeURIComponent(returnTo)}`);
  }

  if (params[SIGNUP_ENTRY_PARAM] === SIGNUP_ENTRY_VALUE && chipClientFromUrl(resolvedRedirectUri) === 'chatgpt') {
    const { noteChatGPTStep } = await import('@/lib/experiments/chatgpt-step');
    await noteChatGPTStep(isYoungWorkspace(user.created_at, ENROLL_WINDOW_MS) ? 'return_recent' : 'return_existing');
  }

  // ── 7. Fetch the active workspace and its inboxes ─────────────────────────
  //    Match the workspace the consent POST will mint the key for.
  const activeWorkspaceId = mobile?.workspace ?? await resolveActiveWorkspaceId(supabase, user.id);
  const air = await airJourney();
  const { data: workspace } = activeWorkspaceId
    ? await supabase
        .from('workspaces')
        .select(air ? 'id, display_name, slug, owner_id, created_at, chat_send_confirm_enabled'
          : 'id, display_name, slug, owner_id, created_at')
        .eq('id', activeWorkspaceId)
        .is('deleted_at', null)
        .maybeSingle()
    : { data: null };

  // ── 7b. Cap the menu to what the caller's role may grant ──────────────────
  //    A viewer may only hold the read-only allow-list (the same rule as the
  //    API keys page), so the menu offers nothing else, and the screen says why
  //    the other levels are unavailable. The consent POST enforces the same
  //    cap; this keeps the screen honest so a viewer is never offered a
  //    checkbox the server would refuse. Owner/admin/member: unchanged.
  let roleLimited = false;
  let workspaceRole = null;
  if (workspace) {
    const { role } = await lookupWorkspaceRole(supabase, workspace.id, user.id);
    workspaceRole = role;
    if (role && isScopeLimitedRole(role)) {
      roleLimited = true;
      offeredScopes = scopesAllowedForRole(role, offeredScopes);
      clientRequestedScopes = clientRequestedScopes.filter((s) => offeredScopes.includes(s));
    }
  }

  const directory = oauthClient.client_id === DIRECTORY_CLIENT;
  let inboxes = [];
  if (workspace) {
    const { data: inboxRows } = await supabase
      .from('inboxes')
      .select(air
        ? 'id, email_address, display_name, provider, status, send_review_mode, send_approval_required, visibility, owner_user_id'
        : 'id, email_address, display_name, provider, status')
      .eq('workspace_id', workspace.id)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });
    const rows = inboxRows ?? [];
    const eligible = directory ? await directoryIds(workspace.id, rows.map(row => row.id)) : null;
    inboxes = rows.filter(row => !eligible || eligible.has(row.id)).map(row => {
      if (!air) return row;
      return {
        id: row.id, email_address: row.email_address, display_name: row.display_name,
        provider: row.provider, status: row.status,
        sendingRuleV2: sendingRollout(workspace.id).web,
        reviewMode: resolveMode(row.send_review_mode, row.send_approval_required),
        canEditReview: !mobile && canManageWorkspace(workspaceRole) && canManageMailbox(workspaceRole, row, user.id),
      };
    });
  }

  // ── 7c. Connector-first onboarding ────────────────────────────────────────
  //    A workspace created in the last day reaching consent is a
  //    connector-first signup: assign its onboarding arms and remember which
  //    AI app this client is (src/lib/onboarding/entry.ts). After the
  //    response, so consent never waits on it; it never throws.
  if (workspace) {
    const workspaceId = workspace.id;
    after(() => noteConnectorFirstWorkspace({
      workspaceId,
      userId: user.id,
      userEmail: user.email ?? null,
      redirectUri: resolvedRedirectUri,
    }));
  }

  //    A password signup that started in an AI app lands here first and may
  //    never open the dashboard, where its device and country are otherwise
  //    recorded (app/dashboard/[[...section]]/page.js): a third of the email
  //    signups in December 2026 had no country for that reason. Same gate, same
  //    headers, and the first write wins, so both places can do it.
  if (shouldStampDeviceOnDashboard({ provider: user.app_metadata?.provider, userCreatedAt: user.created_at })) {
    const requestHeaders = await headers();
    const device = deviceClassFromHeaders(requestHeaders);
    const country = countryFromHeaders(requestHeaders);
    const acceptLanguage = requestHeaders.get('accept-language');
    after(() => stampAcquisitionDevice(createServiceRoleClient(), { ownerId: user.id, device }));
    after(() => stampAcquisitionCountry(createServiceRoleClient(), { ownerId: user.id, country }));
    after(() => stampArabicGuideBrowserLanguage(createServiceRoleClient(), { ownerId: user.id, acceptLanguage }));
  }

  // Paired sessions authorize future inboxes directly. Mailbox setup needs a full web session.
  const hasActiveInbox = inboxes.some(inbox => inbox.status === 'active');
  const youngWorkspace = isYoungWorkspace(workspace?.created_at, ENROLL_WINDOW_MS);
  const connectorFirst = Boolean(workspace) && (inboxes.length === 0 || youngWorkspace);
  const preferStandard = connectorFirst && identifyClaudeAiClient(resolvedRedirectUri);
  const chipClient = chipClientFromUrl(resolvedRedirectUri);

  // Keep enrolling new workspaces for subsequent dashboard visits.
  if (workspace && !roleLimited && (inboxes.length === 0 || params.connected === 'outlook')) {
    try {
      await getOnboardingVariant(workspace.id, {
        ownerEmail: workspace.owner_id === user.id ? (user.email ?? null) : null,
        workspaceCreatedAt: workspace.created_at ?? null,
      });
    } catch (error) {
      console.error('[authorize] onboarding variant failed', error instanceof Error ? error.message : String(error));
    }
  }
  const showInboxStep = !mobile && Boolean(workspace) && !roleLimited && !hasActiveInbox;

  if (workspace) {
    const workspaceId = workspace.id;
    const db = () => createServiceRoleClient();
    // A new account made through the /signup redirect, back on consent.
    if (params[SIGNUP_ENTRY_PARAM] === SIGNUP_ENTRY_VALUE && youngWorkspace && workspace.owner_id === user.id) {
      // A connector-first email signup can skip the dashboard altogether.
      // If the keepalive was interrupted, repeat the idempotent join here.
      if (process.env.AIR_JOURNEY_RELEASE === 'enabled') {
        await linkExperimentSubjectForRequest({ workspaceId, userId: user.id, userCreatedAt: user.created_at });
      }
      after(() => recordAuthorizeFunnelOnce(db(), { workspaceId, stage: 'authorize_signup_redirect', client: chipClient }));
    }
    // Back from a Microsoft mailbox sign-in started on the inbox step.
    if (params.connected === 'outlook' && hasActiveInbox) {
      after(() => recordAuthorizeFunnelOnce(db(), { workspaceId, stage: 'authorize_inbox_connected', client: chipClient }));
    }
  }

  // ── 8. Store state nonce server-side ──────────────────────────────────────
  if (state) {
    await storeStateNonce(user.id, state);
  }

  // ── 9. Check if all requested scopes are already consented ──────────────
  // Never auto-redirect from a GET. Always render the consent UI so the user
  // has an explicit chance to review and confirm each authorization.
  let preApproved = false;
  if (clientRequestedScopes.length > 0 && workspace) {
    const { data: consent } = await supabase
      .from('oauth_consents')
      .select('scopes')
      .eq('user_id', user.id)
      // oauthClient.client_id, not the raw param: a CIMD client_id is stored
      // in its normalised form, so a request that spells the same URL slightly
      // differently must still find the consent it already granted.
      .eq('client_id', oauthClient.client_id)
      .maybeSingle();

    preApproved = !!(consent && clientRequestedScopes.every((s) => consent.scopes.includes(s)));
  }

  // ── 10. Issue CSRF token for the consent form ─────────────────────────────
  const csrfToken = await issueCsrfToken(user.id);
  const mobileReview = mobile ? await mobile.form({
    csrf_token: csrfToken, client_id: oauthClient.client_id, redirect_uri: resolvedRedirectUri,
    state, code_challenge: codeChallenge, challenge_method: challengeMethod, resource, identity_scopes: identityScopes,
  }) : null;

  // ── 11. Render consent UI ─────────────────────────────────────────────────
  // Whether this client ignores the HTTP 403 insufficient_scope step-up, so a
  // narrow default would strand it (OpenAI's app review, 2026-09-25). Computed
  // here, after section 3 resolved the client and section 4 validated the
  // redirect_uri, because both inputs are only trustworthy once validated. The
  // rule and why client_name is not consulted: lib/oauth/consent-presets.ts.
  const clientCannotStepUp = identifyStepUpLimitedClient({
    clientId: oauthClient.client_id,
    redirectUri: resolvedRedirectUri,
  }) !== null;

  // Who the screen says is asking, keyed on the VALIDATED redirect_uri: the
  // code goes to that host, so that host is what the user must see. A DCR
  // client's client_name and client_uri are self-asserted by an anonymous
  // registrant and never become the identity on their own. The rule:
  // lib/oauth/client-identity.ts.
  const identity = describeClientIdentity({
    clientId:     oauthClient.client_id,
    clientName:   oauthClient.client_name,
    clientByline: oauthClient.client_byline,
    isCimd,
    redirectUri:  resolvedRedirectUri,
  });

  const scopesWithMeta = offeredScopes.map((scope) => ({
    scope,
    ...(SCOPE_META[scope] ?? { icon: 'key', title: scope, desc: '', required: false, destructive: false }),
  }));

  return (
    <AuthorizeApp
      air={air}
      chatEnabled={workspace?.chat_send_confirm_enabled === true}
      client={{
        client_id:      oauthClient.client_id,
        client_name:    identity.displayName,
        client_byline:  identity.byline,
        logo_url:       oauthClient.logo_url,
        is_first_party: oauthClient.is_first_party,
      }}
      identity={{
        verification:       identity.verification,
        sharedPlatform:     identity.sharedPlatform,
        selfReportedName:   identity.selfReportedName,
        destinationKind:    identity.destinationKind,
        destinationLabel:   identity.destinationLabel,
        impersonates:       identity.impersonates,
      }}
      workspaceName={workspace?.display_name ?? ''}
      accountEmail={user.email ?? ''}
      requestedScopes={scopesWithMeta}
      clientRequestedScopes={clientRequestedScopes}
      clientCannotStepUp={clientCannotStepUp}
      phoneSetup={Boolean(mobile) || /iPhone|iPad|iPod|Android|Macintosh.*Mobile/i.test((await headers()).get('user-agent') ?? '')}
      roleLimited={roleLimited}
      identityScopes={identityScopes}
      inboxes={inboxes}
      redirectUri={resolvedRedirectUri}
      issuer={issuerBase()}
      oauthState={state}
      codeChallenge={codeChallenge}
      challengeMethod={challengeMethod || 'S256'}
      resource={resource}
      csrfToken={csrfToken}
      mobileReview={mobileReview}
      mobileWebSetup={mobile && !roleLimited && !hasActiveInbox
        ? '/signup?redirect=' + encodeURIComponent(authorizeReturnPath(params, { specific: '1' })) : null}
      preApproved={preApproved}
      preferStandard={preferStandard}
      directory={directory}
      directorySetup={directory && !mobile && !roleLimited ? {
        returnTo: authorizeReturnPath(params),
        failed: params.failed === '1',
        fastmail: fastmailOAuthConfigured(),
        zoho: directoryZohoEnabled(),
      } : null}
      inboxStep={!directory && showInboxStep ? {
        client: chipClient,
        userEmail: user.email ?? '',
        // Where a Microsoft sign-in started on the step comes back to.
        returnTo: authorizeReturnPath(params),
      } : null}
      resumeSpecific={directory || params.specific === '1'}
      connectedOnStep={params.connected === 'outlook' && hasActiveInbox}
    />
  );
}

function ErrorPage({ title, message }) {
  return (
    <div className="auth-shell">
      <div className="az-wrap">
        <div className="az-card" style={{ padding: '40px 32px', textAlign: 'center' }}>
          <div style={{
            width: 48, height: 48, borderRadius: '50%',
            background: 'var(--red-100, #fee2e2)',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: 20,
          }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
                 stroke="var(--red-600, #dc2626)" strokeWidth="2.2"
                 strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="8" x2="12" y2="12"/>
              <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
          </div>
          <h1 style={{ fontFamily: 'var(--font-sans)', fontSize: 20, fontWeight: 700, color: 'var(--fg-1)', marginBottom: 10 }}>
            {title}
          </h1>
          <p style={{ fontFamily: 'var(--font-sans)', fontSize: 14, color: 'var(--fg-3)', lineHeight: 1.6, marginBottom: 28, maxWidth: 380, margin: '0 auto 28px' }}>
            {message}
          </p>
          <a href="/dashboard" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 14, fontWeight: 500, color: 'var(--brand)', textDecoration: 'none' }}>
            ← Return to dashboard
          </a>
        </div>
      </div>
    </div>
  );
}
