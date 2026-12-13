import { assertEquals } from "jsr:@std/assert@1";
import { firstPartyContext } from "./first-party.ts";
import {
  API_KEY,
  executeReadEmail,
  graphMessage,
  INBOX_ID,
  inboxRow,
  json,
  runRounds,
} from "./provider-call-harness.ts";

Deno.test("Outlook client read overlaps folder and attachment metadata, preserving fallback and auth errors", async () => {
  for (const status of [200, 404, 401]) {
    const run = await runRounds(
      await inboxRow("outlook"),
      (call) => {
        const path = new URL(call.url).pathname;
        if (call.host === "login.microsoftonline.com") return json({ error: "invalid_grant" }, 400);
        if (path.endsWith("/messages/m1")) {
          return json({
            ...graphMessage({
              id: "m1",
              hasAttachments: true,
              content: "body",
            }),
            parentFolderId: "f1",
          });
        }
        if (path.endsWith("/mailFolders/inbox")) return json({ id: "f1" });
        if (path.endsWith("/mailFolders/msgfolderroot")) {
          return json({ id: "root" });
        }
        if (path.endsWith("/attachments")) {
          return json(
            { value: [{ id: "a1", name: "report.pdf", size: 123 }] },
            status,
          );
        }
        throw new Error(call.url);
      },
      () =>
        firstPartyContext.run({ includeFlagged: true }, () =>
          executeReadEmail({
            inbox_id: INBOX_ID,
            message_id: "m1",
            mark_as_read: false,
          }, API_KEY)),
    );
    assertEquals(run.roundSizes, [1, 3]);
    if (status === 401) {
      assertEquals(run.value.logStatus, "error");
      assertEquals(
        String(run.value.result.content[0].text).includes("reconnect"),
        true,
      );
      continue;
    }
    assertEquals(run.value.logStatus, "success");
    const msg = JSON.parse(String(run.value.result.content[0].text));
    assertEquals(msg.folder, "INBOX");
    assertEquals(msg.body_text, "body");
    assertEquals(
      msg.attachments.map((a: { filename: string }) => a.filename),
      status === 200 ? ["report.pdf"] : [],
    );
  }
});
