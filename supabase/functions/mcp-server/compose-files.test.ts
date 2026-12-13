import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { COMPOSE_FILE_TOOLS, inlineSharedFiles } from "./compose-files.ts";
import { type DownloadedFile, FILE_PARAM_TOOLS, UploadedFileError, type UploadedFileRef } from "./draft-attachments.ts";
import { attachmentAuditDetails, dropUploadLinkContext } from "./attachment-usage.ts";

const URL_SECRET = "https://files.oaiusercontent.com/file-abc?sig=SECRET";

function fetcher(bytes: number, calls: { ref: UploadedFileRef; budget: number }[] = []) {
  return (_tool: string, _i: number, ref: UploadedFileRef, budget: number): Promise<DownloadedFile> => {
    calls.push({ ref, budget });
    if (bytes > budget) {
      throw new UploadedFileError(
        "attachment_too_large",
        "email_send: files[0] would take the draft's new attachments past 10 MB, so the draft was not saved.",
      );
    }
    return Promise.resolve({
      filename: ref.file_name ?? "attachment.pdf",
      mime_type: ref.mime_type ?? "application/pdf",
      data: btoa("x".repeat(bytes)),
      size_bytes: bytes,
    });
  };
}

Deno.test("every compose tool that takes files declares openai/fileParams", () => {
  for (const tool of COMPOSE_FILE_TOOLS) assert(FILE_PARAM_TOOLS.has(tool), tool);
});

Deno.test("ChatGPT files become inline attachments and files is removed", async () => {
  const args: Record<string, unknown> = {
    to: ["b@example.com"],
    attachments: [{ filename: "a.txt", mime_type: "text/plain", data: btoa("hello") }],
    files: [{ download_url: URL_SECRET, file_id: "file-abc", file_name: "Report.pdf", mime_type: "application/pdf" }],
  };
  const calls: { ref: UploadedFileRef; budget: number }[] = [];
  const result = await inlineSharedFiles({
    tool: "email_send",
    args,
    isOpenAiClient: () => Promise.resolve(true),
    fetchFile: fetcher(1000, calls),
  });
  assert(result.ok);
  assertEquals(result.downloaded, [1000]);
  assertFalse("files" in args);
  const list = args["attachments"] as { filename: string; mime_type: string; data: string }[];
  assertEquals(list.length, 2);
  assertEquals(list[1].filename, "Report.pdf");
  assertEquals(list[1].mime_type, "application/pdf");
  // The budget already counts the inline file.
  assertEquals(calls[0].budget, 10 * 1024 * 1024 - 5);
  // The link is gone from everything that may be stored or logged.
  assertFalse(JSON.stringify(args).includes("SECRET"));
});

Deno.test("files from a client that is not ChatGPT are refused, naming upload_link", async () => {
  const args: Record<string, unknown> = { files: [{ download_url: URL_SECRET, file_id: "f" }] };
  const result = await inlineSharedFiles({
    tool: "email_reply",
    args,
    isOpenAiClient: () => Promise.resolve(false),
    fetchFile: fetcher(10),
  });
  assertFalse(result.ok);
  if (!result.ok) {
    assert(result.text.includes("upload_link"));
    assertFalse(result.text.includes("SECRET"));
    assertFalse(result.failedDownload);
  }
});

Deno.test("a failed download says nothing was sent and never echoes the URL", async () => {
  const args: Record<string, unknown> = { files: [{ download_url: URL_SECRET, file_id: "f" }] };
  const result = await inlineSharedFiles({
    tool: "email_forward",
    args,
    isOpenAiClient: () => Promise.resolve(true),
    fetchFile: fetcher(11 * 1024 * 1024),
  });
  assertFalse(result.ok);
  if (!result.ok) {
    assertEquals(result.code, "attachment_too_large");
    assert(result.failedDownload);
    assert(result.text.includes("nothing was sent"));
    assertFalse(result.text.includes("draft"));
    assertFalse(result.text.includes("SECRET"));
  }
});

Deno.test("no files, an empty list, and too many entries", async () => {
  const none: Record<string, unknown> = { to: ["b@example.com"] };
  assert((await inlineSharedFiles({ tool: "email_send", args: none, isOpenAiClient: () => Promise.resolve(true), fetchFile: fetcher(1) })).ok);
  const empty: Record<string, unknown> = { files: [] };
  assert((await inlineSharedFiles({ tool: "email_send", args: empty, isOpenAiClient: () => Promise.resolve(false), fetchFile: fetcher(1) })).ok);
  assertFalse("files" in empty);
  const many: Record<string, unknown> = {
    attachments: Array.from({ length: 20 }, () => ({ source_message_id: "m" })),
    files: [{ download_url: URL_SECRET, file_id: "f" }],
  };
  const result = await inlineSharedFiles({ tool: "email_send", args: many, isOpenAiClient: () => Promise.resolve(true), fetchFile: fetcher(1) });
  assertFalse(result.ok);
});

Deno.test("upload_link drops inbox_id, inbox and draft_id and keeps the rest", () => {
  const args: Record<string, unknown> = { action: "upload_link", filename: "a.pdf", inbox_id: "x", inbox: "y", draft_id: "z" };
  assertEquals(dropUploadLinkContext(args).sort(), ["draft_id", "inbox", "inbox_id"]);
  assertEquals(args, { action: "upload_link", filename: "a.pdf" });
  assertEquals(dropUploadLinkContext({ filename: "a.pdf" }), []);
});

Deno.test("attachment audit details hold a closed code, never a value", () => {
  assertEquals(attachmentAuditDetails("draft_upload_link", "upload_link", "filename_missing"), {
    phase: "attachment",
    tool: "draft_upload_link",
    source: "upload_link",
    reason: "filename_missing",
  });
  assertEquals(attachmentAuditDetails("email_send", "chatgpt_files", "https://x/y?z").reason, "other");
});

Deno.test("the byte budget follows the send limit index.ts passes", async () => {
  const args: Record<string, unknown> = { files: [{ download_url: URL_SECRET, file_id: "file-abc" }] };
  const calls: { ref: UploadedFileRef; budget: number }[] = [];
  const result = await inlineSharedFiles({
    tool: "email_send",
    args,
    isOpenAiClient: () => Promise.resolve(true),
    fetchFile: fetcher(1000, calls),
    maxBytes: 15 * 1024 * 1024,
  });
  assert(result.ok);
  assertEquals(calls[0].budget, 15 * 1024 * 1024);
});
