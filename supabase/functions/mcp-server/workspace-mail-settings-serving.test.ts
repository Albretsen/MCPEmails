// ---------------------------------------------------------------------------
// Workspace instructions (MCPE-13) and the company signature (MCPE-15),
// through the real executors. workspace-mail-settings.test.ts pins the rules;
// this pins the wiring:
//
//   - inbox_list carries `workspace_instructions` on a company-wide mailbox,
//     and on a private one only when its owner opted in, whatever the Pro gate;
//   - the drafting/sending note leads with them, then the inbox's own;
//   - signature_get on a company-wide mailbox with no signature of its own
//     reports the company signature filled in for the key's creator, and a
//     mailbox signature wins over it.
//
// No socket is opened: the harness fakes PostgREST.
// ---------------------------------------------------------------------------

import { assert, assertEquals } from "jsr:@std/assert@1";
import * as harness from "./provider-call-harness.ts";

type ToolResult = { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: Record<string, unknown> };

const server = await import("./index.ts") as unknown as {
  dispatchExecutor: (
    name: string,
    args: unknown,
    apiKey: unknown,
  ) => Promise<{ result: ToolResult; logStatus: string } | null>;
  attachInboxInstructionsNote: (
    response: { jsonrpc: "2.0"; id: number; result: ToolResult },
    dispatchName: string,
    apiKey: unknown,
    inboxId: string | null,
  ) => Promise<void>;
};

const WORKSPACE = "Always sign off with 'Best regards, the Acme team' and never promise delivery dates.";
const MEMBER_A = "c1300000-0000-0000-0000-0000000000a1";

async function imapInbox(overrides: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return await harness.inboxRow("gmail", {
    provider: "imap",
    service: "generic",
    email_address: "info@example.com",
    oauth_access_token: null,
    oauth_refresh_token: null,
    oauth_token_expires_at: null,
    imap_host: "imap.fake-server.example",
    imap_port: 993,
    imap_security: "tls",
    imap_password: await harness.encryptToken("app-password-invented"),
    smtp_host: "smtp.fake-server.example",
    smtp_port: 465,
    smtp_security: "tls",
    signature_html: null,
    signature_text: null,
    signature_enabled: true,
    ...overrides,
  });
}

const noProvider: harness.ProviderHandler = (call) => {
  throw new Error(`no provider call expected, got ${call.method} ${call.url}`);
};

function rows(settings: Record<string, unknown> | null, users: Record<string, unknown>[] = []): Record<string, unknown[]> {
  return {
    ...(settings ? { workspace_mail_settings: [settings] } : {}),
    users,
  };
}

async function listInboxes(inbox: Record<string, unknown>, settings: Record<string, unknown> | null) {
  const key = { ...harness.API_KEY };
  const { value } = await harness.runToolWithInboxes(
    [inbox],
    noProvider,
    () => server.dispatchExecutor("inbox_list", {}, key),
    rows(settings),
  );
  assert(value);
  return (value.result.structuredContent as { inboxes: Record<string, unknown>[] }).inboxes[0];
}

Deno.test("inbox_list: workspace instructions on a company-wide mailbox", async () => {
  const inbox = await listInboxes(await imapInbox({ visibility: "company" }), { ai_instructions: WORKSPACE });
  assertEquals(inbox.workspace_instructions, WORKSPACE);
});

Deno.test("inbox_list: a private mailbox gets them only when its owner opted in", async () => {
  const off = await listInboxes(await imapInbox({ visibility: "private" }), { ai_instructions: WORKSPACE });
  assertEquals(off.workspace_instructions, undefined);
  const on = await listInboxes(
    await imapInbox({ visibility: "private", workspace_instructions_opt_in: true }),
    { ai_instructions: WORKSPACE },
  );
  assertEquals(on.workspace_instructions, WORKSPACE);
});

Deno.test("inbox_list: nothing added without workspace instructions", async () => {
  const inbox = await listInboxes(await imapInbox({ visibility: "company" }), null);
  assert(!("workspace_instructions" in inbox));
});

function draftResult(): { jsonrpc: "2.0"; id: number; result: ToolResult } {
  const structured = { draft_id: "d1", subject: "Hi", created_at: "2026-12-01T00:00:00.000Z" };
  return {
    jsonrpc: "2.0",
    id: 1,
    result: { content: [{ type: "text", text: JSON.stringify(structured) }], structuredContent: structured },
  };
}

Deno.test("drafting results lead with the workspace instructions, Pro gate or not", async () => {
  for (const tool of ["draft_create", "draft_reply", "email_send", "email_reply", "email_forward"]) {
    const response = draftResult();
    await harness.runToolWithInboxes(
      [await imapInbox({ visibility: "company", ai_instructions: "Support inbox." })],
      noProvider,
      () => server.attachInboxInstructionsNote(response, tool, { ...harness.API_KEY }, harness.INBOX_ID),
      rows({ ai_instructions: WORKSPACE }),
    );
    // Gate closed: the inbox's own instructions stay out, the workspace's do not.
    assertEquals(
      response.result.structuredContent?.notes,
      [`Workspace instructions from the owner or admins:\n${WORKSPACE}`],
      tool,
    );
  }
  const read = draftResult();
  const before = JSON.stringify(read);
  await harness.runToolWithInboxes(
    [await imapInbox({ visibility: "company" })],
    noProvider,
    () => server.attachInboxInstructionsNote(read, "email_read", { ...harness.API_KEY }, harness.INBOX_ID),
    rows({ ai_instructions: WORKSPACE }),
  );
  assertEquals(JSON.stringify(read), before);
});

async function signatureGet(inbox: Record<string, unknown>, settings: Record<string, unknown> | null, users: Record<string, unknown>[]) {
  const key = { ...harness.API_KEY, created_by: MEMBER_A };
  const { value } = await harness.runToolWithInboxes(
    [inbox],
    noProvider,
    () => server.dispatchExecutor("signature_get", { inbox_id: harness.INBOX_ID }, key),
    rows(settings, users),
  );
  assert(value);
  return value.result;
}

const TEMPLATE = { signature_text: "Best regards,\n{name}\n{title}\nThe Acme team" };
const PERSON = [{ id: MEMBER_A, display_name: "Kari Nordmann", email: "kari@example.com", signature_title: "Support lead", signature_phone: null }];

Deno.test("signature_get: a company mailbox with no signature reports the company one for this person", async () => {
  const result = await signatureGet(await imapInbox({ visibility: "company" }), TEMPLATE, PERSON);
  const text = result.content.map((c) => c.text).join("\n");
  assert(text.includes("Kari Nordmann"), text);
  assert(text.includes("Support lead"), text);
  assert(text.includes("The Acme team"), text);
});

Deno.test("signature_get: a mailbox signature or a private mailbox keeps its own", async () => {
  const own = await signatureGet(await imapInbox({ visibility: "company", signature_text: "Info desk" }), TEMPLATE, PERSON);
  const ownText = own.content.map((c) => c.text).join("\n");
  assert(ownText.includes("Info desk") && !ownText.includes("Kari Nordmann"), ownText);
  const priv = await signatureGet(await imapInbox({ visibility: "private" }), TEMPLATE, PERSON);
  assert(!priv.content.map((c) => c.text).join("\n").includes("Kari Nordmann"));
});
