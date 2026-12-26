// ---------------------------------------------------------------------------
// The phone app's Drafts tab: emails the assistant saved that nobody has sent.
//
// Called by the mobile API in apps/web only (service key, see app.ts), which
// has already verified the person. Nothing is taken on its word beyond who the
// person is: membership, role and mailbox visibility are read again here, from
// the database, on every call. It opens nothing else in this function: the
// `web_client_enabled` gate of every other route is untouched.
//
// WHICH DRAFTS. `draft_lineage` says which drafts this server wrote. It does
// not say that one is still waiting, because people send and delete drafts in
// their mail app. So the lineage picks the candidates and the mailbox itself
// decides: a draft is listed only when the provider still has it in Drafts.
//
// Sending runs the same `draft_send` as everyone else (hold, freeze, limits,
// recipient rule, collision check, ledger), bound to the version on screen.
// ---------------------------------------------------------------------------

import { firstPartyContext } from "../mcp-server/first-party.ts";
import { parseAddressHeader } from "../mcp-server/address-header.ts";
import { DRAFT_REBUILD_MAX_BYTES } from "../mcp-server/file-limits.ts";
import { draftDigest, type DraftReadForSnapshot } from "../mcp-server/draft-send-snapshot.ts";
import type { DraftWriter, ResolvedDraft } from "../mcp-server/draft-lineage.ts";
import {
  applyDraftPatch,
  type DraftEditorProviderInbox,
  type ProviderDraft,
  type ProviderDraftParams,
} from "../mcp-server/mcp-app-drafts.ts";
import { headerText } from "../mcp-server/mime-build.ts";
import { extractAddresses } from "../mcp-server/outbound-allowlist.ts";
import { graphFetch } from "../mcp-server/outlook-graph.ts";
import { collisionMetaOf } from "../mcp-server/reply-collision.ts";
import { decryptStoredToken, encryptForStorage } from "../mcp-server/storage-crypto.ts";
import { normalizePreview, stripHtmlToText } from "../mcp-server/text-extract.ts";
import { neutralizeText } from "../mcp-server/text-safety.ts";
import { settleAfterResponse } from "../mcp-server/request-pipeline.ts";
import type { WorkspaceRole } from "./auth.ts";
import { ApiError, invalidRequest } from "./errors.ts";
import { splitDraft } from "./draft-split.ts";
import { assertReachable, firstPartyFor, type MailEnv, type OpTimings, runExecutor } from "./mail/run.ts";
import type { HealthRow } from "./mail/health.ts";
import type { ApiKeyRow, InboxRow, McpSeam } from "./seam.ts";
import { type Cause, refusalOf, refused } from "./send-refusal.ts";

type StoredDraft = ProviderDraft & DraftReadForSnapshot & { fileAt?: (position: number) => Uint8Array };

type SendState = { status: string; created_at: string };

/** The few tool-layer functions this file uses beyond `McpSeam`. */
export interface DraftSeam extends McpSeam {
  /** The ledger's state for this version under each of the phone's keys, and the open sends of the draft by others. */
  draftSendLedger(
    apiKey: ApiKeyRow,
    inbox: InboxRow,
    keys: string[],
    draft: { ids: string[]; revision: number; since: string | null },
  ): Promise<{ own: (SendState | null)[]; elsewhere: SendState[] }>;
  /** The request digests of all sends of drafts in the workspace that are running or have an unknown outcome. Throws when unsure. */
  unsettledDraftSends(apiKey: ApiKeyRow): Promise<Set<string>>;
  /** Every way a send of these versions could have been asked for, as such digests. */
  draftSendDigests(inbox: InboxRow, versions: { id: string; revisions: number[] }[]): Promise<string[]>;
  /** Whether a send of any of these ids and revisions, by anyone in the workspace, is running or has an unknown outcome. */
  draftSendUnsettled(apiKey: ApiKeyRow, inbox: InboxRow, versions: { id: string; revisions: number[] }[]): Promise<boolean>;
  /** Outlook keeps an id through the send. True closes the line as sent. */
  draftWasSent(apiKey: ApiKeyRow, inbox: InboxRow, line: ResolvedDraft): Promise<boolean>;
  releaseFailedDraftSend(apiKey: ApiKeyRow, key: string): Promise<void>;
  isValidEmailAddress(address: string): boolean;
  readDraftForApproval(inbox: InboxRow, draftId: string): Promise<StoredDraft | null>;
  /** The file at that place of the draft just read, if it still has that name. */
  readDraftFile(inbox: InboxRow, draftId: string, draft: StoredDraft, wanted: { position: number; name: string }): Promise<
    { status: "ok"; bytes: Uint8Array } | { status: "changed" | "too_large" | "unavailable" }
  >;
  /** The same for a page of one mailbox's drafts. Leaves out any that is too large, gone or unreadable. */
  readDraftsForApproval(
    inbox: InboxRow,
    draftIds: string[],
    room: { each: number; left: number },
    found: (draftId: string, draft: StoredDraft) => Promise<void> | void,
  ): Promise<void>;
  resolveDraftLine(apiKey: ApiKeyRow, inboxId: string, draftId: string): Promise<ResolvedDraft>;
  recordDraftLine(
    apiKey: ApiKeyRow,
    inbox: { id: string; provider?: string | null },
    previous: ResolvedDraft | null,
    draftId: string,
    writtenBy: DraftWriter,
  ): Promise<number | null>;
  sendWillBeHeld(inbox: InboxRow, apiKey: ApiKeyRow): boolean;
  trashDraft(apiKey: ApiKeyRow, inbox: InboxRow, draftId: string): Promise<"trashed" | "gone" | "sent">;
  updateDraftForEditor(
    inbox: DraftEditorProviderInbox,
    draftId: string,
    params: ProviderDraftParams,
  ): Promise<{ draft_id: string; updated_at?: string }>;
}

export interface DraftCaller {
  env: MailEnv;
  role: WorkspaceRole;
  timings: OpTimings;
  now?: () => number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 30;
/** Candidates read from the lineage at a time, and how many times per call. */
const BATCH = 500;
const BATCHES = 3;
/** A search looks at this many drafts per call and then hands back a cursor. */
const SCAN = 120;
const SEARCH_STEP = 40;
const MAILBOXES_AT_ONCE = 4;
const MAILBOX_MS = 12_000;
/** The list does not wait longer than this to hear which drafts may already be sent. */
const OPEN_SENDS_MS = 4_000;
const READ_MS = 25_000;
/** A file of up to 25 MB, which Outlook hands over in a second read. */
const FILE_MS = 45_000;
const WRITE_MS = 45_000;
const SEND_MS = 60_000;
/** One send, and how often a person may confirm that it never arrived and send again. */
const SENDS = 5;
/** Past this a send that never reported back has ended. No worker lives that long. */
const RUNNING_MS = 10 * 60_000;
/** How many versions back a warning about an earlier send looks. */
const VERSIONS = 10;
const MAX_BODY = 64 * 1024;
const MAX_DISCARD = 25;
/** Past this the phone cannot show the message as text anyway. */
const MAX_SHOWN = 1_000_000;
/** Drafts read ahead of a tap: how large one message may be, all of them, and one text in the answer. */
const AHEAD_EACH = 512 * 1024;
const AHEAD_ALL = 3 * 1024 * 1024;
const AHEAD_TEXT = 128 * 1024;

// ── small helpers ───────────────────────────────────────────────────────────

class SlowMailbox extends Error {}

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SlowMailbox("mailbox_timeout")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function pooled<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const at = next++;
      out[at] = await run(items[at]);
    }
  }));
  return out;
}

type Problem = "reconnect" | "unavailable";

function problemOf(error: unknown): Problem {
  if (error instanceof ApiError) return error.body.code === "reconnect_required" ? "reconnect" : "unavailable";
  return error instanceof Error &&
      (/^(gmail|outlook|imap|fastmail)_auth_failed$/.test(error.message) || error.name === "ImapAuthError" ||
        error.name === "OutlookNoMailboxError")
    ? "reconnect"
    : "unavailable";
}

const seamOf = (env: MailEnv) => env.mcp as DraftSeam;

/** Run provider work for one mailbox on its pooled connection and cached token. */
function onMailbox<T>(caller: DraftCaller, inboxId: string, work: () => Promise<T>): Promise<T> {
  const context = firstPartyFor(caller.env, { scope: inboxId, flow: {}, human: true, fresh: true, timings: caller.timings });
  return firstPartyContext.run(context, work);
}

// ── mailboxes and candidates ────────────────────────────────────────────────

