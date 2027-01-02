'use client';

import { useAirDashboard } from '@/components/DashboardDesign';

import { MailboxChargeDialog } from '../MailboxChargeDialog';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslations } from 'next-intl';
import { useClosedGaps } from '../i18n/useClosedGaps';
import { Icon, Btn, ProviderLogo } from '../Primitives';
import { trackProductEvent } from '@/lib/analytics.mjs';
import { useInboxPaywallView } from '@/lib/analytics/use-inbox-paywall.mjs';
import { parseConnectEntryPoint } from '@/lib/analytics/connect-entry-point.mjs';
import { OAUTH_VERIFICATION_PENDING } from '@/lib/oauth/verification-status';
import { Link } from '@/i18n/navigation';
import { pricingCompareHref } from '@/lib/billing/upgrade-intent.mjs';
import { inboxCapOffer, splitSharedFeatures } from '@/lib/billing/inbox-cap-offer.mjs';
import { formatAmountCents, formatPriceCents } from '@/lib/stripe/annual-offer';
import { founderCapCopy } from '@/lib/billing/founder-cap-copy.mjs';
import FounderPriceNote from './FounderPriceNote';
import { usePriceText } from './price-currency';
import { CheckoutReassurance } from '../CheckoutReassurance';
import { InboxCapPassLine } from './PersonalPass';
import { useAppLocale } from '../i18n/AppLocaleProvider';
import UpgradeIntervalChoice, {
  annualOfferForPlan,
  PlanCheckoutLink,
  ProPriceAppNotice,
  SeasonalOfferNote,
  SharedIntervalChoice,
} from './UpgradeIntervalChoice';
import { planDisplayName } from './Pages';
import {
  IMAP_PRESETS,
  GENERIC_IMAP_DEFAULTS,
  isBrandedImapService,
  ZOHO_REGIONS,
  DEFAULT_ZOHO_REGION,
  DEFAULT_ZOHO_ACCOUNT_TYPE,
  zohoSettingsFromHost,
  portForSecurity,
  securityForPort,
  normalizeAppPassword,
} from '@/lib/email-providers/imap-presets';
import { CODE_DOMAINS } from '@/lib/email-providers/authorization-code';
import { ZOHO_DATA_CENTERS } from '@/lib/email-providers/zoho-oauth';
// The server's port allowlist, imported rather than restated. It lives in its
// own module because host-guard.ts, where the policy is enforced, depends on
// node:dns and cannot be pulled into a client bundle.
import { ALLOWED_MAIL_PORTS, allowedMailPorts } from '@/lib/email/mail-ports';
import { isKey } from '@/lib/keyboard.mjs';
import { useToast } from './Toast';
import { emailDomain, findMailHostPreset, prefillFromDomain, providerNameIn } from '@/lib/email-providers/host-presets';
import { isMicrosoftConsumerAddress, isMicrosoftMailHost } from '@/lib/email-providers/microsoft-accounts';
import { inboxHealth } from '@/lib/inboxes/health';
import { parseMxHint, ownHostWhereKey } from '@/lib/email-providers/mx-hints';
import {
  CHINA_COMPANY_GUIDE, findStepZeroGuide, NETEASE_COMPANY_CODE, stepZeroLines, stepZeroSecret,
} from '@/lib/email/connect-step-zero';
import {
  identifyAppPasswordProvider,
  checkAppPasswordShape,
} from '@/lib/email-providers/app-password';
import { authFailureHelp, connectFix } from '@/lib/email/auth-failure-help';
import { recordActivationEvent } from '@/lib/analytics/record-activation-event';
import { useYahooNotify } from '@/lib/onboarding/use-yahoo-notify.mjs';
import { yahooOAuthEnabled } from '@/lib/auth/yahoo-oauth-flag.mjs';
import { ConnectStart, hasMouse } from './ConnectStart';
import { connectIntentStorage } from '@/lib/connect/intent-carry.mjs';
import { clearConnectResume, rememberConnectResume, resumeReasonFor } from '@/lib/connect/resume';
import { kindForCard, sameServersHint, startFor } from '@/lib/connect/start';
import { detectFromAddress, funnelProviderForKind, isCompleteAddress, kindFromProviderSlug } from '@/lib/onboarding/inbox-detect';
import { CONNECTION_ADDRESSES_PATH } from '@/lib/email/outbound-addresses';

/**
 * The connect check that outlives the modal.
 *
 * A check runs 20 to 40 seconds with the relay, and people close the modal
 * while it runs and open it again. The request keeps going either way (see
 * `mountedRef`), so its answer is kept here, at module scope, for the next
 * modal to pick up: a failure reopens on the same form with the same fix, and
 * a check still in flight shows its progress line again instead of a blank
 * form. The password is never kept.
 *
 *   pending  { snapshot, startedAt }  a check is in flight
 *   outcome  { snapshot, kind, status, data, at }  a check answered while no modal was open
 *   listener the open modal that wants the in-flight answer, if any
 */
const checkMemory = { pending: null, outcome: null, listener: null };
/** How long a kept failure is still worth reopening on. */
const CHECK_MEMORY_TTL_MS = 15 * 60 * 1000;

/** Exported for tests only. */
export function resetConnectCheckMemoryForTests() {
  checkMemory.pending = null;
  checkMemory.outcome = null;
  checkMemory.listener = null;
}

/** Display names for the client the post-connect screen names. */
const CLIENT_NAMES = {
  claude: 'Claude', chatgpt: 'ChatGPT', cursor: 'Cursor', vscode: 'VS Code', cline: 'Cline',
  muse: 'Muse',
  windsurf: 'Windsurf', gemini: 'Gemini', zed: 'Zed', jetbrains: 'JetBrains', raycast: 'Raycast', warp: 'Warp',
};

/**
 * Generated tokens from providers outside the six app-password policies that
 * are still shown in groups, so a pasted space is never part of the secret.
 * T-Online is not here: its mail-program password is chosen by the user.
 */
const GENERATED_TOKEN_PRESETS = new Set([
  'aol', 'mail-ru', 'infomaniak', ...Object.keys(CODE_DOMAINS),
]);

/**
 * Zoho serves personal (@zohomail.com) and organization (paid custom-domain)
 * mailboxes on different hosts (imap.zoho vs imappro.zoho), so the user must
 * tell us which they have. Sent to the connect route as `zohoAccountType`.
 * Labels resolve through dashboardChrome so they translate.
 */
const ZOHO_ACCOUNT_TYPES = [
  { value: 'personal', labelKey: 'connect.zohoPersonal' },
  { value: 'organization', labelKey: 'connect.zohoOrganization' },
];

/** The password field's label and hint, by what the steps above it ask for (stepZeroSecret). */
const PASSWORD_LABEL_KEYS = {
  app: 'connect.appPasswordLabel',
  code: 'connect.authCodeLabel',
  either: 'connect.passwordOrCodeLabel',
};
const PASSWORD_HINT_KEYS = {
  app: 'connect.appPasswordHint',
  code: 'connect.authCodeHint',
  either: 'connect.passwordOrCodeHint',
};

/** Per-provider guidance key in dashboardChrome. */
const HINT_KEYS = {
  generic: 'connect.hintGeneric',
  gmail: 'connect.hintGmail',
  icloud: 'connect.hintIcloud',
  yahoo: 'connect.hintYahoo',
  zoho: 'connect.hintZoho',
  yandex: 'connect.hintYandex',
  fastmail: 'connect.hintFastmail',
};

/**
 * One short line per provider, as the credentials step's subtitle. The longer
 * HINT_KEYS copy is in the detail of a failed connect.
 */
const SHORT_HINT_KEYS = {
  generic: 'connect.short.generic',
  gmail: 'connect.short.gmail',
  icloud: 'connect.short.icloud',
  yahoo: 'connect.short.yahoo',
  zoho: 'connect.short.zoho',
  yandex: 'connect.short.yandex',
  fastmail: 'connect.short.fastmail',
  outlook: 'connect.short.outlook',
};

/**
 * The modal's one disclosure style: chevron, 12.5px label, content below.
 * Content is mounted only while open, like the Advanced toggle, so no
 * aria-controls (it would point at nothing while shut).
 */
function Disclosure({ open, onToggle, label, children, testId, gap = 8 }) {
  return (
    <div data-testid={testId}>
      <button
        type="button"
        className="plain-focus"
        onClick={onToggle}
        aria-expanded={open}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'transparent',
          border: 'none',
          padding: 0,
          cursor: 'pointer',
          fontFamily: 'var(--font-sans)',
          fontSize: 12.5,
          fontWeight: 500,
          color: 'var(--fg-2)',
          width: 'fit-content',
        }}
      >
        <span style={{ display: 'inline-flex', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 120ms ease' }}>
          <Icon name="chevron" size={12} />
        </span>
        {label}
      </button>
      {open && (
        <div style={{
          marginTop: 10,
          display: 'flex',
          flexDirection: 'column',
          gap,
          fontFamily: 'var(--font-sans)',
          fontSize: 12.5,
          lineHeight: 1.55,
          color: 'var(--fg-2)',
        }}>
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * Where the credential is actually generated, and what one looks like, now
 * comes from `lib/email-providers/app-password` rather than from a table here.
 *
 * The links themselves are unchanged (deep links to the generator, not to a
 * help article: the shortest route to the right page is the thing most likely
 * to change the outcome). What changed is who can reach them. This table was
 * keyed by the logo the user clicked, so the generic IMAP form -- the largest
 * failure bucket by far, 156 rejected logins across 38 workspaces -- got
 * nothing at all, even for an address that plainly says @yahoo.com. The policy
 * lookup answers from the address and the mail host too, so the guidance no
 * longer depends on which door the user came through.
 */

/** Per-provider "what it is called and where it lives" copy, in dashboardChrome. */
const APP_PASSWORD_STEP_KEYS = {
  gmail: 'connect.appPasswordStepsGmail',
  icloud: 'connect.appPasswordStepsIcloud',
  yahoo: 'connect.appPasswordStepsYahoo',
  zoho: 'connect.appPasswordStepsZoho',
  yandex: 'connect.appPasswordStepsYandex',
  fastmail: 'connect.appPasswordStepsFastmail',
};

/**
 * A rejected login is 72.9% of every connection failure, and it is not one
 * failure: it is at least four, with four different fixes. The routes classify
 * which one it was (see lib/email/auth-failure.ts) and send back a reason; each
 * reason gets its own headline and its own next step, instead of one sentence
 * about checking the password that is wrong advice in three of the four cases.
 *
 * `app_password_length` is decided in the browser before anything is sent,
 * because a half-pasted token is visible without asking a mail server to reject
 * it. It is ALSO a server reason now. The browser's rule speaks once per value
 * (see `shapeWarnedFor`), so the second Connect on the same truncated string
 * goes to the server, and the server used to fold both shape problems into
 * `account_password_used`: one string, two clicks, two contradictory stories.
 * lib/email/auth-failure.ts keeps the two apart, so both clicks now say the
 * same thing about the same value.
 */
const AUTH_REASON_HEADLINE_KEYS = {
  imap_disabled: 'connect.errorAuthImapDisabled',
  app_password_required: 'connect.errorAuthAppPassword',
  account_password_used: 'connect.errorAuthAccountPassword',
  app_password_length: 'connect.errorAuthAppPasswordLength',
  // The provider refused the sign-in itself; the password is not the story.
  provider_refused_signin: 'connect.errorAuthProviderRefused',
  login_username_required: 'connect.errorAuthLoginName',
  // The plain case keeps the plain headline. It is listed so the reason is
  // kept: what to do next is host-specific, and lib/email/auth-failure-help
  // (which also owns the per-reason "What to check" copy) needs to know it.
  password_rejected: 'connect.errorAuthShort',
};

/**
 * One short sentence per failure, chosen by the route's `error_code`.
 *
 * The routes answer with three-line paragraphs of troubleshooting prose, which
 * is genuinely useful text that nobody reads when it is the first thing on
 * screen after a failed submit. The headline below leads instead, and the
 * route's own message moves behind the "What to check" disclosure.
 */
const ERROR_HEADLINE_KEYS = {
  auth_failed: 'connect.errorAuthShort',
  auth_mechanism_unsupported: 'connect.errorAuthMechanismShort',
  connection_refused: 'connect.errorUnreachableShort',
  connection_timeout: 'connect.errorTimeoutShort',
  tls_dh_key_too_small: 'connect.errorWeakDhShort',
  tls_handshake_failed: 'connect.errorSecurityShort',
  // Both protocol errors share a headline: from the user's side they are the
  // same event, a server that answered with something we could not parse. The
  // route's own message, which names the protocol, sits in the disclosure.
  imap_protocol_error: 'connect.errorProtocolShort',
  smtp_protocol_error: 'connect.errorProtocolShort',
  // A name that does not resolve. Kept out of TRANSPORT_ERROR_CODES below: no
  // port or security mode can fix a hostname that does not exist, so opening
  // Advanced settings would point at the wrong field.
  host_not_found: 'connect.errorHostNotFoundShort',
  login_already_connected: 'connect.errorLoginTakenShort',
  // 409: the address is already connected through Gmail or Outlook OAuth,
  // and the route refused to convert it. See lib/inboxes/provider-conflict.ts.
  inbox_exists_other_provider: 'connect.errorInboxOtherProviderShort',
  // 409: the address is somebody else's private mailbox in this workspace
  // (lib/inboxes/visibility.ts); the route refused to overwrite it.
  inbox_owned_by_other: 'connect.errorInboxOwnedByOtherShort',
  // 402: Business per-person private mailbox cap; not an upgrade case.
  private_inbox_limit_reached: 'connect.errorPrivateInboxLimitShort',
  // 422: a personal Microsoft address (outlook.com, hotmail.*, live.*,
  // msn.com) on the IMAP or app-password form. Microsoft turned off password
  // sign-in for those on 2024-09-16, so no server or password can make it
  // work; the inline notice under the address points at the Outlook card.
  microsoft_account_use_outlook: 'connect.errorMicrosoftAccountShort',
  // 422: a Microsoft 365 host (outlook.office365.com) typed into the generic
  // form. Exchange Online refuses passwords; the notice under the host fields
  // points at Microsoft sign-in, and the client stops the submit first.
  microsoft365_use_outlook: 'connect.errorMicrosoft365HostShort',
  // 422: a Yahoo! JAPAN address (@yahoo.co.jp) on the Yahoo card. A separate
  // service with no app passwords; the generic form has its servers.
  yahoo_japan_use_generic: 'connect.errorYahooJapanShort',
  // ── The SSRF guard's own refusals (lib/email/host-guard.ts) ──────────────
  // All three were reaching the user as "Connection failed. Please try again."
  // with the guard's actual sentence folded behind a disclosure that stayed
  // shut, which is the worst possible reading of a refusal that never touched a
  // mail server at all.
  port_not_allowed: 'connect.errorPortNotAllowedShort',
  host_not_allowed: 'connect.errorHostNotAllowedShort',
  host_invalid: 'connect.errorHostInvalidShort',
  // ── Refusals from before the mail server is ever contacted ───────────────
  // A viewer of somebody else's workspace (lib/workspace/roles.ts). No port,
  // password or hostname can fix it, and the generic headline sent people
  // round the loop of retyping a credential that was never the problem.
  insufficient_role: 'connect.errorInsufficientRoleShort',
  // 401 from any of the three connect routes. The dominant real-world case is
  // a modal that has been open long enough for the session to lapse, and it
  // reads as a broken mail server unless it is named. The alert grows a sign-in
  // link for this one code; see SESSION_EXPIRED_CODE below.
  session_expired: 'connect.errorSessionExpiredShort',
  workspace_not_found: 'connect.errorWorkspaceNotFoundShort',
  // 422 from the two app-password routes when the token is under 8 characters.
  // The client's own shape rule catches most of these first, but it speaks only
  // once per value, and a provider we have no shape rule for reaches the server.
  app_password_too_short: 'connect.errorAppPasswordTooShortShort',
  password_required: 'connect.errorPasswordRequired',
  // The upsert failed after both logins succeeded. The credential is right and
  // retyping it is pointless, so the headline says what actually happened.
  save_failed: 'connect.errorSaveFailedShort',
};

/**
 * The one code whose fix is not in this modal at all.
 *
 * An expired session is repaired by signing in again, so the alert carries the
 * app's normal re-auth affordance (/login?redirect=, the same shape the
 * dashboard's own server-side guard and the invite screen use) rather than
 * leaving the user to work out that the mailbox was never the problem.
 */
const SESSION_EXPIRED_CODE = 'session_expired';

/**
 * The "Still stuck? Contact support" target for a failed connect.
 *
 * The dashboard's own help section, since the person is already in the app.
 * It reads `topic`, `provider` and `code` to preselect the contact form and
 * `#contact` opens it. Each value is URL-encoded, and an empty one is left out
 * rather than sent as `provider=`, so the form never has to tell "unknown"
 * from "blank". No locale prefix: the dashboard is not under app/[locale].
 */
export function supportContactHref(provider, code) {
  const params = [['topic', 'connect'], ['provider', provider], ['code', code]]
    .filter(([, v]) => typeof v === 'string' && v.trim() !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v.trim())}`);
  return `/dashboard/help?${params.join('&')}#contact`;
}

/**
 * The app's ordinary "sign in and come back here" link.
 *
 * `/login?redirect=<path>` is what the dashboard's own server-side guard, the
 * approvals page and the invite screen all use, and app/(auth)/login/page.js
 * only honours a value that begins with a single slash, so the current path is
 * passed through verbatim and nothing else is invented. A whole-document
 * anchor rather than a router push: the destination is behind the auth
 * boundary, and the session that would have carried a client navigation is the
 * thing that just expired.
 */
function signInHref() {
  if (typeof window === 'undefined') return '/login';
  const here = window.location.pathname + window.location.search;
  return here.startsWith('/') && !here.startsWith('//')
    ? `/login?redirect=${encodeURIComponent(here)}`
    : '/login';
}

/**
 * The failure code for a response that carried none.
 *
 * Three routes answer with a bare `{ error }` on several paths, and every one
 * of them used to arrive here as `connection_failed`: an expired session, a
 * workspace lookup that found nothing, and a save that failed AFTER both logins
 * succeeded all read to the user as a mail server that would not answer. They
 * do carry codes now, but the status is the more durable signal (it cannot be
 * dropped by an older deployment of a route, and this modal ships separately
 * from them), so the status decides whenever a code is missing.
 *
 * 422 stays generic on purpose: the route's own sentence is the specific thing
 * to say there, and it is now shown rather than hidden.
 */
function failureCode(status, data) {
  const code = typeof data?.error_code === 'string' ? data.error_code.trim() : '';
  if (code) return code;
  if (status === 401) return SESSION_EXPIRED_CODE;
  if (status === 403) return 'workspace_not_found';
  if (status >= 500) return 'save_failed';
  return 'connection_failed';
}

/**
 * Failures whose fix is a transport setting. When one of these comes back the
 * Advanced settings section is opened, because that is where the security mode
 * lives and the security mode is the half of the fix that is not already on
 * screen. The other half, the port, now sits beside its host on the form
 * itself, so these failures put the whole fix in view rather than half of it.
 */
const TRANSPORT_ERROR_CODES = new Set([
  'connection_refused',
  'connection_timeout',
  'tls_handshake_failed',
  // A malformed IMAP greeting is almost always plaintext against 993 or
  // implicit TLS against 143, so the fix is a port or a security mode and the
  // section holding both has to be open.
  'imap_protocol_error',
  'smtp_protocol_error',
  'auth_mechanism_unsupported',
  // A port the server will not dial. The fix is the port field, which is on the
  // form itself now, but the security select beside it moves with the port and
  // has to be visible while the user changes one: picking 143 with implicit TLS
  // still selected is the next failure. This code was absent entirely, so the
  // one refusal that is unambiguously about a transport setting was the one
  // that opened nothing.
  'port_not_allowed',
]);

/**
 * Split a host field into a host and, when present, the port the user typed
 * into it.
 *
 * People copy their provider's documented settings verbatim, and providers
 * document them as `imap.example.com:993`. They also paste whole URLs. Both
 * used to be submitted as a hostname, which resolves to nothing and fails in
 * the `tcp` phase with an error about the host being unreachable, several
 * steps away from the actual mistake.
 *
 * A single trailing `:<digits>` is a port. Anything with more colons is a bare
 * IPv6 literal and is left alone; a bracketed literal (`[::1]:993`) is
 * unwrapped explicitly.
 *
 * Whatever happens, the returned `host` is a hostname on its own: no scheme,
 * no userinfo, and never a colon or a port glued to the end. The server now
 * rejects those outright (lib/email/host-guard.ts treats `:`, `@` and `/` as
 * smuggling characters and refuses the request), so splitting here is what
 * turns a pasted `imap.example.com:993` into a working connection instead of a
 * 422 the user has to decode.
 *
 * `portError` is `'range'` when the user typed something in port position that
 * is not a usable port (0, or above 65535). The digits are dropped from the
 * host either way; the flag is what lets the caller say why.
 *
 * @returns {{ host: string, port: number|null, portError: 'range'|null }}
 */
export function splitHostPort(raw) {
  let value = String(raw ?? '').trim();
  if (!value) return { host: '', port: null, portError: null };
  // imaps:// imap:// https:// ssl:// ...
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  // Anything after the authority is a path, query or fragment.
  value = value.split(/[/?#]/)[0];
  // user@host, which a pasted URL can carry.
  const at = value.lastIndexOf('@');
  if (at >= 0) value = value.slice(at + 1);

  // `[::1]`, `[::1]:993`, and the half-typed `[::1]:`.
  const bracketed = value.match(/^\[([^\]]+)\](?::(\d*))?$/);
  if (bracketed) {
    if (!bracketed[2]) return { host: bracketed[1], port: null, portError: null };
    const port = Number(bracketed[2]);
    if (!port || port > 65535) return { host: bracketed[1], port: null, portError: 'range' };
    return { host: bracketed[1], port, portError: null };
  }

  // A lone trailing colon is a port the user has not finished typing: they
  // typed `host.com:` and tabbed away. Drop it silently and say nothing; there
  // is no mistake to report yet, only an unfinished one.
  const trailingColon = value.match(/^([^:]+):$/);
  if (trailingColon) return { host: trailingColon[1], port: null, portError: null };

  // Unbounded digits, not `\d{1,5}`: a six-digit port has to be recognised as a
  // port in order to be reported as an impossible one. Capping the pattern at
  // five is what used to leave `imap.example.com:99999` glued together.
  const match = value.match(/^([^:]+):(\d+)$/);
  if (!match) return { host: value, port: null, portError: null };
  const port = Number(match[2]);
  if (!port || port > 65535) return { host: match[1], port: null, portError: 'range' };
  return { host: match[1], port, portError: null };
}

/**
 * The port field: a choice among the ports the server will actually dial.
 *
 * It was a free `<input type="number">`, and `connect.errorPortRange` promised
 * 1 to 65535 to match it. The server has never accepted that: ALLOWED_MAIL_PORTS
 * is imap {143, 993} and smtp {25, 465, 587, 2525}, and anything else is refused by
 * guardMailHost with `port_not_allowed` before a socket is opened. So someone
 * who typed 2525 or 1993 passed every check the browser made, waited out a full
 * IMAP-then-SMTP verification, and was answered with a code this modal had no
 * headline for. The list here is imported from that same allowlist rather than
 * restated, so the promise and the policy cannot drift apart again.
 *
 * The options are the allowlist, plus the current value when it is not in it.
 * That extra entry never invents a port: it only mirrors a value the form
 * already holds, which is how a reconnect of a row stored on a non-standard
 * port still shows the number it is about to submit rather than an empty box.
 *
 * `disabled` rather than `readOnly` because a select has no readOnly: the
 * attribute exists on the element but does nothing. Reconnect locks it either
 * way, and a disabled control is what the security selects beside it already
 * use for the same reason.
 */
function PortSelect({ id, protocol, value, onChange, disabled, inputRef, invalid, describedBy }) {
  const current = Number(value);
  const options = allowedMailPorts(protocol);
  if (Number.isFinite(current) && current > 0 && !options.includes(current)) {
    options.push(current);
    options.sort((a, b) => a - b);
  }
  return (
    <select
      id={id}
      ref={inputRef}
      className="input"
      value={String(value)}
      onChange={e => onChange(e.target.value)}
      disabled={disabled}
      // A port is not optional and the form will not submit without one, so the
      // control says so rather than leaving it to the failure message.
      required
      aria-required="true"
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
    >
      {options.map(port => (
        <option key={port} value={String(port)}>{port}</option>
      ))}
    </select>
  );
}

/**
 * ConnectModal.jsx: inbox connection modal.
 *
 * Step 1: Provider selection.
 *   - Gmail / iCloud / Yahoo / Zoho / Yandex → app password (in-modal step 2),
 *     using the host presets from lib/email-providers/imap-presets. Gmail also
 *     offers Google sign-in as a secondary route to the OAuth initiation route.
 *   - Outlook → clicking "Connect" navigates to the server-side OAuth
 *     initiation route, which redirects to the provider's consent screen.
 *   - Fastmail → OAuth (route) or app password (in-modal step 2).
 *   - IMAP / SMTP (generic) → in-modal step 2 with host/port fields.
 *
 * Step 2: Credentials form.
 *   App-password providers submit { email, appPassword } (plus host/port for the
 *   generic connector) to the matching connect route, which validates against
 *   the IMAP server before persisting. On success, onConnect updates the parent's
 *   optimistic inbox list.
 */

/**
 * The providers with a step of their own. The first screen (ConnectStart.jsx)
 * picks one from the address, or from one of its buttons.
 */
const PROVIDERS = [
  // The form that works with every mailbox, filled in when the address says
  // which servers it has.
  { k: 'generic', label: 'IMAP / SMTP', logoKind: 'imap' },
  // Branded IMAP presets (app password): IMAP underneath, host/port prefilled.
  // There is deliberately ONE Gmail step, with Google sign-in under its form:
  // "Gmail" and "Gmail (OAuth)" side by side is a question about our
  // infrastructure that the user cannot answer.
  ...Object.values(IMAP_PRESETS).map(p => ({
    k: p.service,
    label: p.label,
    logoKind: p.logoKind,
  })),
  { k: 'fastmail', label: 'Fastmail', logoKind: 'fastmail' },
  { k: 'mailbox-org', label: 'mailbox.org', logoKind: 'imap' },
  // Outlook / Microsoft 365: Microsoft Graph OAuth. No password to type, so its
  // step is a button to OAUTH_ROUTES.outlook (/auth/outlook).
  { k: 'outlook',  label: 'Outlook', logoKind: 'outlook' },
];

/**
 * Chinese mail, for people who look for it by name. Each card is the generic
 * form with that provider's steps in front of it; the servers come from the
 * address, because 126.com is not on 163.com's. Buttons on the first screen in
 * Chinese; in other languages the address leads to the same servers and steps.
 */
const CHINA_CARDS = [
  { k: 'qq', labelKey: 'connect.card.qq', subKey: 'connect.subAuthCode', logoKind: 'qq', shortKey: 'connect.short.authCode' },
  { k: 'netease', labelKey: 'connect.card.netease', subKey: 'connect.subAuthCode', logoKind: 'netease', shortKey: 'connect.short.authCode' },
  { k: 'company', labelKey: 'connect.card.company', subKey: 'connect.subCompany', logoKind: 'company', shortKey: 'connect.short.company' },
];
/** The card for a /connect/<slug> page. Sina and Aliyun have none: the generic form, filled in. */
const CHINA_CARD_BY_SLUG = { qq: 'qq', 'netease-163': 'netease', 'netease-126': 'netease', 'tencent-exmail': 'company' };
const isCard = k => PROVIDERS.some(p => p.k === k) || CHINA_CARDS.some(card => card.k === k);
/** The form behind a card: mailbox.org and the Chinese services use the IMAP one. */
const formBehind = k => (k === 'mailbox-org' || CHINA_CARDS.some(card => card.k === k) ? 'generic' : k);
/** Pages for one mail service only: its servers must not outlive an address from another one. */
const SERVERS_FOLLOW_ADDRESS = new Set(['qq', 'netease-163', 'netease-126', 'sina', 'aliyun']);

/**
 * The props that tell a browser and a password manager that this is NOT a
 * sign-in form for mcpemails.com.
 *
 * It looked exactly like one: a real `<form>` on the same origin as /login,
 * with `autoComplete="email"` on the address and `autoComplete="current-password"`
 * on the secret. Chrome, Safari and 1Password all read that pair as "sign in to
 * this site" and offer the saved mcpemails.com password. A user who accepts it
 * has just sent their account password to their MAIL provider, and that is not
 * a hypothetical failure mode: it is `account_password_used`, the largest
 * classified sub-case of auth_failed (see lib/email/auth-failure.ts), and the
 * one the shape rule in this file exists to catch after the fact.
 *
 * The code already knew this was dangerous. The reconnect path locks its fields
 * for exactly this reason, with a comment saying so, and it was fixing the
 * narrower half of the problem: a locked field cannot be autofilled, but every
 * FIRST connection was still being offered the wrong credential.
 *
 * STEERING, NOT SILENCE. Two things, and deliberately not the four this
 * started with:
 *  - `autoComplete="off"`, which Chrome honours on a field it has not already
 *    decided is a login field;
 *  - a `name` that does not read as one, which is the signal the heuristics
 *    fall back on when the attribute is ignored ("password", "email" and
 *    "username" are the names that trip them).
 *
 * It also carried `data-1p-ignore`, `data-lpignore` and `data-form-type="other"`,
 * the documented per-manager opt-outs for 1Password, LastPass and Dashlane.
 * Those are a different instrument. The two above say "this is not the login
 * for mcpemails.com"; those three say "offer nothing here at all", and the
 * thing they stopped offering was the credential the user actually needed. A
 * Gmail, iCloud, Yahoo or AOL app password is sixteen random characters that
 * nobody holds in their head. It lives in the same manager, and for one day it
 * could not be filled from it.
 *
 * That day is measurable. Of the workspaces that began a connection, 90.4%
 * (103/114) reached a connected mailbox in the week before this shipped and
 * 68.8% (11/16) in the day after. The gap survives standardising for which
 * providers people chose (Mantel-Haenszel z = -2.27, p = 0.023), and it is the
 * same size on the branded cards as on the generic form, which is what rules
 * out the autodiscovery that landed in the same commit and points here: this
 * object is on `cm-password`, and `cm-password` is every path. 19 of the 29
 * failures were `auth_failed` at the authentication phase, which is what not
 * being able to produce a credential looks like from the server.
 *
 * The original diagnosis was right and is kept. `account_password_used` is a
 * real failure and this form did invite it. But the cure has to leave the user
 * able to reach their own mail password, so it steers the heuristics instead of
 * shutting the manager off.
 *
 * The reveal toggle and the select-on-focus-after-rejection behaviour are
 * untouched: nothing here changes what the field IS, only who offers to fill it.
 */
const NOT_A_LOGIN_FIELD = {
  autoComplete: 'off',
};

/**
 * The clip that keeps the three announcers below out of the layout.
 *
 * They have to be in the document from the moment the dialog opens, because a
 * live region that is INSERTED together with its first text is announced
 * unreliably: several screen readers only watch regions they were already
 * observing when the mutation happened. That was the state of every notice in
 * this modal (the prefill note, the moved-port note, the error alert), all of
 * them conditionally rendered.
 *
 * Always-mounting them where they are visible is not an option: an empty span
 * in a `.field` still collects the column's 6px gap, so every form would grow
 * blank strips for messages that are not there. So the visible notices stay
 * exactly as they were, plain text with no role, and the announcing is done by
 * these three, which are 1px, clipped, and never draw anything.
 *
 * `clip` as well as `clipPath`: the deprecated property is still what older
 * assistive technology honours, and both together are the pattern that keeps
 * the text readable to a screen reader while removing it from the page. Not
 * `display: none` or `visibility: hidden`, which remove it from the
 * accessibility tree along with the layout.
 */
const SR_ONLY = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
  border: 0,
};

/** Everything the focus trap treats as a stop inside the dialog. */
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The server-side route that initiates the OAuth flow for each provider. */
const OAUTH_ROUTES = {
  gmail: '/auth/gmail',
  outlook: '/auth/outlook',
  zoho: '/auth/zoho',
  fastmail: '/auth/fastmail',
  // Yahoo and AOL. The path has no "yahoo" in it: it is the redirect URI
  // registered with Yahoo, which refuses its own brand in app fields.
  yahoo: '/auth/mail-oauth?provider=yahoo',
};

/**
 * Record that a provider was chosen: on the first screen, or on the landing page
 * that opened its step.
 *
 * NOT awaited by any caller, and deliberately not `async`, so that a caller
 * cannot accidentally start: awaiting it once put a full round trip to
 * /api/onboarding in front of a step that needs no server at all. `keepalive`
 * lets the request outlive the page when a sign-in navigates away next.
 */
function recordProviderSelected(chosen, entryPoint) {
  const entry = parseConnectEntryPoint(entryPoint);
  trackProductEvent('inbox_connect_started', { provider: chosen === 'generic' ? 'imap' : chosen, entry_point: entry ?? 'other' });
  try {
    fetch('/api/onboarding', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'provider_selected', provider: chosen === 'generic' ? 'generic_imap' : chosen, ...(entry ? { entry_point: entry } : {}) }),
      keepalive: true,
    }).catch(() => { /* the connection remains available if analytics is unavailable */ });
  } catch { /* the connection remains available if analytics is unavailable */ }
}

