import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { extractAttachment } from "./extract.ts";
import { LIMITS, type PdfLib } from "./types.ts";
import { concat, makeCfb, makePdf, makeZip, utf16le } from "./test-fixtures.ts";
import { rtfToText } from "./rtf.ts";
import { icsToText, vcfToText } from "./calendar.ts";
import { encodePng } from "./png.ts";

const enc = new TextEncoder();
const loadPdf = async (): Promise<PdfLib> => (await import("npm:unpdf@2.2.2")) as unknown as PdfLib;
const run = (bytes: Uint8Array, filename: string, mimeType = "application/octet-stream") =>
  extractAttachment({ bytes, filename, mimeType }, { loadPdf });

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

Deno.test("docx: paragraphs, tables, headers; macros never read", async () => {
  const doc = `<?xml version="1.0"?><w:document ${W}><w:body>
    <w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve"> world</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>a1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>b1</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:delText>deleted</w:delText><w:instrText>HYPERLINK</w:instrText><w:t>End</w:t></w:r></w:p>
  </w:body></w:document>`;
  const zip = await makeZip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "word/document.xml", data: doc },
    { name: "word/header1.xml", data: `<w:hdr ${W}><w:p><w:r><w:t>Head text</w:t></w:r></w:p></w:hdr>` },
    { name: "word/vbaProject.bin", data: "MACRO-SHOULD-NOT-APPEAR" },
  ]);
  const r = await run(zip, "x.docx");
  assertEquals(r.outcome, "ok");
  assertEquals(r.format, "docx");
  assertStringIncludes(r.text, "Hello & welcome\t world");
  assertStringIncludes(r.text, "a1 | b1");
  assertStringIncludes(r.text, "End");
  assertStringIncludes(r.text, "Head text");
  assert(!r.text.includes("deleted") && !r.text.includes("HYPERLINK") && !r.text.includes("MACRO"));
});

Deno.test("xlsx: shared strings, numbers, dates, formulas, sheet names, row cap", async () => {
  const rows = Array.from({ length: LIMITS.maxSheetRows + 50 }, (_, i) => `<row r="${i + 3}"><c r="A${i + 3}"><v>${i}</v></c></row>`).join("");
  const zip = await makeZip([
    { name: "xl/workbook.xml", data: `<workbook xmlns:r="r"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Big" sheetId="2" r:id="rId2"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="/xl/worksheets/sheet2.xml"/></Relationships>` },
    { name: "xl/sharedStrings.xml", data: `<sst><si><t>Item</t></si><si><r><t>Fer</t></r><r><t>ry, "fast"</t></r></si></sst>` },
    { name: "xl/styles.xml", data: `<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>` },
    { name: "xl/worksheets/sheet1.xml", data: `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>inline</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" s="1"><v>46362</v></c><c r="C2"><f>SUM(B1:B2)</f><v>120.5</v></c><c r="D2" t="b"><v>1</v></c></row></sheetData></worksheet>` },
    { name: "xl/worksheets/sheet2.xml", data: `<worksheet><sheetData>${rows}</sheetData></worksheet>` },
  ]);
  const r = await run(zip, "b.xlsx");
  assertEquals(r.outcome, "ok");
  assertEquals(r.units, 2);
  assertStringIncludes(r.text, "## Sheet: Budget\nItem,,inline\n\"Ferry, \"\"fast\"\"\",2026-12-06,120.5,TRUE");
  assertStringIncludes(r.text, "## Sheet: Big");
  assert(r.warnings.some((w) => w.includes(`first ${LIMITS.maxSheetRows} rows`)));
});

