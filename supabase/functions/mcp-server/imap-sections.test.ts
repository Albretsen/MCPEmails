import { assert, assertEquals } from "jsr:@std/assert@1";
import { ImapClient } from "./imap-client.ts";
import { ScriptedWire } from "./imap-scripted-wire.ts";
import { parseBatchSections, parseEmailJoined } from "./mime.ts";

const header =
  "Subject: Test\r\nContent-Type: multipart/mixed; boundary=abc\r\n\r\n";
const mime = "Content-Type: text/plain; charset=utf-8\r\n\r\n";
const file =
  'Content-Type: application/pdf\r\nContent-Disposition: attachment; filename="a.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n';
const body = "Hello\r\nworld!";
const literal = (s: string) => "{" + s.length + "}\r\n" + s;
const structure =
  'BODYSTRUCTURE (("TEXT" "PLAIN" NIL NIL NIL "7BIT" 13 2)("APPLICATION" "PDF" NIL NIL NIL "BASE64" 1048576 NIL ("ATTACHMENT" NIL)) "MIXED")';
function server(size: string, tree = structure, root = header, part = file) {
  return new ScriptedWire(({ text, tag }) => {
    if (text.includes("BODYSTRUCTURE")) {
      return "* 1 FETCH (UID 7 RFC822.SIZE 1050000 " + tree + ")\r\n" +
        tag + " OK probe\r\n";
    }
    if (text.includes("BINARY.SIZE")) {
      return "* 1 FETCH (UID 7 FLAGS (\\Seen) BODY[HEADER] " + literal(root) +
        " BODY[1.MIME] " + literal(mime) + " BODY[1] " + literal(body) +
        " BODY[2.MIME] " + literal(part) +
        " BINARY.SIZE[2] " + size + ")\r\n" + tag + " OK sections\r\n";
    }
    return tag + " OK done\r\n";
  });
}

Deno.test("IMAP batch skips file bytes, preserves joined body and metadata, probes once", async () => {
  const wire = server("786432");
  const client = wire.client<ImapClient>(ImapClient);
  const batch = { uids: [7, 8] };
  assertEquals(await client.batchSections(7, batch), null);
  client.hasCapability = () => true;
  const parts = await client.batchSections(7, batch);
  assert(parts);
  assertEquals(parts.flags, ["\\Seen"]);
  assertEquals(await client.batchSections(8, batch), null);
  assertEquals(wire.commands.length, 2);
  assert(!wire.commands[1].text.includes("BODY.PEEK[2]"));
  const full = parseEmailJoined(
    header + "--abc\r\n" + mime + body + "\r\n--abc\r\n" + file +
      "A".repeat(1048576) + "\r\n--abc--\r\n",
    String,
  );
  assertEquals(parseBatchSections(parts, String), {
    ...full,
    attachments: full.attachments.map(({ filename, mimeType, size }) => ({
      filename,
      mimeType,
      size,
    })),
  });
  assertEquals(parseBatchSections({ ...parts, mime: "" }, String), null);
  assertEquals(
    parseBatchSections({ ...parts, files: [{ mime, size: 123 }] }, String),
    null,
  );
});

Deno.test("IMAP batch falls back on invalid UID, missing or inconsistent decoded size", async () => {
  for (const size of ["NIL", "900000"]) {
    const wire = server(size);
    const client = wire.client<ImapClient>(ImapClient);
    client.hasCapability = () => true;
    assertEquals(await client.batchSections(7, { uids: [7, Infinity] }), null);
    assertEquals(wire.commands.length, 0);
    assertEquals(await client.batchSections(7, { uids: [7, 8] }), null);
  }
});

Deno.test("empty tagged UID fetch is distinguished from a protocol failure", async () => {
  let reason = "";
  const client = server("").client<ImapClient>(ImapClient);
  assertEquals(
    await client.fetchMessageRaw(7, { onMiss: (r) => reason = r }),
    null,
  );
  assertEquals(reason, "empty");
});

Deno.test("related inline images and text files match the full MIME walk; unnamed inline parts fall back", async () => {
  for (
    const [kind, disposition] of [["text/plain", "attachment"], [
      "image/png",
      "inline",
    ]]
  ) {
    const root = header.replace("mixed", "related");
    const part = file.replace("application/pdf", kind).replace(
      "attachment",
      disposition,
    );
    const full = parseEmailJoined(
      root + "--abc\r\n" + mime + body + "\r\n--abc\r\n" + part +
        "QQ==\r\n--abc--\r\n",
      String,
    );
    const partial = parseBatchSections({
      header: root,
      mime,
      body,
      files: [{ mime: part, size: 1 }],
    }, String);
    assertEquals(partial, {
      ...full,
      attachments: full.attachments.map(({ filename, mimeType, size }) => ({
        filename,
        mimeType,
        size,
      })),
    });
    const tree = structure.replace("MIXED", "RELATED").replace(
      '"APPLICATION" "PDF"',
      kind === "text/plain" ? '"TEXT" "PLAIN"' : '"IMAGE" "PNG"',
    )
      .replace(
        "1048576 NIL",
        kind === "text/plain" ? "1048576 1 NIL" : "1048576 NIL",
      ).replace("ATTACHMENT", disposition.toUpperCase());
    const wire = server("786432", tree, root, part);
    const client = wire.client<ImapClient>(ImapClient);
    client.hasCapability = () => true;
    const result = await client.batchSections(7, { uids: [7, 8] });
    assert(result);
    assertEquals(
      parseBatchSections(result, String)?.attachments[0].mimeType,
      kind,
    );
  }
  const unnamed = file.replace(/attachment; filename="a.pdf"/, "inline");
  assertEquals(
    parseBatchSections({
      header,
      mime,
      body,
      files: [{ mime: unnamed, size: 1 }],
    }, String),
    null,
  );
});
