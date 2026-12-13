/**
 * connection-route.ts: the per-mailbox connection route, and what a tool says
 * when a mail host refused the address we connect from (MCPE-19).
 *
 * The route itself, `inboxes.relay_mode`, is decided in smtp-relay.ts
 * (RelayMode, directOnlyRoute, pinnedRelayFor). This module only reads it, and
 * words the refusal.
 *
 * ── Why the route has its own read ────────────────────────────────────────
 *
 * `relay_mode` is NOT on INBOX_SELECT_COLUMNS in index.ts, for the deploy-order
 * reason spelled out there: a column the database does not have yet makes
 * every inbox read fail. So it is read on its own, once per inbox per
 * {@link RELAY_MODE_TTL_MS} per isolate. A failed read keeps the last value this
 * isolate read, however old, so a database hiccup cannot turn a "direct"
 * mailbox back to "auto"; only a mailbox never read here falls back to "auto"
 * (what every mailbox had before the column existed). With no relay configured the
 * route cannot change anything, so nothing is read at all.
 */

import { normalizeRelayMode, type RelayMode } from "./smtp-relay.ts";
import { isOriginRefusalText } from "./relay-registry.ts";

/** How long one inbox's route is trusted before it is read again. */
export const RELAY_MODE_TTL_MS = 60_000;

/**
 * The public page that lists the addresses MCPEmails connects from. Rendered
 * from apps/web/src/lib/email/outbound-addresses.ts; keep the path in step
 * with CONNECTION_ADDRESSES_PATH there.
 */
export const CONNECTION_ADDRESSES_PATH = "/docs/connection-addresses";

/**
 * A cached reader for one inbox's route. `read` returns the stored value
 * (null for a missing row), or throws when it cannot read. A throw answers
 * with the last value read for that inbox, even past the TTL, or "auto" when
 * there is none; nothing new is cached, so the next connection asks again.
 */
export function createRelayModeReader(
  read: (inboxId: string) => Promise<unknown>,
  opts: { enabled: () => boolean; now?: () => number; ttlMs?: number } = { enabled: () => true },
): (inboxId: string) => Promise<RelayMode> {
  const cache = new Map<string, { mode: RelayMode; at: number }>();
  const now = opts.now ?? Date.now;
  const ttl = opts.ttlMs ?? RELAY_MODE_TTL_MS;
  return async (inboxId: string) => {
    if (!opts.enabled() || !inboxId) return "auto";
    const hit = cache.get(inboxId);
    if (hit && now() - hit.at < ttl) return hit.mode;
    let raw: unknown;
    try {
      raw = await read(inboxId);
    } catch {
      return hit ? hit.mode : "auto";
    }
    if (raw === null || raw === undefined) return "auto";
    const mode = normalizeRelayMode(raw);
    cache.set(inboxId, { mode, at: now() });
    // A long-lived isolate serves many workspaces; keep the map bounded.
    if (cache.size > 5_000) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    return mode;
  };
}

/** True when an IMAP or SMTP failure's own words blame the address we connect from. */
export function isOriginRefusal(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err ?? "");
  return isOriginRefusalText(text);
}

/**
 * The sentence added to a tool's error when the mail host refused our
 * address. Written for the calling agent to relay: what happened, where the
 * list of addresses is, and the one setting that pins the mailbox to a single
 * address.
 */
export function originRefusalText(appUrl: string): string {
  return `The mail host refused the connection because of the network address MCPEmails connected from, ` +
    `not because of the password or the message. The addresses MCPEmails connects from are listed at ` +
    `${appUrl}${CONNECTION_ADDRESSES_PATH} . Ask the user to have their mail host or IT team allow ` +
    `MCPEmails' fixed address listed there, then set this inbox's Connection route to "Through our fixed ` +
    `address" under the inbox's Advanced settings in the MCPEmails dashboard.`;
}

/**
 * Add {@link originRefusalText} to an error tool result, once. A successful
 * result is left alone: something that worked needs no explanation of a
 * refusal.
 */
export function appendOriginRefusal(response: unknown, appUrl: string): boolean {
  const result = (response as { result?: { isError?: unknown; content?: unknown } } | null)?.result;
  if (!result || result.isError !== true || !Array.isArray(result.content)) return false;
  const text = originRefusalText(appUrl);
  const content = result.content as { type?: string; text?: string }[];
  if (content.some((block) => typeof block?.text === "string" && block.text.includes(CONNECTION_ADDRESSES_PATH))) {
    return false;
  }
  content.push({ type: "text", text });
  return true;
}
