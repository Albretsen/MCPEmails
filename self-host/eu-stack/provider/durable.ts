// Runs on the disposable Compose network, never on a network with egress.
// The producer and dispatcher run in separate containers across a restart.
import assert from "node:assert/strict";
import { restrictDiagnostics } from "../../../supabase/functions/mcp-server/core-diagnostics.ts";
import { encryptForStorage } from "../../../supabase/functions/mcp-server/storage-crypto.ts";
import { fixture } from "./deliver.ts";
import { check } from "./durable-message.ts";

const seed = "00000000-0000-0000-0000-000000000001";
const email = "staging-b@mcpemails.com";
const report = console.log.bind(console);
restrictDiagnostics(console);

async function run() {
  const [phase] = Deno.args;
  assert(Deno.args.length === 1 && ["write", "dispatch"].includes(phase));
  assert.equal(Deno.env.get("SUPABASE_URL"), "http://gateway");
  assert.equal(Deno.env.get("MCP_SERVER_NO_LISTEN"), "1");
  assert.equal(Deno.env.get("OUTBOUND_RECIPIENT_ALLOWLIST"), email);
  const {
    serviceRoleClient: db,
    dispatchExecutor,
    handleScheduledDispatch,
    DEFAULT_SCHEDULED_DISPATCH_DEPS: deps,
  } = await import("../../../supabase/functions/mcp-server/index.ts");
  await db.auth.stopAutoRefresh();
  const { policy } = await import(
    "../../../supabase/functions/mcp-server/staging-region.ts"
  );
  assert(policy.restricted && policy.allowed && !policy.staging);
  const workspace = await db.from("workspaces").select("id,slug").single();
  assert.deepEqual(workspace.data, { id: seed, slug: "eu-staging" });
  if (phase === "write") {
    const empty = await db.from("inboxes").select("id");
    assert.deepEqual(empty.data, []);
    const { data: inbox, error } = await db.from("inboxes").insert({
      workspace_id: seed,
      provider: "imap",
      service: "generic",
      email_address: email,
      smtp_host: "smtp.migadu.com",
      smtp_port: 465,
      smtp_tls: true,
      smtp_security: "tls",
      imap_host: null,
      imap_port: null,
      imap_password: await encryptForStorage(crypto.randomUUID()),
      status: "active",
      signature_enabled: false,
      send_approval_required: false,
    }).select("id").single();
    if (error || !inbox) throw Error("inbox");
    const message = fixture();
    const result = await dispatchExecutor("schedule_create", {
      ...message,
      inbox_id: inbox.id,
      send_at: new Date(Date.now() + 5000).toISOString(),
    }, {
      id: crypto.randomUUID(),
      workspace_id: seed,
      created_by: seed,
      inbox_ids: [inbox.id],
      send_inbox_ids: [inbox.id],
      scopes: ["send:email", "schedule:email"],
      name: "Disposable queue",
      key_hash: "",
      key_prefix: "",
      created_at: new Date().toISOString(),
      last_used_at: null,
      deleted_at: null,
      expires_at: null,
    });
    if (result?.logStatus !== "success") throw Error("writer");
  }
  const { data: row } = await db.from("scheduled_sends").select(
    "id,workspace_id,inbox_id,send_at,status,payload,payload_encrypted,handed_off_at",
  ).single();
  assert(
    row && row.workspace_id === seed && row.status === "pending" &&
      !row.handed_off_at,
  );
  assert(
    row.payload_encrypted && row.payload.v === 1 &&
      typeof row.payload.data === "string",
  );
  assert.deepEqual(Object.keys(row.payload).sort(), ["data", "v"]);
  if (phase === "write") {
    assert(Date.parse(row.send_at) > Date.now());
    report("PASS encrypted schedule persisted in disposable PostgreSQL");
    return;
  }
  const wait = Date.parse(row.send_at) - Date.now();
  assert(Number.isFinite(wait) && wait <= 10000 && wait >= -180000);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait + 100));
  let attempted = false;
  const dispatch = async (expected: number) => {
    const response = await handleScheduledDispatch(db, {
      ...deps,
      sendViaProvider: async (inbox, params) => {
        assert(
          !attempted && inbox.id === row.inbox_id &&
            inbox.workspace_id === seed && inbox.email_address === email,
        );
        assert(
          inbox.smtp_host === "smtp.migadu.com" && inbox.smtp_port === 465 &&
            inbox.smtp_security === "tls",
        );
        assert(
          Date.now() >= Date.parse(row.send_at) && !params.cc.length &&
            !params.bcc.length && !params.replyTo && !params.htmlBody,
        );
        const { data: claimed } = await db.from("scheduled_sends").select(
          "id,status,handed_off_at",
        ).single();
        assert(
          claimed && claimed.id === row.id && claimed.status === "sending" &&
            claimed.handed_off_at,
        );
        const message = {
          to: params.to,
          subject: params.subject,
          body: params.textBody,
          attachments: params.attachments,
        };
        check(message);
        attempted = true;
        await Deno.writeTextFile("/handoff/pending", JSON.stringify(message), {
          createNew: true,
          mode: 0o600,
        });
        await Deno.rename("/handoff/pending", "/handoff/request");
        const stop = Date.now() + 160000;
        for (;;) {
          if (Date.now() > stop) throw Error("handoff timeout");
          try {
            if (await Deno.readTextFile("/handoff/ack") !== "verified") {
              throw Error("handoff failed");
            }
            break;
          } catch (e) {
            if (!(e instanceof Deno.errors.NotFound)) throw e;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
        return {
          message_id: row.id,
          thread_id: row.id,
          status: "sent",
          subject: message.subject,
          sent_at: new Date().toISOString(),
          attachments_sent: 1,
          to: [{ email, name: "" }],
          cc: [],
          bcc: [],
        };
      },
    });
    const counts = await response.json();
    assert(
      response.ok && counts.total === expected &&
        counts.dispatched === expected && !counts.errored,
    );
  };
  await dispatch(1);
  assert(attempted);
  await dispatch(0);
  const { data: final } = await db.from("scheduled_sends").select(
    "id,status,sent_at,handed_off_at",
  ).single();
  assert(
    final && final.id === row.id && final.status === "sent" && final.sent_at &&
      final.handed_off_at,
  );
  report("PASS independent dispatcher recorded sent and found no replay");
}
try {
  await run();
  Deno.exit(0);
} catch {
  report(
    "FAIL durable " + (Deno.args[0] === "write" ? "writer" : "dispatcher"),
  );
  Deno.exit(1);
}
