// ---------------------------------------------------------------------------
// The scheduled-send dispatcher resolves every row inside its OWN tenant, and
// an approval dispatches exactly once.
//
// ── THE HOLE (F-04-01, closed 2026-10-16) ──────────────────────────────────
// Until migration 20261016160400 any signed-in user could INSERT a
// scheduled_sends row over PostgREST, checked only on workspace_id. The
// dispatcher, running as service role over every tenant:
//   * loaded the inbox by `id` alone, so a row in the attacker's own workspace
//     could name a victim's inbox and be sent from it;
//   * sent plaintext payloads as they came;
//   * for a `{ approval_id }` marker, loaded the approval by id + 'approved'
//     alone (any tenant, any inbox) and re-ran it, and nothing stopped a
//     second, third, ... row from re-running the same approval.
//
// The grants are fixed in SQL (supabase/tests/scheduled_sends_writers.sql).
// These tests pin the dispatcher half, so a row that somehow still gets in
// (a future writer bug, a service-role script) cannot be turned into a send:
//   * the inbox, the approval and the originating key are all looked up with
//     the row's workspace_id (and the approval with its inbox_id);
//   * a plaintext payload is accepted only as an approval marker, or as a
//     legacy row older than payload encryption;
//   * an approval is bound to the one row that dispatches it
//     (send_approvals.dispatch_scheduled_send_id), so a replay is refused while
//     a retry of the SAME row after a provable non-send still goes through.
//
// The provider send and the approved-operation re-run are injected (`deps`),
// so the legitimate paths are asserted all the way to `status: 'sent'` without
// a socket.
//
// Run: cd supabase/functions/mcp-server &&
//      DENO_NO_PACKAGE_JSON=1 deno test --node-modules-dir=none --allow-env \
//        --allow-read --allow-run=git scheduled-send-tenancy.test.ts
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { isRetryableEnvelopeRefusal, SmtpNotSentError } from "./smtp-client.ts";

const KEY_HEX = "0123456789abcdef".repeat(4);
Deno.env.set("ENCRYPTION_KEY", KEY_HEX);
Deno.env.set("MCP_INTROSPECTION_ONLY", "1");
Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
const { handleScheduledDispatch, DEFAULT_SCHEDULED_DISPATCH_DEPS, holdScheduledSendForRecipientRule } = await import("./index.ts");

const WS_VICTIM = "11111111-1111-4111-8111-111111111111";
const WS_ATTACKER = "22222222-2222-4222-8222-222222222222";
const INBOX_VICTIM = "33333333-3333-4333-8333-333333333333";
const INBOX_VICTIM_2 = "33333333-3333-4333-8333-333333333334";
const INBOX_ATTACKER = "44444444-4444-4444-8444-444444444444";
const APPROVAL = "55555555-5555-4555-8555-555555555555";
const KEY_VICTIM = "66666666-6666-4666-8666-666666666666";
const KEY_ATTACKER = "66666666-6666-4666-8666-666666666667";
const SEND_A = "77777777-7777-4777-8777-77777777777a";
const SEND_B = "77777777-7777-4777-8777-77777777777b";

type Row = Record<string, unknown>;

interface RecordedQuery {
  table: string;
  op: "select" | "update";
  projection: string | null;
  patch: Row | null;
  eq: Array<[string, unknown]>;
  is: Array<[string, unknown]>;
}

/**
 * A PostgREST-shaped client over in-memory tables. Filters are really applied,
 * updates really mutate (so a conditional claim really is conditional), and
 * `select("*")` returns the whole row while a column list projects it.
 */
/**
 * credential_inbox_scope (inbox visibility, migration 20261111190000): nothing
 * in these fixtures is anyone's hidden private inbox, so every key is
 * unrestricted. scheduled-send-tenancy.test.ts covers the refusals.
 */
function visibilityRpc(name: string, args: Record<string, unknown>) {
  return Promise.resolve(
    name === "credential_inbox_scope"
      ? { data: { restricted: false, inbox_ids: args.p_inbox_ids ?? null }, error: null }
      : { data: null, error: { message: `unexpected rpc ${name}` } },
  );
}

/** When set, an UPDATE it matches answers an error (and changes nothing). */
let failUpdatesOn: ((table: string, patch: Row | null) => boolean) | null = null;

function recordingClient(tables: Record<string, Row[]>) {
  const queries: RecordedQuery[] = [];
  const from = (table: string) => {
    const q: RecordedQuery = { table, op: "select", projection: null, patch: null, eq: [], is: [] };
    const lt: Array<[string, unknown]> = [];
    const lte: Array<[string, unknown]> = [];
    queries.push(q);
    const matched = () =>
      (tables[table] ?? []).filter((row) =>
        q.eq.every(([c, v]) => row[c] === v) &&
        q.is.every(([c, v]) => (row[c] ?? null) === v) &&
        lt.every(([c, v]) => String(row[c]) < String(v)) &&
        lte.every(([c, v]) => String(row[c]) <= String(v))
      );
    const project = (row: Row): Row => {
      if (!q.projection || q.projection.trim() === "*") return { ...row };
      const out: Row = {};
      for (const c of q.projection.split(",").map((s) => s.trim())) if (c in row) out[c] = row[c];
      return out;
    };
    let settled: { data: Row[]; error: null } | null = null;
    const settle = () => {
      if (settled) return settled;
      if (q.op === "update" && failUpdatesOn?.(table, q.patch)) {
        // deno-lint-ignore no-explicit-any
        settled = { data: [], error: { message: "update failed" } } as any;
        return settled!;
      }
      const rows = matched();
      if (q.op === "update" && q.patch) for (const row of rows) Object.assign(row, q.patch);
      settled = { data: rows.map(project), error: null };
      return settled;
    };
    const builder = {
      select(p: string) { q.projection = p; return builder; },
      update(patch: Row) { q.op = "update"; q.patch = patch; return builder; },
      eq(c: string, v: unknown) {
        if (v === null || typeof v === "boolean") throw new Error(`.eq("${c}", ${v}) needs .is()`);
        q.eq.push([c, v]);
        return builder;
      },
      is(c: string, v: unknown) { q.is.push([c, v]); return builder; },
      lt(c: string, v: unknown) { lt.push([c, v]); return builder; },
      lte(c: string, v: unknown) { lte.push([c, v]); return builder; },
      or() { return builder; },
      order() { return builder; },
      limit() { return builder; },
      single() {
        const { data } = settle();
        if (data.length !== 1) return Promise.resolve({ data: null, error: { message: "no rows" } });
        return Promise.resolve({ data: data[0], error: null });
      },
      maybeSingle() {
        const { data } = settle();
        return Promise.resolve({ data: data[0] ?? null, error: null });
      },
      // deno-lint-ignore no-explicit-any
      then(resolve: (v: any) => unknown, reject?: (r: unknown) => unknown) {
        return Promise.resolve(settle()).then(resolve, reject);
      },
    };
    return builder;
  };
  return { client: { from, rpc: visibilityRpc }, queries, tables };
}

