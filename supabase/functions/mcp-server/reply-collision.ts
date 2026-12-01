// ---------------------------------------------------------------------------
// Reply collision check (Linear MCPE-11).
//
// On a mailbox more than one person can send from (company-wide, in a
// workspace with two or more members), two people's assistants must never
// both answer the same customer without knowing it. So before a reply goes
// out, the server looks for a reply by SOMEONE ELSE in the same conversation
// after the message being answered (at most 24 hours back). When there is
// one, the send stops with a plain sentence the assistant can relay:
//
//   "Ola replied in this conversation 4 minutes ago. Send anyway?"
//
// and the same call with `send_anyway: true` sends. No locking, assigning or
// claiming: one check at send time.
//
// WHO REPLIED comes from our own record of sent replies
// (`public.reply_thread_sends`, one row per reply sent from a shared mailbox,
// with the person who sent it), so the answer can name them. Replies sent
// outside MCPEmails are not in it.
//
// THE CONVERSATION is keyed by the thread's root Message-ID (the first id in
// References, else In-Reply-To, else the answered message's own id), which a
// reply and its draft agree on for Gmail and IMAP, and by the conversation id
// on Outlook. Only a SHA-256 of inbox id + key is stored.
//
// FAIL OPEN. This is a courtesy check in front of a send the person asked
// for. Any read failure logs and lets the send through; a record that fails
// is logged and dropped.
//
// Pure apart from the injected db, so it is testable without a database.
// ---------------------------------------------------------------------------

export const REPLY_COLLISION_ERROR_CODE = "reply_collision";
export const REPLY_COLLISION_META_KEY = "com.mcpemails/reply_collision";
/** The argument that sends anyway. Advertised on email_send, email_reply and draft_send. */
export const SEND_ANYWAY_ARG = "send_anyway";
/** How far back a reply counts. Older ones are history, not a collision. */
export const REPLY_COLLISION_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The caller asked to send despite a collision. */
export function wantsSendAnyway(args: Record<string, unknown> | null | undefined): boolean {
  return !!args && args[SEND_ANYWAY_ARG] === true;
}

/** Every `<id>` in a Message-ID / In-Reply-To / References value, in order, without brackets. */
export function messageIdsIn(value: string | readonly string[] | null | undefined): string[] {
  if (!value) return [];
  const text = Array.isArray(value) ? value.join(" ") : String(value);
  const ids: string[] = [];
  for (const m of text.matchAll(/<([^<>\s]+)>/g)) ids.push(m[1]);
  if (ids.length === 0) {
    // A bare id without brackets (some callers pass it that way).
    for (const token of text.split(/[\s,]+/)) {
      const t = token.trim();
      if (t.includes("@")) ids.push(t);
    }
  }
  return ids;
}

export interface ThreadKeyInput {
  provider: string;
  /** Outlook conversation id, when known. */
  conversationId?: string | null;
  /** References of the message being answered, or of the outgoing reply. */
  references?: string | readonly string[] | null;
  /** In-Reply-To of the outgoing reply (the answered message's id). */
  inReplyTo?: string | null;
  /** The answered message's own Message-ID (email_reply reads it). */
  messageId?: string | null;
}

/**
 * The conversation key, or null when nothing identifies one. Outlook uses the
 * conversation id when it has one; everything else the root Message-ID.
 */
export function threadKey(input: ThreadKeyInput): string | null {
  if (input.provider === "outlook" && input.conversationId) return `o:${input.conversationId}`;
  const root = messageIdsIn(input.references)[0] ??
    messageIdsIn(input.inReplyTo ?? null)[0] ??
    messageIdsIn(input.messageId ?? null)[0];
  return root ? `m:${root.trim()}` : null;
}

