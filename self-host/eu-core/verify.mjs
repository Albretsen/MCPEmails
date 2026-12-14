import { readFileSync } from "node:fs";
import https from "node:https";
import assert from "node:assert/strict";
const [, , state, port, host, site] = process.argv;
const key = readFileSync(state + "/key", "utf8").trim();
assert(/^mcpe_[0-9a-f]{64}$/.test(key));
const request = (method, params, auth = true, path = "/api/mcp") =>
  new Promise((resolve, reject) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    const req = https.request({
      host,
      family: 4,
      port,
      method: "POST",
      path,
      ca: readFileSync(state + "/tls/ca.crt"),
      headers: {
        "content-length": Buffer.byteLength(body),
        "content-type": "application/json",
        ...(auth ? { Authorization: "Bearer " + key } : {}),
      },
    }, (res) => {
      let data = "";
      res.on("data", (chunk) => data += chunk);
      res.on(
        "end",
        () =>
          resolve({
            status: res.statusCode,
            site: res.headers["x-fixture-site"],
            data: data ? JSON.parse(data) : null,
          }),
      );
    });
    req.setTimeout(15000, () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end(body);
  });
assert.equal((await request("tools/list", {}, false)).status, 401);
assert.equal((await request("tools/list", {}, true, "/dispatch")).status, 404);
assert.equal((await request("tools/call", { name: "email_send" })).status, 403);
const list = await request("tools/list", {});
assert.equal(list.status, 200);
assert.equal(list.site, site);
assert.deepEqual(list.data.result.tools.map((t) => t.name).sort(), [
  "email_read",
  "folder_list",
  "inbox_list",
]);
async function call(name, args = {}) {
  const r = await request("tools/call", { name, arguments: args });
  console.log(name, r.status);
  assert.equal(r.status, 200);
  assert(r.data.result && !r.data.result.isError, "tool failed");
  assert.equal(r.site, site);
  return r.data.result.structuredContent ??
    JSON.parse(r.data.result.content[0].text);
}
const { inboxes } = await call("inbox_list");
assert.equal(inboxes.length, 1);
assert.equal(inboxes[0].email_address, "probe@fixture.invalid");
const { folders } = await call("folder_list", {
  inbox_id: inboxes[0].inbox_id,
});
assert(folders?.length === 1);
const ids = { inbox_id: inboxes[0].inbox_id, message_id: "INBOX:1" };
const mailTool = list.data.result.tools.find((t) => t.name === "email_read");
assert.deepEqual(mailTool.inputSchema.properties.action.enum, [
  "read",
  "attachment",
]);
for (
  const [name, action] of [
    ["email_save_to_cloud", "save_to_cloud"],
    ["email_read", "save_to_cloud"],
    ["email_read", "original"],
    ["draft_upload_link", "upload_link"],
    ["draft", "upload_link"],
  ]
) {
  const r = await request("tools/call", {
    name,
    arguments: { ...ids, action },
  });
  assert.equal(r.status, 403);
  assert.equal(r.data, null);
}
const message = await call("email_read", { ...ids, action: "read" });
assert.equal(message.subject, "Fixture receipt");
assert.equal(message.from.email, "sender@fixture.invalid");
assert.equal(message.to[0].email, "probe@fixture.invalid");
assert.equal(message.rfc_message_id, "one@fixture.invalid");
assert.equal(message.body_text.trim(), "Synthetic receipt €42");
assert.equal(message.is_read, false);
assert.equal(message.untrusted_content, true);
assert.equal(message.attachments.length, 1);
const [file] = message.attachments;
assert.equal(file.filename, "proof.bin");
assert.equal(file.mime_type, "application/octet-stream");
assert.equal(file.size_bytes, 6);
assert(!file.data);
const attachment = await call("email_read", {
  ...ids,
  action: "attachment",
  attachment_index: 0,
});
assert.equal(attachment.filename, file.filename);
assert.deepEqual(
  Buffer.from(attachment.data, "base64"),
  Buffer.from([0, 1, 2, 127, 128, 255]),
);
assert(!JSON.stringify(attachment).includes("https://"));
console.log(
  "Direct TLS, read-only MCP, MIME body, attachment bytes and export denials passed",
);
