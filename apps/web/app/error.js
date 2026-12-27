'use client';

import { useEffect } from 'react';
import { ErrorPage } from '../components/errors/ErrorPages';

/**
 * app/error.js
 *
 * Root-level error boundary rendered when an unhandled runtime error occurs
 * inside the root layout's children. Next.js requires this to be a Client
 * Component so it can accept the `reset` callback.
 *
 * Props:
 *   error : the Error that was thrown
 *   reset : call this to attempt re-rendering the failed subtree
 *
 * CSS is inherited from the root layout (theme.css, colors_and_type.css,
 * marketing.css), so the `.auth-shell` / `.auth-card` classes are available.
 */
export default function RootError({ error, reset }) {
  // A crash caught here never reaches window.onerror, so public/ce.js never saw
  // it and nobody knew. Hand it to ce.js once (kind "error", "boundary:...").
  useEffect(() => {
    try {
      const name = error?.name || 'Error';
      const message = error?.message || '';
      window.dispatchEvent(new ErrorEvent('error', { message: `boundary:${name}: ${message}`.slice(0, 400) }));
    } catch {
      // Reporting must never break the error page.
    }
  }, [error]);
  return <ErrorPage reset={reset} />;
}
