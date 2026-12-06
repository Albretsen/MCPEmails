// ---------------------------------------------------------------------------
// attachment-usage.ts - why an attach route failed, and how often each one is
// used, kept where the 2-hour upload slots cannot take it with them
// (MCPE-36, 2026-12-06).
//
// ── THE upload_link FAILURES ───────────────────────────────────────────────
// `draft` action 'upload_link' failed 178 times in its first 18 days in
// production (25.6% of calls), all -32602. activity_log.error_details showed
// every one: 176 were the schema refusing `inbox_id`, `inbox` or `draft_id`,
// which every OTHER draft action takes, so a model naturally sends them. The
// model then retried without them and succeeded about 4 s later. A slot is a
// workspace's, not an inbox's, so those arguments say nothing the slot needs:
// they are dropped before validation (`dropUploadLinkContext`) and the call
// succeeds the first time. The advertised schema is unchanged.
//
// ── EVERY FAILURE SAYS WHY ─────────────────────────────────────────────────
// A refusal inside the handler (filename missing, size too large, storage
// down) logged a bare code. `attachmentAuditDetails` is the value-free reason
// written to activity_log.error_details: a closed code, never a filename,
// size, URL or id.
//
// ── DURABLE COUNTS ─────────────────────────────────────────────────────────
// attachment_uploads rows are purged a day after they expire, so "how many
// uploads were created and used" could not be answered a week later.
// public.attachment_usage_events (migration 20261206170000) is never purged:
// database triggers on attachment_uploads write `issued`, `consumed` and
// `expired_unused`, and this module writes the ChatGPT `files` downloads,
// which have no slot row. No filenames, no URLs.
// ---------------------------------------------------------------------------

/** Arguments a model sends to 'upload_link' that a workspace slot does not use. */
export const UPLOAD_LINK_CONTEXT_ARGUMENTS = ["inbox_id", "inbox", "draft_id"] as const;

/**
 * Removes `inbox_id`, `inbox` and `draft_id` from an 'upload_link' call, in
 * place, and returns the names removed. The slot belongs to the workspace and
 * the file is attached later with `attachments: [{ upload_id }]`, so none of
 * them changes what the call does.
 */
export function dropUploadLinkContext(args: Record<string, unknown>): string[] {
  const dropped: string[] = [];
  for (const name of UPLOAD_LINK_CONTEXT_ARGUMENTS) {
    if (name in args) {
      delete args[name];
      dropped.push(name);
    }
  }
  return dropped;
}

/** Where a file came from. */
export type AttachmentSource = "upload_link" | "upload_id" | "chatgpt_files";

/** Value-free failure details for activity_log.error_details. */
export interface AttachmentAuditDetails {
  phase: "attachment";
  tool: string;
  source: AttachmentSource;
  /** A closed code: the tool error code, never a value. */
  reason: string;
}

const REASON = /^[a-z0-9_-]{1,40}$/;

export function attachmentAuditDetails(
  tool: string,
  source: AttachmentSource,
  reason: string,
): AttachmentAuditDetails {
  return { phase: "attachment", tool, source, reason: REASON.test(reason) ? reason : "other" };
}

/** One row of public.attachment_usage_events. */
export interface AttachmentUsageEvent {
  workspace_id: string;
  source: AttachmentSource;
  event: "downloaded" | "download_failed";
  tool: string;
  size_bytes?: number | null;
  reason?: string | null;
}

// deno-lint-ignore no-explicit-any
type AnyClient = any;

/** Writes the events; never throws and never delays the caller's answer. */
export async function recordAttachmentUsage(client: AnyClient, events: readonly AttachmentUsageEvent[]): Promise<void> {
  if (events.length === 0) return;
  try {
    const { error } = await client.from("attachment_usage_events").insert(
      events.map((e) => ({
        workspace_id: e.workspace_id,
        source: e.source,
        event: e.event,
        tool: e.tool,
        size_bytes: e.size_bytes ?? null,
        reason: e.reason && REASON.test(e.reason) ? e.reason : null,
      })),
    );
    if (error) console.warn("[mcp-server] attachment_usage_write_failed", { error: error.message });
  } catch (err) {
    console.warn("[mcp-server] attachment_usage_write_failed", { error: err instanceof Error ? err.message : String(err) });
  }
}
