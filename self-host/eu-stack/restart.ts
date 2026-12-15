// Two phases separated by a worker outage. The driver checks the durable row.
import assert from "node:assert/strict";
const [state, phase, nonce] = Deno.args;
assert(/^[a-f0-9]{24}$/.test(nonce));
const subject = "Worker restart " + nonce;
const key = Deno.readTextFileSync(state + "/shared/mcp.key").trim();
assert(/^mcpe_[0-9a-f]{64}$/.test(key));
async function call(name: string, args: object = {}) {
  const res = await fetch("https://localhost:18443/api/mcp", {
    method: "POST",
    headers: {
      authorization: "Bearer " + key,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(res.status, 200, name);
  const { result } = await res.json();
  assert(result && !result.isError, name);
  return result.structuredContent ?? JSON.parse(result.content[0].text);
}
const { inboxes } = await call("inbox_list");
const address = "probe@fixture.invalid";
assert(inboxes.length === 1 && inboxes[0].email_address === address);
const inbox_id = inboxes[0].inbox_id;
if (phase === "enqueue") {
  const item = await call("schedule", {
    inbox_id,
    action: "create",
    to: [address],
    subject,
    body: nonce,
    attachments: [{
      filename: "fixture.txt",
      mime_type: "text/plain",
      data: btoa(nonce),
    }],
    send_at: new Date(Date.now() + 15000).toISOString(),
  });
  assert(item.status === "pending" && /^[0-9a-f-]{36}$/.test(item.id));
  console.log(item.id);
} else {
  assert.equal(phase, "verify");
  const { messages } = await call("email_read", {
    action: "search",
    inbox_id,
    subject,
  });
  const hits = messages.filter((m: { id: string; subject: string }) =>
    m.id.startsWith("INBOX:") && m.subject === subject
  );
  assert.equal(hits.length, 1);
  const file = await call("email_read", {
    action: "attachment",
    inbox_id,
    message_id: hits[0].id,
    attachment_index: 0,
  });
  assert(atob(file.data) === nonce);
  console.log("One delivery with intact attachment after worker restart");
}
