// A single lease produces at most one page. Only the caller commits the cursor,
// atomically with recording the IDs. Never return headers, previews or provider
// error text to the queue. Replayed IDs are deduplicated by the watch ledger.
import type { ImapClient } from "./imap-client.ts";
import { decodeEncodedWords } from "./mime.ts";

export interface EmailWatchFilters {
  from?: string;
  subject?: string;
  has_attachment?: boolean;
}

interface Watch {
  mcp_subscription_id?: string | null;
  inbox_id: string;
  created_at: string;
  filters: unknown;
  cursor: unknown;
}

export type WatchScanResult =
  | { ok: true; cursor: Record<string, unknown>; messageIds: string[]; hasMore: boolean }
  | { ok: false; error: string };

const PAGE = 100;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isEmailWatchFilters(value: unknown): value is EmailWatchFilters {
  if (!record(value)) return false;
  return Object.entries(value).every(([key, v]) => {
    if (key === "has_attachment") return typeof v === "boolean";
    // deno-lint-ignore no-control-regex
    if (typeof v !== "string" || !v.trim() || v.length > 200 || /[\x00-\x1f\x7f]/.test(v)) return false;
    return key === "subject" || (key === "from" && /^[^\s@<>,;]+@[^\s@<>,;]+$/.test(v.trim()));
  });
}

// Search syntax is never built from user input. Providers disagree on text
// search (in particular Outlook discards date bounds alongside a text query).
function matches(
  filter: EmailWatchFilters,
  sender: string,
  subject: string,
  attachments: boolean | undefined,
): boolean {
  if (filter.from && filter.from.trim().toLowerCase() !== sender.toLowerCase()) return false;
  if (filter.subject && !subject.toLowerCase().includes(filter.subject.trim().toLowerCase())) return false;
  return filter.has_attachment === undefined || filter.has_attachment === attachments;
}

type Client = Pick<ImapClient, "mailboxStatus" | "uidSearch" | "fetchSummaries">;
type StatusClient = Pick<Client, "mailboxStatus">;

function uid(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 0xffffffff;
}

function imapCursor(value: unknown): value is { uidNext: number; uidValidity: number } {
  return record(value) && uid(value.uidNext) && uid(value.uidValidity);
}

// UIDNEXT captured at creation makes a message with an old or forged Date
// header behave exactly like any other new delivery. Gaps in UIDs are legal.
export async function initialImapWatchCursor(client: StatusClient): Promise<Record<string, number>> {
  const { uidNext, uidValidity } = await client.mailboxStatus("INBOX");
  if (!uid(uidNext) || !uid(uidValidity)) throw new Error("watch_invalid_cursor");
  return { uidNext, uidValidity };
}

// Also check before exposing queued IDs. After a UIDVALIDITY reset the same
// "INBOX:uid" may now address a different message.
export async function isImapWatchCursorCurrent(cursor: unknown, client: StatusClient): Promise<boolean> {
  if (!imapCursor(cursor)) return false;
  const current = await initialImapWatchCursor(client);
  return cursor.uidValidity === current.uidValidity && cursor.uidNext <= current.uidNext;
}

