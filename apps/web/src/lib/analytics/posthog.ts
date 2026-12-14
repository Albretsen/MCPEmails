/**
 * PostHog product analytics (EU Cloud, Frankfurt).
 *
 * Why it exists: support agents read a signed-in user's recent events through a
 * PostHog MCP connection, to see what that user did around a bug report.
 *
 * Rules this module keeps (decided in PEL-949, mirrored in the privacy policy
 * sections 2.7, 2.8, 5.1 and 6):
 *  - No cookies and no localStorage (decided 2026-12-14, so the site needs no
 *    consent banner): persistence is memory only. An anonymous visitor gets a
 *    new id on every full page load; a signed-in user is re-identified on
 *    every load, so their events still join up.
 *  - EU host only. Events go to eu.i.posthog.com and nowhere else.
 *  - No session recording, no surveys, no scripts loaded from PostHog's CDN.
 *  - Element text is masked, and every event goes through before_send
 *    (posthog-sanitize.ts): URLs lose query strings and hashes, autocapture
 *    keeps only structural attributes, so no subject line, name, address or
 *    token is sent (privacy audit 2026-12-14).
 *  - Identify sends the internal user id only, never an email or name.
 *  - Nothing runs when NEXT_PUBLIC_POSTHOG_KEY is unset: local dev, previews
 *    and staging stay silent.
 */
import type { CaptureResult, PostHog, PostHogConfig } from 'posthog-js';
import { sanitizePostHogEvent, type SanitizableEvent } from './posthog-sanitize.ts';

export const POSTHOG_API_HOST = 'https://eu.i.posthog.com';
export const POSTHOG_UI_HOST = 'https://eu.posthog.com';

export const POSTHOG_CONFIG: Partial<PostHogConfig> = {
  api_host: POSTHOG_API_HOST,
  ui_host: POSTHOG_UI_HOST,
  // Pinned so a posthog-js upgrade cannot silently change behaviour.
  defaults: '2026-08-30',
  autocapture: true,
  // Next.js navigates client-side; this captures a $pageview per route change.
  capture_pageview: 'history_change',
  capture_pageleave: true,
  disable_session_recording: true,
  disable_surveys: true,
  // Keeps every request on eu.i.posthog.com (no toolbar, recorder or surveys
  // bundles from the assets CDN), so the CSP needs only one connect-src entry.
  disable_external_dependency_loading: true,
  mask_all_text: true,
  persistence: 'memory',
  // Uncaught errors and promise rejections go to PostHog error tracking, scrubbed
  // by before_send. Console errors stay off: they carry far more free text.
  capture_exceptions: {
    capture_unhandled_errors: true,
    capture_unhandled_rejections: true,
    capture_console_errors: false,
  },
  before_send: (event: CaptureResult | null) =>
    sanitizePostHogEvent(event as SanitizableEvent | null) as CaptureResult | null,
  // Anonymous visitors create no person profile until they sign in.
  person_profiles: 'identified_only',
};

/** The project key, or null when analytics should stay off. */
export function posthogKey(value: string | undefined = process.env.NEXT_PUBLIC_POSTHOG_KEY): string | null {
  const key = value?.trim();
  return key ? key : null;
}

type IdentityClient = Pick<PostHog, 'identify' | 'reset' | 'get_property'>;

/**
 * Applies one Supabase auth event to PostHog's identity.
 *
 * - A signed-in user (on sign-in, on page load with a session, or after an
 *   email change) is identified by their MCPEmails user id only.
 * - Sign-out resets, so the next person on this browser starts anonymous.
 * - A page load with no session in a browser still identified as someone (a
 *   sign-out or account deletion that happened server-side) also resets.
 */
export function syncPostHogIdentity(
  posthog: IdentityClient,
  event: string,
  // email is accepted (it is on the Supabase user) and deliberately not sent.
  user: { id: string; email?: string | null } | null | undefined,
): void {
  if (event === 'SIGNED_OUT') {
    posthog.reset();
    return;
  }
  if (user?.id) {
    if (event === 'TOKEN_REFRESHED') return;
    posthog.identify(user.id);
    return;
  }
  if (event === 'INITIAL_SESSION' && posthog.get_property('$user_state') === 'identified') {
    posthog.reset();
  }
}