/** AES-256-GCM, IV(12) || ciphertext || tag, base64url — the stored-token layout. */
async function encrypt(plaintext: string): Promise<string> {
  const keyBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) keyBytes[i] = parseInt(KEY_HEX.substring(i * 2, i * 2 + 2), 16);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, new TextEncoder().encode(plaintext)),
  );
  const all = new Uint8Array(iv.length + ct.length);
  all.set(iv);
  all.set(ct, iv.length);
  return btoa(String.fromCharCode(...all)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const MESSAGE = { to: ["friend@example.com"], subject: "Hello", body: "Scheduled body" };

function inbox(id: string, workspace_id: string): Row {
  return {
    id,
    workspace_id,
    status: "active",
    deleted_at: null,
    provider: "imap",
    email_address: `${id.slice(0, 4)}@example.com`,
    // No company signature lookup against the offline PostgREST endpoint.
    signature_enabled: false,
    signature_html: null,
    signature_text: null,
  };
}

function apiKey(id: string, workspace_id: string): Row {
  return {
    id,
    workspace_id,
    created_by: null,
    name: "key",
    key_prefix: "mcpe_x",
    key_hash: "h",
    scopes: ["send:email"],
    inbox_ids: null,
    expires_at: null,
    last_used_at: null,
    deleted_at: null,
    created_at: "2026-10-01T00:00:00.000Z",
  };
}

async function approvalRow(overrides: Row = {}): Promise<Row> {
  return {
    id: APPROVAL,
    workspace_id: WS_VICTIM,
    inbox_id: INBOX_VICTIM,
    api_key_id: KEY_VICTIM,
    operation: "email_send",
    payload: { v: 1, data: await encrypt(JSON.stringify({ ...MESSAGE, subject: "Approved" })) },
    payload_encrypted: true,
    status: "approved",
    expires_at: null,
    decided_at: new Date(Date.now() - 120_000).toISOString(),
    dispatch_scheduled_send_id: null,
    ...overrides,
  };
}

/** Due a minute ago: inside the defer window, so a provable non-send is retried. */
const DUE = () => new Date(Date.now() - 60_000).toISOString();

function marker(id: string, overrides: Row = {}): Row {
  return {
    id,
    workspace_id: WS_VICTIM,
    inbox_id: INBOX_VICTIM,
    payload: { approval_id: APPROVAL },
    payload_encrypted: false,
    status: "pending",
    send_at: DUE(),
    created_at: new Date().toISOString(),
    sent_at: null,
    error_detail: null,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

async function encryptedSend(id: string, overrides: Row = {}): Promise<Row> {
  return {
    id,
    workspace_id: WS_VICTIM,
    inbox_id: INBOX_VICTIM,
    payload: { v: 1, data: await encrypt(JSON.stringify(MESSAGE)) },
    payload_encrypted: true,
    status: "pending",
    send_at: DUE(),
    created_at: new Date().toISOString(),
    sent_at: null,
    error_detail: null,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

interface Calls {
  approved: Array<{ operation: string; original: Row; key: Row }>;
  completed: Array<[string, string, string | null]>;
  sent: Array<{ inbox: Row; params: Row }>;
  /** Each outbound brake check: whether the dispatcher said it was already counted. */
  brake: Array<{ alreadyCounted: boolean }>;
}

function harness(
  tables: Record<string, Row[]>,
  behaviour: {
    approved?: () => { logStatus: "success" | "error"; logErrorCode: string | null };
    send?: () => void;
    /** Stand in the outbound brake (always "allow"); left out, deps has none. */
    brake?: boolean | "hold";
    /** Inbox visibility: may the scheduling user still reach the inbox? Left out, deps has none. */
    reach?: (workspaceId: string, userId: string | null, inboxId: string) => boolean;
    /** Inbox visibility: the approval key narrowed to its creator's inboxes. Left out, deps has none. */
    narrow?: (key: Row) => Row;
    /** The workspace recipient rule (recipient-domain-rule.ts). Left out, deps has none. */
    rule?: { ok: true; domains: string[] | null } | { ok: false };
    /** Does the approver stand for the rule (owner/admin)? Left out, deps has none. */
    approverAdmin?: boolean;
    /** Stand in the rule forward's ledger claim and lookup. */
    prepareRuleForward?: (id: string, stored: Row) => Promise<unknown>;
    /** The tick budget (dispatch-budget.ts). Left out, the production limits. */
    tickLimits?: { handoffs: number; rows: number; wallMs: number };
  } = {},
) {
  const rec = recordingClient(tables);
  const calls: Calls = { approved: [], completed: [], sent: [], brake: [] };
  const deps = {
    runApprovedOperation(operation: string, original: Row, key: Row) {
      calls.approved.push({ operation, original, key });
      return Promise.resolve(behaviour.approved?.() ?? { logStatus: "success" as const, logErrorCode: null });
    },
    completeApprovedIdempotency(id: string, s: string, c: string | null) {
      calls.completed.push([id, s, c]);
      return Promise.resolve();
    },
    sendViaProvider(inboxRow: Row, params: Row) {
      calls.sent.push({ inbox: inboxRow, params });
      behaviour.send?.();
      return Promise.resolve({ message_id: "<m@x>", sent_at: new Date().toISOString() });
    },
    ...(behaviour.prepareRuleForward ? { prepareRuleForward: behaviour.prepareRuleForward } : {}),
    ...(behaviour.tickLimits ? { tickLimits: behaviour.tickLimits } : {}),
    ...(behaviour.brake
      ? {
        outboundBrake(_ws: string, _inbox: Row, _params: Row, _approved: boolean, alreadyCounted: boolean) {
          calls.brake.push({ alreadyCounted });
          return Promise.resolve({ kind: behaviour.brake === "hold" ? "hold" : "allow" });
        },
      }
      : {}),
  };
  const reachCalls: Array<[string, string | null, string]> = [];
  const visibilityDeps = {
    ...(behaviour.reach
      ? {
        scheduledByCanReach(_db: unknown, ws: string, user: string | null, inboxId: string) {
          reachCalls.push([ws, user, inboxId]);
          return Promise.resolve(behaviour.reach!(ws, user, inboxId));
        },
      }
      : {}),
    ...(behaviour.narrow ? { narrowKey: (_db: unknown, key: Row) => Promise.resolve(behaviour.narrow!(key)) } : {}),
  };
  const ruleHolds: Array<{ row: Row; payload: Row }> = [];
  const ruleDeps = {
    reviewSchedule(_db: unknown, row: Row, payload: Row) {
      ruleHolds.push({ row, payload });
      return Promise.resolve(row.id);
    },
    ...(behaviour.rule
      ? {
        recipientRule: () => Promise.resolve(behaviour.rule!),
        holdForRecipientRule(_db: unknown, row: Row, payload: Row) {
          ruleHolds.push({ row, payload });
          return Promise.resolve("held-approval-id");
        },
      }
      : {}),
    ...(behaviour.approverAdmin !== undefined
      ? { approverOverridesRule: () => Promise.resolve(behaviour.approverAdmin!) }
      : {}),
  };
  const run = async () => {
    // deno-lint-ignore no-explicit-any
    const res = await handleScheduledDispatch(rec.client as any, { ...deps, ...visibilityDeps, ...ruleDeps } as any);
    return await res.json();
  };
  return { run, calls, reachCalls, ruleHolds, ...rec };
}

function sendRow(tables: Record<string, Row[]>, id: string): Row {
  const row = tables.scheduled_sends.find((r) => r.id === id);
  assert(row, `scheduled_sends row ${id} missing`);
  return row;
}

// ═══════════════════════════════════════════════════════════════════════════
// Cross-tenant rows are refused
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("a row naming another workspace's inbox is failed, never sent", async () => {
  // The attacker's own workspace, the victim's inbox id.
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A, { workspace_id: WS_ATTACKER, inbox_id: INBOX_VICTIM })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM), inbox(INBOX_ATTACKER, WS_ATTACKER)],
  });
  const summary = await h.run();
  assertEquals(summary.dispatched, 0);
  assertEquals(summary.errored, 1);
  assertEquals(h.calls.sent.length, 0);
  const row = sendRow(h.tables, SEND_A);
  assertEquals(row.status, "error");
  assertStringIncludes(String(row.error_detail), "not found");
});

