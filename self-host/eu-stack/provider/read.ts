// One-shot exercise of the web client's executor path. The synthetic inbox
// exists only in this process. No API listener, database or filesystem writes.
import type {
  ApiKeyRow,
  InboxRow,
} from "../../../supabase/functions/mcp-server/index.ts";
import { firstPartyContext } from "../../../supabase/functions/mcp-server/first-party.ts";
import {
  imapSelectCommand,
  runWithImapReadOnly,
} from "../../../supabase/functions/mcp-server/imap-read-only.ts";
import { encryptForStorage } from "../../../supabase/functions/mcp-server/storage-crypto.ts";

const host = "imap.migadu.com";
const email = "staging-b@mcpemails.com";
const from = "legal@meridian-legal.example";
const subject = "Renewal contract for signature, countersign by 30 September";
const filename = "scope-note.txt";
// SHA-256 of SCOPE_TXT in scripts/seed-reviewer-mailbox.py.
const expected =
  "86e699f9d6a78d637afe5ba51f2c6217b4e76f632be219280032976bc3036b3e";

export async function verify(password: string) {
  if (!password || password.length > 512 || /[\r\n\0]/.test(password)) {
    throw Error("credential");
  }
  Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
  Deno.env.set("MCP_EU_CORE", "1");
  Deno.env.set("SUPABASE_URL", "https://unused.invalid");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "unused");
  Deno.env.set(
    "ENCRYPTION_KEY",
    crypto.randomUUID().replaceAll("-", "") +
      crypto.randomUUID().replaceAll("-", ""),
  );
  const { dispatchExecutor, serviceRoleClient } = await import(
    "../../../supabase/functions/mcp-server/index.ts"
  );
  await serviceRoleClient.auth.stopAutoRefresh();
  const { policy } = await import(
    "../../../supabase/functions/mcp-server/staging-region.ts"
  );
  if (!policy.restricted || policy.staging || !policy.allowed) {
    throw Error("policy");
  }

  const workspace_id = crypto.randomUUID();
  const inbox_id = crypto.randomUUID();
  const inbox: InboxRow = {
    id: inbox_id,
    workspace_id,
    provider: "imap",
    email_address: email,
    display_name: null,
    imap_host: host,
    imap_port: 993,
    imap_tls: true,
    imap_security: "tls",
    imap_username: null,
    imap_password: await encryptForStorage(password),
    status: "active",
    smtp_host: null,
    smtp_port: null,
    smtp_security: null,
    smtp_tls: false,
    oauth_access_token: null,
    oauth_refresh_token: null,
    oauth_token_expires_at: null,
    signature_enabled: false,
    signature_html: null,
    signature_text: null,
    signature_source: null,
    signature_updated_at: null,
    signature_reply_mode: "never",
    send_approval_required: true,
  };
  const key: ApiKeyRow = {
    id: crypto.randomUUID(),
    workspace_id,
    inbox_ids: [inbox_id],
    send_inbox_ids: [],
    scopes: ["read:email", "search:email"],
    name: "Synthetic read",
    key_prefix: "",
    key_hash: "",
    created_at: new Date().toISOString(),
    last_used_at: null,
    deleted_at: null,
    expires_at: null,
  };
  async function call(
    tool: "email_search" | "email_read" | "email_attachment",
    args: Record<string, string | number>,
  ) {
    const outcome = await dispatchExecutor(tool, { inbox_id, ...args }, key);
    if (outcome?.logStatus !== "success") throw Error(tool);
    const result = outcome.result as {
      structuredContent?: Record<string, unknown>;
    };
    if (!result.structuredContent) throw Error(tool);
    return result.structuredContent;
  }

  await firstPartyContext.run({
    inboxRow: (id, workspace) =>
      id === inbox_id && workspace === workspace_id ? inbox : null,
    imapConnect: (cfg, dial) => {
      if (
        cfg.host !== host || cfg.email !== email || cfg.port !== 993 ||
        cfg.security !== "tls" ||
        cfg.password !== password || imapSelectCommand() !== "EXAMINE"
      ) throw Error("connection");
      return dial();
    },
  }, () =>
    runWithImapReadOnly(true, async () => {
      const { messages, has_more } = await call("email_search", {
        subject,
        limit: 2,
      });
      if (
        !Array.isArray(messages) || messages.length !== 1 || has_more ||
        messages[0]?.subject !== subject ||
        messages[0]?.from?.email !== from || !messages[0]?.id
      ) throw Error("search");
      const message_id = messages[0].id;
      const mail = await call("email_read", { message_id });
      if (
        mail.subject !== subject ||
        (mail.from as { email?: string })?.email !== from ||
        typeof mail.body_text !== "string" ||
        !mail.body_text.includes("Attached are the renewal schedule") ||
        !Array.isArray(mail.attachments) || mail.attachments.length !== 2 ||
        mail.attachments[1]?.filename !== filename
      ) throw Error("message");
      const file = await call("email_attachment", { message_id, filename });
      if (
        file.filename !== filename || file.mime_type !== "text/plain" ||
        typeof file.data !== "string" ||
        file.data.length > 1024
      ) throw Error("attachment");
      const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      if (
        Array.from(
          new Uint8Array(digest),
          (v) => v.toString(16).padStart(2, "0"),
        ).join("") !== expected
      ) throw Error("digest");
    }));
}

if (import.meta.main) {
  const report = console.log.bind(console);
  try {
    if (Deno.args.length) throw Error();
    await verify(await new Response(Deno.stdin.readable).text());
    report("PASS Migadu application search, read and attachment digest");
    Deno.exit(0);
  } catch {
    report("FAIL Migadu application read checks");
    Deno.exit(1);
  }
}
