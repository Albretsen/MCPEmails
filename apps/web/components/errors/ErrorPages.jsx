'use client';

/**
 * What the visitor sees on app/not-found.js, app/error.js and
 * app/global-error.js, in their own language (useErrorPageLocale, texts in
 * app/error-copy.mjs).
 *
 * Uses the shared `.auth-shell` / `.auth-card` pattern so these pages look at
 * home next to the other standalone ones (login, auth/error, etc.). No
 * provider, context or message catalog: global-error.js replaces the root
 * layout and has none.
 */

import { usePathname } from 'next/navigation';
import { localizedHref } from '@/i18n/language-switcher.mjs';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { errorPageCopy } from '../../app/error-copy.mjs';
import { useDocumentTitle } from '../i18n/useDocumentTitle';
import { SupportHelpLink } from '../support/SupportHelpLink';
import { useErrorPageLocale } from './useErrorPageLocale';

/** Rendered whenever Next.js cannot match a route, or a page calls `notFound()`. */
export function NotFoundPage() {
  const locale = useErrorPageLocale(usePathname());
  const copy = errorPageCopy(locale);
  useDocumentTitle(`404 – ${copy.notFoundTitle}`);
  return (
    <Shell locale={locale} back>
      <Mark color="var(--cobalt-600)" background="var(--cobalt-50)">
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
        <line x1="11" y1="8" x2="11" y2="11" />
        <line x1="11" y1="14" x2="11.01" y2="14" />
      </Mark>
      <Label color="var(--cobalt-600)">{copy.notFoundLabel}</Label>
      <h1>{copy.notFoundTitle}</h1>
      <p className="sub">{copy.notFoundBody}</p>
      {/* The dashboard first: likely where the visitor came from. */}
      <a href="/dashboard" style={{ ...PRIMARY, textDecoration: 'none' }}>{copy.goToDashboard}</a>
      <a href={localizedHref(locale, '/')} style={SECONDARY}>{copy.backToHomepage}</a>
    </Shell>
  );
}

/** The root error boundary: an unhandled error inside the root layout's children. */
export function ErrorPage({ reset }) {
  const locale = useErrorPageLocale();
  const copy = errorPageCopy(locale);
  return (
    <Shell locale={locale} back>
      <Mark color="var(--amber-700)" background="var(--amber-100)">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </Mark>
      <Label color="var(--amber-700)">{copy.errorLabel}</Label>
      <h1>{copy.errorTitle}</h1>
      <p className="sub"><WithSupportEmail text={copy.errorBody} /></p>
      <button type="button" onClick={reset} style={RETRY}>{copy.tryAgain}</button>
      <a href="/dashboard" style={{ ...SECONDARY, marginBottom: 10 }}>{copy.goToDashboard}</a>
      <a href={localizedHref(locale, '/')} style={QUIET}>{copy.backToHomepage}</a>
    </Shell>
  );
}

/** The body of global-error.js, for an error in the root layout itself. */
export function CriticalErrorPage({ locale, reset }) {
  const copy = errorPageCopy(locale);
  return (
    <Shell locale={locale}>
      <Mark color="var(--red-700)" background="var(--red-100)">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </Mark>
      <h1>{copy.criticalTitle}</h1>
      <p className="sub"><WithSupportEmail text={copy.criticalBody} /></p>
      <button type="button" onClick={reset} style={RETRY}>{copy.reload}</button>
      {/* A plain link: a full page load escapes the bad state. */}
      <a href={localizedHref(locale, '/')} style={SECONDARY}>{copy.goToHomepage}</a>
    </Shell>
  );
}

const BUTTON = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: 42,
  borderRadius: 8,
  fontFamily: 'var(--font-sans)',
  fontSize: 14,
  letterSpacing: '0.01em',
};
const PRIMARY = {
  ...BUTTON,
  background: 'var(--brand)',
  color: 'var(--fg-on-brand)',
  fontWeight: 600,
  marginBottom: 10,
  transition: 'background var(--dur-1) var(--ease-out)',
};
const RETRY = { ...PRIMARY, width: '100%', border: 'none', cursor: 'pointer' };
const SECONDARY = {
  ...BUTTON,
  background: 'var(--bg-surface)',
  color: 'var(--fg-1)',
  border: '1px solid var(--border-1)',
  fontWeight: 500,
  textDecoration: 'none',
  transition: 'background var(--dur-1) var(--ease-out)',
};
const QUIET = {
  ...BUTTON,
  background: 'transparent',
  color: 'var(--fg-3)',
  fontWeight: 500,
  textDecoration: 'none',
  transition: 'color var(--dur-1) var(--ease-out)',
};

function Shell({ locale, back = false, children }) {
  const copy = errorPageCopy(locale);
  return (
    <div className="auth-shell" lang={languageTag(locale)}>
      <div className="auth-wrap">
        {back && (
          <a className="auth-back" href={localizedHref(locale, '/')}>
            <svg width="14" height="14" {...STROKE}>
              {/* Drawn pointing right: theme.css turns every .auth-back icon round. */}
              <path d="M5 12h14M12 5l7 7-7 7" />
            </svg>
            {copy.backToHome}
          </a>
        )}
        <div className="auth-brand">
          <img className="logo-light" src="/logo-wordmark.svg" width="280" height="48" alt="MCPEmails" /><img className="logo-dark" src="/logo-wordmark-dark.svg" width="280" height="48" alt="MCPEmails" />
        </div>
        <div className="auth-card">
          {children}
          <SupportHelpLink
            href={localizedHref(locale, '/help')}
            label={copy.help}
            style={{ display: 'block', marginTop: 14, textAlign: 'center', color: 'var(--fg-3)', fontFamily: 'var(--font-sans)', fontSize: 13 }}
          />
        </div>
      </div>
    </div>
  );
}

const STROKE = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': 'true',
};

/** The round icon at the top of the card. */
function Mark({ color, background, children }) {
  return (
    <div
      style={{
        width: 48,
        height: 48,
        borderRadius: 999,
        background,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
      }}
    >
      <svg width="22" height="22" {...STROKE} stroke={color}>{children}</svg>
    </div>
  );
}

/** The error code above the title. */
function Label({ color, children }) {
  return (
    <p
      style={{
        fontFamily: 'var(--font-mono)',
        fontSize: 'var(--fs-12)',
        fontWeight: 600,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color,
        margin: '0 0 8px',
      }}
    >
      {children}
    </p>
  );
}

/** A sentence with the support address, linked, where `{email}` stands. */
function WithSupportEmail({ text }) {
  const [before, after] = text.split('{email}');
  return (
    <>
      {before}
      <a href="mailto:support@mcpemails.com" style={{ color: 'var(--brand)' }}>support@mcpemails.com</a>
      {after}
    </>
  );
}
