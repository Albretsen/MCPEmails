import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  DOWNLOAD_MAX_BYTES,
  EXTRACT_MAX_BYTES,
  formatMb,
  IMAP_MAX_LITERAL_BYTES,
  ORIGINAL_MAX_BYTES,
  providerSendLimitMessage,
  SEND_MAX_BYTES,
  UPLOAD_MAX_BYTES,
} from "./file-limits.ts";

const MB = 1024 * 1024;

Deno.test("formatMb prints whole megabytes without a decimal", () => {
  assertEquals(formatMb(25 * MB), "25 MB");
  assertEquals(formatMb(2.5 * MB), "2.5 MB");
});

Deno.test("the IMAP literal ceiling clears the largest download's message and the largest .eml", () => {
  // An attachment travels base64 in its message: a third larger plus line breaks.
  assert(IMAP_MAX_LITERAL_BYTES >= Math.ceil(DOWNLOAD_MAX_BYTES * 1.37));
  assert(IMAP_MAX_LITERAL_BYTES >= ORIGINAL_MAX_BYTES);
  assert(EXTRACT_MAX_BYTES <= DOWNLOAD_MAX_BYTES, "extraction downloads through the download path");
  assert(UPLOAD_MAX_BYTES <= SEND_MAX_BYTES, "one upload is never more than a whole message's worth");
});

Deno.test("the storage buckets follow the limits module", async () => {
  const dir = new URL("../../migrations/", import.meta.url);
  const latest = new Map<string, number>();
  const names = [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => n.endsWith(".sql")).sort();
  for (const name of names) {
    const sql = await Deno.readTextFile(new URL(name, dir));
    for (const m of sql.matchAll(/set file_size_limit = (\d+) where id = '([a-z-]+)'/g)) {
      latest.set(m[2], Number(m[1]));
    }
    for (const m of sql.matchAll(/values \('([a-z-]+)', '[a-z-]+', false, (\d+)\)/g)) {
      latest.set(m[1], Number(m[2]));
    }
  }
  assertEquals(latest.get("attachment-uploads"), UPLOAD_MAX_BYTES);
  assertEquals(latest.get("attachment-downloads"), Math.max(DOWNLOAD_MAX_BYTES, ORIGINAL_MAX_BYTES));
});

Deno.test("a send over Gmail's own limit names Gmail as the limit", () => {
  assertEquals(providerSendLimitMessage("gmail", 20 * MB), null);
  const text = providerSendLimitMessage("gmail", 30 * MB)!;
  assertStringIncludes(text, "Gmail accepts messages up to 25 MB");
  assertStringIncludes(text, "not MCPEmails");
});