/** SHA-256 hex of inbox id + key: what is stored and compared. */
export async function threadHash(inboxId: string, key: string): Promise<string> {
  const bytes = new TextEncoder().encode(`reply-thread:${inboxId}:${key}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** One reply by someone else, newest first. */
export interface OtherReply {
  sentAt: string;
  /** Display name, else email, else null (a deleted user or an unattended send). */
  who: string | null;
}

/** Parse the jsonb answer of `reply_thread_recent`. Malformed rows are dropped. */
export function parseRecentReplies(raw: unknown): OtherReply[] {
  if (!Array.isArray(raw)) return [];
  const out: OtherReply[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const sentAt = typeof r.sent_at === "string" ? r.sent_at : null;
    if (!sentAt || !Number.isFinite(Date.parse(sentAt))) continue;
    const name = typeof r.name === "string" && r.name.trim() ? r.name.trim() : null;
    const email = typeof r.email === "string" && r.email.trim() ? r.email.trim() : null;
    out.push({ sentAt, who: name ?? email });
  }
  return out.sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt));
}

/** "just now", "1 minute ago", "4 minutes ago", "2 hours ago". */
export function agoText(sentAt: string, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - Date.parse(sentAt)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes === 1) return "1 minute ago";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
}

/** "Ola replied 4 minutes ago." / "Someone else replied ..." - the sentence a person reads. */
export function collisionSentence(replies: readonly OtherReply[], nowMs: number): string {
  const newest = replies[0];
  const who = newest?.who ?? "Someone else";
  const ago = newest ? agoText(newest.sentAt, nowMs) : "recently";
  const more = replies.length > 1 ? ` (${replies.length} replies by others since)` : "";
  return `${who} replied to this conversation ${ago}${more}.`;
}

export interface CollisionRefusal {
  result: {
    content: { type: "text"; text: string }[];
    isError: true;
    _meta: Record<string, unknown>;
  };
  logStatus: "error";
  logErrorCode: typeof REPLY_COLLISION_ERROR_CODE;
}

/**
 * The tool result for a stopped send: plain text the assistant relays, and the
 * machine-readable details in `_meta` (the card and the web client read them).
 */
export function collisionRefusal(tool: string, replies: readonly OtherReply[], nowMs: number): CollisionRefusal {
  const sentence = collisionSentence(replies, nowMs);
  const newest = replies[0];
  const text =
    `${tool}: not sent. ${sentence} This mailbox is shared, so a teammate may already have answered. ` +
    "Tell the user who replied and when, and ask whether to send anyway (read the conversation first if " +
    "you have not seen that reply). If they say yes, repeat the same call with send_anyway: true.";
  return {
    result: {
      content: [{ type: "text", text }],
      isError: true,
      _meta: {
        [REPLY_COLLISION_META_KEY]: {
          error_code: REPLY_COLLISION_ERROR_CODE,
          message: sentence,
          replied_by: newest?.who ?? null,
          replied_at: newest?.sentAt ?? null,
          replies: replies.length,
          retry_argument: SEND_ANYWAY_ARG,
        },
      },
    },
    logStatus: "error",
    logErrorCode: REPLY_COLLISION_ERROR_CODE,
  };
}

/** The collision details out of a tool result's `_meta`, or null. */
export function collisionMetaOf(result: unknown): { message: string; replied_by: string | null; replied_at: string | null } | null {
  const meta = (result as { _meta?: Record<string, unknown> } | null)?._meta?.[REPLY_COLLISION_META_KEY];
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  if (m.error_code !== REPLY_COLLISION_ERROR_CODE || typeof m.message !== "string") return null;
  return {
    message: m.message,
    replied_by: typeof m.replied_by === "string" ? m.replied_by : null,
    replied_at: typeof m.replied_at === "string" ? m.replied_at : null,
  };
}

// deno-lint-ignore no-explicit-any
type Db = any;

/** Can more than one person send from this mailbox? False on any failure (fail open). */
export async function inboxIsShared(db: Db, inboxId: string): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("inbox_reply_shared", { p_inbox_id: inboxId });
    if (error) {
      console.error("[mcp-server] reply_collision_shared_failed", { inbox_id: inboxId, error: error.message });
      return false;
    }
    return data === true;
  } catch (e) {
    console.error("[mcp-server] reply_collision_shared_failed", {
      inbox_id: inboxId,
      error: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}

/** Replies by someone else in this conversation after `sinceIso` (window-capped). [] on failure. */
export async function recentOtherReplies(
  db: Db,
  input: { inboxId: string; threadHash: string; sinceIso: string | null; userId: string | null; apiKeyId: string | null },
): Promise<OtherReply[]> {
  try {
    const { data, error } = await db.rpc("reply_thread_recent", {
      p_inbox_id: input.inboxId,
      p_thread_hash: input.threadHash,
      p_since: input.sinceIso,
      p_user_id: input.userId,
      p_api_key_id: input.apiKeyId,
    });
    if (error) {
      console.error("[mcp-server] reply_collision_read_failed", { inbox_id: input.inboxId, error: error.message });
      return [];
    }
    return parseRecentReplies(data);
  } catch (e) {
    console.error("[mcp-server] reply_collision_read_failed", {
      inbox_id: input.inboxId,
      error: e instanceof Error ? e.message : String(e),
    });
    return [];
  }
}

/** Record one sent reply. Never throws. */
export async function recordThreadReply(
  db: Db,
  input: { workspaceId: string; inboxId: string; threadHash: string; userId: string | null; apiKeyId: string | null },
): Promise<void> {
  try {
    const { error } = await db.rpc("reply_thread_record", {
      p_workspace_id: input.workspaceId,
      p_inbox_id: input.inboxId,
      p_thread_hash: input.threadHash,
      p_user_id: input.userId,
      p_api_key_id: input.apiKeyId,
    });
    if (error) console.error("[mcp-server] reply_collision_record_failed", { inbox_id: input.inboxId, error: error.message });
  } catch (e) {
    console.error("[mcp-server] reply_collision_record_failed", {
      inbox_id: input.inboxId,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/** What the gate hands back to a send that may go ahead. */
export interface CollisionPass {
  /** Set on a shared mailbox: record the reply under this hash once it is sent. */
  record: { inboxId: string; threadHash: string } | null;
}

/**
 * The whole check, provider-neutral. `facts` is read only on a shared mailbox
 * (it may cost a provider call); it returns the thread key and the time of the
 * answered message, or null when the reply cannot be placed in a thread.
 */
export async function replyCollisionCheck(
  db: Db,
  input: {
    tool: string;
    inboxId: string;
    userId: string | null;
    apiKeyId: string | null;
    sendAnyway: boolean;
    facts: () => Promise<{ key: string | null; sinceIso: string | null } | null>;
    nowMs?: number;
  },
): Promise<CollisionRefusal | CollisionPass> {
  if (!(await inboxIsShared(db, input.inboxId))) return { record: null };
  let facts: { key: string | null; sinceIso: string | null } | null = null;
  try {
    facts = await input.facts();
  } catch (e) {
    console.error("[mcp-server] reply_collision_facts_failed", {
      inbox_id: input.inboxId,
      error: e instanceof Error ? e.message : String(e),
    });
    return { record: null };
  }
  if (!facts?.key) return { record: null };
  const hash = await threadHash(input.inboxId, facts.key);
  const record = { inboxId: input.inboxId, threadHash: hash };
  if (input.sendAnyway) {
    console.info("[mcp-server] reply_collision_overridden", { inbox_id: input.inboxId, tool: input.tool });
    return { record };
  }
  const replies = await recentOtherReplies(db, {
    inboxId: input.inboxId,
    threadHash: hash,
    sinceIso: facts.sinceIso,
    userId: input.userId,
    apiKeyId: input.apiKeyId,
  });
  if (replies.length === 0) return { record };
  console.info("[mcp-server] reply_collision_stopped", { inbox_id: input.inboxId, tool: input.tool, replies: replies.length });
  return collisionRefusal(input.tool, replies, input.nowMs ?? Date.now());
}

export function isCollisionRefusal(v: CollisionRefusal | CollisionPass): v is CollisionRefusal {
  return (v as CollisionRefusal).logErrorCode === REPLY_COLLISION_ERROR_CODE;
}
