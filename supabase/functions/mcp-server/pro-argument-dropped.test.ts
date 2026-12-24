// follow_up_days without the plan, through the real tools/call: the email goes
// out once, the result says no reminder was set, and nothing is refused. The
// refusal this replaced made a client send again, which in ChatGPT is a second
// approval prompt for the same email. Every address here is invented.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import * as harness from "./provider-call-harness.ts";
import { PRO_FEATURE_ERROR_CODE } from "./pro-features.ts";

const server = await import("./index.ts") as unknown as {
  // deno-lint-ignore no-explicit-any
  handleToolsCall: (req: unknown, id: number, apiKey: unknown, ctx: unknown) => Promise<any>;
};

const NOTE = "No follow-up reminder was set";
const SEND = { to: ["someone@example.test"], subject: "Offer", body: "Hello" };

async function call(name: string, args: Record<string, unknown>, plan: string, sendStatus = 200) {
  const inbox = await harness.inboxRow("gmail");
  const { value, world } = await harness.runToolWithInboxes(
    [inbox],
    (c) => {
      if (c.url.includes("/messages/send")) {
        return sendStatus === 200
          ? harness.json({ id: "sent-1", threadId: "t-1" })
          : harness.json({ error: { message: "Invalid To header" } }, sendStatus);
      }
      return harness.json({ error: { message: "not found" } }, 404);
    },
    () =>
      server.handleToolsCall(
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { ...args } } },
        1,
        { ...harness.API_KEY, scopes: ["read:email", "send:email", "manage:drafts", "manage:automations"] },
        { userAgent: null },
      ),
    {
      "rpc/workspace_pro_features": [{ plan, comped_scale: false, rollout_enabled: false, public_launch: true }],
    },
  );
  const sends = world.calls.filter((c) => c.url.includes("/messages/send")).length;
  return { response: value, text: JSON.stringify(value), sends };
}

for (const plan of ["free", "personal"]) {
  for (const [name, args] of [
    ["email_send", SEND],
    ["email_compose", { action: "send", ...SEND }],
  ] as const) {
    Deno.test(`${plan}, ${name}: follow_up_days is dropped and the email is sent once`, async () => {
      const { response, text, sends } = await call(name, { ...args, follow_up_days: 3 }, plan);
      assertEquals(sends, 1, text.slice(0, 600));
      assert(response.result.isError !== true, text.slice(0, 600));
      assertStringIncludes(text, NOTE);
      assert(!text.includes(PRO_FEATURE_ERROR_CODE));
      assert(!text.includes("Follow-up set"));
    });
  }
}

Deno.test("without follow_up_days the result carries no reminder note", async () => {
  const { text, sends } = await call("email_send", SEND, "personal");
  assertEquals(sends, 1);
  assert(!text.includes(NOTE));
});

Deno.test("a send that fails is still a plain failure, with no note", async () => {
  const { response, text } = await call("email_send", { ...SEND, follow_up_days: 3 }, "personal", 400);
  assertEquals(response.result.isError, true);
  assert(!text.includes(NOTE));
});

Deno.test("on Pro the argument is not dropped", async () => {
  const { text, sends } = await call("email_send", { ...SEND, follow_up_days: 3 }, "solo");
  assertEquals(sends, 1, text.slice(0, 600));
  assert(!text.includes(NOTE));
});

Deno.test("a reminder tool without the plan is still refused", async () => {
  const { response, text } = await call("reminder_list", {}, "personal");
  assertEquals(response.result.isError, true);
  assertStringIncludes(text, PRO_FEATURE_ERROR_CODE);
});
