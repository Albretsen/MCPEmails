import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { API_KEY, INBOX_ID, inboxRow, json, type ProviderHandler, runTool } from "./provider-call-harness.ts";
import type { InboxRow } from "./index.ts";
const { executeReadAttachment, fetchReferencedAttachment } = await import("./index.ts");

const message_id = "test-message";
const args = { inbox_id: INBOX_ID, message_id };
const gmail: ProviderHandler = ({ url }) => {
  if (url.endsWith("/attachments/selected")) return json({ data: "-_8" });
  return json({
    payload: {
      mimeType: "multipart/mixed",
      parts: [
        // Invalid body data would throw if the unused message body were decoded.
        { mimeType: "text/html", body: { data: "!" } },
        { filename: "small.bin", body: { data: "QQ", size: 1 } },
        {
          mimeType: "message/rfc822",
          parts: [
            { filename: "tar\u202Eget.bin", body: { size: 2, attachmentId: "selected" } },
            { filename: "huge.bin", body: { size: 26 * 1024 * 1024, attachmentId: "too-large" } },
          ],
        },
      ],
    },
  });
};
const outlook: ProviderHandler = ({ url }) => {
  if (url.endsWith("/attachments/selected/$value")) return new Response(new Uint8Array([251, 255]));
  if (url.includes("/attachments?")) {
    return json({
      value: [
        { id: "ref", name: "cloud", "@odata.type": "#microsoft.graph.referenceAttachment" },
        { id: "selected", name: "tar\u202Eget", size: 2, "@odata.type": "#microsoft.graph.itemAttachment" },
        { id: "too-large", name: "huge.bin", size: 26 * 1024 * 1024 },
      ],
    });
  }
  return json({ hasAttachments: true });
};

for (const provider of ["gmail", "outlook"] as const) {
  const handler = provider === "gmail" ? gmail : outlook;
  const filename = provider === "gmail" ? "target.bin" : "target.eml";
  const mime_type = provider === "gmail" ? "application/octet-stream" : "message/rfc822";
  const expected = { filename, mime_type, size_bytes: 2, data: "+/8=" };
  const requests = provider === "gmail" ? ["?format=full", "/attachments/selected"] : [
    "?$select=hasAttachments",
    "/attachments?$select=id,name,contentType,size,isInline",
    "/attachments/selected/$value",
  ];

  Deno.test(`${provider}: single-file reads and sends fetch one manifest and only the selected file`, async () => {
    const inbox = await inboxRow(provider);
    const { value, world } = await runTool(inbox, handler, async () => {
      const download = await executeReadAttachment({ ...args, filename }, API_KEY);
      const reference = await fetchReferencedAttachment(inbox as unknown as InboxRow, {
        source_message_id: message_id,
        attachment_index: 1,
      });
      return { download, reference };
    });
    assertEquals(value.download.result.structuredContent, {
      ...args,
      ...expected,
      total_attachments: 3,
      attachment_index: 1,
    });
    assertEquals(value.reference, expected);
    assertEquals(
      world.calls.map((c) => c.method + c.url.split(message_id)[1]),
      [...requests, ...requests].map((url) => "GET" + url),
    );
  });

  Deno.test(`${provider}: ambiguity and size checks run before downloading any attachment`, async () => {
    const inbox = await inboxRow(provider);
    const { world } = await runTool(inbox, handler, async () => {
      const ambiguous = await executeReadAttachment(args, API_KEY);
      assert(ambiguous.result.isError);
      const error = JSON.parse(String(ambiguous.result.content[0].text));
      assertEquals(error.attachments[1], { index: 1, filename, mime_type, size_bytes: 2 });
      const oversized = await executeReadAttachment({ ...args, attachment_index: 2 }, API_KEY);
      assertEquals(oversized.logErrorCode, "attachment_too_large");
      await assertRejects(
        () =>
          fetchReferencedAttachment(inbox as unknown as InboxRow, {
            source_message_id: message_id,
            attachment_index: 2,
          }),
        Error,
        "attachment_too_large",
      );
    });
    assertEquals(world.calls.length, (requests.length - 1) * 3);
    assert(world.calls.every((c) => !c.url.includes("/attachments/")));
  });
}

Deno.test("Gmail uses inline content from the first response and Graph cloud links remain unavailable", async () => {
  for (const provider of ["gmail", "outlook"] as const) {
    const { value, world } = await runTool(
      await inboxRow(provider),
      provider === "gmail" ? gmail : outlook,
      () => executeReadAttachment({ ...args, attachment_index: 0 }, API_KEY),
    );
    if (provider === "gmail") {
      assertEquals(value.result.structuredContent?.data, "QQ==");
      assertEquals(world.calls.length, 1);
    } else {
      assertEquals(value.logErrorCode, "attachment_unavailable");
      assertEquals(world.calls.length, 2);
    }
  }
});
