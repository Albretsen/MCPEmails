// ---------------------------------------------------------------------------
// compose-files.ts - ChatGPT's `files` on a send, a reply and a forward
// (MCPE-36, 2026-12-06).
//
// ChatGPT hands a tool that declares `_meta["openai/fileParams"]` a file the
// user shared as { download_url, file_id, mime_type?, file_name? }. Until now
// only the draft tools declared it (draft-attachments.ts), so "send this PDF
// to Ann" in ChatGPT had to go through a draft, or the model inlined base64.
//
// For email_send, email_reply and email_forward (and email_compose's send,
// reply and forward) this runs BEFORE the handler: each file is downloaded
// with the draft tools' guarded fetcher and appended to `attachments` as an
// inline { filename, mime_type, data } entry, and `files` is removed. From
// there every path is the one an inline attachment has always taken, which
// matters for two of them:
//
//   * a held send (send approval, recipient rule, fan-out brake) snapshots
//     the arguments and runs them again once approved, possibly hours later.
//     ChatGPT's download_url expires within minutes, so the snapshot has to
//     carry the bytes, not the link;
//   * the idempotency digest and the 10 MB / 20-file limits see one list.
//
// The download_url is never logged, echoed or stored: errors name the file's
// position and name only, and it is gone from the arguments before anything
// is persisted.
//
// Refused from any client but ChatGPT and Codex, exactly like the draft tools:
// a server that fetches whatever URL any caller names is a larger thing than
// this feature needs. Claude passes files as `attachments: [{ upload_id }]`.
// ---------------------------------------------------------------------------

import { decodedBase64ByteLength } from "./attachment-validation.ts";
import {
  type DownloadedFile,
  parseUploadedFiles,
  type UploadedFileRef,
  UploadedFileError,
} from "./draft-attachments.ts";

/** The outbound operations whose schemas take `files`. */
export const COMPOSE_FILE_TOOLS: ReadonlySet<string> = new Set([
  "email_send",
  "email_reply",
  "email_forward",
]);

/**
 * One email's attachment limit: bytes in all, and entries. The byte limit is
 * the default only: index.ts passes its send limit (SEND_MAX_ATTACHMENT_BYTES)
 * as `maxBytes`, so a change to that limit reaches `files` too.
 */
export const COMPOSE_MAX_BYTES = 10 * 1024 * 1024;
export const COMPOSE_MAX_ITEMS = 20;

export type InlineSharedFilesResult =
  | { ok: true; downloaded: number[] }
  | { ok: false; text: string; code: string; failedDownload: boolean };

export interface InlineSharedFilesInput {
  tool: string;
  args: Record<string, unknown>;
  isOpenAiClient: () => Promise<boolean>;
  fetchFile: (tool: string, position: number, ref: UploadedFileRef, budgetBytes: number) => Promise<DownloadedFile>;
  /** The email's attachment byte limit; COMPOSE_MAX_BYTES when absent. */
  maxBytes?: number;
}

/**
 * Downloads `args.files` into `args.attachments`, in place. `downloaded` is
 * each file's size, for the usage count. Nothing is sent by this; a failure
 * means the call must stop with `text`.
 */
export async function inlineSharedFiles(input: InlineSharedFilesInput): Promise<InlineSharedFilesResult> {
  const { tool, args } = input;
  if (!("files" in args)) return { ok: true, downloaded: [] };
  const refuse = (text: string, code = "-32602", failedDownload = false): InlineSharedFilesResult => ({
    ok: false,
    text,
    code,
    failedDownload,
  });
  const parsed = parseUploadedFiles(tool, args["files"]);
  if (!parsed.ok) return refuse(parsed.message, parsed.code);
  if (parsed.files.length === 0) {
    delete args["files"];
    return { ok: true, downloaded: [] };
  }
  if (!(await input.isOpenAiClient())) {
    return refuse(
      `${tool}: files takes files shared in ChatGPT. Pass the file as attachments instead: ` +
        "{ upload_id } from the draft tool's 'upload_link', inline base64 { filename, mime_type, data } " +
        "for a small file, or { source_message_id } for a file already in this inbox. Nothing was sent.",
    );
  }
  const existing = args["attachments"];
  if (existing !== undefined && existing !== null && !Array.isArray(existing)) {
    return refuse(`${tool}: attachments must be an array. Nothing was sent.`);
  }
  const list: unknown[] = Array.isArray(existing) ? [...existing] : [];
  if (list.length + parsed.files.length > COMPOSE_MAX_ITEMS) {
    return refuse(
      `${tool}: attachments and files together must not exceed ${COMPOSE_MAX_ITEMS} files per email. Nothing was sent.`,
    );
  }
  let used = 0;
  for (const entry of list) {
    const data = (entry as { data?: unknown } | null)?.data;
    if (typeof data === "string") used += decodedBase64ByteLength(data) ?? 0;
  }
  const downloaded: number[] = [];
  for (let i = 0; i < parsed.files.length; i++) {
    try {
      const file = await input.fetchFile(tool, i, parsed.files[i], (input.maxBytes ?? COMPOSE_MAX_BYTES) - used);
      used += file.size_bytes;
      downloaded.push(file.size_bytes);
      list.push({ filename: file.filename, mime_type: file.mime_type, data: file.data });
    } catch (err) {
      if (err instanceof UploadedFileError) {
        // The fetcher's wording is a draft's ("the draft was not saved").
        const text = err.message
          .replace(/the draft's new attachments/i, "the email's attachments")
          .replace(/the draft was not saved/i, "nothing was sent");
        return refuse(text, err.code, true);
      }
      throw err;
    }
  }
  args["attachments"] = list;
  delete args["files"];
  return { ok: true, downloaded };
}