/** The same choice, and what on the first screen it was made with (CONNECT_WAYS). */
function recordPick(start, way, entryPoint) {
  recordProviderSelected(formBehind(start.card), entryPoint);
  const kind = kindFromProviderSlug(start.slug) ?? kindForCard(start.card, start.email);
  recordActivationEvent('connect_dialog_started', { provider: funnelProviderForKind(kind), way });
}

/**
 * ConnectModal: inbox connection modal.
 *
 * When `atInboxLimit` is true the modal shows the upgrade offer instead of the
 * provider picker. This is the product's single moment of value: the person is
 * standing in front of the modal trying to add a second mailbox, which is
 * exactly what Pro sells. So the panel names what they were doing, states the
 * price, and goes straight to Stripe Checkout rather than dumping them on a
 * pricing page to start over.
 *
 * The panel never appears for a workspace whose cap is unlimited, which covers
 * paid plans, comped accounts, and the grandfathered pre-repricing cohort:
 * App.jsx computes `atInboxLimit` as false whenever maxInboxes is null.
 *
 * The same panel is shown when a connect route answers 402
 * `inbox_limit_reached`, which covers the cases the prop cannot see: the cap
 * reached in another tab or on another device since this page loaded. In that
 * case the counts and the upgrade URL come from the response body.
 *
 * @param {boolean} atInboxLimit - True when the workspace is at its inbox cap.
 * @param {string}  planName     - Customer-facing plan name ("Free"/"Pro"/"Team").
 *                                 Never the internal slug.
 * @param {number}  inboxCount   - Inboxes connected right now.
 * @param {number|null} maxInboxes - The plan's cap, or null for unlimited.
 * @param {object|null} stripePrices - Live Stripe amounts per plan, plus which
 *   intervals have a configured price ID. Absent means the panel sells monthly
 *   only, which is what it did before the interval choice existed: an interval
 *   is never offered on a guess about whether it can be bought.
 * @param {boolean} businessShaped - True when a mailbox this workspace already
 *   holds (or its owner's account address) is on a company domain. Computed
 *   once in App.jsx by `isBusinessShapedWorkspace` and handed, as the same
 *   boolean, to this modal and to the cap notice on the Inboxes page, so the
 *   two cannot classify one workspace two ways. It has to come from outside:
 *   the panel is drawn the moment the modal opens, before any address has been
 *   typed into it. At the Free cap it turns the Personal-only panel into
 *   Personal and Pro side by side; everywhere else it changes nothing.
 */
export function ConnectModal(props) {
  const { reconnect = null, preselect = null, returnNotice = null, entryPoint = null, atInboxLimit = false } = props;
  // One attempt per mailbox, mounted afresh, so nothing typed for the last one
  // (a password, its servers, its routing) can follow along to the next. Back
  // stays within the attempt and keeps the form for edits.
  const [attempt, setAttempt] = useState({ n: 0, start: null, another: false });
  const first = attempt.n === 0;

  // Focus goes back to whatever opened the dialog once it is gone, not between
  // two attempts. Read while rendering: by the first effect a field has taken it.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement));
  useEffect(() => () => {
    // Only to something still there: a successful connect re-renders the page.
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
  }, [opener]);

  // Opened, and with what. A reconnect has its mailbox, and the plan limit is
  // shown instead of the first screen: neither is about finding a provider.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || reconnect || atInboxLimit) return;
    opened.current = true;
    recordActivationEvent('connect_dialog_opened', { entryPoint });
    if (preselect && isCard(preselect.card)) recordPick(preselect, 'landing_page', entryPoint);
  }, [reconnect, atInboxLimit, preselect, entryPoint]);

  return (
    <ConnectAttempt
      key={attempt.n}
      {...props}
      preselect={first ? preselect : attempt.start}
      returnNotice={first ? returnNotice : null}
      settled={!first}
      another={attempt.another}
      onStart={(start, way) => {
        recordPick(start, way, entryPoint);
        setAttempt(({ n, another }) => ({ n: n + 1, start, another }));
      }}
      onDifferentInbox={() => setAttempt(({ n }) => ({ n: n + 1, start: null, another: true }))}
    />
  );
}

