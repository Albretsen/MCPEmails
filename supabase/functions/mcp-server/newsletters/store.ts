/** The rows newsletters are kept in, and opening an account on its platform. */
import type {
  Audience, CampaignSummary, ListInfo, NewsletterStatus, PlatformClient, PlatformId, PlatformSecret, RequestStatus, Sender, Totals,
} from "./contract.ts";
import { PlatformError } from "./contract.ts";
import type { Deps } from "./core.ts";
import { openPlatform } from "./platforms/index.ts";
import { practiceAllowed } from "./rollout.ts";

/** A copy of what the platform said, with an age: some allow only 100 questions an hour. */
export interface Overview {
  lists: ListInfo[];
  senders: Sender[];
  recent: CampaignSummary[];
}

export interface ConnectionRow {
  id: string;
  workspace_id: string;
  platform: PlatformId;
  account_id: string;
  account_name: string;
  secret: string;
  status: "active" | "expired";
  can_schedule: boolean;
  platform_can_schedule: boolean | null;
  platform_plan: string | null;
  new_apps: boolean;
  time_zone: string;
  business_name: string | null;
  postal_address: string | null;
  reason: string | null;
  logo_url: string | null;
  brand_color: string | null;
  overview: Overview | null;
  overview_at: string | null;
  revision: string;
  created_at: string;
}

export interface NewsletterDbRow {
  id: string;
  workspace_id: string;
  connection_id: string;
  platform_id: string;
  edit_url: string | null;
  status: NewsletterStatus;
  subject: string;
  preview_text: string;
  body: string;
  own_html: boolean;
  /** Statements the app itself said nobody had told it. */
  unconfirmed: string[];
  language: string;
  list_id: string;
  list_name: string;
  part_id: string | null;
  part_name: string | null;
  people: number | null;
  from_name: string;
  from_email: string;
  reply_to: string;
  /**
   * The fingerprint of the draft as we last saw it at the platform. While
   * somebody writes to the draft it is a mark instead: see `isMark`.
   */
  platform_hash: string;
  look_hash: string | null;
  send_at: string | null;
  sent_at: string | null;
  totals: Totals | null;
  totals_at: string | null;
  test_to: string | null;
  test_at: string | null;
  test_hash: string | null;
  next_check_at: string | null;
  created_by: string | null;
  created_by_key: string | null;
  app_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface RequestRow {
  id: string;
  workspace_id: string;
  connection_id: string;
  kind: "send" | "unsubscribe";
  newsletter_id: string | null;
  status: RequestStatus;
  asked_hash: string | null;
  asked: Record<string, string>;
  /** The fingerprint of what the person approved. "Approved by" is only true of this. */
  approved_hash: string | null;
  list_id: string;
  list_name: string;
  part_id: string | null;
  part_name: string | null;
  people: number | null;
  send_at: string | null;
  expires_at: string;
  payload: string | null;
  asked_by: string | null;
  app_name: string | null;
  decided_by: string | null;
  decided_at: string | null;
  note: string | null;
  failure: string | null;
  /** When we noticed that something a person approved is not going out after all. */
  dropped_at: string | null;
  /** A removal, person by person: `people` stays the number that was asked for. */
  removed: number;
  not_found: number;
  created_at: string;
  updated_at: string;
}

type Answer = PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;

/** Thrown for a failed query. Carries the code only: messages can hold row values. */
export class StoreError extends Error {
  readonly code: string | null;
  constructor(code: string | null) {
    super(`newsletters: database ${code ?? "error"}`);
    this.name = "StoreError";
    this.code = code;
  }
}

export async function many<T>(query: Answer): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new StoreError(error.code ?? null);
  return (data ?? []) as T[];
}

/** For `.maybeSingle()` and `.single()`. */
export async function one<T>(query: Answer): Promise<T | null> {
  const { data, error } = await query;
  if (error) throw new StoreError(error.code ?? null);
  return (data ?? null) as T | null;
}

export const audienceOf = (row: { list_id: string; part_id: string | null }): Audience =>
  ({ listId: row.list_id, partId: row.part_id });

export async function openConnection(deps: Deps, row: ConnectionRow): Promise<PlatformClient> {
  return openSecret(deps, row.platform, JSON.parse(await deps.decrypt(row.secret)) as PlatformSecret, async (next) => {
    const stored = await deps.encrypt(JSON.stringify(next));
    const revision = crypto.randomUUID();
    const saved = await many(deps.db.from("newsletter_connections")
      .update({ secret: stored, revision }).eq("id", row.id).eq("revision", row.revision).select("id"));
    if (saved.length) {
      row.secret = stored;
      row.revision = revision;
      return next;
    }
    // Another process renewed the sign-in first. Its token is the living one.
    const current = await one<ConnectionRow>(deps.db.from("newsletter_connections").select("*").eq("id", row.id).maybeSingle());
    if (!current) throw new PlatformError(row.platform, "reconnect");
    row.secret = current.secret;
    row.revision = current.revision;
    return JSON.parse(await deps.decrypt(current.secret)) as PlatformSecret;
  });
}

