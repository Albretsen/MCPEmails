// Run in the private container or through the loopback-only TLS front.
// Never accept a caller-supplied network destination.
import assert from "node:assert/strict";
const [mode, state] = Deno.args;
if (
  Deno.args.length &&
  !(mode === "--loopback" && state?.startsWith("/") && Deno.args.length === 2)
) throw Error("Expected --loopback and the absolute local state path");
const tls = mode === "--loopback";
const origin = tls ? "https://localhost:18443" : "http://127.0.0.1:8000";
const key = Deno.readTextFileSync(
  tls ? state + "/shared/mcp.key" : "/run/mcp.key",
).trim();
if (!/^mcpe_[0-9a-f]{64}$/.test(key)) throw Error("Expected synthetic key");
const address = "probe@fixture.invalid";
const request = (
  method: string,
  params: object,
  auth = true,
  path = "/api/mcp",
) =>
  fetch(origin + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(auth ? { "authorization": "Bearer " + key } : {}),
    },
    body: JSON.stringify({ method, params, id: 1, jsonrpc: "2.0" }),
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
async function call(name: string, args: Record<string, unknown> = {}) {
  const res = await request("tools/call", { name, arguments: args });
  assert.equal(res.status, 200, name);
  const { result, error } = await res.json();
  assert(
    result && !result.isError,
    name + " failed " + (error?.code ?? result?._meta?.error_code ?? ""),
  );
  return result.structuredContent ?? JSON.parse(result.content[0].text);
}
assert.equal((await request("tools/list", {}, false)).status, 401);
if (tls) {
  for (const path of ["/storage/v1/", "/functions/v1/dispatch"]) {
    assert.equal((await request("tools/list", {}, false, path)).status, 403);
  }
} else {
  assert.equal(
    (await request("tools/list", {}, true, "/dispatch")).status,
    404,
  );
}
const { result } = await (await request("tools/list", {})).json();
const names = result.tools.map((tool: { name: string }) => tool.name).sort();
assert.deepEqual(names, [
  "draft",
  "draft_list",
  "draft_read",
  "email_compose",
  "email_read",
  "folder_list",
  "inbox_list",
  "schedule",
  "schedule_list",
]);
const { inboxes } = await call("inbox_list");
assert.equal(inboxes.length, 1);
assert.equal(inboxes[0].email_address, address);
const inbox_id = inboxes[0].inbox_id;
const id = crypto.randomUUID().slice(0, 8);
const inline = {
  filename: "fixture.txt",
  mime_type: "text/plain",
  data: btoa("Attachment " + id + "\n"),
};
for (
  const tool of result.tools.filter((t: { name: string }) =>
    ["draft", "email_compose", "schedule"].includes(t.name)
  )
) {
  const files = tool.inputSchema.properties.attachments;
  assert.equal(files.maxItems, 1);
  assert.deepEqual(Object.keys(files.items.properties).sort(), [
    "data",
    "filename",
    "mime_type",
  ]);
  assert.equal(files.items.additionalProperties, false);
}
for (
  const [name, arguments_] of [
    ["draft", { action: "upload_link" }],
    ["email_save_to_cloud", {}],
    ["email_read", { action: "original" }],
    ["email_read", { action: "list", inbox_id: "different" }],
    ["email_compose", { action: "send", to: ["another@fixture.invalid"] }],
    ["draft", {
      action: "create",
      to: [address],
      attachments: [{ ...inline, upload_id: "blocked" }],
    }],
    ["email_compose", {
      action: "send",
      to: [address],
      attachments: [{ source_message_id: "INBOX:1" }],
    }],
    ["schedule", {
      action: "create",
      to: [address],
      attachments: [{ ...inline, data: "!!!!" }],
    }],
    ["schedule", {
      action: "create",
      to: [address],
      attachments: [inline, inline],
    }],
    ["schedule", {
      action: "create",
      to: [address],
      attachments: [{ ...inline, data: "A".repeat(4100) }],
    }],
    ["schedule", {
      action: "create",
      to: [address],
      bcc: ["another@fixture.invalid"],
    }],
  ] as const
) {
  assert.equal(
    (await request("tools/call", {
      name,
      arguments: { inbox_id, ...arguments_ },
    })).status,
    403,
  );
}
console.log("Mailbox scope, route and export denials passed");
const read = (action: string, args: object = {}) =>
  call("email_read", { inbox_id, action, ...args });
