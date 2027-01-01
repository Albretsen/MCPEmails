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
  inbox_id: string;
  created_at: string;
  filters: unknown;
  cursor: unknown;
}

export type WatchScanResult =
  | { ok: true; cursor: Record<string, unknown>; messageIds: string[]; hasMore: boolean }
  | { ok: false; error: string };

const PAGE = 100;
const OVERLAP_SECONDS = 15 * 60;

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

function second(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * HTTP providers use receive timestamps. Scan fixed [since, until) intervals
 * at whole-second precision and replay a short overlap for delayed indexing.
 * If a page overflows, bisect its time interval. Mutable numeric offsets can
 * skip mail on deletion and Graph can only fetch its first 1000 matches.
 * A split never moves the completed boundary past an unread page.
 */
export async function scanEmailWatch(
  watch: Watch & { provider: string },
  search: (args: Record<string, unknown>) => Promise<unknown>,
  nowMs = Date.now(),
): Promise<WatchScanResult> {
  const { filters, provider, cursor } = watch;
  if (!isEmailWatchFilters(filters)) return { ok: false, error: "watch_invalid_filters" };
  if (provider !== "gmail" && provider !== "outlook") return { ok: false, error: "watch_unsupported_provider" };
  const createdMs = Date.parse(watch.created_at);
  const first = Math.floor(createdMs / 1000);
  const now = Math.floor(nowMs / 1000);
  const invalid = { ok: false, error: "watch_invalid_cursor" } as const;
  if (!record(cursor) || !second(first) || !second(now) || now < first) return invalid;
  let since = first;
  let until = now;
  let target = now;
  if (Object.keys(cursor).length) {
    if (cursor.provider !== provider) return invalid;
    if ("through" in cursor) {
      if (!second(cursor.through) || cursor.through < first || cursor.through > now) return invalid;
      since = Math.max(first, cursor.through - OVERLAP_SECONDS);
    } else {
      if (!second(cursor.since) || !second(cursor.until) || !second(cursor.target)) return invalid;
      ({ since, until, target } = cursor);
      if (since < first || since >= until || until > target || target > now) return invalid;
    }
  }
  if (since === until) return { ok: true, cursor, messageIds: [], hasMore: false };

  // Gmail's structured dates round to calendar days. Only server-generated
  // integers and fixed operators reach its native query. Use its attachment
  // index because the metadata response can omit nested MIME parts.
  const attachment = filters.has_attachment === undefined ? "" : filters.has_attachment ? " has:attachment" : " -has:attachment";
  const times = provider === "gmail"
    ? { query: `after:${since - 1} before:${until}${attachment}` }
    : { since: new Date(since * 1000).toISOString(), before: new Date(until * 1000).toISOString() };
  let response: unknown;
  try {
    response = await search({ inbox_id: watch.inbox_id, include_folders: ["INBOX"], ...times, limit: PAGE, offset: 0 });
  } catch {
    return { ok: false, error: "watch_scan_failed" };
  }
  if (!record(response) || response.logStatus !== "success" || !record(response.result) || response.result.isError) {
    return { ok: false, error: "watch_scan_failed" };
  }
  const result = response.result.structuredContent;
  const incomplete = { ok: false, error: "watch_incomplete_search" } as const;
  if (!record(result) || !Array.isArray(result.messages) || result.messages.length > PAGE ||
    typeof result.has_more !== "boolean" || result.notes || result.incompletePreview ||
    result.unapplied_criteria || result.scan_truncated) return incomplete;
  if (result.has_more) {
    if (until - since <= 1) return { ok: false, error: "watch_window_overflow" };
    const midpoint = since + Math.floor((until - since) / 2);
    return { ok: true, cursor: { provider, since, until: midpoint, target }, messageIds: [], hasMore: true };
  }
  if (result.total_is_estimate === false && typeof result.total === "number" && result.total > result.messages.length) {
    return incomplete;
  }

  const ids = new Set<string>();
  for (const row of result.messages) {
    if (!record(row) || typeof row.id !== "string" || !row.id || new TextEncoder().encode(row.id).length > 2048 ||
      typeof row.date !== "string" || !Number.isFinite(Date.parse(row.date)) ||
      !record(row.from) || typeof row.from.email !== "string" || typeof row.subject !== "string" ||
      (provider === "outlook" && filters.has_attachment !== undefined && typeof row.has_attachments !== "boolean")) {
      return { ok: false, error: "watch_missing_metadata" };
    }
    const received = Date.parse(row.date);
    if (received < Math.max(createdMs, since * 1000) || received >= until * 1000) continue;
    const hasAttachment = provider === "gmail" ? filters.has_attachment : row.has_attachments === true;
    if (matches(filters, row.from.email, row.subject, hasAttachment)) ids.add(row.id);
  }
  return {
    ok: true,
    cursor: until < target ? { provider, since: until, until: target, target } : { provider, through: target },
    messageIds: [...ids],
    hasMore: until < target || target < now,
  };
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
    // One IMAP socket has one response stream. HTTP calls are serial too so
    // different time windows cannot multiply worker-level concurrency.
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

export function scanHttpWatchGroup(
  watches: (Watch & { provider: string })[],
  search: (args: Record<string, unknown>) => Promise<unknown>,
): Promise<WatchScanResult[]> {
  // The exact query includes Gmail's positive or negative attachment operator.
  // Graph metadata is filtered locally and can share the unfiltered page.
  const shared = memoRead(search);
  return scanGroup(watches, (watch, now) => scanEmailWatch(watch, shared, now));
}
