// Gmail checkpoints refer to mailbox changes, not search pages or the Date
// header. Only opaque identifiers and timestamps are persisted. One commit
// never exceeds the 100-message SQL limit, even for a single history record.
import { parseMailbox } from "./address-header.ts";
import { isEmailWatchFilters, type WatchScanResult } from "./email-watch-scan.ts";

type Watch = {
  inbox_id: string; workspace_id: string; api_key_id: string;
  created_at: string; filters: unknown; cursor: Record<string, unknown>;
};
type Get = (path: string) => Promise<Response>;
type Data = Record<string, unknown>;
type Read = (path: string) => Promise<Data | null>;
const pageSize = 100;
const parallel = 4;

export function gmailWatchClient(token: string): Get {
  return path => fetch("https://gmail.googleapis.com/gmail/v1/users/me" + path, {
    headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10_000), redirect: "error",
  });
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Incomplete Gmail watch response");
}
function object(value: unknown): value is Data {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function id(value: unknown) {
  check(typeof value === "string" && /^[a-z0-9_-]{1,256}$/i.test(value));
  return value;
}
function history(value: unknown) {
  check(typeof value === "string" && /^\d{1,32}$/.test(value));
  return value;
}
function token(value: unknown) {
  if (value === undefined) return "";
  check(typeof value === "string" && value.length && JSON.stringify(value).length <= 1600 && /^[!-~]+$/.test(value));
  return value;
}
function reader(get: Get): Read {
  const cache = new Map<string, Promise<Data | null>>();
  async function read(path: string) {
    const response = await get(path);
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404 || (response.status === 400 && path.includes("pageToken="))) return null;
      throw new Error("Gmail watch unavailable");
    }
    const data: unknown = await response.json();
    check(object(data) && !data.error);
    return data;
  }
  return path => {
    const task = cache.get(path) ?? read(path);
    cache.set(path, task);
    return task;
  };
}

async function checkpoint(read: Read, now: number) {
  const profile = await read("/profile?fields=historyId");
  return { provider: "gmail", historyId: history(profile?.historyId), through: now };
}
export function initialGmailWatchCursor(get: Get) {
  return checkpoint(reader(get), Math.floor(Date.now() / 1000));
}

function listPath(since: number, until: number, attachment?: boolean, page = "", limit = pageSize) {
  const flag = attachment === undefined ? "" : attachment ? " has:attachment" : " -has:attachment";
  const params = new URLSearchParams({
    labelIds: "INBOX", maxResults: String(limit), fields: "messages(id),nextPageToken",
    q: "after:" + (since - 1) + " before:" + until + flag,
  });
  if (page) params.set("pageToken", page);
  return "/messages?" + params;
}
function listIds(data: Data) {
  const messages = data.messages ?? [];
  check(Array.isArray(messages));
  return messages.map(m => id(m?.id));
}

