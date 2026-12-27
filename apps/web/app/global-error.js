'use client';

/**
 * app/global-error.js
 *
 * Rendered when an error is thrown inside the root layout itself (which is
 * rare, but catastrophic when it happens). Because it replaces the root
 * layout, it MUST include <html> and <body> tags and import its own styles.
 * The root layout's imports are not available here.
 *
 * Props:
 *   reset : call this to attempt re-rendering the root layout
 */

import '../styles/theme.css';
import '../styles/colors_and_type.css';
import '../styles/marketing.css';
// This screen replaces the root layout, so it brings the webfonts itself too.
import './fonts';
import { THEME_BOOTSTRAP_SCRIPT } from '../src/lib/theme-bootstrap';
import { CriticalErrorPage } from '../components/errors/ErrorPages';
import { useErrorPageLocale } from '../components/errors/useErrorPageLocale';
import { languageTag } from '../src/i18n/locale-policy.mjs';

export default function GlobalError({ reset }) {
  const locale = useErrorPageLocale();
  return (
    <html lang={languageTag(locale)}>
      <head>
        {/*
          Same theme bootstrap as the root layout, which this screen replaces.
          It is allowed by a SHA-256 in `script-src`, NOT by the per-request
          nonce — and that is deliberate: this route is the one thing Next
          prerenders to static HTML at build time (.next/server/app/_global-error.html),
          when no request and therefore no nonce exists. A hash is the only
          mechanism that works in both the prerendered and the live-rendered
          copy of this page. See src/lib/theme-bootstrap.ts.
        */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body>
        <CriticalErrorPage locale={locale} reset={reset} />
      </body>
    </html>
  );
}
