// One process, one encrypted row, at most one SMTP handoff. Exercise the
// shared queue writer and dispatcher without attaching a database or starting
// cron. Durability is tested separately in the private GreenMail stack.
import { credential, fixture, verifyDelivery } from "./deliver.ts";
import { encryptForStorage } from "../../../supabase/functions/mcp-server/storage-crypto.ts";
import { restrictDiagnostics } from "../../../supabase/functions/mcp-server/core-diagnostics.ts";
import type {
  ApiKeyRow,
  DEFAULT_SCHEDULED_DISPATCH_DEPS,
  InboxRow,
} from "../../../supabase/functions/mcp-server/index.ts";

type Send = typeof DEFAULT_SCHEDULED_DISPATCH_DEPS.sendViaProvider;
const email = "staging-b@mcpemails.com";
const origin = "https://queue.invalid";

// Model only the PostgREST operations on this disposable row. No HTTP
// requests leave this process, including unexpected handler requests.
function memory(inbox: InboxRow, sendAt: string) {
  const id = crypto.randomUUID();
  const row: Record<string, unknown> = {};
  let gate = false;
  const request = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.origin !== origin) throw Error("external HTTP");
    const q = url.searchParams;
    const route = req.method + " " + url.pathname;
    if (
      route === "GET /rest/v1/workspaces" &&
      q.get("id") === "eq." + inbox.workspace_id
    ) {
      return Response.json([{ allowed_recipient_domains: ["mcpemails.com"] }]);
    }
    if (
      route === "GET /rest/v1/inboxes" && q.get("id") === "eq." + inbox.id &&
      q.get("workspace_id") === "eq." + inbox.workspace_id
    ) {
      return Response.json(inbox);
    }
    if (
      route === "POST /rest/v1/rpc/credential_inbox_scope" &&
      (await req.json()).p_workspace_id === inbox.workspace_id
    ) {
      return Response.json({
        restricted: true,
        inbox_ids: [inbox.id],
        send_inbox_ids: [inbox.id],
      });
    }
    if (route === "POST /rest/v1/rpc/outbound_send_gate") {
      const b = await req.json();
      if (
        !gate && b.p_workspace_id === inbox.workspace_id &&
        b.p_inbox_id === inbox.id && b.p_messages === 1 && b.p_commit &&
        b.p_recipient_hashes.length === 1
      ) {
        gate = true;
        return Response.json({ decision: "allow" });
      }
      return Response.json({ decision: "frozen" });
    }
    if (route === "POST /rest/v1/scheduled_sends" && !row.id) {
      const item = await req.json();
      if (
        item.workspace_id !== inbox.workspace_id ||
        item.inbox_id !== inbox.id || item.status !== "pending" ||
        item.send_at !== sendAt || item.payload_encrypted !== true ||
        item.payload?.v !== 1 || typeof item.payload.data !== "string"
      ) throw Error("insert");
      Object.assign(row, item, { id, created_at: new Date().toISOString() });
      return Response.json(row, { status: 201 });
    }
    if (route === "GET /rest/v1/scheduled_sends") {
      if (q.get("status") === "eq.sending" && row.status !== "sending") {
        return Response.json([]);
      }
      const until = q.get("send_at");
      if (q.get("status") === "eq.pending" && until?.startsWith("lte.")) {
        return Response.json(
          row.status === "pending" && sendAt <= until.slice(4) ? [row] : [],
        );
      }
    }
    if (
      route === "PATCH /rest/v1/scheduled_sends" && q.get("id") === "eq." + id
    ) {
      if (q.has("status") && q.get("status") !== "eq." + row.status) {
        return Response.json([]);
      }
      Object.assign(row, await req.json());
      return Response.json([{ id }]);
    }
    return Response.json({ message: "unexpected fixture request" }, {
      status: 400,
    });
  };
  return {
    row,
    request,
    authorized: () => gate && row.status === "sending" && !!row.handed_off_at,
  };
}

