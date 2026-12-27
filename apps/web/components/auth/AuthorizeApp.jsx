'use client';

import DirectorySetup from './DirectorySetup';
import { choiceFor, choicesFor, modeFor } from '../../src/lib/approvals/sending-rule.mjs';
import { useState, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { MIcon } from '../MarketingPrimitives';
import { Icon, Btn, ProviderLogo } from '../Primitives';
import { trackProductEvent, scopeProfile } from '@/lib/analytics.mjs';
import { resolveDefaultAccess, resolvePresets } from '@/lib/oauth/consent-presets';
import { isRedirectToForRegisteredUri, isSafeRedirectScheme } from '@/lib/oauth/redirect-scheme';
import { authorizationResponseUrl } from '@/lib/oauth/authorization-response';
import { leaveForClient } from '@/lib/oauth/leave-for-client';
import { chipClientFromUrl } from '@/lib/onboarding/clients.mjs';
import { switchAccount } from '@/lib/auth/switch-account';
import { scopeTextKey } from '@/lib/oauth/scope-display.mjs';
import { intlLocale } from '@/i18n/intl-locale.mjs';
import { useDocumentTitle } from '../i18n/useDocumentTitle';
import { isKey } from '@/lib/keyboard.mjs';

// The onboarding inbox step, only for a consent that shows it (inboxStep prop).
const AuthorizeInboxStep = dynamic(() => import('./AuthorizeInboxStep'), { ssr: false });

/** One connector-first funnel row (POST /api/onboarding/authorize-event); never throws. */
function reportAuthorizeEvent(stage, client) {
  try {
    fetch('/api/onboarding/authorize-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage, client }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Analytics never blocks consent.
  }
}

// ─── Theme toggle ─────────────────────────────────────────────────────────────

function ThemeBtn() {
  const t = useTranslations('auth');
  const [dark, setDark] = useState(null);

  useEffect(() => {
    // Reads the theme the pre-paint script already applied to <html>. It cannot be a useState
    // initialiser: there is no document during the server render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDark(
      typeof document !== 'undefined' &&
      document.documentElement.getAttribute('data-theme') === 'dark'
    );
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (dark === null) return;
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    try { localStorage.setItem('mcpe-theme', dark ? 'dark' : 'light'); } catch {}
  }, [dark]);

  return (
    <button className="theme-toggle" onClick={() => setDark((d) => !d)} title={t('shared.toggleTheme')} aria-label={t('shared.toggleTheme')}>
      <MIcon name={dark ? 'sun' : 'moon'} size={16} color="currentColor" />
    </button>
  );
}

// ─── Client logo ──────────────────────────────────────────────────────────────
// Renders a logo_url image if provided, otherwise falls back to a generic
// agent mark: the first letter of the client's display name, coloured from
// the client_id. This avoids hard-coding real product logos for clients we
// don't control. Every dynamically registered client_id starts with "dyn_",
// so its letter would be a D for Claude and ChatGPT alike.

function ClientMark({ clientId, clientName = '', logoUrl, size = 36 }) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={clientId}
        width={size}
        height={size}
        style={{ borderRadius: 9, objectFit: 'cover' }}
      />
    );
  }

  // Deterministic colour from client_id string so the same client always
  // gets the same colour (but without hardcoding per known client).
  const hue = Math.abs(
    clientId.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)
  ) % 360;

  const firstLetter = (clientName.match(/\p{L}|\p{N}/u)?.[0] ?? clientId.replace(/^dyn_/, '').replace(/[^a-z]/gi, '')[0])?.toUpperCase() ?? '?';

  return (
    <svg width={size} height={size} viewBox="0 0 36 36">
      <rect width="36" height="36" rx="9" fill={`hsl(${hue},65%,50%)`} />
      <text
        x="18" y="24"
        textAnchor="middle"
        fontFamily="system-ui,sans-serif"
        fontSize="18"
        fontWeight="700"
        fill="#fff"
      >
        {firstLetter}
      </text>
    </svg>
  );
}

// ─── Access presets ─────────────────────────────────────────────────────────
//
// Connect-time presets let a user quickly pick how much access to grant without
// reasoning about every individual scope. Selecting a preset pre-fills the
// per-scope toggles; manually editing a toggle flips the active mode to
// "custom" (handled in AuthorizeApp). Each preset is intersected with the
// scopes the client actually offered (offeredScopes) — a preset only ever
// selects scopes within that set.
//
// The scope lists themselves, and the rule for which card starts selected, live
// in lib/oauth/consent-presets.ts so they can be unit tested without rendering.
// Only the icon is a UI concern and stays here.

const PRESET_ICONS = { readOnly: 'eye', standard: 'zap', full: 'shield' };

// ─── Preset cards (radiogroup) ───────────────────────────────────────────────

function PresetCards({ presets, mode, recommendedMode, onSelect, roleLimited = false }) {
  const t = useTranslations('auth');

  // Keyboard: arrow keys move selection between enabled (offered) presets,
  // matching native radiogroup semantics.
  const selectableIds = presets.filter((p) => p.available).map((p) => p.id).concat('custom');

  const handleKeyDown = (e, currentId) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const idx = selectableIds.indexOf(currentId);
    if (idx === -1) return;
    const dir = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1;
    const next = selectableIds[(idx + dir + selectableIds.length) % selectableIds.length];
    onSelect(next);
  };

  return (
    <div className="az-presets" role="radiogroup" aria-label={t('authorize.accessLevelLabel')}>
      {presets.map((p) => {
        const selected = mode === p.id;
        const disabled = !p.available;
        return (
          <div
            key={p.id}
            role="radio"
            aria-checked={selected}
            aria-disabled={disabled}
            tabIndex={disabled ? -1 : (selected || (mode === 'custom' && p.id === presets.find((x) => x.available)?.id) ? 0 : -1)}
            className={'az-preset' + (selected ? ' is-selected' : '') + (disabled ? ' is-disabled' : '')}
            title={disabled ? t(roleLimited ? 'authorize.presetViewerUnavailable' : 'authorize.presetNotOffered') : undefined}
            onClick={() => { if (!disabled) onSelect(p.id); }}
            onKeyDown={(e) => {
              if (disabled) return;
              if (e.key === ' ' || isKey(e, 'Enter')) { e.preventDefault(); onSelect(p.id); }
              else handleKeyDown(e, p.id);
            }}
          >
            <div className="az-preset-ico"><Icon name={p.icon} size={16} /></div>
            <div className="az-preset-main">
              <div className="az-preset-title-row">
                <span className="az-preset-title">{t(`authorize.preset.${p.id}.title`)}</span>
                {p.id === recommendedMode && (
                  <span className="az-preset-badge">{t('authorize.recommended')}</span>
                )}
              </div>
              <div className="az-preset-desc">{t(`authorize.preset.${p.id}.desc`)}</div>
            </div>
            <span className="az-preset-radio" aria-hidden="true" />
          </div>
        );
      })}

      {/* Custom card */}
      <div
        role="radio"
        aria-checked={mode === 'custom'}
        tabIndex={mode === 'custom' ? 0 : -1}
        className={'az-preset' + (mode === 'custom' ? ' is-selected' : '')}
        onClick={() => onSelect('custom')}
        onKeyDown={(e) => {
          if (e.key === ' ' || isKey(e, 'Enter')) { e.preventDefault(); onSelect('custom'); }
          else handleKeyDown(e, 'custom');
        }}
      >
        <div className="az-preset-ico"><Icon name="settings" size={16} /></div>
        <div className="az-preset-main">
          <div className="az-preset-title-row">
            <span className="az-preset-title">{t('authorize.preset.custom.title')}</span>
            {/* Custom can carry the badge too: when the client asks for a set no
                preset matches, Custom pre-ticked with exactly that set IS the
                recommendation, and a badge stranded on a wider card would be
                telling the user to grant more than the app asked for. */}
            {recommendedMode === 'custom' && (
              <span className="az-preset-badge">{t('authorize.recommended')}</span>
            )}
          </div>
          <div className="az-preset-desc">{t('authorize.preset.custom.desc')}</div>
        </div>
        <span className="az-preset-radio" aria-hidden="true" />
      </div>
    </div>
  );
}