Deno.test("pptx: slides in presentation order with speaker notes", async () => {
  const sld = (t: string) => `<p:sld xmlns:a="a" xmlns:p="p"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  const zip = await makeZip([
    { name: "ppt/presentation.xml", data: `<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="1" r:id="rB"/><p:sldId id="2" r:id="rA"/></p:sldIdLst></p:presentation>` },
    { name: "ppt/_rels/presentation.xml.rels", data: `<Relationships><Relationship Id="rA" Type="slide" Target="slides/slide1.xml"/><Relationship Id="rB" Type="slide" Target="slides/slide2.xml"/></Relationships>` },
    { name: "ppt/slides/slide1.xml", data: sld("Second") },
    { name: "ppt/slides/slide2.xml", data: sld("First") },
    { name: "ppt/slides/_rels/slide2.xml.rels", data: `<Relationships><Relationship Id="n" Type="http://x/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>` },
    { name: "ppt/notesSlides/notesSlide1.xml", data: sld("Say hello") },
  ]);
  const r = await run(zip, "d.pptx");
  assertEquals(r.format, "pptx");
  assert(r.text.indexOf("First") < r.text.indexOf("Second"));
  assertStringIncludes(r.text, "## Slide 1\nFirst\n\nSpeaker notes:\nSay hello");
});

Deno.test("odt, ods and epub", async () => {
  const odt = await makeZip([
    { name: "mimetype", data: "application/vnd.oasis.opendocument.text", store: true },
    { name: "content.xml", data: `<office:document-content><office:body><office:text>\n  <text:h>Title</text:h><text:p>One<text:s text:c="2"/>two<text:tab/>three</text:p></office:text></office:body></office:document-content>` },
  ]);
  const o = await run(odt, "l.odt");
  assertEquals(o.format, "odt");
  assertEquals(o.text, "Title\nOne  two\tthree");

  const ods = await makeZip([
    { name: "mimetype", data: "application/vnd.oasis.opendocument.spreadsheet", store: true },
    { name: "content.xml", data: `<x><table:table table:name="Ark1"><table:table-row><table:table-cell><text:p>a</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"><text:p>b</text:p></table:table-cell><table:table-cell table:number-columns-repeated="16000"/></table:table-row></table:table></x>` },
  ]);
  const s = await run(ods, "s.ods");
  assertEquals(s.text, "## Sheet: Ark1\na,b,b");

  const epub = await makeZip([
    { name: "mimetype", data: "application/epub+zip", store: true },
    { name: "META-INF/container.xml", data: `<container><rootfiles><rootfile full-path="OEBPS/c.opf"/></rootfiles></container>` },
    { name: "OEBPS/c.opf", data: `<package><metadata><dc:title>Book</dc:title></metadata><manifest><item id="nav" href="nav.xhtml" properties="nav"/><item id="c1" href="ch%201.xhtml"/></manifest><spine><itemref idref="nav"/><itemref idref="c1"/></spine></package>` },
    { name: "OEBPS/nav.xhtml", data: "<html><body>TOC</body></html>" },
    { name: "OEBPS/ch 1.xhtml", data: "<html><head><title>T</title></head><body><p>Chapter text</p></body></html>" },
  ]);
  const e = await run(epub, "b.epub");
  assertEquals(e.text, "# Book\n\nChapter text");
});

Deno.test("zip: lists, opens nested files, refuses a bomb, bounds depth", async () => {
  let nested = await makeZip([{ name: "deep.txt", data: "deepest" }]);
  for (let i = 0; i < LIMITS.maxDepth + 1; i++) nested = await makeZip([{ name: `level${i}.zip`, data: nested }]);
  const zeros = new Uint8Array(LIMITS.maxInflatedEntry + 10);
  const zip = await makeZip([
    { name: "a.txt", data: "alpha text" },
    { name: "__MACOSX/._a.txt", data: "junk" },
    { name: "bomb.bin", data: zeros },
    { name: "liar.txt", data: zeros, declaredSize: 10 },
    { name: "n.zip", data: nested },
  ]);
  const r = await run(zip, "x.zip");
  assertEquals(r.outcome, "ok");
  assertStringIncludes(r.text, "ZIP archive with 4 files");
  assertStringIncludes(r.text, "### a.txt [txt]\nalpha text");
  assert(!r.text.includes("__MACOSX"));
  assertStringIncludes(r.text, "### bomb.bin\n[not opened:");
  assertStringIncludes(r.text, "### liar.txt\n[not opened: Decompressed data passed");
  assert(!r.text.includes("deepest"), "depth limit reached before the innermost file");
});