/** Every mailbox of the workspace this person may see, read now. */
async function mailboxesOf(caller: DraftCaller): Promise<InboxRow[]> {
  const { mcp, apiKey, canSee } = caller.env;
  const { data, error } = await mcp.serviceRoleClient
    .from("inboxes")
    .select(mcp.INBOX_SELECT_COLUMNS)
    .eq("workspace_id", apiKey.workspace_id)
    .is("deleted_at", null)
    .is("parked_at", null);
  if (error || !Array.isArray(data)) throw new Error("inboxes_read_failed");
  const rows = (data as InboxRow[]).filter((row) => row.workspace_id === apiKey.workspace_id && canSee?.(row.id) === true);
  for (const row of rows) caller.env.health?.observe(row as unknown as HealthRow);
  return rows;
}

/** False when the mail server is already known to refuse this login, so it is not asked again. */
function connected(caller: DraftCaller, inbox: InboxRow): boolean {
  try {
    assertReachable(caller.env, inbox.id);
    return inbox.status === "active";
  } catch {
    return false;
  }
}

/** The mailbox, or why it cannot be used right now. Null: not this person's (any more). */
async function mailboxOf(caller: DraftCaller, inboxId: unknown): Promise<InboxRow | null> {
  if (typeof inboxId !== "string" || !UUID_RE.test(inboxId)) throw invalidRequest("inbox_id is required.");
  if (caller.env.canSee?.(inboxId.toLowerCase()) !== true) return null;
  return (await mailboxesOf(caller)).find((row) => row.id === inboxId.toLowerCase()) ?? null;
}

interface Candidate {
  id: string;
  inbox_id: string;
  line_id: string;
  draft_id: string;
  written_at: string;
}

interface Cursor {
  at: string;
  id: string;
}

function parseCursor(value: unknown): Cursor | null {
  if (value === undefined || value === null) return null;
  const [at, id] = typeof value === "string" ? value.split("|") : [];
  if (!at || !/^[0-9T:.+Z-]{10,40}$/.test(at) || !Number.isFinite(Date.parse(at)) || !UUID_RE.test(id ?? "")) {
    throw invalidRequest("cursor is not valid.");
  }
  return { at, id };
}

