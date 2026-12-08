/**
 * lib/email/relay-mode.ts: the per-mailbox connection route,
 * `inboxes.relay_mode` (MCPE-19).
 *
 *   - 'auto': what every mailbox always had. Host lists, learned hosts,
 *     MAIL_RELAY_LOGINS and the one-off relay retry decide.
 *   - 'direct': the per-mailbox form of MAIL_DIRECT_ONLY_LOGINS
 *     (direct-only-logins.ts): never the relay, no transport guessing, and a
 *     refusal is final.
 *   - 'relay': always through the relay's one fixed address
 *     (outbound-addresses.ts), so the customer's mail host can allowlist it.
 *     No direct fallback when the relay is down: the host would refuse our
 *     cloud address anyway, and the customer asked for one address.
 *
 * The edge function reads the same column with the same meaning
 * (supabase/functions/mcp-server/smtp-relay.ts: RelayMode, directOnlyRoute,
 * pinnedRelayFor). Change one, change both.
 */

import { directOnlyLogin } from './direct-only-logins.ts';

export const RELAY_MODES = ['auto', 'direct', 'relay'] as const;
export type RelayMode = (typeof RELAY_MODES)[number];

/** Any stored or posted value as a RelayMode; unknown values are 'auto'. */
export function normalizeRelayMode(value: unknown): RelayMode {
  return value === 'direct' || value === 'relay' ? value : 'auto';
}

/** True for exactly the three stored values (for validating a request body). */
export function isRelayMode(value: unknown): value is RelayMode {
  return typeof value === 'string' && (RELAY_MODES as readonly string[]).includes(value);
}

/**
 * True when this connection must stay off the relay: the login is on
 * MAIL_DIRECT_ONLY_LOGINS, or the mailbox's own route is 'direct'.
 */
export function directOnlyRoute(
  login: string | null | undefined,
  mode: RelayMode | null | undefined,
  env: Record<string, string | undefined> = process.env
): boolean {
  return mode === 'direct' || directOnlyLogin(login, env);
}

/**
 * True when this connection is pinned to the relay. Never for a login on
 * MAIL_DIRECT_ONLY_LOGINS: the operator's direct-only list wins. Whether a
 * relay is configured at all is the caller's question (no relay, nothing to
 * pin to, and the mailbox is dialled as before).
 */
export function pinnedRoute(
  login: string | null | undefined,
  mode: RelayMode | null | undefined,
  env: Record<string, string | undefined> = process.env
): boolean {
  return mode === 'relay' && !directOnlyLogin(login, env);
}
