import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { dashboardKey, rpc, run, world, type Row } from "./http-harness-fake.ts";

const mailbox = (n: number, host: string, password = false) => ({
  ...world().inboxes[0],
  id: "aaaaaaaa-aaaa-4aaa-8aaa-00000000000" + n,
  email_address: "mail" + n + "@example.test",
  provider: host ? "imap" : "outlook",
  imap_host: host || null,
  imap_password: password ? "encrypted" : null,
  oauth_refresh_token: "encrypted",
});
const ms = mailbox(1, "");
const fast = mailbox(2, "imap.fastmail.com");
const zoho = mailbox(3, "imappro.zoho.eu");
const password = mailbox(4, "imap.fastmail.com", true);
const later = mailbox(5, "imap.zoho.com", true);
const grant = [ms.id, fast.id, zoho.id, password.id];
const inboxes = [ms, fast, zoho, password, later];
const key = dashboardKey({ inbox_ids: grant, directory_grant: grant, name: "OAuth: Claude" });

async function call(name: string, args: Row, rows = inboxes, credential = key) {
  return await run(world({ key: credential, inboxes: rows }), rpc("tools/call", { name, arguments: args }));
}

Deno.test("directory HTTP dispatch rechecks changed credentials while custom Claude keeps its grant", async () => {
  const list = await call("inbox_list", { include_capabilities: false });
  assertEquals(list.status, 200);
  const ids = (text: string) => JSON.parse(text).inboxes.map((row: Row) => row.inbox_id).sort();
  assertEquals(ids(list.body.result.content[0].text), grant.slice(0, 3));
  const custom = await call("inbox_list", {}, inboxes, dashboardKey({ name: key.name }));
  assertEquals(ids(custom.body.result.content[0].text), inboxes.map(row => row.id));
  const empty = await call("inbox_list", {}, [password, later]);
  assertEquals(ids(empty.body.result.content[0].text), []);
  assertStringIncludes(empty.text, "/authorize/directory");
  assert(!empty.text.includes("app password"));
});

Deno.test("direct ID, address, send and delete cannot reach password inboxes", async () => {
  for (const row of [password, later]) {
    for (const selector of [{ inbox_id: row.id }, { inbox: row.email_address }]) {
      for (const [name, params] of [
        ["email_read", { action: "list" }],
        ["email_send", { to: ["nobody@example.test"], subject: "test", body: "test" }],
        ["email_delete", { action: "delete", message_id: "123" }],
      ] as const) {
        const out = await call(name, { ...selector, ...params });
        assertEquals(out.body.result.isError, true, out.text);
        assertStringIncludes(out.text.toLowerCase(), "inbox");
        assert(!out.calls.some(c => c.target === "inboxes" && c.query.get("id") === "eq." + row.id));
      }
    }
  }
});

Deno.test("all-inbox search enumerates only eligible granted mailboxes", async () => {
  const out = await run(world({ key, inboxes, proFeatures: { plan: "pro", rollout_enabled: true } }),
    rpc("tools/call", { name: "email_read", arguments: { action: "search", inbox_id: "all", query: "hello" } }));
  const ids = out.calls.filter(c => c.target === "inboxes").map(c => c.query.get("id"));
  assert(ids.includes("in.(" + grant.slice(0, 3).join(",") + ")"), JSON.stringify([ids, out.body]));
  assert(!ids.some(id => id?.startsWith("eq.") && (id.includes(password.id) || id.includes(later.id))));
});

Deno.test("tools/list fetches the Directory grant during ordinary bearer authentication", async () => {
  const out = await run(world({ key, inboxes }), rpc("tools/list"));
  const lookup = out.calls.find(c => c.target === "api_keys" && c.method === "GET");
  assert(lookup?.query.get("select")?.split(",").map(s => s.trim()).includes("directory_grant"));
  const tools = out.body.result.tools as Array<{ name: string; annotations: { destructiveHint: boolean } }>;
  assert(!tools.some(t => t.name === "automation"));
  assert(tools.find(t => t.name === "email_organize")?.annotations.destructiveHint);
});