Deno.test("the inbox lookup is scoped to the row's workspace in SQL", async () => {
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  });
  await h.run();
  const [q] = h.queries.filter((x) => x.table === "inboxes");
  assert(q.eq.some(([c, v]) => c === "workspace_id" && v === WS_VICTIM), "inbox query must filter workspace_id");
  assert(q.eq.some(([c, v]) => c === "id" && v === INBOX_VICTIM));
});

Deno.test("a marker naming another workspace's approval is refused and the approval is untouched", async () => {
  const approval = await approvalRow();
  const h = harness({
    scheduled_sends: [marker(SEND_A, { workspace_id: WS_ATTACKER, inbox_id: INBOX_ATTACKER })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM), inbox(INBOX_ATTACKER, WS_ATTACKER)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  });
  const summary = await h.run();
  assertEquals(summary.errored, 1);
  assertEquals(h.calls.approved.length, 0);
  assertEquals(h.calls.sent.length, 0);
  assertStringIncludes(String(sendRow(h.tables, SEND_A).error_detail), "approved request not found");
  // Not claimed by the attacker's row, so the legitimate marker still can.
  assertEquals(approval.dispatch_scheduled_send_id, null);
});

Deno.test("a marker naming an approval for a different inbox of the same workspace is refused", async () => {
  const h = harness({
    scheduled_sends: [marker(SEND_A, { inbox_id: INBOX_VICTIM_2 })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM), inbox(INBOX_VICTIM_2, WS_VICTIM)],
    send_approvals: [await approvalRow()],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  });
  await h.run();
  assertEquals(h.calls.approved.length, 0);
  assertEquals(sendRow(h.tables, SEND_A).status, "error");
});

Deno.test("the approval and key lookups carry the row's workspace (and inbox)", async () => {
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [await approvalRow()],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  });
  await h.run();
  const approvalRead = h.queries.find((x) => x.table === "send_approvals" && x.op === "select");
  assert(approvalRead);
  assert(approvalRead.eq.some(([c, v]) => c === "workspace_id" && v === WS_VICTIM));
  assert(approvalRead.eq.some(([c, v]) => c === "inbox_id" && v === INBOX_VICTIM));
  const keyRead = h.queries.find((x) => x.table === "api_keys");
  assert(keyRead);
  assert(keyRead.eq.some(([c, v]) => c === "workspace_id" && v === WS_VICTIM));
});

Deno.test("an approval whose originating key belongs to another workspace is refused", async () => {
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [await approvalRow({ api_key_id: KEY_ATTACKER })],
    api_keys: [apiKey(KEY_ATTACKER, WS_ATTACKER)],
  });
  await h.run();
  assertEquals(h.calls.approved.length, 0);
  assertStringIncludes(String(sendRow(h.tables, SEND_A).error_detail), "originating API key is unavailable");
});

// ═══════════════════════════════════════════════════════════════════════════
// Plaintext payloads
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("a plaintext message payload newer than payload encryption is refused", async () => {
  const h = harness({
    scheduled_sends: [marker(SEND_A, { payload: MESSAGE })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  });
  const summary = await h.run();
  assertEquals(summary.errored, 1);
  assertEquals(h.calls.sent.length, 0);
  const row = sendRow(h.tables, SEND_A);
  assertEquals(row.status, "error");
  assertStringIncludes(String(row.error_detail), "unencrypted message payload");
});

Deno.test("a marker with extra fields is not a marker, and is refused", async () => {
  // `{ approval_id, to, ... }` must not smuggle content past the marker check.
  const h = harness({
    scheduled_sends: [marker(SEND_A, { payload: { approval_id: APPROVAL, ...MESSAGE } })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [await approvalRow()],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  });
  await h.run();
  assertEquals(h.calls.approved.length, 0);
  assertEquals(h.calls.sent.length, 0);
  assertStringIncludes(String(sendRow(h.tables, SEND_A).error_detail), "unencrypted message payload");
});

Deno.test("the plaintext cutoff sits after the encryption deploy (2026-06-25T00:00Z)", async () => {
  // The encryption commit landed 2026-06-23 13:32 +0200 and deployed after,
  // so plaintext rows written on 06-23/06-24 are legitimate legacy rows.
  const legacy = harness({
    scheduled_sends: [marker(SEND_A, { payload: MESSAGE, created_at: "2026-06-24T23:59:59.000Z" })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  });
  assertEquals((await legacy.run()).dispatched, 1);
  const after = harness({
    scheduled_sends: [marker(SEND_A, { payload: MESSAGE, created_at: "2026-06-25T00:00:00.000Z" })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  });
  assertEquals((await after.run()).errored, 1);
  assertEquals(after.calls.sent.length, 0);
});

Deno.test("a legacy plaintext row from before payload encryption still sends", async () => {
  const h = harness({
    scheduled_sends: [marker(SEND_A, { payload: MESSAGE, created_at: "2026-06-01T00:00:00.000Z" })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  });
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.calls.sent.length, 1);
  assertEquals(sendRow(h.tables, SEND_A).status, "sent");
});

// ═══════════════════════════════════════════════════════════════════════════
// Legitimate sends
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("a legitimate encrypted scheduled send dispatches", async () => {
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  });
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.calls.sent.length, 1);
  assertEquals(h.calls.sent[0].params.to, MESSAGE.to);
  assertEquals(h.calls.sent[0].params.subject, MESSAGE.subject);
  assertEquals(h.calls.sent[0].inbox.id, INBOX_VICTIM);
  const row = sendRow(h.tables, SEND_A);
  assertEquals(row.status, "sent");
  assert(row.sent_at);
});

Deno.test("a legitimate approved send dispatches once and binds the approval to its row", async () => {
  const approval = await approvalRow();
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  });
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.calls.approved.length, 1);
  const [call] = h.calls.approved;
  assertEquals(call.operation, "email_send");
  assertEquals(call.original.subject, "Approved");
  assertEquals(call.key.internalApprovalDispatch, true);
  assertEquals(call.key.id, KEY_VICTIM);
  assertEquals(h.calls.completed, [[APPROVAL, "success", null]]);
  assertEquals(sendRow(h.tables, SEND_A).status, "sent");
  assertEquals(approval.dispatch_scheduled_send_id, SEND_A);
  // The approval itself stays 'approved': the dashboard history is unchanged.
  assertEquals(approval.status, "approved");
});