/** Yahoo and AOL credentials step: what to do when the account has no app password option. */
function YahooMissing({ kind, provider, onDifferentInbox }) {
  const tr = useClosedGaps(useTranslations('dashboardChrome'));
  const [open, setOpen] = useState(false);
  const { status, request } = useYahooNotify(kind);
  return (
    <div style={{ marginTop: 8 }}>
      <Disclosure
        open={open}
        onToggle={() => setOpen(v => !v)}
        label={tr('connect.yahooMissing.toggle')}
        testId="cm-yahoo-missing"
      >
        <p style={{ margin: 0, fontWeight: 600, color: 'var(--fg-1)' }}>{tr('connect.yahooMissing.title', { provider })}</p>
        <p style={{ margin: 0 }}>{tr('connect.yahooMissing.body', { provider })}</p>
        <p role="status" style={{ margin: 0 }}>
          {tr(status === 'done' ? 'connect.yahooMissing.notifyDone' : 'connect.yahooMissing.notifyBody', { provider })}
        </p>
        {status === 'error' && <p role="alert" style={{ margin: 0 }}>{tr('connect.yahooMissing.notifyError')}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {status !== 'done' && (
            <Btn variant="secondary" size="sm" busy={status === 'saving'} onClick={request} className="cm-yahoo-notify">
              {tr('connect.yahooMissing.notify')}
            </Btn>
          )}
          {onDifferentInbox && (
            <Btn variant="ghost" size="sm" onClick={onDifferentInbox} className="cm-yahoo-different">
              {tr('connect.fix.differentInbox')}
            </Btn>
          )}
        </div>
      </Disclosure>
    </div>
  );
}

function ConnectAttempt({
  taskView = false,
  workspaceId = null,
  onDifferentInbox,
  // Went on from the first screen: (start, way), see ConnectStart.jsx.
  onStart,
  // Not the first attempt in this dialog, which is on screen already.
  settled = false,
  // They asked for another mailbox than the one they had begun with.
  another = false,
  // The signed-in account's own address, the workspace it is in, and the inboxes
  // the dashboard shows.
  account = null,
  workspace = null,
  inboxes = [],
  onClose,
  onConnect,
  atInboxLimit = false,
  planName = 'Free',
  inboxCount = null,
  maxInboxes = null,
  stripePrices = null,
  reconnect = null,
  businessShaped = false,
  // Onboarding Flow B (onb_convert = on): the cap panel's dismiss reads
  // "Continue on Free" at full button weight.
  continueOnFree = false,
  // Whether "Prefer to sign in with Google?" is offered on the Gmail card:
  // Pro and Business only, and only while the unverified Google client has
  // lifetime slots left (src/lib/oauth/gmail-oauth-gate.ts, decided by the
  // dashboard page). /auth/gmail enforces the same rule server-side.
  gmailOauthAllowed = false,
  // Whether "Sign in with Zoho" is offered on the Zoho card: only once the
  // Zoho OAuth client is configured (zohoOAuthConfigured, decided by the
  // dashboard page). /auth/zoho answers 404 on the same check.
  zohoOauthAllowed = false,
  // Whether "Sign in with Fastmail" is offered on the Fastmail card: only once
  // FASTMAIL_CLIENT_ID is set (fastmailOAuthConfigured, decided by the
  // dashboard page). /auth/fastmail answers 404 on the same check.
  fastmailOauthAllowed = false,
  onAdminConsentLink = null,
  preselect = null,
  // Which control opened this modal: one name from the closed list in
  // lib/analytics/connect-entry-point.mjs, set by App.jsx's `openConnect`. It
  // rides on the rows this modal already writes and changes nothing on screen.
  entryPoint = null,
  // Called with the help href on a plain click of "Contact support", so the
  // dashboard can switch to its help section without a reload. Without it the
  // link is an ordinary navigation to the same place.
  onContactSupport = null,
  // 'outlook_cancelled' when the Outlook callback came back with the person
  // having declined Microsoft's consent screen (App.jsx reads ?error=).
  returnNotice = null,
  // True for the workspace's first inbox: after it connects, the modal stays
  // open on a "Now connect your AI app" screen instead of closing.
  showNextStepAfterConnect = false,
  // Opens the Overview client guide (GettingStartedGuide / ClientGuideModal)
  // with the given client preselected. Called from that last screen.
  onOpenClientGuide = null,
  // The client chosen during onboarding, when the page already knows it.
  onboardingClient = null,
}) {
  const tr = useClosedGaps(useTranslations('dashboardChrome'));
  const tConvert = useTranslations('convert');
  const airDashboard = useAirDashboard();
  const [showPlanFeatures, setShowPlanFeatures] = useState(false);
  const { locale: appLocale } = useAppLocale();
  const inCurrency = usePriceText();
  /**
   * A check this modal should pick up from a previous one (see checkMemory):
   * read once, on mount, and only for an ordinary connect. Seeds the initial
   * provider, step and form below so the form is back before the first paint.
   */
  const [restored] = useState(() => {
    if (reconnect != null || preselect || settled || atInboxLimit || returnNotice) return null;
    if (checkMemory.outcome && Date.now() - checkMemory.outcome.at < CHECK_MEMORY_TTL_MS) {
      return { kind: 'outcome', ...checkMemory.outcome };
    }
    if (checkMemory.pending) return { kind: 'pending', ...checkMemory.pending };
    return null;
  });
  // The toast lives in ToastProvider, above this modal in App.jsx, so it
  // survives the modal being closed. That is what makes it safe to let someone
  // walk away from a verification that is still running: see `deliverOutcome`.
  const { toast } = useToast();
  // Reconnect mode: re-open the form this inbox was created with, identity
  // pre-filled and locked, so only the password is re-entered. Map the stored
  // service back to a modal provider: 'generic' (or a missing service) → the
  // generic IMAP form; a branded service (gmail/fastmail/icloud/yahoo/zoho/
  // yandex) → that provider. This is what stops a generic IMAP inbox from
  // being sent to the Fastmail form, and stops the browser autofilling another
  // saved login into a blank field.
  const isReconnect = reconnect != null;
  const reconnectProvider = isReconnect
    ? (reconnect.service && reconnect.service !== 'generic' ? reconnect.service : 'generic')
    : null;
  /**
   * What the credentials step opens with, from the first screen
   * (lib/connect/start.ts) or from the /connect/<slug> landing page this person
   * came from (lib/connect/intent.mjs, which validates it against the registry).
   * It only ever seeds INITIAL state. Everything stays editable, a reconnect
   * ignores it, and a card this modal does not have opens the first screen.
   */
  const seed = !isReconnect && preselect && isCard(preselect.card)
    ? preselect
    : null;
  const seedForm = seed?.card === 'generic' ? (seed.form ?? null) : null;
  const seedHosts = seed?.card === 'mailbox-org' ? prefillFromDomain('mailbox.org') : seedForm;
  const restoredSnapshot = restored?.snapshot ?? null;
  const [sharedMailbox, setSharedMailbox] = useState(false);
  const [sharedAddress, setSharedAddress] = useState(seed?.email ?? '');
  const sharedInput = useRef(null);
  const [selectedCard, setSelectedCard] = useState(
    reconnectProvider ?? CHINA_CARD_BY_SLUG[seed?.slug] ?? seed?.card ?? restoredSnapshot?.provider ?? (returnNotice === 'outlook_cancelled' ? 'outlook' : 'generic')
  );
  // mailbox.org uses the regular IMAP route, including on reconnect.
  const isMailboxOrg = selectedCard === 'mailbox-org';
  const chinaCard = CHINA_CARDS.find(card => card.k === selectedCard) ?? null;
  const provider = formBehind(selectedCard);
  // This attempt is about a mailbox already, so it opens on that one's step.
  const hasMailbox = Boolean(isReconnect || restoredSnapshot || seed || returnNotice === 'outlook_cancelled');
  // 1 = which mailbox, 2 = its credentials, 3 = connected ("Now connect your AI app").
  const [step, setStep] = useState(hasMailbox ? 2 : 1);
  /**
   * Which halves of a generic IMAP/SMTP mailbox this connection carries:
   * 'both', 'imap' (receive only) or 'smtp' (send only). A receive-only
   * mailbox has no SMTP server to give and a send-only one has no IMAP server,
   * and requiring both shut either out. A reconnect keeps the mode the inbox
   * was stored with, for the same reason it keeps the hosts: Reconnect means
   * "re-enter my password". The type is changed on the inbox itself, under
   * Advanced > Connection type (ConnectionTypeEditor.jsx).
   */
  const [connectionMode, setConnectionMode] = useState(reconnect?.connectionMode ?? restoredSnapshot?.connectionMode ?? 'both');
  // Connection route (lib/email/relay-mode.ts): 'auto', 'direct' or 'relay'.
  // Sent only when not 'auto'; a reconnect keeps the stored route and shows it.
  const [relayMode, setRelayMode] = useState(reconnect?.relayMode ?? restoredSnapshot?.relayMode ?? 'auto');
  const [form, setForm] = useState(() => restoredSnapshot ? { ...restoredSnapshot.form, password: '' } : ({
    email: reconnect?.address ?? seed?.email ?? '',
    username: reconnect?.username ?? '',
    password: '',
    imapHost: reconnect?.imapHost ?? seedHosts?.imapHost ?? '',
    imapPort: reconnect?.imapPort ?? seedHosts?.imapPort ?? GENERIC_IMAP_DEFAULTS.imapPort,
    smtpHost: reconnect?.smtpHost ?? seedHosts?.smtpHost ?? '',
    smtpPort: reconnect?.smtpPort ?? seedHosts?.smtpPort ?? GENERIC_IMAP_DEFAULTS.smtpPort,
    imapSecurity: reconnect?.imapSecurity ?? seedHosts?.imapSecurity ?? (reconnect?.imapPort === 143 ? 'starttls' : 'tls'),
    smtpSecurity: reconnect?.smtpSecurity ?? seedHosts?.smtpSecurity ?? (securityForPort('smtp', reconnect?.smtpPort) === 'starttls' ? 'starttls' : 'tls'),
  }));
  /**
   * Zoho's data center and account class, recovered from the stored host on a
   * reconnect.
   *
   * These two selects decide the hostname (see zohoHosts in imap-presets), and
   * they were the only identity fields in this form that a reconnect neither
   * seeded nor locked: they came up as the global data center and a personal
   * mailbox no matter what the row said. For the mailbox that motivated this,
   * a Zoho EU custom-domain account stored on imappro.zoho.eu, that meant the
   * reconnect resubmitted imap.zoho.com and a personal account type, which
   * cannot authenticate. Worse, had it authenticated, the connect route's
   * upsert writes imap_host unconditionally, so a successful reconnect would
   * have replaced a correct host with a wrong one.
   *
   * `zohoSettingsFromHost` is the exact inverse of `zohoHosts`, and it returns
   * null rather than guessing for a host it does not recognise, so an unknown
   * host falls back to the same defaults a fresh connect starts from.
   */
  const reconnectZoho = isReconnect ? zohoSettingsFromHost(reconnect?.imapHost) : null;
  const [zohoRegion, setZohoRegion] = useState(reconnectZoho?.region ?? restoredSnapshot?.zohoRegion ?? seed?.zoho?.region ?? DEFAULT_ZOHO_REGION);
  // Where "Sign in with Zoho" starts: '' lets /auth/zoho guess from the
  // country, a location code ('eu', 'in', ...) starts at that data center.
  const [zohoOauthDc, setZohoOauthDc] = useState('');
  const [zohoAccountType, setZohoAccountType] = useState(
    reconnectZoho?.accountType ?? restoredSnapshot?.zohoAccountType ?? seed?.zoho?.accountType ?? DEFAULT_ZOHO_ACCOUNT_TYPE
  );
  // Optional login override for Yandex 360 custom-domain accounts whose IMAP
  // login differs from the email address. Blank → authenticate with the email.
  // On a reconnect of a Yandex inbox, seed it with the stored login.
  const [yandexLogin, setYandexLogin] = useState(
    isReconnect && reconnectProvider === 'yandex' ? (reconnect.username ?? '') : (restoredSnapshot?.yandexLogin ?? '')
  );
  const [yandexAccountType, setYandexAccountType] = useState(restoredSnapshot?.yandexAccountType ?? seed?.yandexAccountType ?? 'personal');
  // What the credentials step opened with: only what was typed since is worth
  // asking about before it is thrown away (see hasUnsavedInput). A form that came
  // back from an earlier modal was all typed, so there it is nothing.
  const [openedWith] = useState(() => (restoredSnapshot ? {} : { ...form, yandexLogin }));
  const [lastFailure, setLastFailure] = useState({ code: null, count: 0 });
  // Set when a connect route answers 402 inbox_limit_reached. The client-side
  // `atInboxLimit` prop is computed from the inbox list this page loaded with,
  // so it goes stale whenever the cap is reached in another tab, on another
  // device, or by a plan change mid-session. The server is the authority; when
  // it says the cap is hit, the modal switches to the same upgrade panel the
  // prop would have shown, rather than printing the route's unlocalised
  // fallback sentence as a form error.
  const [serverLimit, setServerLimit] = useState(null);
  // A check still in flight from a modal that was closed shows as running here.
  const [charge, setCharge] = useState(null);
  const [submitting, setSubmitting] = useState(restored?.kind === 'pending');
  /** When the running check started, for the progress line. */
  const [checkStartedAt, setCheckStartedAt] = useState(restored?.kind === 'pending' ? restored.startedAt : null);
  /** Ticks once a second while a check runs, so the progress line can move on. */
  const [checkNow, setCheckNow] = useState(() => Date.now());
  /**
   * What the last failure was about, for the fix table: the route's code,
   * auth_reason, phase, host and relay flags. Cleared with the error.
   */
  const [failureContext, setFailureContext] = useState(null);
  /** The client named on the "Now connect your AI app" screen. */
  const [doneClient, setDoneClient] = useState(onboardingClient);
  const [formError, setFormError] = useState(null);
  /**
   * The fields the last failed submit was actually about.
   *
   * The alert at the bottom of the body was the only trace a rejected submit
   * left: no field carried `aria-invalid`, none pointed at the message, and
   * focus stayed wherever it was. "IMAP and SMTP host are required" is a
   * perfectly clear sentence in a form with five text boxes and no indication
   * of which two it means.
   *
   * A list rather than a single key because one message can be about two
   * fields at once (both hosts, both ports). The first entry is the one focus
   * goes to.
   */
  const [invalidFields, setInvalidFields] = useState([]);
  /**
   * A counter bumped by every error we put on screen, including a repeat of the
   * one already there.
   *
   * Two identical rejections produce identical text, and a live region whose
   * content does not change announces nothing. This is the value that makes the
   * announce-and-scroll effect run for the second one; see `announce` for the
   * clear-then-rewrite it drives.
   */
  const [errorSeq, setErrorSeq] = useState(0);
  const bumpErrorSeq = () => setErrorSeq(n => n + 1);
  /**
   * What the three persistent announcers are saying right now.
   *
   * One channel per kind of notice rather than one shared region, because they
   * coexist: a detected provider, a port lifted out of a host, and a rejected
   * submit can all be true at the same moment, and writing them into one region
   * would make each new one silence the last.
   */
  const [live, setLive] = useState({ detect: '', port: '', portError: '', error: '' });
  const liveFrames = useRef({ detect: 0, port: 0, portError: 0, error: 0 });
  const liveSettle = useRef({ detect: 0, port: 0, portError: 0, error: 0 });
  // The long-form troubleshooting text that used to lead the alert. It is kept,
  // but behind a disclosure, so the first thing the user reads is one sentence.
  const [errorDetail, setErrorDetail] = useState(null);
  const [errorDetailOpen, setErrorDetailOpen] = useState(false);
  // A rejected password is replaced far more often than it is edited, so after
  // a failure the field is focused with its contents selected: the next
  // keystroke overwrites it.
  const passwordRef = useRef(null);
  /**
   * The error alert, so it can be scrolled to when it appears.
   *
   * The alert renders at the bottom of a form that is taller than the modal
   * body, and the submit button lives in the fixed footer. So pressing Connect
   * on a long form (Advanced settings open, or simply a small window) set an
   * error 300px below the fold and, from the user's side, did nothing at all.
   * That is the same dead end the retry numbers describe, and it is worse for
   * the pre-submit shape warning, which has no request and therefore not even a
   * spinner to show that the click registered.
   */
  const errorAlertRef = useRef(null);
  // Armed only by a rejected credential, and spent by the first focus that
  // follows. Selecting on EVERY focus meant that clicking back into the field
  // to fix one character of a 16-character app password destroyed the value on
  // the next keystroke, which is unrecoverable when the field is dots.
  const selectPasswordOnFocus = useRef(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  // Whether the secondary Gmail route (Google sign-in) is expanded. Closed by
  // default: it is the option the app-password default exists to move traffic
  // away from, and the walkthrough of Google's unverified-app screens inside
  // it is three paragraphs that nobody taking the default has to read.
  const [gmailOauthOpen, setGmailOauthOpen] = useState(false);
  const [appPwHelpOpen, setAppPwHelpOpen] = useState(false);
  // The locked server fields on a reconnect. Starts shut.
  const [reconnectDetailsOpen, setReconnectDetailsOpen] = useState(false);
  // Set when the address the user typed identified a known mail provider and we
  // filled the server fields in for them. Shape:
  // { label, requiresAppPassword, appPasswordHelpUrl }.
  // Seeded when the step opens with the settings filled in (from its landing
  // page, or from the address on the first screen), so the same "recognised,
  // filled in for you" note is shown as when an address is recognised here.
  const [hostPrefill, setHostPrefill] = useState(() => (seedForm
    ? {
        label: seed.label,
        provider: seed.provider ?? null,
        requiresAppPassword: seed.requiresAppPassword === true,
        appPasswordHelpUrl: seed.appPasswordHelpUrl ?? null,
        source: seed.source ?? 'table',
        sameServersAs: seed.sameServersAs ?? null,
        ownLogin: seed.ownLogin === true,
      }
    : null));
  /**
   * What the domain's MX said when it did not lead to settings
   * (lib/email-providers/mx-hints.ts): Microsoft 365, a security gateway, or a
   * host whose server name is per account. Null otherwise.
   */
  const [mxHint, setMxHint] = useState(null);
  // Which of the credential situations the last rejection was, from the route's
  // `auth_reason` (or decided here, before submitting, for a password that
  // cannot be this provider's app password). Null whenever the last failure was
  // not about a credential at all.
  const [authReason, setAuthReason] = useState(null);
  /**
   * True when the LAST failure was a 401.
   *
   * Its own flag rather than a read of `lastFailure.code`, which survives
   * deliberately: `lastFailure` is the repeat counter, so it has to outlive one
   * rejection to notice the same code twice. Keying the sign-in link off it
   * meant a 401 followed by a dropped connection printed "Network error" with
   * a "Sign in again" link underneath it, which is the wrong instruction. This
   * flag is cleared by `showError` alongside `authReason`, so it belongs to
   * exactly one rejection.
   */
  const [sessionExpired, setSessionExpired] = useState(false);
  /**
   * The route's failure code for the error on screen right now, for the
   * "Contact support" link. Like `sessionExpired` (and unlike `lastFailure`,
   * which outlives one rejection on purpose) it is cleared by `showError`, so a
   * client-side validation message never carries an older route's code.
   */
  const [shownFailureCode, setShownFailureCode] = useState(null);
  // The exact secret we have already warned about the shape of.
  //
  // The shape rule is evidence, not a gate. It is right often enough to be
  // worth saying before a doomed request is sent and a failed login is counted
  // against the account, but a provider can change its format tomorrow, and a
  // client-side rule that cannot be overridden would then lock out every user
  // of that provider. So it speaks once and then gets out of the way: pressing
  // Connect a second time on the same value submits it.
  const shapeWarnedFor = useRef(null);

  /**
   * Advanced settings (generic IMAP only): ports, security modes and the
   * optional login username. Collapsed by default because they are noise for
   * nearly every mailbox, but NEVER collapsed over a value that differs from
   * the default. A reconnect carrying port 143, STARTTLS or a separate login
   * username opens the section on mount, so nothing the user is about to
   * submit is hidden from them.
   */
  const [advancedOpen, setAdvancedOpen] = useState(() => {
    const imapSecurity = reconnect?.imapSecurity ?? (reconnect?.imapPort === 143 ? 'starttls' : 'tls');
    const smtpSecurity = reconnect?.smtpSecurity ?? (securityForPort('smtp', reconnect?.smtpPort) === 'starttls' ? 'starttls' : 'tls');
    // A non-default PORT is deliberately not in this test any more. It used to
    // be, and it had to be, because the port field lived inside the panel and
    // a reconnect on 143 would otherwise have hidden the number it was about
    // to submit. The ports are now on the form itself, always visible, so
    // opening the panel for one would open it to point at a field that is not
    // in it. Only the two things still inside can force it open.
    // A receive-only or send-only inbox opens it too: the connection type is
    // in the panel, and it is the reason half the form is missing. So does a
    // host whose mailboxes have a login name of their own: its field is there.
    const partial = ['imap', 'smtp'].includes(reconnect?.connectionMode);
    return (
      seed?.ownLogin === true ||
      imapSecurity !== 'tls' ||
      smtpSecurity !== GENERIC_IMAP_DEFAULTS.smtpSecurity ||
      Boolean(reconnect?.username) ||
      partial
    );
  });
  // Set when a port was lifted out of a host field, so the move is announced
  // rather than silently applied to a field that may be out of sight.
  // Shape: { protocol: 'imap' | 'smtp', port: number }.
  const [portNote, setPortNote] = useState(null);
  // Set when the digits in a host field could not be a port (0, or above
  // 65535). They are stripped off the host either way, so without this the
  // user would watch their text change with no explanation, and the submit
  // would quietly use the default port instead of the one they meant.
  // Shape: 'imap' | 'smtp' | null.
  const [portRangeError, setPortRangeError] = useState(null);
  // When the user clicks outside the modal (the scrim) after typing
  // credentials, show a discard confirmation instead of closing outright so
  // an accidental click doesn't wipe what they entered.
  const [confirmingClose, setConfirmingClose] = useState(false);

  /**
   * Whether this component is still on screen.
   *
   * A verification takes up to about 40 seconds of connecting (IMAP then SMTP,
   * PROTOCOL_BUDGET_MS of 20s each, in sequence), and the modal can be gone
   * before the answer arrives. Writing state after that is a React warning at
   * best and, in the failure path, a `showError` into a component that no
   * longer exists. Every post-await write goes through this flag, and the
   * outcome is delivered as a toast instead when it is false.
   */
  const mountedRef = useRef(true);
  /** True while the open discard confirmation is the one guarding a check. */
  const confirmOpenedDuringCheck = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  /**
   * Say something through one of the persistent announcers.
   *
   * Clear first, write on the next frame. Assistive technology announces a live
   * region when its CONTENT CHANGES, so writing the same string twice is
   * silence: the second identical rejection, the second "moved port 993" after
   * the user pastes the same host again. Emptying the region and filling it one
   * frame later is a change either way, which is the established fix and the
   * reason this is not a plain `setLive`.
   *
   * Timeouts, NOT requestAnimationFrame, and this is the whole reason the two
   * are not interchangeable here: a frame callback only runs while the page is
   * compositing. Measured in this app, a tab that is loaded and
   * `document.visibilityState === 'visible'` but not being painted never fired
   * one at all, so an rAF-based announcer sat silent with the text queued
   * behind a callback that would never run. A timeout is throttled in a
   * backgrounded tab; it is not withheld. (The same trap already cost this file
   * a smooth scroll; see the scroll effect below.)
   *
   * Both writes are deferred, the clear included, so that the effects that call
   * this schedule work rather than setting state in their own bodies.
   */
  const announce = (channel, text) => {
    if (typeof window === 'undefined') return;
    window.clearTimeout(liveFrames.current[channel]);
    window.clearTimeout(liveSettle.current[channel]);
    const next = text ? String(text) : '';
    liveFrames.current[channel] = window.setTimeout(() => {
      // The verification outlives this component (see `mountedRef`), so a timer
      // can land after the modal has gone.
      if (!mountedRef.current) return;
      // `flushSync`, and it is load-bearing. Two ordinary updates a task apart
      // are still free to be coalesced into one render, and measured here they
      // were: on roughly half the repeats the region went straight from the old
      // sentence to the identical new one with no mutation in between, which is
      // precisely the silence this whole arrangement exists to break. Forcing
      // the empty state to commit on its own makes the clear observable, so the
      // write that follows it is a change every time.
      flushSync(() => {
        setLive(prev => (prev[channel] === '' ? prev : { ...prev, [channel]: '' }));
      });
      if (!next) return;
      liveFrames.current[channel] = window.setTimeout(() => {
        if (!mountedRef.current) return;
        setLive(prev => ({ ...prev, [channel]: next }));
        // And empty it again once it has been spoken. A live region keeps
        // whatever was written into it, and everything written here is ALSO on
        // screen as ordinary text that the field it belongs to points at, so a
        // region left holding the sentence makes a screen reader read the whole
        // dialog with every notice in it twice. Four seconds is long past the
        // announcement and long before anyone reaches this part of the form.
        liveSettle.current[channel] = window.setTimeout(() => {
          if (!mountedRef.current) return;
          setLive(prev => (prev[channel] === next ? { ...prev, [channel]: '' } : prev));
        }, 4000);
      }, 0);
    }, 0);
  };

  useEffect(() => {
    const timers = liveFrames.current;
    const settle = liveSettle.current;
    return () => {
      Object.values(timers).forEach(id => window.clearTimeout(id));
      Object.values(settle).forEach(id => window.clearTimeout(id));
    };
  }, []);

  /**
   * The form controls, by name, so a rejected submit can put focus on the field
   * it is about.
   *
   * Keyed rather than one ref per input because the validation messages come in
   * lists ("IMAP and SMTP host are required" is about two of them) and the
   * caller wants "the first of these that exists", not five nullable refs.
   */
  const fieldRefs = useRef({});
  const bindField = key => node => { fieldRefs.current[key] = node; };
  const isInvalid = key => invalidFields.includes(key);
  /** aria-describedby, from however many ids happen to be on screen. */
  const describedBy = (...ids) => {
    const value = ids.filter(Boolean).join(' ');
    return value || undefined;
  };

  // The upgrade panel replaces the provider picker and the credentials form,
  // whether the cap was known up front (prop) or learned from a 402 (state).
  // The server's numbers win when present: they were counted at the moment of
  // the refusal, the prop's were counted at page load.
  //
  // Step 3 is only reached by a connect that just succeeded in this modal. The
  // parent adds that inbox to its list in onConnect, so on Free (cap 1) the
  // prop flips to true while the user is on "Now connect your AI app". That is
  // not an attempt to add a second inbox, and the panel must not replace the
  // next step: about half of Free first connects saw it in November 2026.
  const propAtLimit = atInboxLimit && step !== 3;
  const showLimitPanel = propAtLimit || serverLimit !== null;

  // Record the panel being shown, once per modal-open. Both routes into it are
  // counted (the prop's up-front gate and the 402 fallback) because both put
  // the same price in front of the same user; the row itself does not separate
  // them, since the 402 path already leaves an `inbox_connection` /
  // `plan_limit` failure of its own to join against. A reconnect never reaches
  // the panel and is excluded at the source rather than relied on to be
  // impossible.
  useInboxPaywallView({ isReconnect, atInboxLimit: propAtLimit, serverLimitReached: serverLimit !== null, entryPoint });

  const limitPlanName = serverLimit?.planName ?? planName;
  const limitInboxCount = serverLimit?.inboxCount ?? inboxCount;
  const limitMaxInboxes = serverLimit?.maxInboxes ?? maxInboxes;
  const serverUpgradeUrl = serverLimit?.upgradeUrl ?? '/pricing';

  // Which plan this panel should sell, and therefore which copy it carries.
  // The rule (cheapest plan that clears the cap that was hit) lives in
  // inboxCapOffer, shared verbatim with the cap notice on the Inboxes page, so
  // the two surfaces can never quote different plans for the same block.
  //
  // `businessShaped` only ever matters at the Free cap, where it widens the
  // offer from Personal alone to Personal and Pro side by side. The rule that
  // decides that is inboxCapOffer's, not this component's.
  const upgradeCopy = inboxCapOffer(limitMaxInboxes, { businessShaped, seatPricing: Boolean(stripePrices?.pro?.perPerson) });
  // The Business founder price swaps the $39 sentences for founder ones
  // while it is open; every other offer keeps its own keys.
  const capCopy = founderCapCopy(upgradeCopy, stripePrices);
  // "Charged today. Cancel any time. 14-day refund." only at the Free cap:
  // there the buy button opens a new subscription. Above it (Personal or Pro
  // at their cap) the account usually already pays, the click becomes an
  // in-place plan change, and the 14-day refund does not cover that.
  const limitIsNewPurchase = (limitMaxInboxes ?? 1) <= 1;

  // MONTHLY, deliberately, and it stays monthly unless the person picks
  // otherwise. This panel used to have no interval at all and always bought
  // monthly, so anyone who ignores the new control is charged exactly what the
  // same click charged them before it existed. Defaulting to annual would turn
  // a $5 decision into a $48 one without the buyer changing anything they did.
  const [upgradeInterval, setUpgradeInterval] = useState('month');
  // Null whenever annual cannot be sold for this plan (no configured yearly
  // Stripe price, or no live prices on this surface at all), in which case the
  // control renders nothing and the CTA below stays the monthly one.
  const annual = annualOfferForPlan(stripePrices, upgradeCopy.plan);
  // The dual panel: one annual offer per card, in card order, and the feature
  // lines split into what tells the two plans apart and what they share. ONE
  // `upgradeInterval` governs every buy button on the panel.
  const annualByPlan = Object.fromEntries(
    upgradeCopy.offers.map(o => [o.plan, annualOfferForPlan(stripePrices, o.plan)])
  );
  const dualFeatures = splitSharedFeatures(upgradeCopy.offers);

  // "Compare all plans" has to leave with the offer, not without it. /pricing
  // preselects ANNUAL on purpose, so a bare '/pricing' hands someone who has
  // just read "Upgrade to Personal, $5/mo" with Monthly selected a card reading
  // "$4 a month, billed $48/year": the same plan, a different number, minutes
  // apart, and a decision they already made to make again.
  //
  // Built here rather than taken from the server. The interval is client state
  // this panel owns (the user can flip it without another request), so the
  // server cannot know it, and every server producer sends the bare constant
  // anyway. A server value that points at /pricing therefore gets its query
  // rebuilt from what is actually on screen; a server value pointing anywhere
  // else is a deliberate override that knows something this component does not,
  // and is honoured verbatim.
  const serverSendsPricing =
    serverUpgradeUrl === '/pricing' || serverUpgradeUrl.startsWith('/pricing?');
  const limitUpgradeUrl = serverSendsPricing
    ? pricingCompareHref(upgradeCopy.plan, upgradeInterval === 'year')
    : serverUpgradeUrl;

  // ── Provider categories ─────────────────────────────────────────────────────

  const isPreset = isBrandedImapService(provider);
  const isGeneric = provider === 'generic';
  const preset = isPreset ? IMAP_PRESETS[provider] : null;
  /**
   * True once the user has set a port themselves, in any of the three ways
   * they can: typing in a port field, choosing a security mode (which moves
   * the port to the matching standard), or pasting a host with a port glued to
   * it. From that moment detection may still fill in a HOST, but it must never
   * touch a port or a security mode again.
   *
   * A ref rather than state because nothing renders from it and because the
   * value has to be readable inside a fetch callback that closed over an older
   * render.
   */
  const portsTouched = useRef(false);

  /**
   * The domain the last detection ran for, and a monotonic run id.
   *
   * Detection is asynchronous and the user keeps typing, so two answers can be
   * in flight for two different addresses. The run id is what makes the older
   * one a no-op instead of a value that lands half a second after the user has
   * moved on to a different domain.
   */
  const detectRunRef = useRef(0);
  const detectedDomainRef = useRef(restoredSnapshot?.detectedDomain ?? (seedForm && seed.email ? emailDomain(seed.email) : null));
  /**
   * True when the last detection actually wrote the host fields, false when it
   * recognised the provider and left the user's own values alone.
   *
   * A ref, not state: it is set from inside the `setForm` updater in
   * `applyDiscovery` (the only place that can see whether the fields were
   * empty) and read back on the render that the accompanying `setHostPrefill`
   * causes, which React runs after that updater. Nothing renders from it on its
   * own, so it never needs to schedule a render of its own.
   */
  const discoveryFilledHostsRef = useRef(Boolean(seedForm));
  /**
   * The servers the last detection wrote. They follow the address: a pause at
   * firma.co, on the way to firma.com, used to leave firma.co's servers in the
   * form for good. Hosts the user typed, or a landing page brought, stay.
   */
  const discoveredHostsRef = useRef(
    restoredSnapshot?.discoveredHosts ?? (
      seedHosts && (seed.email || seed.card === 'mailbox-org' || SERVERS_FOLLOW_ADDRESS.has(seed.slug))
        ? { imapHost: seedHosts.imapHost, smtpHost: seedHosts.smtpHost }
        : null
    )
  );

  /**
   * Fill the server fields in from the address, when we can work out where the
   * mailbox lives.
   *
   * The generic form asks for two hostnames, two ports and two security modes,
   * and a user who does not have them in front of them has no way to produce
   * them except by guessing. The production record is exactly that: twelve
   * consecutive attempts against one host with the port and security mode
   * alternating between the two standard pairs. Every entry in the lookup table
   * is a provider that produced repeated failures like it.
   *
   * Only ever fills empty fields, and the check is made inside the state
   * updater rather than against a captured render, because a network answer
   * arrives after the user has had time to type into them. Without a match it
   * empties each field that still holds what the last detection wrote. A host
   * the user typed came from their provider's own documentation and is better than
   * anything we can derive by definition, and silently rewriting it would be
   * the same class of bug as a browser autofilling the wrong login.
   */
  const applyDiscovery = (match, run) => {
    // A stale answer: the address changed while this one was in flight.
    if (run !== detectRunRef.current) return;
    if (!match) {
      const earlier = discoveredHostsRef.current;
      setHostPrefill(null);
      discoveredHostsRef.current = null;
      if (!earlier) return;
      setForm(prev => {
        const next = { ...prev };
        // One at a time: changing one server by hand must not leave the other
        // one pointing at the domain the address had before.
        for (const side of ['imap', 'smtp']) {
          if (prev[`${side}Host`] !== earlier[`${side}Host`]) continue;
          next[`${side}Host`] = '';
          if (portsTouched.current) continue;
          next[`${side}Port`] = GENERIC_IMAP_DEFAULTS[`${side}Port`];
          next[`${side}Security`] = 'tls';
        }
        return next;
      });
      return;
    }
    // Recognising the provider and filling the fields are two different things,
    // and only the second one is unsafe to repeat. This used to return before
    // recording the match, so anyone who typed their host BEFORE their address
    // (which the tab order does not prevent) lost the provider guidance
    // entirely, on exactly the providers whose password rules are the problem.
    setHostPrefill({
      label: match.label,
      provider: match.provider ?? null,
      requiresAppPassword: match.requiresAppPassword,
      appPasswordHelpUrl: match.appPasswordHelpUrl,
      source: match.source ?? 'table',
    });
    setForm(prev => {
      const alreadyHasHosts = Boolean(prev.imapHost.trim() || prev.smtpHost.trim());
      // Whether the fields were actually written, recorded here because this is
      // the only place that sees the state the decision is made against. The
      // note above the form used to claim "the server settings below are filled
      // in for you" unconditionally, which is a lie for anyone who typed their
      // host before their address: nothing was filled, the sentence said it
      // was, and the next thing the user does is look for values that are not
      // there. Read back at render, which happens after this updater has run.
      discoveryFilledHostsRef.current = !alreadyHasHosts;
      discoveredHostsRef.current = alreadyHasHosts ? null : { imapHost: match.imapHost, smtpHost: match.smtpHost };
      if (alreadyHasHosts) return prev;
      const ports = portsTouched.current
        ? null
        : {
            imapPort: match.imapPort,
            imapSecurity: match.imapSecurity,
            smtpPort: match.smtpPort,
            smtpSecurity: match.smtpSecurity,
          };
      return { ...prev, imapHost: match.imapHost, smtpHost: match.smtpHost, ...ports };
    });
  };

  /**
   * Work out where the address's mail lives: table first, then the domain's own
   * DNS records through /api/inboxes/autodiscover.
   *
   * The table is consulted here, in the browser, before anything is sent. It
   * is the answer for every address on a provider's own domain, it is instant,
   * and asking a server for something the client already knows would put a
   * round trip in front of the common case for no gain. The request only goes
   * out for the case the table cannot serve, which is the one the whole
   * feature exists for: a custom domain whose mail is delegated somewhere we
   * would recognise if only we could see it. hello@mcpemails.com is that case
   * exactly, and its answer comes back from the domain's own SRV records.
   *
   * Never blocks, never raises, and shows nothing when DNS has nothing to say.
   * A user typing an address into a form does not need to be told that their
   * domain publishes no service records; they need the fields they were always
   * going to fill in themselves.
   */
  const detectMailSettings = (rawEmail) => {
    if (!isGeneric || isMailboxOrg || isReconnect) return;
    const domain = emailDomain(String(rawEmail ?? '').trim());
    // Not an address yet, or a domain still being typed. `example.` and
    // `example` are both "keep going", not "no such provider".
    if (!domain || !domain.includes('.') || domain.endsWith('.')) return;
    if (detectedDomainRef.current === domain) return;
    detectedDomainRef.current = domain;
    const run = detectRunRef.current + 1;
    detectRunRef.current = run;

    setMxHint(null);
    applyDiscovery(null, run);
    const local = prefillFromDomain(domain);
    if (local) { applyDiscovery({ ...local, source: 'table' }, run); return; }
    // A personal Microsoft address has no IMAP settings worth filling in: the
    // notice under the field sends it to the Outlook card instead.
    if (isMicrosoftConsumerAddress(String(rawEmail ?? '').trim())) return;

    fetch('/api/inboxes/autodiscover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The DOMAIN, not the address. Nothing in the lookup uses the local
      // part, so there is no reason for a mailbox name to travel to a route
      // whose whole job is to ask public DNS a question.
      body: JSON.stringify({ domain }),
    })
      .then(response => {
        // A refusal is not an answer about the domain. Forget that we asked, so
        // that a later blur on the same address can try again rather than the
        // domain being permanently marked as "already looked up" on the
        // strength of one 429 or one dropped connection.
        if (!response.ok) {
          if (run === detectRunRef.current) detectedDomainRef.current = null;
          return null;
        }
        return response.json();
      })
      .then(data => {
        applyDiscovery(data?.found ? data.settings : null, run);
        if (run !== detectRunRef.current) return;
        const hint = data?.found ? null : parseMxHint(data?.hint);
        setMxHint(hint ? { ...hint, domain } : null);
      })
      .catch(() => {
        /* detection is an assist, never a gate */
        if (run === detectRunRef.current) detectedDomainRef.current = null;
      });
  };

  /**
   * What this step was chosen by. An address chose it: then another address
   * chooses again. They picked it themselves (a button, a landing page, "enter
   * the servers yourself"): then it stays for a domain nobody knows, which can
   * sit with any provider, but not for an address that is another provider's.
   */
  const pickedRef = useRef(restoredSnapshot?.picked ?? (!seed?.email || seed.picked === true));
  const stepDomainRef = useRef(emailDomain(form.email));

  /**
   * Move to the step of the address in the field, or stay. True when it moved.
   * Without this, me@gmail.com corrected to me@firm.example on the Gmail step
   * sent that mailbox's password to Google.
   */
  const followAddress = (email) => {
    const domain = emailDomain(email.trim());
    if (isReconnect || submitting || !isCompleteAddress(email) || domain === stepDomainRef.current) return false;
    const known = detectFromAddress(email);
    if (pickedRef.current && ((isGeneric && !isMailboxOrg) || !known)) return false;
    const next = startFor(email, known);
    // No password step to move to: the notice under the address has the button.
    if (next.card === 'outlook') return false;
    stepDomainRef.current = domain;
    if (isMailboxOrg && next.card === 'mailbox-org') return false;
    if (next.zoho) {
      setZohoRegion(next.zoho.region);
      setZohoAccountType(next.zoho.accountType);
    }
    if (next.yandexAccountType) setYandexAccountType(next.yandexAccountType);
    // The IMAP form finds mailbox.org's servers by the address.
    const card = next.card === 'mailbox-org' ? 'generic' : next.card;
    if (card === selectedCard) return false;
    pickedRef.current = false;
    setSelectedCard(card);
    showError(null);
    return true;
  };

  /** The address stands still, or they left the field. */
  const settleAddress = (email) => {
    if (!followAddress(email)) detectMailSettings(email);
  };

  /**
   * Connect, before the address has stood still. True when the form was for the
   * address before: the step has moved, or the servers found for it are gone.
   */
  const wasForAnother = (email) => {
    if (followAddress(email)) return true;
    const found = discoveredHostsRef.current;
    const own = prefillFromDomain(emailDomain(email.trim()));
    if (!found || (own?.imapHost === found.imapHost && own.smtpHost === found.smtpHost)) return false;
    detectMailSettings(email);
    return discoveredHostsRef.current !== found;
  };

  /**
   * Run detection while the user is still typing, not only when they leave the
   * field.
   *
   * Waiting for blur was the whole reason the old prefill so often did nothing:
   * the fields it fills sit directly below the address, so the natural next act
   * after typing an address is to look down at an empty IMAP host, not to tab.
   *
   * 500ms of stillness, and not one keystroke sooner. Reacting per character
   * would match half-typed domains, and on the network path it would be a DNS
   * query per keystroke. `detectMailSettings` also remembers the last domain it
   * ran for, so the blur handler and this timer cannot produce two lookups for
   * the same address.
   */
  useEffect(() => {
    if (isReconnect || step !== 2) return undefined;
    const email = form.email;
    const timer = setTimeout(() => settleAddress(email), 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.email, selectedCard, isReconnect, step]);
  // A form that has just taken the place of another one does not wait: half a
  // second of it empty reads as a mistake.
  useEffect(() => {
    if (step === 2) detectMailSettings(form.email);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCard]);

  /**
   * Keep which mailbox this is about, so the first screen can offer it again
   * when they come back (lib/connect/resume.ts). The address and the kind of
   * provider, in this browser only, until it connects.
   */
  const rememberMailbox = (address, reason) => rememberConnectResume(connectIntentStorage(), { account, workspace }, {
    address, kind: kindForCard(selectedCard, address), reason,
  });
  useEffect(() => {
    if (isReconnect || step !== 2 || !isCompleteAddress(form.email)) return undefined;
    const timer = setTimeout(() => rememberMailbox(form.email), 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.email, selectedCard, isReconnect, step]);

  /**
   * Keep the transport security and the port consistent in the generic form.
   *
   * These two fields describe one decision, and letting them disagree is what
   * produced the two largest classes of generic IMAP failure in production:
   * STARTTLS left on port 993 stalls waiting for a greeting that a TLS-only
   * listener will never send (recorded as a timeout in the `greeting` phase),
   * and implicit TLS pointed at 143 fails the handshake. Changing the security
   * mode therefore moves the port to the matching standard, and typing a
   * standard port moves the security mode to match it. A non-standard port
   * implies nothing, so the user's explicit choice is left untouched.
   */
  const setSecurity = (protocol, security) => {
    // Choosing a security mode moves the port with it, so this counts as the
    // user having set the port. Detection must not move it back afterwards.
    portsTouched.current = true;
    setForm(prev => ({
      ...prev,
      [protocol === 'imap' ? 'imapSecurity' : 'smtpSecurity']: security,
      [protocol === 'imap' ? 'imapPort' : 'smtpPort']: portForSecurity(protocol, security),
    }));
  };

  const setPort = (protocol, value) => {
    // Every caller of this is the user: the port inputs, and the lift of a port
    // out of a pasted host. Either way the port is now theirs, and autodiscovery
    // is barred from touching it or its security mode from here on.
    portsTouched.current = true;
    // Any deliberate edit of a port field supersedes the "moved your port here"
    // note, which is only ever about the value that was just lifted for them.
    setPortNote(null);
    const implied = securityForPort(protocol, Number(value));
    setForm(prev => ({
      ...prev,
      [protocol === 'imap' ? 'imapPort' : 'smtpPort']: value,
      ...(implied ? { [protocol === 'imap' ? 'imapSecurity' : 'smtpSecurity']: implied } : {}),
    }));
  };

  /**
   * Lift a pasted port (or a pasted URL) out of a host field and into the
   * matching port field.
   *
   * Runs on blur rather than on every keystroke: reacting mid-typing would move
   * "9" into the port box while the user is still typing "993". It also runs
   * once more on submit, so a port typed into the host is never discarded even
   * if the field never lost focus.
   *
   * Returns the resolved { host, port } so the submit path can use the values
   * without waiting for a re-render.
   */
  const normalizeHostField = protocol => {
    const key = protocol === 'imap' ? 'imapHost' : 'smtpHost';
    const parsed = splitHostPort(form[key]);
    // A port lifted out of a host is rejected on the same rule the port select
    // offers and the same rule the server enforces: an impossible number (0, or
    // above 65535) or a possible one the mail guard will not dial. Pasting
    // `mail.example.com:2525` used to sail through every client-side check and
    // come back forty seconds later as an unexplained failure, because
    // `port_not_allowed` had no headline and no way to open the field.
    const portRejected =
      parsed.portError === 'range' ||
      (parsed.port !== null && !ALLOWED_MAIL_PORTS[protocol].has(parsed.port));
    const result = { ...parsed, portRejected };
    // Reconnect locks the server fields: nothing to rewrite, and the stored
    // host is the row's identity.
    if (isReconnect) return result;
    if (parsed.host !== form[key]) {
      setForm(prev => ({ ...prev, [key]: parsed.host }));
    }
    if (parsed.port !== null && !portRejected) {
      // Reuse the port setter so the security mode still follows a standard
      // port, exactly as if the value had been chosen in the port field.
      setPort(protocol, String(parsed.port));
      // No setAdvancedOpen here any more: the port field the value just moved
      // into is on screen, directly to the right of the host it came out of,
      // so the note below points at something the user can already see.
      setPortNote({ protocol, port: parsed.port });
    }
    // A port we cannot use is named on the spot, and named as the same thing
    // whichever way it was unusable: the user's question is "what may I put
    // here", and the answer is the five ports, not a distinction between "not a
    // number at all" and "a number we will not dial". The alternative is what
    // the field used to do: keep the digits on the hostname, hand the whole
    // string to DNS, and answer with "could not reach that server", which sends
    // the user hunting for a network fault that does not exist.
    if (portRejected) {
      setPortNote(null);
      setPortRangeError(protocol);
      // Pasting the same unusable host twice is the same sentence twice, and an
      // unchanged live region says nothing. The counter is what makes the
      // second one a change.
      bumpErrorSeq();
    } else if (portRangeError === protocol) {
      setPortRangeError(null);
    }
    return result;
  };

  /**
   * Replace the alert with a single sentence and no expandable detail.
   *
   * `fields` names the controls the sentence is about. They get `aria-invalid`
   * and a pointer at the message; everything else is cleared, so a host error
   * cannot leave the password box marked invalid from the attempt before.
   */
  const showError = (message, fields = []) => {
    setFormError(message);
    setInvalidFields(fields);
    if (message) bumpErrorSeq();
    setErrorDetail(null);
    setErrorDetailOpen(false);
    // The credential explanation belongs to one rejection. Leaving it behind
    // would attach "your normal password will not work here" to the next
    // failure, which may be a hostname.
    setAuthReason(null);
    setSessionExpired(false);
    setShownFailureCode(null);
    setFailureContext(null);
  };

  /**
   * Refuse a submit AT the field that caused it.
   *
   * Focus moves, which is the half that was missing. The alert renders at the
   * bottom of a body that is taller than the modal, so on a form with Advanced
   * settings open the whole feedback for a missing hostname was a sentence
   * below the fold and a cursor that had not moved. Scrolling the alert into
   * view (the effect further down) tells a sighted user that something
   * happened; only moving focus tells them, and a screen reader user, WHERE.
   */
  const failValidation = (message, fields) => {
    showError(message, fields);
    const target = fields
      .map(key => fieldRefs.current[key])
      .find(node => node && typeof node.focus === 'function');
    if (target) target.focus();
  };

  // ── From the first screen to a step, and the sign-ins that leave the page ──

  /** The mailbox this step is already for: back to the form as it was left. */
  const handleStart = (start, way) => {
    const same = start.card === selectedCard && start.email.trim().toLowerCase() === form.email.trim().toLowerCase();
    if (hasMailbox && same) setStep(2);
    else onStart(start, way);
  };

  const startOAuth = (provider, params = {}) => {
    const destination = new URL(OAUTH_ROUTES[provider], window.location.origin);
    if (taskView) destination.searchParams.set('view', 'task');
    for (const [key, value] of Object.entries(params)) destination.searchParams.set(key, value);
    window.location.href = destination.href;
  };

  /** Outlook and Microsoft 365: Microsoft's own sign-in, there is no password form. */
  const handleOutlook = () => {
    if (sharedMailbox && !sharedInput.current?.reportValidity()) return;
    startOAuth('outlook', sharedMailbox ? { shared: sharedAddress.trim() } : {});
  };

  /** Zoho sign-in: OAuth over IMAP, no app password (lib/email-providers/zoho-oauth.ts). */
  const handleZohoOauth = () => {
    startOAuth('zoho', zohoOauthDc ? { dc: zohoOauthDc } : {});
  };

  /** Fastmail sign-in: OAuth over IMAP/SMTP, no app password (lib/email-providers/fastmail-oauth.ts). */
  const handleFastmailOauth = () => {
    // A full navigation, like the other providers: /auth/fastmail is a route
    // handler that redirects off-site, not a page the router can push.
    startOAuth('fastmail');
  };

  /** Yahoo sign-in: OAuth over IMAP/SMTP, no app password (lib/email-providers/mail-oauth.ts). */
  const handleYahooOauth = () => startOAuth('yahoo');

  /** The secondary Gmail route: Google sign-in, unchanged, one click down. */
  const handleGmailOauth = () => {
    // A whole-document navigation, not a router push: /auth/gmail is a server
    // route handler that answers with a redirect to Google's consent screen,
    // not a page this app renders. The data-use notice is right above the
    // button, so the route does not show it a second time.
    startOAuth('gmail', { data_use: 'seen' });
  };

  /** Human label for the selected provider, used in step-2 copy. */
  const providerLabel = () => {
    if (provider === 'fastmail') return 'Fastmail';
    if (provider === 'outlook') return 'Outlook';
    if (isMailboxOrg) return 'mailbox.org';
    if (chinaCard) return tr(chinaCard.labelKey);
    if (preset) return preset.label;
    if (isGeneric) return tr('connect.genericLabel');
    return tr('connect.providerInboxFallback');
  };

  /**
   * Where to send someone whose login was refused, and the name to call the
   * provider while doing it.
   *
   * The branded cards know this from the card that was clicked. The generic
   * form did not, so a Yahoo or iCloud mailbox connected through it got the
   * same "check your password" as everything else, when the actual answer is
   * that the account password cannot work at all and an app password has to be
   * generated first. The address is enough to know which of those it is.
   */
  /**
   * The provider this attempt is really against, whichever door the user came
   * through: the branded card they clicked, or, in the generic form, whatever
   * the address and the mail host identify. Recomputed each render rather than
   * stored, so it is right from the first character of a recognised domain
   * instead of only after the email field loses focus.
   */
  const activePolicy = identifyAppPasswordProvider({
    service: isGeneric ? null : provider,
    email: form.email,
    host: isGeneric ? form.imapHost : null,
  });
  // AOL runs on Yahoo's account system but has no policy of its own here.
  const yahooKind = provider === 'yahoo' || activePolicy?.provider === 'yahoo'
    ? 'yahoo'
    : isGeneric && findMailHostPreset({ email: form.email, host: form.imapHost })?.id === 'aol' ? 'aol' : null;
  const appPasswordUrl = activePolicy?.helpUrl ?? null;
  const appPasswordProvider = activePolicy?.label ?? providerLabel();
  /** Named guidance for the credential, when we know what this provider calls it. */
  const appPasswordStepsKey = activePolicy ? APP_PASSWORD_STEP_KEYS[activePolicy.provider] : null;
  /**
   * True when this mailbox takes a generated app password rather than the
   * account password. It is a property of the PROVIDER, not of which form the
   * user is standing in, so the generic form says "App password" too once the
   * address has identified one. Leaving the generic label and its "use your
   * mailbox password" hint in place there contradicted the provider guidance
   * printed directly underneath it.
   */
  const needsAppPassword = Boolean(activePolicy?.requiresAppPassword);
  /**
   * The sentences under a rejected login: which password this host expects,
   * what the username must be and where the mailbox password is set. All of it
   * is decided in lib/email/auth-failure-help; this only renders the result.
   */
  const authHelp = authFailureHelp({
    reason: authReason,
    email: form.email,
    host: isGeneric ? form.imapHost : null,
    smtpHost: isGeneric ? form.smtpHost : null,
    username: isGeneric ? form.username : null,
    generic: isGeneric,
    providerLabel: appPasswordProvider,
  });

  /**
   * The fix table's input for one failure (lib/email/auth-failure-help.ts
   * connectFix): the route's code, reason, phase, host and relay flags, and
   * what is typed in the form now. Never the password.
   */
  const fixInputFor = context => ({
    card: provider,
    errorCode: context?.code ?? null,
    reason: context?.reason ?? null,
    phase: context?.phase ?? null,
    host: context?.host ?? null,
    email: form.email,
    username: isGeneric ? form.username : null,
    imapHost: isGeneric ? form.imapHost : null,
    smtpHost: isGeneric ? form.smtpHost : null,
    relayFailed: context?.relayFailed === true,
    imapOk: context?.imapOk === true,
    certHost: context?.certHost ?? null,
    connectionMode: isGeneric ? connectionMode : null,
    providerLabel: appPasswordProvider,
  });
  /** A line's values with the provider under the name the reader knows it by. */
  const namedValues = values => (values?.provider ? { ...values, provider: providerNameIn(appLocale, values.provider) } : values);
  /** The one fix block under the error, or null. */
  const fix = failureContext ? connectFix(fixInputFor(failureContext)) : null;
  const fixEventFields = fix
    ? { provider: fix.analyticsProvider, authReason: failureContext?.reason ?? null, phase: failureContext?.phase ?? null }
    : null;

  // connect_fix_shown, once per failure that renders a fix (errorSeq moves on
  // every failure, including a repeat of the same one).
  const fixShownForSeq = useRef(null);
  const fixRow = fix?.row ?? null;
  useEffect(() => {
    if (!fixRow || !fixEventFields || fixShownForSeq.current === errorSeq) return;
    fixShownForSeq.current = errorSeq;
    recordActivationEvent('connect_fix_shown', fixEventFields);
    // fixEventFields is derived from the same failure as fixRow and errorSeq.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixRow, errorSeq]);

  const onFixLinkClick = () => {
    if (fixEventFields) recordActivationEvent('connect_fix_link_clicked', fixEventFields);
  };

  // The progress line moves on while a check runs; see `checkProgressKey`.
  useEffect(() => {
    if (!submitting) return undefined;
    const id = window.setInterval(() => setCheckNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [submitting]);

  /**
   * Pick up a check from a modal that was closed while it ran (checkMemory).
   * A kept failure is shown as if it had just come back; a check still in
   * flight registers this modal to receive its answer. State is written from
   * a timer or the callback, never in the effect body.
   */
  const handleCheckResultRef = useRef(null);
  useEffect(() => {
    if (!restored) return undefined;
    if (restored.kind === 'outcome') {
      checkMemory.outcome = null;
      const id = window.setTimeout(() => handleCheckResultRef.current?.(restored.result, restored.email), 0);
      return () => window.clearTimeout(id);
    }
    const listener = (result, email) => {
      if (checkMemory.listener === listener) checkMemory.listener = null;
      if (!mountedRef.current) return;
      setSubmitting(false);
      setCheckStartedAt(null);
      handleCheckResultRef.current?.(result, email);
    };
    checkMemory.listener = listener;
    return () => {
      if (checkMemory.listener === listener) checkMemory.listener = null;
    };
  }, [restored]);

  // ── The notices, as text ───────────────────────────────────────────────────
  // Computed once, here, rather than inline in the JSX, because each of them is
  // needed twice: once for the span the user reads and once for the announcer
  // that reads it out. Two copies of the same conditional would be two chances
  // for the visible sentence and the spoken one to drift apart.

  /**
   * What the detection found, and whether it changed anything.
   *
   * Two sentences, not one. `prefill` only ever writes into EMPTY host fields
   * (see applyDiscovery), which is the right rule: a host the user typed came
   * out of their provider's own documentation and is better than anything we
   * can derive. But the note said "the server settings below are filled in for
   * you" either way, so someone who filled the host first was told their form
   * had been completed when it had not.
   */
  const hostPrefillNote = (() => {
    if (!isGeneric || !hostPrefill) return null;
    if (hostPrefill.source === 'same_domain') return tr(sameServersHint(hostPrefill), { address: hostPrefill.sameServersAs });
    const filled = discoveryFilledHostsRef.current;
    if (!hostPrefill.label) {
      return tr(filled ? 'connect.hostDetectedNote' : 'connect.hostDetectedNoteKept');
    }
    const key = hostPrefill.source === 'table'
      ? (filled ? 'connect.hostPrefillNote' : 'connect.hostPrefillNoteKept')
      : (filled ? 'connect.hostDetectedProviderNote' : 'connect.hostDetectedProviderNoteKept');
    return tr(key, { provider: providerNameIn(appLocale, hostPrefill.label) });
  })();

  /** The credential this detected provider actually takes, when it takes a special one. */
  const hostPrefillAppPasswordNote =
    isGeneric && hostPrefill?.requiresAppPassword && hostPrefill.label
      // An authorization code is not an app password; "Before you connect" says which.
      && stepZeroSecret(findStepZeroGuide({ email: form.email, host: form.imapHost, detectedProvider: hostPrefill.provider })) !== 'code'
      ? tr('connect.hostPrefillAppPassword', { provider: providerNameIn(appLocale, hostPrefill.label) })
      : null;

  /** "Moved port 993 into the IMAP port field", for whichever field it was. */
  const portMovedNote = portNote
    ? tr('connect.portMovedNote', {
        port: String(portNote.port),
        protocol: portNote.protocol === 'imap' ? 'IMAP' : 'SMTP',
      })
    : null;

  const portRangeNote = portRangeError ? tr('connect.errorPortRange') : null;

  // ── Step 2: credentials submission ─────────────────────────────────────────

  /**
   * `overrides.mode` lets "Connect for reading only" submit as receive-only in
   * the same click, before the mode change has rendered. Called from an
   * onClick it receives the click event, which has no `mode`.
   */
  const handleAppPasswordSubmit = async (overrides) => {
    const submitMode = typeof overrides?.mode === 'string' ? overrides.mode : connectionMode;
    if (fix?.passwordProblem && !form.password && !isMicrosoftConsumerAddress(form.email.trim())) return;
    if (!isReconnect && isMicrosoftConsumerAddress(form.email.trim())) {
      handleUseOutlook();
      return;
    }
    if (wasForAnother(form.email)) return;
    showError(null);

    const email = form.email.trim().toLowerCase();
    // App-password providers issue tokens that never contain whitespace, but
    // they display them in groups and copy-paste readily drags in a stray
    // space, newline or non-breaking space. Those characters travel inside the
    // SASL token and come back as an ordinary credential rejection, so the user
    // is told to fix a password that was already right.
    //
    // The test is what the credential IS, not which form it was typed into. A
    // generic-form mailbox whose address identifies iCloud is being given an
    // Apple app-specific password, displayed in four groups, and stripping the
    // spaces out of it is as right there as on the branded card. A generic
    // mailbox we cannot identify keeps its whitespace: that value is a real
    // account password and a space in it may well be deliberate.
    // The generated tokens of the providers the fix table names (AOL, QQ,
    // Mail.ru, Infomaniak) get the same treatment once the address or host
    // identifies one.
    const generatedToken = isGeneric && GENERATED_TOKEN_PRESETS.has(
      findMailHostPreset({ email: form.email, host: form.imapHost })?.id ?? ''
    );
    const appPassword =
      isGeneric && !activePolicy?.requiresAppPassword && !generatedToken
        ? form.password.trim()
        : normalizeAppPassword(form.password);

    if (!isCompleteAddress(email) || email.indexOf('@') !== email.lastIndexOf('@')) {
      failValidation(tr('connect.errorEmailRequired'), ['email']);
      return;
    }
    if (!appPassword) {
      failValidation(tr('connect.errorPasswordRequired'), ['password']);
      return;
    }

    // Resolve the connect endpoint + body for the selected provider.
    let endpoint;
    let body;
    if (provider === 'fastmail') {
      endpoint = '/api/inboxes/fastmail-app-password';
      body = { email, appPassword };
    } else if (isPreset) {
      endpoint = '/api/inboxes/app-password';
      body = { service: provider, email, appPassword };
      if (provider === 'zoho') {
        body.region = zohoRegion;
        body.zohoAccountType = zohoAccountType;
      }
      if (provider === 'yandex') {
        // Optional login override for Yandex 360 custom-domain accounts. Only
        // sent when non-empty; blank authenticates with the email address.
        const login = yandexLogin.trim();
        if (login) body.loginUsername = login;
        body.yandexAccountType = yandexAccountType;
      }
    } else {
      // Generic IMAP/SMTP. Parse the host fields once more here: blur normally
      // does this, but a user who pastes and immediately clicks Connect (or
      // submits from the password field) never blurs the host, and the port
      // they typed must not be thrown away.
      const imapParsed = normalizeHostField('imap');
      const smtpParsed = normalizeHostField('smtp');
      // Digits that cannot be used as a port were just stripped off a host
      // field. Submitting anyway would connect on the default port, which is
      // not what the user asked for, so stop and say which ports are accepted.
      const withImap = submitMode !== 'smtp';
      const withSmtp = submitMode !== 'imap';
      // A half the connection type leaves out is neither checked nor sent: its
      // fields are hidden, and anything still in them was typed before the
      // user switched type.
      if ((withImap && imapParsed.portRejected) || (withSmtp && smtpParsed.portRejected)) {
        // The offending text is in the HOST box, which is where the digits were
        // typed and where they have just been stripped from, so that is the
        // field the message is about and the field focus goes to.
        failValidation(
          tr('connect.errorPortRange'),
          [withImap && imapParsed.portRejected ? 'imapHost' : null, withSmtp && smtpParsed.portRejected ? 'smtpHost' : null].filter(Boolean)
        );
        return;
      }
      const imapHost = imapParsed.host.toLowerCase();
      const smtpHost = smtpParsed.host.toLowerCase();
      const imapPort = Number(imapParsed.port ?? form.imapPort);
      const smtpPort = Number(smtpParsed.port ?? form.smtpPort);
      if ((withImap && !imapHost) || (withSmtp && !smtpHost)) {
        // "IMAP and SMTP host are required" names two fields, so both are
        // marked; focus goes to the first one that is actually empty rather
        // than always to the IMAP box, which would move the cursor away from
        // the field the user still has to fill. A one-sided connection names
        // only the field it has.
        failValidation(
          tr(withImap && withSmtp ? 'connect.errorHostRequired' : withImap ? 'connect.errorImapHostRequired' : 'connect.errorSmtpHostRequired'),
          [withImap && !imapHost ? 'imapHost' : null, withSmtp && !smtpHost ? 'smtpHost' : null].filter(Boolean)
        );
        return;
      }
      // Microsoft 365 refuses a password over IMAP whatever the port, so
      // there is nothing to check: the notice under the address has the way
      // in. Only the IMAP host decides: SMTP AUTH can still be on for a
      // tenant, so an Office 365 SMTP host next to another IMAP host is sent.
      if (withImap && isMicrosoftMailHost(imapHost)) {
        failValidation(tr('connect.errorMicrosoft365HostShort'), ['imapHost']);
        return;
      }
      if ((withImap && !imapPort) || (withSmtp && !smtpPort)) {
        failValidation(
          tr(withImap && withSmtp ? 'connect.errorPortRequired' : withImap ? 'connect.errorImapPortRequired' : 'connect.errorSmtpPortRequired'),
          [withImap && !imapPort ? 'imapPort' : null, withSmtp && !smtpPort ? 'smtpPort' : null].filter(Boolean)
        );
        return;
      }
      endpoint = '/api/inboxes/imap';
      // Optional: a login username distinct from the email address. Blank means
      // the server authenticates with the email address.
      const username = form.username.trim();
      // A port lifted out of a host field on this very click has not reached
      // `form` yet, so derive the security mode from the port that is actually
      // being submitted. Otherwise a pasted `imap.example.com:143` would be
      // sent with implicit TLS and fail the handshake.
      const imapSecurity = (imapParsed.port !== null ? securityForPort('imap', imapPort) : null) ?? form.imapSecurity;
      const smtpSecurity = (smtpParsed.port !== null ? securityForPort('smtp', smtpPort) : null) ?? form.smtpSecurity;
      body = { email, username, appPassword, mode: submitMode };
      if (!isReconnect && relayMode !== 'auto') body.relayMode = relayMode;
      if (withImap) Object.assign(body, { imapHost, imapPort, imapSecurity });
      if (withSmtp) Object.assign(body, { smtpHost, smtpPort, smtpSecurity });
    }

    // Last gate before the network call, and deliberately last: a missing host
    // or an impossible port is a structural problem with the form, and talking
    // about the password while one of those is outstanding points at the wrong
    // field.
    //
    // A secret that cannot be this provider's app password is worth naming
    // before the request rather than after it. The attempt would fail anyway,
    // but it would fail expensively: the provider counts it as a bad login, and
    // several of them lock the account after a handful. The recorded average is
    // 3.9 failed attempts per affected workspace and the worst case is 24.
    //
    // It speaks once. `shapeWarnedFor` remembers the value it objected to, so a
    // second Connect on the same string goes through and the rule can never be
    // the thing that stops a valid-but-unusual credential from connecting.
    const shape = checkAppPasswordShape(activePolicy, appPassword);
    if (shape.ok === false && shapeWarnedFor.current !== appPassword) {
      shapeWarnedFor.current = appPassword;
      const shapeReason = shape.problem === 'account_password' ? 'account_password_used' : 'app_password_length';
      setAuthReason(shapeReason);
      setShownFailureCode(null); // a client-side warning, no route code
      setFormError(tr(AUTH_REASON_HEADLINE_KEYS[shapeReason], { provider: appPasswordProvider }));
      // The objection is about one field and one value, so say which. Focus is
      // deliberately NOT stolen here: the whole point of this warning is that
      // the user may be right and we may be wrong, and the next act is either
      // pasting the rest of the token or pressing Connect again, neither of
      // which is helped by the caret jumping.
      setInvalidFields(['password']);
      bumpErrorSeq();
      setErrorDetail(tr('connect.appPasswordTryAnyway'));
      // Nothing else is on screen to explain this, and unlike a server
      // rejection the user has not yet been told anything, so the detail leads
      // rather than hiding behind a disclosure.
      setErrorDetailOpen(true);
      return;
    }

    // Kept for the next modal if this one is closed mid-check (checkMemory).
    // Never the password. A reconnect is not kept: it reopens from its row.
    const startedAt = Date.now();
    const snapshot = isReconnect
      ? null
      : {
          provider,
          connectionMode: submitMode,
          relayMode,
          form: { ...form, password: '' },
          zohoRegion,
          zohoAccountType,
          yandexLogin,
          yandexAccountType,
          picked: pickedRef.current,
          discoveredHosts: discoveredHostsRef.current,
          detectedDomain: detectedDomainRef.current,
        };
    if (snapshot) {
      checkMemory.pending = { snapshot, startedAt };
      checkMemory.outcome = null;
    }
    setSubmitting(true);
    setCheckStartedAt(startedAt);
    setCheckNow(startedAt);
    let result;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': appLocale, ...(overrides?.token ? { 'X-Mailbox-Consent': overrides.token } : {}) },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      result = { ok: response.ok, status: response.status, data };
    } catch {
      result = { network: true };
    }
    if (snapshot && checkMemory.pending?.snapshot === snapshot) checkMemory.pending = null;

    if (mountedRef.current) {
      setSubmitting(false);
      setCheckStartedAt(null);
      if (result.data?.error_code === 'mailbox_confirmation_required') {
        if (taskView) setServerLimit({ planName });
        else if (result.data.quote) setCharge({ ...result.data.quote, mode: submitMode });
        else showError(result.data.error);
        return;
      }
      handleCheckResult(result, email);
      return;
    }
    // Closed mid-check, and a new modal is open waiting for this answer.
    if (snapshot && checkMemory.listener) {
      checkMemory.listener(result, email);
      return;
    }
    // Closed and not reopened: the toast (and onConnect) below, and the
    // failure kept for the next open.
    handleCheckResult(result, email);
    if (snapshot && !result.ok) checkMemory.outcome = { snapshot, result, email, at: Date.now() };
  };

  /**
   * Turn one connect answer into what the user sees. Called by the modal that
   * sent it, or by a newer modal that picked the check up (checkMemory).
   */
  const handleCheckResult = (result, email) => {
    try {
      if (result.network) throw new Error('network');
      const data = result.data ?? {};
      const response = { ok: result.ok, status: result.status };

      if (!response.ok) {
        // A plan cap is not a credential problem. Rendering `data.error` here
        // would show the route's unlocalised English fallback, and the repeat
        // hint below would then tell the user to recheck their app password —
        // advice that cannot fix a refusal that never reached their mail
        // server. Switch to the upgrade panel instead, which is localised and
        // carries the offer. Only the numbers come from the response; the
        // sentences come from the message catalogue.
        if (data.error_code === 'inbox_limit_reached') {
          // Nothing below this point may touch state if the modal has gone:
          // the whole branch renders a panel that is no longer on screen.
          if (!mountedRef.current) {
            toast({ message: tr('app.inboxLimitReached', { plan: planName }), variant: 'warning' });
            return;
          }
          setLastFailure({ code: null, count: 0 });
          showError(null);
          setServerLimit({
            planName: typeof data.plan_name === 'string' ? data.plan_name : planName,
            inboxCount: typeof data.current_count === 'number' ? data.current_count : null,
            maxInboxes: typeof data.max_inboxes === 'number' ? data.max_inboxes : null,
            upgradeUrl: typeof data.upgrade_url === 'string' ? data.upgrade_url : '/pricing',
          });
          return;
        }
        // The status decides when the body carried no code; see failureCode.
        const code = failureCode(response.status, data);
        if (!isReconnect) rememberMailbox(email, resumeReasonFor({ code, reason: data.auth_reason }));
        const count = lastFailure.code === code ? lastFailure.count + 1 : 1;

        // One sentence leads. The route's own paragraph is real diagnostic
        // detail, so it is kept, but folded into "What to check" underneath
        // together with the second-attempt advice.
        // A rejected login now says WHICH rejection it was. The routes classify
        // it (lib/email/auth-failure.ts) and send a reason; an older route, or
        // a reason this build does not know, falls back to the generic
        // credential headline exactly as before.
        const reason =
          code === 'auth_failed' && AUTH_REASON_HEADLINE_KEYS[data.auth_reason]
            ? data.auth_reason
            : null;
        // The certificate names another server: say that, not "security mode".
        const weakDh = code === 'tls_dh_key_too_small';
        const certHost = !weakDh && typeof data.cert_host === 'string' ? data.cert_host : null;
        const needsCode = (reason === 'app_password_required' || reason === 'password_rejected') && passwordKind === 'code'
          || (reason === 'app_password_required' && Boolean(stepZero?.steps.includes(NETEASE_COMPANY_CODE)));
        const headline = needsCode
          ? tr('connect.errorAuthCode', { provider: stepZeroName })
          : reason
          ? tr(AUTH_REASON_HEADLINE_KEYS[reason], { provider: appPasswordProvider })
          : certHost
            ? tr('connect.errorCertNameShort')
            : tr(ERROR_HEADLINE_KEYS[code] ?? 'connect.errorConnectionFailed');
        const details = [];
        // The route's own sentence is English-only (it is the validator's
        // message, not a catalogue key). When we have a classified reason the
        // disclosure already carries a localised sentence that says more, so
        // the untranslated one is dropped rather than stacked on top of it.
        if (!reason && !certHost && !weakDh && typeof data.error === 'string' && data.error.trim()) details.push(data.error.trim());
        if (count >= 2 && !weakDh && !certHost) details.push(tr('connect.errorRepeatHint'));
        const detail = details.length > 0 ? details.join(' ') : null;

        // The modal is gone: the person closed it while this was in flight and
        // was told the answer would arrive as a notification. Deliver it, and
        // touch no state. Without this the failure path wrote into an unmounted
        // component and the user got nothing at all.
        if (!mountedRef.current) {
          toast({
            message: tr('connect.toastVerifyFailed', { email, reason: detail ? `${headline} ${detail}` : headline }),
            variant: 'error',
          });
          return;
        }

        setLastFailure({ code, count });
        setAuthReason(reason);
        const context = {
          code,
          reason: typeof data.auth_reason === 'string' ? data.auth_reason : null,
          phase: typeof data.phase === 'string' ? data.phase : null,
          host: typeof data.host === 'string' ? data.host : null,
          relayFailed: data.relay_failed === true,
          imapOk: data.imap_ok === true,
          certHost,
        };
        setFailureContext(context);
        // The row the panel will show, decided here as well so the password
        // field is cleared only when the password is the thing to replace.
        const nextFix = connectFix(fixInputFor(context));
        setSessionExpired(code === SESSION_EXPIRED_CODE);
        setShownFailureCode(code);
        setFormError(headline);
        // A rejected credential is about the password box; a login name the
        // server did not recognise is about the username box. Every other code
        // here is about the mailbox or the network rather than about a field on
        // this form, and marking one of them invalid would point at something
        // the user cannot fix by editing it.
        setInvalidFields(
          reason === 'login_username_required'
            ? ['username']
            : reason === 'provider_refused_signin'
              // The provider refused the sign-in, not the password. Marking the
              // password box invalid would ask for an edit that cannot help.
              ? []
              : code === 'auth_failed'
                ? ['password']
                : []
        );
        bumpErrorSeq();
        setErrorDetail(detail);
        // Open on a classified credential failure: that is the case where the
        // next step and the link to the generator are the whole point, and
        // leaving them one click away is what left people retyping.
        //
        // And open whenever there is no classified reason but the route did
        // send a sentence. That covers every refusal decided before the mail
        // server was reached: a viewer's role, an expired session, a port the
        // guard will not dial. All of them arrived as a generic headline with
        // the one sentence that explains them folded behind a disclosure that
        // stayed shut, which is how "Workspace viewers cannot connect an inbox"
        // became "Connection failed. Please try again."
        setErrorDetailOpen(Boolean(reason) || Boolean(detail));

        // A transport failure is fixed by a port (already on screen) or by a
        // security mode (not), so open the section holding the second one.
        if (isGeneric && TRANSPORT_ERROR_CODES.has(code) && !certHost) setAdvancedOpen(true);
        // A rejected password whose advice is "clear the Username field" has to
        // have that field on screen, and it lives in the same section.
        if (reason === 'password_rejected' && isGeneric && form.username.trim()) setAdvancedOpen(true);

        // A login name the server did not recognise is fixed in a different
        // field, and that field lives inside a collapsed section. Open it,
        // rather than selecting a password that may be perfectly good.
        if (reason === 'login_username_required' && isGeneric) {
          setAdvancedOpen(true);
          // The field does not exist yet: the panel holding it is only in the
          // DOM while it is open, and it is being opened by this very update.
          // A tick later it is mounted and can take focus. A timeout rather
          // than a frame, for the reason spelled out on `announce`.
          window.setTimeout(() => {
            if (!mountedRef.current) return;
            fieldRefs.current.username?.focus();
          }, 0);
          return;
        }

        // Otherwise: a rejected credential is almost always replaced wholesale
        // rather than edited, so hand the field back ready to overwrite. Only
        // for auth failures: stealing focus when the fix is a host or a port
        // would move the user away from the field they need.
        if (nextFix?.passwordProblem) {
          // The fix row says the password is the problem (an account password
          // where an app password belongs, or a plain rejection): clear only
          // that field and put the cursor in it, ready for the new one. Every
          // other field keeps what was typed, so "Test again" re-sends it.
          setForm(f => ({ ...f, password: '' }));
          shapeWarnedFor.current = null;
          if (passwordRef.current) passwordRef.current.focus();
        } else if (code === 'auth_failed' && reason !== 'provider_refused_signin' && passwordRef.current) {
          // Arm the one-shot select first: taking focus fires the focus
          // handler, which spends the flag, so the contents are selected
          // exactly once per rejection and never on an ordinary click-back.
          selectPasswordOnFocus.current = true;
          passwordRef.current.focus();
          passwordRef.current.select();
        }
        return;
      }

      // Success: notify the parent so it can update its optimistic inbox list.
      // Match the shape a page refresh renders from the DB, otherwise the row
      // visibly changes on reload. The list surfaces the brand for branded IMAP
      // (gmail/icloud/yahoo/zoho/yandex) and Fastmail, and 'imap' for the
      // generic connector; the label falls back to the address local-part when
      // there's no display name.
      const optimisticProvider = provider === 'generic' ? 'imap' : provider;
      const optimisticLabel = email.split('@')[0] || email;
      /**
       * The transport the mailbox is actually connected on.
       *
       * All three connect routes autodetect: they try what was asked for, then
       * the standard alternatives, and they persist WHAT WORKED rather than
       * what was submitted. They have always said so in the response, with a
       * comment on the generic one explaining that it exists "so the dashboard
       * can say so rather than silently disagreeing with the form the user is
       * still looking at", and the dashboard never read it. Someone who
       * submitted 993 implicit TLS and was connected on 143 STARTTLS closed a
       * form still showing 993 and was told only that it worked.
       *
       * Only forwarded when the route says something was changed. On the
       * ordinary path the numbers are the ones the user submitted, and reciting
       * them back is noise on top of a success.
       */
      // The server name we saved, when the route replaced the typed one with
      // the name on the server's certificate.
      const savedHost = data?.host_adjusted === true
        ? (typeof data.imap_host === 'string' ? data.imap_host : typeof data.smtp_host === 'string' ? data.smtp_host : null)
        : null;
      const transport =
        data?.transport_adjusted === true
          ? {
              imapPort: data.imap_port,
              imapSecurity: data.imap_security,
              smtpPort: data.smtp_port,
              smtpSecurity: data.smtp_security,
            }
          : null;
      /**
       * How this mailbox was connected, for the `inbox_connected` event.
       *
       * The parent used to hard-code 'app_password' for every row that came out
       * of this modal, which is wrong for the generic IMAP connector, and the
       * generic connector is the largest bucket on the card. The modal is the
       * only place that knows which door was used, so it says.
       *
       * OAuth never arrives here: those providers navigate to a server route
       * and the event is recorded on the way back in App.jsx.
       */
      const connectionMethod = isGeneric ? 'imap' : 'app_password';
      // Called whether or not this modal is still mounted. The parent owns the
      // inbox list and the success toast, and it is still on screen either way:
      // a connection that succeeded after the user walked away is still a
      // connection, and the row has to appear.
      // A first inbox ends on "Now connect your AI app" rather than a bare
      // list, so the modal stays open (keepOpen) and moves to step 3. Only
      // when it is still on screen: a check that lands after the modal closed
      // behaves as before.
      const keepOpen = Boolean(showNextStepAfterConnect) && mountedRef.current;
      checkMemory.outcome = null;
      if (!isReconnect) clearConnectResume(connectIntentStorage());
      onConnect({
        provider: optimisticProvider,
        address: email,
        label: optimisticLabel,
        connectionMethod,
        transport,
        savedHost,
        keepOpen,
        connectedElsewhere: data?.connected_elsewhere === true,
      });
      if (keepOpen) {
        showError(null);
        setStep(3);
        if (!doneClient) {
          fetch('/api/onboarding', { headers: { Accept: 'application/json' } })
            .then(res => (res.ok ? res.json() : null))
            .then(row => {
              if (mountedRef.current && typeof row?.onboarding_client === 'string') setDoneClient(row.onboarding_client);
            })
            .catch(() => { /* the screen works without a named client */ });
        }
      }
    } catch {
      // A dropped connection or an aborted request. Same rule as above: say so
      // where the user can see it, wherever that now is.
      if (mountedRef.current) {
        showError(tr('connect.errorNetwork'));
      } else {
        toast({
          message: tr('connect.toastVerifyFailed', { email, reason: tr('connect.errorNetwork') }),
          variant: 'error',
        });
      }
    }
  };

  useEffect(() => {
    handleCheckResultRef.current = handleCheckResult;
  });

  /**
   * What the progress line says while a check runs.
   *
   * The browser cannot see which half the server is on, so this follows the
   * order the routes check in (login, then sending) on a clock: an IMAP login
   * answers in a few seconds when it answers at all, so after six seconds the
   * check is most likely on the sending half. Past 25 seconds it says the
   * check is slow rather than guessing further. A receive-only connection has
   * no sending step, and a send-only one has no login step of its own here.
   */
  const checkElapsed = submitting && checkStartedAt ? Math.max(0, checkNow - checkStartedAt) : 0;
  const checksLogin = !(isGeneric && connectionMode === 'smtp');
  const checksSending = !(isGeneric && connectionMode === 'imap');
  const checkProgressKey = checkElapsed >= 25000
    ? 'connect.fix.progressSlow'
    : checksSending && (!checksLogin || checkElapsed >= 6000)
      ? 'connect.fix.progressSending'
      : 'connect.fix.progressLogin';

  /** "Use imap.example.com": put the documented servers in, then Test again. */
  const applySuggestedHost = () => {
    const suggestion = fix?.suggestedHost;
    if (!suggestion) return;
    setForm(f => ({
      ...f,
      imapHost: suggestion.imapHost,
      imapPort: suggestion.imapPort,
      imapSecurity: suggestion.imapSecurity,
      smtpHost: suggestion.smtpHost,
      smtpPort: suggestion.smtpPort,
      smtpSecurity: suggestion.smtpSecurity,
    }));
  };

  /** "Connect for reading only": switch the type and test again in one click. */
  const connectReadOnly = () => {
    setConnectionMode('imap');
    setAdvancedOpen(true);
    handleAppPasswordSubmit({ mode: 'imap' });
  };

  const handleBackToProviders = () => {
    setStep(1);
    showError(null);
  };

  /**
   * A personal Microsoft address (outlook.com, hotmail.*, live.*, msn.com) was
   * typed into a password form. Microsoft switched password sign-in off for
   * those accounts on 2024-09-16, so this form can never connect it; the
   * notice under the address offers the Outlook card instead. Not a block: the
   * form still submits, and the route answers with the same explanation.
   */
  const microsoftAddress = step === 2 && isMicrosoftConsumerAddress(String(form.email ?? '').trim());
  /**
   * Microsoft 365, known before anything is sent: the domain's MX is
   * <tenant>.mail.protection.outlook.com, or a Microsoft host was typed into
   * the server fields. Exchange Online refuses passwords over IMAP and SMTP,
   * so the notice offers Microsoft sign-in, and a typed Microsoft host also
   * stops the submit (the route refuses it too, with microsoft365_use_outlook).
   */
  const currentMxHint =
    step === 2 && isGeneric && !isReconnect && mxHint && mxHint.domain === emailDomain(String(form.email ?? '').trim())
      ? mxHint
      : null;
  const microsoftHostTyped =
    step === 2 && isGeneric && !isReconnect && connectionMode !== 'smtp' && isMicrosoftMailHost(form.imapHost);
  const microsoft365Notice = !microsoftAddress && (microsoftHostTyped || currentMxHint?.kind === 'microsoft365');
  /** Microsoft 365 run by 21Vianet in China: another sign-in than ours, so there is no button to offer. */
  const microsoftChinaNotice = !microsoftAddress && !microsoft365Notice && (currentMxHint?.kind === 'microsoft365_china'
    || (step === 2 && isGeneric && !isReconnect && /(^|\.)partner\.outlook\.cn$/i.test(form.imapHost.trim())));
  /** One line for a gateway or per-account-host MX, or null. */
  const mxHintNote = (() => {
    if (!currentMxHint || currentMxHint.kind === 'microsoft365' || currentMxHint.kind === 'microsoft365_china') return null;
    if (currentMxHint.kind === 'gateway') return tr('connect.mxHint.gateway', { provider: currentMxHint.label });
    const whereKey = ownHostWhereKey(currentMxHint.id);
    return whereKey ? tr(whereKey, { provider: currentMxHint.label }) : null;
  })();
  /**
   * "Before you connect": the switch to turn on and the password that works,
   * for a provider the card, the address, the host or the domain's DNS has
   * named (lib/email/connect-step-zero.ts). Shown above the password field.
   */
  const stepZero = (() => {
    if (step !== 2 || provider === 'outlook' || microsoftChinaNotice) return null;
    const named = findStepZeroGuide({
      card: isGeneric ? null : provider,
      email: form.email,
      host: isGeneric ? form.imapHost : null,
      detectedProvider: isGeneric ? hostPrefill?.provider ?? null : null,
    });
    if (!chinaCard) return named;
    // The card's own steps until there is an address, and after that when
    // nothing has named the provider. An unknown domain is never a free
    // 163.com mailbox, so NetEase then means its business mail.
    const typed = emailDomain(form.email.trim()).includes('.');
    if (chinaCard.k === 'company') return named ?? CHINA_COMPANY_GUIDE;
    if (chinaCard.k === 'netease' && typed) return named ?? CHINA_COMPANY_GUIDE;
    const own = findStepZeroGuide({ card: chinaCard.k === 'qq' ? 'qq' : 'netease-163' });
    return typed ? named ?? own : own;
  })();
  const stepZeroName = stepZero ? providerNameIn(appLocale, stepZero.label) || providerLabel() : '';
  /** What the password field takes, for its label and hint: what the steps above it say. */
  const passwordKind = needsAppPassword ? 'app' : stepZeroSecret(stepZero);
  const handleUseOutlook = () => {
    recordProviderSelected('outlook', entryPoint);
    setSharedAddress(form.email.trim());
    setSelectedCard('outlook');
    showError(null);
  };

  /**
   * True when the credentials step holds something typed here that closing would
   * lose. Not what it opened with (the address from the first screen, the servers
   * found for it, a locked reconnect), nor what the address filled in since.
   */
  const hasUnsavedInput = () => {
    // The form is no longer on screen once the upgrade panel takes over.
    if (step !== 2 || showLimitPanel) return false;
    // A running check counts in its own right: it takes up to about 40 seconds,
    // and somebody who dismisses the dialog by accident would never see the
    // answer that was on its way (see `confirmingCloseDuringCheck` below).
    if (submitting) return true;
    if (provider === 'outlook') return false;
    const typed = (value, ...known) => value.trim() !== '' && !known.includes(value.trim());
    const found = discoveredHostsRef.current;
    return form.password !== ''
      || typed(form.email, openedWith.email)
      || typed(form.username, openedWith.username)
      || typed(form.imapHost, openedWith.imapHost, found?.imapHost)
      || typed(form.smtpHost, openedWith.smtpHost, found?.smtpHost)
      || typed(yandexLogin, openedWith.yandexLogin);
  };

  /**
   * True when the confirmation on screen is guarding a check that is still
   * running, rather than a form that is merely filled in.
   *
   * The two need different words. A filled-in form is losing typed text; an
   * in-flight check is losing an ANSWER, and the answer is not actually lost,
   * because the request outlives this component and reports through the toast
   * that lives above it. Saying so is what makes "Close anyway" a real choice
   * rather than a gamble.
   */
  const confirmingCloseDuringCheck = confirmingClose && submitting;

  /**
   * The one way out of this modal. Every close affordance goes through here:
   * the scrim, the header X and the Escape key all put the same typed
   * credentials at risk, so they all get the same discard confirmation. The X
   * used to call onClose directly, which threw away a filled-in form without
   * asking.
   */
  const requestClose = () => {
    if (hasUnsavedInput()) {
      // Remember whether this confirmation is guarding a running check, so the
      // effect below knows whether its premise can expire.
      confirmOpenedDuringCheck.current = submitting;
      // And remember what asked the question, so that dismissing it puts the
      // user back where they were. Three different controls open this prompt
      // (the header X, the footer's Cancel, the scrim) and all of them left
      // focus stranded on the parent dialog when it went away.
      const opener = document.activeElement;
      confirmOpenerRef.current =
        opener && dialogRef.current?.contains(opener) ? opener : null;
      setConfirmingClose(true);
      return;
    }
    onClose();
  };

  /**
   * Take the "Still checking" confirmation away once the check has answered.
   *
   * Its whole premise is "close now and you will not see the outcome here". A
   * check that lands while it is on screen removes that premise: the answer is
   * on the form directly behind the prompt, and leaving the prompt up would
   * leave the user choosing between waiting for something that has already
   * happened and discarding something they have not been shown. Only ever
   * dismisses a confirmation that was opened DURING a check; one opened over a
   * filled-in form is guarding typed text, which does not expire.
   */
  useEffect(() => {
    if (submitting || !confirmingClose || !confirmOpenedDuringCheck.current) return;
    confirmOpenedDuringCheck.current = false;
    setConfirmingClose(false);
  }, [submitting, confirmingClose]);

  /**
   * Speak the failure, and bring it into view.
   *
   * Both halves are keyed on `errorSeq`, which is bumped by every error we put
   * on screen including a repeat of the one already there. Two identical
   * rejections produce identical text, so without a value that changes each
   * time neither the announcement nor the scroll would happen for the second
   * one. The scroll was the workaround for the announcement not working at all;
   * it stays, because it is what a sighted user needs and the announcer does
   * nothing for them.
   *
   * The inline port refusal has a channel of its own rather than sharing this
   * one. It arrives on BLUR, with whatever alert the last submit left still on
   * screen, so a shared channel would keep announcing the stale sentence and
   * say nothing about the host that was just pasted. Skipped when the two carry
   * the same words, which is what a submit with a rejected port produces: one
   * refusal, said once.
   */
  useEffect(() => {
    announce('error', formError);
    announce('portError', portRangeNote && portRangeNote !== formError ? portRangeNote : '');
    if (!formError) return;
    // Instant, not smooth: a smooth scroll is silently dropped in a background
    // tab and is the wrong call for a message the user is waiting on anyway.
    errorAlertRef.current?.scrollIntoView({ block: 'nearest' });
  }, [formError, portRangeNote, errorSeq]);

  /**
   * Speak the two quiet notices: what the address was recognised as, and a port
   * that was lifted out of a host field.
   *
   * Polite, and on their own channels, because they are not refusals and they
   * coexist with each other and with an error. Both used to be `role="status"`
   * on a span that appears at the same instant as its text, which several
   * screen readers do not announce at all.
   */
  useEffect(() => {
    announce('detect', [hostPrefillNote, hostPrefillAppPasswordNote].filter(Boolean).join(' '));
  }, [hostPrefillNote, hostPrefillAppPasswordNote]);

  useEffect(() => {
    announce('port', portMovedNote);
  }, [portMovedNote]);

  // ── Dialog behaviour: focus, Escape, focus trap ────────────────────────────

  const dialogRef = useRef(null);
  const confirmRef = useRef(null);
  /** The control inside this dialog that opened the discard confirmation. */
  const confirmOpenerRef = useRef(null);

  useEffect(() => {
    // Put focus inside the dialog. A field takes it when there is one to fill
    // in; this is for the steps without one, where it would otherwise still be
    // on the page behind and Escape would never reach the handler below.
    const node = dialogRef.current;
    if (node && !node.contains(document.activeElement)) node.focus();
  }, [step]);

  // The cursor may start in the last field of a long form. Reading starts at the top.
  useLayoutEffect(() => {
    const body = dialogRef.current?.querySelector('.modal-body');
    if (body) body.scrollTop = 0;
  }, [step]);

  /**
   * Move focus into the discard confirmation when it opens, and back out to
   * whatever opened it when it closes.
   *
   * The move IN was already here: without it the Tab trap would be guarding a
   * dialog that focus is not actually inside. The move OUT was not, so
   * dismissing the prompt left focus on a button that had just been removed
   * from the document, which browsers reset to `body`. From there the trap has
   * nothing to trap and the next Tab lands in the dashboard behind the modal.
   *
   * The restore runs from an effect rather than from the click handler because
   * the parent dialog is `inert` while the prompt is up: focusing a control
   * inside an inert subtree does nothing. By the time an effect runs, React has
   * committed the removal of the attribute.
   */
  useEffect(() => {
    if (confirmingClose) {
      const first = confirmRef.current?.querySelector('button');
      if (first) first.focus();
      return;
    }
    const opener = confirmOpenerRef.current;
    confirmOpenerRef.current = null;
    // Only back to something still in the document: the form behind the prompt
    // can have changed shape while it was up (a check that answered, Advanced
    // settings opened by the failure it answered with).
    if (opener && document.contains(opener) && typeof opener.focus === 'function') {
      opener.focus();
    }
  }, [confirmingClose]);

  /**
   * Escape closes (through the same discard guard), and Tab is confined to the
   * dialog. Without the trap a keyboard user tabs straight out of the modal
   * into the dashboard behind it, which is still fully interactive.
   *
   * The confirmation, when open, is the dialog that owns the keyboard: Escape
   * dismisses it back to the form rather than closing everything.
   */
  const handleDialogKeyDown = event => {
    if (isKey(event, 'Escape')) {
      event.stopPropagation();
      if (confirmingClose) {
        setConfirmingClose(false);
      } else {
        requestClose();
      }
      return;
    }
    if (event.key !== 'Tab') return;
    const container = confirmingClose ? confirmRef.current : dialogRef.current;
    if (!container) return;
    const items = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR))
      .filter(el => el.offsetParent !== null || el === document.activeElement);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    // Backwards off the first stop wraps to the last. So does backwards from
    // the dialog container itself, which is where focus sits on open: without
    // this, one Shift+Tab on the provider step left the modal entirely.
    if (event.shiftKey && (active === first || !items.includes(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !container.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  // ── Blocks of the credentials form, placed differently on a reconnect ──

  // A refusal about a locked field opens Server settings, so the field it
  // names (and focuses) is on screen.
  const reconnectDetailsVisible = reconnectDetailsOpen ||
    ['email', 'username', 'imapHost', 'imapPort', 'smtpHost', 'smtpPort'].some(isInvalid);
  // The "why" line says the saved credential stopped working only when it did
  // (the Inboxes page's needsReconnect rule). Reconnect is also offered on a
  // healthy inbox, from its detail panel, to update the credential.
  const reconnectFailing = isReconnect && (
    reconnect.status === 'error' ||
    inboxHealth({ provider: reconnect.provider, status: reconnect.status, last_error: reconnect.lastError }) === 'reconnect_required'
  );
  const reconnectLogoKind = PROVIDERS.find(p => p.k === provider)?.logoKind ?? 'imap';
  const reconnectServers = isReconnect
    ? [connectionMode !== 'smtp' ? form.imapHost : null, connectionMode !== 'imap' ? form.smtpHost : null]
        .filter(Boolean)
        .filter((host, i, all) => all.indexOf(host) === i)
        .join(' · ')
    : '';

  // A personal Microsoft address on a password form: Microsoft no longer
  // accepts one. Under the address field, or under the reconnect card.
  const microsoftAddressNotice = (
        <div
          id="cm-email-microsoft"
          style={{
            marginTop: 6,
            padding: '10px 12px',
            background: 'var(--amber-100)',
            border: '1px solid rgba(240,165,62,0.3)',
            borderRadius: 8,
            fontFamily: 'var(--font-sans)',
            fontSize: 12.5,
            lineHeight: 1.5,
            color: 'var(--amber-700)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 8,
          }}
        >
          <span>{tr('connect.microsoftAddressNotice')}</span>
          {!isReconnect && (
            <Btn variant="secondary" size="sm" onClick={handleUseOutlook}>
              {tr('connect.microsoftAddressAction')}
            </Btn>
          )}
        </div>
  );

  /** A provider that can sign in on its own page has that first and its app password after. */
  const signInFirst = !showLimitPanel && step === 2 && !isReconnect && (
    (provider === 'zoho' && zohoOauthAllowed)
    || (provider === 'fastmail' && fastmailOauthAllowed)
    || (provider === 'yahoo' && yahooOAuthEnabled()));

  /** The line under the title, or null where the step already says it. */
  const subtitle = (() => {
    if (showLimitPanel) {
      return typeof limitInboxCount === 'number' && typeof limitMaxInboxes === 'number'
        ? tr('connect.subLimitReached', { plan: limitPlanName, count: limitInboxCount, max: limitMaxInboxes })
        : tr('connect.subLimitReachedNoCount', { plan: limitPlanName });
    }
    if (step === 3) {
      return CLIENT_NAMES[doneClient]
        ? tr('connect.fix.done.bodyClient', { client: CLIENT_NAMES[doneClient] })
        : tr('connect.fix.done.body');
    }
    if (step === 1) return inboxes.length > 0 ? null : tr('connect.start.sub');
    if (isReconnect) {
      return tr(reconnectFailing
        ? (needsAppPassword ? 'connect.reconnectWhyAppPassword' : 'connect.reconnectWhyPassword')
        : (needsAppPassword ? 'connect.reconnectUpdateAppPassword' : 'connect.reconnectUpdatePassword'));
    }
    if (chinaCard) return tr(chinaCard.shortKey);
    if (isMailboxOrg) return tr('connect.short.mailboxOrg');
    if (isGeneric) return hostPrefill ? null : tr('connect.subGenericForm');
    // "Needs an app password" would contradict the sign-in button right below it.
    if (signInFirst) return provider === 'zoho' ? tr('connect.start.zohoImapFirst') : null;
    return tr(SHORT_HINT_KEYS[provider] ?? 'connect.short.generic');
  })();
  /** The generic form by the provider's name, once the address has given it one. */
  const stepTwoName = isGeneric && !isMailboxOrg && !chinaCard && hostPrefill?.label
    ? providerNameIn(appLocale, hostPrefill.label)
    : providerLabel();

  const firstScreen = !showLimitPanel && step === 1;
  // The dialog is on screen already when a new attempt begins in it.
  const entrance = settled ? { animation: 'none' } : undefined;

  // Where the cursor starts on step 2: whatever is still missing. Nowhere when the
  // provider's own sign-in comes first, or on a phone with steps to read, which its
  // keyboard would cover. An address typed here can put new fields around itself,
  // and they must leave the cursor alone.
  const firstEmpty = isReconnect ? 'password'
    : signInFirst ? null
    : !form.email.trim() ? 'email'
    : !hasMouse() || form.email !== openedWith.email ? null
    : isGeneric && connectionMode !== 'smtp' && !form.imapHost.trim() ? 'imapHost' : 'password';

  const identityFields = (
    <>
              {provider === 'zoho' && (
                <div className="field">
                  <label htmlFor="cm-zoho-account-type">{tr('connect.zohoAccountTypeLabel')}</label>
                  {/* Locked on reconnect, like every other field that decides
                      which mailbox this is. Account type and region together
                      ARE the hostname (zohoHosts in imap-presets), so leaving
                      them editable made them the two identity fields a
                      reconnect could silently change: the form came up as
                      personal/global whatever the row said, and on success the
                      connect route's upsert writes imap_host from them. The
                      values above are read back out of the stored host, so what
                      is locked here is what the inbox actually uses. */}
                  <select
                    id="cm-zoho-account-type"
                    className="input"
                    value={zohoAccountType}
                    onChange={e => setZohoAccountType(e.target.value)}
                    disabled={isReconnect}
                    aria-describedby="cm-zoho-account-type-hint"
                  >
                    {ZOHO_ACCOUNT_TYPES.map(t => (
                      <option key={t.value} value={t.value}>{tr(t.labelKey)}</option>
                    ))}
                  </select>
                  <span id="cm-zoho-account-type-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                    {tr('connect.zohoAccountTypeHint')}
                  </span>
                </div>
              )}

              {provider === 'zoho' && (
                <div className="field">
                  <label htmlFor="cm-zoho-region">{tr('connect.zohoRegionLabel')}</label>
                  {/* Locked on reconnect for the same reason as the account
                      type above: the pair decides the host. */}
                  <select
                    id="cm-zoho-region"
                    className="input"
                    value={zohoRegion}
                    onChange={e => setZohoRegion(e.target.value)}
                    disabled={isReconnect}
                    aria-describedby="cm-zoho-region-hint"
                  >
                    {ZOHO_REGIONS.map(r => (
                      <option key={r.value} value={r.value}>{r.label}</option>
                    ))}
                  </select>
                  <span id="cm-zoho-region-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                    {tr('connect.zohoRegionHint')}
                  </span>
                </div>
              )}

              <div className="field">
                <label htmlFor="cm-email">{tr('connect.emailLabel')}</label>
                <input
                  id="cm-email"
                  ref={bindField('email')}
                  className="input"
                  type="email"
                  placeholder="you@example.com"
                  // The form carries `noValidate`, so `required` is here for
                  // what it TELLS rather than for what it blocks: a screen
                  // reader announces the field as required, and the modal's own
                  // sentence stays the only refusal the user ever sees.
                  required
                  aria-required="true"
                  aria-invalid={isInvalid('email') || undefined}
                  aria-describedby={describedBy(
                    microsoftAddress ? 'cm-email-microsoft' : null,
                    microsoft365Notice || microsoftChinaNotice ? 'cm-email-microsoft365' : null,
                    mxHintNote ? 'cm-email-mx-hint' : null,
                    hostPrefillNote ? 'cm-email-detected' : null,
                    hostPrefillAppPasswordNote ? 'cm-email-credential' : null,
                    isInvalid('email') ? 'cm-form-error' : null
                  )}
                  value={form.email}
                  onChange={e => {
                    const email = e.target.value;
                    // While typing, web.de may still become web.design. Let blur,
                    // submit or the idle timer decide. Pasted addresses settle now.
                    const typing = email.length === form.email.length + 1 && email.startsWith(form.email);
                    if (!typing && detectFromAddress(email)) followAddress(email);
                    setForm(prev => ({ ...prev, email }));
                  }}
                  // On blur rather than on change: reacting mid-typing would
                  // match a half-typed domain and fill the server fields with
                  // someone else's provider.
                  // Blur runs it as well as the debounce below, because a
                  // user who types fast and tabs immediately should not have to
                  // wait out a timer that the tab just made pointless.
                  onBlur={e => settleAddress(e.target.value)}
                  // The mailbox being connected, not an account on this site.
                  // See NOT_A_LOGIN_FIELD: `autoComplete="email"` here, beside a
                  // current-password field, is what asked the browser to offer
                  // the saved mcpemails.com login.
                  name="mcpe-mailbox-address"
                  {...NOT_A_LOGIN_FIELD}
                  // Reconnect: the address is the row's identity — never change it,
                  // and lock it so the browser can't autofill another saved login.
                  readOnly={isReconnect}
                  aria-readonly={isReconnect || undefined}
                  autoFocus={firstEmpty === 'email'}
                />
                {/* Where the settings on screen came from. Naming the provider
                    is the part that matters: it is the difference between "the
                    form filled itself in" and "we found Migadu on your domain",
                    and only the second one tells the user whether to trust it.
                    A DNS answer we cannot attribute to a provider we know says
                    so plainly rather than inventing a name for it. */}
                {/* No `role="status"` any more. It was on a span that appears
                    at the same moment as its text, which is the arrangement
                    screen readers announce least reliably; the persistent
                    announcer at the top of the dialog does the speaking, and
                    this is now plain text with an id the field points at. */}
                {hostPrefillNote && (
                  <span id="cm-email-detected" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--brand)' }}>
                    {hostPrefillNote}
                  </span>
                )}
                {hostPrefillAppPasswordNote && (
                  <span id="cm-email-credential" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                    {hostPrefillAppPasswordNote}
                  </span>
                )}
                {/* A personal Microsoft address on a password form. Shown
                    while typing, before anything is submitted, because the
                    answer does not depend on the password: Microsoft no
                    longer accepts one for these accounts. Custom domains are
                    never matched (lib/email-providers/microsoft-accounts.ts). */}
                {!isReconnect && microsoftAddress && microsoftAddressNotice}
                {/* Microsoft 365 on a custom domain (its MX), or a Microsoft
                    host typed into the server fields. Same notice style as
                    the personal-account one above, same way out. */}
                {(microsoft365Notice || microsoftChinaNotice) && (
                  <div
                    id="cm-email-microsoft365"
                    data-testid={microsoftChinaNotice ? 'cm-microsoft365-china-notice' : 'cm-microsoft365-notice'}
                    style={{
                      marginTop: 6,
                      padding: '10px 12px',
                      background: 'var(--amber-100)',
                      border: '1px solid rgba(240,165,62,0.3)',
                      borderRadius: 8,
                      fontFamily: 'var(--font-sans)',
                      fontSize: 12.5,
                      lineHeight: 1.5,
                      color: 'var(--amber-700)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 8,
                    }}
                  >
                    <span>{tr(microsoftChinaNotice ? 'connect.microsoft365ChinaNotice' : 'connect.microsoft365Notice')}</span>
                    {!microsoftChinaNotice && (
                      <Btn variant="secondary" size="sm" onClick={handleUseOutlook}>
                        {tr('connect.microsoftAddressAction')}
                      </Btn>
                    )}
                  </div>
                )}
                {/* A security gateway or a per-account host: we cannot fill
                    the server in, so say who can. One muted line. */}
                {mxHintNote && (
                  <span id="cm-email-mx-hint" data-testid="cm-mx-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                    {mxHintNote}
                  </span>
                )}
              </div>

              {provider === 'yandex' && (
                <>
                <div className="field">
                  <label htmlFor="cm-yandex-account-type">{tr('connect.yandexAccountTypeLabel')}</label>
                  <select id="cm-yandex-account-type" className="input" value={yandexAccountType} onChange={e => setYandexAccountType(e.target.value)} disabled={isReconnect} aria-describedby="cm-yandex-account-type-hint">
                    <option value="personal">{tr('connect.yandexPersonal')}</option>
                    <option value="business">{tr('connect.yandexBusiness')}</option>
                  </select>
                  <span id="cm-yandex-account-type-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                    {tr('connect.yandexAccountTypeHint')}
                  </span>
                </div>
                <div className="field">
                  <label htmlFor="cm-yandex-login">{tr('connect.yandexLoginLabel')}</label>
                  <input
                    id="cm-yandex-login"
                    className="input"
                    type="text"
                    placeholder={tr('connect.yandexLoginPlaceholder')}
                    value={yandexLogin}
                    onChange={e => setYandexLogin(e.target.value)}
                    // Yandex 360's own login, not an account here.
                    name="mcpe-yandex-login"
                    {...NOT_A_LOGIN_FIELD}
                    readOnly={isReconnect}
                    aria-readonly={isReconnect || undefined}
                    aria-describedby="cm-yandex-login-hint"
                  />
                  <span id="cm-yandex-login-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                    {tr('connect.yandexLoginHint')}
                  </span>
                </div>
                </>
              )}

              {/* Host and port, one row per protocol.
                  The ports used to live inside Advanced settings, on the
                  reasoning that 99% of mailboxes never change them. That is
                  true of CHANGING them and false of SEEING them: a port is
                  half of "where does this connect to", it is the field a
                  provider's setup page names in the same breath as the host,
                  and hiding it meant a user copying documented settings had to
                  discover a disclosure to finish the job. Both halves of one
                  answer now sit on one line, and the port column is sized for
                  the five digits it can ever hold rather than taking a full
                  row of its own.

                  What stayed behind the disclosure is the part that really is
                  rare: the security modes and the separate login username. */}
              {isGeneric && (
                <>
                  {connectionMode !== 'smtp' && (
                    <>
                      <div className="host-port-row">
                        <div className="field host-field">
                          <label htmlFor="cm-imap-host">{tr('connect.imapHostLabel')}</label>
                          <input
                            id="cm-imap-host"
                            ref={bindField('imapHost')}
                            className="input"
                            type="text"
                            // See NOT_A_LOGIN_FIELD. The SMTP host is the text box
                            // directly above the password, which is where a password
                            // manager looks for "the username" of this site's login,
                            // and it was once submitted holding mcpemails.com.
                            {...NOT_A_LOGIN_FIELD}
                            name="mcpe-imap-server"
                            placeholder="imap.example.com"
                            required
                            aria-required="true"
                            aria-invalid={isInvalid('imapHost') || undefined}
                            // The paste hint and the two notices below belong to
                            // this pair of controls but render outside the field
                            // (see the comment on the hint), so the association has
                            // to be made by id: without it, tabbing here announced
                            // "IMAP host, edit text" and nothing else.
                            aria-describedby={describedBy(
                              'cm-host-paste-hint',
                              portRangeError === 'imap' ? 'cm-imap-port-error' : null,
                              isInvalid('imapHost') ? 'cm-form-error' : null
                            )}
                            value={form.imapHost}
                            onChange={e => { setPortNote(null); setPortRangeError(null); setForm(prev => ({ ...prev, imapHost: e.target.value })); }}
                            onBlur={() => normalizeHostField('imap')}
                            readOnly={isReconnect}
                            aria-readonly={isReconnect || undefined}
                            autoFocus={firstEmpty === 'imapHost'}
                          />
                        </div>
                        <div className="field port-field">
                          <label htmlFor="cm-imap-port">{tr('connect.imapPortLabel')}</label>
                          <PortSelect
                            id="cm-imap-port"
                            inputRef={bindField('imapPort')}
                            protocol="imap"
                            value={form.imapPort}
                            onChange={value => setPort('imap', value)}
                            disabled={isReconnect}
                            invalid={isInvalid('imapPort')}
                            describedBy={describedBy(
                              portNote?.protocol === 'imap' ? 'cm-imap-port-note' : null,
                              isInvalid('imapPort') ? 'cm-form-error' : null
                            )}
                          />
                        </div>
                      </div>
                      {/* The hints belong to the row, not to the host box: with the
                          port beside it, a hint nested inside the host field would
                          be indented under a column rather than under the pair it
                          describes. */}
                      {/* Read out with the host fields, not printed: pasting
                          host:port still works, it just does not need a line of
                          its own on screen. */}
                      <span id="cm-host-paste-hint" style={SR_ONLY}>
                        {tr('connect.hostPasteHint')}
                      </span>
                      {/* Neither of these carries a live role any longer: both were
                          spans that arrive with their own text, which is the case
                          that does not announce. The dialog's persistent announcers
                          say them; the ids are what tie them to the controls. */}
                      {portNote?.protocol === 'imap' && (
                        <span id="cm-imap-port-note" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--brand)', marginTop: -6 }}>
                          {portMovedNote}
                        </span>
                      )}
                      {portRangeError === 'imap' && (
                        <span id="cm-imap-port-error" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--red-700)', marginTop: -6 }}>
                          {portRangeNote}
                        </span>
                      )}
                    </>
                  )}

                  {connectionMode !== 'imap' && (
                    <>
                      <div className="host-port-row">
                        <div className="field host-field">
                          <label htmlFor="cm-smtp-host">{tr('connect.smtpHostLabel')}</label>
                          <input
                            id="cm-smtp-host"
                            ref={bindField('smtpHost')}
                            className="input"
                            type="text"
                            // See NOT_A_LOGIN_FIELD. The SMTP host is the text box
                            // directly above the password, which is where a password
                            // manager looks for "the username" of this site's login,
                            // and it was once submitted holding mcpemails.com.
                            {...NOT_A_LOGIN_FIELD}
                            name="mcpe-smtp-server"
                            placeholder="smtp.example.com"
                            required
                            aria-required="true"
                            aria-invalid={isInvalid('smtpHost') || undefined}
                            aria-describedby={describedBy(
                              'cm-host-paste-hint',
                              portRangeError === 'smtp' ? 'cm-smtp-port-error' : null,
                              isInvalid('smtpHost') ? 'cm-form-error' : null
                            )}
                            value={form.smtpHost}
                            onChange={e => { setPortNote(null); setPortRangeError(null); setForm(prev => ({ ...prev, smtpHost: e.target.value })); }}
                            onBlur={() => normalizeHostField('smtp')}
                            readOnly={isReconnect}
                            aria-readonly={isReconnect || undefined}
                          />
                        </div>
                        <div className="field port-field">
                          <label htmlFor="cm-smtp-port">{tr('connect.smtpPortLabel')}</label>
                          <PortSelect
                            id="cm-smtp-port"
                            inputRef={bindField('smtpPort')}
                            protocol="smtp"
                            value={form.smtpPort}
                            onChange={value => setPort('smtp', value)}
                            disabled={isReconnect}
                            invalid={isInvalid('smtpPort')}
                            describedBy={describedBy(
                              portNote?.protocol === 'smtp' ? 'cm-smtp-port-note' : null,
                              isInvalid('smtpPort') ? 'cm-form-error' : null
                            )}
                          />
                        </div>
                      </div>
                      {portNote?.protocol === 'smtp' && (
                        <span id="cm-smtp-port-note" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--brand)', marginTop: -6 }}>
                          {portMovedNote}
                        </span>
                      )}
                      {portRangeError === 'smtp' && (
                        <span id="cm-smtp-port-error" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--red-700)', marginTop: -6 }}>
                          {portRangeNote}
                        </span>
                      )}
                    </>
                  )}
                </>
              )}
    </>
  );

  const advancedSection = (
    <>
              {/* ── Advanced settings (generic IMAP only) ──────────────────
                  What is left in here after the ports moved up to the host
                  rows: the connection type, the two transport security modes
                  and the optional login username.

                  Closed by default, but opened automatically whenever it holds
                  a value that differs from the default, and whenever a failure
                  comes back that is fixed by one of the controls inside it.
                  Nothing that is about to be submitted is ever hidden. */}
              {isGeneric && (
                <div style={{ borderTop: '1px solid var(--border-1)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen(open => !open)}
                    aria-expanded={advancedOpen}
                    // No aria-controls: the panel is only in the DOM while it
                    // is open, so the id it pointed at was absent exactly when
                    // the attribute mattered, and a reference to nothing is
                    // worse than no reference. Keeping the panel mounted and
                    // hidden instead would put two transport selects and a
                    // login-name box into the form for every mailbox that never
                    // needs them, which is the thing the disclosure exists to
                    // avoid. aria-expanded on the button is the part that
                    // carries the state.
                    className="plain-focus"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      cursor: 'pointer',
                      fontFamily: 'var(--font-sans)',
                      fontSize: 12.5,
                      fontWeight: 500,
                      color: 'var(--fg-2)',
                      width: 'fit-content',
                    }}
                  >
                    <span style={{
                      display: 'inline-flex',
                      transform: advancedOpen ? 'rotate(90deg)' : 'none',
                      transition: 'transform 120ms ease',
                    }}>
                      <Icon name="chevron" size={12} />
                    </span>
                    {tr('connect.advancedToggle')}
                  </button>

                  {advancedOpen && (
                    <div id="cm-advanced" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <span style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)', lineHeight: 1.5 }}>
                        {tr('connect.advancedHint')}
                      </span>

                      {/* Connection type. Most mailboxes are both, and the form
                          opens that way, which is why the choice lives in here
                          and not on the form itself. A receive-only mailbox has
                          no SMTP server to give and a send-only one (a
                          transactional sender, a relay account) has no IMAP
                          server; choosing one hides the other half's host row
                          above, so nobody is asked for a server they do not have. */}
                      <div className="field">
                        <label htmlFor="cm-connection-mode">{tr('connect.connectionModeLabel')}</label>
                        <select
                          id="cm-connection-mode"
                          className="input"
                          value={connectionMode}
                          onChange={e => { setPortNote(null); setPortRangeError(null); setConnectionMode(e.target.value); }}
                          disabled={isReconnect}
                          aria-describedby="cm-connection-mode-hint"
                        >
                          <option value="both">{tr('connect.connectionModeBoth')}</option>
                          <option value="imap">{tr('connect.connectionModeImap')}</option>
                          <option value="smtp">{tr('connect.connectionModeSmtp')}</option>
                        </select>
                        <span id="cm-connection-mode-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                          {tr(connectionMode === 'imap' ? 'connect.connectionModeImapHint' : connectionMode === 'smtp' ? 'connect.connectionModeSmtpHint' : 'connect.connectionModeBothHint')}
                        </span>
                      </div>

                      {/* Connection route (MCPE-19): for a mail host that only
                          accepts allowlisted addresses, or a mailbox that must
                          never go through the relay. */}
                      <div className="field">
                        <label htmlFor="cm-relay-mode">{tr('connect.relayMode.label')}</label>
                        <select
                          id="cm-relay-mode"
                          className="input"
                          value={relayMode}
                          onChange={e => setRelayMode(e.target.value)}
                          disabled={isReconnect}
                          aria-describedby="cm-relay-mode-hint"
                        >
                          <option value="auto">{tr('connect.relayMode.auto')}</option>
                          <option value="direct">{tr('connect.relayMode.direct')}</option>
                          <option value="relay">{tr('connect.relayMode.relay')}</option>
                        </select>
                        <span id="cm-relay-mode-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                          {tr(`connect.relayMode.${relayMode}Hint`)}{' '}
                          <a href={CONNECTION_ADDRESSES_PATH} target="_blank" rel="noopener noreferrer" data-relay-mode-link>
                            {tr('connect.fix.link.connectionAddresses')}
                          </a>
                        </span>
                      </div>

                      <div className="field">
                        <label htmlFor="cm-username">{tr('connect.usernameLabel')}</label>
                        <input
                          id="cm-username"
                          ref={bindField('username')}
                          className="input"
                          type="text"
                          placeholder={tr('connect.usernamePlaceholder')}
                          aria-invalid={isInvalid('username') || undefined}
                          aria-describedby={describedBy(
                            'cm-username-hint',
                            isInvalid('username') ? 'cm-form-error' : null
                          )}
                          value={form.username}
                          onChange={e => setForm(prev => ({ ...prev, username: e.target.value }))}
                          // The SASL login the MAIL server issued. Named
                          // `username` with autoComplete="username" it was the
                          // third of the three fields that made this look like a
                          // sign-in form, and it is the field the wrong-mailbox
                          // incident was traced to.
                          name="mcpe-mailbox-login"
                          {...NOT_A_LOGIN_FIELD}
                          // Locked on reconnect: this was the root cause of the
                          // wrong-mailbox bug — a blank username field autofilled with
                          // another account's saved login. Identity stays fixed.
                          readOnly={isReconnect}
                          aria-readonly={isReconnect || undefined}
                        />
                        <span id="cm-username-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                          {tr('connect.usernameHint')}
                        </span>
                      </div>

                      {/* One control each, but still one fieldset each. The
                          two security selects used to sit at opposite ends of
                          the form with nothing saying which half either
                          governed, and losing the legends when the ports moved
                          out to the host rows would put that ambiguity back. */}
                      {connectionMode !== 'smtp' && (
                        <fieldset style={{ border: '1px solid var(--border-1)', borderRadius: 8, padding: 12, margin: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
                          <legend style={{ fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 600, color: 'var(--fg-2)', padding: '0 6px' }}>
                            {tr('connect.imapSectionLabel')}
                          </legend>
                          <div className="field">
                            <label htmlFor="cm-imap-security">{tr('connect.imapSecurityLabel')}</label>
                            <select id="cm-imap-security" className="input" value={form.imapSecurity} onChange={e => setSecurity('imap', e.target.value)} disabled={isReconnect} aria-describedby="cm-imap-security-hint">
                              <option value="tls">{tr('connect.securityTls')}</option>
                              <option value="starttls">{tr('connect.securityStarttls')}</option>
                            </select>
                            <span id="cm-imap-security-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                              {tr('connect.securityPortNote')}
                            </span>
                          </div>
                        </fieldset>
                      )}

                      {connectionMode !== 'imap' && (
                        <fieldset style={{ border: '1px solid var(--border-1)', borderRadius: 8, padding: 12, margin: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
                          <legend style={{ fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 600, color: 'var(--fg-2)', padding: '0 6px' }}>
                            {tr('connect.smtpSectionLabel')}
                          </legend>
                          <div className="field">
                            <label htmlFor="cm-smtp-security">{tr('connect.smtpSecurityLabel')}</label>
                            <select id="cm-smtp-security" className="input" value={form.smtpSecurity} onChange={e => setSecurity('smtp', e.target.value)} disabled={isReconnect} aria-describedby="cm-smtp-security-hint">
                              <option value="tls">{tr('connect.securityTls')}</option>
                              <option value="starttls">{tr('connect.securityStarttls')}</option>
                            </select>
                            <span id="cm-smtp-security-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                              {tr('connect.securityPortNote')}
                            </span>
                          </div>
                        </fieldset>
                      )}
                    </div>
                  )}
                </div>
              )}
    </>
  );

  // The server may discover a cap after the provider form was opened.
  if (taskView && showLimitPanel) return (
    <div className="scrim" onKeyDown={handleDialogKeyDown}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="cm-title" ref={dialogRef} tabIndex={-1}>
        <div className="modal-body" id="cm-title">{tr('connect.subLimitReachedNoCount', { plan: limitPlanName })}</div>
        <div className="modal-foot"><Btn onClick={onClose}>{tr('connect.close')}</Btn></div>
      </div>
    </div>
  );
  return (
    <div className="scrim" onClick={requestClose} onKeyDown={handleDialogKeyDown} style={entrance}>
      <div
        className="modal"
        ref={dialogRef}
        onClick={e => e.stopPropagation()}
        // The two-plan cap offer gets a wider dialog: at 468px each card was
        // ~200px, so pitches ran five lines and the buy buttons wrapped.
        style={{ width: showLimitPanel && upgradeCopy.dual ? 600 : 468, ...entrance }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cm-title"
        // Which control opened this modal (closed list). Read by the UI tests
        // and by anyone inspecting a session; it changes nothing on screen.
        data-connect-entry={parseConnectEntryPoint(entryPoint) ?? undefined}
        // Focus target on open, so the dialog is announced and Escape works
        // from a step that focuses no field of its own.
        tabIndex={-1}
        /**
         * Out of reach entirely while the discard confirmation is up.
         *
         * Two `aria-modal="true"` dialogs were live at once. `aria-modal` is a
         * claim, not a mechanism: it asks assistive technology to ignore
         * everything outside the dialog, and with a nested dialog rendered
         * INSIDE this one "outside" does not include this one. The Tab trap
         * already redirected the keyboard, but a screen reader's virtual
         * cursor is not the keyboard, and it could still read and operate the
         * form the prompt is asking whether to discard.
         *
         * `inert` is the mechanism: it removes the subtree from the
         * accessibility tree and from hit-testing together, which is what
         * `aria-hidden` alone would not do. React 19 passes it through as a
         * real attribute (verified in the rendered DOM), so no fallback is
         * needed here.
         */
        inert={confirmingClose}
      >
        {/* The three announcers. Mounted for the life of the dialog and empty
            most of it; see SR_ONLY for why they cannot be the visible spans.

            Inside the dialog, so `aria-modal` above does not put them out of
            reach, which means they are inert along with everything else while
            the discard prompt is up. The one notice that can land in that
            window is a check answering, and that answer also takes the prompt
            away; `announce` writes on the following frame, by which time React
            has removed the attribute. */}
        <div aria-live="polite" aria-atomic="true" style={SR_ONLY}>{live.detect}</div>
        <div aria-live="polite" aria-atomic="true" style={SR_ONLY}>{live.port}</div>
        <div aria-live="assertive" aria-atomic="true" style={SR_ONLY}>{live.portError}</div>
        <div aria-live="assertive" aria-atomic="true" style={SR_ONLY}>{live.error}</div>

        {/* Header */}
        <div className="modal-h">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h2 id="cm-title" style={{ margin: 0 }}>
                {showLimitPanel
                  ? tr('connect.titleLimitReached')
                  : isReconnect
                    ? tr('connect.titleReconnectProvider', { provider: providerLabel() })
                    : step === 3
                      ? tr('connect.fix.done.title')
                      : step === 2
                      ? tr('connect.titleConnectProvider', { provider: stepTwoName })
                      : tr(inboxes.length > 0 ? 'connect.start.titleMore' : 'connect.titleConnectInbox')}
              </h2>
              {subtitle && <div className="sub" style={{ marginTop: 4 }}>{subtitle}</div>}
            </div>
            <button
              type="button"
              // Same guard as the scrim and Escape: this discards exactly the
              // same typed credentials, so it cannot be the one way out that
              // skips the confirmation.
              onClick={requestClose}
              aria-label={tr('connect.close')}
              className="plain-focus"
              /**
               * A 44x44 target around a 16px icon, with the growth taken back
               * out again in margin.
               *
               * It was `padding: 4` around that icon: a 24px square, which is
               * a comfortable click with a mouse and a coin toss with a thumb.
               * 44px is the documented minimum and this is the control that
               * throws away a half-filled credential form, so a mis-hit is not
               * a cheap mistake either way it goes.
               *
               * The negative margin is what makes this invisible. The border
               * box grows by 20px in each direction and the margin pulls 10px
               * back off every side, so the button occupies exactly the 24x24
               * it did before in the header's flex row and the X does not move
               * by a pixel. Only the hit area changed.
               */
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--fg-3)',
                padding: 14,
                margin: -10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                lineHeight: 1,
              }}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        {/* Step 1 has its own body and footer. */}
        {firstScreen && (
          <ConnectStart
            tr={tr}
            locale={appLocale}
            account={account}
            workspace={workspace}
            inboxes={inboxes}
            address={form.email}
            another={another}
            leadTiles={appLocale === 'zh' ? CHINA_CARDS : []}
            onStart={handleStart}
            onCancel={onClose}
          />
        )}

        {/* Body */}
        {!firstScreen && <div className="modal-body">

          {/* ─── Plan limit: upgrade prompt ────────────────────────────────── */}
          {showLimitPanel && (
            <div className="limit-offer" style={{ display: 'flex', flexDirection: 'column', gap: upgradeCopy.dual ? 18 : 16 }}>
              {/* Icon + copy. The dual panel drops the icon: the header above
                  already says what happened, and the two cards need the room. */}
              {(!airDashboard || !upgradeCopy.dual) && (
                <div className="limit-intro" style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 10,
                  padding: upgradeCopy.dual ? '4px 0 0' : '8px 0 4px',
                  textAlign: 'center',
                }}>
                  {!airDashboard && !upgradeCopy.dual && <div style={{
                    width: 48,
                    height: 48,
                    borderRadius: 12,
                    background: 'var(--brand-soft)',
                    border: '1px solid rgba(37,71,229,0.18)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    <Icon name="zap" size={22} color="var(--brand)" />
                  </div>}
                  <div style={upgradeCopy.dual ? { maxWidth: 460 } : undefined}>
                    <div style={{
                      fontFamily: 'var(--font-sans)',
                      fontSize: upgradeCopy.dual ? 16 : 15,
                      fontWeight: 600,
                      color: 'var(--fg-1)',
                      marginBottom: upgradeCopy.dual ? 6 : 4,
                    }}>
                      {tr(upgradeCopy.titleKey)}
                    </div>
                    {/* Business terms include minimum seats and overage rates. */}
                    {(!airDashboard || upgradeCopy.plan === 'pro') && <div style={{
                      fontFamily: 'var(--font-sans)',
                      fontSize: 13,
                      color: 'var(--fg-3)',
                      lineHeight: 1.5,
                    }}>
                      {inCurrency(tr(capCopy.bodyKey))}
                    </div>}
                    {!upgradeCopy.dual && (
                      <ProPriceAppNotice plans={[upgradeCopy.plan]} style={{ marginTop: 6 }} />
                    )}
                    <FounderPriceNote founder={capCopy.founder} />
                  </div>
                </div>
              )}

              {/* TWO PLANS, SIDE BY SIDE: a business-shaped workspace at the
                  Free cap. Pro first, badged and with the filled button (it is
                  what an operator with a company's mailboxes needs, and a
                  company with info@, sales@ and invoices@ is at Personal's
                  ceiling on day one); Personal beside it with an outlined
                  button, still one click away. inboxCapOffer decides which is
                  `recommended`. Each card carries its own buy button, so the
                  footer below drops its single CTA in this mode.

                  The interval control sits ABOVE the cards because it governs
                  both of them. It still starts on Monthly and still renders
                  nothing when either plan has no yearly price.

                  `flex: 1 1 190px` is the whole responsive story: two cards
                  fit the 432px modal body, and at a phone's ~300px they stack
                  one per row with nothing clipped. */}
              {upgradeCopy.dual && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <SharedIntervalChoice
                      annualOffers={upgradeCopy.offers.map(o => annualByPlan[o.plan])}
                      value={upgradeInterval}
                      onChange={setUpgradeInterval}
                    />
                  </div>
                  <div
                    data-cap-offer="dual"
                    style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'stretch' }}
                  >
                    {upgradeCopy.offers.map(o => {
                      const planAnnual = annualByPlan[o.plan];
                      return (
                        <div
                          key={o.plan}
                          style={{
                            flex: '1 1 220px',
                            minWidth: 0,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 10,
                            // 1px less padding on the 2px-bordered card keeps
                            // both cards' contents on the same lines.
                            padding: o.recommended ? 17 : 18,
                            background: 'var(--bg-surface)',
                            border: o.recommended ? '2px solid var(--brand)' : '1px solid var(--border-1)',
                            borderRadius: 12,
                            boxShadow: o.recommended ? '0 4px 14px rgba(37,71,229,0.10)' : 'none',
                          }}
                          data-cap-offer-recommended={o.recommended ? 'true' : undefined}
                        >
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 6,
                            fontFamily: 'var(--font-sans)',
                            fontSize: 14,
                            fontWeight: 600,
                            color: 'var(--fg-1)',
                          }}>
                            {planDisplayName(o.plan)}
                            {o.recommended && (
                              <span style={{
                                padding: '1px 7px',
                                borderRadius: 999,
                                background: 'var(--brand-soft)',
                                color: 'var(--brand)',
                                fontSize: 11,
                                fontWeight: 600,
                                lineHeight: 1.6,
                              }}>
                                {tr('connect.recommendedBadge')}
                              </span>
                            )}
                          </div>
                          {!airDashboard && <div style={{
                            fontFamily: 'var(--font-sans)',
                            fontSize: 13,
                            color: 'var(--fg-3)',
                            lineHeight: 1.5,
                            marginBottom: 2,
                          }}>
                            {inCurrency(tr(o.pitchKey))}
                          </div>}
                          {dualFeatures.byPlan[o.plan].slice(0, airDashboard ? 1 : undefined).map(fKey => (
                            <div key={fKey} style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: 6,
                              fontFamily: 'var(--font-sans)',
                              fontSize: 12.5,
                              color: 'var(--fg-2)',
                              lineHeight: 1.4,
                            }}>
                              <span style={{ flexShrink: 0, paddingTop: 2 }}>
                                <Icon name="check" size={12} color="var(--mint-600)" />
                              </span>
                              {inCurrency(tr(fKey))}
                            </div>
                          ))}
                          {/* `marginTop: auto` pins the button to the bottom
                              of the card, so the two buy buttons line up even
                              when one pitch wraps to more lines than the
                              other. */}
                          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
                            <ProPriceAppNotice plans={[o.plan]} />
                            {/* What the annual button actually charges, said
                                before the click, per plan. */}
                            {upgradeInterval === 'year' && planAnnual?.firstYear && (
                              <SeasonalOfferNote offer={planAnnual.firstYear} size="sm" />
                            )}
                            {upgradeInterval === 'year' && planAnnual && !planAnnual.firstYear && (
                              <div style={{
                                fontFamily: 'var(--font-sans)',
                                fontSize: 11.5,
                                color: 'var(--fg-3)',
                                lineHeight: 1.4,
                              }}>
                                {inCurrency(tr('connect.intervalAnnualNote', {
                                  price: formatPriceCents(planAnnual.yearlyPriceCents),
                                }))}
                              </div>
                            )}
                            <PlanCheckoutLink
                              plan={o.plan}
                              planName={planDisplayName(o.plan)}
                              monthlyLabel={tr(o.ctaKey)}
                              annualOffer={planAnnual}
                              interval={upgradeInterval}
                              variant={o.recommended ? 'primary' : 'secondary'}
                              block
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {/* What both plans include, said once instead of twice.
                      "Cancel any time" is left out when the reassurance line
                      below already says it, so it is not said twice either. */}
                  {!airDashboard && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', justifyContent: 'center', marginBottom: -8 }}>
                    {dualFeatures.shared
                      .filter(fKey => !(limitIsNewPurchase && fKey === 'connect.featureTeam'))
                      .map(fKey => (
                      <div key={fKey} style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontFamily: 'var(--font-sans)',
                        fontSize: 12.5,
                        color: 'var(--fg-3)',
                      }}>
                        <Icon name="check" size={12} color="var(--mint-600)" />
                        {inCurrency(tr(fKey))}
                      </div>
                    ))}
                  </div>}
                </>
              )}

              {/* Feature highlights. The inbox count leads in both variants: it
                  is the thing they were just blocked on, and the rest is
                  supporting detail. */}
              {!airDashboard && !upgradeCopy.dual && upgradeCopy.featureKeys.map(fKey => (
                <div key={fKey} style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontFamily: 'var(--font-sans)',
                  fontSize: 13,
                  color: 'var(--fg-2)',
                }}>
                  <Icon name="check" size={13} color="var(--mint-600)" />
                  {inCurrency(tr(fKey))}
                </div>
              ))}

              {/* The interval choice, under the offer it applies to and above
                  the button that acts on it. Renders nothing at all when the
                  plan has no yearly price to sell. The dual panel has its own,
                  above its cards. */}
              {!upgradeCopy.dual && (
                <UpgradeIntervalChoice
                  offer={annual}
                  value={upgradeInterval}
                  onChange={setUpgradeInterval}
                />
              )}

              {airDashboard && (
                <Disclosure
                  open={showPlanFeatures}
                  onToggle={() => setShowPlanFeatures(open => !open)}
                  label={tr('connect.planFeatures')}
                  testId="cm-plan-features"
                >
                  {upgradeCopy.dual && upgradeCopy.offers.map(o => (
                    <div key={o.plan}>
                      <strong>{planDisplayName(o.plan)}</strong>
                      {' '}{dualFeatures.byPlan[o.plan].slice(1).map(key => inCurrency(tr(key))).join(' · ')}
                    </div>
                  ))}
                  {(upgradeCopy.dual ? dualFeatures.shared : upgradeCopy.featureKeys)
                    .filter(key => !(limitIsNewPurchase && key === 'connect.featureTeam'))
                    .map(key => <div key={key}>{inCurrency(tr(key))}</div>)}
                </Disclosure>
              )}

              {/* Said once for the whole panel, just above the footer's buy
                  button (or under the two plan cards). */}
              {limitIsNewPurchase && (
                <CheckoutReassurance
                  locale={appLocale}
                  align={upgradeCopy.dual ? 'center' : 'left'}
                />
              )}
              {limitIsNewPurchase && <InboxCapPassLine workspaceId={workspaceId} />}
            </div>
          )}

          {/* ─── Step 2 for Outlook: Microsoft's sign-in, nothing to type ─────── */}
          {!showLimitPanel && step === 2 && provider === 'outlook' && (
            <div data-testid="cm-outlook-step" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontFamily: 'var(--font-sans)', fontSize: 12.5, lineHeight: 1.5, color: 'var(--fg-2)' }}>
              {/* Back from Microsoft's consent screen with "cancelled". Said
                  plainly, with the retry right here, instead of a toast. */}
              {returnNotice === 'outlook_cancelled' && (
                <div
                  role="status"
                  className="cm-outlook-cancelled"
                  style={{
                    padding: '10px 12px',
                    background: 'var(--bg-sunken)',
                    border: '1px solid var(--border-1)',
                    borderRadius: 8,
                    fontFamily: 'var(--font-sans)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>{tr('connect.fix.outlookCancelled.title')}</span>
                  <span style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--fg-2)' }}>{tr('connect.fix.outlookCancelled.body')}</span>
                  <div>
                    <Btn variant="secondary" size="sm" icon="refresh" onClick={handleOutlook} className="cm-outlook-try-again">
                      {tr('connect.fix.outlookCancelled.tryAgain')}
                    </Btn>
                  </div>
                  {/* Most of these returns are work accounts that met
                      Microsoft's "Need admin approval" screen and backed out:
                      69 of the 79 failed Outlook workspaces in 90 days. No
                      retry helps them; their IT admin approving once does. */}
                  {onAdminConsentLink && (
                    <div data-testid="cm-outlook-admin-followup" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4, paddingTop: 8, borderTop: '1px solid var(--border-1)' }}>
                      <span style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--fg-2)' }}>{tr('connect.fix.outlookCancelled.adminBody')}</span>
                      <div>
                        <Btn variant="secondary" size="sm" onClick={() => onAdminConsentLink(sharedMailbox)} className="cm-outlook-admin-link">
                          {tr('connect.fix.outlookCancelled.adminAction')}
                        </Btn>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <ul className="cm-outlook-consent" style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <li>{tr('connect.fix.outlookConsent.line1')}</li>
                <li>{tr('connect.fix.outlookConsent.line2')}</li>
                <li>{tr('connect.fix.outlookConsent.line3')}</li>
              </ul>
              <div style={{ display: 'grid', gap: 8 }}>
                <label style={{ fontSize: 13, color: 'var(--fg-1)' }}>
                  <input type="checkbox" checked={sharedMailbox} onChange={e => setSharedMailbox(e.target.checked)} />{' '}
                  {tr('connect.sharedMailbox')}
                </label>
                {sharedMailbox && (
                  <>
                    <input ref={sharedInput} className="input" type="email" required autoComplete="off"
                      aria-label={tr('connect.sharedMailbox')} placeholder="team@example.com"
                      value={sharedAddress} onChange={e => setSharedAddress(e.target.value)} />
                    <span>{tr('connect.sharedHint')}</span>
                  </>
                )}
              </div>
              {/* The approval link is offered here as well as in the toast after a
                  refusal, so someone who already knows their tenant needs it can
                  send it before trying. */}
              <p style={{ margin: 0, color: 'var(--fg-3)' }}>
                {tr('connect.hintOutlook')}
                {onAdminConsentLink && (
                  <>
                    {' '}
                    <button type="button" className="connect-link" onClick={() => onAdminConsentLink(sharedMailbox)}>
                      {tr('connect.outlookAdminLink')}
                    </button>
                  </>
                )}
              </p>
            </div>
          )}

          {/* ─── Step 2: a sign-in instead of an app password, where there is one ── */}
          {/* Zoho: sign in with Zoho instead of an app password, once the
              Zoho OAuth client is configured. It still needs IMAP on the
              Zoho side, which Zoho Mail Free does not have, so the one
              line under the button says so. The app password path below
              stays as it was. */}
          {signInFirst && provider === 'zoho' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {/* Zoho's sign-in page must be the one of the person's own
                  data center (an EU account could not use "Sign in with
                  Google" on accounts.zoho.com). Automatic guesses from the
                  country; the domains are what people see in Zoho's URL. */}
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="cm-zoho-oauth-dc">{tr('connect.zohoOauthRegionLabel')}</label>
                <select
                  id="cm-zoho-oauth-dc"
                  className="input"
                  value={zohoOauthDc}
                  onChange={e => setZohoOauthDc(e.target.value)}
                >
                  <option value="">{tr('connect.zohoOauthRegionAuto')}</option>
                  {ZOHO_DATA_CENTERS.map(d => (
                    <option key={d.location} value={d.location}>{d.accounts.replace('https://accounts.', '')}</option>
                  ))}
                </select>
              </div>
              <Btn className="connect-signin" onClick={handleZohoOauth}>
                {tr('connect.connectWithZoho')}
              </Btn>
              <p style={{ margin: 0, fontFamily: 'var(--font-sans)', fontSize: 12, lineHeight: 1.5, color: 'var(--fg-3)' }}>
                {tr('connect.zohoOauthNote')}
              </p>
            </div>
          )}

          {/* Fastmail: sign in with Fastmail instead of an app password,
              once the Fastmail OAuth client is configured. The app
              password form below stays as it was. */}
          {signInFirst && provider === 'fastmail' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Btn className="connect-signin" onClick={handleFastmailOauth}>
                {tr('connect.connectWithFastmail')}
              </Btn>
              <p style={{ margin: 0, fontFamily: 'var(--font-sans)', fontSize: 12, lineHeight: 1.5, color: 'var(--fg-3)' }}>
                {tr('connect.fastmailOauthNote')}
              </p>
            </div>
          )}

          {/* Yahoo: "Sign in with Yahoo" (MCPE-20), OAuth over IMAP for
              accounts that no longer offer app passwords. Hidden until
              Yahoo grants our app the mail scopes and
              NEXT_PUBLIC_YAHOO_OAUTH_ENABLED is on
              (src/lib/auth/yahoo-oauth-flag.mjs); /auth/mail-oauth
              answers 404 on the same check. */}
          {signInFirst && provider === 'yahoo' && (
            <div data-testid="cm-yahoo-oauth" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Btn className="connect-signin" onClick={handleYahooOauth}>
                {tr('connect.yahooOauthButton')}
              </Btn>
            </div>
          )}

          {signInFirst && <div className="connect-or">{tr('connect.start.orAppPassword')}</div>}

          {/* ─── Step 2: Credentials form ───────────────────────────────────── */}
          {!showLimitPanel && step === 2 && provider !== 'outlook' && (
            // A real form, so Enter submits from the email, host and username
            // fields too. It used to work only from the password box, because
            // that box had the only keydown handler. The submit button stays in
            // the footer outside the form and keeps its own onClick, so the
            // existing path is untouched; the hidden submit below is what makes
            // implicit submission fire.
            <form
              onSubmit={e => { e.preventDefault(); if (!submitting) handleAppPasswordSubmit(); }}
              /**
               * The fields carry `required` so that assistive technology
               * announces them as required, and this turns off the browser's
               * own enforcement of it.
               *
               * Without `noValidate` the two ways of submitting this form would
               * disagree: Enter goes through the hidden submit button and would
               * be stopped by a native bubble in the browser's own wording,
               * while the footer's Connect button lives OUTSIDE the form and
               * calls the handler directly, so it would sail past the same
               * check and produce the modal's own message. One refusal, in one
               * place, in the user's own language.
               */
              noValidate
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              {/* Reconnect: which inbox, in one card. The address and servers are
                  the row's identity and are never edited here; the fields that hold
                  them sit under Server settings below the password. */}
              {isReconnect && (
                <div
                  data-testid="cm-reconnect-card"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    background: 'var(--bg-sunken)',
                    border: '1px solid var(--border-1)',
                    borderRadius: 8,
                    fontFamily: 'var(--font-sans)',
                    minWidth: 0,
                  }}
                >
                  <ProviderLogo kind={reconnectLogoKind} size={22} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {form.email}
                    </span>
                    {reconnectServers && (
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {reconnectServers}
                      </span>
                    )}
                  </div>
                </div>
              )}
              {isReconnect && microsoftAddress && microsoftAddressNotice}
              {!isReconnect && identityFields}

              {/* Step zero: what to do on the provider's side before the
                  password will work (lib/email/connect-step-zero.ts). At most
                  three short lines and one link to the provider's own page. */}
              {stepZero && (
                <div
                  data-testid="cm-step-zero"
                  data-guide={stepZero.id}
                  style={{
                    padding: '10px 12px',
                    background: 'var(--bg-sunken)',
                    border: '1px solid var(--border-1)',
                    borderRadius: 8,
                    fontFamily: 'var(--font-sans)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>{tr('connect.step0.title')}</span>
                  <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.5, color: 'var(--fg-2)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {stepZeroLines(stepZero, appLocale).map(line => (
                      <li key={line.key}>{tr(line.key, line.values)}</li>
                    ))}
                  </ol>
                  {stepZero.url && (
                    <a
                      href={stepZero.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="cm-step-zero-link"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--brand)', width: 'fit-content' }}
                    >
                      {tr(stepZero.helpPage ? 'connect.fix.link.providerHelp' : 'connect.step0.openSettings', { provider: stepZeroName })}
                      <Icon name="external" size={12} />
                    </a>
                  )}
                </div>
              )}

              <div className="field">
                <label htmlFor="cm-password">{tr(PASSWORD_LABEL_KEYS[passwordKind] ?? 'connect.passwordLabel')}</label>
                {/* An app password is 16+ characters typed or pasted blind. With
                    no way to read it back, a single wrong character is not
                    correctable, only replaceable, so the field gets a reveal
                    toggle like every other credential box in the product. */}
                <div style={{ position: 'relative', display: 'flex' }}>
                  <input
                    id="cm-password"
                    ref={node => { passwordRef.current = node; fieldRefs.current.password = node; }}
                    className="input"
                    required
                    aria-required="true"
                    aria-invalid={isInvalid('password') || undefined}
                    aria-describedby={describedBy(
                      'cm-password-hint',
                      isInvalid('password') ? 'cm-form-error' : null
                    )}
                    // 48 rather than 40: the reveal button beside it is 44px
                    // wide now, and text running underneath a control is worse
                    // than text that stops short of one.
                    style={{ flex: 1, paddingRight: 48, minWidth: 0 }}
                    type={passwordVisible ? 'text' : 'password'}
                    // The old placeholder was "••••-••••-••••-••••", which asserts a
                    // dashed four-group shape. Only Apple's app-specific password
                    // looks like that; Yahoo's and Yandex's are unbroken strings and
                    // the generic connector takes an ordinary password. Showing a
                    // format that is wrong for most of the form invites users to
                    // retype the credential into that shape.
                    placeholder=""
                    value={form.password}
                    onChange={e => {
                      // Once they are typing a replacement, a later click back
                      // into the field is an edit, not a retry: stop the select.
                      selectPasswordOnFocus.current = false;
                      setForm(prev => ({ ...prev, password: e.target.value }));
                    }}
                    // A password that was REJECTED is replaced, not edited, so
                    // that one case still hands the field back selected and one
                    // keystroke overwrites it. It no longer fires on every focus:
                    // doing that wiped the value of anyone who clicked back in to
                    // correct a character.
                    onFocus={e => {
                      if (!selectPasswordOnFocus.current) return;
                      selectPasswordOnFocus.current = false;
                      e.target.select();
                    }}
                    // The mail provider's credential, never this site's. See
                    // NOT_A_LOGIN_FIELD: `autoComplete="current-password"` on a
                    // same-origin form is precisely the pattern every password
                    // manager treats as a sign-in prompt for mcpemails.com.
                    name="mcpe-mailbox-secret"
                    {...NOT_A_LOGIN_FIELD}
                    autoFocus={firstEmpty === 'password'}
                  />
                  <button
                    type="button"
                    className="plain-focus"
                    onClick={() => setPasswordVisible(v => !v)}
                    aria-label={passwordVisible ? tr('connect.hidePassword') : tr('connect.showPassword')}
                    aria-pressed={passwordVisible}
                    /**
                     * 44x44, centred on the 36px-tall input.
                     *
                     * It was 32x36, and it is the control a person reaches for
                     * precisely because they cannot read what they typed, which
                     * is the moment a missed tap costs the most: the field
                     * holds an unreadable string and there is no way to check
                     * it except this button.
                     *
                     * Absolutely positioned, so growing it moves nothing: the
                     * 4px it now overhangs above and below the input falls into
                     * the `.field` column's own 6px gaps and lands on no other
                     * control. The eye icon stays 15px and stays centred,
                     * because the box is centred on the same line it was.
                     */
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: -4,
                      height: 44,
                      width: 44,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--fg-3)',
                      padding: 0,
                    }}
                  >
                    <Icon name={passwordVisible ? 'eyeoff' : 'eye'} size={15} />
                  </button>
                </div>
                {/* ── Getting the credential ────────────────────────────
                    Task order, not document order. Fetching the app password
                    is step one and happens on the PROVIDER'S site, so it is a
                    button with real weight rather than the 12px text link it
                    used to be, sitting under three paragraphs nobody read.
                    Buttons initiate actions; links navigate. This initiates
                    the action the whole form is blocked on.

                    Everything explanatory moved behind the disclosure below.
                    The old layout printed ~90 words between the password box
                    and the submit button, which is what made this modal read
                    as a wall of text. */}
                {appPasswordUrl && needsAppPassword && !stepZero?.url && (
                  <a
                    href={appPasswordUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                      marginTop: 2,
                      padding: '9px 14px',
                      borderRadius: 8,
                      border: '1px solid var(--border-2)',
                      background: 'var(--bg-surface)',
                      fontFamily: 'var(--font-sans)',
                      fontSize: 13,
                      fontWeight: 600,
                      color: 'var(--fg-1)',
                      textDecoration: 'none',
                      width: 'fit-content',
                    }}
                  >
                    <Icon name="key" size={14} />
                    {tr('connect.openAppPasswordPage', { provider: appPasswordProvider })}
                    <Icon name="external" size={13} />
                  </a>
                )}

                <span id="cm-password-hint" style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                  {tr(PASSWORD_HINT_KEYS[passwordKind] ?? 'connect.passwordHint', {
                    provider: needsAppPassword ? appPasswordProvider : stepZeroName,
                  })}
                </span>

                {/* The per-provider detail (what it is called, where it lives,
                    what one looks like, the Workspace-admin caveat) is still
                    here for the person who needs it, one click away instead of
                    in front of the 95% who do not. */}
                {appPasswordStepsKey && needsAppPassword && (
                  <div>
                    <button
                      type="button"
                      className="plain-focus"
                      onClick={() => setAppPwHelpOpen(v => !v)}
                      aria-expanded={appPwHelpOpen}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        fontFamily: 'var(--font-sans)',
                        fontSize: 12.5,
                        fontWeight: 500,
                        color: 'var(--fg-2)',
                        width: 'fit-content',
                      }}
                    >
                      <span style={{
                        display: 'inline-flex',
                        transform: appPwHelpOpen ? 'rotate(90deg)' : 'none',
                        transition: 'transform 120ms ease',
                      }}>
                        <Icon name="chevron" size={12} />
                      </span>
                      {tr('connect.appPasswordHelpToggle')}
                    </button>
                    {appPwHelpOpen && (
                      <p style={{
                        margin: '8px 0 0',
                        fontFamily: 'var(--font-sans)',
                        fontSize: 12,
                        lineHeight: 1.55,
                        color: 'var(--fg-3)',
                      }}>
                        {tr(appPasswordStepsKey)}
                      </p>
                    )}
                  </div>
                )}
                {yahooKind && (
                  <YahooMissing
                    key={yahooKind}
                    kind={yahooKind}
                    provider={yahooKind === 'aol' ? 'AOL' : 'Yahoo'}
                    onDifferentInbox={isReconnect ? null : onDifferentInbox}
                  />
                )}
              </div>

              {/* Reconnect: the locked identity and server fields, out of the way
                  but one click from view. Opened on its own when a refusal points
                  at one of them, so focus never lands on a hidden control. */}
              {isReconnect && (
                <Disclosure
                  open={reconnectDetailsVisible}
                  onToggle={() => setReconnectDetailsOpen(open => !open)}
                  label={tr('connect.reconnectServerSettings')}
                  testId="cm-reconnect-details"
                  gap={12}
                >
                  {identityFields}
                  {advancedSection}
                </Disclosure>
              )}
              {!isReconnect && advancedSection}

              {/* What is happening, while it happens.
                  The only feedback used to be a disabled button that LOST its
                  icon, for a check that runs up to about 40 seconds (IMAP then
                  SMTP in sequence, PROTOCOL_BUDGET_MS of 20s each; the routes
                  declare maxDuration = 60). The button now spins, and this line
                  says what the spin is for and roughly how long it can last.

                  Deliberately ONE line with no stages and no bar. The browser
                  cannot see which protocol the server is on, how many
                  transports the autodetect loop has tried, or how far through
                  the budget it is; every one of those would be a number made up
                  here. The upper bound is not made up: it is what the route's
                  own budget allows. */}
              {submitting && (
                <div
                  role="status"
                  aria-live="polite"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 12px',
                    background: 'var(--bg-sunken)',
                    border: '1px solid var(--border-1)',
                    borderRadius: 8,
                    fontFamily: 'var(--font-sans)',
                    fontSize: 12.5,
                    lineHeight: 1.5,
                    color: 'var(--fg-2)',
                  }}
                >
                  <span className="cm-check-spinner" aria-hidden="true" />
                  {tr(checkProgressKey)}
                </div>
              )}

              {/* One sentence, then a disclosure. The alert used to open with
                  the route's whole troubleshooting paragraph plus an appended
                  recovery sentence, which is more text than anyone reads at the
                  moment a connection just failed. The detail is still here, and
                  the app-password guidance (the single most common cause of a
                  rejection on every branded provider) is one click away with
                  its generator link. */}
              {formError && (
                <div
                  /**
                   * No `role="alert"`.
                   *
                   * It was on a node that is created together with its text and
                   * whose text then does not change: two identical rejections
                   * in a row rendered the same sentence into the same box and
                   * announced nothing, which is exactly why a scroll fallback
                   * keyed on the failure counter had to be bolted on to tell a
                   * sighted user anything had happened at all.
                   *
                   * The persistent assertive announcer at the top of the dialog
                   * says it instead, and it clears and re-writes so a repeat is
                   * a change. What is left here is the visible message, with an
                   * id that the field the failure is about points at.
                   */
                  ref={errorAlertRef}
                  style={{
                    padding: '10px 12px',
                    background: 'var(--red-100)',
                    border: '1px solid rgba(229,72,77,0.25)',
                    borderRadius: 8,
                    fontFamily: 'var(--font-sans)',
                    fontSize: 13,
                    color: 'var(--red-700)',
                    lineHeight: 1.5,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <span id="cm-form-error">{formError}</span>

                  {/* The one failure whose fix is not in this form. It leads,
                      outside the disclosure, because a link the user has to
                      expand a section to find is a link that does not exist for
                      the person who has just been told their connection
                      failed. */}
                  {sessionExpired && (
                    <a
                      href={signInHref()}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        color: 'var(--red-700)',
                        fontWeight: 600,
                        width: 'fit-content',
                      }}
                    >
                      <Icon name="logout" size={12} />
                      {tr('connect.errorSessionExpiredSignIn')}
                    </a>
                  )}

                  {/* The fix: one block from the fix table
                      (lib/email/auth-failure-help.ts connectFix), chosen by
                      provider, reason, phase and host. The steps, the exact
                      links, and a way to retry in place. */}
                  {fix && (
                    <div className="cm-fix" data-fix-row={fix.row} style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, lineHeight: 1.55 }}>
                      <span style={{ fontWeight: 600 }}>{tr('connect.fix.heading')}</span>
                      {fix.steps.length > 0 && (
                        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {fix.steps.map(line => (
                            <li key={line.key}>{tr(line.key, namedValues(line.values))}</li>
                          ))}
                        </ol>
                      )}
                      {fix.links.map(link => (
                        <a
                          key={link.id}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-fix-link={link.id}
                          onClick={onFixLinkClick}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--red-700)', fontWeight: 600, width: 'fit-content' }}
                        >
                          <Icon name="external" size={12} />
                          {tr(link.labelKey, namedValues(link.values))}
                        </a>
                      ))}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                        {fix.action === 'use_outlook' ? (
                          <Btn variant="secondary" size="sm" onClick={handleUseOutlook}>{tr('connect.fix.useOutlook')}</Btn>
                        ) : (
                          <Btn
                            variant="secondary"
                            size="sm"
                            icon="refresh"
                            busy={submitting}
                            disabled={submitting || (fix.passwordProblem && !form.password)}
                            onClick={() => handleAppPasswordSubmit()}
                            className="cm-fix-test-again"
                          >
                            {tr('connect.fix.testAgain')}
                          </Btn>
                        )}
                        {!isReconnect && fix.passwordProblem && (
                          <Btn variant="ghost" size="sm" disabled={submitting} onClick={onDifferentInbox}>
                            {tr('connect.fix.differentInbox')}
                          </Btn>
                        )}
                        {fix.suggestedHost && (
                          <Btn variant="ghost" size="sm" onClick={applySuggestedHost} className="cm-fix-suggested-host">
                            {tr('connect.fix.useSuggestedHost', { host: fix.suggestedHost.host })}
                          </Btn>
                        )}
                        {fix.offerReceiveOnly && (
                          <Btn variant="ghost" size="sm" disabled={submitting} onClick={connectReadOnly} className="cm-fix-receive-only">
                            {tr('connect.fix.receiveOnly')}
                          </Btn>
                        )}
                      </div>
                    </div>
                  )}

                  {(fix ? Boolean(errorDetail) : (errorDetail || appPasswordUrl || authHelp.lines.length > 0)) && (
                    <>
                      <button
                        type="button"
                        onClick={() => setErrorDetailOpen(open => !open)}
                        aria-expanded={errorDetailOpen}
                        // Same call as the Advanced toggle: the detail block is
                        // conditionally rendered, so aria-controls pointed at an
                        // id that did not exist while the disclosure was shut.
                        className="plain-focus"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          cursor: 'pointer',
                          fontFamily: 'var(--font-sans)',
                          fontSize: 12.5,
                          fontWeight: 500,
                          color: 'var(--red-700)',
                          textDecoration: 'underline',
                          width: 'fit-content',
                        }}
                      >
                        <span style={{
                          display: 'inline-flex',
                          transform: errorDetailOpen ? 'rotate(90deg)' : 'none',
                          transition: 'transform 120ms ease',
                        }}>
                          <Icon name="chevron" size={12} />
                        </span>
                        {tr('connect.errorWhatToCheck')}
                      </button>

                      {errorDetailOpen && (
                        <div id="cm-error-detail" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, lineHeight: 1.55 }}>
                          {/* The one thing to do next, for the specific
                              rejection this was. Ahead of everything else,
                              because in three of the four credential cases the
                              generic provider hint below is not the fix.
                              The provider's "what it is called and where it
                              lives" copy is deliberately NOT repeated here: it
                              is already printed beside the password field, and
                              for a login-name or IMAP-disabled failure it is
                              not the next step at all. */}
                          {/* With a fix block above, it already says all of
                              this; only the route's own sentence is left. */}
                          {!fix && authHelp.lines.map(line => (
                            <span key={line.key}>{tr(line.key, line.values)}</span>
                          ))}
                          {!fix && !isGeneric && !authReason && (
                            <span>{tr(HINT_KEYS[provider] ?? 'connect.hintGeneric')}</span>
                          )}
                          {errorDetail && <span>{errorDetail}</span>}
                          {!fix && appPasswordUrl && (
                            <a
                              href={appPasswordUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                color: 'var(--red-700)',
                                width: 'fit-content',
                              }}
                            >
                              <Icon name="key" size={12} />
                              {tr('connect.openAppPasswordPage', { provider: appPasswordProvider })}
                            </a>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  <a
                    href={supportContactHref(provider, shownFailureCode)}
                    style={{ color: 'var(--red-700)', fontSize: 12.5, width: 'fit-content' }}
                    onClick={(e) => {
                      if (!onContactSupport || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      onContactSupport(e.currentTarget.getAttribute('href'));
                    }}
                  >
                    {tr('connect.errorContactSupport')}
                  </a>
                </div>
              )}

              {/* The form's default button. Hidden because the visible submit
                  lives in the footer, outside the form; without a default
                  button a browser will not submit on Enter from a form with
                  several fields. */}
              <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
            </form>
          )}

          {/* Gmail: Google sign-in, kept and demoted.

              The app password above is the default because OAuth here has
              a hard ceiling: an unverified Google app may only ever be
              granted consent by 100 accounts in its lifetime, the counter
              cannot be reset, and 95 of those were already spent on
              2026-10-26. Since then it is offered only on Pro and Business,
              and hidden for everyone once fewer than 5 slots remain
              (`gmailOauthAllowed`, src/lib/oauth/gmail-oauth-gate.ts).
              Inboxes already connected this way keep working and
              reconnect from the Inboxes page. */}
          {!showLimitPanel && step === 2 && !isReconnect && provider === 'gmail' && gmailOauthAllowed && (
            <div>
              <button
                type="button"
                onClick={() => setGmailOauthOpen(open => !open)}
                aria-expanded={gmailOauthOpen}
                // No aria-controls, for the same reason the Advanced
                // toggle has none: the panel is only in the DOM while it
                // is open, so the id would be absent exactly when the
                // attribute mattered.
                className="plain-focus"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 12.5,
                  fontWeight: 500,
                  color: 'var(--fg-2)',
                  width: 'fit-content',
                }}
              >
                <span style={{
                  display: 'inline-flex',
                  transform: gmailOauthOpen ? 'rotate(90deg)' : 'none',
                  transition: 'transform 120ms ease',
                }}>
                  <Icon name="chevron" size={12} />
                </span>
                {tr('connect.gmailOauthToggle')}
              </button>

              {gmailOauthOpen && (
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <p style={{
                    margin: 0,
                    fontFamily: 'var(--font-sans)',
                    fontSize: 12.5,
                    lineHeight: 1.55,
                    color: 'var(--fg-2)',
                  }}>
                    {tr('connect.gmailOauthBody')}
                  </p>

                  {OAUTH_VERIFICATION_PENDING && (
                    <div
                      role="note"
                      style={{
                        padding: 14,
                        background: 'var(--bg-sunken)',
                        border: '1px solid var(--border-1)',
                        borderRadius: 8,
                        fontFamily: 'var(--font-sans)',
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg-1)', marginBottom: 4 }}>
                        {tr('connect.googleStepsTitle')}
                      </div>
                      <p style={{ margin: '0 0 12px', fontSize: 12.5, lineHeight: 1.55, color: 'var(--fg-2)' }}>
                        {tr('connect.googleStepsIntro')}
                      </p>

                      {/* This asset is the icon registered on our Google OAuth
                          consent screen, so it is the mark the user is about to see
                          on Google's own page. Shown at badge size next to a line
                          saying exactly that: it helps the user confirm they are in
                          the right flow. It is deliberately NOT presented as a
                          screenshot of Google's screen, which is not what it is. */}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        marginBottom: 12,
                        padding: '8px 10px',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-1)',
                        borderRadius: 6,
                      }}>
                        <img
                          src="/google-consent-logo.png"
                          alt=""
                          width={28}
                          height={28}
                          style={{ flexShrink: 0, borderRadius: 4 }}
                        />
                        <span style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--fg-2)' }}>
                          {tr('connect.googleConsentAlt')}
                        </span>
                      </div>

                      <ol style={{
                        margin: 0,
                        paddingLeft: 18,
                        fontSize: 12.5,
                        lineHeight: 1.55,
                        color: 'var(--fg-2)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}>
                        <li>{tr('connect.googleStep1')}</li>
                        <li>{tr('connect.googleStep2')}</li>
                        <li>{tr('connect.googleStep3')}</li>
                      </ol>

                      <p style={{
                        margin: '12px 0 0',
                        paddingTop: 12,
                        borderTop: '1px solid var(--border-1)',
                        fontSize: 12,
                        lineHeight: 1.55,
                        color: 'var(--fg-3)',
                      }}>
                        {tr('connect.googleStepsWhy')}
                      </p>
                      {/* The old copy claimed access expired "roughly every 7 days".
                          It does not. Access tokens last an hour and are renewed by
                          a background job the user never sees; the refresh token
                          behind them is only invalidated if the user revokes it.
                          Production bears this out: the oldest Gmail inbox has been
                          connected and healthy for 82 days, and of 41 Gmail inboxes
                          the only 3 in an error state were explicit revocations.
                          The 7-day figure applies to Google projects left in
                          "Testing" publishing status, which is a different thing
                          from being unverified. */}
                      <p style={{ margin: '8px 0 0', fontSize: 12, lineHeight: 1.55, color: 'var(--fg-3)' }}>
                        {tr('connect.googleStepsDuration')}
                      </p>
                    </div>
                  )}

                  {/* Google's Workspace API policy wants this in the product,
                      immediately before the consent request: what we access,
                      what for, and who receives it. A privacy policy alone
                      does not count, so it stays after verification too. */}
                  <div role="note" data-testid="cm-gmail-data-use" style={{
                    fontFamily: 'var(--font-sans)',
                    fontSize: 12.5,
                    lineHeight: 1.55,
                    color: 'var(--fg-2)',
                  }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg-1)', marginBottom: 4 }}>
                      {tr('connect.gmailOauthDataTitle')}
                    </div>
                    <p style={{ margin: 0 }}>
                      {tr('connect.gmailOauthDataBody')}{' '}
                      <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>
                        {tr('connect.gmailOauthDataPrivacy')}
                      </a>
                    </p>
                  </div>

                  <Btn variant="secondary" onClick={handleGmailOauth}>
                    {tr('connect.connectWithGoogle')}
                  </Btn>
                </div>
              )}
            </div>
          )}

        </div>}

        {/* Footer.
            The wrap used to be an inline style applied ONLY to the paywall
            panel with the annual interval chosen, on the reading that the
            annual CTA's price label was the thing that did not fit. That was
            measured in English. In Norwegian the MONTHLY row needs about 480px
            ("Avbryt" + "Sammenlign alle planer" + "Oppgrader til Personal,
            $5/md"), the modal is about 360px wide at a 375px viewport, .btn and
            both anchors are white-space: nowrap and .modal is overflow: hidden,
            so Cancel was clipped through the left edge of the dialog at the
            product's single revenue moment, with no way back to it.

            It is a class now (.modal-foot-limit, plus an unconditional wrap
            under 480px for every modal footer) and it is unconditional: with
            justify-content flex-end a row that fits still renders on one line,
            so wrapping costs the wide case nothing. */}
        {!firstScreen && <div className={'modal-foot' + (showLimitPanel ? ' modal-foot-limit' : '')}>
          {/* Plan limit reached: go straight to Stripe Checkout, at the
              interval chosen in the panel above and monthly until someone
              chooses otherwise. /api/stripe/checkout/start creates the session
              server side and redirects to Stripe, so this is one click from
              blocked to card form with no dashboard render in between. It must
              stay a plain anchor: a next/link prefetch would open checkout
              sessions for people who never clicked.

              Personal, not Pro: the cap this panel answers is the Free plan's
              single inbox, and the cheapest plan that clears it is Personal at
              $5. Sending someone to Pro to add a second mailbox prices the
              upgrade well above the problem. Anyone who genuinely needs
              unlimited mailboxes finds Pro through "Compare all plans", which
              stays as the secondary link.

              That is the CONSUMER case. A workspace that already holds a
              mailbox on a company domain is shown Personal and Pro side by
              side in the body instead (see inboxCapOffer), because for that
              buyer "Compare all plans" was the only road to the plan they
              needed and most of them never took it.

              Only a capped account ever sees this panel, and the grandfathered
              cohort has no cap, so nobody who already holds unlimited inboxes
              can be routed at Personal from here. */}
          {showLimitPanel && (
            <>
              {/* Onboarding Flow B: "Continue on Free" as visible as the buy
                  button (same size, outlined), where the click would start a
                  new purchase. Everyone else keeps the ghost Cancel. */}
              {continueOnFree && limitIsNewPurchase ? (
                <Btn variant="secondary" className="continue-on-free" onClick={onClose}>{tConvert('planSummary.continueFree')}</Btn>
              ) : (
                <Btn variant="ghost" onClick={onClose}>{tr('connect.cancel')}</Btn>
              )}
              {/* Locale-aware Link, unlike the checkout CTA below, and the
                  same treatment the identical link on the Inboxes page already
                  had: /pricing is an ordinary page with no side effects, so
                  prefetching it is free and a Norwegian buyer belongs on
                  /nb/pricing rather than the English page. The plain-anchor
                  rule applies only to the checkout href underneath, where a
                  prefetch would open Stripe sessions for people who never
                  clicked. */}
              <Link
                href={limitUpgradeUrl}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  height: 34,
                  padding: '0 10px',
                  color: 'var(--fg-2)',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 13,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {tr('connect.comparePlans')}
              </Link>
              {/* One plan, one buy button, here in the footer as it has always
                  been. With two plans on offer each card in the body carries
                  its own button, and a third one down here would have to pick
                  a favourite between them. */}
              {!upgradeCopy.dual && (
                <PlanCheckoutLink
                  plan={upgradeCopy.plan}
                  planName={planDisplayName(upgradeCopy.plan)}
                  monthlyLabel={
                    capCopy.founder
                      ? tr(capCopy.ctaKey, { price: formatAmountCents(capCopy.founder.monthlyCents) })
                      : tr(upgradeCopy.ctaKey)
                  }
                  annualOffer={annual}
                  interval={upgradeInterval}
                >
                  <Icon name="zap" size={13} color="#fff" />
                </PlanCheckoutLink>
              )}
            </>
          )}

          {/* Connected: the next step is the AI app, not a bare list. */}
          {!showLimitPanel && step === 3 && (
            <>
              <Btn variant="ghost" onClick={onClose}>{tr('connect.fix.done.later')}</Btn>
              <Btn
                variant="primary"
                icon="zap"
                className="cm-done-open-guide"
                onClick={() => {
                  if (onOpenClientGuide) onOpenClientGuide(CLIENT_NAMES[doneClient] || doneClient === 'curl' ? doneClient : null);
                  else onClose();
                }}
              >
                {tr('connect.fix.done.openGuide')}
              </Btn>
            </>
          )}

          {/* Normal flow: credentials */}
          {!showLimitPanel && step === 2 && (
            <>
              {/* Reconnect mode has no provider-selection step to return to, so the
                  secondary action cancels instead of going "back".

                  Both go through `requestClose`, never `onClose`: this button
                  discards exactly the same typed credentials as the X, the
                  scrim and Escape, and it was the one way out that skipped the
                  confirmation. While a check is running there is no "back" to
                  go to without abandoning it, so the label says Cancel and the
                  guard explains what closing costs. */}
              <Btn
                variant="ghost"
                onClick={submitting || isReconnect ? requestClose : handleBackToProviders}
              >
                {submitting || isReconnect ? tr('connect.cancel') : tr('connect.back')}
              </Btn>
              {provider === 'outlook' ? (
                <Btn variant="primary" icon="shield" onClick={handleOutlook}>{tr('connect.connectWithMicrosoft')}</Btn>
              ) : (
                <Btn
                  variant={signInFirst ? 'secondary' : 'primary'}
                  icon="shield"
                  busy={submitting}
                  disabled={Boolean(fix?.passwordProblem && !form.password)}
                  onClick={handleAppPasswordSubmit}
                >
                  {submitting ? tr('connect.verifying') : isReconnect ? tr('connect.reconnectAction') : tr('connect.connectInbox')}
                </Btn>
              )}
            </>
          )}
        </div>}

      </div>

      {charge && <MailboxChargeDialog quote={charge} onCancel={() => setCharge(null)}
        onApprove={() => { setCharge(null); handleAppPasswordSubmit(charge); }} />}

      {/* Discard confirmation — shown when an outside click would otherwise
          wipe entered credentials. Its own scrim stops propagation so the
          backdrop click doesn't re-trigger the parent close guard. */}
      {confirmingClose && (
        <div
          className="scrim"
          onClick={e => { e.stopPropagation(); setConfirmingClose(false); }}
        >
          <div
            className="modal"
            ref={confirmRef}
            onClick={e => e.stopPropagation()}
            style={{ width: 380 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="cm-discard-title"
          >
            <div className="modal-h">
              <h2 id="cm-discard-title" style={{ margin: 0 }}>
                {confirmingCloseDuringCheck ? tr('connect.discardTitleVerifying') : tr('connect.discardTitle')}
              </h2>
              <div className="sub" style={{ marginTop: 4 }}>
                {confirmingCloseDuringCheck ? tr('connect.discardBodyVerifying') : tr('connect.discardBody')}
              </div>
            </div>
            <div className="modal-foot">
              <Btn variant="secondary" onClick={() => setConfirmingClose(false)}>
                {confirmingCloseDuringCheck ? tr('connect.keepWaiting') : tr('connect.keepEditing')}
              </Btn>
              {/* Discarding closes the whole modal, so there is nothing behind
                  the prompt to hand focus back to. Clearing the opener stops
                  the restore effect from reaching for a control that is about
                  to be unmounted; the modal's own unmount cleanup returns focus
                  to whatever opened IT. */}
              <Btn variant="danger" onClick={() => { confirmOpenerRef.current = null; setConfirmingClose(false); onClose(); }}>
                {confirmingCloseDuringCheck ? tr('connect.closeAnyway') : tr('connect.discardConfirm')}
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
