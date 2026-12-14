// Private, single-mailbox adapter. The shared MCP handler owns authorization,
// parsing, provider calls, activity, encryption and durable scheduled sends.
import { handleRequest } from "./mcp-server/index.ts";
import { policy } from "./mcp-server/staging-region.ts";
import { ImapClient } from "./mcp-server/imap-client.ts";
import { sendViaSmtp } from "./mcp-server/smtp-client.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { allowed, describeTools } from "./surface.ts";

const origin = Deno.env.get("APP_URL")!;
const email = "probe@fixture.invalid";
const host = "fixture.invalid";
const password = Deno.env.get("FIXTURE_PASSWORD")!;
const secret = Deno.env.get("DISPATCH_SECRET")!;
const key = Deno.readTextFileSync("/run/mcp.key").trim();
if (
  !policy.restricted || policy.staging || !policy.allowed ||
  Deno.env.get("MCP_SERVER_NO_LISTEN") !== "1" ||
  !/^https:\/\/(localhost:\d+|eu-staging\.mcpemails\.com)$/.test(origin) ||
  Deno.env.get("SUPABASE_URL") !== "http://gateway" ||
  Deno.env.get("OUTBOUND_RECIPIENT_ALLOWLIST") !== email ||
  !/^mcpe_[a-f0-9]{64}$/.test(key) || !password || !secret
) throw Error("fixture configuration");

const db = createClient(
  "http://gateway",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const seed = "00000000-0000-0000-0000-000000000001";
const { data: inbox, error } = await db.from("inboxes").select("id").eq(
  "workspace_id",
  seed,
).eq("email_address", email).single();
if (error || !inbox) throw Error("fixture missing");
const hash = new Uint8Array(
  await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
);
const api = await db.from("api_keys").upsert({
  workspace_id: seed,
  created_by: seed,
  name: "Synthetic mailbox",
  key_prefix: key.slice(0, 8),
  key_hash: Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""),
  scopes: ["read:email", "manage:drafts", "send:email", "schedule:email"],
  inbox_ids: [inbox.id],
}, { onConflict: "key_hash", ignoreDuplicates: true });
if (api.error) throw Error("fixture key");

async function seedMessage() {
  const imap = await ImapClient.connect({ host, port: 993, email, password });
  try {
    const folders = await imap.listMailboxes();
    for (const name of ["Drafts", "Sent"]) {
      if (!folders.some((f) => f.name === name)) await imap.createMailbox(name);
    }
    await imap.selectMailbox("INBOX");
    if ((await imap.uidSearch("ALL")).length) return;
    await sendViaSmtp({ host, port: 465, security: "tls", email, password }, {
      from: email,
      recipients: [email],
      rawMessage: [
        "From: Fixture <" + email + ">",
        "To: " + email,
        "Subject: Synthetic welcome",
        "Date: " + new Date().toUTCString(),
        "Message-ID: <welcome@fixture.invalid>",
        "MIME-Version: 1.0",
        'Content-Type: multipart/mixed; boundary="fixture"',
        "",
        "--fixture",
        "Content-Type: text/plain; charset=UTF-8",
        "",
        "Welcome to your synthetic mailbox.",
        "--fixture",
        'Content-Type: text/plain; name="proof.txt"',
        'Content-Disposition: attachment; filename="proof.txt"',
        "Content-Transfer-Encoding: base64",
        "",
        btoa("Synthetic attachment\n"),
        "--fixture--",
        "",
      ].join("\r\n"),
    });
  } finally {
    await imap.logout();
  }
}
for (let i = 0;; i++) {
  try {
    await seedMessage();
    break;
  } catch (err) {
    if (i >= 15) {
      throw Error(
        "fixture startup failed: " +
          (err instanceof Error ? err.name : "unknown"),
      );
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

let lastDispatch = 0;
async function tick() {
  try {
    const response = await handleRequest(
      new Request(origin + "/dispatch", {
        method: "POST",
        headers: { "x-dispatch-secret": secret },
      }),
    );
    if (response.ok) lastDispatch = Date.now();
    await response.body?.cancel();
  } finally {
    setTimeout(() => void tick().catch(() => {}), 5000);
  }
}
await tick();
const deny = (status = 403) => new Response(null, { status });
Deno.serve(
  { hostname: "0.0.0.0", port: 8000, onError: () => deny(500) },
  async (req) => {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/healthz") {
      return deny(
        Date.now() - lastDispatch < 90_000 ? 204 : 503,
      );
    }
    if (
      req.method !== "POST" || url.pathname !== "/api/mcp" || url.search
    ) return deny(404);
    if (req.headers.get("authorization") !== "Bearer " + key) return deny(401);
    const n = Number(req.headers.get("content-length"));
    if (
      !Number.isInteger(n) || n < 1 || n > 1024 * 1024 ||
      req.headers.has("transfer-encoding")
    ) return deny(413);
    const rpc = await req.json().catch(() => null);
    if (
      !rpc || rpc.jsonrpc !== "2.0" ||
      ![
        "initialize",
        "notifications/initialized",
        "ping",
        "tools/list",
        "tools/call",
      ].includes(rpc.method)
    ) return deny();
    if (
      rpc.method === "tools/call" &&
      !allowed(rpc.params?.name, rpc.params?.arguments ?? {}, inbox.id)
    ) return deny();
    const result = await handleRequest(
      new Request(origin + "/", {
        method: "POST",
        headers: {
          "authorization": "Bearer " + key,
          "content-type": "application/json",
        },
        body: JSON.stringify(rpc),
      }),
    );
    const headers = {
      "content-type": "application/json",
      "cache-control": "no-store",
    };
    if (!result.ok) return deny(result.status);
    if (rpc.method === "tools/list") {
      const json = await result.json();
      json.result.tools = describeTools(json.result.tools);
      return Response.json(json, { headers });
    }
    return new Response(result.body, { headers, status: result.status });
  },
);