Deno.test("rtf: code pages, unicode escapes, skipped destinations", () => {
  const rtf = "{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}{\\*\\generator Junk;}\\f0 Bl\\'e5b\\'e6r \\u1055?\\u1088?\\par Next{\\pict 0123}\\tab end}";
  assertEquals(rtfToText(enc.encode(rtf), 1000).text, "Blåbær Пр\nNext\tend");
});

Deno.test("ics and vcf", () => {
  const ics = "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nSUMMARY:Plan\\, review\r\nDTSTART;TZID=Europe/Oslo:20261210T090000\r\nATTENDEE;CN=\"Kari: N\";PARTSTAT=ACCEPTED:mailto:k@example.com\r\nDESCRIPTION:Line one\\nline\r\n  two\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  const r = icsToText(ics, 1000);
  assertEquals(r.text, "## Event 1 (request)\nTitle: Plan, review\nStart: 2026-12-10 09:00 (Europe/Oslo)\nAttendee: Kari: N <k@example.com> (accepted)\nDescription: Line one\nline two");
  const v = vcfToText("BEGIN:VCARD\nFN:Kari\nitem1.EMAIL;TYPE=work:k@example.com\nADR:;;Gate 1;Bergen;;5003;Norway\nEND:VCARD", 1000);
  assertEquals(v.text, "## Contact 1\nName: Kari\nEmail (work): k@example.com\nAddress: Gate 1, Bergen, 5003, Norway");
});

Deno.test("eml: headers, body, attachment text", async () => {
  const eml = [
    "From: =?utf-8?q?Kari_N=C3=B8rd?= <k@example.com>",
    "To: a@example.com",
    "Subject: Report",
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="b"',
    "",
    "--b",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Body here",
    "--b",
    'Content-Type: text/csv; name="t.csv"',
    'Content-Disposition: attachment; filename="t.csv"',
    "Content-Transfer-Encoding: base64",
    "",
    btoa("a,b\n1,2\n"),
    "--b--",
    "",
  ].join("\r\n");
  const r = await run(enc.encode(eml), "fwd.eml", "message/rfc822");
  assertEquals(r.format, "eml");
  assertStringIncludes(r.text, "From: Kari Nørd <k@example.com>");
  assertStringIncludes(r.text, "Body here");
  assertStringIncludes(r.text, "- t.csv (text/csv, 8 B)");
  assertStringIncludes(r.text, "### t.csv [csv]\na,b\n1,2");
});

Deno.test("msg: Outlook compound file with an attachment", async () => {
  const prop = (id: string, v: string) => ({ name: `__substg1.0_${id}001F`, data: utf16le(v) });
  const msg = makeCfb([
    prop("0037", "Quarterly numbers"),
    prop("0C1A", "Kari"),
    prop("5D01", "kari@example.com"),
    prop("0E04", "Ola"),
    prop("1000", "See the attached file."),
    { name: "__properties_version1.0", data: new Uint8Array(32) },
    {
      name: "__attach_version1.0_#00000000",
      children: [prop("3707", "notes.txt"), { name: "__substg1.0_37010102", data: enc.encode("attached notes text") }],
    },
  ]);
  const r = await run(msg, "mail.msg");
  assertEquals(r.format, "msg");
  assertStringIncludes(r.text, "From: Kari <kari@example.com>\nTo: Ola\nSubject: Quarterly numbers");
  assertStringIncludes(r.text, "See the attached file.");
  assertStringIncludes(r.text, "### notes.txt [txt]\nattached notes text");
});

