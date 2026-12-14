import { assert, assertEquals } from "jsr:@std/assert@1";
import { bindMailbox } from "../../mcp-server/outlook-identity.ts";
import { forgetOutlookRolesForTests } from "../mail/roles.ts";
import { harness, realApp } from "./real-seam.ts";

const identity = { target: "team@example.com", principal: "staff@example.com" };
async function delegatedInbox() {
  return await harness.inboxRow("outlook", {
    email_address: identity.target,
    oauth_access_token: await harness.encryptToken(
      bindMailbox(harness.ACCESS_TOKEN, identity),
    ),
    oauth_refresh_token: await harness.encryptToken(
      bindMailbox("rotate", identity),
    ),
  });
}

Deno.test("delegated thread scopes the anchor, conversation, labels and hidden roles to the selected inbox", async () => {
  forgetOutlookRolesForTests();
  const app = await realApp();
  const paths: string[] = [];
  const handler: harness.ProviderHandler = (call) => {
    const url = new URL(call.url);
    const path = decodeURIComponent(url.pathname);
    paths.push(path);
    if (path.endsWith("/messages/anchor")) {
      return harness.json({ id: "anchor", conversationId: "C1" });
    }
    if (path.endsWith("/messages")) {
      assertEquals(url.searchParams.get("$filter"), "conversationId eq 'C1'");
      return harness.json({
        value: [
          {
            id: "anchor",
            conversationId: "C1",
            parentFolderId: "folder-inbox",
          },
          {
            id: "hidden",
            conversationId: "C1",
            parentFolderId: "folder-deleteditems",
          },
        ],
      });
    }
    const folder = path.split("/").at(-1) ?? "";
    return harness.json({
      id: folder.startsWith("folder-") ? folder : "folder-" + folder,
      displayName: folder,
    });
  };
  const { value } = await harness.runTool(
    await delegatedInbox(),
    handler,
    () => app.mail("thread", { message_id: "anchor" }),
  );
  assertEquals(value.status, 200, JSON.stringify(value.body));
  assertEquals(value.body.messages.map((row: { id: string }) => row.id), [
    "anchor",
  ]);
  for (
    const path of [
      "messages/anchor",
      "messages",
      "mailFolders/deleteditems",
      "mailFolders/junkemail",
      "mailFolders/drafts",
      "mailFolders/folder-deleteditems",
      "mailFolders/msgfolderroot",
    ]
  ) {
    assert(
      paths.some((p) => p.endsWith("/" + path)),
      path + " missing: " + JSON.stringify(paths),
    );
  }
  assert(paths.every((p) => p.startsWith("/v1.0/users/team@example.com/")));
});

Deno.test("delegated thread denial does not retry against /me", async () => {
  const app = await realApp();
  const paths: string[] = [];
  const { value } = await harness.runTool(await delegatedInbox(), (call) => {
    paths.push(decodeURIComponent(new URL(call.url).pathname));
    return harness.json({ error: { code: "ErrorAccessDenied" } }, 403);
  }, () => app.mail("thread", { message_id: "anchor" }));
  assert(value.status >= 400);
  assertEquals(paths, ["/v1.0/users/team@example.com/messages/anchor"]);
});
