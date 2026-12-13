import { recordStage } from "./byte-budget.ts";
// Single-file downloads and send-by-reference share this one-shot read. The
// returned lazy MIME parts keep their own bytes alive just until selection.
// No open connection, raw-message cache or second MIME walk is needed.
import { ImapAuthError, type ImapClient } from "./imap-client.ts";
import { imapMailboxForServerFolder } from "./imap-folder-target.ts";
import { ImapSession } from "./imap-session.ts";
import { type MimeAttachment, parseEmailAttachments } from "./mime.ts";

export async function imapAttachmentsOnce(
  open: () => Promise<ImapClient>,
  folder: string,
  uid: number,
): Promise<MimeAttachment[]> {
  if (!Number.isFinite(uid) || uid <= 0) throw new Error("message_not_found");
  const session = new ImapSession(open);
  try {
    const client = await session.select(imapMailboxForServerFolder(folder));
    const msg = await client.fetchMessageRaw(uid);
    if (!msg) throw new Error("message_not_found");
    const start = performance.now();
    const parts = parseEmailAttachments(msg.raw);
    recordStage("parse", start);
    return parts;
  } catch (err) {
    if (err instanceof ImapAuthError) throw new Error("imap_auth_failed");
    if (!(err instanceof Error && err.message === "message_not_found")) await session.invalidate();
    throw err;
  } finally {
    await session.release();
  }
}
