// Cases where email_extract must be no worse than before MCPE-35: text the old
// in-process reader returned, calendar data it returned raw, and images a host
// would reject outright.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { extractAttachment, runsInProcess } from "./extract.ts";

const enc = new TextEncoder();
const run = (bytes: Uint8Array, filename: string, mimeType = "application/octet-stream") =>
  extractAttachment({ bytes, filename, mimeType });

Deno.test("text named or typed as text is read even with colour codes or a NUL, as before MCPE-35", async () => {
  const ansi = enc.encode(Array.from({ length: 40 }, (_, i) => `\x1b[32mINFO\x1b[0m job ${i} \x1b[1mok\x1b[0m\n`).join(""));
  const log = await run(ansi, "build.log", "text/plain");
  assertEquals(log.outcome, "ok");
  assert(!log.text.includes("\x1b"));
  assertStringIncludes(log.text, "INFO job 39 ok");
  const nul = await run(enc.encode("Order 42 shipped\0 tracking ABC123\n"), "order.txt", "text/plain");
  assertEquals([nul.outcome, nul.text], ["ok", "Order 42 shipped tracking ABC123\n"]);
  const typed = await run(enc.encode("a\0b"), "noext", "application/json");
  assertEquals(typed.outcome, "ok");
  // Not named or typed as text: still labelled, never decoded as garbage.
  const bin = await run(enc.encode("a\0b\0c\0"), "blob.bin", "application/octet-stream");
  assertEquals(bin.outcome, "unsupported");
});

Deno.test("ics: an alarm's text is not the event's; extra fields; raw file when nothing is recognised", async () => {
  const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:abc-1\r\nSUMMARY:Board\r\nDESCRIPTION:Agenda\r\nEXDATE:20261224T090000Z\r\n" +
    "BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Reminder\r\nEND:VALARM\r\nLOCATION:Room 2\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  const r = await run(enc.encode(ics), "invite.ics", "text/calendar");
  assertStringIncludes(r.text, "Description: Agenda");
  assertStringIncludes(r.text, "Location: Room 2");
  assertStringIncludes(r.text, "UID: abc-1");
  assertStringIncludes(r.text, "Except: 20261224T090000Z");
  assert(!r.text.includes("Reminder"));
  const fb = "BEGIN:VCALENDAR\r\nBEGIN:VFREEBUSY\r\nFREEBUSY:20261210T090000Z/20261210T100000Z\r\nEND:VFREEBUSY\r\nEND:VCALENDAR\r\n";
  const raw = await run(enc.encode(fb), "busy.ics", "text/calendar");
  assertEquals(raw.outcome, "ok");
  assertStringIncludes(raw.text, "FREEBUSY:20261210T090000Z");
  const nOnly = await run(enc.encode("BEGIN:VCARD\r\nVERSION:2.1\r\nN:Nordmann;Kari\r\nEND:VCARD\r\n"), "c.vcf", "text/vcard");
  assertStringIncludes(nOnly.text, "Name: Kari Nordmann");
  const odd = await run(enc.encode("BEGIN:VCARD\r\nVERSION:3.0\r\nX-CUSTOM:value 1\r\nEND:VCARD\r\n"), "d.vcf", "text/vcard");
  assertStringIncludes(odd.text, "X-CUSTOM:value 1");
});

Deno.test("images wider or taller than 8000 px are refused before a host rejects them", async () => {
  const header = (w: number, h: number) =>
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, w >>> 24, (w >> 16) & 255, (w >> 8) & 255, w & 255, h >>> 24, (h >> 16) & 255, (h >> 8) & 255, h & 255, 8, 2, 0, 0, 0]);
  const tall = await run(header(1200, 9000), "long.png", "image/png");
  assertEquals([tall.outcome, tall.images.length], ["too_large", 0]);
  assertStringIncludes(tall.warnings[0], "1200 x 9000 px");
  const ok = await run(header(1200, 8000), "ok.png", "image/png");
  assertEquals([ok.outcome, ok.images.length], ["ok", 1]);
  // JPEG: an APP0 segment, then SOF0 with height 10000 and width 800.
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x27, 0x10, 0x03, 0x20, 3, 0, 0, 0, 0, 0]);
  const wide = await run(jpeg, "wide.jpg", "image/jpeg");
  assertEquals(wide.outcome, "too_large");
  assertStringIncludes(wide.warnings[0], "800 x 10000 px");
});

Deno.test("routing: text and images stay in-process, structured formats do not", () => {
  const r = (b: Uint8Array, name: string, mime = "application/octet-stream") => runsInProcess({ bytes: b, filename: name, mimeType: mime });
  assert(r(enc.encode("a,b\n"), "x.csv"));
  assert(r(enc.encode("<p>x</p>"), "x.html", "text/html"));
  assert(r(enc.encode("x\0y"), "x.log", "text/plain"));
  assert(r(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "x.jpg"));
  assert(!r(enc.encode("%PDF-1.7\n"), "x.pdf", "application/pdf"));
  assert(!r(enc.encode("%PDF-1.7\n"), "x.txt", "text/plain"));
  assert(!r(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]), "x.docx"));
  assert(!r(enc.encode("{\\rtf1 x}"), "x.rtf"));
  assert(!r(enc.encode("From: a\r\n\r\nb"), "x.eml", "message/rfc822"));
  assert(!r(new Uint8Array([0x1f, 0x8b, 8, 0]), "x.gz"));
});

Deno.test("self-host pre-caches the same pdf.js version mcp-server loads", () => {
  const root = new URL("../../../../", import.meta.url);
  const pin = (path: string) => Deno.readTextFileSync(new URL(path, root)).match(/npm:unpdf@([\d.]+)/)?.[1];
  const loaded = pin("supabase/functions/mcp-server/index.ts");
  assert(loaded, "index.ts loads unpdf");
  assertEquals(pin("self-host/Dockerfile"), loaded);
  assertEquals(pin("supabase/functions/attachment-extract/handler.ts"), loaded);
});
