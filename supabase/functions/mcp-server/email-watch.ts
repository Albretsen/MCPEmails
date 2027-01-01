// Staging pilot. Only the creator's credential can see a watch or consume it.
// The queue holds references. Read content from the provider on demand so a
// revoked grant cannot leave a second copy of someone's mail behind.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isEmailWatchFilters, type WatchScanResult } from "./email-watch-scan.ts";

type Fields = Record<string, unknown>;
type Actor = { id: string; workspace_id: string; inbox_ids: string[] | null; scopes: string[]; directory_grant?: string[] | null; credentialScopeUnavailable?: boolean };
export interface Watch {
  mcp_subscription_id?: string | null;
  id: string;
  workspace_id: string;
  api_key_id: string;
  inbox_id: string;
  filters: Fields;
  cursor: Fields;
  enabled: boolean;
  created_at: string;
  next_check_at: string;
  last_checked_at: string | null;
  last_error: string | null;
  failures: number;
}
export interface WatchItem { id: string; message_id: string }
export type ScanResult = WatchScanResult;

interface Mail {
  start(args: Fields): Promise<{ inbox_id: string; cursor: Fields }>;
  deliver(watch: Watch, items: WatchItem[], extract: boolean): Promise<Fields[]>;
}

export class WatchError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
const invalid = () => new WatchError("watch_invalid_input", "Check the arguments for this email watch action.");
const missing = () => new WatchError("watch_not_found", "This watch is unavailable to this connection.");
const unavailable = () => new WatchError("watch_storage_error", "Could not access the watch queue. Please retry.");
const uuid = (v: unknown): v is string => typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function watchPermitted(key: Actor, write: boolean, inbox?: string) {
  return !key.credentialScopeUnavailable && !key.directory_grant && key.scopes.includes("read:email") &&
    (!write || key.scopes.includes("manage:automations")) &&
    (!inbox || key.inbox_ids === null || key.inbox_ids.includes(inbox));
}

export function parseWatchRequest(tool: string, input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid();
  const args = input as Fields;
  const only = (...allowed: string[]) => {
    if (Object.keys(args).some(k => !allowed.includes(k))) throw invalid();
  };
  const id = args.watch_id;
  if (tool === "email_watch_list") {
    if (id === undefined) {
      only();
      return { action: "list" } as const;
    }
    only("watch_id", "after_item_id", "limit", "extract");
    const after = args.after_item_id;
    const limit = args.limit === undefined ? 10 : args.limit;
    if (!uuid(id) || (after !== undefined && !uuid(after)) ||
      typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 10 ||
      (args.extract !== undefined && typeof args.extract !== "boolean")) throw invalid();
    return { action: "pending", id, after, limit: args.extract ? Math.min(limit, 2) : limit, extract: args.extract === true } as const;
  }
  if (tool !== "email_watch") throw invalid();
  if (args.action === "create") {
    only("inbox_id", "inbox", "action", "from", "subject", "has_attachment");
    const { inbox_id, inbox, action: _, ...filters } = args;
    if ((inbox_id !== undefined && !uuid(inbox_id)) ||
      (inbox !== undefined && (typeof inbox !== "string" || !inbox.trim())) ||
      !isEmailWatchFilters(filters)) throw invalid();
    return { action: "create", filters, args } as const;
  }
  if (!uuid(id)) throw invalid();
  if (args.action === "ack") {
    only("action", "watch_id", "item_ids");
    const ids = args.item_ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 10 || !ids.every(uuid)) throw invalid();
    return { action: "ack", id, ids } as const;
  }
  only("action", "watch_id");
  if (args.action !== "pause" && args.action !== "resume" && args.action !== "delete") throw invalid();
  return { action: args.action, id } as const;
}

function status(w: Watch) {
  return {
    watch_id: w.id, inbox_id: w.inbox_id, filters: w.filters, enabled: w.enabled,
    created_at: w.created_at, last_checked_at: w.last_checked_at,
    next_check_at: w.enabled ? w.next_check_at : null, last_error: w.last_error, failures: w.failures,
  };
}

