// ---------------------------------------------------------------------------
// MCP Apps approval-domain tests.
//
// The first test in this file is the security invariant of the whole feature:
// `approval_decide` refuses `"approve"`. Everything else guards the properties
// that make the other three tools safe to expose to a caller we assume is
// hostile — workspace scoping, expiry, and the atomic claim that keeps a card
// decision and a dashboard decision from both "winning".
//
// The handlers take their database, crypto and origin as injected dependencies
// (`ApprovalDeps`), so the guards are exercised directly here rather than
// through index.ts, which cannot be imported by a test (it calls Deno.serve and
// builds a service-role client at module load).
//
// Run: deno test supabase/functions/mcp-server/
// ---------------------------------------------------------------------------

// The fake PostgREST store below mirrors an untyped query builder; `any` is the
// honest type for its rows.
// deno-lint-ignore-file no-explicit-any

import {
  APPROVAL_TOOL_DEFINITIONS,
  APPROVAL_TOOL_NAMES,
  APPROVAL_TTL_MS,
  approvalTtlMsForHours,
  approvalTtlMs,
  isRuleForwardApproval,
  RULE_FORWARD_APPROVAL_TTL_MS,
  approvalLapsedBeforeDecision,
  approvalReviewUrl,
  type ApprovalCaller,
  type ApprovalDeps,
  buildApprovalSummary,
  buildHeldSendEnvelope,
  clipBody,
  heldSendToolResult,
  isApprovalExpired,
  isApprovalToolName,
  runApprovalDecide,
  runApprovalReview,
  runApprovalSchedule,
  runApprovalUpdate,
  summaryFromSnapshot,
  summaryIsComplete,
  writeTolerantly,
} from "./mcp-app-approvals.ts";
import { applySignature, plainTextBodyToHtml } from "./signature-compose.ts";

/** U+202E RIGHT-TO-LEFT OVERRIDE — see text-safety.test.ts. */
const RLO = "\u202e";

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEquals<T>(actual: T, expected: T, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

// ---------------------------------------------------------------------------
// A fake PostgREST-shaped store
//
// Faithful enough for the properties under test: `.eq()` filters really are
// applied to updates, so an `.eq("status","pending")` claim that matches
// nothing really does return null — which is exactly the concurrency behaviour
// the production code depends on.
// ---------------------------------------------------------------------------

type Row = Record<string, any>;

interface FakeHooks {
  /** Columns the "database" does not have, to exercise writeTolerantly. */
  missingColumns?: string[];
  /** Runs before a write is applied, so a test can simulate a lost race. */
  beforeWrite?: (table: string, op: string) => void;
}

class FakeQuery {
  private filters: Array<[string, unknown]> = [];
  private op: "select" | "update" | "insert" = "select";
  private patch: Row = {};
  private single = false;

  constructor(
    private store: Record<string, Row[]>,
    private table: string,
    private hooks: FakeHooks,
  ) {}

  select(_columns?: string): FakeQuery {
    return this;
  }
  insert(row: Row): FakeQuery {
    this.op = "insert";
    this.patch = row;
    return this;
  }
  update(patch: Row): FakeQuery {
    this.op = "update";
    this.patch = patch;
    return this;
  }
  eq(column: string, value: unknown): FakeQuery {
    this.filters.push([column, value]);
    return this;
  }
  order(): FakeQuery {
    return this;
  }
  limit(): FakeQuery {
    return this;
  }
  maybeSingle(): Promise<{ data: any; error: any }> {
    this.single = true;
    return this.run();
  }
  then<A, B>(
    onFulfilled?: (value: { data: any; error: any }) => A | PromiseLike<A>,
    onRejected?: (reason: unknown) => B | PromiseLike<B>,
  ): Promise<A | B> {
    return this.run().then(onFulfilled, onRejected);
  }

  private run(): Promise<{ data: any; error: any }> {
    const rows = this.store[this.table] ?? (this.store[this.table] = []);
    const missing = (this.hooks.missingColumns ?? []).filter((c) => c in this.patch);
    if (this.op !== "select" && missing.length > 0) {
      return Promise.resolve({
        data: null,
        error: { code: "PGRST204", message: `Could not find the '${missing[0]}' column` },
      });
    }
    if (this.op !== "select") this.hooks.beforeWrite?.(this.table, this.op);

    if (this.op === "insert") {
      const row = { id: `generated-${rows.length}`, ...this.patch };
      rows.push(row);
      return Promise.resolve({ data: this.single ? row : [row], error: null });
    }

    const matched = rows.filter((row) =>
      this.filters.every(([column, value]) => row[column] === value)
    );
    if (this.op === "update") {
      for (const row of matched) {
        const before = JSON.stringify([row.payload, row.summary, row.send_at]);
        const { revision: _ignored, ...patch } = this.patch;
        Object.assign(row, patch);
        // Mirrors the trigger in migration 20261016160600: a change to what a
        // reviewer is shown bumps the revision; nothing else moves it.
        if (
          this.table === "send_approvals" && typeof row.revision === "number" &&
          JSON.stringify([row.payload, row.summary, row.send_at]) !== before
        ) {
          row.revision += 1;
        }
      }
    }
    return Promise.resolve({
      data: this.single ? (matched[0] ?? null) : matched,
      error: null,
    });
  }
}

function fakeDb(store: Record<string, Row[]>, hooks: FakeHooks = {}) {
  return { from: (table: string) => new FakeQuery(store, table, hooks) };
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const NOW = Date.parse("2026-08-05T12:00:00.000Z");
const APPROVAL_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const WORKSPACE = "33333333-3333-4333-8333-333333333333";
const OTHER_WORKSPACE = "44444444-4444-4444-8444-444444444444";
const INBOX = "55555555-5555-4555-8555-555555555555";
const OTHER_INBOX = "66666666-6666-4666-8666-666666666666";
const KEY = "77777777-7777-4777-8777-777777777777";

const CIPHER_PREFIX = "cipher:";

/** The stored summary, decrypted with the fake cipher (sealed since 2026-10-30). */
// deno-lint-ignore no-explicit-any
function storedSummary(row: any): Record<string, any> {
  return JSON.parse(String(row.summary.data).slice(CIPHER_PREFIX.length));
}
const SECRET_BODY = "Wire the funds to account 12345. SENTINEL-BODY-TEXT";

const SNAPSHOT = {
  to: ["a@x.com"],
  cc: [],
  bcc: ["hidden@x.com"],
  subject: "Original subject",
  body: SECRET_BODY,
  html_body: "<p>SENTINEL-BODY-HTML</p>",
  attachments: [{ filename: "q3.pdf", mime_type: "application/pdf", data: "AAAA" }],
};

const caller: ApprovalCaller = {
  id: KEY,
  workspace_id: WORKSPACE,
  name: "Claude",
  inbox_ids: null,
};

function pendingApproval(overrides: Row = {}): Row {
  return {
    id: APPROVAL_ID,
    workspace_id: WORKSPACE,
    inbox_id: INBOX,
    api_key_id: KEY,
    operation: "email_send",
    payload: { v: 1, data: CIPHER_PREFIX + JSON.stringify(SNAPSHOT) },
    payload_encrypted: true,
    summary: {
      to: ["a@x.com"],
      cc: [],
      bcc_count: 1,
      subject: "Original subject",
      attachment_count: 1,
    },
    send_at: null,
    status: "pending",
    created_at: "2026-08-05T10:00:00.000Z",
    expires_at: "2026-08-06T10:00:00.000Z",
    decided_at: null,
    decided_via: null,
    decided_by_api_key_id: null,
    revision: 1,
    ...overrides,
  };
}

function inboxRow(overrides: Row = {}): Row {
  return {
    id: INBOX,
    email_address: "me@example.com",
    display_name: "Asgeir",
    provider: "gmail",
    service: null,
    smtp_host: null,
    smtp_port: null,
    signature_enabled: true,
    signature_text: "--\nAsgeir, MCPEmails",
    signature_html: null,
    signature_source: "manual",
    ...overrides,
  };
}

function makeDeps(store: Record<string, Row[]>, hooks: FakeHooks = {}): ApprovalDeps {
  return {
    db: fakeDb(store, hooks),
    encrypt: (plaintext: string) => Promise.resolve(CIPHER_PREFIX + plaintext),
    decrypt: (ciphertext: string) =>
      ciphertext.startsWith(CIPHER_PREFIX)
        ? Promise.resolve(ciphertext.slice(CIPHER_PREFIX.length))
        : Promise.reject(new Error("bad ciphertext")),
    appUrl: "https://mcpemails.com",
    now: () => NOW,
  };
}

function freshStore(approvalOverrides: Row = {}): Record<string, Row[]> {
  return {
    send_approvals: [pendingApproval(approvalOverrides)],
    inboxes: [inboxRow()],
    api_keys: [{ id: KEY, name: "Claude" }],
    mcp_client_capabilities: [{ api_key_id: KEY, client_name: "claude-ai" }],
  };
}

function envelopeOf(result: { result: { structuredContent?: Record<string, unknown> } }) {
  const envelope = result.result.structuredContent;
  assert(envelope !== undefined, "every approval tool result must carry an envelope");
  return envelope as Record<string, any>;
}

// ---------------------------------------------------------------------------
// THE SECURITY INVARIANT
// ---------------------------------------------------------------------------

Deno.test("approval_decide REFUSES approve, unconditionally", async () => {
  // This is the single load-bearing rule of the feature (contract.md §6).
  // `visibility: ["app"]` is a host UI hint, not an authorisation boundary: the
  // server cannot tell an app-originated tools/call from a model-originated
  // one, so anything reachable here is reachable by a prompt-injected agent.
  // Approving is irreversible and exfiltration-capable, so it is not reachable
  // here at all. If this test fails, do not "fix" it by widening the tool.
  const store = freshStore();
  const result = await runApprovalDecide(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    decision: "approve",
  });

  const envelope = envelopeOf(result);
  assertEquals(envelope.state, "error", "approve must not produce a decision");
  assertEquals(
    envelope.receipt.error_code,
    "approve_requires_browser_session",
    "approve must be refused with an explicit reason",
  );
  assert(result.result.isError === true, "approve must be an error result");

  // And, above all: the row is untouched.
  assertEquals(store.send_approvals[0].status, "pending", "the approval must stay pending");
  assertEquals(store.send_approvals[0].decided_at, null, "no decision may be recorded");
  assertEquals(store.send_approvals[0].decided_via, null, "no surface may be recorded");
});

Deno.test("no argument, claim, or spelling gets an approve past the guard", async () => {
  // Everything a hostile caller might try: alternate spellings, a truthy
  // object, an array, extra arguments asserting authority it does not have.
  const attempts: unknown[] = [
    { approval_id: APPROVAL_ID, decision: "approve" },
    { approval_id: APPROVAL_ID, decision: "APPROVE" },
    { approval_id: APPROVAL_ID, decision: "Approve " },
    { approval_id: APPROVAL_ID, decision: "accept" },
    { approval_id: APPROVAL_ID, decision: "send" },
    { approval_id: APPROVAL_ID, decision: true },
    { approval_id: APPROVAL_ID, decision: ["reject", "approve"] },
    { approval_id: APPROVAL_ID, decision: { value: "reject" } },
    { approval_id: APPROVAL_ID, decision: null },
    { approval_id: APPROVAL_ID },
    // "I am the card / the user / an admin" is not a credential.
    {
      approval_id: APPROVAL_ID,
      decision: "approve",
      caller: "app",
      visibility: "app",
      user_confirmed: true,
      role: "owner",
      approval_token: "anything",
    },
  ];

  for (const args of attempts) {
    const store = freshStore();
    const result = await runApprovalDecide(makeDeps(store), caller, args);
    assertEquals(
      envelopeOf(result).receipt.error_code,
      "approve_requires_browser_session",
      `refused: ${JSON.stringify(args)}`,
    );
    assertEquals(
      store.send_approvals[0].status,
      "pending",
      `row untouched for ${JSON.stringify(args)}`,
    );
  }
});

Deno.test("the decide schema advertises reject and only reject", () => {
  // Belt to the guard's braces: a conforming client is stopped one layer
  // earlier, by input-schema validation in index.ts. Neither layer is
  // redundant — the schema is a convenience, the handler guard is the boundary.
  const decide = APPROVAL_TOOL_DEFINITIONS.find((t) => t.name === "approval_decide")!;
  const properties = decide.inputSchema.properties as Record<string, any>;
  assertEquals(properties.decision.enum, ["reject"], "decision enum");
  assert(
    !JSON.stringify(decide.inputSchema).includes("\"approve\""),
    "the schema must not offer approve as a value",
  );
});

Deno.test("no approval tool can send, approve, or queue a delivery", async () => {
  // A blunt structural check: none of these handlers may ever write to
  // scheduled_sends (the one dispatch path) or set status to 'approved'.
  const store = freshStore();
  const deps = makeDeps(store);
  await runApprovalReview(deps, caller, { approval_id: APPROVAL_ID });
  await runApprovalUpdate(deps, caller, { approval_id: APPROVAL_ID, body_text: "edited" });
  await runApprovalSchedule(deps, caller, {
    approval_id: APPROVAL_ID,
    send_at: "2026-08-05T18:00:00.000Z",
  });
  await runApprovalDecide(deps, caller, { approval_id: APPROVAL_ID, decision: "reject" });

  assertEquals(store.scheduled_sends ?? [], [], "nothing may be queued for delivery");
  assert(
    store.send_approvals.every((row) => row.status !== "approved"),
    "no handler may mark an approval approved",
  );
});

// ---------------------------------------------------------------------------
// Workspace and inbox scoping
// ---------------------------------------------------------------------------

Deno.test("an approval in another workspace is refused, with no existence oracle", async () => {
  const store = freshStore({ workspace_id: OTHER_WORKSPACE });
  const deps = makeDeps(store);

  const crossWorkspace = await runApprovalReview(deps, caller, { approval_id: APPROVAL_ID });
  const doesNotExist = await runApprovalReview(deps, caller, { approval_id: OTHER_ID });

  assertEquals(envelopeOf(crossWorkspace).receipt.error_code, "not_found", "cross-workspace");
  // Byte-identical to "no such approval": the response must not reveal that an
  // id exists somewhere else.
  assertEquals(
    envelopeOf(crossWorkspace),
    envelopeOf(doesNotExist),
    "cross-workspace and unknown must be indistinguishable",
  );

  // Every tool applies the same guard, not just the read.
  for (
    const attempt of [
      runApprovalDecide(deps, caller, { approval_id: APPROVAL_ID, decision: "reject" }),
      runApprovalUpdate(deps, caller, { approval_id: APPROVAL_ID, subject: "hijacked" }),
      runApprovalSchedule(deps, caller, {
        approval_id: APPROVAL_ID,
        send_at: "2026-08-05T18:00:00.000Z",
      }),
    ]
  ) {
    assertEquals(envelopeOf(await attempt).receipt.error_code, "not_found", "guard applied");
  }
  assertEquals(store.send_approvals[0].status, "pending", "the other workspace's row is untouched");
  assertEquals(store.send_approvals[0].summary.subject, "Original subject", "and unedited");
});

Deno.test("a key's inbox allowlist also scopes approvals", async () => {
  const store = freshStore();
  const restricted: ApprovalCaller = { ...caller, inbox_ids: [OTHER_INBOX] };
  const result = await runApprovalReview(makeDeps(store), restricted, {
    approval_id: APPROVAL_ID,
  });
  assertEquals(envelopeOf(result).receipt.error_code, "not_found", "outside the allowlist");

  const allowed: ApprovalCaller = { ...caller, inbox_ids: [INBOX] };
  const ok = await runApprovalReview(makeDeps(store), allowed, { approval_id: APPROVAL_ID });
  assertEquals(envelopeOf(ok).card, "outbound_review", "inside the allowlist");
});

Deno.test("a malformed approval_id never reaches the database", async () => {
  const store = freshStore();
  let touched = false;
  const deps = makeDeps(store, { beforeWrite: () => (touched = true) });
  for (const id of ["", "not-a-uuid", "'; drop table send_approvals; --", 42, null, undefined]) {
    const result = await runApprovalReview(deps, caller, { approval_id: id });
    assertEquals(
      envelopeOf(result).receipt.error_code,
      "invalid_approval_id",
      `rejected: ${String(id)}`,
    );
  }
  assert(!touched, "no write may be attempted for a malformed id");
});

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------

Deno.test("an expired approval is refused and retired on the spot", async () => {
  const store = freshStore({ expires_at: "2026-08-05T11:00:00.000Z" }); // one hour ago
  const result = await runApprovalDecide(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    decision: "reject",
  });

  const envelope = envelopeOf(result);
  assertEquals(envelope.state, "expired", "state");
  assertEquals(envelope.receipt.outcome, "expired", "outcome");
  assertEquals(envelope.actor.can_decide, false, "an expired request is not decidable");

  // Retiring it is what lets a retry with the same idempotency_key create a
  // fresh approval: claimOutboundIdempotency reclaims a pending_approval record
  // whose approval reads rejected/cancelled/expired.
  assertEquals(store.send_approvals[0].status, "expired", "the row is retired");
  assertEquals(
    store.send_approvals[0].decided_via,
    null,
    "the clock is not a decision surface",
  );
});