// ═══════════════════════════════════════════════════════════════════════════
// Replay
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("a second row pointing at an already-dispatched approval is refused", async () => {
  const approval = await approvalRow({ dispatch_scheduled_send_id: SEND_A });
  const h = harness({
    scheduled_sends: [
      marker(SEND_A, { status: "sent" }),
      marker(SEND_B),
    ],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  });
  const summary = await h.run();
  assertEquals(summary.dispatched, 0);
  assertEquals(summary.errored, 1);
  assertEquals(h.calls.approved.length, 0);
  const row = sendRow(h.tables, SEND_B);
  assertEquals(row.status, "error");
  assertStringIncludes(String(row.error_detail), "already dispatched");
  assertEquals(approval.dispatch_scheduled_send_id, SEND_A);
});

Deno.test("two rows racing for one unbound approval send it exactly once", async () => {
  const approval = await approvalRow();
  const h = harness({
    scheduled_sends: [marker(SEND_A), marker(SEND_B)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  });
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(summary.errored, 1);
  assertEquals(h.calls.approved.length, 1);
  assertEquals(approval.dispatch_scheduled_send_id, SEND_A);
  assertEquals(sendRow(h.tables, SEND_A).status, "sent");
  assertStringIncludes(String(sendRow(h.tables, SEND_B).error_detail), "already dispatched");
});

Deno.test("re-running the dispatcher after an approved send does not send it again", async () => {
  const approval = await approvalRow();
  const tables = {
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  };
  const h = harness(tables);
  await h.run();
  // A fresh marker for the same approval appears afterwards.
  tables.scheduled_sends.push(marker(SEND_B));
  await h.run();
  assertEquals(h.calls.approved.length, 1);
  assertEquals(sendRow(tables, SEND_B).status, "error");
});

Deno.test("a database without the binding column holds the approved send instead of destroying it", async () => {
  // The function deployed before migration 20261016160400. It must not
  // dispatch without the replay guard, and it must not fail a send a human
  // approved either: the row goes back to 'pending' and waits for the column,
  // even when it is long past the usual 15-minute defer window.
  const approval = await approvalRow();
  delete approval.dispatch_scheduled_send_id;
  const tables = {
    scheduled_sends: [marker(SEND_A, { send_at: "2026-01-01T00:00:00.000Z" })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  };
  const h = harness(tables);
  const first = await h.run();
  assertEquals(first.deferred, 1);
  assertEquals(first.errored, 0);
  assertEquals(h.calls.approved.length, 0);
  const row = sendRow(tables, SEND_A);
  assertEquals(row.status, "pending");
  assertStringIncludes(String(row.error_detail), "deferred, nothing was sent");
  assertStringIncludes(String(row.error_detail), "20261016160400");

  // The migration lands: the column appears, and the same row now sends once.
  approval.dispatch_scheduled_send_id = null;
  const second = await h.run();
  assertEquals(second.dispatched, 1);
  assertEquals(h.calls.approved.length, 1);
  assertEquals(row.status, "sent");
  assertEquals(approval.dispatch_scheduled_send_id, SEND_A);
});

// ═══════════════════════════════════════════════════════════════════════════
// Transient failure: the SAME row may retry
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("an approved send refused before transmission is deferred, then retried by the same row", async () => {
  const approval = await approvalRow();
  let attempt = 0;
  const tables = {
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  };
  const h = harness(tables, {
    approved: () =>
      ++attempt === 1
        ? { logStatus: "error", logErrorCode: "provider_not_sent" }
        : { logStatus: "success", logErrorCode: null },
  });

  const first = await h.run();
  assertEquals(first.deferred, 1);
  const row = sendRow(tables, SEND_A);
  assertEquals(row.status, "pending");
  assertStringIncludes(String(row.error_detail), "deferred, nothing was sent");
  // Claimed by this row on the first attempt...
  assertEquals(approval.dispatch_scheduled_send_id, SEND_A);

  // ...so the retry passes the single-use gate.
  const second = await h.run();
  assertEquals(second.dispatched, 1);
  assertEquals(h.calls.approved.length, 2);
  assertEquals(row.status, "sent");
});

Deno.test("a scheduled send refused before transmission is deferred, then retried", async () => {
  let attempt = 0;
  const tables = {
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  };
  const h = harness(tables, {
    send: () => {
      if (++attempt === 1) throw new SmtpNotSentError("421 try again later", true);
    },
  });
  const first = await h.run();
  assertEquals(first.deferred, 1);
  assertEquals(sendRow(tables, SEND_A).status, "pending");
  const second = await h.run();
  assertEquals(second.dispatched, 1);
  assertEquals(sendRow(tables, SEND_A).status, "sent");
  assertEquals(h.calls.sent.length, 2);
});

// ═══════════════════════════════════════════════════════════════════════════
// A permanent refusal fails at once, and a retry is not counted twice
// (2026-10-29: 48 scheduled sends refused with 550 at RCPT TO were retried
// once a minute and filled one inbox's 500/day brake without a delivery)
// ═══════════════════════════════════════════════════════════════════════════

const reply = (code: number, text: string) => ({ code, text, lines: [text] });

Deno.test("a 550 account block at RCPT TO fails the row on the first attempt", async () => {
  const blocked = reply(550, "Outgoing mail from sender@example.com blocked");
  assertEquals(isRetryableEnvelopeRefusal(blocked), false);
  const tables = {
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  };
  const h = harness(tables, {
    brake: true,
    send: () => {
      throw new SmtpNotSentError(`SMTP RCPT TO <a@example.com> rejected: 550 ${blocked.text}`, false);
    },
  });
  const first = await h.run();
  assertEquals(first.errored, 1);
  assertEquals(first.deferred, 0);
  assertEquals(sendRow(tables, SEND_A).status, "error");
  const second = await h.run();
  assertEquals(second.total, 0);
  assertEquals(h.calls.sent.length, 1, "never tried again");
  assertEquals(h.calls.brake.length, 1);
});

Deno.test("a deferred retry is checked by the brake but counted only once", async () => {
  let attempt = 0;
  const tables = {
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  };
  const h = harness(tables, {
    brake: true,
    send: () => {
      if (++attempt <= 2) throw new SmtpNotSentError("SMTP RCPT TO <a@example.com> rejected: 451 4.7.1 try later", true);
    },
  });
  assertEquals((await h.run()).deferred, 1);
  assertStringIncludes(String(sendRow(tables, SEND_A).error_detail), "deferred, nothing was sent");
  assertEquals((await h.run()).deferred, 1);
  assertEquals((await h.run()).dispatched, 1);
  assertEquals(sendRow(tables, SEND_A).status, "sent");
  assertEquals(h.calls.brake.map((b) => b.alreadyCounted), [false, true, true]);
});

Deno.test("a row deferred by the brake itself is still counted when it finally sends", async () => {
  // A ScheduledDispatchHeld deferral happens before the brake counts, so the
  // row must not inherit the "already counted" mark from it.
  const tables = {
    scheduled_sends: [await encryptedSend(SEND_A, { error_detail: "deferred, nothing was sent: held by a send limit" })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  };
  const h = harness(tables, { brake: true });
  assertEquals((await h.run()).dispatched, 1);
  assertEquals(h.calls.brake.map((b) => b.alreadyCounted), [false]);
});

// ═══════════════════════════════════════════════════════════════════════════
// Inbox visibility (migration 20261111190000)
// ═══════════════════════════════════════════════════════════════════════════

const MEMBER = "88888888-8888-4888-8888-888888888888";

Deno.test("visibility: a send whose creator can no longer see the inbox fails, never sent", async () => {
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A, { created_by: MEMBER })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  }, { reach: () => false });
  const summary = await h.run();
  assertEquals(summary.dispatched, 0);
  assertEquals(summary.errored, 1);
  assertEquals(h.calls.sent.length, 0);
  assertEquals(h.reachCalls, [[WS_VICTIM, MEMBER, INBOX_VICTIM]]);
  const row = sendRow(h.tables, SEND_A);
  assertEquals(row.status, "error");
  assertStringIncludes(String(row.error_detail), "can no longer use this mailbox");
});

