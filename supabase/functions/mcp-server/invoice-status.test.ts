import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { dashboardKey, INBOX, OWNER, rpc, run, SERVICE_ROLE_KEY, WORKSPACE, world } from "./http-harness-fake.ts";

const counts = { ready: 1, review: 2, sent: 3, skipped: 4, duplicate: 5, failed: 6, sending: 7 };
Deno.test("invoice_status returns aggregate counts only, through both tool surfaces", async () => {
  for (const name of ["email_read", "invoice_status"]) {
    const result = await run(
      world({ invoiceCounts: { ...counts, private: "redacted" } }),
      rpc("tools/call", {
        name,
        arguments: { inbox_id: INBOX, ...(name === "email_read" ? { action: "invoice_status" } : {}) },
      }),
    );
    assertEquals(result.calls.find((c) => c.target === "rpc/invoice_status")?.body, {
      p_inbox: INBOX,
      p_user: OWNER,
      p_workspace: WORKSPACE,
    });
    assertEquals(result.body.result.structuredContent.counts, counts);
    assert(!result.text.includes("redacted"));
    assert(result.body.result.structuredContent.review_url.endsWith("/dashboard/invoices"));
  }
});

Deno.test("invoice_status fails closed on unknown counts and refuses a send-only key", async () => {
  const call = () => rpc("tools/call", { name: "invoice_status", arguments: { inbox_id: INBOX } });
  const unavailable = await run(world({ invoiceCounts: null }), call());
  assert(unavailable.body.result.isError);
  const denied = await run(world({ key: dashboardKey({ scopes: ["send:email"] }), invoiceCounts: counts }), call());
  assert(!denied.labels.includes("RPC invoice_status"));
});

Deno.test("private invoice endpoint refuses MCP keys and malformed service calls before touching mail", async () => {
  for (const [token, status] of [["mcpe_test", 401], [SERVICE_ROLE_KEY, 400]] as const) {
    const result = await run(
      world(),
      rpc("tools/call", {}, {
        url: "https://example.test/functions/v1/mcp-server/invoice-collection",
        token,
        rawBody: JSON.stringify({ operation: "deliver", workspaceId: WORKSPACE }),
      }),
    );
    assertEquals(result.status, status);
    assertEquals(result.calls.length, 0);
  }
});

Deno.test("a service key cannot scan, read or deliver on behalf of a removed member", async () => {
  // The harness has no current member or positive inbox grant for this actor.
  for (const operation of ["scan", "read", "deliver"]) {
    const result = await run(
      world(),
      rpc("tools/call", {}, {
        url: "https://example.test/functions/v1/mcp-server/invoice-collection",
        token: SERVICE_ROLE_KEY,
        rawBody: JSON.stringify({
          operation, workspaceId: WORKSPACE, userId: OWNER, inboxId: INBOX,
          manual: true, destination: { type: "email", value: "recipient@example.test" },
        }),
      }),
    );
    assertEquals(result.status, 403);
    assert(result.calls.some((c) => c.target === "workspace_members"));
    assert(!result.calls.some((c) => c.target === "cloud_storage_connections"));
  }
});