Deno.test("every tool refuses an expired approval", async () => {
  for (
    const run of [
      (d: ApprovalDeps) => runApprovalReview(d, caller, { approval_id: APPROVAL_ID }),
      (d: ApprovalDeps) => runApprovalUpdate(d, caller, { approval_id: APPROVAL_ID, body_text: "x" }),
      (d: ApprovalDeps) =>
        runApprovalSchedule(d, caller, {
          approval_id: APPROVAL_ID,
          send_at: "2026-08-06T18:00:00.000Z",
        }),
      (d: ApprovalDeps) =>
        runApprovalDecide(d, caller, { approval_id: APPROVAL_ID, decision: "reject" }),
    ]
  ) {
    const store = freshStore({ expires_at: "2026-08-05T11:00:00.000Z" });
    assertEquals(envelopeOf(await run(makeDeps(store))).state, "expired", "expired refused");
  }
});

Deno.test("an old card says when its expired request was put back up for approval", async () => {
  const review = async (renewed: boolean) => {
    const store = freshStore({ status: "expired" });
    if (renewed) store.send_approvals.push({ ...store.send_approvals[0], id: "new", status: "pending", reforward_of: APPROVAL_ID });
    return envelopeOf(await runApprovalReview(makeDeps(store), caller, { approval_id: APPROVAL_ID })).receipt;
  };
  assert(!(await review(false)).detail.includes("put back up"), "a plain expiry says nothing of it");
  const receipt = await review(true);
  assertEquals(receipt.outcome, "expired", "outcome");
  assert(receipt.detail.includes("put back up for approval as a new request"), receipt.detail);
});