Deno.test("visibility: a send whose creator still sees the inbox goes out; a legacy row asks as null", async () => {
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  }, { reach: () => true });
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.calls.sent.length, 1);
  assertEquals(h.reachCalls, [[WS_VICTIM, null, INBOX_VICTIM]]);
});

Deno.test("visibility: the dispatcher selects created_by off scheduled_sends", async () => {
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  }, { reach: () => true });
  await h.run();
  // The pending-row fetch, not the stale-'sending' reclaim read before it.
  const q = h.queries.find((x) =>
    x.table === "scheduled_sends" && x.op === "select" && x.eq.some(([c, v]) => c === "status" && v === "pending")
  );
  assert(q, "scheduled_sends select missing");
  assertStringIncludes(String(q.projection), "created_by");
});

Deno.test("visibility: an approved schedule whose key was narrowed away from the inbox is refused", async () => {
  const approval = await approvalRow({ operation: "schedule_create" });
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  }, { narrow: (key) => ({ ...key, inbox_ids: ["00000000-0000-0000-0000-000000000000"] }) });
  const summary = await h.run();
  assertEquals(summary.dispatched, 0);
  assertEquals(h.calls.sent.length, 0);
  assertStringIncludes(String(sendRow(h.tables, SEND_A).error_detail), "no longer has access");
});

Deno.test("visibility: an approved operation re-runs with the narrowed key", async () => {
  const approval = await approvalRow();
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  }, { narrow: (key) => ({ ...key, inbox_ids: [INBOX_VICTIM_2] }) });
  await h.run();
  assertEquals(h.calls.approved.length, 1);
  assertEquals(h.calls.approved[0].key.inbox_ids, [INBOX_VICTIM_2]);
});

// ═══════════════════════════════════════════════════════════════════════════
// The workspace recipient rule at send time (recipient-domain-rule.ts,
// migration 20261111190100)
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("recipient rule: a due send to someone outside the allowed domains is held, never sent", async () => {
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  }, { rule: { ok: true, domains: ["corp.example"] }, brake: true });
  const summary = await h.run();
  assertEquals(summary.dispatched, 0);
  assertEquals(summary.held, 1);
  assertEquals(h.calls.sent.length, 0);
  assertEquals(h.calls.brake.length, 0, "held before the brake counts it");
  assertEquals(h.ruleHolds.length, 1);
  assertEquals(h.ruleHolds[0].payload.to, MESSAGE.to);
  assertEquals(h.ruleHolds[0].row.id, SEND_A);
  const row = sendRow(h.tables, SEND_A);
  assertEquals(row.status, "cancelled");
  assertStringIncludes(String(row.error_detail), "Held for approval");
  assertStringIncludes(String(row.error_detail), "owner or admin");
});

Deno.test("recipient rule: a due send inside the allowed domains goes out", async () => {
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  }, { rule: { ok: true, domains: ["example.com"] } });
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.calls.sent.length, 1);
  assertEquals(h.ruleHolds.length, 0);
});

Deno.test("recipient rule: Cc and Bcc count; a subdomain is not the domain", async () => {
  const withBcc = { ...MESSAGE, cc: ["a@example.com"], bcc: ["leak@sub.example.com"] };
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A, { payload: { v: 1, data: await encrypt(JSON.stringify(withBcc)) } })],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  }, { rule: { ok: true, domains: ["example.com"] } });
  const summary = await h.run();
  assertEquals(summary.held, 1);
  assertEquals(h.calls.sent.length, 0);
});

Deno.test("recipient rule: no rule set, every recipient goes", async () => {
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  }, { rule: { ok: true, domains: null } });
  assertEquals((await h.run()).dispatched, 1);
});

Deno.test("recipient rule: an unreadable rule defers the send (pending, nothing sent)", async () => {
  const h = harness({
    scheduled_sends: [await encryptedSend(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
  }, { rule: { ok: false } });
  const summary = await h.run();
  assertEquals(summary.dispatched, 0);
  assertEquals(summary.deferred, 1);
  assertEquals(h.calls.sent.length, 0);
  const row = sendRow(h.tables, SEND_A);
  assertEquals(row.status, "pending");
  assertStringIncludes(String(row.error_detail), "allowed recipient domains could not be read");
});

Deno.test("recipient rule: an approved schedule is a human's decision and is not held again", async () => {
  const approval = await approvalRow({ operation: "schedule_create" });
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  }, { rule: { ok: true, domains: ["corp.example"] } });
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.ruleHolds.length, 0);
});

Deno.test("recipient rule: an approved KEYLESS rule hold sends as the person who scheduled it", async () => {
  const approval = await approvalRow({
    operation: "schedule_create",
    api_key_id: null,
    hold_reason: "recipient_rule",
    requested_by: MEMBER,
  });
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
  }, { reach: () => true, rule: { ok: true, domains: ["corp.example"] } });
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.calls.sent.length, 1);
  assertEquals(h.calls.sent[0].params.subject, "Approved");
  // The marker itself is not asked (it has no created_by); the approval's requester is.
  assertEquals(h.reachCalls, [[WS_VICTIM, MEMBER, INBOX_VICTIM]]);
  assertEquals(h.calls.completed, [[APPROVAL, "success", null]]);
});