/** Open lines newest first. An IMAP draft's older ids are in here too; the mailbox no longer has those. */
async function candidatesAfter(caller: DraftCaller, inboxIds: string[], cursor: Cursor | null): Promise<Candidate[]> {
  let query = caller.env.mcp.serviceRoleClient
    .from("draft_lineage")
    .select("id, inbox_id, line_id, draft_id, written_at")
    .eq("workspace_id", caller.env.apiKey.workspace_id)
    .in("inbox_id", inboxIds)
    .is("closed_at", null);
  if (cursor) query = query.or(`written_at.lt."${cursor.at}",and(written_at.eq."${cursor.at}",id.lt.${cursor.id})`);
  const { data, error } = await query
    .order("written_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(BATCH);
  if (error || !Array.isArray(data)) throw new Error("draft_lineage_read_failed");
  return data as Candidate[];
}

const keyOf = (inboxId: string, draftId: string) => `${inboxId}\n${draftId}`;

type Approval = { id: string; inbox_id: string; payload: Record<string, unknown> | null; payload_encrypted: boolean | null; expires_at: string | null };

const APPROVAL = "id, inbox_id, payload, payload_encrypted, expires_at";

/** The draft each approval would send. An unreadable one cannot be shown in Attention either. */
async function draftsOf(approvals: Approval[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await Promise.all(approvals.map(async (row) => {
    try {
      const payload = row.payload_encrypted
        ? JSON.parse(await decryptStoredToken(String(row.payload?.data ?? "")))
        : row.payload;
      if (typeof payload?.draft_id === "string") out.set(row.id, keyOf(row.inbox_id, payload.draft_id));
    } catch { /* Left out. */ }
  }));
  return out;
}

interface Marker {
  payload: { approval_id?: unknown } | null;
  error_detail: string | null;
}

/** The approved draft sends behind these queue rows. A row holds nothing but the approval's id. */
async function approvedBehind(caller: DraftCaller, markers: Marker[]): Promise<Approval[]> {
  const ids = markers.map((row) => row.payload?.approval_id).filter((id): id is string => typeof id === "string" && UUID_RE.test(id));
  const found: Approval[] = [];
  for (let at = 0; at < ids.length; at += 100) {
    const { data, error } = await caller.env.mcp.serviceRoleClient
      .from("send_approvals")
      .select(APPROVAL)
      .eq("workspace_id", caller.env.apiKey.workspace_id)
      .eq("operation", "draft_send")
      .eq("status", "approved")
      .in("id", ids.slice(at, at + 100));
    if (error || !Array.isArray(data)) throw new Error("send_approvals_read_failed");
    found.push(...data);
  }
  return found;
}

const queueRows = (caller: DraftCaller, inboxIds: string[], statuses: string[]) =>
  caller.env.mcp.serviceRoleClient
    .from("scheduled_sends")
    .select("payload, error_detail")
    .eq("workspace_id", caller.env.apiKey.workspace_id)
    .eq("payload_encrypted", false)
    .in("inbox_id", inboxIds)
    .in("status", statuses);

/**
 * Drafts whose send waits for approval, or is approved and has not gone out yet
 * ("Approve all" spaces them, and a send limit can hold one for hours).
 */
async function heldDrafts(caller: DraftCaller, inboxIds: string[]): Promise<Set<string>> {
  const { data, error } = await caller.env.mcp.serviceRoleClient
    .from("send_approvals")
    .select(APPROVAL)
    .eq("workspace_id", caller.env.apiKey.workspace_id)
    .eq("operation", "draft_send")
    .eq("status", "pending")
    .in("inbox_id", inboxIds)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !Array.isArray(data)) throw new Error("send_approvals_read_failed");
  const now = (caller.now ?? Date.now)();
  const waiting = (data as Approval[]).filter((row) => !row.expires_at || Date.parse(row.expires_at) > now);
  // Read second: one approved in between is then in at least one of the two.
  const queued = await queueRows(caller, inboxIds, ["pending", "sending"]);
  if (queued.error || !Array.isArray(queued.data)) throw new Error("scheduled_sends_read_failed");
  return new Set((await draftsOf([...waiting, ...await approvedBehind(caller, queued.data)])).values());
}

/**
 * An approved send of one of these drafts that ended without anyone knowing
 * whether it went out (approvals/delivery.ts). A send can be approved weeks
 * ahead, so the day counts from when it ended: the dispatcher sets `updated_at`
 * with the outcome, and only a retry, which queues the row again, moves it later.
 * `since`: approved after that.
 */
async function approvedUnconfirmed(caller: DraftCaller, inbox: InboxRow, ids: string[], since?: string | null): Promise<boolean> {
  const drafts = await approvedWithoutOutcome(caller, [inbox.id], since);
  return ids.some((id) => drafts.has(keyOf(inbox.id, id)));
}

/** The drafts of every such send in these mailboxes. */
async function approvedWithoutOutcome(caller: DraftCaller, inboxIds: string[], since?: string | null): Promise<Set<string>> {
  const day = new Date((caller.now ?? Date.now)() - 24 * 3_600_000).toISOString();
  let ended = queueRows(caller, inboxIds, ["error"]).gt("updated_at", day);
  if (since) ended = ended.gt("created_at", since);
  const { data, error } = await ended;
  // The database cuts a longer answer off without saying so.
  if (error || !Array.isArray(data) || data.length >= 1000) throw new Error("scheduled_sends_read_failed");
  const unknown = (data as Marker[]).filter((row) =>
    /delivery_uncertain|dispatch interrupted|provider_error|-32603/.test(row.error_detail ?? "")
  );
  return new Set((await draftsOf(await approvedBehind(caller, unknown))).values());
}

// ── one mailbox: what still exists, and what it says ────────────────────────

interface Summary {
  subject: string;
  to: string[];
  preview: string;
}

interface Mailbox {
  /** The ids that are still drafts. */
  live: Set<string>;
  /** Subject, recipients and first words. An id left out turned out not to be ours or not to be there. */
  describe(rows: Candidate[]): Promise<Map<string, Summary>>;
}

function imapId(id: string): { folder: string; uid: number } | null {
  const at = id.lastIndexOf(":");
  const uid = Number(id.slice(at + 1));
  return at > 0 && Number.isInteger(uid) && uid > 0 ? { folder: id.slice(0, at), uid } : null;
}

/**
 * An IMAP id is a folder and a number, and a mailbox that was rebuilt hands the
 * numbers out again. Ours carry our Message-ID, or at least the time we wrote them.
 */
function isOurs(messageId: string, date: string, writtenAt: string): boolean {
  if (/@mcpemails\.com>?\s*$/i.test(messageId)) return true;
  return Math.abs(Date.parse(date) - Date.parse(writtenAt)) < 36 * 3_600_000;
}

async function imapMailbox(mcp: DraftSeam, inbox: InboxRow, rows: Candidate[]): Promise<Mailbox> {
  const session = () => {
    const opened = mcp.imapSessionFor(inbox);
    if (!opened) throw new Error("imap_auth_failed");
    return opened;
  };
  const byFolder = (list: Candidate[]) => {
    const folders = new Map<string, number[]>();
    for (const row of list) {
      const id = imapId(row.draft_id);
      if (id) folders.set(id.folder, [...folders.get(id.folder) ?? [], id.uid]);
    }
    return folders;
  };
  const live = new Set<string>();
  const checking = session();
  try {
    // Ours are always in one Drafts folder; a second appears after the person picked another.
    for (const [folder, uids] of [...byFolder(rows)].slice(0, 4)) {
      let client;
      try {
        client = await checking.select(folder);
      } catch (error) {
        if (error instanceof Error && /^Mailbox not found/.test(error.message)) continue;
        throw error;
      }
      for (let at = 0; at < uids.length; at += 250) {
        const part = uids.slice(at, at + 250);
        const wanted = new Set(part);
        for (const uid of await client.uidSearch(`UID ${part.join(",")}`)) {
          if (wanted.has(uid)) live.add(`${folder}:${uid}`);
        }
      }
    }
  } finally {
    await checking.close();
  }
  return {
    live,
    async describe(list) {
      const out = new Map<string, Summary>();
      const written = new Map(list.map((row) => [row.draft_id, row.written_at]));
      const reading = session();
      try {
        for (const [folder, uids] of byFolder(list)) {
          const client = await reading.select(folder);
          for (const row of await client.fetchSummaries(uids, { includePreview: true })) {
            const id = `${folder}:${row.uid}`;
            const { messageId, date } = row.envelope;
            if (row.flags.some((flag) => /^\\deleted$/i.test(flag)) || !isOurs(messageId, date, written.get(id) ?? "")) continue;
            out.set(id, summaryOf(() => {
              const { subject, to, cc } = row.envelope;
              return {
                subject: subject === "(no subject)" ? "" : subject,
                to: (to.length ? to : cc ?? []).map((a) => a.email).filter(Boolean),
                preview: row.preview,
              };
            }));
          }
        }
      } finally {
        await reading.close();
      }
      return out;
    },
  };
}

/** One draft whose headers cannot be read is listed without them, and hides no other. */
function summaryOf(read: () => Summary): Summary {
  try {
    return read();
  } catch {
    return { subject: "", to: [], preview: "" };
  }
}

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

async function gmailGet(token: string, path: string): Promise<Record<string, unknown> | null> {
  const resp = await fetch(GMAIL + path, { headers: { Authorization: `Bearer ${token}` } });
  if (resp.ok) return await resp.json();
  await resp.body?.cancel().catch(() => {});
  if (resp.status === 401) throw new Error("gmail_auth_failed");
  if (resp.status === 404) return null;
  throw new Error(`gmail_drafts_failed:${resp.status}`);
}

async function gmailMailbox(mcp: DraftSeam, inbox: InboxRow, rows: Candidate[]): Promise<Mailbox> {
  const token = await mcp.withFreshGmailToken(inbox);
  const wanted = new Set(rows.map((row) => row.draft_id));
  const messages = new Map<string, string>();
  let page: string | undefined;
  for (let i = 0; i < 6; i++) {
    const body = await gmailGet(
      token,
      `/drafts?maxResults=500&fields=nextPageToken,drafts(id,message(id))${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
    ) as { drafts?: { id: string; message?: { id?: string } }[]; nextPageToken?: string } | null;
    for (const draft of body?.drafts ?? []) {
      if (wanted.has(draft.id) && draft.message?.id) messages.set(draft.id, draft.message.id);
    }
    page = body?.nextPageToken;
    if (!page || messages.size === wanted.size) break;
  }
  return {
    live: new Set(messages.keys()),
    async describe(list) {
      const out = new Map<string, Summary>();
      await pooled(list.filter((row) => messages.has(row.draft_id)), 5, async (row) => {
        const body = await gmailGet(
          token,
          `/messages/${encodeURIComponent(messages.get(row.draft_id)!)}?format=metadata` +
            "&metadataHeaders=Subject&metadataHeaders=To&metadataHeaders=Cc",
        ) as { snippet?: string; payload?: { headers?: { name: string; value: string }[] } } | null;
        if (!body) return;
        const header = (name: string) =>
          body.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? "";
        out.set(row.draft_id, summaryOf(() => ({
          subject: headerText(header("subject")),
          to: parseAddressHeader(header("to") || header("cc")).map((a) => a.email).filter(Boolean),
          preview: normalizePreview(body.snippet ?? ""),
        })));
      });
      return out;
    },
  };
}

async function outlookMailbox(mcp: DraftSeam, inbox: InboxRow, rows: Candidate[]): Promise<Mailbox> {
  const token = await mcp.withFreshOutlookToken(inbox);
  const wanted = new Set(rows.map((row) => row.draft_id));
  const found = new Map<string, Summary>();
  type Person = { emailAddress?: { address?: string; name?: string } };
  let path: string | null = "/me/mailFolders/drafts/messages?$select=id,subject,toRecipients,ccRecipients,bodyPreview" +
    "&$orderby=lastModifiedDateTime desc&$top=200";
  for (let i = 0; path && i < 8 && found.size < wanted.size; i++) {
    const resp = await graphFetch(token, path);
    if (!resp.ok) {
      await resp.body?.cancel().catch(() => {});
      throw new Error(resp.status === 401 ? "outlook_auth_failed" : `outlook_drafts_failed:${resp.status}`);
    }
    const body = await resp.json() as {
      value?: { id: string; subject?: string | null; toRecipients?: Person[]; ccRecipients?: Person[]; bodyPreview?: string }[];
      "@odata.nextLink"?: string;
    };
    for (const m of body.value ?? []) {
      if (!wanted.has(m.id)) continue;
      found.set(m.id, summaryOf(() => ({
        subject: m.subject ?? "",
        to: (m.toRecipients?.length ? m.toRecipients : m.ccRecipients ?? [])
          .map((r) => r.emailAddress?.address ?? r.emailAddress?.name ?? "").filter(Boolean),
        preview: normalizePreview(m.bodyPreview ?? ""),
      })));
    }
    const next = body["@odata.nextLink"];
    const at = next?.indexOf("/me/") ?? -1;
    path = next && at > 0 ? next.slice(at) : null;
  }
  return { live: new Set(found.keys()), describe: () => Promise.resolve(found) };
}

const openMailbox = (mcp: DraftSeam, inbox: InboxRow, rows: Candidate[]): Promise<Mailbox> =>
  inbox.provider === "gmail"
    ? gmailMailbox(mcp, inbox, rows)
    : inbox.provider === "outlook"
    ? outlookMailbox(mcp, inbox, rows)
    : imapMailbox(mcp, inbox, rows);

// ── list ────────────────────────────────────────────────────────────────────

export interface ListedDraft extends Summary {
  id: string;
  inbox_id: string;
  mailbox: string;
  written_at: string;
  /** A send of this draft, in any version, may have gone out. Null: not known. */
  unconfirmed: boolean | null;
}

export async function listDrafts(caller: DraftCaller, args: Record<string, unknown>) {
  const mcp = seamOf(caller.env);
  const query = typeof args.q === "string" ? args.q.trim().toLowerCase().slice(0, 200) : "";
  let cursor = parseCursor(args.cursor);
  const boxes = new Map((await mailboxesOf(caller)).map((row) => [row.id, row]));
  const failed = new Map<string, Problem>();
  const drafts: Omit<ListedDraft, "unconfirmed">[] = [];
  const listed: Candidate[] = [];
  let more = false;
  if (boxes.size === 0) return { drafts, failed: [], cursor: null };

  const ids = [...boxes.keys()];
  const held = await heldDrafts(caller, ids);
  const matches = (row: Summary) =>
    !query || [row.subject, row.preview, ...row.to].some((text) => text.toLowerCase().includes(query));

  /** Each mailbox on its own: a broken or slow one is named, and costs the others nothing. */
  const eachMailbox = async (rows: Candidate[], work: (inbox: InboxRow, rows: Candidate[]) => Promise<void>) => {
    const groups = new Map<string, Candidate[]>();
    for (const row of rows) if (!failed.has(row.inbox_id)) groups.set(row.inbox_id, [...groups.get(row.inbox_id) ?? [], row]);
    await pooled([...groups], MAILBOXES_AT_ONCE, async ([id, own]) => {
      const inbox = boxes.get(id)!;
      try {
        if (!connected(caller, inbox)) throw new Error("imap_auth_failed");
        await within(onMailbox(caller, id, () => work(inbox, own)), MAILBOX_MS);
      } catch (error) {
        failed.set(id, problemOf(error));
      }
    });
  };

  let scanned = 0;
  search: for (let batch = 0; batch < BATCHES; batch++) {
    const rows = await candidatesAfter(caller, ids, cursor);
    const open = new Map<string, Mailbox>();
    await eachMailbox(rows.filter((row) => !held.has(keyOf(row.inbox_id, row.draft_id))), async (inbox, own) => {
      open.set(inbox.id, await openMailbox(mcp, inbox, own));
    });
    const live = rows.filter((row) =>
      !held.has(keyOf(row.inbox_id, row.draft_id)) && open.get(row.inbox_id)?.live.has(row.draft_id)
    );
    for (let at = 0; at < live.length;) {
      if (query && scanned >= SCAN) {
        more = true;
        break search;
      }
      const step = live.slice(at, at + (query ? SEARCH_STEP : PAGE - drafts.length));
      const described = new Map<string, Map<string, Summary>>();
      await eachMailbox(step, async (inbox, own) => {
        described.set(inbox.id, await open.get(inbox.id)!.describe(own));
      });
      for (const row of step) {
        cursor = { at: row.written_at, id: row.id };
        at++;
        scanned++;
        const summary = described.get(row.inbox_id)?.get(row.draft_id);
        if (!summary || failed.has(row.inbox_id) || !matches(summary)) continue;
        listed.push(row);
        drafts.push({
          id: row.draft_id,
          inbox_id: row.inbox_id,
          mailbox: boxes.get(row.inbox_id)!.email_address,
          written_at: new Date(row.written_at).toISOString(),
          subject: summary.subject.slice(0, 300),
          to: summary.to.slice(0, 5),
          preview: summary.preview.slice(0, 200),
        });
        if (drafts.length === PAGE) {
          more = at < live.length || rows.length === BATCH;
          break search;
        }
      }
    }
    const last = rows.at(-1);
    if (last) cursor = { at: last.written_at, id: last.id };
    more = rows.length === BATCH;
    if (!more) break;
  }
  const open = await openSends(caller, boxes, listed);
  return {
    drafts: drafts.map((row, at): ListedDraft => ({ ...row, unconfirmed: open[at] })),
    failed: [...failed].map(([id, reason]) => ({ inbox_id: id, mailbox: boxes.get(id)!.email_address, reason })),
    cursor: more && cursor ? `${cursor.at}|${cursor.id}` : null,
  };
}

// ── one draft ───────────────────────────────────────────────────────────────

/** Why a draft is not there to act on. `sent`: it went out from here or from the assistant. */
type Missing = "sent" | "held" | "gone";

const address = (entry: string) => (/<([^<>\s]+)>\s*$/.exec(entry)?.[1] ?? entry).trim().toLowerCase();

async function lineOf(caller: DraftCaller, inbox: InboxRow, draftId: unknown): Promise<ResolvedDraft | Missing> {
  if (typeof draftId !== "string" || !draftId || draftId.length > 1024) throw invalidRequest("draft_id is required.");
  const [line, held] = await Promise.all([
    seamOf(caller.env).resolveDraftLine(caller.env.apiKey, inbox.id, draftId),
    // Looked at below, so a failure here is not lost and not unhandled either.
    heldDrafts(caller, [inbox.id]).catch((error: unknown) => error as Error),
  ]);
  if (!line.known) {
    // No line: not written by the assistant, so it is the person's own and stays
    // out of here. A line that could not be read looks the same, so ask.
    const { data, error } = await caller.env.mcp.serviceRoleClient
      .from("draft_lineage")
      .select("id")
      .eq("workspace_id", caller.env.apiKey.workspace_id)
      .eq("inbox_id", inbox.id)
      .eq("draft_id", draftId)
      .limit(1);
    if (error || !Array.isArray(data) || data.length > 0) throw new Error("draft_lineage_read_failed");
    return "gone";
  }
  if (line.closed === "sent") later("found", () => foundSent(caller, inbox, line, "ledger"));
  if (line.closed) return line.closed === "sent" ? "sent" : "gone";
  if (held instanceof Error) throw held;
  if (held.has(keyOf(inbox.id, line.draftId))) return "held";
  return line;
}

/** The mailbox has no such draft. On Outlook that can be because it was sent. */
const missing = async (caller: DraftCaller, inbox: InboxRow, line: ResolvedDraft): Promise<{ status: "sent" | "gone" }> => {
  if (!await seamOf(caller.env).draftWasSent(caller.env.apiKey, inbox, line)) return { status: "gone" };
  later("found", () => foundSent(caller, inbox, line, "mailbox"));
  return { status: "sent" };
};

async function digestOf(...parts: unknown[]): Promise<string> {
  const input = new TextEncoder().encode(JSON.stringify(parts));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", input)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * One key per version of a draft: a second tap, another phone and a retry after a
 * lost answer all meet the first send. `n` counts the times a person confirmed
 * that the ones before never arrived. Each of those has one key too.
 */
const sendKey = async (inboxId: string, line: ResolvedDraft, version: string, n: number) =>
  `phone-draft-${await digestOf(inboxId, line.lineId, version, ...(n ? [n] : []))}`;

interface Earlier {
  /** It went out, nobody knows, or nothing stands in the way. */
  state: "sent" | "uncertain" | null;
  /** The key of the next send. After an uncertain one only a person who gives back `again` may use it. */
  key: string;
  /**
   * Names the attempts known so far. Null while one may still be running, or
   * after too many. A repeat of a "Send again" gives a name that is used up, so
   * it is answered with what that send came to and never sends.
   */
  again: string | null;
}

/** What earlier sends of this version came to. */
async function earlierSends(caller: DraftCaller, inbox: InboxRow, line: ResolvedDraft, version: string): Promise<Earlier> {
  const keys = await Promise.all(Array.from({ length: SENDS }, (_, n) => sendKey(inbox.id, line, version, n)));
  const [{ own, elsewhere }, approved] = await Promise.all([
    seamOf(caller.env).draftSendLedger(caller.env.apiKey, inbox, keys, {
      ids: [line.requestedId, line.draftId],
      revision: line.revision,
      since: line.writtenAt,
    }),
    approvedUnconfirmed(caller, inbox, [line.draftId], line.writtenAt),
  ]);
  if (own.some((row) => row?.status === "succeeded")) return { state: "sent", key: keys[0], again: null };
  const open = [...own, ...elsewhere].filter((row) => row?.status === "processing" || row?.status === "unknown") as SendState[];
  if (!open.length && !approved) return { state: null, key: keys[0], again: null };
  const now = (caller.now ?? Date.now)();
  const running = open.some((row) => row.status === "processing" && !(now - Date.parse(row.created_at) > RUNNING_MS));
  const next = keys[own.findLastIndex((row) => !!row && row.status !== "failed") + 1];
  return { state: "uncertain", key: next ?? keys[0], again: running || !next ? null : (await digestOf("again", next)).slice(0, 32) };
}

type Written = { draft_id: string; revision: number };

/**
 * The versions of one draft, from its rows with the newest first. IMAP has a row
 * per write. Gmail and Outlook keep one, with the latest revision.
 */
const versionsOf = (rows: Written[]) =>
  rows.map(({ draft_id: id, revision }, at) => {
    const first = Math.max(rows[at + 1]?.revision ?? 0, revision - VERSIONS) + 1;
    return { id, revisions: Array.from({ length: revision - first + 1 }, (_, n) => first + n) };
  });

/**
 * Whether a send of each listed draft, in any of its versions, is running or has
 * an unknown outcome. Asks the database only, about all of them together, and no
 * further when nothing in the workspace is open. Null: it could not be found out,
 * which must never be shown as "not sent".
 */
async function openSends(caller: DraftCaller, boxes: Map<string, InboxRow>, rows: Candidate[]): Promise<(boolean | null)[]> {
  if (!rows.length) return [];
  const { mcp, apiKey } = caller.env;
  const look = async () => {
    const inboxIds = [...new Set(rows.map((row) => row.inbox_id))];
    const [ledger, approved] = await Promise.all([
      seamOf(caller.env).unsettledDraftSends(apiKey),
      approvedWithoutOutcome(caller, inboxIds),
    ]);
    if (!ledger.size && !approved.size) return rows.map(() => false);
    const { data, error } = await mcp.serviceRoleClient
      .from("draft_lineage")
      .select("line_id, draft_id, revision")
      .eq("workspace_id", apiKey.workspace_id)
      .in("inbox_id", inboxIds)
      .in("line_id", [...new Set(rows.map((row) => row.line_id))])
      .order("revision", { ascending: false })
      .limit(1000);
    if (error || !Array.isArray(data) || data.length === 1000) throw new Error("draft_lineage_read_failed");
    const lines = new Map<string, Written[]>();
    for (const row of data as (Written & { line_id: string })[]) lines.set(row.line_id, [...lines.get(row.line_id) ?? [], row]);
    return await Promise.all(rows.map(async (row) => {
      const inbox = boxes.get(row.inbox_id)!;
      const written = lines.get(row.line_id) ?? [];
      if (written.some((version) => approved.has(keyOf(inbox.id, version.draft_id)))) return true;
      const digests = await seamOf(caller.env).draftSendDigests(inbox, versionsOf(written));
      if (digests.some((digest) => ledger.has(digest))) return true;
      // Gone from the table, or rewritten so often on Gmail or Outlook that its first versions were not compared.
      return !written.length || written.at(-1)!.revision > VERSIONS ? null : false;
    }));
  };
  try {
    return await within(look(), OPEN_SENDS_MS);
  } catch {
    return rows.map(() => null);
  }
}

/**
 * Whether a send of this draft as it was before a change may have gone out. The
 * person is told before they send. It never stops a send.
 */
async function earlierVersionOpen(caller: DraftCaller, inbox: InboxRow, line: ResolvedDraft): Promise<boolean> {
  const { data, error } = await caller.env.mcp.serviceRoleClient
    .from("draft_lineage")
    .select("draft_id, revision")
    .eq("workspace_id", caller.env.apiKey.workspace_id)
    .eq("inbox_id", inbox.id)
    .eq("line_id", line.lineId)
    .order("revision", { ascending: false })
    .limit(VERSIONS);
  if (error || !Array.isArray(data)) throw new Error("draft_lineage_read_failed");
  const versions = versionsOf(data as Written[]);
  const found = await Promise.all([
    seamOf(caller.env).draftSendUnsettled(caller.env.apiKey, inbox, versions),
    approvedUnconfirmed(caller, inbox, versions.map((version) => version.id)),
  ]);
  return found.includes(true);
}

/** Saving rebuilds the message on Gmail and IMAP. What a rebuild would drop, it may not touch. */
function rebuildable(inbox: InboxRow, draft: StoredDraft): boolean {
  if (inbox.provider === "outlook") return true;
  if ((draft.rebuildBlockers ?? []).length > 0) return false;
  if ((draft.headerFrom ?? []).some((from) => address(from) !== inbox.email_address.toLowerCase())) return false;
  const files = draft.attachments ?? [];
  return files.length === 0 || (!!draft.carried && draft.carried.bytes <= DRAFT_REBUILD_MAX_BYTES);
}

const mayEdit = (caller: DraftCaller) => caller.env.canWrite;
const maySend = (caller: DraftCaller, inbox: InboxRow) => caller.env.canWrite && caller.env.canSend?.(inbox.id) === true;
const smtpless = (inbox: InboxRow) => inbox.provider !== "gmail" && inbox.provider !== "outlook" && !inbox.smtp_host;

async function shown(caller: DraftCaller, inbox: InboxRow, line: ResolvedDraft, draft: StoredDraft) {
  const text = draft.bodyText ?? "";
  const html = draft.bodyHtml ?? "";
  const oversized = text.length > MAX_SHOWN || html.length > MAX_SHOWN;
  const fits = rebuildable(inbox, draft);
  const split = !oversized && fits && text.length <= MAX_BODY ? splitDraft(draft.bodyText, draft.bodyHtml) : null;
  return {
    id: line.draftId,
    inbox_id: inbox.id,
    mailbox: inbox.email_address,
    version: await draftDigest(draft),
    written_at: line.writtenAt,
    from: draft.headerFrom?.[0] ?? inbox.email_address,
    reply_to: draft.headerReplyTo ?? [],
    to: draft.to,
    cc: draft.cc,
    bcc: draft.bcc,
    subject: draft.subjectAbsent ? "" : draft.subject,
    text: oversized ? null : text,
    html: oversized ? null : html || null,
    attachments: (draft.attachments ?? []).map((a) => ({ name: neutralizeText(a.filename), size: a.size_bytes })),
    // Recipients and subject can change whenever the message can be saved again.
    edit: mayEdit(caller) && fits
      ? { body: split?.body ?? null, signature: split?.signature ?? null, quote: split?.quote ?? null }
      : null,
    can_edit: mayEdit(caller),
    can_discard: mayEdit(caller),
    can_send: maySend(caller, inbox) && !smtpless(inbox),
    /** Someone else decides: this person's Send asks for approval. */
    held: seamOf(caller.env).sendWillBeHeld(inbox, caller.env.apiKey),
  };
}

export async function readDraft(caller: DraftCaller, args: Record<string, unknown>) {
  const inbox = await mailboxOf(caller, args.inbox_id);
  if (!inbox) return { status: "gone" as const };
  if (!connected(caller, inbox)) return { status: "failed" as const, reason: "reconnect" as const };
  try {
    const line = await lineOf(caller, inbox, args.draft_id);
    if (typeof line === "string") return { status: line };
    const read = async () => {
      const draft = await seamOf(caller.env).readDraftForApproval(inbox, line.draftId);
      return draft ?? await missing(caller, inbox, line);
    };
    const draft = await within(onMailbox(caller, inbox.id, read), READ_MS);
    if ("status" in draft) return draft;
    const view = await shown(caller, inbox, line, draft);
    const [{ state, again }, changedSince] = await Promise.all([
      earlierSends(caller, inbox, line, view.version),
      earlierVersionOpen(caller, inbox, line),
    ]);
    if (state === "sent") {
      later("found", () => foundSent(caller, inbox, line, "ledger"));
      return { status: "sent" as const };
    }
    // `unconfirmed`: a send of this version may have gone out. Another needs `again` back.
    // `earlier`: one from before it was changed may have.
    const earlier = state === null && changedSince;
    return { status: "ok" as const, draft: { ...view, unconfirmed: state === "uncertain", again, earlier } };
  } catch (error) {
    if (error instanceof ApiError && error.body.code === "invalid_request") throw error;
    return { status: "failed" as const, reason: problemOf(error) };
  }
}

/**
 * One file of a draft, as bytes. Only of the version on screen, and only the one
 * that was tapped: its place in the list and the name shown there.
 */
export async function draftFile(caller: DraftCaller, args: Record<string, unknown>) {
  const { version, position, name } = args;
  if (typeof version !== "string" || typeof name !== "string" || typeof position !== "number" ||
      !Number.isSafeInteger(position) || position < 0) throw invalidRequest("The file is not valid.");
  const inbox = await mailboxOf(caller, args.inbox_id);
  if (!inbox) return { status: "gone" as const };
  if (!connected(caller, inbox)) return { status: "failed" as const, reason: "reconnect" as const };
  try {
    const line = await lineOf(caller, inbox, args.draft_id);
    if (typeof line === "string") return { status: line };
    const read = async () => {
      const draft = await seamOf(caller.env).readDraftForApproval(inbox, line.draftId);
      if (!draft) return await missing(caller, inbox, line);
      if (await draftDigest(draft) !== version) return { status: "changed" as const };
      return await seamOf(caller.env).readDraftFile(inbox, line.draftId, draft, { position, name });
    };
    return await within(onMailbox(caller, inbox.id, read), FILE_MS);
  } catch (error) {
    if (error instanceof ApiError && error.body.code === "invalid_request") throw error;
    return { status: "failed" as const, reason: problemOf(error) };
  }
}

/**
 * The full text of the drafts on the phone's first page, asked for right after
 * the list so that a tap shows one at once. One connection per mailbox, and the
 * database is asked about all of them together.
 *
 * It answers only for drafts with nothing special about them. One that is held,
 * closed, moved to a newer id, large, slow, unreadable, or that may already have
 * been sent is left out, and the phone reads it with `read` when it is opened.
 */
export async function openDrafts(caller: DraftCaller, args: Record<string, unknown>) {
  const items = args.items as { inbox_id: string; draft_id: string }[];
  if (!Array.isArray(items) || !items.length || items.length > PAGE ||
      !items.every((i) => i && typeof i.inbox_id === "string" && UUID_RE.test(i.inbox_id) && typeof i.draft_id === "string" &&
        i.draft_id.length > 0 && i.draft_id.length <= 1024)) throw invalidRequest(`items must list 1 to ${PAGE} drafts.`);
  const wanted = new Set(items.map((item) => keyOf(item.inbox_id.toLowerCase(), item.draft_id)));
  const boxes = new Map((await mailboxesOf(caller)).filter((row) => connected(caller, row)).map((row) => [row.id, row]));
  const ids = [...new Set(items.map((item) => item.inbox_id.toLowerCase()))].filter((id) => boxes.has(id));
  if (!ids.length) return { drafts: [] };

  const lineage = () =>
    caller.env.mcp.serviceRoleClient
      .from("draft_lineage")
      .select("id, inbox_id, line_id, draft_id, revision, written_at, written_by, closed_at")
      .eq("workspace_id", caller.env.apiKey.workspace_id)
      .in("inbox_id", ids);
  type LineRow = Candidate & { revision: number; written_by: DraftWriter; closed_at: string | null };
  const [named, held] = await Promise.all([
    lineage().in("draft_id", [...new Set(items.map((item) => item.draft_id))]).limit(1000),
    heldDrafts(caller, ids),
  ]);
  if (named.error || !Array.isArray(named.data) || named.data.length === 1000) throw new Error("draft_lineage_read_failed");
  const rows = (named.data as LineRow[]).filter((row) => {
    const key = keyOf(row.inbox_id, row.draft_id);
    return wanted.has(key) && !row.closed_at && !held.has(key);
  });
  if (!rows.length) return { drafts: [] };
  const lines = [...new Set(rows.map((row) => row.line_id))];
  const [heads, open] = await Promise.all([
    lineage().in("line_id", lines).order("revision", { ascending: false }).limit(1000),
    openSends(caller, boxes, rows),
  ]);
  if (heads.error || !Array.isArray(heads.data)) throw new Error("draft_lineage_read_failed");
  const latest = new Map<string, LineRow>();
  for (const row of heads.data as LineRow[]) if (!latest.has(row.line_id)) latest.set(row.line_id, row);

  const own = new Map<string, Map<string, ResolvedDraft>>();
  rows.forEach((row, at) => {
    const head = latest.get(row.line_id);
    if (open[at] !== false || head?.draft_id !== row.draft_id || head.inbox_id !== row.inbox_id || head.closed_at) return;
    own.set(row.inbox_id, (own.get(row.inbox_id) ?? new Map()).set(row.draft_id, {
      requestedId: row.draft_id, draftId: row.draft_id, redirected: false, known: true, lineId: row.line_id,
      revision: head.revision, writtenBy: head.written_by, writtenAt: head.written_at, closed: null,
    }));
  });
  const drafts: (Awaited<ReturnType<typeof shown>> & { unconfirmed: false; again: null; earlier: false })[] = [];
  const room = { each: AHEAD_EACH, left: AHEAD_ALL };
  await pooled([...own], MAILBOXES_AT_ONCE, async ([id, lines]) => {
    const inbox = boxes.get(id)!;
    // The order they were asked for in, which is the order they are listed in.
    const order = items.map((item) => item.draft_id).filter((draft, at) =>
      lines.has(draft) && items.findIndex((item) => item.draft_id === draft) === at
    );
    try {
      await within(
        onMailbox(caller, id, () =>
          seamOf(caller.env).readDraftsForApproval(inbox, order, room, async (draftId, draft) => {
            if ((draft.bodyText?.length ?? 0) > AHEAD_TEXT || (draft.bodyHtml?.length ?? 0) > AHEAD_TEXT) return;
            const view = await shown(caller, inbox, lines.get(draftId)!, draft);
            drafts.push({ ...view, unconfirmed: false, again: null, earlier: false });
          })),
        MAILBOX_MS,
      );
    } catch { /* What was read in time is shown. The list already names a broken mailbox. */ }
  });
  return { drafts: [...drafts] };
}

// ── change ──────────────────────────────────────────────────────────────────

export async function saveDraft(caller: DraftCaller, args: Record<string, unknown>) {
  const mcp = seamOf(caller.env);
  const list = (value: unknown): value is string[] =>
    Array.isArray(value) && value.length <= 50 && value.every((v) => typeof v === "string" && v.length <= 1000);
  const { version, to, cc, bcc, subject, body } = args;
  if (typeof version !== "string" || !list(to) || !list(cc) || !list(bcc) || typeof subject !== "string" ||
      subject.length > 1000 || /[\r\n]/.test(subject) ||
      !(body === undefined || typeof body === "string" && body.length <= MAX_BODY)) throw invalidRequest("The change is not valid.");
  const inbox = await mailboxOf(caller, args.inbox_id);
  if (!inbox) return { status: "gone" as const };
  if (!mayEdit(caller)) return { status: "refused" as const, reason: "role" as const };
  if (!connected(caller, inbox)) return { status: "failed" as const, reason: "reconnect" as const };
  let line: ResolvedDraft;
  try {
    const found = await lineOf(caller, inbox, args.draft_id);
    if (typeof found === "string") return { status: found };
    line = found;
  } catch (error) {
    if (error instanceof ApiError && error.body.code === "invalid_request") throw error;
    return { status: "failed" as const, reason: "unavailable" as const };
  }

  let stop: "changed" | "unsupported" | "recipients" | null = null;
  const provider = inbox as unknown as DraftEditorProviderInbox;
  const patch: { to?: string[]; cc?: string[]; bcc?: string[]; subject?: string; bodyText?: string } = { subject };
  let html: string | undefined;
  const save = async () => {
    // Looked at first, so the words are put together from the version on screen.
    const before = await mcp.readDraftForApproval(inbox, line.draftId);
    if (!before) return await missing(caller, inbox, line);
    if (await draftDigest(before) !== version) return { status: "changed" as const };
    if (!rebuildable(inbox, before)) return { status: "unsupported" as const };
    // An address that was already there stays as it is written there.
    // The phone edits bare addresses, so a name stored with one is put back.
    const known = [...before.to, ...before.cc, ...before.bcc];
    const asStored = (list: string[]) =>
      list.map((a) => known.includes(a) ? a : known.find((entry) => address(entry) === a.trim().toLowerCase()) ?? a);
    patch.to = asStored(to);
    patch.cc = asStored(cc);
    patch.bcc = asStored(bcc);
    if ([...patch.to, ...patch.cc, ...patch.bcc].some((a) => !known.includes(a) && !mcp.isValidEmailAddress(a))) {
      return { status: "recipients" as const };
    }
    if (body !== undefined) {
      const split = splitDraft(before.bodyText, before.bodyHtml);
      const words = (body as string).replace(/\r\n?/g, "\n").trimEnd();
      if (!split) return { status: "unsupported" as const };
      if (words !== split.body) {
        const next = split.compose(words);
        patch.bodyText = next.text;
        // Emptied: an HTML version that shows nothing would hide what is typed later.
        html = next.html && (stripHtmlToText(next.html) || /<img\b/i.test(next.html)) ? next.html : undefined;
      }
    }
    const result = await applyDraftPatch(
      {
        getDraft: async (_inbox, id) => {
          const now = await mcp.readDraftForApproval(inbox, id);
          if (now && await draftDigest(now) !== version) stop = "changed";
          return now;
        },
        updateDraft: (target, id, params) => {
          if (patch.bodyText === undefined) return mcp.updateDraftForEditor(target, id, params);
          // The signature and the quote as they were stored, not made again from the text.
          const { inlineImages: _regenerated, ...rest } = params;
          const inlineImages = inbox.provider === "outlook" ? [] : before.carried?.inlineImagesFor?.(html) ?? [];
          return mcp.updateDraftForEditor(target, id, { ...rest, htmlBody: html, ...(inlineImages.length ? { inlineImages } : {}) });
        },
      },
      provider,
      line.draftId,
      patch,
      {
        vetoAfterRead: () => stop !== null,
        vetoBeforeWrite: async () => {
          const latest = await mcp.resolveDraftLine(caller.env.apiKey, inbox.id, line.draftId);
          if (latest.revision !== line.revision || latest.redirected || latest.closed) stop = "changed";
          return stop !== null;
        },
      },
    );
    if (!result.ok) {
      if (result.kind === "vetoed") return { status: "changed" as const };
      if (result.kind === "not_found") return { status: "gone" as const };
      if (result.kind === "read_failed" || result.kind === "write_failed") throw result.error;
      return { status: "unsupported" as const };
    }
    if (result.written) await mcp.recordDraftLine(caller.env.apiKey, inbox, line, result.saved.draft_id, "user");
    return { status: "saved" as const, id: result.saved.draft_id };
  };
  let saved;
  try {
    saved = await within(onMailbox(caller, inbox.id, save), WRITE_MS);
  } catch (error) {
    // Stopped part way, the mailbox may hold either version. Reading it again tells.
    return { status: "failed" as const, reason: problemOf(error) };
  }
  if (saved.status !== "saved") return { status: saved.status };
  // What is on screen next is what the mailbox now holds, never what was typed.
  const next = await readDraft(caller, { inbox_id: inbox.id, draft_id: saved.id });
  return { status: "saved" as const, draft: next.status === "ok" ? next.draft : null };
}

// ── send ────────────────────────────────────────────────────────────────────

/** For support: the cause and the tool layer's code, never an address or a word of the email. */
const logRefusal = (caller: DraftCaller, inboxId: string, cause: Cause, code: string | null = null) =>
  console.warn("[client-api] draft_send_refused", { workspace_id: caller.env.apiKey.workspace_id, inbox_id: inboxId, cause, code });

/** Outlook can say that an email went out when the answer to the send was lost. */
async function sentAfterAll(caller: DraftCaller, inbox: InboxRow, line: ResolvedDraft): Promise<boolean> {
  try {
    return await within(onMailbox(caller, inbox.id, () => seamOf(caller.env).draftWasSent(caller.env.apiKey, inbox, line)), READ_MS);
  } catch {
    return false;
  }
}

// ── what Activity shows of a send ───────────────────────────────────────────
//
// Activity reads `scheduled_sends`. A held send gets its row there when it is
// approved. A direct one gets one here, after it has ended: one row for each
// attempt that got as far as reading the draft, with what became of it. The
// addresses, the subject and the file names are kept, encrypted, never the text.
//
// Nothing is written before or during a send, and everything here runs after the
// response, so it can't stop, repeat or slow one. A worker that dies in between
// leaves no row. The ledger still says "unconfirmed" then, and Drafts shows it.
//
// A row is only changed by its own attempt, or by proof that the email went out.
// The dispatcher never takes one: it is written as ended, never as "pending".

/** Marks these rows. Read by apps/web/src/lib/mobile/activity.ts, which never offers to retry one. */
const PHONE_SENT = "phone_draft";
// Followed by the cause (send-refusal.ts), so support can see it. Never an address or the provider's words.
const PHONE_NOT_SENT = "phone_draft_not_sent";
// "delivery_uncertain" is what every reader of this table takes for "may have been sent".
const PHONE_UNCERTAIN = "phone_draft delivery_uncertain";
const RECORD_MS = 5_000;
const RECORD_TRIES = 3;

/** Kept from the draft that the send itself read and checked against the version on screen. */
type Envelope = { to: string[]; cc: string[]; bcc: string[]; subject: string; attachments: { filename: string }[] };
/** `found`: the mailbox says the draft had gone out before this attempt could send it. */
type Outcome = "sent" | "not_sent" | "uncertain" | "found" | "nothing";

const later = (what: string, work: () => Promise<unknown>) =>
  void settleAfterResponse([[what, work]], (task, error) =>
    console.warn("[client-api] draft_send_record_failed", { task, error: error instanceof Error ? error.message : "error" }));
const sendRows = (caller: DraftCaller) => caller.env.mcp.serviceRoleClient.from("scheduled_sends");
const nowIso = (caller: DraftCaller) => new Date((caller.now ?? Date.now)()).toISOString();
const checked = ({ data, error }: { data: unknown; error: { code?: string } | null }) => {
  if (error) throw new Error(`scheduled_sends_failed:${error.code ?? ""}`);
  return data;
};
const markSent = async (caller: DraftCaller, id: string) => {
  const at = nowIso(caller);
  checked(await sendRows(caller).update({ status: "sent", sent_at: at, updated_at: at, error_detail: PHONE_SENT }).eq("id", id).is("sent_at", null));
};

/** One attempt. Its row has its own id, so writing it again changes nothing. */
function sendRecord(caller: DraftCaller, inbox: InboxRow, line: ResolvedDraft, key: string) {
  const id = crypto.randomUUID();
  const started = nowIso(caller);
  let envelope: Envelope | undefined;
  let uncertain = false;
  const write = async (outcome: "sent" | "not_sent" | "uncertain", cause?: Cause) => {
    // It never read the draft: a repeat that was answered from the ledger, or a refusal before anything was tried.
    if (!envelope) return;
    uncertain ||= outcome === "uncertain";
    const data = await encryptForStorage(JSON.stringify(envelope));
    const at = nowIso(caller);
    const end = {
      status: outcome === "sent" ? "sent" : "error",
      sent_at: outcome === "sent" ? at : null,
      error_detail: outcome === "sent" ? PHONE_SENT : outcome === "uncertain" ? PHONE_UNCERTAIN : [PHONE_NOT_SENT, cause].filter(Boolean).join(" "),
      updated_at: at,
    };
    const put = async () => {
      const { error } = await sendRows(caller).insert({
        id,
        workspace_id: caller.env.apiKey.workspace_id,
        inbox_id: inbox.id,
        created_by: caller.env.apiKey.created_by ?? null,
        payload: { v: 1, line: line.lineId, key, data },
        payload_encrypted: true,
        send_at: started,
        handed_off_at: started,
        ...end,
      });
      // Written before: by an earlier try, or as "uncertain" when the phone stopped waiting.
      if (error?.code === "23505") {
        if (outcome !== "uncertain") checked(await sendRows(caller).update(end).eq("id", id).is("sent_at", null));
      } else checked({ data: null, error });
    };
    for (let tries = 1;; tries++) {
      try {
        return await within(put(), RECORD_MS);
      } catch (error) {
        if (tries === RECORD_TRIES) throw error;
        await new Promise((done) => setTimeout(done, 300 * tries));
      }
    }
  };
  return {
    read: (draft: DraftReadForSnapshot) => {
      envelope = {
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc,
        subject: draft.subjectAbsent ? "" : draft.subject,
        attachments: (draft.attachments ?? []).slice(0, 50).map(({ filename }) => ({ filename })),
      };
    },
    end: async (outcome: Outcome, cause?: Cause) => {
      if (outcome === "nothing") {
        // Held or changed after all, so there was no send. Its own "uncertain" may be there.
        if (uncertain) checked(await sendRows(caller).delete().eq("id", id).is("sent_at", null));
      } else if (outcome !== "found") await write(outcome, cause);
      // An earlier attempt sent it. Without a row of one, it was this one, and only its answer was lost.
      else if (!await foundSent(caller, inbox, line, "mailbox")) await write("sent");
    },
  };
}

/**
 * Corrects the attempt that turns out to have sent the email. `ledger`: the one
 * whose own key is settled as sent. A key is used again after its 24 hours, so an
 * attempt that ended before the ledger row began is another. `mailbox`: the email
 * is gone from Drafts, so no attempt after it can have read it: the last one is it.
 */
async function foundSent(caller: DraftCaller, inbox: InboxRow, line: ResolvedDraft, proof: "ledger" | "mailbox"): Promise<boolean> {
  const known = checked(
    await sendRows(caller).select("id, status, created_at, payload").eq("workspace_id", caller.env.apiKey.workspace_id).eq("inbox_id", inbox.id)
      .eq("payload->>line", line.lineId).in("error_detail", [PHONE_UNCERTAIN, PHONE_SENT])
      .order("created_at", { ascending: false }).limit(20),
  ) as { id: string; status: string; created_at: string; payload: { key?: string } }[];
  // One email explains why it is gone. The other attempts stay as they are.
  if (proof === "mailbox" && known.some((row) => row.status === "sent")) return true;
  const rows = known.filter((row) => row.status !== "sent");
  let hit = rows[0];
  if (hit && proof === "ledger") {
    const keys = rows.map((row) => row.payload.key ?? "");
    const { own } = await seamOf(caller.env).draftSendLedger(caller.env.apiKey, inbox, keys, {
      ids: [line.requestedId, line.draftId],
      revision: line.revision,
      since: line.writtenAt,
    });
    hit = rows.find((row, at) => own[at]?.status === "succeeded" && Date.parse(row.created_at) >= Date.parse(own[at]!.created_at))!;
  }
  if (hit) await markSent(caller, hit.id);
  return !!hit;
}

export async function sendDraft(caller: DraftCaller, args: Record<string, unknown>) {
  const { version } = args;
  if (typeof version !== "string" || !/^[0-9a-f]{64}$/.test(version) ||
      !(args.send_anyway === undefined || args.send_anyway === true) ||
      !(args.again === undefined || typeof args.again === "string" && /^[0-9a-f]{32}$/.test(args.again))) throw invalidRequest("version is required.");
  const no = (code: Cause) => {
    logRefusal(caller, String(args.inbox_id), code);
    return refused(code);
  };
  let inbox: InboxRow | null;
  try {
    inbox = await mailboxOf(caller, args.inbox_id);
  } catch (error) {
    if (error instanceof ApiError && error.body.code === "invalid_request") throw error;
    return no("our_side");
  }
  if (!inbox) return { status: "gone" as const };
  if (!caller.env.canWrite) return no("role");
  if (!maySend(caller, inbox)) return no("mailbox");
  if (smtpless(inbox)) return no("receive_only");
  if (!connected(caller, inbox)) return no("reconnect");
  let line: ResolvedDraft;
  let key: string;
  try {
    const found = await lineOf(caller, inbox, args.draft_id);
    if (typeof found === "string") return { status: found };
    line = found;
    const before = await earlierSends(caller, inbox, line, version);
    key = before.key;
    if (before.state === "sent") {
      later("found", () => foundSent(caller, inbox, line, "ledger"));
      return { status: "sent" as const };
    }
    if (before.state === "uncertain") {
      if (await sentAfterAll(caller, inbox, line)) {
        later("found", () => foundSent(caller, inbox, line, "mailbox"));
        return { status: "sent" as const };
      }
      // The person looked in Sent, did not find it and confirmed a second send.
      if (!args.again || args.again !== before.again) return { status: "uncertain" as const };
      console.log("[client-api] draft_send_again", { workspace_id: caller.env.apiKey.workspace_id, inbox_id: inbox.id });
    }
    // A send that certainly did not happen frees the key, so a mailbox that was
    // reconnected can send. An uncertain one keeps it for its 24 hours.
    await seamOf(caller.env).releaseFailedDraftSend(caller.env.apiKey, key);
  } catch (error) {
    if (error instanceof ApiError && error.body.code === "invalid_request") throw error;
    return no("our_side");
  }

  const record = sendRecord(caller, inbox, line, key);
  let found = false;
  let failure: unknown;
  let recipients: string[] = [];
  const attempt = async () => {
    let code: string | null;
    let result: unknown = null;
    try {
      const outcome = await runExecutor(
        caller.env,
        { tool: "draft_send", args: { draft_id: line.draftId, ...(args.send_anyway ? { send_anyway: true } : {}) } },
        {
          inboxId: inbox.id,
          flow: {},
          fresh: true,
          idempotencyKey: key,
          expectedDraftDigest: version,
          onExpectedDraft: (draft) => {
            recipients = extractAddresses([...draft.to, ...draft.cc, ...draft.bcc]);
            record.read(draft);
          },
          onSendFailure: (error) => failure = error,
          timings: caller.timings,
        },
      );
      result = outcome.result;
      if (outcome.logStatus === "success" && (result as { isError?: boolean } | null)?.isError !== true) {
        const waiting = caller.env.mcp.pendingApprovalIdFromToolResult({ jsonrpc: "2.0", id: null, result });
        return { status: waiting ? "held" as const : "sent" as const };
      }
      code = outcome.logErrorCode;
    } catch (error) {
      if (!(error instanceof ApiError)) return { status: "uncertain" as const };
      code = error.body.tool_code ?? null;
      if (code === "idempotency_pending_approval" || code === "idempotency_approval_approved") return { status: "held" as const };
    }
    if (code === "approved_draft_changed" || code === "draft_changed") return { status: "changed" as const };
    if (code === "draft_already_sent") return { status: "sent" as const };
    if (code === "draft_not_found") {
      found = await sentAfterAll(caller, inbox, line);
      return { status: found ? "sent" as const : "gone" as const };
    }
    if (code === "reply_collision") {
      const meta = collisionMetaOf(result);
      return { status: "collision" as const, by: meta?.replied_by ?? null, at: meta?.replied_at ?? null };
    }
    const refusal = refusalOf(code, failure, recipients, inbox.email_address);
    if (refusal) logRefusal(caller, inbox.id, refusal.detail.code, code);
    return refusal ?? { status: "uncertain" as const };
  };
  const answer = attempt();
  const ended = async () => {
    const result = await answer;
    if (result.status === "refused") return await record.end("not_sent", result.detail.code);
    const { status } = result;
    await record.end(found ? "found" : status === "sent" || status === "uncertain" ? status : "nothing");
  };
  try {
    const settled = await within(answer, SEND_MS);
    later("end", ended);
    return settled;
  } catch {
    // Still running. The attempt says so at once, and is corrected if the end is seen.
    later("late", async () => {
      await record.end("uncertain").catch(() => {});
      await ended();
    });
    return { status: "uncertain" as const };
  }
}

// ── discard ─────────────────────────────────────────────────────────────────

export async function discardDrafts(caller: DraftCaller, args: Record<string, unknown>) {
  // Each item names what the person saw: the version they read, or, from the
  // list, when the draft was last written.
  const items = args.items as { inbox_id: string; draft_id: string; version?: string; written_at?: string }[];
  if (!Array.isArray(items) || !items.length || items.length > MAX_DISCARD ||
      !items.every((i) => i && typeof i.inbox_id === "string" && UUID_RE.test(i.inbox_id) && typeof i.draft_id === "string" &&
        (typeof i.version === "string" || typeof i.written_at === "string" && Number.isFinite(Date.parse(i.written_at))))) {
    throw invalidRequest(`items must list 1 to ${MAX_DISCARD} drafts.`);
  }
  const boxes = new Map((await mailboxesOf(caller)).map((row) => [row.id, row]));
  const one = async (item: typeof items[number]) => {
    const inbox = boxes.get(item.inbox_id.toLowerCase());
    const reply = (status: "discarded" | "changed" | "gone" | "held" | "sent" | "refused" | "failed", reason?: string) =>
      ({ inbox_id: item.inbox_id, draft_id: item.draft_id, status, ...(reason ? { reason } : {}) });
    if (!inbox) return reply("gone");
    if (!mayEdit(caller)) return reply("refused", "role");
    if (!connected(caller, inbox)) return reply("failed", "reconnect");
    try {
      const line = await lineOf(caller, inbox, item.draft_id);
      if (typeof line === "string") return reply(line);
      if (item.version === undefined && Date.parse(line.writtenAt ?? "") !== Date.parse(item.written_at!)) return reply("changed");
      const discard = async () => {
        if (item.version !== undefined) {
          const draft = await seamOf(caller.env).readDraftForApproval(inbox, line.draftId);
          if (!draft) return (await missing(caller, inbox, line)).status;
          if (await draftDigest(draft) !== item.version) return "changed";
        }
        const done = await seamOf(caller.env).trashDraft(caller.env.apiKey, inbox, line.draftId);
        if (done === "sent") later("found", () => foundSent(caller, inbox, line, "mailbox"));
        return done;
      };
      const done = await within(onMailbox(caller, inbox.id, discard), READ_MS);
      return reply(done === "trashed" ? "discarded" : done);
    } catch (error) {
      if (error instanceof ApiError && error.body.code === "invalid_request") throw error;
      return reply("failed", problemOf(error));
    }
  };
  // One after another within a mailbox, a few mailboxes at a time.
  const groups = new Map<string, typeof items>();
  for (const item of items) groups.set(item.inbox_id, [...groups.get(item.inbox_id) ?? [], item]);
  const results = await pooled([...groups.values()], MAILBOXES_AT_ONCE, async (own) => {
    const out: Awaited<ReturnType<typeof one>>[] = [];
    for (const item of own) out.push(await one(item));
    return out;
  });
  return { results: results.flat() };
}

export const DRAFT_OPS = {
  list: { run: listDrafts, limit: "read" },
  read: { run: readDraft, limit: "read" },
  file: { run: draftFile, limit: "read" },
  open: { run: openDrafts, limit: "read" },
  save: { run: saveDraft, limit: "write" },
  send: { run: sendDraft, limit: "send" },
  discard: { run: discardDrafts, limit: "write" },
} as const;

export function draftOp(body: unknown): { op: keyof typeof DRAFT_OPS; args: Record<string, unknown>; userId: string; workspaceId: string } {
  const value = (body ?? {}) as Record<string, unknown>;
  const { op, user_id: userId, workspace_id: workspaceId, args } = value;
  if (typeof op !== "string" || !Object.hasOwn(DRAFT_OPS, op) || typeof userId !== "string" || !UUID_RE.test(userId) ||
      typeof workspaceId !== "string" || !UUID_RE.test(workspaceId) || typeof args !== "object" || args === null ||
      Array.isArray(args)) throw invalidRequest("The request is not valid.");
  return { op: op as keyof typeof DRAFT_OPS, args: args as Record<string, unknown>, userId: userId.toLowerCase(), workspaceId: workspaceId.toLowerCase() };
}

