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
  "folder_list",
  "inbox_list",
]);
async function call(name, args = {}) {
  const r = await request("tools/call", { name, arguments: args });
  console.log(name, r.status);
  assert.equal(r.status, 200);
  assert(r.data.result && !r.data.result.isError, "tool failed");
  return JSON.parse(r.data.result.content[0].text);
}
const { inboxes } = await call("inbox_list");
assert.equal(inboxes.length, 1);
assert.equal(inboxes[0].email_address, "probe@fixture.invalid");
const { folders } = await call("folder_list", {
  inbox_id: inboxes[0].inbox_id,
});
assert(folders?.length === 1);
console.log("Direct TLS, read-only MCP and empty IMAP fixture passed");