// ─── Permission row ───────────────────────────────────────────────────────────

/** "create/reply/update/delete" with a place to break after each slash, so it fits a phone. */
function withSlashBreaks(text) {
  return text.split('/').flatMap((part, i) => (i === 0 ? [part] : ['/', <wbr key={i} />, part]));
}

function PermRow({ icon, title, desc, enabled, onToggle, required, destructive }) {
  const t = useTranslations('auth');
  return (
    <div className={'az-perm' + (destructive ? ' is-destructive' : '')}>
      <div className={'pico' + (destructive ? ' destructive' : '')}><Icon name={icon} size={16} /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="ph">
          {title}
          {destructive && (
            <span className="az-perm-warn">
              <Icon name="trash" size={11} color="var(--red-700)" />{t('authorize.destructive')}
            </span>
          )}
        </div>
        <div className="pd">{withSlashBreaks(desc)}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', marginLeft: 12 }}>
        {required ? (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--fg-3)',
          }}>
            <Icon name="shield" size={11} color="var(--mint-600)" />{t('authorize.required')}
          </span>
        ) : (
          <Switch checked={enabled} onChange={onToggle} />
        )}
      </div>
    </div>
  );
}

// ─── Inbox toggle ─────────────────────────────────────────────────────────────

function InboxToggle({ inbox, checked, onChange }) {
  const label = inbox.display_name || inbox.email_address;

  return (
    <label style={{
      display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
      border: '1px solid ' + (checked ? 'var(--brand)' : 'var(--border-1)'),
      background: checked ? 'var(--cobalt-50)' : 'var(--bg-surface)',
      borderRadius: 10, cursor: 'pointer', transition: 'all 120ms var(--ease-out)',
    }}>
      <ProviderLogo kind={inbox.provider} size={18} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          title={inbox.email_address}
          style={{
            fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600,
            color: 'var(--fg-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
        >
          {label}
        </div>
        {inbox.display_name && (
          <div style={{
            fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--fg-3)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {inbox.email_address}
          </div>
        )}
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ accentColor: 'var(--brand)' }}
      />
    </label>
  );
}

// ─── Switch ───────────────────────────────────────────────────────────────────

function Switch({ checked, onChange }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      style={{
        width: 44, height: 44, border: 'none', padding: 0, cursor: 'pointer',
        position: 'relative', background: 'transparent', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
      }}
    >
      <span style={{
        width: 36, height: 20, borderRadius: 999,
        background: checked ? 'var(--brand)' : 'var(--ink-200)',
        position: 'relative', transition: 'background 120ms var(--ease-out)',
      }}>
        <span style={{
          position: 'absolute', top: 2, left: checked ? 18 : 2,
          width: 16, height: 16, borderRadius: 999, background: '#fff',
          transition: 'left 120ms var(--ease-out)',
          boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
        }} />
      </span>
    </button>
  );
}

// ─── Done screen ──────────────────────────────────────────────────────────────

function DoneScreen({ client, grantCount, totalInboxes, allInboxes }) {
  const t = useTranslations('auth');
  return (
    <>
      <div className="az-success">
        <div className="ring">
          <Icon name="check" size={28} color="var(--mint-700)" strokeWidth={2.2} />
        </div>
        <h1>{t('authorize.connectedTitle', { clientName: client.client_name })}</h1>
        <p>
          {allInboxes
            ? t('authorize.connectedBodyAll')
            : t('authorize.connectedBody', { grantCount, totalInboxes })}
        </p>
      </div>

      <div style={{ padding: '0 32px 24px', textAlign: 'center' }}>
        <p style={{
          fontFamily: 'var(--font-sans)', fontSize: 14, color: 'var(--fg-3)', marginBottom: 24,
        }}>
          {t.rich('authorize.connectedNote', {
            strong: (c) => <strong>{c}</strong>,
          })}
        </p>
      </div>

      <div className="az-foot">
        <div className="grow" />
        <a className="btn btn-secondary" href="/dashboard">{t('authorize.backToDashboardBtn')}</a>
        <a className="btn btn-primary" href="/dashboard/security">{t('authorize.viewAuditLog')}</a>
      </div>
    </>
  );
}

// ─── Where the code goes ─────────────────────────────────────────────────────
//
// The redirect_uri decides who receives the authorization code, so it is shown
// on every consent, above the permissions. For an anonymously registered (DCR)
// client the name is the registrant's own free text: the heading becomes the
// destination host unless that host belongs to a known vendor, and the name is
// shown only here. An app we cannot verify gets no badge and no notice, only
// the red alert when its name claims a vendor whose host it is not. The
// decision is made server-side in lib/oauth/client-identity.ts; this only
// renders it.