export async function exercise(password: string, testSend?: Send) {
  if (!testSend && !import.meta.main) throw Error("entrypoint");
  Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
  Deno.env.set("MCP_EU_CORE", "1");
  Deno.env.set("SUPABASE_URL", origin);
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "unused");
  Deno.env.set(
    "ENCRYPTION_KEY",
    crypto.randomUUID().replaceAll("-", "") +
      crypto.randomUUID().replaceAll("-", ""),
  );
  const workspace_id = crypto.randomUUID(), inbox_id = crypto.randomUUID();
  // SMTP only. A separate read-only IMAP connection checks delivery.
  const inbox: InboxRow = {
    id: inbox_id,
    workspace_id,
    provider: "imap",
    email_address: email,
    display_name: null,
    imap_host: null,
    imap_port: null,
    imap_tls: false,
    imap_security: null,
    imap_username: null,
    imap_password: await encryptForStorage(password),
    status: "active",
    smtp_host: "smtp.migadu.com",
    smtp_port: 465,
    smtp_security: "tls",
    smtp_tls: true,
    oauth_access_token: null,
    oauth_refresh_token: null,
    oauth_token_expires_at: null,
    signature_enabled: false,
    signature_html: null,
    signature_text: null,
    signature_source: null,
    signature_updated_at: null,
    signature_reply_mode: "never",
    send_approval_required: false,
  };
  const key: ApiKeyRow = {
    id: crypto.randomUUID(),
    workspace_id,
    inbox_ids: [inbox_id],
    send_inbox_ids: [inbox_id],
    scopes: ["send:email", "schedule:email"],
    name: "Synthetic schedule",
    key_prefix: "",
    key_hash: "",
    created_at: new Date().toISOString(),
    last_used_at: null,
    deleted_at: null,
    expires_at: null,
  };
  const message = fixture();
  const send_at = new Date(Date.now() + 3000).toISOString();
  const queue = memory(inbox, send_at);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = queue.request;
  try {
    const {
      dispatchExecutor,
      serviceRoleClient,
      DEFAULT_SCHEDULED_DISPATCH_DEPS: deps,
      handleScheduledDispatch,
    } = await import("../../../supabase/functions/mcp-server/index.ts");
    await serviceRoleClient.auth.stopAutoRefresh();
    const { policy } = await import(
      "../../../supabase/functions/mcp-server/staging-region.ts"
    );
    if (!policy.restricted || policy.staging || !policy.allowed) {
      throw Error("policy");
    }
    const outcome = await dispatchExecutor("schedule_create", {
      ...message,
      inbox_id,
      send_at,
    }, key);
    if (outcome?.logStatus !== "success" || queue.row.status !== "pending") {
      throw Error("queue");
    }
    let attempted = false;
    const tick = async (expected: number) => {
      const response = await handleScheduledDispatch(serviceRoleClient, {
        ...deps,
        sendViaProvider: (sender, params) => {
          if (
            attempted || !queue.authorized() ||
            Date.now() < Date.parse(send_at) || sender.id !== inbox.id ||
            sender.email_address !== email ||
            sender.smtp_host !== inbox.smtp_host || sender.smtp_port !== 465 ||
            sender.smtp_security !== "tls" || params.to.length !== 1 ||
            params.to[0] !== email || params.cc.length || params.bcc.length ||
            params.subject !== message.subject ||
            params.textBody !== message.body ||
            params.attachments.length !== 1 ||
            params.attachments[0].data !== message.attachments[0].data
          ) throw Error("handoff");
          attempted = true;
          return (testSend ?? deps.sendViaProvider)(sender, params);
        },
      });
      const counts = await response.json();
      if (
        !response.ok || counts.dispatched !== expected ||
        counts.total !== expected || counts.errored !== 0
      ) throw Error("dispatch");
    };
    await tick(0);
    await new Promise((r) =>
      setTimeout(r, Date.parse(send_at) - Date.now() + 50)
    );
    await tick(1);
    if (!attempted || String(queue.row.status) !== "sent") throw Error("sent");
    await tick(0);
    return message;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

if (import.meta.main) {
  const report = console.log.bind(console);
  restrictDiagnostics(console);
  try {
    const password = await credential();
    const message = await exercise(password);
    await verifyDelivery(password, message);
    report("PASS Migadu scheduled delivery");
    Deno.exit(0);
  } catch {
    report("FAIL Migadu scheduled delivery (do not retry automatically)");
    Deno.exit(1);
  }
}
