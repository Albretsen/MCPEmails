import { assert, assertEquals } from "jsr:@std/assert@1";
import { dashboardKey, INBOX, rpc, run, world } from "./http-harness-fake.ts";
import { OUTLOOK_NO_MAILBOX_MESSAGE } from "./outlook-graph.ts";

async function attempt(
  selector: Record<string, unknown>,
  extra = {},
  allowed: string[] | null = null,
) {
  const w = world({ key: dashboardKey({ inbox_ids: allowed }) });
  Object.assign(w.inboxes[0], {
    provider: "outlook",
    status: "error",
    last_error: "reconnect",
    ...extra,
  });
  const out = await run(
    w,
    rpc("tools/call", { name: "email_list", arguments: selector }),
    {},
  );
  assertEquals(out.body.result.isError, true);
  return JSON.stringify(out.body.result);
}

Deno.test("Outlook explicit selectors distinguish revoked login from no Exchange mailbox", async () => {
  for (
    const selector of [{ inbox_id: INBOX }, { inbox: "someone@example.com" }, {
      inbox: "SOMEONE@example.com",
    }]
  ) {
    const result = await attempt(selector);
    assert(result.includes("reconnect_required"), result);
    assert(result.includes("reconnect_url"));
  }
  const unavailable = await attempt({ inbox_id: INBOX }, {
    last_error: OUTLOOK_NO_MAILBOX_MESSAGE,
  });
  assert(unavailable.includes("unavailable"));
  assert(!unavailable.includes("reconnect_required"));
});

Deno.test("no reconnect detail for unauthorized, missing, parked, deleted or conflicting selectors", async () => {
  const selector = { inbox_id: INBOX };
  for (
    const result of [
      await attempt(selector, {}, ["other"]),
      await attempt({ inbox: "someone@example.com" }, {}, ["other"]),
      await attempt(selector, { workspace_id: "other" }),
      await attempt(selector, { deleted_at: "2026-10-03" }),
      await attempt(selector, { parked_at: "2026-10-03" }),
      await attempt({ inbox: "other@example.com" }),
      await attempt({ ...selector, inbox: "other@example.com" }),
    ]
  ) {
    assert(!result.includes("reconnect_url"), result);
    assert(!result.includes("reconnect_required"));
  }
});
