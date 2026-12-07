// include_attachments reads for ChatGPT and Claude (bulk-attachment-delivery.ts).

import { assert, assertEquals } from "jsr:@std/assert@1";
import { type BulkMessage, deliverBulkAttachments } from "./bulk-attachment-delivery.ts";
import type { DownloadLink, FileDelivery } from "./download-content-blocks.ts";

const OPENAI: FileDelivery = { host: "openai", blob: true };
const CLAUDE: FileDelivery = { host: "claude", blob: true };

function b64OfSize(n: number, fill = 0x25): string {
  return btoa(String.fromCharCode(...new Uint8Array(n).fill(fill)));
}
function pdf(n: number, index: number, name = `f${index}.pdf`) {
  return { attachment_index: index, filename: name, mime_type: "application/pdf", size_bytes: n, data: b64OfSize(n, 0xf0 + index) };
}
function everyString(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) value.forEach((v) => everyString(v, into));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => everyString(v, into));
  return into;
}
const linkFor = (calls: unknown[]) => (messageId: string, index: number, bytes: Uint8Array): Promise<DownloadLink> => {
  calls.push({ messageId, index, size: bytes.length });
  return Promise.resolve({ url: `https://x/download-link/${messageId}-${index}`, expiresAt: "2026-12-07T12:00:00.000Z", size: bytes.length, limit: 1000 });
};

Deno.test("files go to blocks until the call's total reaches the ceiling, then links", async () => {
  const messages: BulkMessage[] = [
    { id: "INBOX:1", attachments: [pdf(400, 0), pdf(400, 1)] },
    { id: "INBOX:2", attachments: [{ ...pdf(400, 0), data: b64OfSize(400, 0x01) }] },
  ];
  const originals = messages.flatMap((m) => m.attachments.map((a) => a.data));
  const calls: unknown[] = [];
  const out = await deliverBulkAttachments(messages, { delivery: OPENAI, inboxId: "ib", inlineLimit: 1000, mintLink: linkFor(calls) });
  assertEquals([out.files, out.links, out.omitted, out.inlineBytes], [2, 1, 0, 800]);
  assertEquals(out.blocks.length, 2);
  for (const b of out.blocks) assertEquals(b["type"], "resource");
  const r0 = out.blocks[0]["resource"] as Record<string, unknown>;
  assertEquals(r0["blob"], originals[0]);
  assertEquals(r0["uri"], "mcpemails:inbox/ib/message/INBOX%3A1/attachment/0/f0.pdf", "ChatGPT's opaque URI");
  assertEquals(messages[0].attachments.map((a) => [a.data, a.delivery]), [[null, "file"], [null, "file"]]);
  const third = messages[1].attachments[0];
  assertEquals([third.data, third.delivery, third.download_url], [null, "link", "https://x/download-link/INBOX:2-0"]);
  assertEquals(calls, [{ messageId: "INBOX:2", index: 0, size: 400 }]);
  // Each file's base64 appears once at most, and never in the JSON entries.
  for (const o of originals) assert(everyString(messages).every((s) => s !== o));
  assertEquals(everyString(out.blocks).filter((s) => s === originals[0]).length, 1);
});

Deno.test("images become image blocks; text becomes a text resource; Claude keeps the hierarchical URI", async () => {
  const png = { attachment_index: 0, filename: "a.png", mime_type: "image/png", size_bytes: 3, data: btoa("png") };
  const txt = { attachment_index: 1, filename: "a b.txt", mime_type: "text/plain", size_bytes: 5, data: btoa("hello") };
  const bin = pdf(10, 2);
  const messages: BulkMessage[] = [{ id: "m1", attachments: [png, txt, bin] }];
  const out = await deliverBulkAttachments(messages, { delivery: CLAUDE, inboxId: "ib", inlineLimit: 10_500_000, mintLink: linkFor([]) });
  assertEquals(out.blocks.map((b) => b["type"]), ["image", "resource", "resource"]);
  assertEquals((out.blocks[1]["resource"] as Record<string, unknown>)["text"], "hello");
  assertEquals((out.blocks[2]["resource"] as Record<string, unknown>)["uri"], "mcpemails://inbox/ib/message/m1/attachment/2/f2.pdf");
  assertEquals(messages[0].attachments.map((a) => a.delivery), ["image", "text", "file"]);
});

Deno.test("entries the reader left without bytes are untouched; a failed link leaves a note", async () => {
  const skipped = { attachment_index: 0, filename: "big.pdf", mime_type: "application/pdf", size_bytes: 3_000_000, data: null, note: "Not included inline (...)" };
  const messages: BulkMessage[] = [{ id: "m1", attachments: [{ ...skipped }, pdf(2000, 1)] }];
  const out = await deliverBulkAttachments(messages, {
    delivery: OPENAI,
    inboxId: "ib",
    inlineLimit: 1000,
    mintLink: () => Promise.resolve(null),
  });
  assertEquals(messages[0].attachments[0], skipped);
  assertEquals([out.files, out.links, out.omitted], [0, 0, 1]);
  assertEquals(messages[0].attachments[1].data, null);
  assert(messages[0].attachments[1].note?.includes("attachment_index: 1"));
});

Deno.test("no attachments with bytes: no blocks", async () => {
  const messages: BulkMessage[] = [{ id: "m1", attachments: [] }];
  const out = await deliverBulkAttachments(messages, { delivery: OPENAI, inboxId: "ib", inlineLimit: 1000, mintLink: linkFor([]) });
  assertEquals(out.blocks, []);
});