async function scan(w: Watch, read: Read, now: number): Promise<WatchScanResult> {
  const { cursor: c, filters } = w;
  const created = Date.parse(w.created_at);
  const first = Math.floor(created / 1000);
  if (!isEmailWatchFilters(filters)) return { ok: false, error: "watch_invalid_filters" };
  if (!(first > 0 && first <= now) || (Object.keys(c).length && c.provider !== "gmail")) {
    return { ok: false, error: "watch_invalid_cursor" };
  }
  // Old time-window cursors can be midway through a split. Replaying the
  // overlap is safe because inserted IDs are unique per watch.
  const through = c.through ?? c.since ?? first;
  check(typeof through === "number" && Number.isSafeInteger(through) && through > 0 && through <= now);
  const page = token(c.page);
  let ids: string[] = [];
  let next: Data | undefined;
  let more = false;
  let resume = c;
  if (c.historyId && !c.backfill) {
    const params = new URLSearchParams({
      startHistoryId: history(c.historyId), historyTypes: "messageAdded", maxResults: String(pageSize),
      fields: "historyId,nextPageToken,history(id,messagesAdded(message(id)))",
    });
    if (page) params.set("pageToken", page);
    const data = await read("/history?" + params);
    if (data) {
      const latest = history(data.historyId);
      const records = data.history ?? [];
      check(Array.isArray(records) && records.length <= pageSize);
      const added = records.flatMap(record => {
        check(Array.isArray(record?.messagesAdded));
        return record.messagesAdded.map((entry: Data) => {
          check(object(entry.message));
          return id(entry.message.id);
        });
      });
      const unique = [...new Set<string>(added)];
      const offset = c.offset ?? 0;
      check(typeof offset === "number" && Number.isSafeInteger(offset) && offset >= 0 && offset <= unique.length);
      ids = unique.slice(offset, offset + pageSize);
      const after = token(data.nextPageToken);
      const anchor = { provider: "gmail", through, historyId: c.historyId, began: c.began ?? now };
      if (offset + ids.length < unique.length) {
        next = { ...anchor, ...(page && { page }), offset: offset + ids.length };
      } else if (after) {
        check(page !== after);
        next = { ...anchor, page: after };
      } else {
        next = { provider: "gmail", historyId: latest, through: anchor.began };
      }
      more = !!next.page || !!next.offset;
    }
  }
  if (!next) {
    // Expired history (404), invalid page token, or pre-history deployment.
    // Anchor BEFORE listing so arrivals while paging are in the next delta.
    const since = Math.max(first, through - 900);
    const anchor = c.backfill ? { provider: "gmail", through, historyId: history(c.historyId), began: c.began }
      : { ...await checkpoint(read, now), through, began: now };
    const began = anchor.began;
    check(typeof began === "number" && Number.isSafeInteger(began) && began >= since && began <= now);
    const continuation = c.backfill ? page : "";
    resume = { ...anchor, backfill: true, ...(continuation && { page: continuation }) };
    const data = await read(listPath(since, began + 1, undefined, continuation));
    if (!data && continuation) {
      return { ok: true, cursor: { ...anchor, backfill: true }, messageIds: [], hasMore: true };
    }
    check(data);
    ids = [...new Set(listIds(data))];
    check(ids.length <= pageSize);
    const after = token(data.nextPageToken);
    check(!after || after !== continuation);
    more = !!after;
    next = more ? { ...anchor, backfill: true, page: after } : { provider: "gmail", historyId: anchor.historyId, through: began };
  }

  const matches = new Map<string, number>();
  for (let i = 0; i < ids.length; i += parallel) {
    const batch = ids.slice(i, i + parallel);
    const results = await Promise.allSettled(batch.map(async key => {
      const msg = await read("/messages/" + key +
        "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&fields=id,internalDate,labelIds,payload(headers)");
      if (!msg) return; // Deleted between the history read and metadata lookup.
      check(msg.id === key);
      // Gmail can omit an empty repeated field for mail with no labels.
      if (msg.labelIds === undefined) {
        check(Number.isSafeInteger(Number(msg.internalDate)) && Number(msg.internalDate) > 0);
        return;
      }
      check(Array.isArray(msg.labelIds));
      if (!msg.labelIds.includes("INBOX")) return;
      const date = Number(msg.internalDate);
      check(Number.isSafeInteger(date) && date > 0 && object(msg.payload));
      if (date < created) return;
      const headers = msg.payload.headers ?? [];
      check(Array.isArray(headers));
      const field = (name: string) => String(headers.find(h => h.name.toLowerCase() === name)?.value ?? "");
      if (filters.from && filters.from.trim().toLowerCase() !== parseMailbox(field("from"), "none").email.toLowerCase()) return;
      if (filters.subject && !field("subject").toLowerCase().includes(filters.subject.trim().toLowerCase())) return;
      matches.set(key, Math.floor(date / 1000));
    }));
    check(results.every(r => r.status === "fulfilled"));
  }
  if (filters.has_attachment !== undefined && matches.size) {
    // Gmail metadata omits nested MIME parts. Require a positive index hit
    // on one side. Absence from both searches can mean delayed indexing.
    // Resume large ranges by token. Never use saved bits for a changed cohort.
    const keys = ids.filter(key => matches.has(key));
    const low = Math.min(...matches.values()), high = Math.max(...matches.values()) + 1;
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([low, high, keys])));
    const digest = btoa(String.fromCharCode(...new Uint8Array(hash)));
    const saved = object(c.index) && c.index.digest === digest ? c.index : null;
    let p = token(saved?.page);
    let positive = saved ? saved.positive === true : true;
    const bits = saved ? String(saved.bits).split("") : Array<string>(keys.length).fill("?");
    check(bits.length === keys.length && bits.every(bit => ["?", "1", "0"].includes(bit)));
    // An expired token or a late index entry on an earlier page requires
    // replaying the search without advancing the underlying history.
    const restartIndex = (): WatchScanResult => {
      const { index: _, ...restart } = resume;
      return { ok: true, cursor: restart, messageIds: [], hasMore: true };
    };
    for (let attempt = 0; attempt < 4; attempt++) {
      const data = await read(listPath(low, high, positive, p, 500));
      if (!data && p) return restartIndex();
      check(data);
      const found = new Set(listIds(data));
      keys.forEach((key, i) => { if (found.has(key)) bits[i] = positive ? "1" : "0"; });
      if (!bits.includes("?")) break;
      const after = token(data.nextPageToken);
      check(!after || after !== p);
      if (!after && !positive) {
        if (saved) return restartIndex();
        return { ok: false, error: "watch_incomplete_search" };
      }
      if (!after) positive = false;
      p = after;
    }
    if (bits.includes("?")) {
      const index = { digest, positive, bits: bits.join(""), ...(p && { page: p }) };
      // Freeze a legacy recovery page across retries, including its anchor.
      return { ok: true, cursor: { ...resume, index }, messageIds: [], hasMore: true };
    }
    keys.forEach((key, i) => { if ((bits[i] === "1") !== filters.has_attachment) matches.delete(key); });
  }
  return { ok: true, cursor: next, messageIds: ids.filter(key => matches.has(key)), hasMore: more };
}

export async function scanGmailWatchGroup(watches: Watch[], get: Get, nowMs = Date.now()): Promise<WatchScanResult[]> {
  const first = watches[0];
  if (watches.length > 10 || watches.some(w => w.inbox_id !== first.inbox_id ||
    w.api_key_id !== first.api_key_id || w.workspace_id !== first.workspace_id)) {
    return watches.map(() => ({ ok: false, error: "watch_invalid_group" }));
  }
  const read = reader(get);
  const results: WatchScanResult[] = [];
  for (const w of watches) {
    try {
      results.push(await scan(w, read, Math.floor(nowMs / 1000)));
    } catch {
      results.push({ ok: false, error: "watch_scan_failed" });
    }
  }
  return results;
}
