// ---------------------------------------------------------------------------
// A person rewrites a held `draft{action:"send"}` while reviewing it.
//
// The approved send delivers the draft the MAILBOX holds, and only while it
// still digests to what the approval recorded (draft-send-snapshot.ts). So an
// edit is two writes, in this order: the draft, through the same read-merge-
// write as the draft editor card (mcp-app-drafts.ts#applyDraftPatch: threading,
// Reply-To and files kept, no second copy left behind), and then the approval,
// with the server's own new read of that draft. Stopping between the two leaves
// an approval whose digest matches nothing, which is refused, never sent.
//
// index.ts owns the provider calls, the database and the route.
// ---------------------------------------------------------------------------

import { heldSendArgs } from "./draft-send-plan.ts";
import type { ResolvedDraft } from "./draft-lineage.ts";
import {
  checkApprovedDraft,
  DRAFT_DIGEST_KEY,
  DRAFT_SNAPSHOT_KEY,
  draftDigest,
  type DraftReadForSnapshot,
  draftSnapshotOf,
} from "./draft-send-snapshot.ts";
import {
  applyDraftPatch,
  type DraftEditorProviderInbox,
  type ProviderDraft,
  type ProviderDraftParams,
} from "./mcp-app-drafts.ts";

export interface HeldDraftEdit {
  approvalId: string;
  workspaceId: string;
  createdAt: string;
  revision: number;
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

export function parseHeldDraftEdit(
  value: unknown,
  isValidEmailAddress: (address: string) => boolean,
): HeldDraftEdit | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const filled = (s: unknown, max: number): s is string => typeof s === "string" && !!s.trim() && s.length <= max;
  const list = (s: unknown): s is string[] =>
    Array.isArray(s) && s.length <= 50 && s.every((a) => typeof a === "string" && isValidEmailAddress(a));
  const time = (s: unknown): s is string => typeof s === "string" && Number.isFinite(Date.parse(s));
  if (
    !filled(v.approval_id, 64) || !filled(v.workspace_id, 64) || !time(v.created_at) ||
    typeof v.revision !== "number" || !Number.isSafeInteger(v.revision) || v.revision < 1 ||
    !list(v.to) || !v.to.length || !list(v.cc) || !list(v.bcc) ||
    !filled(v.subject, 1000) || /[\r\n]/.test(v.subject) || !filled(v.text, MAX_BODY) ||
    !(v.html === null || filled(v.html, MAX_BODY)) || !(v.send_at === null || time(v.send_at))
  ) return null;
  return {
    approvalId: v.approval_id,
    workspaceId: v.workspace_id,
    createdAt: v.created_at,
    revision: v.revision,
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
  edit: HeldDraftEdit,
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
  /** Asked again right before the mailbox is touched. */
  stillPending(): Promise<boolean>;
  resolve(draftId: string): Promise<ResolvedDraft>;
  record(previous: ResolvedDraft, draftId: string): Promise<number | null>;
}

export type HeldDraftResult =
  | { status: "ok"; payload: Record<string, unknown>; summary: Record<string, unknown> }
  /** The draft or the request is no longer what the person was shown. Nothing was written. */
  | { status: "changed" }
  /** A rewrite would lose a part of this draft. Nothing was written. */
  | { status: "unsupported" };

const address = (entry: string) => (/<([^<>\s]+)>\s*$/.exec(entry)?.[1] ?? entry).trim().toLowerCase();
const ids = (value: string | undefined) => (value ?? "").split(/\s+/).filter(Boolean).join(" ");

export async function rewriteHeldDraft(
  deps: HeldDraftDeps,
  inbox: DraftEditorProviderInbox,
  payload: Record<string, unknown>,
  edit: HeldDraftEdit,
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
        // IMAP and Gmail rebuild the message with the inbox's own From.
        else if (
          inbox.provider !== "outlook" &&
          (before.headerFrom ?? []).some((from) => address(from) !== inbox.email_address?.toLowerCase())
        ) stop = "unsupported";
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
        if (!(await deps.stillPending())) stop = "changed";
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
    await deps.record(line, nextId);
    after = await deps.read(nextId).catch(() => null) ?? await deps.read(nextId);
  }
  const stored = before as StoredDraft | null;
  if (!after || !stored) throw new Error("draft_not_found");
  // The reply would leave its conversation, or a file would be missing. The
  // approval keeps its old digest, so nothing can be sent.
  if (
    ids(after.inReplyTo) !== ids(stored.inReplyTo) || ids(after.references) !== ids(stored.references) ||
    (after.attachments ?? []).length !== (stored.attachments ?? []).length
  ) throw new Error("draft_rewrite_incomplete");

  const snapshot = draftSnapshotOf(after);
  return {
    status: "ok",
    payload: {
      ...heldSendArgs(payload, nextId, await deps.resolve(nextId), false),
      [DRAFT_SNAPSHOT_KEY]: snapshot,
      [DRAFT_DIGEST_KEY]: await draftDigest(after),
    },
    summary: { to: snapshot.to, cc: snapshot.cc, subject: snapshot.subject, bcc_count: snapshot.bcc.length },
  };
}