/** The caller owns one session, with INBOX selected. No parallel IMAP commands. */
export async function scanImapEmailWatch(
  watch: Watch,
  client: Client,
  _nowMs = Date.now(),
): Promise<WatchScanResult> {
  const { filters, cursor } = watch;
  if (!isEmailWatchFilters(filters)) return { ok: false, error: "watch_invalid_filters" };
  if (!imapCursor(cursor)) return { ok: false, error: "watch_invalid_cursor" };
  try {
    const { uidNext, uidValidity } = await initialImapWatchCursor(client);
    // A new IMAP namespace can reuse every old UID. For native events
    // start at the current end instead of replaying the mailbox. The SQL
    // commit discards the stale ledger in the same transaction. Manual
    // queues still require an explicit reset by their owner.
    if (uidValidity !== cursor.uidValidity && watch.mcp_subscription_id) {
      return { ok: true, cursor: { uidNext, uidValidity }, messageIds: [], hasMore: false };
    }
    if (uidValidity !== cursor.uidValidity || uidNext < cursor.uidNext) {
      return { ok: false, error: "watch_uidvalidity_changed" };
    }
    if (uidNext === cursor.uidNext) return { ok: true, cursor, messageIds: [], hasMore: false };

    // A finite, immutable upper bound excludes concurrent arrivals. Bound the
    // SEARCH response as well as the FETCH, even after a very long outage.
    const end = Math.min(uidNext, cursor.uidNext + 10_000);
    const found = await client.uidSearch(`UID ${cursor.uidNext}:${end - 1}`);
    if (found.some((id) => !uid(id) || id < cursor.uidNext || id >= end)) {
      return { ok: false, error: "watch_incomplete_search" };
    }
    const uids = [...new Set(found)].sort((a, b) => a - b);
    const page = uids.slice(0, PAGE);
    const pending = new Set(page);
    const messageIds: string[] = [];
    if (page.length) {
      const rows = await client.fetchSummaries(page, { includePreview: false });
      for (const row of rows) {
        if (!pending.delete(row.uid)) return { ok: false, error: "watch_incomplete_search" };
        if (filters.has_attachment !== undefined && typeof row.hasAttachments !== "boolean") {
          return { ok: false, error: "watch_missing_metadata" };
        }
        if (matches(filters, row.envelope.from[0]?.email ?? "", decodeEncodedWords(row.envelope.subject), row.hasAttachments)) {
          messageIds.push(`INBOX:${row.uid}`);
        }
      }
      // A message may have vanished. Retry SEARCH instead of committing a
      // possibly partial provider response as a complete scan.
      if (pending.size) return { ok: false, error: "watch_incomplete_search" };
    }
    const next = uids.length > PAGE ? uids[PAGE] : end;
    return { ok: true, cursor: { uidNext: next, uidValidity }, messageIds, hasMore: next < uidNext };
  } catch {
    return { ok: false, error: "watch_scan_failed" };
  }
}

// Only provider reads are shared. Each subscription still validates its own
// cursor, applies its own filters and gets an independent result. Keep failures
// too so a single outage never generates ten identical requests in one lease.
function memoRead<A extends unknown[], T>(read: (...args: A) => Promise<T>) {
  const reads = new Map<string, Promise<T>>();
  return (...args: A) => {
    // Arguments are constructed by the scanners above in a fixed order.
    const key = JSON.stringify(args);
    let result = reads.get(key);
    if (!result) {
      result = Promise.resolve().then(() => read(...args));
      reads.set(key, result);
    }
    return result;
  };
}

async function scanGroup<W extends Watch & { api_key_id?: string; provider?: string }>(
  watches: W[],
  scan: (watch: W, now: number) => Promise<WatchScanResult>,
): Promise<WatchScanResult[]> {
  // The database limits a credential to ten watches. Never share a session
  // across mailboxes or credentials, even on a malformed batch.
  const first = watches[0];
  if (watches.length > 10 || watches.some(w =>
    w.inbox_id !== first.inbox_id || w.api_key_id !== first.api_key_id || w.provider !== first.provider
  )) return watches.map(() => ({ ok: false, error: "watch_invalid_group" }));
  const now = Date.now();
  const results: WatchScanResult[] = [];
  for (const watch of watches) {
    // One IMAP socket has one response stream.
    results.push(await scan(watch, now));
  }
  return results;
}

export function scanImapWatchGroup(watches: Watch[], client: Client): Promise<WatchScanResult[]> {
  const shared: Client = {
    mailboxStatus: memoRead(client.mailboxStatus.bind(client)),
    uidSearch: memoRead(client.uidSearch.bind(client)),
    fetchSummaries: memoRead(client.fetchSummaries.bind(client)),
  };
  return scanGroup(watches, (watch, now) => scanImapEmailWatch(watch, shared, now));
}