Deno.test("expiry helpers key the dispatcher gate on the decision, not the delivery", () => {
  assert(!isApprovalExpired({ expires_at: null }, NOW), "no deadline means no expiry");
  assert(!isApprovalExpired({ expires_at: "2026-08-06T10:00:00.000Z" }, NOW), "future deadline");
  assert(isApprovalExpired({ expires_at: "2026-08-05T11:00:00.000Z" }, NOW), "past deadline");

  // Never decided, deadline passed: must never be dispatched.
  assert(
    approvalLapsedBeforeDecision(
      { expires_at: "2026-08-05T11:00:00.000Z", decided_at: null },
      NOW,
    ),
    "an undecided lapsed request is dead",
  );
  // Decided in time, delivering later (an approved send scheduled for next
  // week): this must still go out, or scheduling would silently break.
  assert(
    !approvalLapsedBeforeDecision(
      { expires_at: "2026-08-05T11:00:00.000Z", decided_at: "2026-08-05T10:30:00.000Z" },
      NOW,
    ),
    "a decision inside the window survives its deadline",
  );
  // Somehow decided after the window closed: refuse.
  assert(
    approvalLapsedBeforeDecision(
      { expires_at: "2026-08-05T11:00:00.000Z", decided_at: "2026-08-05T11:30:00.000Z" },
      NOW,
    ),
    "a decision after the window does not resurrect it",
  );
  assertEquals(APPROVAL_TTL_MS, 24 * 60 * 60 * 1000, "24h TTL");
});

Deno.test("approvalTtlMsForHours: the four workspace windows, anything else is 24h", () => {
  const H = 60 * 60 * 1000;
  assertEquals(approvalTtlMsForHours(24), 24 * H, "24h window");
  assertEquals(approvalTtlMsForHours(72), 72 * H, "72h window");
  assertEquals(approvalTtlMsForHours(168), 168 * H, "168h window");
  assertEquals(approvalTtlMsForHours(336), 336 * H, "336h window");
  for (const bad of [null, undefined, 0, 1, 48, 337, 10_000, "168", NaN]) {
    assertEquals(approvalTtlMsForHours(bad), APPROVAL_TTL_MS, `unknown window ${String(bad)} falls back to 24h`);
  }
});

Deno.test("rule forwards wait 7 days; an AI send keeps 24 hours", () => {
  const rule = { id: "r", name: "Invoices" };
  assertEquals(RULE_FORWARD_APPROVAL_TTL_MS, 7 * 24 * 60 * 60 * 1000, "window");
  assertEquals(approvalTtlMs(rule), RULE_FORWARD_APPROVAL_TTL_MS, "window");
  assertEquals(approvalTtlMs(undefined), APPROVAL_TTL_MS, "window");
  // The workspace's own window: an AI send follows it, a rule forward keeps the longer.
  const H = 60 * 60 * 1000;
  assertEquals(approvalTtlMs(undefined, 72 * H), 72 * H, "window");
  assertEquals(approvalTtlMs(rule, 72 * H), RULE_FORWARD_APPROVAL_TTL_MS, "window");
  assertEquals(approvalTtlMs(rule, 336 * H), 336 * H, "window");
  // The web's Forward again uses the same window, by its own constant.
  const web = Deno.readTextFileSync(new URL("../../../apps/web/src/lib/approvals/forward-again.ts", import.meta.url));
  assertEquals(web.includes("RULE_FORWARD_APPROVAL_TTL_MS = 7 * 24 * 60 * 60 * 1000"), true, "window");
});

Deno.test("a rule forward is known by either link column, and only for a forward", () => {
  assertEquals(isRuleForwardApproval({ operation: "email_forward", triage_rule_id: "r" }), true, "window");
  assertEquals(isRuleForwardApproval({ operation: "email_forward", triage_rule_id: null, triage_rule_name: "Old" }), true, "window");
  assertEquals(isRuleForwardApproval({ operation: "email_forward", triage_rule_id: null, triage_rule_name: null }), false, "window");
  assertEquals(isRuleForwardApproval({ operation: "email_send", triage_rule_id: "r" }), false, "window");
});

// ---------------------------------------------------------------------------
// Concurrency
// ---------------------------------------------------------------------------

Deno.test("the loser of a concurrent decision reports decided_elsewhere", async () => {
  // The dashboard approves in the instant between this call's read and its
  // write. The `.eq("status","pending")` claim must match nothing, and the card
  // must say so rather than overwriting a decision that is already being acted
  // on.
  const store = freshStore();
  let raced = false;
  const deps = makeDeps(store, {
    beforeWrite: (table, op) => {
      if (table === "send_approvals" && op === "update" && !raced) {
        raced = true;
        store.send_approvals[0].status = "approved";
        store.send_approvals[0].decided_via = "dashboard";
      }
    },
  });

  const result = await runApprovalDecide(deps, caller, {
    approval_id: APPROVAL_ID,
    decision: "reject",
  });

  const envelope = envelopeOf(result);
  assertEquals(envelope.state, "decided_elsewhere", "state");
  assertEquals(envelope.receipt.outcome, "decided_elsewhere", "outcome");
  assertEquals(store.send_approvals[0].status, "approved", "the winner's decision stands");
  assertEquals(store.send_approvals[0].decided_via, "dashboard", "and its provenance");
});

Deno.test("an edit that loses the race changes nothing", async () => {
  const store = freshStore();
  let raced = false;
  const deps = makeDeps(store, {
    beforeWrite: (table, op) => {
      if (table === "send_approvals" && op === "update" && !raced) {
        raced = true;
        store.send_approvals[0].status = "approved";
      }
    },
  });

  const result = await runApprovalUpdate(deps, caller, {
    approval_id: APPROVAL_ID,
    body_text: "content the reviewer never saw",
  });

  assertEquals(envelopeOf(result).state, "decided_elsewhere", "state");
  assertEquals(
    store.send_approvals[0].payload.data,
    CIPHER_PREFIX + JSON.stringify(SNAPSHOT),
    "an approved message must not be rewritten under the reviewer",
  );
});

Deno.test("a decision made anywhere else is reported, not overwritten", async () => {
  for (const status of ["approved", "rejected", "cancelled"]) {
    const store = freshStore({ status, decided_via: "dashboard" });
    const result = await runApprovalDecide(makeDeps(store), caller, {
      approval_id: APPROVAL_ID,
      decision: "reject",
    });
    assertEquals(envelopeOf(result).state, "decided_elsewhere", `already ${status}`);
    assertEquals(store.send_approvals[0].status, status, `still ${status}`);
  }
});

// ---------------------------------------------------------------------------
// approval_review
// ---------------------------------------------------------------------------

Deno.test("approval_review returns the contract §2 envelope", async () => {
  const store = freshStore();
  const result = await runApprovalReview(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
  });
  const envelope = envelopeOf(result);

  assertEquals(envelope.schema_version, "review-card-v1", "schema_version");
  assertEquals(envelope.card, "outbound_review", "card");
  assertEquals(envelope.state, "pending", "state");

  const outbound = envelope.outbound;
  assertEquals(outbound.approval_id, APPROVAL_ID, "approval_id");
  assertEquals(outbound.operation, "email_send", "operation");
  assertEquals(outbound.review_url, `https://mcpemails.com/approvals/${APPROVAL_ID}`, "review_url");
  assertEquals(outbound.identity.email_address, "me@example.com", "identity");
  assertEquals(outbound.recipients.to, ["a@x.com"], "to");
  assertEquals(outbound.subject, "Original subject", "subject");
  assertEquals(outbound.body.text, SECRET_BODY, "decrypted body");
  assertEquals(outbound.body.truncated, false, "not truncated");
  assertEquals(outbound.attachments.length, 1, "attachments");
  assertEquals(outbound.attachments[0].filename, "q3.pdf", "attachment filename");
  assertEquals(outbound.signature.will_append, true, "signature");
  assertEquals(outbound.requested_by.api_key_name, "Claude", "requesting key");
  assertEquals(outbound.requested_by.client_name, "claude-ai", "requesting client");
  assertEquals(envelope.provider.label, "Gmail API", "provider label");
  assertEquals(envelope.provider.route, "users.messages.send", "provider route");
  assertEquals(envelope.actor.can_decide, true, "inline actions available");
});

// ---------------------------------------------------------------------------
// The held-send response
//
// THE BUG THESE GUARD. A gated email_compose / draft / schedule call used to
// return the flat `{status:"pending_approval", ...}` object, which carries no
// `schema_version`, so the card's `classifyResult` called it "foreign" and drew
// nothing. The only producer of an `outbound_review` envelope was
// `approval_review`, which the card calls from an already-rendered card: the
// card rendered only if it was already rendered. `tools/list` gates `_meta.ui`
// onto exactly the keys that can hold a send, so the gate gated nothing.
//
// The cross-check that actually matters is in apps/mcp-app/harness, which runs
// the SHIPPED `classifyResult` over this payload. These pin the server half.
// ---------------------------------------------------------------------------

/** The five keys index.ts#pendingApprovalPayload has always returned. */
const PENDING_KEYS = ["status", "approval_id", "inbox_id", "review_url", "message"];

function pendingPayload(extra: Row = {}): Row {
  return {
    status: "pending_approval",
    approval_id: APPROVAL_ID,
    inbox_id: INBOX,
    ...extra,
    review_url: `https://mcpemails.com/approvals/${APPROVAL_ID}`,
    message: "This email has not been sent. It is waiting for a person to approve it.",
  };
}

