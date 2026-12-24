// ---------------------------------------------------------------------------
// A person rewrites a held `draft{action:"send"}` while reviewing it.
//
// The approved send delivers the draft the MAILBOX holds, and only while it
// still digests to what the approval recorded (draft-send-snapshot.ts). So an
// edit is three writes, in this order:
//
//   1. claim: the approval's revision goes up, its content untouched. Whoever
//      still shows the old version can no longer approve it.
//   2. the draft, through the same read-merge-write as the draft editor card
//      (mcp-app-drafts.ts#applyDraftPatch: threading, Reply-To and files kept,
//      no second copy left behind).
//   3. the approval, with the server's own new read of that draft.
//
// Stopping after 1 leaves the request as it was. Stopping after 2 leaves one
// whose digest matches nothing: refused, never sent. refreshHeldDraft repairs
// that by recording what the mailbox really holds as a new version, which a
// person has to read before it can be approved. It runs when an edit fails and
// when the app opens the review.
//
// It never records another sender or another conversation. Not every place where
// a request can be approved shows those, so such a draft keeps the old digest
// and the request can only be rejected.
//
// index.ts owns the provider calls, the database and the route.
// ---------------------------------------------------------------------------

import { heldSendArgs } from "./draft-send-plan.ts";
import { DRAFT_REBUILD_MAX_BYTES } from "./draft-attachments.ts";
import { needsExistenceCheck, preferExistingId, type ResolvedDraft } from "./draft-lineage.ts";
import {
  approvedDraftSnapshotFrom,
  checkApprovedDraft,
  DRAFT_DIGEST_KEY,
  DRAFT_SNAPSHOT_KEY,
  draftDigest,
  type DraftReadForSnapshot,
  draftSnapshotOf,
  idList,
} from "./draft-send-snapshot.ts";
import {
  applyDraftPatch,
  type DraftEditorProviderInbox,
  type ProviderDraft,
  type ProviderDraftParams,
} from "./mcp-app-drafts.ts";

/** One version of one request. */
export interface HeldDraftVersion {
  approvalId: string;
  workspaceId: string;
  createdAt: string;
  revision: number;
}

export interface HeldDraftEdit extends HeldDraftVersion {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  /** The whole message as it is to be stored: signature and quote included. */
  text: string;
  html: string | null;
  sendAt: string | null;
}

const MAX_BODY = 64 * 1024;

const filled = (s: unknown, max: number): s is string => typeof s === "string" && !!s.trim() && s.length <= max;
const time = (s: unknown): s is string => typeof s === "string" && Number.isFinite(Date.parse(s));

export function parseHeldDraftVersion(value: unknown): HeldDraftVersion | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (
    !filled(v.approval_id, 64) || !filled(v.workspace_id, 64) || !time(v.created_at) ||
    typeof v.revision !== "number" || !Number.isSafeInteger(v.revision) || v.revision < 1
  ) return null;
  return { approvalId: v.approval_id, workspaceId: v.workspace_id, createdAt: v.created_at, revision: v.revision };
}

export function parseHeldDraftEdit(
  value: unknown,
  isValidEmailAddress: (address: string) => boolean,
): HeldDraftEdit | null {
  const version = parseHeldDraftVersion(value);
  if (!version) return null;
  const v = value as Record<string, unknown>;
  const list = (s: unknown): s is string[] =>
    Array.isArray(s) && s.length <= 50 && s.every((a) => typeof a === "string" && isValidEmailAddress(a));
  if (
    !list(v.to) || !v.to.length || !list(v.cc) || !list(v.bcc) ||
    !filled(v.subject, 1000) || /[\r\n]/.test(v.subject) || !filled(v.text, MAX_BODY) ||
    !(v.html === null || filled(v.html, MAX_BODY)) || !(v.send_at === null || time(v.send_at))
  ) return null;
  return {
    ...version,
    to: v.to,
    cc: v.cc,
    bcc: v.bcc,
    subject: v.subject,
    text: v.text,
    html: v.html,
    sendAt: v.send_at,
  };
}

/** Still the request, and the version of it, that the person was looking at. */
export function heldDraftIsCurrent(
  row: { operation: string; status: string; revision: number; created_at: string; expires_at: string | null },
  edit: Pick<HeldDraftVersion, "revision" | "createdAt">,
  now = Date.now(),
): boolean {
  return row.operation === "draft_send" && row.status === "pending" && row.revision === edit.revision &&
    Date.parse(row.created_at) === Date.parse(edit.createdAt) &&
    (row.expires_at === null || Date.parse(row.expires_at) > now);
}

type StoredDraft = ProviderDraft & DraftReadForSnapshot;

