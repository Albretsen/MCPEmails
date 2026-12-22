import { publicRequestUrl } from '@/lib/deploy/direct-staging';
import { linkExperimentSubjectForRequest } from '@/lib/experiments/link-request';
import { connectorFragment, connectorReturn, recoveryReturn } from '@/lib/auth/connector-return.mjs';
import { connectorSourceFromAuthorize } from '@/lib/acquisition-context.mjs';
import { after, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { acquisitionFromParams, isNewAccountSignup } from '@/lib/acquisition-context.mjs';
import { deviceClassFromHeaders } from '@/lib/acquisition-device.mjs';
import { stampAcquisitionDevice } from '@/lib/acquisition-device-stamp';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { stampAcquisitionCountry } from '@/lib/acquisition-country-stamp';
import { stampArabicGuideBrowserLanguage } from '@/lib/acquisition-browser-language';
import {
  clearConsentCookieString,
  consentVersionFromCookieHeader,
} from '@/lib/marketing-consent.mjs';
import { microsoftSignInRefusal, oauthErrorReason } from '@/lib/auth/microsoft-sign-in';
import { ssoRouteForEmail, isSsoUser, type SsoLookupRpc } from '@/lib/sso/sign-in';
import { mayUseThisDeployment, STAGING_RESTRICTED_REASON } from '@/lib/env/app-env';
import { completeSsoSignIn, findSsoConnectionVia } from '@/lib/sso/join';
import { addWorkspaceMemberVia } from '@/lib/sso/workspace-member';
import { clientIpFromHeaders, recordSsoAuditVia } from '@/lib/sso/audit';
import { mayHaveLinkReset, sendAccountLinkResetNotice } from '@/lib/email/account-link-reset';
import { attachReferral } from '@/lib/referrals/attach';
import { assignOnboardingAtSignup } from '@/lib/onboarding/variant';
import { onboardingEntryPath } from '@/lib/onboarding/entry';
import {
  clearReferralCookieString,
  referralCookieFromHeader,
  referralIpHash,
} from '@/lib/referrals/server';

// ---------------------------------------------------------------------------
// Route config
// ---------------------------------------------------------------------------

/**
 * The Supabase code-for-session exchange is an outbound call plus a
 * handful of database writes; 15s is generous but bounded.
 *
 * Declared here rather than in a `functions` block in vercel.json: the Vercel
 * project's Root Directory is apps/web, so a repo-root vercel.json is never
 * loaded and its maxDuration values silently do nothing.
 */
export const maxDuration = 15;

/**
 * GET /auth/callback
 *
 * Supabase redirects here after a user clicks a magic link or completes
 * an OAuth flow. The `code` query parameter contains a PKCE authorization
 * code that must be exchanged for a session.
 *
 * On success: writes session cookies and redirects to /dashboard (or the
 *   `next` query param if present, to support "redirect back after login").
 * On failure: redirects to /auth/error so the user sees a clear message
 *   rather than a blank page or raw JSON.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = publicRequestUrl(request.url);

  const code = searchParams.get('code');
  // `next` lets the middleware preserve the originally-requested URL.
  const next = searchParams.get('next') ?? '/dashboard';
  const acquisition = acquisitionFromParams(searchParams);
  const recovery = recoveryReturn(searchParams, request.headers.get('cookie'));
  const connector = connectorReturn(next);
  const phoneReset = next === '/reset-password' && !recovery && searchParams.get('mobile') === '1';
  const expiredReset = '/reset-password?expired=1' + (phoneReset ? '&from=mobile' : connectorFragment(recovery));
  async function authFailure(reason: string) {
    if (connector) {
      const entry = new URL('/login', origin);
      entry.searchParams.set('redirect', connector);
      if (connectorSourceFromAuthorize(entry) === 'connector_chatgpt') {
        try {
          const { noteChatGPTStep } = await import('@/lib/experiments/chatgpt-step');
          await noteChatGPTStep(reason === 'oauth_cancelled' ? 'cancelled' : 'callback_error');
        } catch { /* Diagnostics must never block recovery. */ }
      }
    }
    const fragment = connectorFragment(connector || recovery);
    return NextResponse.redirect(`${origin}/auth/error?reason=${encodeURIComponent(reason)}${fragment}`);
  }

  if (!code) {
    // Linking a sign-in method from Settings (MCPE-16) that failed: back to
    // Settings with one word, not to the sign-in error page, since the person
    // is still signed in. identity_already_exists means that Google or GitHub
    // login is another MCPEmails account; Settings offers to sign in there.
    if (next.startsWith('/dashboard/settings?linked=')) {
      const linkError = searchParams.get('error_code') === 'identity_already_exists'
        || /already linked/i.test(searchParams.get('error_description') ?? '')
        ? 'elsewhere'
        : 'failed';
      return NextResponse.redirect(`${origin}/dashboard/settings?link_error=${linkError}#sign-in-methods`);
    }
    // Supabase also uses access_denied for a spent recovery link. Offer
    // another reset instead of treating it as a cancelled provider login.
    if (next === '/reset-password' && searchParams.get('error_code') === 'otp_expired') {
      return NextResponse.redirect(`${origin}${expiredReset}`);
    }
    // A failed OAuth sign-in comes back with `error` and `error_description`
    // instead of a code: the user cancelled, or (Microsoft) their organization
    // requires an admin to approve the app first. Name those; anything else is
    // a malformed or already-used link.
    const reason = oauthErrorReason(searchParams) ?? 'missing_code';
    return authFailure(reason);
  }

  const supabase = await createClient();
  const { data: exchanged, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    // Reopening the callback URL itself can still include the spent code.
    // Keep transient errors and unrelated OAuth failures on their usual path.
    if (next === '/reset-password' && error.code && [
      'flow_state_expired', 'flow_state_not_found', 'otp_expired',
      'pkce_code_verifier_not_found', 'bad_code_verifier',
    ].includes(error.code)) {
      return NextResponse.redirect(`${origin}${expiredReset}`);
    }
    // Common causes: code already used, link expired (>60 min), or PKCE
    // verifier mismatch. Surface a clear error page.
    return authFailure(error.message);
  }

  // Sign in with Microsoft: refuse the session unless Microsoft vouches for
  // the email (`xms_edov`). An unverified Entra email claim is an account
  // takeover path, because Supabase links identities by email. Runs before any
  // write below, so a refused sign-in records no consent and no attribution.
  // Scope 'local' ends only this session: if the identity was linked to an
  // existing account, that account's other sessions belong to its owner.
  const refusal = microsoftSignInRefusal(exchanged?.user);
  if (refusal) {
    await supabase.auth.signOut({ scope: 'local' });
    const refused = await authFailure(refusal);
    refused.headers.append(
      'set-cookie',
      clearConsentCookieString({ secure: publicRequestUrl(request.url).protocol === 'https:' }),
    );
    return refused;
  }

  // Staging only (APP_ENV=staging): an address outside
  // EMAIL_RECIPIENT_ALLOWLIST may not sign in or sign up. An account this
  // exchange just created (first OAuth sign-in, first magic link) is deleted
  // again, so a stranger leaves nothing behind. Always passes in production.
  if (exchanged?.user && !mayUseThisDeployment(exchanged.user.email)) {
    await supabase.auth.signOut({ scope: 'local' });
    if (isNewAccountSignup(exchanged.user.created_at)) {
      const { error: deleteError } = await createServiceRoleClient().auth.admin.deleteUser(exchanged.user.id);
      if (deleteError) console.error('[auth-callback] staging: deleting a refused new user failed:', deleteError.message);
    }
    return NextResponse.redirect(`${origin}/auth/error?reason=${STAGING_RESTRICTED_REASON}`);
  }

  // SAML SSO: the account has no personal workspace (the new-user trigger
  // skips `sso:` users), so it joins its company's workspace here, on every
  // sign-in, through the team tier's add_workspace_member. Anything that
  // stops the join refuses the session (see src/lib/sso/join.ts). Scope
  // 'local' ends only this session.
  const exchangedUser = exchanged?.user ?? null;
  if (exchangedUser && isSsoUser(exchangedUser)) {
    const service = createServiceRoleClient();
    const rpc = (service.rpc as unknown as SsoLookupRpc).bind(service);
    const sso = await completeSsoSignIn(
      {
        routeForEmail: (email) => ssoRouteForEmail(rpc, email),
        findConnection: findSsoConnectionVia(service),
        addMember: addWorkspaceMemberVia(service),
        audit: recordSsoAuditVia(service),
      },
      exchangedUser,
      {
        ipAddress: clientIpFromHeaders(request.headers),
        userAgent: request.headers.get('user-agent'),
      },
    );
    if (!sso.ok) {
      await supabase.auth.signOut({ scope: 'local' });
      return authFailure(sso.reason);
    }
  }

  // The first provider sign-in on a password account removes older access (the
  // account_link_reset trigger). Tell the owner once, after the response.
  if (exchangedUser && mayHaveLinkReset(exchangedUser)) {
    after(() => sendAccountLinkResetNotice(createServiceRoleClient(), exchangedUser.id));
  }

  // Marketing consent ticked on the signup page before a Google/GitHub
  // button (see src/lib/marketing-consent.mjs). Read here, cleared below on
  // every outcome, and recorded only for an account this exchange created.
  const consentVersion = consentVersionFromCookieHeader(request.headers.get('cookie'));
  const needsUser = searchParams.has('acq') || consentVersion !== null;
  const user = needsUser ? (await supabase.auth.getUser()).data.user : null;

  if (consentVersion && user && isNewAccountSignup(user.created_at)) {
    try {
      // Service role: the consent columns are not writable by the user's own
      // session (users_marketing_consent_guard). The RPC stamps now() and
      // refuses accounts older than 10 minutes or ones that already consented.
      const { error: consentError } = await createServiceRoleClient().rpc(
        'record_signup_marketing_consent',
        { p_user_id: user.id, p_source: consentVersion },
      );
      if (consentError) {
        console.error('[auth-callback] recording marketing consent failed:', consentError.message);
      }
    } catch (err) {
      // Never block a sign-in on this. A missed record means no marketing
      // email, which is the safe direction.
      console.error('[auth-callback] recording marketing consent failed:', err);
    }
  }

  if (searchParams.has('acq')) {
    // The login page also carries acquisition params, because a first OAuth
    // login creates the account. That means this callback now runs for
    // returning users too, and an account predating attribution still has a
    // NULL source: without this check their next login would be stamped with
    // today's landing page instead of their real first touch. Only stamp an
    // account this exchange just created.
    if (user && isNewAccountSignup(user.created_at)) {
      // Service role: the user's own session cannot write public.workspaces at
      // all (20261016160100_workspaces_server_owned_writes.sql), so a signed-in
      // user can never set attribution, plan or billing columns themselves.
      // The owner filter below is what scopes the write to this account.
      const service = createServiceRoleClient();
      // First-touch only: never overwrite a previously attributed workspace.
      await service
        .from('workspaces')
        .update({
          acquisition_source: acquisition.source,
          acquisition_landing: acquisition.landing,
          acquisition_landing_path: acquisition.landingPath,
          acquisition_locale: acquisition.locale,
          acquisition_referrer: acquisition.referrer,
          acquisition_utm_source: acquisition.utmSource,
          acquisition_utm_medium: acquisition.utmMedium,
          acquisition_utm_campaign: acquisition.utmCampaign,
        })
        .eq('owner_id', user.id)
        .is('acquisition_source', null);

      // Phone, tablet or desktop, from the headers of THIS request: the
      // provider redirected the user's own browser here, so it is the one
      // request in an OAuth signup that carries the real User-Agent (the
      // session is created server-side, and auth.sessions records `node`).
      // Only the class is kept. A statement of its own, so the attribution
      // write above cannot fail on this column before its migration is
      // applied. It filters on its own NULL and never throws.
      await stampAcquisitionDevice(service, {
        ownerId: user.id,
        device: deviceClassFromHeaders(request.headers),
      });

      // The country, from Vercel's x-vercel-ip-country on this same request,
      // for the same reason: it is the user's own browser, so the code places
      // the person, not a server. Only the two letters are kept, never the IP.
      // Its own statement, first write wins, never throws.
      await stampAcquisitionCountry(service, {
        ownerId: user.id,
        country: countryFromHeaders(request.headers),
      });

      // The browser language, only for a signup that landed on the Arabic guide.
      // After the attribution write above, which is what it reads. Never throws.
      await stampArabicGuideBrowserLanguage(service, {
        ownerId: user.id,
        acceptLanguage: request.headers.get('accept-language'),
      });
    }
  }

  // Referral link opened in this browser (app/r/[code]/route.ts). Attached
  // once, here, and the cookie is cleared below on every outcome, so a later
  // login on a shared computer cannot attach someone else. attachReferral
  // applies every rule (new account, no paid history, not the same person);
  // nothing it does, throws or refuses may change where this login goes.
  const referralCode = referralCookieFromHeader(request.headers.get('cookie'));
  if (referralCode && exchangedUser) {
    try {
      // Loaded here, not at module scope: the Stripe client throws at import
      // without STRIPE_SECRET_KEY, and that must never take the callback down.
      const { stripe } = await import('@/lib/stripe/client');
      await attachReferral(createServiceRoleClient(), stripe, {
        code: referralCode,
        friend: exchangedUser,
        via: 'cookie',
        ipHash: referralIpHash(clientIpFromHeaders(request.headers)),
      });
    } catch (err) {
      console.error('[auth-callback] referral attach failed:', err instanceof Error ? err.message : String(err));
    }
  }

  // Session cookies are now written. Redirect to the dashboard (or the
  // originally-requested path stored in the `next` param).
  // Only allow same-origin relative `next` paths to prevent open-redirect
  // attacks. A protocol-relative URL like `//evil.com` (or `/\evil.com`)
  // passes a bare startsWith('/') check but resolves to an external origin.
  const isSafeNext =
    next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\');
  let redirectPath = isSafeNext ? next + connectorFragment(recovery) : '/dashboard';

  // supabase-js tags verifiers created by resetPasswordForEmail with /recovery.
  // An ordinary OAuth callback must not present the phone reset form.
  const phoneRecovery = phoneReset && exchangedUser && exchanged &&
    'redirectType' in exchanged && exchanged.redirectType === 'recovery';
  if (phoneReset) redirectPath = phoneRecovery ? '/reset-password?from=mobile' : expiredReset;

  // Onboarding arms (src/lib/onboarding/variant.ts), assigned the moment an
  // OAuth signup creates its workspace. A workspace in the new flow goes to
  // /onboarding instead of the first-run dashboard; any other destination
  // (an invite, a checkout redirect) is kept. SSO joins are not new
  // workspaces. Never blocks the sign-in.
  if (exchangedUser && !isSsoUser(exchangedUser) && isNewAccountSignup(exchangedUser.created_at)) {
    try {
      const service = createServiceRoleClient();
      const { data: ownWorkspace } = await service
        .from('workspaces')
        .select('id, created_at')
        .eq('owner_id', exchangedUser.id)
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (ownWorkspace) {
        if (process.env.AIR_HOME_PILOT === 'enabled' || process.env.AIR_JOURNEY_RELEASE === 'enabled') {
          await linkExperimentSubjectForRequest({ workspaceId: ownWorkspace.id, userId: exchangedUser.id, userCreatedAt: exchangedUser.created_at });
        }
        const variant = await assignOnboardingAtSignup(ownWorkspace.id, {
          ownerEmail: exchangedUser.email ?? null,
          workspaceCreatedAt: ownWorkspace.created_at,
          db: service,
        });
        const entry = variant.flow === 'new' ? onboardingEntryPath(redirectPath) : null;
        if (entry) redirectPath = entry;
      }
    } catch (err) {
      console.error('[auth-callback] onboarding assignment failed:', err instanceof Error ? err.message : String(err));
    }
  }

  const response = NextResponse.redirect(`${origin}${redirectPath}`);
  // A phone reset may reopen in a browser with another account. Remember
  // the verified exchange identity only on this host, never in a return URL.
  if (phoneRecovery && exchangedUser?.id) {
    response.headers.append('set-cookie',
      `__Host-mcpe-reset=${encodeURIComponent(exchangedUser.id)}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`);
  }
  if (consentVersion) {
    response.headers.append(
      'set-cookie',
      clearConsentCookieString({ secure: publicRequestUrl(request.url).protocol === 'https:' }),
    );
  }
  if (referralCode !== null) {
    response.headers.append(
      'set-cookie',
      clearReferralCookieString({ secure: publicRequestUrl(request.url).protocol === 'https:' }),
    );
  }
  return response;
}