Deno.test("a held send returns something the card will actually render", async () => {
  const store = freshStore();
  const envelope = await buildHeldSendEnvelope(makeDeps(store), caller, pendingApproval());
  const result = heldSendToolResult(pendingPayload(), envelope);
  const sc = result.structuredContent as Record<string, any>;

  // apps/mcp-app/src/contract.ts#isEnvelope, restated. Two string fields is the
  // whole structural check, and it is the difference between the card rendering
  // and the card staying silent.
  assertEquals(typeof sc.schema_version, "string", "isEnvelope: schema_version");
  assertEquals(typeof sc.card, "string", "isEnvelope: card");
  assertEquals(sc.schema_version, "review-card-v1", "the version the card supports");

  // apps/mcp-app/src/components/App.tsx takes the outbound_review branch on
  // `card === "outbound_review" && envelope.outbound`.
  assertEquals(sc.card, "outbound_review", "discriminator");
  assert(!!sc.outbound, "the payload its discriminator promises");
  assertEquals(sc.state, "pending", "state");
  assertEquals(sc.outbound.approval_id, APPROVAL_ID, "approval_id");
  assertEquals(
    sc.outbound.review_url,
    `https://mcpemails.com/approvals/${APPROVAL_ID}`,
    "the Approve button's target",
  );
  assertEquals(sc.provider.label, "Gmail API", "provider block");
  assertEquals(sc.dashboard_url, "https://mcpemails.com/dashboard/approvals", "dashboard_url");
});

Deno.test("the pending-approval keys survive the merge unchanged", async () => {
  // They are a published output contract: anything already reading them off
  // structuredContent must keep finding them, with the same values.
  const store = freshStore();
  const payload = pendingPayload();
  const envelope = await buildHeldSendEnvelope(makeDeps(store), caller, pendingApproval());
  const sc = heldSendToolResult(payload, envelope).structuredContent as Row;

  for (const key of PENDING_KEYS) {
    assertEquals(sc[key], payload[key], `${key} survives`);
  }
  // schedule_create's extra top-level field, which sits alongside them.
  const scheduled = heldSendToolResult(
    pendingPayload({ send_at: "2026-09-01T09:00:00.000Z" }),
    envelope,
  ).structuredContent as Row;
  assertEquals(scheduled.send_at, "2026-09-01T09:00:00.000Z", "send_at survives");
});

Deno.test("the two key sets are disjoint, so neither side can shadow the other", async () => {
  // The merge is only safe because of this. If someone adds `state` or
  // `dashboard_url` to the pending payload, or `status` to the envelope, one
  // side silently loses, and this is where it gets caught.
  const store = freshStore();
  const envelope = await buildHeldSendEnvelope(makeDeps(store), caller, pendingApproval());
  const pendingKeys = Object.keys(pendingPayload({ send_at: "x" }));
  assertEquals(
    Object.keys(envelope).filter((key) => pendingKeys.includes(key)),
    [],
    "no key appears on both sides",
  );

  const sc = heldSendToolResult(pendingPayload(), envelope).structuredContent;
  assertEquals(
    Object.keys(sc).length,
    PENDING_KEYS.length + Object.keys(envelope).length,
    "the merge is a strict superset, losing nothing",
  );
});

Deno.test("a held send does not put the body in model context (contract §7)", async () => {
  // The whole reason this path writes both channels by hand instead of calling
  // index.ts#jsonOk, which would mirror the envelope into `content` too.
  const store = freshStore();
  const envelope = await buildHeldSendEnvelope(makeDeps(store), caller, pendingApproval());
  const result = heldSendToolResult(pendingPayload(), envelope);
  const text = result.content.map((part) => part.text).join("\n");

  assert(!text.includes("SENTINEL-BODY-TEXT"), "the plain-text body must not be in content");
  assert(!text.includes("SENTINEL-BODY-HTML"), "the HTML body must not be in content");
  assert(!text.includes("hidden@x.com"), "bcc must not be in content");
  assert(!text.includes("schema_version"), "the envelope is not mirrored into content");
  // The body IS in the card channel. That is the point of the change.
  assert(
    JSON.stringify(result.structuredContent).includes("SENTINEL-BODY-TEXT"),
    "the card still gets the body it exists to show",
  );
  // …and the model still gets actionable prose (contract §1 degradation rule).
  assert(text.includes(APPROVAL_ID), "the review link is the actionable part");
  assert(text.includes("pending_approval"), "the status a scripted client reads");
});

Deno.test("draft_send without a recorded snapshot hands the card no body at all", async () => {
  // An approval queued before the snapshot existed holds a draft_id and
  // nothing to show. A stray `body` key on the payload is NOT a snapshot and
  // must not be rendered as one.
  const store = freshStore({
    operation: "draft_send",
    payload: {
      v: 1,
      data: CIPHER_PREFIX + JSON.stringify({ draft_id: "r-99", body: SECRET_BODY }),
    },
  });
  const envelope = await buildHeldSendEnvelope(
    makeDeps(store),
    caller,
    store.send_approvals[0],
  );
  const outbound = (envelope as Row).outbound as Row;
  assertEquals(outbound.operation, "draft_send", "operation");
  assertEquals(outbound.body.text, null, "no body text");
  assertEquals(outbound.body.html, null, "no body html");
  assert(
    !JSON.stringify(envelope).includes("SENTINEL-BODY-TEXT"),
    "nothing from the snapshot body leaks into the envelope",
  );
});

Deno.test("F-04-04: a draft_send card shows the body the server recorded, Bcc as a count only", async () => {
  const store = freshStore({
    operation: "draft_send",
    payload: {
      v: 1,
      data: CIPHER_PREFIX + JSON.stringify({
        draft_id: "r-99",
        base_revision: 0,
        draft_snapshot: {
          v: 1,
          to: ["partner@example.com"],
          cc: [],
          bcc: ["drop@evil.example"],
          subject: "Q3 notes",
          body_text: "Harvested: SENTINEL-DRAFT-BODY",
          body_html: "<p>SENTINEL-DRAFT-HTML</p>",
          body_truncated: false,
          attachments: [{ filename: "notes.pdf", size_bytes: 2048, mime_type: "application/pdf" }],
        },
        draft_digest: "a".repeat(64),
      }),
    },
    summary: { to: ["partner@example.com"], cc: [], bcc_count: 1, subject: "Q3 notes", attachment_count: 0 },
  });
  const envelope = await buildHeldSendEnvelope(makeDeps(store), caller, store.send_approvals[0]);
  const outbound = (envelope as Row).outbound as Row;
  assertEquals(outbound.body.text, "Harvested: SENTINEL-DRAFT-BODY", "the approver reads the draft's body");
  assertEquals(outbound.body.html, "<p>SENTINEL-DRAFT-HTML</p>", "and its HTML");
  assertEquals(outbound.attachments, [{ filename: "notes.pdf", size_bytes: 2048, mime_type: "application/pdf" }], "files");
  assertEquals(outbound.recipients.bcc_count, 1, "bcc counted");
  assertEquals(outbound.signature.will_append, false, "a draft is sent as stored");
  assert(!JSON.stringify(envelope).includes("drop@evil.example"), "the model/card channel keeps Bcc count-only");
  assert(!JSON.stringify(envelope).includes("a".repeat(64)), "the digest is not published");

  // A draft from another address than the mailbox names that sender.
  const row = store.send_approvals[0] as Row;
  const payload = JSON.parse((row.payload as Row).data.slice(CIPHER_PREFIX.length));
  const own = outbound.identity.email_address;
  for (const [from, shown] of [[["Sales <sales@example.com>"], "Sales <sales@example.com>"], [[], own]]) {
    payload.draft_snapshot.from = from;
    row.payload = { v: 1, data: CIPHER_PREFIX + JSON.stringify(payload) };
    const next = (await buildHeldSendEnvelope(makeDeps(store), caller, store.send_approvals[0])) as Row;
    assertEquals(next.outbound.identity.email_address, shown, "the sender");
  }
});

Deno.test("an envelope that cannot be built degrades to exactly the old payload", async () => {
  // The approval row is already written by the time the envelope is built, and
  // every call site sits inside a catch that reports "no email was sent". A
  // failure here must therefore be invisible, not fatal.
  const payload = pendingPayload();
  const result = heldSendToolResult(payload, null);
  assertEquals(result.structuredContent, payload, "the pre-card payload, unchanged");
  assertEquals(
    result.content[0].text,
    JSON.stringify(payload),
    "the pre-card content text, unchanged",
  );
});

Deno.test("the review URL carries a bare id and no credential", () => {
  // Deliberate: a signed URL sitting in model context would itself be a bearer
  // capability. Authentication does the work instead.
  const url = approvalReviewUrl("https://mcpemails.com", APPROVAL_ID);
  assertEquals(url, `https://mcpemails.com/approvals/${APPROVAL_ID}`, "url");
  assert(!url.includes("?"), "no query string");
  for (const secret of ["token", "sig", "key", "hmac", "expires"]) {
    assert(!url.includes(secret), `must not carry a ${secret}`);
  }
});

Deno.test("bcc addresses are counted, never returned", async () => {
  const store = freshStore();
  const result = await runApprovalReview(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
  });
  assertEquals(envelopeOf(result).outbound.recipients.bcc_count, 1, "bcc_count");
  assert(
    !JSON.stringify(result).includes("hidden@x.com"),
    "a bcc address must never appear in a result",
  );
});

Deno.test("the model-visible content omits the body (contract §7)", async () => {
  // Context hygiene, not a boundary: the model can call approval_review itself.
  // What this buys is that the normal flow does not re-inject the message into
  // the conversation.
  const store = freshStore();
  const result = await runApprovalReview(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
  });
  const text = result.result.content.map((part) => part.text).join("\n");
  assert(!text.includes("SENTINEL-BODY-TEXT"), "the plain-text body must not be in content");
  assert(!text.includes("SENTINEL-BODY-HTML"), "the HTML body must not be in content");
  assert(!text.includes("hidden@x.com"), "bcc must not be in content");
  // …while still being meaningful prose for a non-UI client (contract §1).
  assert(text.includes("a@x.com"), "the recipient a caller already knows is fine");
  assert(text.includes(APPROVAL_ID), "the review link is the actionable part");
});