const { folders } = await call("folder_list", { inbox_id });
assert(folders.length >= 3);
const { messages } = await read("list");
assert(messages.length >= 1);
const welcome = (await read("search", { subject: "Synthetic welcome" }))
  .messages.find((m: { subject: string }) => m.subject === "Synthetic welcome");
assert(welcome);
const message_id = welcome.id;
const msg = await read("read", { message_id });
assert.equal(msg.from.email, address);
assert.equal(msg.body_text.trim(), "Welcome to your synthetic mailbox.");
assert.equal(msg.attachments[0].filename, "proof.txt");
const file = await read("attachment", { message_id, attachment_index: 0 });
assert.equal(atob(file.data), "Synthetic attachment\n");
console.log("IMAP search, MIME body and attachment passed");
const content = {
  attachments: [inline],
  inbox_id,
  to: [address],
  subject: "Draft " + id,
  body: "Synthetic message " + id,
};
const draft = await call("draft", { action: "create", ...content });
const drafts = await call("draft_list", { inbox_id });
assert(
  drafts.drafts.some((d: { draft_id: string }) =>
    d.draft_id === draft.draft_id
  ),
);
async function verifyDraft(draft_id: string, body: string) {
  const { draft } = await call("draft_read", { inbox_id, draft_id });
  assert.equal(draft.body.text.trim(), body);
  assert.deepEqual(draft.attachments, [{
    filename: inline.filename,
    mime_type: inline.mime_type,
    size_bytes: atob(inline.data).length,
  }]);
}
await verifyDraft(draft.draft_id, content.body);
const edited = await call("draft", {
  action: "update",
  inbox_id,
  draft_id: draft.draft_id,
  body: "Edited " + id,
});
await verifyDraft(edited.draft_id, "Edited " + id);
console.log(
  "Draft create, list, read and update with retained attachment passed",
);
async function receipts(subject: string) {
  return (await read("search", { subject })).messages.filter((
    m: { subject: string; id: string },
  ) => m.subject === subject && m.id.startsWith("INBOX:"));
}
async function delivered(subject: string, earliest = 0) {
  for (let n = 0; n < 12; n++) {
    await new Promise((r) => setTimeout(r, 1200));
    const hits = await receipts(subject);
    if (hits.length) {
      assert(Date.now() >= earliest, "Scheduled mail delivered early");
      assert.equal(hits.length, 1);
      const receipt = await read("read", { message_id: hits[0].id });
      assert.equal(receipt.body_text.trim(), content.body);
      assert.equal(receipt.attachments.length, 1);
      assert.equal(receipt.attachments[0].filename, inline.filename);
      const attachment = await read("attachment", {
        message_id: hits[0].id,
        attachment_index: 0,
      });
      assert.equal(attachment.data, inline.data);
      return;
    }
  }
  throw Error("Synthetic message did not reach INBOX");
}
await call("email_compose", {
  action: "send",
  ...content,
  subject: "Now " + id,
});
await delivered("Now " + id);
console.log("Immediate SMTP delivery passed");
const pending = async () =>
  (await call("schedule_list", { inbox_id })).scheduled_sends;
const when = new Date(Date.now() + 8000).toISOString();
async function enqueue(subject: string) {
  const item = await call("schedule", {
    action: "create",
    ...content,
    subject,
    send_at: when,
  });
  assert.equal(item.status, "pending");
  const summary = (await pending()).find((s: { id: string }) =>
    s.id === item.id
  );
  assert.equal(summary.subject, subject);
  assert(!("attachments" in summary) && !("body" in summary));
  return item.id;
}
const cancelled = await enqueue("Cancel " + id);
assert.equal(
  (await call("schedule", { action: "cancel", inbox_id, id: cancelled }))
    .cancelled,
  true,
);
const queued = await enqueue("Later " + id);
await delivered("Later " + id, Date.parse(when));
assert(
  !(await pending()).some((s: { id: string }) =>
    [queued, cancelled].includes(s.id)
  ),
);
// Observe another normal dispatcher interval for stale work and replays.
await new Promise((r) => setTimeout(r, 5500));
assert.equal((await receipts("Cancel " + id)).length, 0);
assert.equal((await receipts("Later " + id)).length, 1);
console.log(
  "Scheduled attachment delivery, cancellation and replay checks passed",
);
