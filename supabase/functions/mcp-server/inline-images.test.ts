import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  findContentIdPart,
  inlineImagesReferencedBy,
  inlinePartFilename,
  mergeInlineImages,
  normalizeContentId,
  referencedContentIds,
} from "./inline-images.ts";
import { contentIdParts } from "./mime.ts";
import { carriedAttachmentsOf } from "./draft-attachments.ts";
import { draftRebuildBlockers } from "./draft-rebuild.ts";
import { buildDraftMime } from "./mime-build.ts";
import { parseEmail } from "./mime.ts";

// A 1x1 PNG.
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PNG = Uint8Array.from(atob(PNG_B64), (c) => c.charCodeAt(0));

function draftWithInlineImage(html: string, opts: { named?: boolean } = {}): string {
  return [
    "From: a@example.com",
    "To: b@example.com",
    "Subject: Logo",
    "MIME-Version: 1.0",
    'Content-Type: multipart/alternative; boundary="alt"',
    "",
    "--alt",
    "Content-Type: text/plain; charset=UTF-8",
    "",
    "Hello",
    "--alt",
    'Content-Type: multipart/related; type="text/html"; boundary="rel"',
    "",
    "--rel",
    "Content-Type: text/html; charset=UTF-8",
    "",
    html,
    "--rel",
    `Content-Type: image/png${opts.named ? '; name="logo.png"' : ""}`,
    "Content-Transfer-Encoding: base64",
    "Content-ID: <Logo@Example>",
    ...(opts.named ? ['Content-Disposition: inline; filename="logo.png"'] : []),
    "",
    PNG_B64,
    "--rel--",
    "--alt--",
    "",
  ].join("\r\n");
}

Deno.test("normalizeContentId strips cid:, brackets, escapes and case", () => {
  assertEquals(normalizeContentId("cid:Logo%40Example"), "logo@example");
  assertEquals(normalizeContentId("<Logo@Example>"), "logo@example");
  assertEquals(normalizeContentId("  CID:<a@b> "), "a@b");
});

Deno.test("referencedContentIds reads every cid: in the HTML", () => {
  const ids = referencedContentIds('<img src="cid:one@x"><img src=\'cid:Two%40x\'>');
  assertEquals([...ids].sort(), ["one@x", "two@x"]);
});

Deno.test("contentIdParts finds a nameless inline image parseEmail does not list", () => {
  const raw = draftWithInlineImage('<p>Hi</p><img src="cid:Logo@Example">');
  assertEquals(parseEmail(raw).attachments.length, 0);
  const parts = contentIdParts(raw);
  assertEquals(parts.length, 1);
  assertEquals(parts[0].contentId, "Logo@Example");
  assertEquals(parts[0].mimeType, "image/png");
  assertEquals([...parts[0].content], [...PNG]);
});

Deno.test("findContentIdPart matches the cid: form an HTML body uses, byte exact", () => {
  const raw = draftWithInlineImage('<img src="cid:Logo@Example">');
  const part = findContentIdPart(raw, "cid:logo%40example");
  assert(part);
  assertEquals([...part.content], [...PNG]);
  assertEquals(inlinePartFilename(part), "Logo.png");
  assertEquals(findContentIdPart(raw, "cid:other@example"), null);
});

Deno.test("a draft with an inline image is no longer a rebuild blocker", () => {
  const raw = draftWithInlineImage('<img src="cid:Logo@Example">');
  assertEquals(draftRebuildBlockers(raw, parseEmail(raw).html), []);
});

Deno.test("carried inline images follow the HTML the rebuild writes", () => {
  for (const named of [false, true]) {
    const raw = draftWithInlineImage('<img src="cid:Logo@Example">', { named });
    const parsed = parseEmail(raw);
    const carried = carriedAttachmentsOf(parsed, contentIdParts(raw));
    // Never a loose file.
    assertEquals(carried.count, 0);
    const kept = carried.inlineImagesFor!('<p>New text</p><img src="cid:Logo@Example">');
    assertEquals(kept.length, 1);
    assertEquals(kept[0].cid, "Logo@Example");
    assertEquals(kept[0].data, PNG_B64);
    // HTML that no longer shows it drops it.
    assertEquals(carried.inlineImagesFor!("<p>No picture</p>"), []);
  }
});

Deno.test("a rebuilt draft keeps the cid part and its reference intact", () => {
  const raw = draftWithInlineImage('<img src="cid:Logo@Example">');
  const parts = contentIdParts(raw);
  const html = '<p>Edited</p><img src="cid:Logo@Example">';
  const images = mergeInlineImages([], inlineImagesReferencedBy(parts, html), html);
  const rebuilt = buildDraftMime({
    from: "a@example.com",
    to: ["b@example.com"],
    subject: "Logo",
    textBody: "Edited",
    htmlBody: html,
    inlineImages: images,
    messageId: crypto.randomUUID(),
  });
  assert(parseEmail(rebuilt).html?.includes("cid:Logo@Example"));
  const again = findContentIdPart(rebuilt, "Logo@Example");
  assert(again);
  assertEquals([...again.content], [...PNG]);
  // A second rebuild of the rebuilt message still carries it.
  assertEquals(draftRebuildBlockers(rebuilt, parseEmail(rebuilt).html), []);
});

Deno.test("mergeInlineImages keeps our own image first and never duplicates a cid", () => {
  const own = [{ cid: "mcpe-sig.1@mcpemails.com", mimeType: "image/png", data: "AA==" }];
  const carried = [
    { cid: "MCPE-SIG.1@mcpemails.com", mimeType: "image/png", data: "BB==" },
    { cid: "logo@x", mimeType: "image/png", data: "CC==" },
    { cid: "unused@x", mimeType: "image/png", data: "DD==" },
  ];
  const merged = mergeInlineImages(own, carried, '<img src="cid:mcpe-sig.1@mcpemails.com"><img src="cid:logo@x">');
  assertEquals(merged.map((i) => i.data), ["AA==", "CC=="]);
});