Deno.test("recipient rule: a keyless rule hold whose requester lost the inbox is refused", async () => {
  const approval = await approvalRow({
    operation: "schedule_create",
    api_key_id: null,
    hold_reason: "recipient_rule",
    requested_by: MEMBER,
  });
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
  }, { reach: () => false });
  const summary = await h.run();
  assertEquals(summary.dispatched, 0);
  assertEquals(h.calls.sent.length, 0);
  assertStringIncludes(String(sendRow(h.tables, SEND_A).error_detail), "can no longer use this mailbox");
});

Deno.test("recipient rule: only a schedule_create rule hold may be keyless", async () => {
  for (const overrides of [
    { operation: "email_send", api_key_id: null, hold_reason: "recipient_rule" },
    { operation: "schedule_create", api_key_id: null, hold_reason: null },
  ]) {
    const h = harness({
      scheduled_sends: [marker(SEND_A)],
      inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
      send_approvals: [await approvalRow(overrides)],
    }, { reach: () => true });
    const summary = await h.run();
    assertEquals(summary.dispatched, 0, JSON.stringify(overrides));
    assertEquals(h.calls.sent.length + h.calls.approved.length, 0);
    assertStringIncludes(String(sendRow(h.tables, SEND_A).error_detail), "approved request not found");
  }
});

Deno.test("recipient rule: production deps read the rule and write the hold", () => {
  assert(typeof DEFAULT_SCHEDULED_DISPATCH_DEPS.recipientRule === "function");
  assert(typeof DEFAULT_SCHEDULED_DISPATCH_DEPS.holdForRecipientRule === "function");
});

// ── Approvals the recipient rule must ask again ─────────────────────────────

Deno.test("recipient rule: an approval by someone who is not owner/admin is re-run with the rule asked again", async () => {
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [await approvalRow({ decided_by: MEMBER })],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  }, { approverAdmin: false, approved: () => ({ logStatus: "error", logErrorCode: "recipient_rule_rehold" }) });
  const summary = await h.run();
  assertEquals(h.calls.approved.length, 1);
  assertEquals(h.calls.approved[0].key.approvalRuleRecheck, true);
  assertEquals(h.calls.approved[0].key.internalApprovalDispatch, true);
  assertEquals(summary.dispatched, 0);
  assertEquals(summary.held, 1);
  // Back on the hold as a recipient-rule hold (owner/admin decide), unbound.
  const approval = h.tables.send_approvals[0];
  assertEquals(approval.status, "pending");
  assertEquals(approval.hold_reason, "recipient_rule");
  assertEquals(approval.decided_by, null);
  assertEquals(approval.dispatch_scheduled_send_id, null);
  assertEquals(h.calls.completed, [], "the idempotency record stays pending");
  const row = sendRow(h.tables, SEND_A);
  assertEquals(row.status, "cancelled");
  assertStringIncludes(String(row.error_detail), "owner or admin");
});

Deno.test("recipient rule: an owner's or admin's approval stands for the rule (no re-check)", async () => {
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [await approvalRow({ decided_by: MEMBER })],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  }, { approverAdmin: true });
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.calls.approved[0].key.approvalRuleRecheck, undefined);
});

Deno.test("recipient rule: an approved schedule by a non-admin with recipients outside goes back on the SAME hold", async () => {
  const h = harness({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [await approvalRow({ operation: "schedule_create", decided_by: MEMBER })],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  }, { approverAdmin: false, rule: { ok: true, domains: ["corp.example"] } });
  const summary = await h.run();
  assertEquals(summary.held, 1);
  assertEquals(h.calls.sent.length, 0);
  assertEquals(h.ruleHolds.length, 0, "no second approval");
  assertEquals(h.tables.send_approvals[0].status, "pending");
  assertEquals(h.tables.send_approvals[0].hold_reason, "recipient_rule");
});

Deno.test("recipient rule: a hold whose row cannot be closed is retried, and the hold is idempotent on the row", async () => {
  // Only the close (status 'cancelled') fails: the claim and the hold work.
  failUpdatesOn = (table, patch) => table === "scheduled_sends" && patch?.status === "cancelled";
  try {
    const h = harness({
      scheduled_sends: [await encryptedSend(SEND_A)],
      inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    }, { rule: { ok: true, domains: ["corp.example"] } });
    const summary = await h.run();
    assertEquals(h.calls.sent.length, 0);
    assertEquals(summary.dispatched, 0);
    assertEquals(h.ruleHolds.length, 1, "the hold was written");
    assertEquals(summary.held + summary.deferred >= 1, true);
    assert(sendRow(h.tables, SEND_A).status !== "cancelled" && sendRow(h.tables, SEND_A).status !== "sent", "left for the next tick, never sent");
  } finally {
    failUpdatesOn = null;
  }
  // The production hold writes one approval per scheduled row: a second call
  // finds the first instead of inserting again.
  const rows: Row[] = [];
  const db = {
    from(_t: string) {
      let id: unknown = null;
      let insert: Row | null = null;
      const b = {
        select() { return b; },
        eq(c: string, v: unknown) { if (c === "id") id = v; return b; },
        insert(r: Row) { insert = r; return b; },
        maybeSingle() {
          if (insert) { rows.push(insert); return Promise.resolve({ data: { id: insert.id }, error: null }); }
          const hit = rows.find((r) => r.id === id);
          return Promise.resolve({ data: hit ? { id: hit.id } : null, error: null });
        },
      };
      return b;
    },
  };
  const row = { id: SEND_A, workspace_id: WS_VICTIM, inbox_id: INBOX_VICTIM, send_at: DUE(), created_by: MEMBER };
  // deno-lint-ignore no-explicit-any
  const first = await holdScheduledSendForRecipientRule(db as any, row, { ...MESSAGE });
  // deno-lint-ignore no-explicit-any
  const second = await holdScheduledSendForRecipientRule(db as any, row, { ...MESSAGE });
  assertEquals(first, second);
  assertEquals(rows.length, 1);
  assertEquals(DEFAULT_SCHEDULED_DISPATCH_DEPS.approverOverridesRule !== undefined, true);
});

// ═══════════════════════════════════════════════════════════════════════════
// An approved rule forward: late, moved, retried
// ═══════════════════════════════════════════════════════════════════════════