export function openSecret(
  deps: Deps, platform: PlatformId, secret: PlatformSecret, renewed?: (next: PlatformSecret) => Promise<PlatformSecret>,
): PlatformClient {
  // Refused here as well as in the rollout: a pretend send must never look real to a customer.
  if (platform === "practice" && !practiceAllowed(deps.appUrl)) throw new PlatformError(platform, "refused", "not available");
  return openPlatform(platform, secret, {
    fetch: deps.fetch,
    now: deps.now,
    env: deps.env,
    renewed,
    practice: {
      read: async (account) =>
        (await one<{ data: unknown }>(deps.db.from("newsletter_practice").select("data").eq("account_id", account).maybeSingle()))?.data ?? null,
      write: async (account, data) => {
        await many(deps.db.from("newsletter_practice")
          .upsert({ account_id: account, data, updated_at: deps.now().toISOString() }).select("account_id"));
      },
    },
  });
}

export async function connectionsOf(deps: Deps, workspaceId: string): Promise<ConnectionRow[]> {
  return await many<ConnectionRow>(deps.db.from("newsletter_connections").select("*")
    .eq("workspace_id", workspaceId).order("created_at", { ascending: true }).limit(50));
}

export async function connectionById(deps: Deps, workspaceId: string, id: string): Promise<ConnectionRow | null> {
  return await one<ConnectionRow>(deps.db.from("newsletter_connections").select("*")
    .eq("workspace_id", workspaceId).eq("id", id).maybeSingle());
}

/** The open request, or else the newest one. */
export async function lastRequest(deps: Deps, newsletterId: string): Promise<RequestRow | null> {
  return (await many<RequestRow>(deps.db.from("newsletter_requests").select("*")
    .eq("newsletter_id", newsletterId).order("created_at", { ascending: false }).limit(1)))[0] ?? null;
}

/**
 * Changes a row only while it still is in one of `from`. Null: somebody else
 * was faster, and nothing was written. Every state change goes through here.
 */
export async function moveRequest(
  deps: Deps, id: string, from: RequestStatus[], change: Partial<RequestRow>,
): Promise<RequestRow | null> {
  return (await many<RequestRow>(deps.db.from("newsletter_requests")
    .update({ ...change, updated_at: deps.now().toISOString() }).eq("id", id).in("status", from).select("*")))[0] ?? null;
}

/** With `hash` also only while the draft is still the one we know: nobody writes to it, and nobody did. */
export async function moveNewsletter(
  deps: Deps, id: string, from: NewsletterStatus[], change: Partial<NewsletterDbRow>, hash?: string,
): Promise<NewsletterDbRow | null> {
  let query = deps.db.from("newsletters")
    .update({ ...change, updated_at: deps.now().toISOString() }).eq("id", id).in("status", from);
  if (hash !== undefined) query = query.eq("platform_hash", hash);
  return (await many<NewsletterDbRow>(query.select("*")))[0] ?? null;
}

// ── Who is writing to a draft ───────────────────────────────────────────────
//
// While we write to a draft, `platform_hash` holds a mark instead of its
// fingerprint: `writing:<random>:<fingerprint before>`. The random part makes it
// a lock. When the write has no clear end it becomes `written:…`, and the next
// look finds out whether the platform holds the new version or still the old one.

export const writingMark = (before: string): string => `writing:${crypto.randomUUID()}:${hashBefore(before)}`;
export const writtenMark = (mark: string): string => mark.replace(/^writing:/, "written:");
/** Not a fingerprint, so nothing may be concluded from comparing it with one. */
export const isMark = (hash: string): boolean => hash.startsWith("writing:") || hash.startsWith("written:");
/** Whether two marks are of the same write. */
export const sameWrite = (a: string | null, b: string): boolean => !!a && isMark(a) && isMark(b) && a.split(":")[1] === b.split(":")[1];
/** What the platform held before that write. Empty: a new draft. */
export const hashBefore = (hash: string): string => isMark(hash) ? hash.split(":")[2] ?? "" : hash;

/** Whether somebody is writing to the draft at this moment. A writer that was killed counts for two minutes. */
export function beingWritten(deps: Deps, row: NewsletterDbRow): boolean {
  return row.platform_hash.startsWith("writing:") && Date.parse(row.updated_at) > deps.now().getTime() - 2 * 60_000;
}

/** For the workspace's audit log. A failed line never undoes what was done. */
export async function audit(
  deps: Deps, workspaceId: string, userId: string | null, kind: string, target: string | null, details: Record<string, unknown> = {},
): Promise<void> {
  try {
    await deps.db.from("workspace_audit_events").insert({
      workspace_id: workspaceId, actor_user_id: userId, kind, target: target?.slice(0, 320) ?? null, details,
    });
  } catch {
    console.error("[newsletters] audit line failed:", kind);
  }
}