export async function runEmailWatch(
  db: SupabaseClient, key: Actor, tool: string, input: unknown, mail: Mail,
): Promise<Fields> {
  const write = tool !== "email_watch_list";
  if (!watchPermitted(key, write)) throw missing();
  const op = parseWatchRequest(tool, input);
  const owner = { workspace_id: key.workspace_id, api_key_id: key.id };
  const watches = () => db.from("email_watches").select("*").match(owner).is("mcp_subscription_id", null);
  if (op.action === "create") {
    const initial = await mail.start(op.args);
    if (!watchPermitted(key, true, initial.inbox_id)) throw missing();
    const { data, error } = await db.from("email_watches")
      .insert({ ...owner, ...initial, filters: op.filters }).select("*").single();
    if (error?.code === "23505") {
      // A retried create must not reset a checkpoint or resume a paused watch.
      const existing = await watches().eq("inbox_id", initial.inbox_id).eq("filters", JSON.stringify(op.filters)).maybeSingle();
      if (existing.data) return { ...status(existing.data), created: false };
    }
    if (error?.code === "23514" && error.message.includes("email_watch_limit")) {
      throw new WatchError("watch_limit", "This connection already has ten watches. Delete an unused watch before adding another.");
    }
    if (error || !data) throw unavailable();
    return { ...status(data), created: true };
  }
  if (op.action === "list") {
    const { data, error } = await watches().order("created_at").limit(10);
    if (error) throw unavailable();
    const visible = (data as Watch[]).filter(w => watchPermitted(key, false, w.inbox_id));
    return { watches: await Promise.all(visible.map(async w => {
      const pending = await db.from("email_watch_items").select("id", { count: "exact", head: true })
        .eq("watch_id", w.id).is("acknowledged_at", null);
      if (pending.error) throw unavailable();
      return { ...status(w), pending: pending.count };
    })) };
  }
  const found = await watches().eq("id", op.id).maybeSingle();
  if (found.error) throw unavailable();
  const w: Watch | null = found.data;
  if (!w || !watchPermitted(key, write, w.inbox_id)) throw missing();
  const scope = { ...owner, id: w.id };
  if (op.action === "delete") {
    const removed = await db.from("email_watches").delete().match(scope);
    if (removed.error) throw unavailable();
    return { watch_id: w.id, deleted: true };
  }
  if (op.action === "pause" || op.action === "resume") {
    const enabled = op.action === "resume";
    if (w.enabled === enabled) return status(w);
    const change = { enabled, leased_until: null, lease_token: null, next_check_at: new Date().toISOString() };
    const updated = await db.from("email_watches").update(change).match(scope).select("*").single();
    if (updated.error || !updated.data) throw unavailable();
    return status(updated.data);
  }
  if (op.action === "ack") {
    const updated = await db.from("email_watch_items").update({ acknowledged_at: new Date().toISOString() })
      .eq("watch_id", w.id).in("id", op.ids).is("acknowledged_at", null).select("id");
    if (updated.error) throw unavailable();
    return { watch_id: w.id, newly_acknowledged: updated.data.length };
  }
  if (op.action !== "pending") throw invalid();
  let query = db.from("email_watch_items").select("id,message_id")
    .eq("watch_id", w.id).is("acknowledged_at", null);
  if (op.after) {
    const anchor = await db.from("email_watch_items").select("created_at")
      .eq("watch_id", w.id).eq("id", op.after).maybeSingle();
    if (anchor.error) throw unavailable();
    if (!anchor.data) throw new WatchError("watch_invalid_page", "Restart the pending list without after_item_id.");
    const at = new Date(anchor.data.created_at).toISOString();
    // Keep the database timestamp's microseconds when paging a batch.
    const stamp = /^\d{4}-\d\d-\d\dT[\d:.+Z-]+$/.test(anchor.data.created_at) ? anchor.data.created_at : at;
    query = query.or(`created_at.gt.${stamp},and(created_at.eq.${stamp},id.gt.${op.after})`);
  }
  const page = await query.order("created_at").order("id").limit(op.limit + 1);
  if (page.error) throw unavailable();
  const items = page.data.slice(0, op.limit);
  const more = page.data.length > op.limit;
  return {
    ...status(w), items: items.length ? await mail.deliver(w, items, op.extract) : [],
    has_more: more, next_after_item_id: more ? items[items.length - 1].id : null,
  };
}

// Bound concurrent mailbox sessions per worker. SQL also limits active
// groups across isolates. Only share reads within the same authority.
export async function dispatchEmailWatches(db: SupabaseClient, scan: (group: Watch[]) => Promise<ScanResult[]>) {
  const began = Date.now();
  let checked = 0, failed = 0, groups = 0, oldestLag = 0;
  // Take another wave only after completing a full one. Never reserve work
  // ahead of available connections or keep one isolate draining indefinitely.
  for (let wave = 0; wave < 4; wave++) {
    const batch = await scanWave(db, scan);
    checked += batch.checked;
    failed += batch.failed;
    groups += batch.groups;
    oldestLag = Math.max(oldestLag, batch.oldestLag);
    if (batch.groups < 3 || Date.now() - began >= 8000) break;
  }
  if (checked) console.info("[email-watch] scan", {
    checked, groups, failed, elapsed_ms: Date.now() - began, oldest_lag_ms: oldestLag,
  });
  return Response.json({ checked, failed });
}

async function scanWave(db: SupabaseClient, scan: (group: Watch[]) => Promise<ScanResult[]>) {
  const lease = await db.rpc("lease_email_watch_groups", { p_limit: 3 });
  if (lease.error || !Array.isArray(lease.data)) throw unavailable();
  type Claim = Watch & { lease_token: string };
  const groups = new Map<string, Claim[]>();
  for (const w of lease.data as Claim[]) {
    const id = JSON.stringify([w.workspace_id, w.api_key_id, w.inbox_id]);
    const group = groups.get(id) ?? [];
    group.push(w);
    groups.set(id, group);
  }
  const began = Date.now();
  let failed = 0;
  await Promise.all([...groups.values()].map(async group => {
    let results: ScanResult[] = [];
    try { results = await scan(group); }
    catch { /* No checkpoint advance on provider failure. */ }
    // A slow or rejected commit must not leave the other watches stranded.
    for (const [index, w] of group.entries()) {
      const result = results.length === group.length ? results[index] : undefined;
      try {
        const done = await db.rpc("finish_email_watch", {
          p_watch_id: w.id, p_lease_token: w.lease_token,
          p_cursor: result?.ok ? result.cursor : w.cursor,
          p_message_ids: result?.ok ? result.messageIds : [],
          p_error: result?.ok ? null : result?.error ?? "watch_scan_failed", p_more: result?.ok ? result.hasMore : false,
        });
        if (done.error || !result?.ok || done.data < 0) failed++;
      } catch { failed++; }
    }
  }));
  return {
    checked: lease.data.length, groups: groups.size, failed,
    oldestLag: Math.max(0, ...lease.data.map((row: Claim) => began - Date.parse(row.next_check_at))),
  };
}