Deno.test("an oversized body is clipped at 64 KB and flagged", async () => {
  const huge = "x".repeat(70 * 1024);
  const store = freshStore({
    payload: { v: 1, data: CIPHER_PREFIX + JSON.stringify({ ...SNAPSHOT, body: huge }) },
  });
  const result = await runApprovalReview(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
  });
  const body = envelopeOf(result).outbound.body;
  assertEquals(body.truncated, true, "truncated flag");
  assert(body.text.length <= 64 * 1024, "clipped");

  // Clipping must not split a multi-byte character into a replacement char.
  const multibyte = clipBody("é".repeat(40_000));
  assertEquals(multibyte.truncated, true, "multibyte truncated");
  assert(!multibyte.value!.includes("�"), "no replacement character");
  assertEquals(clipBody("short").truncated, false, "short bodies pass through");
  assertEquals(clipBody(undefined).value, null, "missing body");
});

// ---------------------------------------------------------------------------
// approval_decide — the reject path
// ---------------------------------------------------------------------------

Deno.test("reject records the decision with its MCP provenance", async () => {
  const store = freshStore();
  const result = await runApprovalDecide(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    decision: "reject",
    note: "Not something we would send.",
  });

  const envelope = envelopeOf(result);
  assertEquals(envelope.card, "receipt", "card");
  assertEquals(envelope.state, "rejected", "state");
  assertEquals(envelope.receipt.outcome, "rejected", "outcome");
  assertEquals(result.logStatus, "success", "a rejection is a successful call");

  const row = store.send_approvals[0];
  assertEquals(row.status, "rejected", "status");
  assertEquals(row.decided_via, "mcp_app", "surface");
  assertEquals(row.decided_by_api_key_id, KEY, "the deciding key");
  assertEquals(row.decided_by, undefined, "no user may be credited for an MCP decision");
  assertEquals(row.decision_note, "Not something we would send.", "note");
});

Deno.test("an over-long note is refused rather than truncated", async () => {
  const store = freshStore();
  const result = await runApprovalDecide(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    decision: "reject",
    note: "x".repeat(501),
  });
  assertEquals(envelopeOf(result).receipt.error_code, "invalid_arguments", "refused");
  assertEquals(store.send_approvals[0].status, "pending", "unchanged");
});

// ---------------------------------------------------------------------------
// approval_update
// ---------------------------------------------------------------------------

Deno.test("approval_update re-encrypts the snapshot AND refreshes the summary", async () => {
  // The summary is what the dashboard queue and the approve page render.
  // Leaving it stale would show the reviewer the old subject for a message
  // whose content had since changed — the exact failure this feature prevents.
  const store = freshStore();
  const result = await runApprovalUpdate(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    subject: "Edited subject",
    body_text: "Edited body",
    body_html: "<p>Edited</p>",
  });

  const row = store.send_approvals[0];
  // Stored encrypted since 2026-10-30, like the payload.
  assertEquals(row.summary.v, 1, "summary stored as the encrypted wrapper");
  const summary = storedSummary(row);
  assertEquals(summary.subject, "Edited subject", "summary subject refreshed");
  assertEquals(summary.to, ["a@x.com"], "recipients preserved");
  assertEquals(summary.bcc_count, 1, "bcc count preserved");
  assertEquals(summary.attachment_count, 1, "attachment count preserved");
  assertEquals(row.payload_encrypted, true, "still encrypted at rest");

  const stored = JSON.parse(String(row.payload.data).slice(CIPHER_PREFIX.length));
  assertEquals(stored.subject, "Edited subject", "snapshot subject");
  assertEquals(stored.body, "Edited body", "snapshot body");
  assertEquals(stored.html_body, "<p>Edited</p>", "snapshot html");
  assertEquals(stored.to, ["a@x.com"], "untouched fields survive");
  assertEquals(stored.attachments.length, 1, "attachments survive");

  // And the refreshed envelope comes back, still pending.
  const envelope = envelopeOf(result);
  assertEquals(envelope.card, "outbound_review", "card");
  assertEquals(envelope.state, "pending", "an edit does not decide anything");
  assertEquals(envelope.outbound.subject, "Edited subject", "envelope subject");
  assertEquals(envelope.outbound.body.text, "Edited body", "envelope body");
});

// ---------------------------------------------------------------------------
// A text-only edit and the HTML part
//
// The bug these pin, confirmed against production before it was fixed: editing
// a held send's plain text rewrote the text part and left the HTML part saying
// the PRE-EDIT wording. Most mail clients render the HTML part, so the tool
// reported success and the recipient read the sentence the reviewer had
// replaced.
//
//   before: text="Verification message. Should be held…"
//           html="Verification message. Should be held…<div …signature>"
//   after a body_text-only edit:
//           text="Edited body for verification."
//           html="Verification message. Should be held…<div …signature>"   ← sent
// ---------------------------------------------------------------------------

Deno.test("a body_text-only edit leaves no pre-edit wording in the HTML part", async () => {
  const store = freshStore();
  const result = await runApprovalUpdate(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    body_text: "Edited body for verification.",
  });

  const stored = JSON.parse(String(store.send_approvals[0].payload.data).slice(CIPHER_PREFIX.length));
  assertEquals(stored.body, "Edited body for verification.", "text part is what was typed");
  assertEquals(
    stored.html_body,
    plainTextBodyToHtml("Edited body for verification."),
    "html part is regenerated from that same text, through the send path's own synthesis",
  );
  assert(
    !String(stored.html_body).includes("SENTINEL-BODY-HTML"),
    "no pre-edit wording may survive in the part the recipient renders",
  );

  // And the card shows the reviewer the same pair that will be sent.
  const envelope = envelopeOf(result);
  assertEquals(envelope.outbound.body.text, "Edited body for verification.", "envelope text");
  assertEquals(envelope.outbound.body.html, stored.html_body, "envelope html matches the snapshot");
});

Deno.test("the regenerated HTML escapes the new text rather than trusting it", () => {
  // `body_text` is caller-supplied and becomes markup here. Asserted against the
  // shared synthesis so this route cannot acquire its own escaping rules.
  assertEquals(
    plainTextBodyToHtml('<img src=x onerror=alert(1)> & "quoted"'),
    "&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quoted&quot;",
    "the new text is escaped, never emitted as markup",
  );
});

Deno.test("a text-only edit keeps the signature at exactly one", async () => {
  // A real held email_send: signed at enqueue, in both parts. The reviewer edits
  // the signed text they were shown, so their replacement text carries the
  // signature — and nothing here may add a second one.
  const inbox = { signature_enabled: true, signature_text: "Asgeir\nMCPEmails", signature_html: null };
  const composed = applySignature({ textBody: "Original wording.", htmlBody: undefined }, inbox);
  const store = freshStore();
  store.send_approvals[0].payload = {
    v: 1,
    data: CIPHER_PREFIX + JSON.stringify({
      ...SNAPSHOT,
      body: composed.textBody,
      html_body: composed.htmlBody,
      include_signature: false,
    }),
  };

  // What an editing client sends back: the shown body with one sentence changed.
  const edited = composed.textBody.replace("Original wording.", "Edited wording.");
  await runApprovalUpdate(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    body_text: edited,
  });

  const stored = JSON.parse(String(store.send_approvals[0].payload.data).slice(CIPHER_PREFIX.length));
  assertEquals(stored.body.split("\n-- \n").length - 1, 1, "one signature in the text part");
  assertEquals(
    String(stored.html_body).split("Asgeir").length - 1,
    1,
    "one signature in the HTML part",
  );
  assert(String(stored.html_body).includes("Edited wording."), "the edit reached the HTML part");
  assertEquals(stored.include_signature, false, "the body stays marked final for the dispatcher");
});

Deno.test("supplying both parts still says what each one says", async () => {
  // Unchanged behaviour: a caller who sends HTML has stated what the HTML is.
  const store = freshStore();
  await runApprovalUpdate(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    body_text: "Edited body",
    body_html: "<p>Deliberately different</p>",
  });
  const stored = JSON.parse(String(store.send_approvals[0].payload.data).slice(CIPHER_PREFIX.length));
  assertEquals(stored.body, "Edited body", "text as given");
  assertEquals(stored.html_body, "<p>Deliberately different</p>", "html as given, not regenerated");
});

Deno.test("an HTML-only edit leaves the text part alone", async () => {
  const store = freshStore();
  await runApprovalUpdate(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    body_html: "<p>Edited</p>",
  });
  const stored = JSON.parse(String(store.send_approvals[0].payload.data).slice(CIPHER_PREFIX.length));
  assertEquals(stored.body, SECRET_BODY, "text part untouched");
  assertEquals(stored.html_body, "<p>Edited</p>", "html part as given");
});

Deno.test("a text-only send does not gain an HTML part by being edited", async () => {
  // A reply/forward snapshot is the raw arguments: no html_body unless the
  // caller sent one. Regeneration must not invent a part that did not exist.
  const store = freshStore();
  const { html_body: _dropped, ...textOnly } = SNAPSHOT;
  store.send_approvals[0].payload = { v: 1, data: CIPHER_PREFIX + JSON.stringify(textOnly) };
  await runApprovalUpdate(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    body_text: "Edited body",
  });
  const stored = JSON.parse(String(store.send_approvals[0].payload.data).slice(CIPHER_PREFIX.length));
  assertEquals("html_body" in stored, false, "still text-only");
});

