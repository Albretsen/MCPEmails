import assert from "node:assert/strict";
import { addresses, gateway, host, ids, scope, workspace } from "./scope.ts";
import { encryptForStorage } from "./mcp-server/storage-crypto.ts";
import { policy } from "./mcp-server/staging-region.ts";
import { ImapClient } from "./mcp-server/imap-client.ts";
const report = (s: string) =>
  Deno.stdout.writeSync(new TextEncoder().encode(s + "\n"));
let stage = "config";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function run() {
  assert(policy.allowed && policy.staging && policy.restricted);
  assert.equal(Deno.env.get("SUPABASE_URL"), gateway);
  assert.equal(Deno.env.get("MCP_SERVER_NO_LISTEN"), "1");
  assert.equal(
    Deno.env.get("OUTBOUND_RECIPIENT_ALLOWLIST"),
    addresses.join(","),
  );
  assert.equal(Deno.env.get("MCP_EU_DIRECT"), "1");
  const secret = Deno.env.get("DISPATCH_SECRET")!;
  const password = Deno.env.get("FIXTURE_PASSWORD")!;
  const key = (await Deno.readTextFile("/run/mcp.key")).trim();
  assert(
    secret && /^[a-f0-9]{48}$/.test(password) &&
      /^mcpe_[a-f0-9]{64}$/.test(key),
  );
  const rawFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const req = new Request(input, init);
    const url = scope(new URL(req.url), req.method);
    return rawFetch(new Request(url, req), { redirect: "error" });
  };
  stage = "import";
  const { serviceRoleClient: db, handleRequest } = await import(
    "./mcp-server/index.ts"
  );
  await db.auth.stopAutoRefresh();
  stage = "workspace";
  const { data: w } = await db.from("workspaces").select("id,owner_id,slug").eq(
    "id",
    workspace,
  ).single();
  assert.deepEqual(w, {
    id: workspace,
    owner_id: workspace,
    slug: "eu-staging",
  });
  const [mode] = Deno.args;
  const smoke = mode === "smoke";
  if (smoke) {
    stage = "SMTP TLS";
    const conn = await Deno.connectTls({ hostname: host, port: 3465 });
    try {
      const banner = new Uint8Array(256);
      let read = 0;
      while (read < 3) {
        const n = await conn.read(banner.subarray(read));
        assert(n);
        read += n;
      }
      assert.equal(new TextDecoder().decode(banner.subarray(0, 3)), "220");
    } finally {
      conn.close();
    }
  }
  for (const [i, email] of addresses.entries()) {
    stage = "imap login";
    const c = await ImapClient.connect({ host, port: 993, email, password });
    try {
      const folders = await c.listMailboxes();
      for (const name of ["Sent", "Drafts"]) {
        if (!folders.some((f) => f.name === name)) {
          assert(!smoke);
          await c.createMailbox(name);
        }
      }
    } finally {
      await c.logout();
    }
    stage = "inbox";
    const row = {
      id: ids[i],
      workspace_id: workspace,
      email_address: email,
      provider: "imap",
      service: "generic",
      smtp_host: host,
      smtp_port: 465,
      smtp_tls: true,
      smtp_security: "tls",
      imap_host: host,
      imap_port: 993,
      imap_tls: true,
      status: "active",
      signature_enabled: false,
      send_approval_required: false,
      deleted_at: null,
    };
    const get = () =>
      db.from("inboxes").select(Object.keys(row).join(",")).eq("id", row.id)
        .maybeSingle();
    let result = await get();
    assert(!result.error);
    if (!result.data) {
      assert(!smoke);
      stage = "create synthetic inbox";
      const { error } = await db.from("inboxes").insert({
        ...row,
        imap_password: await encryptForStorage(password),
      });
      assert(!error);
      result = await get();
    }
    assert.deepEqual(result.data, row);
  }
  if (smoke) {
    report(
      "PASS read-only synthetic inbox metadata, IMAP authentication and SMTP TLS banner",
    );
    return;
  }
  if (mode === "check") {
    stage = "synthetic key";
    const hash = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
    );
    const key_hash = Array.from(hash, (b) => b.toString(16).padStart(2, "0"))
      .join("");
    const { error } = await db.from("api_keys").upsert({
      workspace_id: workspace,
      created_by: workspace,
      name: "GreenMail jobs",
      key_hash,
      key_prefix: key.slice(0, 8),
      inbox_ids: ids,
      scopes: [
        "read:email",
        "manage:drafts",
        "send:email",
        "schedule:email",
        "manage:folders",
        "manage:automations",
      ],
    }, { onConflict: "key_hash", ignoreDuplicates: true });
    assert(!error);
    const { verify } = await import("./verify.ts");
    await verify({
      key,
      db,
      handleRequest,
      report,
      mark: (s: string) => stage = s,
    });
    return;
  }
  assert(!mode || mode === "once");
  do {
    for (const path of ["dispatch", "triage-dispatch"]) {
      stage = path;
      const response = await handleRequest(
        new Request("https://staging.mcpemails.com/" + path, {
          method: "POST",
          headers: { "x-dispatch-secret": secret },
        }),
      );
      assert.equal(response.status, 200);
      const result = await response.json();
      assert(!result.error && !result.errored && !result.failed);
    }
    await Deno.writeTextFile("/tmp/tick", "ok");
    if (mode === "once") {
      report("PASS scheduled and automation dispatch");
      return;
    }
    await sleep(10000);
  } while (true);
}
try {
  await run();
  Deno.exit(0);
} catch {
  report("FAIL " + stage);
  Deno.exit(1);
}