Deno.test("xls and ppt are named as unsupported, encrypted Office as failed", async () => {
  const xls = await run(makeCfb([{ name: "Workbook", data: new Uint8Array(10) }]), "a.xls");
  assertEquals([xls.outcome, xls.format], ["unsupported", "xls"]);
  const enc2 = await run(makeCfb([{ name: "EncryptionInfo", data: new Uint8Array(10) }, { name: "EncryptedPackage", data: new Uint8Array(10) }]), "a.docx");
  assertEquals(enc2.outcome, "failed");
  assertStringIncludes(enc2.warnings[0], "password-protected");
});

Deno.test("pdf: hex strings read through pdf.js", async () => {
  const hex = Array.from(enc.encode("Invoice 4471 total"), (b) => b.toString(16).padStart(2, "0")).join("");
  const r = await run(makePdf(hex), "i.pdf");
  assertEquals(r.outcome, "ok");
  assertEquals(r.format, "pdf");
  assertStringIncludes(r.text, "Invoice 4471 total");
});

Deno.test("pdf without a loader fails clearly instead of returning garbage", async () => {
  const r = await extractAttachment({ bytes: makePdf("41"), filename: "a.pdf", mimeType: "application/pdf" });
  assertEquals(r.outcome, "failed");
});

Deno.test("images pass through; too-large images and unknown binaries are labelled", async () => {
  const png = await encodePng(new Uint8Array(4 * 4), 4, 4, 1);
  const r = await run(png, "x.png");
  assertEquals([r.outcome, r.images.length, r.images[0].mimeType], ["ok", 1, "image/png"]);
  const big = concat([png.subarray(0, 8), new Uint8Array(LIMITS.maxImageBytes)]);
  assertEquals((await run(big, "big.png")).outcome, "too_large");
  const bin = new Uint8Array(100).fill(0);
  bin[0] = 0x4d;
  bin[1] = 0x5a;
  const exe = await run(bin, "setup.exe");
  assertEquals([exe.outcome, exe.format], ["unsupported", "executable"]);
  assertEquals((await run(new Uint8Array(0), "e.txt")).outcome, "empty");
});

Deno.test("text: charsets, html, caps, and the input size limit", async () => {
  const latin1 = new Uint8Array([0x62, 0x6c, 0xe5, 0x62, 0xe6, 0x72]);
  assertEquals((await run(latin1, "a.txt", "text/plain")).text, "blåbær");
  const u16 = concat([new Uint8Array([0xff, 0xfe]), utf16le("héllo")]);
  assertEquals((await run(u16, "a.csv")).text, "héllo");
  const html = await run(enc.encode("<html><body><p>Hi <b>there</b></p><script>x()</script></body></html>"), "p.htm");
  assertEquals(html.format, "html");
  assertStringIncludes(html.text, "Hi there");
  const long = await run(enc.encode("x".repeat(LIMITS.maxChars + 5)), "l.log");
  assertEquals([long.truncated, long.text.length], [true, LIMITS.maxChars]);
  const huge = await run(new Uint8Array(LIMITS.maxInputBytes + 1), "h.txt");
  assertEquals(huge.outcome, "too_large");
});

Deno.test("gzip and tar", async () => {
  const gz = new Uint8Array(await new Response(new Blob([enc.encode("gzipped words")]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const g = await run(gz, "notes.txt.gz");
  assertEquals([g.format, g.text], ["gzip/txt", "gzipped words"]);
  const header = new Uint8Array(512);
  header.set(enc.encode("dir/file.txt"), 0);
  header.set(enc.encode("00000000005\0"), 124);
  header[156] = 0x30;
  header.set(enc.encode("ustar"), 257);
  const body = new Uint8Array(512);
  body.set(enc.encode("hello"));
  const t = await run(concat([header, body, new Uint8Array(1024)]), "a.tar");
  assertEquals(t.format, "tar");
  assertStringIncludes(t.text, "### dir/file.txt [txt]\nhello");
});