export interface HeldDraftDeps {
  /** The read queueing and the approved send use (index.ts#readDraftForApproval). */
  read(draftId: string): Promise<StoredDraft | null>;
  write(draftId: string, params: ProviderDraftParams): Promise<{ draft_id: string; updated_at?: string }>;
  /**
   * Raise the approval's revision, only while it is still the pending version the
   * person was shown. Asked right before the mailbox is touched. False stops there.
   */
  claim(): Promise<boolean>;
  resolve(draftId: string): Promise<ResolvedDraft>;
  record(previous: ResolvedDraft, draftId: string): Promise<number | null>;
}

export interface HeldDraftRecord {
  payload: Record<string, unknown>;
  summary: Record<string, unknown>;
}

export type HeldDraftResult =
  | ({ status: "ok" } & HeldDraftRecord)
  /** The draft or the request is no longer what the person was shown. Nothing was written. */
  | { status: "changed" }
  /** A rewrite would lose a part of this draft. Nothing was written. */
  | { status: "unsupported" };

const address = (entry: string) => (/<([^<>\s]+)>\s*$/.exec(entry)?.[1] ?? entry).trim().toLowerCase();
/** The senders of this draft that are not the mailbox itself. */
const otherSenders = (inbox: DraftEditorProviderInbox, draft: StoredDraft) =>
  (draft.headerFrom ?? []).filter((from) => address(from) !== inbox.email_address?.toLowerCase());
const threadOf = (draft: StoredDraft) => [draft.inReplyTo, draft.references].map(idList).join("|");

/**
 * A rewrite could not keep all of this draft. IMAP and Gmail rebuild the message
 * with the inbox's own From, from the parts applyDraftPatch knows. Outlook changes
 * named fields and rebuilds nothing.
 */
export function heldDraftIsLocked(inbox: DraftEditorProviderInbox, draft: StoredDraft): boolean {
  if (inbox.provider === "outlook") return false;
  return otherSenders(inbox, draft).length > 0 ||
    (draft.rebuildBlockers ?? []).length > 0 ||
    (!!draft.attachments?.length && !draft.carried) || (draft.carried?.bytes ?? 0) > DRAFT_REBUILD_MAX_BYTES;
}

/**
 * What the review shows. `locked` tells it to offer no edit. Inside the snapshot,
 * which never reaches the send as an argument, and absent when there is nothing to say.
 */
export function heldDraftSnapshot(inbox: DraftEditorProviderInbox, draft: StoredDraft) {
  return {
    ...draftSnapshotOf(draft),
    from: otherSenders(inbox, draft),
    thread: threadOf(draft),
    ...(heldDraftIsLocked(inbox, draft) ? { locked: true } : {}),
  };
}

/**
 * Whether the draft still has the sender and the conversation it was held with.
 * A request from before those were recorded has only its digest. That still
 * proves it when the draft with everything else put back digests to the same.
 */
async function sameOrigin(payload: Record<string, unknown>, next: HeldDraftRecord["payload"], draft: StoredDraft) {
  if (payload[DRAFT_DIGEST_KEY] === next[DRAFT_DIGEST_KEY]) return true;
  const was = approvedDraftSnapshotFrom(payload);
  const now = approvedDraftSnapshotFrom(next);
  if (!was || !now) return false;
  if (was.from && was.thread !== undefined) return was.thread === now.thread && was.from.join() === now.from?.join();
  const before = { ...draft, to: was.to, cc: was.cc, bcc: was.bcc, headerReplyTo: was.reply_to, subject: was.subject,
    bodyText: was.body_text, bodyHtml: was.body_html, attachments: was.attachments };
  for (const subjectAbsent of [false, true]) {
    if (await draftDigest({ ...before, subjectAbsent }) === payload[DRAFT_DIGEST_KEY]) return true;
  }
  return false;
}

async function recordOf(
  inbox: DraftEditorProviderInbox,
  payload: Record<string, unknown>,
  line: ResolvedDraft,
  draft: StoredDraft,
): Promise<HeldDraftRecord> {
  const snapshot = heldDraftSnapshot(inbox, draft);
  return {
    payload: {
      ...heldSendArgs(payload, line.draftId, line, false),
      [DRAFT_SNAPSHOT_KEY]: snapshot,
      [DRAFT_DIGEST_KEY]: await draftDigest(draft),
    },
    summary: { to: snapshot.to, cc: snapshot.cc, subject: snapshot.subject, bcc_count: snapshot.bcc.length },
  };
}

/**
 * What the approval should record when the mailbox no longer holds what it says:
 * the draft reads differently, or has another id. "same" when nothing differs,
 * "gone" when no draft is left to follow, "blocked" when it has another sender or
 * conversation than it was held with. Throws when the mailbox cannot be read.
 * `movedTo` is an id a rewrite just reported, in case its line was not recorded.
 */
