// ---------------------------------------------------------------------------
// bulk-attachment-delivery.ts - `include_attachments` reads for ChatGPT and
// Claude (MCPE-32 follow-up, 2026-12-07).
//
// email_read and email_read_batch with `include_attachments: true` return every
// attachment's bytes as base64 in `attachments[].data`, inside the JSON. In
// ChatGPT a 2 MB file there ends the conversation ("maximum length for this
// conversation", staging 2026-12-07), exactly as it did on the single-download
// path before download-content-blocks.ts#deliverDownload.
//
// For the blob hosts (ChatGPT, Claude) this moves each file out of the JSON:
//   * while the call's running total stays within the host's inline ceiling
//     (inlineMaxBytesFor: ChatGPT 1,000,000 B, Claude 10,500,000 B), the file
//     becomes one content block, built by deliverDownload so it is the same
//     block a single download gives (resource.blob, an image block, or a text
//     resource), and its entry says `delivery` and has `data: null`;
//   * past the ceiling, the entry gets a one-hour live link
//     (download-links.ts) instead, `delivery: "link"`;
//   * if a link cannot be made, the entry keeps metadata only with a note to
//     download it on its own, which still beats ending the chat.
// Entries the reader already left without bytes (over the 2 MB bulk limit or
// the 10 MB per-call budget) are untouched. Every other client, client-api and
// automations never reach this module: the caller only calls it when the MCP
// call's FileDelivery says the host takes blobs.
// ---------------------------------------------------------------------------

import { type DownloadLink, deliverDownload, type FileDelivery } from "./download-content-blocks.ts";

export interface BulkAttachmentEntry {
  attachment_index?: number;
  filename: string;
  mime_type: string;
  size_bytes: number;
  data: string | null;
  note?: string;
  delivery?: string;
  download_url?: string;
  download_expires_at?: string;
}

export interface BulkMessage {
  id: string;
  attachments: BulkAttachmentEntry[];
}

export interface BulkDeliveryInput {
  delivery: FileDelivery;
  inboxId: string;
  /** The host's inline ceiling for the whole call, in bytes. */
  inlineLimit: number;
  /** A live link for one file, or null when none could be made. */
  mintLink(messageId: string, attachmentIndex: number, bytes: Uint8Array): Promise<DownloadLink | null>;
}

export interface BulkDeliveryOutcome {
  /** Content blocks to append after the JSON text block, one per inline file. */
  blocks: Record<string, unknown>[];
  inlineBytes: number;
  files: number;
  links: number;
  omitted: number;
}

export function base64Bytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * Rewrites `messages` in place (their attachment entries) and returns the
 * blocks that now carry the bytes. Call it only for a blob host.
 */
export async function deliverBulkAttachments(
  messages: BulkMessage[],
  input: BulkDeliveryInput,
): Promise<BulkDeliveryOutcome> {
  const out: BulkDeliveryOutcome = { blocks: [], inlineBytes: 0, files: 0, links: 0, omitted: 0 };
  for (const message of messages) {
    for (let pos = 0; pos < message.attachments.length; pos++) {
      const att = message.attachments[pos];
      if (typeof att.data !== "string") continue;
      const index = att.attachment_index ?? pos;
      const data = att.data;
      const bytes = base64Bytes(data);
      att.data = null;
      if (out.inlineBytes + bytes.length <= input.inlineLimit) {
        const uriPath = `inbox/${input.inboxId}/message/${encodeURIComponent(message.id)}/attachment/${index}`;
        const delivered = deliverDownload(
          {
            uri: `mcpemails://${uriPath}/${encodeURIComponent(att.filename)}`,
            uriPath,
            filename: att.filename,
            mimeType: att.mime_type,
            data,
          },
          { data },
          input.delivery,
        );
        out.blocks.push(delivered.content[0]);
        att.delivery = String(delivered.structuredContent["delivery"] ?? "file");
        out.inlineBytes += bytes.length;
        out.files++;
        continue;
      }
      const link = await input.mintLink(message.id, index, bytes);
      if (link) {
        att.delivery = "link";
        att.download_url = link.url;
        att.download_expires_at = link.expiresAt;
        out.links++;
      } else {
        att.note = `Not included inline: too large to hand over inside this chat. ` +
          `Download it on its own with email_read action: attachment, attachment_index: ${index}.`;
        out.omitted++;
      }
    }
  }
  return out;
}