const RULE_LINK = { operation: "email_forward", triage_rule_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", triage_rule_name: "Invoices" };

async function ruleForwardTables(overrides: Row = {}) {
  const payload = {
    inbox_id: INBOX_VICTIM,
    message_id: "INBOX:7",
    to: ["ap@example.com"],
    original_ref: { rfc_message_id: "abc@example.com", from: "b@example.com", subject: "Invoice" },
  };
  return {
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [await approvalRow({
      ...RULE_LINK,
      payload: { v: 1, data: await encrypt(JSON.stringify(payload)) },
      ...overrides,
    })],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  };
}

/** The real shape of a "ready" answer, recording what was settled. */
function ready(settled: Array<[string, string | null]>, id = "Archive:3") {
  return (_approvalId: string, stored: Row) => {
    const { original_ref: _ref, ...args } = stored;
    return Promise.resolve({
      kind: "ready",
      args: { ...args, message_id: id },
      settle: (status: string, code: string | null) => {
        settled.push([status, code]);
        return Promise.resolve();
      },
    });
  };
}

Deno.test("a moved original is forwarded from where it is now, without the stored ref", async () => {
  const settled: Array<[string, string | null]> = [];
  const h = harness(await ruleForwardTables(), { prepareRuleForward: ready(settled) });
  assertEquals((await h.run()).dispatched, 1);
  assertEquals(h.calls.approved[0].original.message_id, "Archive:3");
  assertEquals("original_ref" in h.calls.approved[0].original, false);
  assertEquals(settled, [["success", null]]);
  assertEquals(sendRow(h.tables, SEND_A).status, "sent");
});

Deno.test("approved on day 6 and sent a week later still goes out: the deadline is on the decision", async () => {
  const day = 24 * 60 * 60 * 1000;
  const settled: Array<[string, string | null]> = [];
  const h = harness(
    await ruleForwardTables({
      expires_at: new Date(Date.now() - 6 * day).toISOString(),
      decided_at: new Date(Date.now() - 7 * day).toISOString(),
    }),
    { prepareRuleForward: ready(settled) },
  );
  assertEquals((await h.run()).dispatched, 1);
  assertEquals(h.calls.approved.length, 1);
});

Deno.test("the ledger says it went out: marked sent, not sent again", async () => {
  const h = harness(await ruleForwardTables(), {
    prepareRuleForward: () => Promise.resolve({ kind: "already_sent" }),
  });
  assertEquals((await h.run()).dispatched, 1);
  assertEquals(h.calls.approved.length, 0);
  assertEquals(sendRow(h.tables, SEND_A).status, "sent");
});

for (const code of ["original_not_found", "original_ambiguous", "delivery_uncertain"]) {
  Deno.test(`a refused rule forward (${code}) fails with that code and sends nothing`, async () => {
    const h = harness(await ruleForwardTables(), {
      prepareRuleForward: () => Promise.resolve({ kind: "refused", code }),
    });
    assertEquals((await h.run()).errored, 1);
    assertEquals(h.calls.approved.length, 0);
    const row = sendRow(h.tables, SEND_A);
    assertEquals(row.status, "error");
    assertStringIncludes(String(row.error_detail), code);
  });
}

Deno.test("a mailbox that could not be read defers the rule forward; nothing is failed or sent", async () => {
  const h = harness(await ruleForwardTables(), {
    prepareRuleForward: () => Promise.resolve({ kind: "not_ready" }),
  });
  assertEquals((await h.run()).deferred, 1);
  assertEquals(h.calls.approved.length, 0);
  assertEquals(sendRow(h.tables, SEND_A).status, "pending");
});

Deno.test("a brake hold settles the ledger so the same forward can go when the hold lifts", async () => {
  const settled: Array<[string, string | null]> = [];
  const h = harness(await ruleForwardTables(), {
    prepareRuleForward: ready(settled),
    approved: () => ({ logStatus: "error", logErrorCode: "daily_send_limit" }),
  });
  assertEquals((await h.run()).deferred, 1);
  assertEquals(settled, [["error", "daily_send_limit"]]);
  assertEquals(sendRow(h.tables, SEND_A).status, "pending");
});

Deno.test("an AI forward does not take the rule forward path", async () => {
  let asked = 0;
  const h = harness(
    await ruleForwardTables({ triage_rule_id: null, triage_rule_name: null }),
    {
      prepareRuleForward: () => {
        asked++;
        return Promise.resolve({ kind: "already_sent" });
      },
    },
  );
  assertEquals((await h.run()).dispatched, 1);
  assertEquals(asked, 0);
  assertEquals(h.calls.approved.length, 1);
});

// ═══════════════════════════════════════════════════════════════════════════
// A rule's forward counts when it is sent
// ═══════════════════════════════════════════════════════════════════════════

function ruleForwardHarness(
  approval: Row,
  allowed: boolean,
  outcome: { logStatus: "success" | "error"; logErrorCode: string | null } = { logStatus: "success", logErrorCode: null },
) {
  const rec = recordingClient({
    scheduled_sends: [marker(SEND_A)],
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    send_approvals: [approval],
    api_keys: [apiKey(KEY_VICTIM, WS_VICTIM)],
  });
  const seen = {
    keys: [] as Row[],
    reserved: 0,
    settled: [] as Array<[string, string | null]>,
  };
  const deps = {
    runApprovedOperation(_operation: string, _original: Row, key: Row) {
      seen.keys.push(key);
      return Promise.resolve(outcome);
    },
    completeApprovedIdempotency: () => Promise.resolve(),
    sendViaProvider: () => Promise.reject(new Error("not used")),
    reserveRuleForward() {
      seen.reserved++;
      return Promise.resolve({ allowed, reservationId: allowed ? "res-1" : null });
    },
    settleRuleForward(_ws: string, status: string, reservationId: string | null) {
      seen.settled.push([status, reservationId]);
      return Promise.resolve();
    },
  };
  // deno-lint-ignore no-explicit-any
  const run = async () => await (await handleScheduledDispatch(rec.client as any, deps as any)).json();
  return { run, seen, tables: rec.tables };
}

const asForward = async (extra: Row) => ({
  ...(await approvalRow()),
  operation: "email_forward",
  ...extra,
});

Deno.test("an approved rule forward is reserved, sent marked, and booked once sent", async () => {
  const h = ruleForwardHarness(await asForward({ triage_rule_id: null, triage_rule_name: "Invoices" }), true);
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.seen.reserved, 1);
  assertEquals(h.seen.keys[0].ruleForwardDispatch, true);
  assertEquals(h.seen.settled, [["success", "res-1"]]);
});

Deno.test("at the cap an approved rule forward is not sent, not counted, and says why", async () => {
  const h = ruleForwardHarness(await asForward({ triage_rule_name: "Invoices" }), false);
  const summary = await h.run();
  assertEquals(summary.errored, 1);
  assertEquals(h.seen.keys.length, 0, "nothing was sent");
  assertEquals(h.seen.settled.length, 0, "nothing to book");
  const row = sendRow(h.tables, SEND_A);
  assertEquals(row.status, "error");
  assertStringIncludes(String(row.error_detail), "included actions");
});

