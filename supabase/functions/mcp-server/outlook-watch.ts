// Graph returns immutable IDs with graphFetch and $filter. Keep the time
// window fixed while walking the opaque @odata.nextLink, even for a burst
// with the same receivedDateTime. The queue commits each page and cursor
// together and deduplicates immutable IDs on replay.
import { isEmailWatchFilters, type WatchScanResult } from "./email-watch-scan.ts";

interface Watch {
  inbox_id: string;
  api_key_id?: string;
  workspace_id?: string;
  created_at: string;
  cursor: unknown;
  filters: unknown;
}

type Page = { through: number; replayed: number; until: number; replay: boolean; next?: string };
type FetchPage = (path: string) => Promise<Response>;
type Read = (path: string) => Promise<{ status: number; data: unknown }>;

const DELAY = 900;
const PAGE_SIZE = 100;
const invalid = { ok: false, error: "watch_invalid_cursor" } as const;
const incomplete = { ok: false, error: "watch_incomplete_search" } as const;
const failed = { ok: false, error: "watch_scan_failed" } as const;

function record(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function bounded(x: unknown, min: number, max: number): x is number {
  return typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max;
}

// graphFetch also enforces the connection's own mailbox, including delegated
// accounts. Only persist Graph Inbox continuations. Never rebuild a skip token.
function continuation(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 3600 || /[\s\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.origin === "https://graph.microsoft.com" && !url.username && !url.password &&
      !url.hash && !!url.search &&
      /^\/v1\.0\/(me|users\/[^/]+)\/mailfolders\/inbox\/messages$/i.test(decodeURIComponent(url.pathname));
  } catch {
    return false;
  }
}

// Give newly arrived mail a fast pass. A separate delayed pass covers late
// indexing once per message, without reading the last 15 minutes every minute.
function windowFor(cursor: unknown, first: number, now: number): Page | null {
  if (!record(cursor) || !bounded(first, 1, now)) return null;
  if (!Object.keys(cursor).length) return { through: first, replayed: first, until: now, replay: false };
  if (cursor.provider !== "outlook") return null;
  if (!("through" in cursor)) {
    // A pre-upgrade bisected window. Resume the entire unfinished suffix.
    if (!bounded(cursor.since, first, now) || !bounded(cursor.until, cursor.since + 1, now) ||
      !bounded(cursor.target, cursor.until, now)) return null;
    return { through: cursor.since, replayed: Math.max(first, cursor.since - DELAY), until: now, replay: false };
  }
  const { through, replayed, next, until, replay } = cursor;
  if (!bounded(through, first, now)) return null;
  // Old completed cursors used a rolling overlap. Preserve their last window.
  if (replayed === undefined && next === undefined) {
    const since = Math.max(first, through - DELAY);
    return { through: since, replayed: since, until: now, replay: false };
  }
  if (!bounded(replayed, first, through)) return null;
  if (next !== undefined) {
    if (!continuation(next) || typeof replay !== "boolean" ||
      !bounded(until, (replay ? replayed : through) + 1, replay ? through - DELAY : now)) return null;
    return { through, replayed, until, replay, next };
  }
  const due = through - DELAY;
  if (due - replayed >= 60 && now - through < 60) return { through, replayed, until: due, replay: true };
  return { through, replayed, until: now, replay: false };
}

function initialPath(since: number, until: number): string {
  const iso = (t: number) => new Date(t * 1000).toISOString();
  const params = new URLSearchParams({
    $select: "id,receivedDateTime,subject,from,hasAttachments",
    $filter: `receivedDateTime ge ${iso(since)} and receivedDateTime lt ${iso(until)}`,
    $orderby: "receivedDateTime asc",
    $top: String(PAGE_SIZE),
  });
  return "/me/mailFolders/inbox/messages?" + params;
}

async function scan(w: Watch, read: Read, now: number): Promise<WatchScanResult> {
  const f = w.filters;
  if (!isEmailWatchFilters(f)) return { ok: false, error: "watch_invalid_filters" };
  const created = Date.parse(w.created_at);
  const page = windowFor(w.cursor, Math.floor(created / 1000), now);
  if (!page) return invalid;
  const { through, replayed, replay, until, next } = page;
  const since = replay ? replayed : through;
  const base = { provider: "outlook", through, replayed };
  if (since === until) return { ok: true, cursor: base, messageIds: [], hasMore: false };
  const { status, data } = await read(next ?? initialPath(since, until));
  if (next && (status === 400 || status === 410)) {
    // Expired continuation: retry from the previous completed frontier.
    return { ok: true, cursor: base, messageIds: [], hasMore: true };
  }
  if (status !== 200) return failed;
  if (!record(data) || !Array.isArray(data.value) || data.value.length > PAGE_SIZE) return incomplete;
  const link = data["@odata.nextLink"];
  if (link !== undefined && (!continuation(link) || link === next)) return incomplete;
  const ids = new Set<string>();
  for (const row of data.value) {
    if (!record(row) || typeof row.id !== "string" || !row.id || new TextEncoder().encode(row.id).length > 2048 ||
      typeof row.receivedDateTime !== "string" || typeof row.hasAttachments !== "boolean") return incomplete;
    const received = Date.parse(row.receivedDateTime);
    if (!Number.isFinite(received) || received < since * 1000 || received >= until * 1000) return incomplete;
    if (received < created) continue;
    if (f.from) {
      const address = record(row.from) && record(row.from.emailAddress) ? row.from.emailAddress.address : null;
      if (typeof address !== "string" || address.toLowerCase() !== f.from.trim().toLowerCase()) continue;
    }
    if (f.subject && (typeof row.subject !== "string" || !row.subject.toLowerCase().includes(f.subject.trim().toLowerCase()))) continue;
    if (f.has_attachment !== undefined && f.has_attachment !== row.hasAttachments) continue;
    ids.add(row.id);
  }
  const cursor = link ? { ...base, replay, until, next: link }
    : replay ? { ...base, replayed: until } : { ...base, through: until };
  if (new TextEncoder().encode(JSON.stringify(cursor)).length > 4000) return incomplete;
  const hasMore = !!link || now - cursor.through >= 30 || cursor.through - DELAY - cursor.replayed >= 60;
  return { ok: true, cursor, messageIds: [...ids], hasMore };
}

export async function scanOutlookWatchGroup(
  watches: Watch[], fetchPage: FetchPage, nowMs = Date.now(),
): Promise<WatchScanResult[]> {
  const first = watches[0];
  if (watches.length > 10 || watches.some(w => w.inbox_id !== first.inbox_id ||
    w.workspace_id !== first.workspace_id || w.api_key_id !== first.api_key_id)) {
    return watches.map(() => ({ ok: false, error: "watch_invalid_group" }));
  }
  const cache = new Map<string, ReturnType<Read>>();
  const read: Read = path => {
    let result = cache.get(path);
    if (!result) {
      result = Promise.resolve().then(async () => {
        const response = await fetchPage(path);
        if (response.status !== 200) {
          await response.body?.cancel().catch(() => {});
          return { status: response.status, data: null };
        }
        return { status: response.status, data: await response.json() };
      });
      cache.set(path, result);
    }
    return result;
  };
  const results: WatchScanResult[] = [];
  for (const watch of watches) {
    results.push(await scan(watch, read, Math.floor(nowMs / 1000)).catch(() => failed));
  }
  return results;
}