const DESTINATION_BADGE = {
  registered: { key: 'badgeVerified',   icon: 'shield', fg: 'var(--mint-700, #0B7E55)',  bg: 'var(--mint-50, #E4FBF1)' },
  verified:   { key: 'badgeVerified',   icon: 'shield', fg: 'var(--mint-700, #0B7E55)',  bg: 'var(--mint-50, #E4FBF1)' },
  local:      { key: 'badgeLocal',      icon: 'key',    fg: 'var(--fg-2)',               bg: 'var(--ink-25)' },
};

function DestinationPanel({ identity }) {
  const t = useTranslations('auth');
  const badge = DESTINATION_BADGE[identity.verification];
  const label = identity.destinationLabel;
  const where =
    identity.destinationKind === 'app'
      ? t('authorize.destinationApp', { scheme: label })
      : identity.destinationKind === 'loopback'
        ? t('authorize.destinationLoopback', { host: label })
        : label;
  return (
    <div
      data-testid="az-destination"
      data-verification={identity.verification}
      style={{
        marginBottom: 16, padding: '10px 12px', borderRadius: 8,
        border: '1px solid ' + (identity.impersonates ? 'var(--red-500, #E5484D)' : 'var(--border-1)'),
        background: 'var(--bg-surface)',
        fontFamily: 'var(--font-sans)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, color: 'var(--fg-2)' }}>{t('authorize.destinationLabel')}</span>
        <strong data-testid="az-destination-host" style={{ fontSize: 14, color: 'var(--fg-1)', wordBreak: 'break-all' }}>{where}</strong>
        {badge && (
          <span
            data-testid="az-destination-badge"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 'auto',
              padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 600,
              color: badge.fg, background: badge.bg, whiteSpace: 'nowrap',
            }}
          >
            <Icon name={badge.icon} size={12} color="currentColor" />
            {t(`authorize.${badge.key}`)}
          </span>
        )}
      </div>

      {identity.sharedPlatform && (
        <div data-testid="az-platform-note" style={{ fontSize: 13, color: 'var(--fg-2)', marginTop: 6, lineHeight: 1.5 }}>
          {t('authorize.platformNote')}
        </div>
      )}

      {identity.selfReportedName && identity.verification === 'unverified' && (
        <div data-testid="az-self-reported" style={{ fontSize: 12, color: 'var(--fg-3)', marginTop: 6, lineHeight: 1.5 }}>
          {t.rich('authorize.selfReportedName', {
            name: identity.selfReportedName,
            strong: (c) => <strong>{c}</strong>,
          })}
        </div>
      )}

      {identity.selfReportedName && identity.verification === 'verified' && (
        <div data-testid="az-self-reported" style={{ fontSize: 12, color: 'var(--fg-3)', marginTop: 6, lineHeight: 1.5 }}>
          {t('authorize.verifiedSelfReported', { name: identity.selfReportedName })}
        </div>
      )}

      {identity.selfReportedName && identity.verification === 'local' && (
        <div data-testid="az-self-reported" style={{ fontSize: 12, color: 'var(--fg-3)', marginTop: 6, lineHeight: 1.5 }}>
          {t('authorize.localNote', { name: identity.selfReportedName })}
        </div>
      )}

      {identity.impersonates && (
        <div role="alert" data-testid="az-impersonation" style={{ fontSize: 12, color: 'var(--red-700, #A11D22)', marginTop: 6, lineHeight: 1.5 }}>
          {t('authorize.impersonationWarning', { vendor: identity.impersonates, host: label })}
        </div>
      )}
    </div>
  );
}

// ─── AuthorizeApp (main export) ───────────────────────────────────────────────

/**
 * Interactive consent UI for the OAuth authorization flow.
 *
 * Props (all provided by the server component in page.js):
 *  - client         { client_id, client_name, client_byline, logo_url, is_first_party }
 *                     client_name is the DISPLAY name decided by
 *                     lib/oauth/client-identity.ts (the destination host for an
 *                     unverified client), never a raw self-asserted name.
 *  - identity       { verification, selfReportedName, destinationKind,
 *                     destinationLabel, impersonates } | null: where the code
 *                     goes and whether that is verified (DestinationPanel).
 *  - workspaceName  string: the user's workspace display name
 *  - accountEmail   string: the signed-in account's email. Shown with the
 *                     workspace and "Not you? Switch account", which signs out
 *                     and comes back to this same /authorize URL (MCPE-16:
 *                     people connected Claude to an account they did not
 *                     mean to, and could not tell which one it was).
 *  - requestedScopes  Array<{ scope, icon, required, destructive }>: the MENU,
 *                     i.e. every scope this client is permitted to be granted
 *                     (its scopes_allowed). The words are looked up here, in
 *                     the language on screen (lib/oauth/scope-display.mjs).
 *                     Misnamed since the first version and kept for churn
 *                     reasons; `clientRequestedScopes` below is the one that
 *                     means what the name says.
 *  - clientRequestedScopes  string[]: the scopes the client actually put in the
 *                     `scope` query param, already narrowed to the menu above.
 *                     Empty when the client sent no `scope` at all, which is a
 *                     distinct case (see lib/oauth/consent-presets.ts).
 *  - clientCannotStepUp  boolean: the client ignores the HTTP 403 step-up
 *                     (identifyStepUpLimitedClient in lib/oauth/consent-presets.ts,
 *                     computed by page.js from the validated client_id and
 *                     redirect_uri). Opens the screen on the widest preset.
 *  - roleLimited    boolean: the caller is a viewer in this workspace, so page.js
 *                     has already cut `requestedScopes` down to the read-only
 *                     allow-list. Shows a one-line note saying why the wider
 *                     levels are unavailable.
 *  - identityScopes  string[]: `openid` and/or `email` if the client asked for
 *                     them. They are NOT permissions in this screen's sense —
 *                     they grant no mailbox access, only the account email at
 *                     /api/oauth/userinfo — so they get no toggle, cannot be
 *                     deselected, and are stated as a line of text instead.
 *                     Forwarded verbatim to the grant.
 *  - inboxes        Array<{ id, email_address, display_name, provider, status }>
 *  - redirectUri    string: validated redirect URI for this client
 *  - issuer         string: the metadata issuer, sent as `iss` on the Deny redirect
 *  - oauthState     string: opaque state param to echo back in the redirect
 *  - codeChallenge  string: PKCE code_challenge
 *  - challengeMethod string: must be 'S256'
 *  - resource       string|null: RFC 8707 resource indicator (validated by page.js)
 *  - preferStandard boolean: a connector-first consent from claude.ai; opens on
 *                     Standard (lib/oauth/consent-presets.ts, owner decision F3).
 *  - inboxStep      { client, userEmail, workspaceId, returnTo } | null: the workspace is in
 *                     the new onboarding flow and has no mailbox, so the screen
 *                     first shows the inbox step (AuthorizeInboxStep), with
 *                     "Skip, connect later", then the permissions card.
 *  - connectedOnStep boolean: back from a Microsoft sign-in started on that
 *                     step, mailbox connected; the card says so.
 *
 * The "Allow access" button posts to /api/oauth/authorize (task 15.2).
 * Until that endpoint exists it shows a granting spinner and transitions
 * to the done screen to demonstrate the full UI flow.
 */