Deno.test("a rule forward that fails hands its reservation back", async () => {
  const h = ruleForwardHarness(await asForward({ triage_rule_name: "Invoices" }), true, {
    logStatus: "error",
    logErrorCode: "message_not_found",
  });
  await h.run();
  assertEquals(h.seen.settled, [["error", "res-1"]]);
});

Deno.test("an AI's forward is not a rule forward: no marker, no second count", async () => {
  const h = ruleForwardHarness(await asForward({}), true);
  const summary = await h.run();
  assertEquals(summary.dispatched, 1);
  assertEquals(h.seen.reserved, 0);
  assertEquals(h.seen.keys[0].ruleForwardDispatch, false);
  assertEquals(h.seen.settled.length, 0);
});

// ═══════════════════════════════════════════════════════════════════════════
// The tick budget and the interrupted-row reclaim (dispatch-budget.ts)
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("the tick stops handing rows to the provider at its budget and leaves the rest untouched for the next tick", async () => {
  const ids = [1, 2, 3, 4, 5].map((n) => `77777777-7777-4777-8777-00000000000${n}`);
  const rows: Row[] = [];
  for (const [i, id] of ids.entries()) {
    rows.push(await encryptedSend(id, { send_at: new Date(Date.now() - 60_000 + i).toISOString(), updated_at: "2026-12-01T00:00:00.000Z" }));
  }
  const tables = { inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)], scheduled_sends: rows };
  const h = harness(tables, { tickLimits: { handoffs: 2, rows: 25, wallMs: 60_000 } });

  const first = await h.run();
  assertEquals(first.dispatched, 2);
  assertEquals(first.left, 3);
  assertEquals(first.budget_stop, "handoffs");
  assertEquals(h.calls.sent.length, 2);
  // The rows the budget did not reach were never claimed: still pending,
  // untouched (no status flip, no marker, no detail).
  for (const id of ids.slice(2)) {
    const r = sendRow(tables, id);
    assertEquals(r.status, "pending");
    assertEquals(r.updated_at, "2026-12-01T00:00:00.000Z");
    assertEquals(r.handed_off_at ?? null, null);
    assertEquals(r.error_detail, null);
  }
  // The sent rows carry the hand-off marker.
  for (const id of ids.slice(0, 2)) {
    assertEquals(sendRow(tables, id).status, "sent");
    assert(typeof sendRow(tables, id).handed_off_at === "string");
  }

  // The next ticks take the rest, each exactly once.
  await h.run();
  await h.run();
  assertEquals(h.calls.sent.length, 5);
  for (const id of ids) assertEquals(sendRow(tables, id).status, "sent");
});

Deno.test("the tick also stops starting rows at its row budget", async () => {
  const ids = [1, 2, 3].map((n) => `77777777-7777-4777-8777-00000000001${n}`);
  const rows: Row[] = [];
  for (const id of ids) rows.push(await encryptedSend(id));
  const tables = { inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)], scheduled_sends: rows };
  const h = harness(tables, { tickLimits: { handoffs: 99, rows: 1, wallMs: 60_000 } });
  const res = await h.run();
  assertEquals(res.dispatched, 1);
  assertEquals(res.left, 2);
  assertEquals(res.budget_stop, "rows");
});

Deno.test("a row a dead tick left in 'sending' before the hand-off is sent again, once", async () => {
  const id = "77777777-7777-4777-8777-000000000021";
  const tables = {
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    scheduled_sends: [await encryptedSend(id, {
      status: "sending",
      send_at: new Date(Date.now() - 60 * 60_000).toISOString(),
      updated_at: new Date(Date.now() - 20 * 60_000).toISOString(),
      handed_off_at: null,
    })],
  };
  const h = harness(tables);
  const res = await h.run();
  assertEquals(res.dispatched, 1);
  assertEquals(h.calls.sent.length, 1);
  assertEquals(sendRow(tables, id).status, "sent");
  await h.run();
  assertEquals(h.calls.sent.length, 1);
});

Deno.test("a row a dead tick left in 'sending' after the hand-off is failed, never sent again", async () => {
  const id = "77777777-7777-4777-8777-000000000022";
  const tables = {
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    scheduled_sends: [await encryptedSend(id, {
      status: "sending",
      updated_at: new Date(Date.now() - 20 * 60_000).toISOString(),
      handed_off_at: new Date(Date.now() - 20 * 60_000).toISOString(),
    })],
  };
  const h = harness(tables);
  await h.run();
  assertEquals(h.calls.sent.length, 0);
  assertEquals(sendRow(tables, id).status, "error");
  assertStringIncludes(String(sendRow(tables, id).error_detail), "dispatch interrupted; marked failed to avoid double-send");
});

Deno.test("an interrupted row is not retried forever: past the requeue window it fails, saying nothing was sent", async () => {
  const id = "77777777-7777-4777-8777-000000000023";
  const tables = {
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    scheduled_sends: [await encryptedSend(id, {
      status: "sending",
      send_at: new Date(Date.now() - 7 * 60 * 60_000).toISOString(),
      updated_at: new Date(Date.now() - 20 * 60_000).toISOString(),
      handed_off_at: null,
    })],
  };
  const h = harness(tables);
  await h.run();
  assertEquals(h.calls.sent.length, 0);
  assertEquals(sendRow(tables, id).status, "error");
  assertStringIncludes(String(sendRow(tables, id).error_detail), "nothing was sent");
});

Deno.test("a 'sending' row that is not yet stale is left alone", async () => {
  const id = "77777777-7777-4777-8777-000000000024";
  const tables = {
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    scheduled_sends: [await encryptedSend(id, {
      status: "sending",
      updated_at: new Date(Date.now() - 60_000).toISOString(),
      handed_off_at: null,
    })],
  };
  const h = harness(tables);
  await h.run();
  assertEquals(h.calls.sent.length, 0);
  assertEquals(sendRow(tables, id).status, "sending");
});

Deno.test("a provable non-send that defers the row clears its hand-off marker", async () => {
  const id = "77777777-7777-4777-8777-000000000025";
  const tables = {
    inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    scheduled_sends: [await encryptedSend(id)],
  };
  const h = harness(tables, { send: () => { throw new SmtpNotSentError("421 try later", true); } });
  const res = await h.run();
  assertEquals(res.deferred, 1);
  assertEquals(sendRow(tables, id).status, "pending");
  assertEquals(sendRow(tables, id).handed_off_at, null);
});

for (const stale of [false, true]) {
  Deno.test("scheduled review before handoff: " + (stale ? "overdue" : "fan-out"), async () => {
    const h = harness({
      scheduled_sends: [await encryptedSend(SEND_A, stale ? {send_at:"2020-01-01T00:00:00Z"} : {})],
      inboxes: [inbox(INBOX_VICTIM, WS_VICTIM)],
    }, { brake: stale ? true : "hold" });
    const result = await h.run();
    assertEquals(result.held, 1);
    assertEquals(h.calls.sent.length, 0);
    assertEquals(h.calls.brake.length, stale ? 0 : 1);
    assertEquals(h.ruleHolds.length, 1);
  });
}