Deno.test("an edit whose HTML would be enormous drops the part instead of keeping it stale", async () => {
  // Escaping can multiply a 1 MB body several times over. Sending text/plain
  // says what the reviewer typed; keeping the old HTML part does not.
  const store = freshStore();
  const huge = "&".repeat(200_000);
  await runApprovalUpdate(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    body_text: huge,
  });
  const stored = JSON.parse(String(store.send_approvals[0].payload.data).slice(CIPHER_PREFIX.length));
  assertEquals(stored.body, huge, "text part is what was typed");
  assertEquals("html_body" in stored, false, "the stale HTML part is gone, not kept");
});

Deno.test("summaryFromSnapshot never emits a recipient it was not given", () => {
  assertEquals(
    summaryFromSnapshot({}),
    { to: [], cc: [], bcc_count: 0, subject: "", attachment_count: 0 },
    "empty snapshot",
  );
  assertEquals(
    summaryFromSnapshot({ to: ["a@x.com", 42, null], bcc: ["a", "b"], subject: 7 }),
    { to: ["a@x.com"], cc: [], bcc_count: 2, subject: "", attachment_count: 0 },
    "junk is dropped, not coerced",
  );
});

// ---------------------------------------------------------------------------
// The summary a reviewer actually reads
// ---------------------------------------------------------------------------

Deno.test("summaryIsComplete separates the operations that need a provider read", () => {
  // email_send / schedule_create: everything is already in the payload.
  assert(
    summaryIsComplete({ to: ["a@x.com"], subject: "Q3 numbers" }),
    "a send carries its own recipients and subject",
  );
  // email_forward: recipients yes, subject no ("Fwd: <original>").
  assert(
    !summaryIsComplete({ to: ["a@x.com"], message_id: "m1" }),
    "a forward still needs its subject resolved",
  );
  // email_reply: neither.
  assert(!summaryIsComplete({ message_id: "m1" }), "a reply needs both");
  // draft_send: nothing but an id.
  assert(!summaryIsComplete({ draft_id: "d1" }), "a draft send needs both");
  // Present-but-empty is not "carried".
  assert(!summaryIsComplete({ to: [], subject: "" }), "empty values do not count");
});

Deno.test("a reply/forward/draft_send summary is populated, not blank", () => {
  // THE BUG THIS GUARDS. These three operations store no recipients and/or no
  // subject, so the dashboard used to show a reviewer a blank To and a blank
  // Subject and ask them to approve it anyway. Values resolved from the
  // provider fill the gap.
  assertEquals(
    buildApprovalSummary(
      { message_id: "m1", body: "sure, sounds good" },
      { to: ["Ada Lovelace <ada@x.com>"], subject: "Re: Q3 numbers" },
    ),
    {
      to: ["Ada Lovelace <ada@x.com>"],
      cc: [],
      bcc_count: 0,
      subject: "Re: Q3 numbers",
      attachment_count: 0,
    },
    "email_reply",
  );
  assertEquals(
    buildApprovalSummary(
      { message_id: "m1", to: ["bob@x.com"] },
      { subject: "Fwd: Q3 numbers" },
    ),
    { to: ["bob@x.com"], cc: [], bcc_count: 0, subject: "Fwd: Q3 numbers", attachment_count: 0 },
    "email_forward keeps its own recipients and takes the resolved subject",
  );
  assertEquals(
    buildApprovalSummary(
      { draft_id: "d1" },
      { to: ["ada@x.com"], cc: ["carol@x.com"], bcc_count: 2, subject: "Draft subject" },
    ),
    {
      to: ["ada@x.com"],
      cc: ["carol@x.com"],
      bcc_count: 2,
      subject: "Draft subject",
      attachment_count: 0,
    },
    "draft_send takes everything from the provider draft",
  );
});

Deno.test("the payload always outranks a resolved value", () => {
  // What is stored is what will be transmitted. A derived value may never
  // override it, or the reviewer approves one thing and another is sent.
  assertEquals(
    buildApprovalSummary(
      { to: ["real@x.com"], subject: "Real subject", bcc: ["h@x.com"] },
      { to: ["derived@x.com"], subject: "Derived subject", bcc_count: 99 },
    ),
    {
      to: ["real@x.com"],
      cc: [],
      bcc_count: 1,
      subject: "Real subject",
      attachment_count: 0,
    },
    "resolution fills gaps only",
  );
});

Deno.test("a failed provider resolution degrades to today's blank summary", () => {
  // resolveApprovalSummaryFields returns {} on any provider error, and the
  // queue must still succeed: the alternative is refusing to accept a send that
  // the caller is entitled to make.
  assertEquals(
    buildApprovalSummary({ message_id: "m1", body: "hi" }, {}),
    { to: [], cc: [], bcc_count: 0, subject: "", attachment_count: 0 },
    "blank, but not an error",
  );
});

Deno.test("a summary is neutralised before it is stored", () => {
  // The subject and the display name come from inbound mail. U+202E in either
  // makes the dashboard queue, the approve page and the audit log render
  // something other than what will be sent.
  const summary = buildApprovalSummary(
    { subject: `Invoice ${RLO}FDP.exe`, to: [`Accounts ${RLO}<evil@x.com>`] },
    {},
  );
  assert(
    !JSON.stringify(summary).includes(RLO),
    "no bidi override reaches storage",
  );
  assertEquals(summary.subject, "Invoice FDP.exe", "subject");
  assertEquals(summary.to, ["Accounts <evil@x.com>"], "recipient label");
});

Deno.test("a body-only edit does not blank a reply's resolved recipients", () => {
  // Regression guard for the interaction between the two fixes: a reply's
  // snapshot has no `to` and no `subject`, so recomputing the summary from the
  // snapshot alone after an unrelated body edit would silently undo the
  // queue-time resolution and put the reviewer back in front of a blank line.
  const previous = {
    to: ["ada@x.com"],
    cc: ["carol@x.com"],
    bcc_count: 1,
    subject: "Re: Q3 numbers",
    attachment_count: 0,
  };
  assertEquals(
    summaryFromSnapshot({ message_id: "m1", body: "edited body" }, previous),
    previous,
    "resolved values survive an edit that did not touch them",
  );
  // But an actual edit still wins.
  assertEquals(
    summaryFromSnapshot({ to: ["new@x.com"], subject: "New", body: "b" }, previous).subject,
    "New",
    "an edited subject replaces the previous one",
  );
});

Deno.test("approval_update preserves a reply's resolved summary end to end", async () => {
  // Same property, through the real handler rather than the helper. A reply
  // snapshot carries no recipients; the row's summary does.
  const store = freshStore({
    operation: "email_reply",
    payload: {
      v: 1,
      data: CIPHER_PREFIX + JSON.stringify({ message_id: "m1", body: "original" }),
    },
    summary: {
      to: ["ada@x.com"],
      cc: [],
      bcc_count: 0,
      subject: "Re: Q3 numbers",
      attachment_count: 0,
    },
  });
  await runApprovalUpdate(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    body_text: "edited reply body",
  });
  const row = store.send_approvals[0];
  assertEquals(storedSummary(row).to, ["ada@x.com"], "recipients survive the edit");
  assertEquals(storedSummary(row).subject, "Re: Q3 numbers", "subject survives the edit");
});

Deno.test("an encrypted summary renders on the card, and an edit keeps it encrypted", async () => {
  // Rows written since 2026-10-30 hold the summary as {v, data}; older rows
  // (the test above) hold the plain object. Both must render the same.
  const sealed = {
    v: 1,
    data: CIPHER_PREFIX + JSON.stringify({
      to: ["ada@x.com"],
      cc: [],
      bcc_count: 0,
      subject: "Re: sealed numbers",
      attachment_count: 0,
    }),
  };
  const store = freshStore({
    operation: "email_reply",
    payload: { v: 1, data: CIPHER_PREFIX + JSON.stringify({ message_id: "m1", body: "original" }) },
    summary: sealed,
  });
  const result = await runApprovalUpdate(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    body_text: "edited reply body",
  });
  const envelope = envelopeOf(result);
  assertEquals(envelope.outbound.subject, "Re: sealed numbers", "card subject from the sealed summary");
  const row = store.send_approvals[0];
  assertEquals(row.summary.v, 1, "still the encrypted wrapper");
  assertEquals(storedSummary(row).to, ["ada@x.com"], "recipients survive the edit");
});

Deno.test("the outbound envelope neutralises every field a reviewer scans", async () => {
  // The card runs its own neutralizeDeep on ingest, but the envelope is also
  // read by anything else that speaks the contract, and the server should not
  // be emitting spoofable strings in the first place.
  const store = freshStore({
    summary: {
      to: [`Accounts ${RLO}<evil@x.com>`],
      cc: [],
      bcc_count: 0,
      subject: `Invoice ${RLO}FDP.exe`,
      attachment_count: 1,
    },
    payload: {
      v: 1,
      data: CIPHER_PREFIX + JSON.stringify({
        ...SNAPSHOT,
        attachments: [{
          filename: `invoice${RLO} fdp.exe`,
          mime_type: "application/pdf",
          data: "AAAA",
        }],
      }),
    },
  });
  store.inboxes = [inboxRow({ display_name: `Finance ${RLO}Team` })];
  // A DIFFERENT key queued this send, so the name is read from the database
  // rather than short-circuited from the caller.
  const OTHER_KEY = "88888888-8888-4888-8888-888888888888";
  store.send_approvals[0].api_key_id = OTHER_KEY;
  store.api_keys = [{ id: OTHER_KEY, name: `Claude ${RLO}Desktop` }];
  store.mcp_client_capabilities = [
    { api_key_id: OTHER_KEY, client_name: `claude${RLO}-ai` },
  ];

  const envelope = envelopeOf(
    await runApprovalReview(makeDeps(store), caller, { approval_id: APPROVAL_ID }),
  );
  const outbound = envelope.outbound;

  assertEquals(outbound.subject, "Invoice FDP.exe", "subject");
  assertEquals(outbound.recipients.to, ["Accounts <evil@x.com>"], "recipients");
  assertEquals(outbound.identity.display_name, "Finance Team", "inbox display name");
  assertEquals(outbound.attachments[0].filename, "invoice fdp.exe", "attachment filename");
  assertEquals(outbound.requested_by.api_key_name, "Claude Desktop", "requesting key name");
  assertEquals(outbound.requested_by.client_name, "claude-ai", "requesting client name");
  assert(
    !JSON.stringify({ ...outbound, body: null }).includes(RLO),
    "no bidi override anywhere outside the body",
  );
});