export function AuthorizeApp({
  phoneSetup = false,
  client,
  identity = null,
  workspaceName,
  accountEmail = '',
  requestedScopes,
  clientRequestedScopes = [],
  clientCannotStepUp = false,
  roleLimited = false,
  identityScopes = [],
  inboxes,
  redirectUri,
  issuer,
  oauthState,
  codeChallenge,
  challengeMethod,
  resource = null,
  csrfToken,
  mobileReview = null,
  preApproved = false,
  preferStandard = false,
  directory = false,
  directorySetup = null,
  inboxStep = null,
  connectedOnStep = false,
  air = false,
  chatEnabled = false,
}) {
  const router = useRouter();
  const t = useTranslations('auth');
  const locale = useLocale();
  useDocumentTitle(t('authorize.metaTitle'));

  // The set of scopes this client is allowed to offer (canonical order).
  const offeredScopeIds = requestedScopes.map((s) => s.scope);

  // Build the preset list, intersected with what the client offers. A preset is
  // only "available" when ALL of its scopes are offered — partially-offered
  // presets are greyed out (with a tooltip) so the user is never surprised that
  // a named preset granted less than its label implies. `effectiveScopes` is the
  // exact set a preset selects (already === its scopes when available).
  const presets = resolvePresets(offeredScopeIds).map((p) => ({ ...p, icon: PRESET_ICONS[p.id] }));

  // Which card opens selected, and with what ticked. The rule and the reasoning
  // are in lib/oauth/consent-presets.ts; the short version is that the screen
  // now defaults to the narrowest option satisfying the client's own `scope`
  // param instead of always to "standard", because a client that asks only to
  // read and is handed send/drafts/contacts is over-asking one screen later
  // than the challenge we just narrowed. The exception is `clientCannotStepUp`
  // (ChatGPT/Codex via OpenAI's hosts), which opens on the widest preset because
  // that client cannot recover from a narrow grant. Computed once, at mount: it is the
  // DEFAULT, and the badge must keep pointing at it after the user clicks
  // elsewhere rather than chasing the selection.
  // On phones show a narrow starting point and disclose the lack of
  // automatic permission upgrades. Never offer a capability outside the
  // registered client's ceiling or the viewer's role.
  const [defaultAccess] = useState(() => {
    const read = presets.find(preset => preset.id === 'readOnly' && preset.available);
    if (phoneSetup && read) return { mode: read.id, recommendedMode: read.id, scopes: read.effectiveScopes };
    return resolveDefaultAccess({
      offeredScopes: offeredScopeIds,
      requestedScopes: clientRequestedScopes,
      clientCannotStepUp,
      preferStandard,
    });
  });

  const [mode, setMode] = useState(defaultAccess.mode);

  // Track which scopes the user has toggled on/off, seeded from that default.
  const [enabledScopes, setEnabledScopes] = useState(() => {
    const initial = {};
    const initialOn = new Set(defaultAccess.scopes);
    for (const s of requestedScopes) {
      initial[s.scope] = initialOn.has(s.scope);
    }
    return initial;
  });

  // Whether the granular per-scope toggles are revealed. The Custom mode always
  // reveals them; presets keep them collapsed behind a "Customize" affordance.
  const [showCustom, setShowCustom] = useState(mode === 'custom');

  // Selecting a preset (or "custom") from the radiogroup.
  const selectPreset = (id) => {
    setMode(id);
    if (id === 'custom') {
      setShowCustom(true);
      return; // keep the user's current toggles
    }
    const preset = presets.find((p) => p.id === id);
    if (!preset || !preset.available) return;
    const on = new Set(preset.effectiveScopes);
    setEnabledScopes(() => {
      const next = {};
      for (const s of requestedScopes) next[s.scope] = on.has(s.scope);
      return next;
    });
  };

  // Toggling an individual scope flips the active mode to "custom" without
  // losing the user's edits.
  const toggleScope = (scope, value) => {
    setEnabledScopes((prev) => ({ ...prev, [scope]: value }));
    setMode('custom');
    setShowCustom(true);
  };

  // Inbox access mode. "All inboxes" (default) grants access to every inbox in
  // the workspace, including ones connected later — it is stored as
  // inbox_ids = null. "Specific inboxes" restricts access to an explicit list.
  // Null until the person picks one, so the default follows the list: a phone
  // starts on Specific, except while there is no mailbox to tick, where only
  // "All" can be allowed (it left people who skipped with a dead Allow button).
  const [inboxMode, setInboxMode] = useState(null);

  // Track which inboxes the user wants to grant access to (specific mode only).
  // Default: working inboxes are checked; error/revoked inboxes unchecked.
  // The database status for a working inbox is 'active'.
  const [grantedInboxes, setGrantedInboxes] = useState(() => {
    const initial = {};
    for (const ib of inboxes) {
      initial[ib.id] = ((!directory && !phoneSetup) || inboxes.length === 1) && (ib.status === 'connected' || ib.status === 'active');
    }
    return initial;
  });

  // A mailbox connected on the inbox step arrives with router.refresh().
  useEffect(() => {
    // Syncs the per-inbox toggles with a list the server just refreshed.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGrantedInboxes((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const ib of inboxes) {
        if (!(ib.id in next)) {
          next[ib.id] = (!phoneSetup || inboxes.length === 1) && (ib.status === 'connected' || ib.status === 'active');
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [inboxes, phoneSetup]);

  // The suggested name of the connection, until the user types one. Built on
  // every render, not once: the language on screen can still change after the
  // first paint.
  const [openedAt] = useState(() => new Date());
  const [typedLabel, setKeyLabel] = useState(null);
  const keyLabel = typedLabel
    ?? `${client.client_name} · ${openedAt.toLocaleDateString(intlLocale(locale, 'en-US'), { month: 'short', year: 'numeric' })}`;

  // inbox | review | granting | done | error. `inbox` only when page.js sent
  // `inboxStep` (new onboarding flow, no mailbox yet).
  const [step, setStep] = useState(inboxStep ? 'inbox' : 'review');
  // The step was offered on this page load: "Connect an inbox" under
  // Specific inboxes then goes back to it instead of leaving the OAuth flow.
  const [inboxStepOffered] = useState(Boolean(inboxStep));
  const [justConnected, setJustConnected] = useState(connectedOnStep);
  // Nothing to read yet. Said on the card and next to Allow, because most
  // people who skip the inbox step go on to allow. The directory client has
  // its own setup block (DirectorySetup).
  const noMailbox = !directory && inboxes.length === 0 && !justConnected;
  const allInboxes = inboxMode ? inboxMode === 'all' : !directory && (!phoneSetup || noMailbox);
  // Once the inbox step shows its proof card the mailbox is connected, so
  // "Skip, connect later" would only contradict it.
  const [inboxProofShown, setInboxProofShown] = useState(false);
  const funnelClient = inboxStep?.client ?? null;

  // One authorize_inbox_step_viewed per page load (the server keeps one per workspace).
  const viewedRef = useRef(false);
  useEffect(() => {
    if (step !== 'inbox' || viewedRef.current) return;
    viewedRef.current = true;
    reportAuthorizeEvent('authorize_inbox_step_viewed', funnelClient);
  }, [step, funnelClient]);

  // Back from a Microsoft sign-in: drop ?connected= so a reload is a plain consent.
  useEffect(() => {
    if (!connectedOnStep) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('connected');
      window.history.replaceState(window.history.state, '', url.toString());
    } catch {
      // Cosmetic only.
    }
  }, [connectedOnStep]);

  // From its top: the inbox step is long on a phone, and the page keeps its
  // scroll position when the card is swapped.
  const showReview = () => {
    setStep('review');
    window.scrollTo(0, 0);
  };

  const inboxConnected = () => {
    reportAuthorizeEvent('authorize_inbox_connected', funnelClient);
    setJustConnected(true);
    showReview();
    // The new mailbox, for "Specific inboxes" and the footer count.
    router.refresh();
  };

  const skipInboxStep = () => {
    reportAuthorizeEvent('authorize_skipped', funnelClient);
    showReview();
  };
  const [errorMsg, setErrorMsg] = useState('');

  const selectedScopes = requestedScopes.filter((s) => enabledScopes[s.scope]);
  const selectedInboxIds = Object.entries(grantedInboxes)
    .filter(([, v]) => v)
    .map(([id]) => id);
  // In "all inboxes" mode the effective grant count is the whole workspace.
  const grantCount = allInboxes ? inboxes.length : selectedInboxIds.length;

  const [drafts, setDrafts] = useState({});
  const [savedModes, setSavedModes] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [notice, setNotice] = useState(null);
  const canSend = !!enabledScopes['send:email'];
  const visibleInboxes = inboxes.filter(ib => ib.reviewMode && (allInboxes || grantedInboxes[ib.id]));
  const unsaved = air && canSend && visibleInboxes.some(ib =>
    drafts[ib.id] && drafts[ib.id] !== (savedModes[ib.id] ?? ib.reviewMode));
  // This is an explicit mailbox edit. OAuth approval never saves a preference.
  async function saveMode(id, mode) {
    if (savingId) return;
    setSavingId(id);
    try {
      const response = await fetch('/api/inboxes/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ send_review_mode: mode }),
      });
      if (!response.ok || (await response.json()).sendReviewMode !== mode) throw new Error();
      setSavedModes(prev => ({ ...prev, [id]: mode }));
      setNotice({ id });
    } catch {
      setNotice({ id, failed: true });
    } finally {
      setSavingId(null);
    }
  }
  const clientBadge = (
    <div className="az-client-id" style={{
      display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', marginBottom: 16,
      padding: '10px 12px', borderRadius: 8,
      background: 'var(--ink-25)', border: '1px solid var(--border-1)',
    }}>
      <Icon name="key" size={14} color="var(--fg-3)" />
      <span style={{
        fontFamily: 'var(--font-sans)', fontSize: 11, color: 'var(--fg-3)',
        letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 500,
        whiteSpace: 'nowrap',
      }}>
        {t('authorize.oauthClient')}
      </span>
      <code className="mono" style={{
        fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--fg-2)',
        // Never wider than a phone: it pushed the whole card off the screen.
        marginLeft: 'auto', overflowWrap: 'anywhere',
      }}>
        {client.client_id}
      </code>
    </div>
  );
  const nameField = (
    <div className="field" style={{ marginBottom: 6 }}>
      <label htmlFor="az-name">{t('authorize.nameConnection')}</label>
      <input id="az-name"
        className="input"
        value={keyLabel}
        onChange={(e) => setKeyLabel(e.target.value)}
      />
      <span style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
        {t('authorize.nameConnectionHint')}
      </span>
    </div>
  );

  const handleAllow = async () => {
    setStep('granting');

    try {
      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(mobileReview ? { 'X-MCPEmails-Consent': 'mobile-v1' } : {}) },
        body: JSON.stringify({
          ...(mobileReview ? { mobile_review: mobileReview } : {}),
          csrf_token:       csrfToken,
          client_id:        client.client_id,
          redirect_uri:     redirectUri,
          state:            oauthState,
          code_challenge:   codeChallenge,
          challenge_method: challengeMethod,
          // RFC 8707 resource indicator, already validated by the page; null
          // when the client did not send one.
          resource:         resource,
          scopes:           selectedScopes.map((s) => s.scope),
          // Not part of the checkbox state: see the identityScopes prop.
          identity_scopes:  identityScopes,
          // null = all inboxes (including future ones); array = explicit allowlist.
          all_inboxes:      allInboxes,
          inbox_ids:        allInboxes ? null : selectedInboxIds,
          key_name:         keyLabel,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body.code === 'consent_expired') throw new Error(t('authorize.expired'));
        throw new Error(body.error || t('authorize.serverError', { status: String(res.status) }));
      }

      // The server will redirect to redirect_uri?code=...&state=... in its
      // response. We follow that redirect here.
      const { redirect_to } = await res.json();
      const clientLabel = chipClientFromUrl(redirectUri) ?? client.client_id;
      trackProductEvent('mcp_connection_authorized', {
        client: ['claude', 'chatgpt', 'cursor', 'vscode', 'cline', 'windsurf', 'gemini', 'zed', 'jetbrains', 'raycast', 'warp', 'muse', 'curl'].includes(clientLabel) ? clientLabel : 'unknown',
        scope_profile: scopeProfile(selectedScopes.map((scope) => scope.scope)),
      });
      if (redirect_to) {
        // The server already refuses these, but the navigation runs on our own
        // origin, so a javascript:/data:/file: target is never followed from
        // here either. The full scheme check runs on the REGISTERED
        // redirectUri (server-validated); redirect_to must be that URI with
        // only the server's query added. Not the full scan on redirect_to: the
        // client's own `state` is in its query and may hold a URL. See
        // lib/oauth/redirect-scheme.ts.
        if (!isRedirectToForRegisteredUri(redirect_to, redirectUri)) {
          throw new Error(t('authorize.unsafeRedirect'));
        }
        leaveForClient(redirect_to);
      } else {
        // Endpoint not yet implemented (task 15.2): show the done screen
        // so the UI flow is visible and testable.
        setStep('done');
      }
    } catch (err) {
      if (err.message.includes('not yet implemented') || err.message.includes('404')) {
        // Gracefully degrade when the token endpoint doesn't exist yet.
        setStep('done');
      } else {
        // When the request itself fails, the browser's own words are English ("Failed to fetch").
        setErrorMsg(err instanceof TypeError ? t('invite.errorNetwork') : err.message);
        setStep('error');
      }
    }
  };

  const handleDeny = () => {
    if (mobileReview) {
      void fetch('/api/mobile/consent', {
        method: 'POST', credentials: 'same-origin', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', review: mobileReview }),
      }).catch(() => {});
    }
    if (redirectUri && isSafeRedirectScheme(redirectUri)) {
      leaveForClient(authorizationResponseUrl(redirectUri, issuer, {
        error: 'access_denied',
        error_description: 'The user denied access.',
        state: oauthState,
      }));
    } else {
      router.push('/dashboard');
    }
  };

  return (
    <div className="auth-shell" data-screen-label="Auth / Authorize agent">
      <ThemeBtn />
      <div className="az-wrap">
        {!directory && <a className="auth-back" href="/dashboard">
          <MIcon name="arrow" size={14} color="currentColor" strokeWidth={2} />
          {t('authorize.backToDashboard')}
        </a>}

        <div className="az-card" data-step={step}>
          {/* Header: client logo ↔ MCPEmails logo */}
          {step !== 'done' && (
            <div className="az-head">
              <div className="blob">
                <ClientMark
                  clientId={client.client_id}
                  clientName={client.client_name}
                  logoUrl={client.logo_url}
                  size={36}
                />
              </div>
              <div className="arc" />
              <div className="blob brand">
                <img src="/favicon.svg" alt="MCPEmails" />
              </div>
            </div>
          )}

          {/* Which account and workspace this connects (MCPE-16). */}
          {step !== 'done' && accountEmail && (
            <div className="az-account" data-testid="az-account">
              <span className="az-account-who">
                {t.rich('authorize.signedInAs', {
                  email: accountEmail,
                  workspace: workspaceName || t('authorize.workspaceFallback'),
                  strong: (c) => <strong style={{ color: 'var(--fg-2)' }}>{c}</strong>,
                })}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="az-switch-account"
                onClick={() => { switchAccount(window.location.pathname + window.location.search); }}
              >
                {t('authorize.switchAccount')}
              </button>
            </div>
          )}

          {/* ── Inbox step (new onboarding flow, no mailbox yet) ───────── */}
          {step === 'inbox' && inboxStep && (
            <div className="az-body" data-testid="az-inbox-stage">
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: 14, color: 'var(--fg-2)', margin: '0 0 8px' }}>
                {t('authorize.inboxStepLead', { clientName: client.client_name })}
              </p>
              <AuthorizeInboxStep
                client={inboxStep.client}
                userEmail={inboxStep.userEmail}
                workspaceId={inboxStep.workspaceId}
                returnTo={inboxStep.returnTo}
                onConnected={inboxConnected}
                onProof={() => setInboxProofShown(true)}
              />
              {!inboxProofShown && (
                <div style={{ marginTop: 16, textAlign: 'center' }}>
                  <button type="button" className="btn btn-ghost" onClick={skipInboxStep} data-testid="az-skip-inbox">
                    {t('authorize.skipConnectLater')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ── Review step ────────────────────────────────────────────── */}
          {step === 'review' && (
            <>
              <div className="az-body">
                {justConnected && (
                  <div role="status" data-testid="az-inbox-connected" style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px',
                    borderRadius: 8, marginBottom: 12,
                    background: 'var(--mint-50, #f0fdf4)', border: '1px solid var(--mint-200, #bbf7d0)',
                  }}>
                    <Icon name="check" size={14} color="var(--mint-700, #15803d)" strokeWidth={2.2} />
                    <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--mint-700, #15803d)' }}>
                      {t('authorize.inboxStepConnected', { clientName: client.client_name })}
                    </span>
                  </div>
                )}
                {noMailbox && (
                  <div className="az-nomail" data-testid="az-no-mailbox">
                    <strong>{t('authorize.noMailbox.title')}</strong>
                    <p>{t('authorize.noMailbox.body', { clientName: client.client_name })}</p>
                    {/* The inbox step keeps the OAuth request alive. A viewer, and
                        the phone app's own consent, cannot connect one here. */}
                    {inboxStepOffered && (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setStep('inbox')} data-testid="az-connect-now">
                        {t('authorize.noMailbox.connect')}
                      </button>
                    )}
                  </div>
                )}
                <h1>{t('authorize.title', { clientName: client.client_name })}</h1>
                <div className="who">
                  {t.rich('authorize.who', {
                    clientName: client.client_name,
                    byline: client.client_byline ? ` · ${client.client_byline}` : '',
                    workspace: workspaceName || t('authorize.workspaceFallback'),
                    strong: (c) => <strong>{c}</strong>,
                  })}
                </div>

                {/* Where the authorization code will be sent */}
                {identity && <DestinationPanel identity={identity} />}

                {!air && clientBadge}

                {/* Pre-approved notice */}
                {preApproved && (
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px',
                    borderRadius: 8, marginBottom: 12,
                    background: 'var(--mint-50, #f0fdf4)', border: '1px solid var(--mint-200, #bbf7d0)',
                  }}>
                    <Icon name="check" size={14} color="var(--mint-700, #15803d)" strokeWidth={2.2} />
                    <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--mint-700, #15803d)' }}>
                      {t('authorize.preApproved')}
                    </span>
                  </div>
                )}

                {/* Requested permissions */}
                {requestedScopes.length > 0 ? (
                  <>
                    <div className="az-section-label" style={{
                      fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500,
                      color: 'var(--fg-2)', marginBottom: 8,
                    }}>
                      {t('authorize.accessLevelLabel')}
                    </div>

                    {/* Preset cards (radiogroup) */}
                    <PresetCards presets={presets} mode={mode} recommendedMode={defaultAccess.recommendedMode} onSelect={selectPreset} roleLimited={roleLimited} />

                    {phoneSetup && clientCannotStepUp && !roleLimited && (
                      <p className="az-role-note">{t('authorize.permissionReminder')}</p>
                    )}
                    {roleLimited && (
                      <div className="az-role-note" role="note" style={{
                        fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)',
                        lineHeight: 1.5, margin: '8px 0 4px',
                      }}>
                        {t('authorize.viewerScopeNote', {
                          workspace: workspaceName || t('authorize.workspaceFallback'),
                        })}
                      </div>
                    )}

                    {/* Customize affordance + granular per-scope toggles */}
                    <button
                      type="button"
                      className="az-customize-toggle"
                      aria-expanded={showCustom}
                      onClick={() => setShowCustom((v) => !v)}
                    >
                      <Icon name="chevron" size={14} className={showCustom ? 'az-chev-open' : 'az-chev'} />
                      {showCustom ? t('authorize.hideCustomize') : t('authorize.customize')}
                    </button>

                    {showCustom && (
                      <div className="az-perms" style={{ marginTop: 8 }}>
                        {requestedScopes.map((s) => {
                          // A scope we have no words for goes by its raw id.
                          const key = scopeTextKey(s.scope);
                          return (
                            <PermRow
                              key={s.scope}
                              icon={s.icon || 'key'}
                              title={key ? t(`authorize.scopes.${key}.title`) : s.scope}
                              desc={key ? t(`authorize.scopes.${key}.desc`) : ''}
                              enabled={enabledScopes[s.scope] ?? false}
                              onToggle={(v) => toggleScope(s.scope, v)}
                              required={s.required ?? false}
                              destructive={s.destructive ?? false}
                            />
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{
                    fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-3)',
                    padding: '12px 0', marginBottom: 8,
                  }}>
                    {roleLimited ? t('authorize.viewerNoScopes') : t('authorize.noScopes')}
                  </div>
                )}

                {/* The OIDC identity scopes, when the client asked for them.
                    Stated, not offered: they carry no mailbox access, so a
                    toggle would imply a choice between two things that are not
                    comparable. See the identityScopes prop. */}
                {identityScopes.length > 0 && (
                  <div style={{
                    fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)',
                    lineHeight: 1.5, margin: '10px 0 14px',
                  }}>
                    {t('authorize.identityScopeNote', { clientName: client.client_name })}
                  </div>
                )}

                {/* Inbox selection */}
                <div className="az-section-label" style={{
                  fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500,
                  color: 'var(--fg-2)', marginBottom: 8,
                }}>
                  {t('authorize.inboxesLabel')}
                </div>

                {/* Access mode: all inboxes vs a specific allowlist */}
                {!directory && <div className="az-inbox-modes" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                  <label style={{
                    display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px',
                    border: '1px solid ' + (allInboxes ? 'var(--brand)' : 'var(--border-1)'),
                    background: allInboxes ? 'var(--cobalt-50)' : 'var(--bg-surface)',
                    borderRadius: 10, cursor: 'pointer', transition: 'all 120ms var(--ease-out)',
                  }}>
                    <input
                      type="radio"
                      name="az-inbox-mode"
                      checked={allInboxes}
                      onChange={() => setInboxMode('all')}
                      style={{ marginTop: 2, accentColor: 'var(--brand)', flexShrink: 0 }}
                    />
                    <div>
                      <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>
                        {t('authorize.allInboxes')}
                      </div>
                      <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)', marginTop: 1 }}>
                        {t('authorize.allInboxesDesc')}
                      </div>
                    </div>
                  </label>

                  <label style={{
                    display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px',
                    border: '1px solid ' + (!allInboxes ? 'var(--brand)' : 'var(--border-1)'),
                    background: !allInboxes ? 'var(--cobalt-50)' : 'var(--bg-surface)',
                    borderRadius: 10, cursor: 'pointer', transition: 'all 120ms var(--ease-out)',
                  }}>
                    <input
                      type="radio"
                      name="az-inbox-mode"
                      checked={!allInboxes}
                      onChange={() => setInboxMode('specific')}
                      style={{ marginTop: 2, accentColor: 'var(--brand)', flexShrink: 0 }}
                    />
                    <div>
                      <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>
                        {t('authorize.specificInboxes')}
                      </div>
                      <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)', marginTop: 1 }}>
                        {t('authorize.specificInboxesDesc')}
                      </div>
                    </div>
                  </label>
                </div>}
                {directorySetup && <DirectorySetup {...directorySetup} />}

                {/* Inbox checklist (specific mode only) */}
                {!allInboxes && (
                  inboxes.length > 0 ? (
                    <div
                      className="az-inbox-grid"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: inboxes.length === 1 ? '1fr' : '1fr 1fr',
                        gap: 8,
                        marginBottom: 18,
                      }}
                    >
                      {inboxes.map((ib) => (
                        <InboxToggle
                          key={ib.id}
                          inbox={ib}
                          checked={!!grantedInboxes[ib.id]}
                          onChange={(v) => setGrantedInboxes((prev) => ({ ...prev, [ib.id]: v }))}
                        />
                      ))}
                    </div>
                  ) : directory ? null : (
                    <div style={{
                      padding: '12px', borderRadius: 8, marginBottom: 18,
                      background: 'var(--ink-25)', border: '1px solid var(--border-1)',
                      fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-3)',
                    }}>
                      {t('authorize.noInboxesPrefix')}
                      {inboxStepOffered ? (
                        // Back to the inbox step: the OAuth request stays alive.
                        <button type="button" onClick={() => setStep('inbox')} data-testid="az-back-to-inbox-step"
                          style={{ color: 'var(--brand)', background: 'none', border: 0, padding: 0, font: 'inherit', cursor: 'pointer' }}>
                          {t('authorize.connectInbox')}
                        </button>
                      ) : (
                        <a href="/dashboard/inboxes" style={{ color: 'var(--brand)' }}>
                          {t('authorize.connectInbox')}
                        </a>
                      )}
                      {t('authorize.noInboxesSuffix')}
                    </div>
                  )
                )}

                {air ? <>
                  {canSend ? visibleInboxes.length > 0 && (
                    <section className="az-sending">
                      <h2>{t(visibleInboxes[0].sendingRuleV2 ? 'authorize.sending.rule' : 'authorize.sending.title')}</h2>
                      {visibleInboxes.map(ib => {
                        const current = savedModes[ib.id] ?? ib.reviewMode;
                        const mode = drafts[ib.id] ?? current;
                        const dirty = mode !== current;
                        const change = next => {
                          setDrafts({ ...drafts, [ib.id]: next });
                          setNotice(null);
                        };
                        const grouped = ib.sendingRuleV2;
                        const choice = grouped ? choiceFor(mode) : mode;
                        const choices = grouped ? choicesFor(current, chatEnabled)
                          : ['off', 'chat', 'inline', 'dashboard'].filter(id =>
                            id !== 'chat' || chatEnabled || current === 'chat');
                        const copy = key => t('authorize.sending.' + key);
                        const label = id => copy(grouped ? 'rule_' + id : id);
                        return <div className="az-mode" key={ib.id}>
                          <label>
                            <span>{ib.email_address}</span>
                            {ib.canEditReview ? (
                              <select value={choice} disabled={!!savingId}
                                onChange={e => change(grouped ? modeFor(e.target.value, current === 'inline') : e.target.value)}>
                                {choices.map(id => <option value={id} key={id}>{label(id)}</option>)}
                              </select>
                            ) : <strong>{label(choice)}</strong>}
                          </label>
                          {grouped ? <>
                            <p>{copy(choice === 'chat' && !chatEnabled ? 'inactive' : 'ruleHint_' + choice)}</p>
                            {choice === 'dashboard' && <label>
                              <input type="checkbox" checked={mode === 'inline'} disabled={!ib.canEditReview || !!savingId}
                                onChange={e => change(modeFor(choice, e.target.checked))} />
                              {copy('card')}
                            </label>}
                          </> : mode === 'chat' && <p>{copy('chatHint')}</p>}
                          {dirty && <>
                            <p>{t('authorize.sending.scope')}</p>
                            <div className="az-mode-actions">
                              <Btn size="sm" variant="secondary" disabled={!!savingId}
                                onClick={() => saveMode(ib.id, mode)}>{t('authorize.sending.save')}</Btn>
                              <Btn size="sm" variant="ghost" disabled={!!savingId} onClick={() => {
                                setDrafts({ ...drafts, [ib.id]: current });
                                setNotice(null);
                              }}>{t('authorize.cancel')}</Btn>
                            </div>
                          </>}
                          {notice?.id === ib.id && <p role={notice.failed ? 'alert' : 'status'}>
                            {t(notice.failed ? 'authorize.sending.error' : 'authorize.sending.saved')}
                          </p>}
                        </div>;
                      })}
                    </section>
                  ) : <p className="az-readonly">{t('authorize.sending.none')}</p>}
                  <details className="az-advanced">
                    <summary>{t('authorize.sending.advanced')}</summary>
                    {clientBadge}
                    {nameField}
                  </details>
                </> : nameField}
              </div>

              <div className="az-foot" style={phoneSetup ? { paddingBottom: 'calc(26px + env(safe-area-inset-bottom, 0px))' } : undefined}>
                <div className="grow">
                  {phoneSetup && mode !== 'custom' && <strong style={{ display: 'block' }}>{t(`authorize.preset.${mode}.title`)}</strong>}
                  {noMailbox && allInboxes ? t('authorize.noMailbox.foot', { clientName: client.client_name })
                    : phoneSetup && allInboxes ? t('authorize.allInboxesDesc') : allInboxes ? (
                    t.rich('authorize.grantingAll', {
                      strong: (c) => <strong style={{ color: 'var(--fg-2)' }}>{c}</strong>,
                    })
                  ) : inboxes.length > 0 ? (
                    t.rich('authorize.grantingAccessTo', {
                      count: grantCount,
                      total: inboxes.length,
                      strong: (c) => <strong style={{ color: 'var(--fg-2)' }}>{c}</strong>,
                    })
                  ) : null}
                </div>
                <Btn variant="ghost" onClick={handleDeny}>{t('authorize.deny')}</Btn>
                <Btn
                  variant="primary"
                  icon="shield"
                  onClick={handleAllow}
                  disabled={!!savingId || unsaved || (!allInboxes && grantCount === 0) || selectedScopes.length === 0}
                >
                  {t('authorize.allowAccess')}
                </Btn>
              </div>
            </>
          )}

          {/* ── Granting step ──────────────────────────────────────────── */}
          {step === 'granting' && (
            <div style={{
              padding: '48px 32px', display: 'flex', flexDirection: 'column',
              alignItems: 'center', gap: 14,
            }}>
              <Icon name="refresh" size={28} color="var(--brand)" className="spin" />
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: 16, fontWeight: 600 }}>
                {t('authorize.issuingToken', { clientName: client.client_name })}
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--fg-3)' }}>
                {t('authorize.issuingTokenSub')}
              </div>
              <style>{`.spin { animation: spin 1s linear infinite; } @keyframes spin { to { transform: rotate(360deg); } }`}</style>
            </div>
          )}

          {/* ── Done step ──────────────────────────────────────────────── */}
          {step === 'done' && (
            <DoneScreen
              client={client}
              grantCount={grantCount}
              totalInboxes={inboxes.length}
              allInboxes={allInboxes}
            />
          )}

          {/* ── Error step ─────────────────────────────────────────────── */}
          {step === 'error' && (
            <div style={{
              padding: '40px 32px', textAlign: 'center',
            }}>
              <div style={{
                width: 48, height: 48, borderRadius: '50%',
                background: 'var(--red-100, #fee2e2)',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                marginBottom: 16,
              }}>
                <Icon name="x" size={22} color="var(--red-600, #dc2626)" />
              </div>
              <h2 style={{ fontFamily: 'var(--font-sans)', fontSize: 18, fontWeight: 700, color: 'var(--fg-1)', marginBottom: 8 }}>
                {t('authorize.failedTitle')}
              </h2>
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: 14, color: 'var(--fg-3)', marginBottom: 24 }}>
                {errorMsg || t('authorize.failedGeneric')}
              </p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                {/* Reload rather than resubmit: the CSRF token is single-use, so any
                    submit that reached the server spent it, and a resubmit of
                    this page would be refused again. A reload issues a new one. */}
                <Btn variant="ghost" onClick={() => window.location.reload()}>{t('authorize.tryAgain')}</Btn>
                <Btn variant="secondary" onClick={handleDeny}>{t('authorize.cancel')}</Btn>
              </div>
            </div>
          )}
        </div>

        <div className="auth-microcopy" style={{ marginTop: 20 }}>
          <Icon name="shield" size={13} color="var(--mint-600)" />
          {t('authorize.microcopy', { clientName: client.client_name })}
        </div>
      </div>
    </div>
  );
}
