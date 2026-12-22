import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { googleConnectionsClient } from "./google-connections-client.ts";

Deno.test("Calendar and Contacts use their own client and never the Gmail one in production", () => {
  const mail = { GMAIL_CLIENT_ID: "mail", GMAIL_CLIENT_SECRET: "mail-key" };
  const own = {
    GOOGLE_CONNECTIONS_CLIENT_ID: "own",
    GOOGLE_CONNECTIONS_CLIENT_SECRET: "own-key",
  };
  const pick = (env: Record<string, string>) =>
    googleConnectionsClient((name) => env[name]);
  const prod = "https://mcpemails.com";
  assertEquals(pick({ ...mail, ...own, APP_URL: prod }), {
    id: "own",
    secret: "own-key",
  });
  assertEquals(pick({ ...mail, APP_URL: prod }), null);
  assertEquals(pick({ ...mail, NEXT_PUBLIC_APP_URL: prod }), null);
  assertEquals(pick({ ...mail, APP_URL: "https://staging.mcpemails.com" }), {
    id: "mail",
    secret: "mail-key",
  });
  // A half-configured pair never mixes with the mailbox client.
  assertEquals(pick({ ...mail, GOOGLE_CONNECTIONS_CLIENT_ID: "own" }), null);
  assertEquals(
    pick({ ...mail, GOOGLE_CONNECTIONS_CLIENT_SECRET: "own-key" }),
    null,
  );
  assertEquals(pick({}), null);
});