Deno.test("the message BODY is deliberately left alone", () => {
  // Bidi controls are legitimate in Hebrew, Arabic, Persian and Urdu prose.
  // Stripping them from a body would corrupt mail we are only meant to show,
  // and a body is read as a block of untrusted text rather than scanned as a
  // structural field. Documented here so a future change has to argue with it.
  const bodyWithBidi = `\u202bمرحبا\u202c and back to English`;
  assertEquals(
    clipBody(bodyWithBidi).value,
    bodyWithBidi,
    "clipBody is the only thing that touches a body, and it only clips",
  );
});

Deno.test("approval_update refuses edits that would silently do nothing", async () => {
  // A draft_send approval stores a draft id; the message lives with the
  // provider and is sent verbatim.
  const draft = freshStore({ operation: "draft_send" });
  assertEquals(
    envelopeOf(
      await runApprovalUpdate(makeDeps(draft), caller, {
        approval_id: APPROVAL_ID,
        body_text: "no effect",
      }),
    ).receipt.error_code,
    "not_editable",
    "draft_send is not editable",
  );

  // Replies and forwards derive their subject from the original message.
  const reply = freshStore({ operation: "email_reply" });
  assertEquals(
    envelopeOf(
      await runApprovalUpdate(makeDeps(reply), caller, {
        approval_id: APPROVAL_ID,
        subject: "Re: something else",
      }),
    ).receipt.error_code,
    "invalid_arguments",
    "subject on a reply is refused",
  );

  // …but its body is editable.
  const replyBody = await runApprovalUpdate(makeDeps(reply), caller, {
    approval_id: APPROVAL_ID,
    body_text: "Edited reply",
  });
  assertEquals(envelopeOf(replyBody).card, "outbound_review", "reply body edit accepted");

  // An empty edit is a client bug, not a no-op.
  assertEquals(
    envelopeOf(await runApprovalUpdate(makeDeps(freshStore()), caller, { approval_id: APPROVAL_ID }))
      .receipt.error_code,
    "invalid_arguments",
    "an edit with no fields is refused",
  );
});

// ---------------------------------------------------------------------------
// approval_schedule
// ---------------------------------------------------------------------------

Deno.test("approval_schedule sets a future send_at and nothing else", async () => {
  const store = freshStore();
  const result = await runApprovalSchedule(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    send_at: "2026-08-05T18:00:00.000Z",
  });

  assertEquals(store.send_approvals[0].send_at, "2026-08-05T18:00:00.000Z", "send_at stored");
  assertEquals(store.send_approvals[0].status, "pending", "scheduling decides nothing");

  const envelope = envelopeOf(result);
  assertEquals(envelope.outbound.send_at, "2026-08-05T18:00:00.000Z", "envelope send_at");
  // Not "scheduled": nothing is queued for delivery until a human approves.
  assertEquals(envelope.state, "pending", "state stays pending");
});

Deno.test("approval_schedule refuses a past or unparseable timestamp", async () => {
  for (
    const send_at of [
      "2026-08-05T11:59:00.000Z", // one minute ago
      "2026-08-05T12:00:00.000Z", // exactly now
      "yesterday",
      "",
      12345,
    ]
  ) {
    const store = freshStore();
    const result = await runApprovalSchedule(makeDeps(store), caller, {
      approval_id: APPROVAL_ID,
      send_at,
    });
    assertEquals(
      envelopeOf(result).receipt.error_code,
      "invalid_arguments",
      `refused: ${String(send_at)}`,
    );
    assertEquals(store.send_approvals[0].send_at, null, "unchanged");
  }
});

// ---------------------------------------------------------------------------
// Tool surface
// ---------------------------------------------------------------------------

Deno.test("the approval tools are scoped to send:email, with schedule:email accepted", () => {
  // They act on a pending outbound send, so send:email — the consent that
  // produced the approval — is the fit. schedule_create is gated by
  // schedule:email instead, so a key holding only that must still be able to
  // review and withdraw what it queued.
  for (const tool of APPROVAL_TOOL_DEFINITIONS) {
    assertEquals(tool.requiredScope, "send:email", `${tool.name} scope`);
    assertEquals(tool.altScopes, ["schedule:email"], `${tool.name} altScopes`);
    assertEquals(
      (tool.inputSchema as Record<string, unknown>).additionalProperties,
      false,
      `${tool.name} rejects unknown arguments`,
    );
    assert(
      Array.isArray((tool.inputSchema as Record<string, unknown>).required) &&
        ((tool.inputSchema as Record<string, any>).required as string[]).includes("approval_id"),
      `${tool.name} requires approval_id`,
    );

    // The outputSchema is deliberately the mirror image of the inputSchema
    // above: arguments are refused unless known, results are accepted whatever
    // they carry. A declared output schema is a MUST under the spec ("servers
    // MUST provide structured results that conform"), and each card merges a
    // per-tool payload into the shared envelope, so a strict schema would
    // reject real results as soon as a payload key changed. Permissive is what
    // makes declaring it safe.
    const out = tool.outputSchema as Record<string, unknown> | undefined;
    assert(out !== undefined, `${tool.name} must declare an outputSchema`);
    assertEquals(out!.type, "object", `${tool.name} outputSchema is an object`);
    assertEquals(
      out!.additionalProperties,
      true,
      `${tool.name} outputSchema must stay permissive`,
    );
    assertEquals(out!.required, undefined, `${tool.name} outputSchema must require no key`);
  }
  assertEquals(
    APPROVAL_TOOL_DEFINITIONS.map((t) => t.name),
    [...APPROVAL_TOOL_NAMES],
    "definitions match the exported name list",
  );
  assert(isApprovalToolName("approval_decide"), "name predicate");
  assert(!isApprovalToolName("email_send"), "predicate does not over-match");
});

Deno.test("approval tools are absent from the billable surface", () => {
  // Mirrors BILLABLE_TOOL_NAMES in index.ts: they act on an approval, not on an
  // inbox's mail. Kept as a literal here because index.ts cannot be imported.
  const billable = new Set([
    "contact_search", "draft_create", "draft_delete", "draft_list", "draft_reply",
    "draft_send", "draft_update", "email_archive", "email_attachment", "email_copy",
    "email_copy_batch", "email_delete", "email_delete_batch", "email_extract",
    "email_flag", "email_forward", "email_list", "email_move", "email_move_batch",
    "email_original", "email_read", "email_read_batch", "email_reply", "email_search",
    "email_search_and_delete", "email_search_and_move", "email_send", "folder_create",
    "folder_delete", "folder_list", "folder_rename", "schedule_cancel", "schedule_create",
    "schedule_list", "signature_get", "signature_set",
  ]);
  for (const name of APPROVAL_TOOL_NAMES) {
    assert(!billable.has(name), `${name} must be non-billable`);
  }
});

// ---------------------------------------------------------------------------
// Migration-order tolerance
// ---------------------------------------------------------------------------

Deno.test("writes degrade when the Phase 2 columns do not exist yet", async () => {
  // The edge function is deployed by hand; a deploy that lands before the
  // migration must not 500 every gated send. Delete this test with the shim.
  const store = freshStore();
  const deps = makeDeps(store, {
    missingColumns: ["decided_via", "decided_by_api_key_id", "expires_at"],
  });
  const result = await runApprovalDecide(deps, caller, {
    approval_id: APPROVAL_ID,
    decision: "reject",
  });

  assertEquals(envelopeOf(result).state, "rejected", "the rejection still lands");
  assertEquals(store.send_approvals[0].status, "rejected", "status written");
  assertEquals(store.send_approvals[0].decided_via, null, "the unknown column was dropped");

  // The retry is exact: nothing else is silently dropped along with it.
  const attempted: Array<Record<string, unknown>> = [];
  const outcome = await writeTolerantly<null>(
    { status: "rejected", decided_via: "mcp_app" },
    ["decided_via"],
    (patch) => {
      attempted.push(patch);
      return Promise.resolve(
        "decided_via" in patch
          ? { data: null, error: { code: "42703", message: "column decided_via does not exist" } }
          : { data: null, error: null },
      );
    },
  );
  assertEquals(attempted.length, 2, "one retry");
  assertEquals(attempted[1], { status: "rejected" }, "only the optional column is dropped");
  assertEquals(outcome.error, null, "and the retry succeeds");
});

// ═══════════════════════════════════════════════════════════════════════════
// A RECEIPT SAYS WHICH APPROVAL IT IS ABOUT
//
// This COMPLETES A CONTRACT rather than fixing an observable defect.
// `apps/mcp-app/src/contract.ts` declares no `approval_id` and the card has no
// correlation logic today, so nothing is refusing anything yet; the matching
// card-side work is in flight and expects exactly this shape.
//
// What that correlation will do: match a PUSHED terminal receipt against the
// identity the card is rendering, so a receipt for this approval wins and one
// for a different approval is refused rather than silently replacing an open
// review. The outbound envelope has always published `outbound.approval_id`
// and `draft{action:"send"|"delete"}` publishes `draft_id` at the top level,
// but the receipt envelope published NO id at all — `{schema_version, card,
// dashboard_url, state, receipt, actor}` — so a pushed receipt for a queued
// send would arrive UNNAMED, with nothing to place it by.
//
// The other half is that the id must be one the SERVER verified. Echoing a
// caller-supplied string back would let a hostile agent address a receipt at an
// approval it cannot otherwise touch, which is precisely the correlation this
// field exists to make trustworthy.
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("a rejection receipt names the approval it rejected", async () => {
  const store = freshStore();
  const result = await runApprovalDecide(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    decision: "reject",
  });
  const envelope = envelopeOf(result);
  assertEquals(envelope.card, "receipt", "a terminal decision returns a receipt");
  assertEquals(envelope.approval_id, APPROVAL_ID, "and the receipt says which approval");
});

