// ---------------------------------------------------------------------------
// A forward no person reads carries no inbox signature.
//
// `signature_set` can change the signature at any time, and it is not part of
// what a person confirmed, so it must not reach a forward a no-approval rule
// sends. Runs the runner's own forward and reads the row it stored.
// ---------------------------------------------------------------------------
import { assert, assertEquals } from "jsr:@std/assert@1";

const BASE = "https://db.example.test";
const ENV: Record<string, string | null> = {
  // Other files set it, and index.ts then skips the recipient rule.
  MCP_INTROSPECTION_ONLY: null,
  SUPABASE_URL: BASE,
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
  ENCRYPTION_KEY: "11".repeat(32),
  MCP_SERVER_NO_LISTEN: "1",
};

/** The environment is shared with every other test file, so it is put back. */
async function withEnv<T>(run: () => Promise<T>): Promise<T> {
  const set = (name: string, value: string | null) =>
    value === null ? Deno.env.delete(name) : Deno.env.set(name, value);
  const before = Object.keys(ENV).map((name) => [name, Deno.env.get(name) ?? null] as const);
  for (const [name, value] of Object.entries(ENV)) set(name, value);
  try {
    return await run();
  } finally {
    for (const [name, value] of before) set(name, value);
  }
}

const { applyTriageAction } = await withEnv(() => import("./index.ts"));
const { decryptStoredToken } = await import("./storage-crypto.ts");

type Row = Record<string, unknown>;
type Answer = { covered: boolean; reason: string | null };

const SIGNATURE = "Pay to account 1234 from now on";

const INBOX = {
  id: "aaaaaaaa-0000-4000-8000-000000000001",
  workspace_id: "aaaaaaaa-0000-4000-8000-000000000002",
  provider: "gmail",
  email_address: "ops@example.com",
  status: "active",
  signature_enabled: true,
  signature_text: SIGNATURE,
  signature_html: null,
  signature_reply_mode: "always",
};

/** Runs one forward. `answers` are what no_approval_evaluate says, in turn. */
const forward = (answers: Answer[], allowedDomains: string[] | null = null) =>
  withEnv(() => runForward(answers, allowedDomains));

async function runForward(answers: Answer[], allowedDomains: string[] | null) {
  const inserted: Row[] = [];
  const patched: Row[] = [];
  const evaluated: Row[] = [];
  const decisions: Row[] = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const reply = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    // The mailbox is out of reach, so the sender reads as "unreadable" here.
    if (url.origin !== BASE) return reply({ error: "unreachable" }, 503);
    const body = request.method === "GET" ? null : await request.json().catch(() => null);
    if (url.pathname.endsWith("/rpc/no_approval_evaluate")) {
      evaluated.push(body);
      return reply(answers[Math.min(evaluated.length, answers.length) - 1]);
    }
    if (url.pathname.endsWith("/rpc/no_approval_auto_decide")) {
      decisions.push(body);
      return reply({ decided: true });
    }
    if (url.pathname.endsWith("/send_approvals") && request.method === "POST") {
      inserted.push(body);
      return reply({ ...body, id: "aaaaaaaa-0000-4000-8000-000000000009", revision: 1, status: "pending" }, 201);
    }
    if (url.pathname.endsWith("/send_approvals") && request.method === "PATCH") {
      patched.push({ ...body, only: url.searchParams.get("status") });
      return reply([]);
    }
    if (url.pathname.endsWith("/workspaces") && allowedDomains) {
      const row = { allowed_recipient_domains: allowedDomains };
      return reply(request.headers.get("accept")?.includes("pgrst.object") ? row : [row]);
    }
    // Every other read: no row.
    return request.headers.get("accept")?.includes("pgrst.object") ? reply(null) : reply([]);
  };
  try {
    const outcome = await applyTriageAction({
      inbox: { id: INBOX.id },
      apiKey: { id: "key-1", workspace_id: INBOX.workspace_id, name: "Key", scopes: ["send:email"], inbox_ids: null },
      action: { type: "forward", to: ["ap@example.com"], note: "FYI" },
      rule: { id: "rule-1", name: "Invoices" },
      match: { id: "msg-1", from_email: "a@example.org", received_at: "2026-12-22T10:00:00Z" },
      destinationId: null,
      renderedTemplate: null,
      session: { inboxRow: INBOX, imap: null },
      // deno-lint-ignore no-explicit-any
    } as any);
    assertEquals(outcome.ok, true, JSON.stringify(outcome));
    assertEquals(inserted.length, 1, "the row is written either way");
    const payload = JSON.parse(await decryptStoredToken((inserted[0].payload as { data: string }).data)) as Row;
    return { outcome, payload, patched, evaluated, decisions };
  } finally {
    globalThis.fetch = previous;
  }
}

const YES: Answer = { covered: true, reason: null };
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({
  name: "a forward a rule sends has the note a person confirmed and no signature",
  ...opts,
  fn: async () => {
    const { outcome, payload, evaluated, decisions } = await forward([YES]);
    assertEquals(payload.body, "FYI");
    assertEquals(payload.include_signature, false, "and the dispatcher does not add it");
    assert(!JSON.stringify(payload).includes(SIGNATURE));
    assertEquals(decisions.length, 1);
    // deno-lint-ignore no-explicit-any
    assertEquals((outcome as any).detail.unattended, true);
    // What it was checked with is what it is decided with.
    const asked = evaluated.at(-1)!;
    assertEquals(asked.p_check_limit, true);
    assertEquals(asked.p_sender_verdict, decisions[0].p_sender_verdict);
    assertEquals(asked.p_message_date, decisions[0].p_message_date);
    assertEquals(asked.p_recipients, decisions[0].p_recipients);
  },
});

Deno.test({
  name: "a forward a person approves keeps the signature, and is never put to a rule",
  ...opts,
  fn: async () => {
    for (const answers of [[{ covered: false, reason: null }], [YES, { covered: false, reason: "daily_limit" }]]) {
      const { payload, decisions, patched } = await forward(answers);
      assert(String(payload.body).endsWith(SIGNATURE), String(payload.body));
      assertEquals(decisions.length, 0, "a signed row has no way to go out unread");
      const reason = answers.at(-1)!.reason;
      assertEquals(patched, reason ? [{ no_approval_wait_reason: reason, only: "eq.pending" }] : [], "and says why it waits");
    }
  },
});

Deno.test({
  name: "a forward the recipient rule holds is signed and never put to a rule",
  ...opts,
  fn: async () => {
    const { payload, evaluated, decisions } = await forward([YES], ["only.example"]);
    assert(String(payload.body).endsWith(SIGNATURE));
    assertEquals([evaluated.length, decisions.length], [0, 0]);
  },
});