export async function refreshHeldDraft(
  deps: Pick<HeldDraftDeps, "read" | "resolve">,
  inbox: DraftEditorProviderInbox,
  payload: Record<string, unknown>,
  movedTo?: string | null,
): Promise<HeldDraftRecord | "same" | "gone" | "blocked"> {
  const stored = typeof payload["draft_id"] === "string" ? payload["draft_id"] : "";
  if (!stored) return "gone";
  const id = movedTo || stored;
  let line = await deps.resolve(id);
  // As the send settles it: an id that still names a message is that message.
  if (needsExistenceCheck(line)) line = preferExistingId(line, await deps.read(id).then(Boolean, () => false));
  if (line.closed !== null) return "gone";
  const draft = await deps.read(line.draftId);
  if (!draft) return "gone";
  const next = await recordOf(inbox, payload, line, draft);
  if (!await sameOrigin(payload, next.payload, draft)) return "blocked";
  const locked = (p: Record<string, unknown>) => (p[DRAFT_SNAPSHOT_KEY] as { locked?: unknown } | undefined)?.locked === true;
  const senders = (p: Record<string, unknown>) => approvedDraftSnapshotFrom(p)?.from?.join() ?? "";
  const same = ["draft_id", "base_revision", DRAFT_DIGEST_KEY].every((key) => next.payload[key] === payload[key]) &&
    locked(next.payload) === locked(payload) && senders(next.payload) === senders(payload);
  return same ? "same" : next;
}

export async function rewriteHeldDraft(
  deps: HeldDraftDeps,
  inbox: DraftEditorProviderInbox,
  payload: Record<string, unknown>,
  edit: HeldDraftEdit,
  /** The id the draft has after the write, before anything else can fail. */
  moved: (draftId: string) => void = () => {},
): Promise<HeldDraftResult> {
  const draftId = typeof payload["draft_id"] === "string" ? payload["draft_id"] : "";
  if (!draftId) return { status: "changed" };
  const line = await deps.resolve(draftId);
  // Rewritten under another id, or already sent or deleted.
  if (line.redirected || line.closed !== null) return { status: "changed" };

  let before: StoredDraft | null = null;
  let stop: "changed" | "unsupported" | null = null;
  const result = await applyDraftPatch(
    {
      getDraft: async (_inbox, id) => {
        before = await deps.read(id);
        if (!before) return null;
        if (checkApprovedDraft(payload[DRAFT_DIGEST_KEY], await draftDigest(before)) !== "match") stop = "changed";
        else if (heldDraftIsLocked(inbox, before)) stop = "unsupported";
        return before;
      },
      // The words, signature and quote exactly as composed for the reviewer, not
      // regenerated here from the text.
      updateDraft: (_inbox, id, params) => {
        const { inlineImages: _regenerated, ...rest } = params;
        const inline = inbox.provider === "outlook" ? [] : before?.carried?.inlineImagesFor?.(edit.html) ?? [];
        return deps.write(id, {
          ...rest,
          body: edit.text,
          htmlBody: edit.html ?? undefined,
          ...(inline.length > 0 ? { inlineImages: inline } : {}),
        });
      },
    },
    inbox,
    draftId,
    { to: edit.to, cc: edit.cc, bcc: edit.bcc, subject: edit.subject, bodyText: edit.text },
    {
      vetoAfterRead: () => stop !== null,
      vetoBeforeWrite: async () => {
        if (!(await deps.claim())) stop = "changed";
        return stop !== null;
      },
    },
  );
  if (!result.ok) {
    if (result.kind === "read_failed" || result.kind === "write_failed") throw result.error;
    return { status: result.kind === "vetoed" ? stop ?? "changed" : result.kind === "not_found" ? "changed" : "unsupported" };
  }

  const nextId = result.saved.draft_id;
  let after: StoredDraft | null = before;
  if (result.written) {
    moved(nextId);
    await deps.record(line, nextId);
    after = await deps.read(nextId).catch(() => null) ?? await deps.read(nextId);
  }
  const stored = before as StoredDraft | null;
  if (!after || !stored) throw new Error("draft_not_found");
  // Another sender, a reply that left its conversation, or a missing file. The
  // caller then runs refreshHeldDraft: a missing file is a new version to read,
  // the other two keep the old digest, so the approved send is refused.
  if (
    threadOf(after) !== threadOf(stored) || otherSenders(inbox, after).join() !== otherSenders(inbox, stored).join() ||
    (after.attachments ?? []).length !== (stored.attachments ?? []).length
  ) throw new Error("draft_rewrite_incomplete");

  return { status: "ok", ...await recordOf(inbox, payload, await deps.resolve(nextId), after) };
}