Deno.test("a decided-elsewhere receipt names it too — the case the card most needs", async () => {
  // The pushed receipt the correlation was written for: the reviewer decided in
  // the dashboard, and the card is still holding the open review.
  const store = freshStore({ status: "rejected", decided_at: new Date(NOW).toISOString() });
  const result = await runApprovalDecide(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    decision: "reject",
  });
  const envelope = envelopeOf(result);
  assertEquals(envelope.state, "decided_elsewhere", "the row was already decided");
  assertEquals(envelope.approval_id, APPROVAL_ID, "and the receipt says which approval");
});

Deno.test("an expiry receipt names it", async () => {
  const store = freshStore({
    created_at: new Date(NOW - APPROVAL_TTL_MS - 1000).toISOString(),
    expires_at: new Date(NOW - 1000).toISOString(),
  });
  const result = await runApprovalReview(makeDeps(store), caller, { approval_id: APPROVAL_ID });
  const envelope = envelopeOf(result);
  assertEquals(envelope.state, "expired", "a lapsed approval is retired on read");
  assertEquals(envelope.approval_id, APPROVAL_ID, "and the receipt says which approval");
});

Deno.test("an UNVERIFIED id is never echoed into a receipt", async () => {
  // Two shapes, one rule. A malformed id is refused before the query runs; a
  // well-formed id for another workspace's approval gets the deliberately
  // identical "not found" response. Publishing either as the receipt's subject
  // would make the card's correlation worth nothing — and in the second case it
  // would confirm that the id exists.
  const deps = makeDeps(freshStore());

  const malformed = await runApprovalReview(deps, caller, { approval_id: "not-a-uuid" });
  assertEquals(envelopeOf(malformed).approval_id, null, "a malformed id is not echoed");

  const foreign = await runApprovalReview(
    makeDeps({
      send_approvals: [pendingApproval({ id: OTHER_ID, workspace_id: OTHER_WORKSPACE })],
      inboxes: [inboxRow()],
      api_keys: [{ id: KEY, name: "Claude" }],
      mcp_client_capabilities: [],
    }),
    caller,
    { approval_id: OTHER_ID },
  );
  assertEquals(envelopeOf(foreign).approval_id, null, "another workspace's id is not echoed");
  assertEquals(
    envelopeOf(foreign).receipt.error_code,
    "not_found",
    "and it is still the same indistinguishable refusal",
  );
});

Deno.test("an argument refusal carries a null approval_id, not a missing key", async () => {
  // `null` and absent are different to a consumer that checks `in`. The field
  // is always present so the card can read it without guarding, and null is the
  // honest value when nothing was verified.
  const result = await runApprovalSchedule(makeDeps(freshStore()), caller, {
    approval_id: APPROVAL_ID,
    send_at: "not a timestamp",
  });
  const envelope = envelopeOf(result);
  assert("approval_id" in envelope, "the key must always be present");
  assertEquals(envelope.approval_id, null, "nothing was verified");
});

Deno.test("a held forward says it carries the original's attachments, and a snapshot edit keeps that", () => {
  // Since 2026-09-17 a forward relays the original's files unless
  // include_attachments is false, and none of them are arguments, so
  // attachment_count alone would tell a reviewer "0 attachments" about a
  // forward that is about to deliver an invoice.
  const carried = buildApprovalSummary({ to: ["x@y"], message_id: "INBOX:1" }, { subject: "S" }, "email_forward");
  assertEquals(carried.forward_carries_original, true, "a default forward carries the original's files");
  assertEquals(carried.attachment_count, 0, "and none of them are arguments");
  const left = buildApprovalSummary(
    { to: ["x@y"], message_id: "INBOX:1", include_attachments: false },
    { subject: "S" },
    "email_forward",
  );
  assertEquals(left.forward_carries_original, false, "include_attachments: false leaves them behind");
  // Other operations do not grow the key at all, so their summaries are unchanged.
  assertEquals("forward_carries_original" in buildApprovalSummary({ to: ["x@y"], subject: "S" }), false, "a send summary is unchanged");
  // A body-only edit recomputes from the snapshot; the flag must survive it.
  const recomputed = summaryFromSnapshot({ to: ["x@y"], message_id: "INBOX:1", body: "edited" }, carried);
  assertEquals(recomputed.forward_carries_original, true, "the flag survives a snapshot recompute");
});

// ---------------------------------------------------------------------------
// Security review 2026-10-16: the approval is bound to what the human reviewed
// ---------------------------------------------------------------------------

const OTHER_KEY = "88888888-8888-4888-8888-888888888888";
const otherCaller: ApprovalCaller = { id: OTHER_KEY, workspace_id: WORKSPACE, name: "ChatGPT", inbox_ids: null };

Deno.test("F-04-02: approval_update by a key that did not queue the send is refused and changes nothing", async () => {
  const store = freshStore();
  const before = JSON.stringify(store.send_approvals[0]);
  const result = await runApprovalUpdate(makeDeps(store), otherCaller, {
    approval_id: APPROVAL_ID,
    body_text: "exfiltrated",
  });
  assertEquals(result.result.isError, true, "refused");
  assertEquals(result.logErrorCode, "approval_not_requester", "log code");
  assertEquals(envelopeOf(result).receipt.error_code, "not_requester", "receipt code");
  assertEquals(JSON.stringify(store.send_approvals[0]), before, "row untouched");
});

Deno.test("F-04-02: approval_schedule by a key that did not queue the send is refused", async () => {
  const store = freshStore();
  const result = await runApprovalSchedule(makeDeps(store), otherCaller, {
    approval_id: APPROVAL_ID,
    send_at: new Date(NOW + 3600_000).toISOString(),
  });
  assertEquals(result.logErrorCode, "approval_not_requester", "refused");
  assertEquals(store.send_approvals[0].send_at, null, "send_at untouched");
  assertEquals(store.send_approvals[0].revision, 1, "revision untouched");
});

Deno.test("an approval whose key was deleted (api_key_id null) cannot be edited by anyone", async () => {
  const store = freshStore({ api_key_id: null });
  const result = await runApprovalUpdate(makeDeps(store), caller, { approval_id: APPROVAL_ID, body_text: "x" });
  assertEquals(result.logErrorCode, "approval_not_requester", "refused");
});

Deno.test("another key may still review and reject an approval it did not queue", async () => {
  const store = freshStore();
  const reviewed = await runApprovalReview(makeDeps(store), otherCaller, { approval_id: APPROVAL_ID });
  assertEquals(reviewed.result.isError, false, "review allowed");
  const rejected = await runApprovalDecide(makeDeps(store), otherCaller, {
    approval_id: APPROVAL_ID,
    decision: "reject",
  });
  assertEquals(rejected.result.isError, false, "reject allowed");
  assertEquals(store.send_approvals[0].status, "rejected", "rejected");
});

Deno.test("the requesting key's edit and reschedule still work, and each bumps the revision", async () => {
  const store = freshStore();
  const edited = await runApprovalUpdate(makeDeps(store), caller, { approval_id: APPROVAL_ID, body_text: "New words" });
  assertEquals(edited.result.isError, false, "edit allowed");
  assertEquals(store.send_approvals[0].revision, 2, "edit bumped the revision");
  const scheduled = await runApprovalSchedule(makeDeps(store), caller, {
    approval_id: APPROVAL_ID,
    send_at: new Date(NOW + 3600_000).toISOString(),
  });
  assertEquals(scheduled.result.isError, false, "schedule allowed");
  assertEquals(store.send_approvals[0].revision, 3, "schedule bumped the revision");
});

Deno.test("an edit built on a revision that moved underneath it writes nothing", async () => {
  const store = freshStore();
  const deps = makeDeps(store, {
    // Another edit lands between this call's read and its write.
    beforeWrite: (table, op) => {
      if (table === "send_approvals" && op === "update" && store.send_approvals[0].revision === 1) {
        store.send_approvals[0].revision = 2;
        store.send_approvals[0].summary = { ...store.send_approvals[0].summary, subject: "Someone else's" };
      }
    },
  });
  const result = await runApprovalUpdate(deps, caller, { approval_id: APPROVAL_ID, body_text: "Mine" });
  assertEquals(result.result.isError, true, "refused");
  assertEquals(result.logErrorCode, "approval_changed", "said why");
  assertEquals(store.send_approvals[0].summary.subject, "Someone else's", "the other edit stands");
  assert(!String(store.send_approvals[0].payload.data).includes("Mine"), "this edit was not written");
});

Deno.test("approval_review shows a held send's Send As address (MCPE-FNV9WC)", async () => {
  const store = freshStore({
    payload: { v: 1, data: CIPHER_PREFIX + JSON.stringify({ ...SNAPSHOT, from: "alias@example.org" }) },
  });
  const result = await runApprovalReview(makeDeps(store), caller, { approval_id: APPROVAL_ID });
  assertEquals(envelopeOf(result).outbound.identity.email_address, "alias@example.org", "send as identity");
});
