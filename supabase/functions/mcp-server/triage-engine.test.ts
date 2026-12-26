// ---------------------------------------------------------------------------
// Unattended triage engine tests.
//
// The properties under test are the ones that decide whether it is safe to let
// this thing touch a mailbox with nobody watching:
//
//   * the dedupe ledger is consulted BEFORE the action, and a losing claim
//     really does prevent the provider call (not merely record a different
//     outcome afterwards);
//   * a draft_reply template cannot be made to interpolate message body content,
//     and a subject the attacker controls cannot smuggle a second substitution;
//   * delete-shaped actions are refused by name, with an error that says why;
//   * the lease is claimed by compare-and-set, and a stale lease is failed
//     forward rather than re-run.
//
// The engine takes its store and every provider seam as injected dependencies
// (`TriageDeps`), so "what would actually have been done to the mailbox" is
// directly observable here rather than inferred. index.ts cannot be imported by
// a test (it calls Deno.serve and builds a service-role client at module load).
//
// Run: deno test supabase/functions/mcp-server/
// ---------------------------------------------------------------------------

// deno-lint-ignore-file no-explicit-any

import { parsePermanentFlags } from "./imap-client.ts";
import { IMAP_ALIAS_ALTERNATE_NAMES } from "./imap-folder-target.ts";
import { isForbiddenMoveDestination, purgedRoleFromFlags } from "./triage-forbidden-destinations.ts";
import {
  labelTargetFor,
  MAX_IMAP_KEYWORD_CHARS,
  mergeOutlookCategories,
  normalizeImapKeyword,
  permanentFlagsAllowKeyword,
} from "./label-target.ts";
import {
  approvalWindowText,
  checkTriageAuthority,
  forwardApprovalWhere,
  handleTriageDispatch,
  isPastMail,
  MAX_RULES_PER_INVOCATION,
  nextRunAtIso,
  narrowFilterToStart,
  ruleStartMs,
  TRIAGE_SCAN_MAX_MATCHES,
  redactForRunLog,
  renderTriageTemplate,
  reportedActionErrorCode,
  runTriageRule,
  TRIAGE_MAX_FORWARD_RECIPIENTS,
  TRIAGE_RUN_ERROR_DESTINATION_MISSING,
  TRIAGE_DISPATCH_FANOUT,
  TRIAGE_STALE_LEASE_MS,
  TRIAGE_STOP_REASON_TIME_BUDGET,
  type TriageActionOutcome,
  type TriageApiKey,
  type TriageDeps,
  type TriageInbox,
  type TriageKeyGrant,
  type TriageMatch,
  type TriageRuleRow,
  type TriageStore,
  validateAutomationBody,
  validateTriageAction,
  validateTriageFilter,
  validateTriageInterval,
  validateTriageMaxMessages,
} from "./triage-engine.ts";
import { ruleQuota } from "./automation-worker.ts";

/** U+202E RIGHT-TO-LEFT OVERRIDE - see text-safety.test.ts. */
const RLO = "‮";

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
// A recording fake store
//
// Faithful where it matters: `claimMessage` really does hold a set and really
// does return false the second time, and `claimNextRule` really does refuse a rule
// whose lease is already held. Those two are the whole safety story.
// ---------------------------------------------------------------------------

interface FakeState {
  seen: Set<string>;
  leases: Map<string, string>;
  /** Rules handed out already: a rule that ran is not due again in the same tick. */
  claimed: Set<string>;
  runs: any[];
  runItems: any[];
  released: any[];
  reclaimed: string[];
  staleLeases: { id: string }[];
  dueRules: TriageRuleRow[];
  apiKey: TriageApiKey | null;
  /** What loadKeyGrant answers. Null = no OAuth chain references this key. */
  keyGrant: TriageKeyGrant | null;
  inbox: TriageInbox | null;
}

function freshState(overrides: Partial<FakeState> = {}): FakeState {
  return {
    seen: new Set(),
    leases: new Map(),
    claimed: new Set(),
    runs: [],
    runItems: [],
    released: [],
    reclaimed: [],
    staleLeases: [],
    dueRules: [],
    apiKey: {
      id: "key-1",
      workspace_id: "ws-1",
      name: "Automations key",
      scopes: ["read:email", "manage:folders", "manage:drafts", "send:email"],
      inbox_ids: null,
      expires_at: null,
      deleted_at: null,
    },
    keyGrant: null,
    inbox: { id: "inbox-1", workspace_id: "ws-1", email_address: "a@b.com", provider: "gmail" },
    ...overrides,
  };
}

function fakeStore(state: FakeState): TriageStore {
  return {
    listStaleLeases: () => Promise.resolve(state.staleLeases),
    reclaimStaleLease: (ruleId) => {
      state.reclaimed.push(ruleId);
      state.leases.delete(ruleId);
      return Promise.resolve();
    },
    // The database's claim in miniature: due once, not leased, mailbox idle.
    claimNextRule: () => {
      const busy = new Set([...state.leases.keys()].map((id) => state.dueRules.find((r) => r.id === id)?.inbox_id));
      const next = state.dueRules.find((r) => !state.claimed.has(r.id) && !state.leases.has(r.id) && !busy.has(r.inbox_id));
      if (!next) return Promise.resolve(null);
      state.claimed.add(next.id);
      state.leases.set(next.id, new Date(0).toISOString());
      return Promise.resolve(next);
    },
    releaseRule: (ruleId, update) => {
      state.leases.delete(ruleId);
      state.released.push({ ruleId, ...update });
      return Promise.resolve();
    },
    createRun: (input) => {
      const id = `run-${state.runs.length + 1}`;
      state.runs.push({ id, status: "running", ...input });
      return Promise.resolve(id);
    },
    finishRun: (runId, update) => {
      const run = state.runs.find((r) => r.id === runId);
      if (run) Object.assign(run, update);
      return Promise.resolve();
    },
    claimMessage: (ruleId, digest) => {
      const composite = `${ruleId}:${digest}`;
      if (state.seen.has(composite)) return Promise.resolve(false);
      state.seen.add(composite);
      return Promise.resolve(true);
    },
    writeRunItem: (input) => {
      state.runItems.push(input);
      return Promise.resolve();
    },
    loadApiKey: () => Promise.resolve(state.apiKey),
    loadKeyGrant: () => Promise.resolve(state.keyGrant),
    loadInbox: () => Promise.resolve(state.inbox),
  };
}

/** A store from before rotation-following existed: no loadKeyGrant at all. */
function storeWithoutGrantLookup(state: FakeState): TriageStore {
  const store = { ...fakeStore(state) };
  delete (store as { loadKeyGrant?: unknown }).loadKeyGrant;
  return store;
}

function fakeRule(overrides: Partial<TriageRuleRow> = {}): TriageRuleRow {
  return {
    id: "rule-1",
    workspace_id: "ws-1",
    inbox_id: "inbox-1",
    api_key_id: "key-1",
    name: "Archive newsletters",
    enabled: true,
    filter: { from: "news@example.com" },
    action: { type: "move", folder: "Newsletters" },
    interval_minutes: 60,
    max_messages_per_run: 25,
    next_run_at: new Date(0).toISOString(),
    running_since: null,
    consecutive_failures: 0,
    ...overrides,
  };
}

function fakeMatch(id: string, overrides: Partial<TriageMatch> = {}): TriageMatch {
  return {
    id,
    subject: "Weekly digest",
    from_name: "News Desk",
    from_email: "news@example.com",
    date: "2026-08-19T09:00:00Z",
    folder: "INBOX",
    ...overrides,
  };
}

/** Records every applyAction call so a test can assert the mailbox was untouched. */
function fakeDeps(
  state: FakeState,
  matches: TriageMatch[],
  applied: { calls: any[] },
  outcome: TriageActionOutcome = { ok: true, undo: { op: "move" } },
  overrides: Partial<TriageDeps> = {},
): TriageDeps {
  return {
    store: fakeStore(state),
    digest: (id) => Promise.resolve(`digest-${id}`),
    encrypt: (text) => Promise.resolve(`enc(${text})`),
    search: () => Promise.resolve(matches),
    // Verified by default: the ordinary case is a folder the provider listed.
    resolveFolder: (_inbox, name) => Promise.resolve({ id: `id-of-${name}`, verified: true }),
    applyAction: (input) => {
      applied.calls.push(input);
      return Promise.resolve(outcome);
    },
    meter: () => Promise.resolve(),
    now: () => 1_000_000,
    ...overrides,
  };
}

/**
 * A clock the test drives, for the wall-clock budget.
 *
 * `runTriageRule` reads the clock several times per message (the deadline
 * check, the action's own start and end), so a clock that advanced on every
 * read would make the budget tests depend on how many times the engine happens
 * to look. This one only moves when the test says so.
 */
function fakeClock(startMs = 1_000_000) {
  let current = startMs;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

// ---------------------------------------------------------------------------
// The dedupe ledger
// ---------------------------------------------------------------------------

Deno.test("a message already in the seen ledger is skipped and never acted on", async () => {
  const state = freshState();
  // Pre-claim the message, as an earlier (or overlapping) run would have.
  state.seen.add("rule-1:digest-msg-a");
  const applied = { calls: [] as any[] };
  const deps = fakeDeps(state, [fakeMatch("msg-a"), fakeMatch("msg-b")], applied);

  const summary = await runTriageRule(deps, fakeRule());

  assertEquals(summary.skipped, 1, "the pre-claimed message counts as skipped");
  assertEquals(summary.processed, 1, "only the unclaimed message is processed");
  assertEquals(applied.calls.length, 1, "the provider is called exactly once");
  assertEquals(
    applied.calls[0].match.id,
    "msg-b",
    "the mailbox is touched ONLY for the message this run actually claimed",
  );

  const skippedItem = state.runItems.find((i) => i.outcome === "skipped_duplicate");
  assert(!!skippedItem, "a skipped_duplicate run item is recorded, not silently dropped");
  assertEquals(skippedItem.message_digest, "digest-msg-a", "the skip names the right message");
});

Deno.test("every action is told which rule it runs for, so a queued forward can record it", async () => {
  const applied = { calls: [] as any[] };
  const rule = fakeRule();
  await runTriageRule(fakeDeps(freshState(), [fakeMatch("msg-a")], applied), rule);
  assertEquals(JSON.stringify(applied.calls[0].rule), JSON.stringify({ id: rule.id, name: rule.name }), "the action gets the rule");
});

Deno.test("re-running the same rule over the same mail acts zero further times", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const matches = [fakeMatch("msg-a"), fakeMatch("msg-b")];

  const first = await runTriageRule(fakeDeps(state, matches, applied), fakeRule());
  assertEquals(first.succeeded, 2, "the first run acts on both messages");

  // The state (and therefore the ledger) is deliberately carried over: this is
  // the re-dispatch case that would otherwise move the same mail twice.
  const second = await runTriageRule(fakeDeps(state, matches, applied), fakeRule());
  assertEquals(second.skipped, 2, "the second run skips both");
  assertEquals(second.processed, 0, "the second run processes nothing");
  assertEquals(applied.calls.length, 2, "the provider was still only ever called twice in total");
});

Deno.test("a run whose matches are all duplicates is 'skipped', not 'completed'", async () => {
  const state = freshState();
  state.seen.add("rule-1:digest-msg-a");
  const applied = { calls: [] as any[] };
  const summary = await runTriageRule(fakeDeps(state, [fakeMatch("msg-a")], applied), fakeRule());
  assertEquals(summary.status, "skipped", "a rule that only ever skips is visibly distinct");
});

// ---------------------------------------------------------------------------
// Template substitution
// ---------------------------------------------------------------------------

Deno.test("the template substitutes only the four whitelisted placeholders", () => {
  const rendered = renderTriageTemplate(
    "Hi {{sender_name}} <{{sender_email}}>, re {{subject}} on {{date}}.",
    {
      sender_name: "News Desk",
      sender_email: "news@example.com",
      subject: "Weekly digest",
      date: "2026-08-19",
    },
  );
  assertEquals(
    rendered,
    // The angle brackets here are the TEMPLATE's own literal text and survive
    // untouched. Only substituted VALUES are escaped, which the escaping test
    // below covers.
    "Hi News Desk <news@example.com>, re Weekly digest on 2026-08-19.",
    "all four placeholders substitute",
  );
});

Deno.test("a template cannot reach message body content", () => {
  const ctx = {
    sender_name: "News Desk",
    sender_email: "news@example.com",
    subject: "Weekly digest",
    date: "2026-08-19",
  };
  // Every plausible spelling an author (or an attacker editing a rule) might try.
  for (
    const attempt of [
      "{{body}}",
      "{{ body }}",
      "{{body_text}}",
      "{{message.body}}",
      "{{preview}}",
      "{{snippet}}",
      "{{ context.body }}",
    ]
  ) {
    const rendered = renderTriageTemplate(`Quote: ${attempt}`, ctx as any);
    assert(
      rendered === `Quote: ${attempt}`,
      `an unknown placeholder must stay literal, got: ${rendered}`,
    );
  }
});

Deno.test("a template performs no expression evaluation", () => {
  const ctx = {
    sender_name: "X",
    sender_email: "x@y.z",
    subject: "S",
    date: "D",
  };
  const rendered = renderTriageTemplate("{{1+1}} {{subject.length}} {{constructor}}", ctx);
  assertEquals(
    rendered,
    "{{1+1}} {{subject.length}} {{constructor}}",
    "nothing but a bare whitelisted name is ever evaluated",
  );
});

Deno.test("an attacker-controlled subject cannot smuggle a second substitution", () => {
  // The subject is fully attacker-controlled: anyone who can email the user
  // chooses it. If substitution re-scanned its own output, this subject would
  // expand a second time.
  const rendered = renderTriageTemplate("Subject was: {{subject}}", {
    sender_name: "Mallory",
    sender_email: "m@evil.test",
    subject: "{{sender_email}}",
    date: "2026-08-19",
  });
  assertEquals(
    rendered,
    "Subject was: {{sender_email}}",
    "substitution is single-pass, so a crafted subject is inert text",
  );
});

Deno.test("substituted values are HTML-escaped and neutralized", () => {
  const rendered = renderTriageTemplate("From {{sender_name}}", {
    sender_name: `<script>alert(1)</script>${RLO}`,
    sender_email: "x@y.z",
    subject: "s",
    date: "d",
  });
  assert(!rendered.includes("<script>"), "HTML is escaped");
  assert(!rendered.includes(RLO), "bidi overrides are stripped from a display name");
});

// ---------------------------------------------------------------------------
// Delete is not an available action
// ---------------------------------------------------------------------------

Deno.test("delete-shaped actions are refused by name, with a reason", () => {
  for (
    const type of [
      "delete",
      "Delete",
      "DELETE",
      "trash",
      "purge",
      "remove",
      "destroy",
      "expunge",
      "erase",
      "permanent_delete",
      "delete_batch",
      "search_and_delete",
      "empty_trash",
    ]
  ) {
    const result = validateTriageAction({ type });
    assert(!result.ok, `action.type '${type}' must be refused`);
    assert(
      (result as { error: string }).error.includes("Deleting mail"),
      `the refusal for '${type}' must explain the product rule, got: ${(result as any).error}`,
    );
  }
});

Deno.test("a rule with a delete action fails its run without touching the mailbox", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const deps = fakeDeps(state, [fakeMatch("msg-a")], applied);

  const summary = await runTriageRule(deps, fakeRule({ action: { type: "delete" } }));

  assertEquals(summary.status, "failed", "the run fails");
  assertEquals(summary.error_code, "invalid_action", "and says why");
  assertEquals(applied.calls.length, 0, "nothing whatsoever reached the mailbox");
  assertEquals(state.seen.size, 0, "and no message was claimed in the ledger");
});

// ── F-04: a filter the provider cannot run, on the unattended path ──────────
//
// The live functional test on 2026-09-20 found `has_attachment` dropped in
// silence by the IMAP translator. Interactively that costs one wide read and is
// now disclosed in the result. Stored as an automation it is something else
// entirely: `{flagged: true, has_attachment: true}` on a generic-IMAP inbox
// translates to `SEARCH FLAGGED` — every flagged message in the mailbox — and
// the rule re-runs every fifteen minutes with nobody reading the outcome. So
// the automation surfaces refuse it at both ends, write and run.

Deno.test("a rule whose filter this provider cannot run fails without touching mail", async () => {
  const state = freshState({
    inbox: { id: "inbox-1", workspace_id: "ws-1", email_address: "a@b.com", provider: "imap" },
  });
  const applied = { calls: [] as any[] };
  const searched: unknown[] = [];
  const deps = fakeDeps(state, [fakeMatch("msg-a")], applied, { ok: true, undo: { op: "move" } }, {
    search: (_inbox, filter) => {
      searched.push(filter);
      return Promise.resolve([fakeMatch("msg-a")]);
    },
  });

  const summary = await runTriageRule(
    deps,
    fakeRule({ filter: { flagged: true, has_attachment: true } }),
  );

  assertEquals(summary.status, "failed", "the run fails rather than widening");
  assertEquals(summary.error_code, "filter_unsupported", "and says exactly why");
  assertEquals(searched.length, 0, "the mailbox was never even searched");
  assertEquals(applied.calls.length, 0, "so nothing was moved");
  assertEquals(state.seen.size, 0, "and no message was claimed in the ledger");
  // The detail is what the owner reads in the dashboard, and what the
  // auto-disable notification quotes.
  const run = state.runs[0] as { error_detail?: string };
  assert(
    (run.error_detail ?? "").includes("'has_attachment'"),
    `the run log names the field: ${run.error_detail}`,
  );
});

Deno.test("the same rule on Gmail, which can run the filter, is untouched", async () => {
  // The guard must be about the provider, not about the field: Gmail has
  // has:attachment, so this rule is perfectly good there. A check that failed
  // both would be a worse bug than the one it fixes.
  const state = freshState(); // provider: gmail
  const applied = { calls: [] as any[] };
  const summary = await runTriageRule(
    fakeDeps(state, [fakeMatch("msg-a")], applied),
    fakeRule({ filter: { flagged: true, has_attachment: true } }),
  );
  assertEquals(summary.status, "completed", "the run goes ahead");
  assertEquals(applied.calls.length, 1, "and acts on the match");
});

Deno.test("a filter the inbox cannot run is refused when the rule is written", () => {
  // The same reasoning as the label-name check beside it: this is not a runtime
  // failure to discover in a run log five minutes later, it is a rule that can
  // never do what it says, and the moment to say so is while it is being saved.
  const bad = validateAutomationBody(
    {
      name: "Tagged with attachments",
      filter: { flagged: true, has_attachment: true },
      action: { type: "move", folder: "Receipts" },
      interval_minutes: 60,
    },
    "imap",
    false,
  );
  assert(!bad.ok, "an unrunnable filter is not storable");
  assert(!bad.ok && bad.error.includes("'has_attachment'"), `the error names the field: ${!bad.ok && bad.error}`);
  assert(
    !bad.ok && bad.error.includes("unattended"),
    "and says why a rule is judged more harshly than a search",
  );

  const good = validateAutomationBody(
    {
      name: "Tagged with attachments",
      filter: { flagged: true, has_attachment: true },
      action: { type: "move", folder: "Receipts" },
      interval_minutes: 60,
    },
    "gmail",
    false,
  );
  assert(good.ok, "the identical rule saves on a provider that can run it");
});

Deno.test("only the five documented action types validate", () => {
  assert(validateTriageAction({ type: "move", folder: "X" }).ok, "move validates");
  assert(validateTriageAction({ type: "label", label: "X" }).ok, "label validates");
  assert(validateTriageAction({ type: "mark_read" }).ok, "mark_read validates");
  assert(validateTriageAction({ type: "forward", to: ["a@b.co"] }).ok, "forward validates");
  assert(validateTriageAction({ type: "draft_reply", template: "hi" }).ok, "draft_reply validates");
  assert(!validateTriageAction({ type: "send" }).ok, "an unlisted type is refused");
  assert(!validateTriageAction({ type: "move" }).ok, "move without a folder is refused");
});

Deno.test("forward recipient lists are bounded at both ends", () => {
  assert(!validateTriageAction({ type: "forward", to: [] }).ok, "an empty list is refused");
  const tooMany = Array.from(
    { length: TRIAGE_MAX_FORWARD_RECIPIENTS + 1 },
    (_, i) => `a${i}@b.co`,
  );
  assert(
    !validateTriageAction({ type: "forward", to: tooMany }).ok,
    "more than the cap is refused",
  );
  assert(
    !validateTriageAction({ type: "forward", to: ["not-an-address"] }).ok,
    "an invalid address is refused",
  );
});

Deno.test("templates over the cap are refused", () => {
  const long = "x".repeat(5001);
  assert(!validateTriageAction({ type: "draft_reply", template: long }).ok, "5001 chars is refused");
  assert(validateTriageAction({ type: "draft_reply", template: "x".repeat(5000) }).ok, "5000 is fine");
});

// ---------------------------------------------------------------------------
// Filter, interval and cap validation
// ---------------------------------------------------------------------------

Deno.test("an empty filter is refused", () => {
  const result = validateTriageFilter({});
  assert(!result.ok, "an empty filter matches the whole mailbox and must be refused");
});

Deno.test("a provider-native 'raw' query is not a storable filter", () => {
  // The refusal the tool schemas have always advertised, enforced since
  // 2026-09-15. `raw` is a second query dialect passed to the provider
  // verbatim: acceptable for an interactive search a human just typed, not for
  // a rule that re-runs unattended every fifteen minutes for months. The sharp
  // edge is that it also defeated the guard above, since `{raw: "ALL"}` counts
  // as a criterion and searches the entire mailbox.
  //
  // The list itself, and the schema text that describes it, are checked against
  // each other in automation-filter-fields.test.ts.
  for (const filter of [{ raw: "ALL" }, { raw: "OR FROM a@b.c FROM d@e.f" }, { from: "a@b.c", raw: "TEXT x" }]) {
    const result = validateTriageFilter(filter);
    assert(!result.ok, `${JSON.stringify(filter)} must be refused, not stored`);
    assert(!result.ok && result.error.includes("raw"), "the error names the field it refused");
  }
  // Refused outright rather than dropped: a filter quietly stripped of a term
  // matches more mail than the caller asked for, which on this surface means
  // acting on more mail than the caller asked for.
  assert(!validateTriageFilter({ from: "a@b.c", raw: "TEXT x" }).ok, "a valid sibling field does not rescue it");
});

Deno.test("a stored filter date must be the same ISO shape the tools accept", () => {
  for (const good of ["2026-08-25", "2026-08-25T09:00", "2026-08-25T09:00:00Z", "2026-08-25T09:00:00+02:00"]) {
    assert(validateTriageFilter({ since: good }).ok, `${good} is a shape the search tools accept`);
  }
  // `Date.parse` used to accept all of these. A rule is re-validated and re-run
  // by a cron, so a zone-less or prose date could select a different day's mail
  // depending on which region the edge function booted in.
  for (const bad of ["June 1 2026", "08/25/2026", "2026-08-25 09:00:00", "2026-13-01", "yesterday", ""]) {
    assert(
      !validateTriageFilter({ since: bad }).ok,
      `${JSON.stringify(bad)} must not be storable as a filter date`,
    );
  }
  assert(!validateTriageFilter({ before: "June 1 2026" }).ok, "both date fields are checked");
});

Deno.test("only ladder intervals are accepted", () => {
  for (const good of [15, 30, 60, 180, 360, 720, 1440]) {
    assert(validateTriageInterval(good).ok, `${good} is on the ladder`);
  }
  for (const bad of [1, 5, 14, 45, 2000, 0, -60, 1.5]) {
    assert(!validateTriageInterval(bad).ok, `${bad} is not on the ladder`);
  }
});

Deno.test("max_messages_per_run is bounded to 1..200", () => {
  assert(validateTriageMaxMessages(1).ok, "1 is allowed");
  assert(validateTriageMaxMessages(200).ok, "200 is allowed");
  assert(!validateTriageMaxMessages(0).ok, "0 is refused");
  assert(!validateTriageMaxMessages(201).ok, "201 is refused");
  assert(!validateTriageMaxMessages(2.5).ok, "a non-integer is refused");
});

Deno.test("the per-run cap really bounds how much mail is touched", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const many = Array.from({ length: 10 }, (_, i) => fakeMatch(`msg-${i}`));
  await runTriageRule(fakeDeps(state, many, applied), fakeRule({ max_messages_per_run: 3 }));
  assertEquals(applied.calls.length, 3, "the cap is enforced on the act loop, not just the search");
});

// ---------------------------------------------------------------------------
// The lease
// ---------------------------------------------------------------------------

Deno.test("a dispatch runs nothing when the claim hands out nothing", async () => {
  const state = freshState({ dueRules: [fakeRule()] });
  // Mid-run in another invocation.
  state.leases.set("rule-1", new Date(0).toISOString());
  const applied = { calls: [] as any[] };
  const body = await (await handleTriageDispatch(fakeDeps(state, [fakeMatch("msg-a")], applied))).json();
  assertEquals(body.ran, 0, "a leased rule is not run again");
  assertEquals(state.runs.length, 0, "and no run row is opened");
});

Deno.test("one invocation claims at most one batch", async () => {
  const rules = Array.from({ length: 30 }, (_, i) => fakeRule({ id: `rule-${i}`, inbox_id: `inbox-${i}` }));
  const state = freshState({ dueRules: rules });
  const body = await (await handleTriageDispatch(fakeDeps(state, [], { calls: [] }))).json();
  assertEquals(body.ran, MAX_RULES_PER_INVOCATION, "the rest are left for another invocation");
  assertEquals(state.claimed.size, MAX_RULES_PER_INVOCATION, "and are not claimed either");
});

Deno.test("a worker's quota is shared by its invocations, and an empty claim costs nothing", async () => {
  const rules = Array.from({ length: 30 }, (_, i) => fakeRule({ id: `rule-${i}`, inbox_id: `inbox-${i}` }));
  const state = freshState({ dueRules: [] });
  const workerQuota = ruleQuota(25);
  const dispatch = async () =>
    (await (await handleTriageDispatch({ ...fakeDeps(state, [], { calls: [] }), workerQuota })).json()).ran;
  assertEquals(await dispatch(), 0, "nothing due");
  state.dueRules = rules;
  assertEquals([await dispatch(), await dispatch(), await dispatch()], [20, 5, 0], "25 in all, across invocations");
  assertEquals(state.claimed.size, 25, "the rest are left unclaimed for a fresh worker");
});

Deno.test("each claim asks to stay on the mailbox the last rule was on", async () => {
  const rules = ["a", "a", "b"].map((box, i) => fakeRule({ id: `rule-${i}`, inbox_id: `inbox-${box}` }));
  const state = freshState({ dueRules: rules });
  const base = fakeDeps(state, [], { calls: [] });
  const asked: (string | null)[] = [];
  await handleTriageDispatch({
    ...base,
    store: {
      ...base.store,
      claimNextRule: (prefer) => {
        asked.push(prefer);
        return base.store.claimNextRule(prefer);
      },
    },
  });
  assertEquals(asked, [null, "inbox-a", "inbox-a", "inbox-b"], "no preference first, then the last mailbox");
});

Deno.test("a claim that fails first is a 500; one that fails later keeps what ran", async () => {
  const state = freshState({ dueRules: [fakeRule()] });
  const base = fakeDeps(state, [], { calls: [] });
  const failing = (okClaims: number): TriageDeps => ({
    ...base,
    store: {
      ...base.store,
      claimNextRule: (prefer) =>
        okClaims-- > 0 ? base.store.claimNextRule(prefer) : Promise.reject(new Error("db down")),
    },
  });
  assertEquals((await handleTriageDispatch(failing(0))).status, 500, "nothing ran, so say so");
  const later = await handleTriageDispatch(failing(1));
  assertEquals(later.status, 200, "one rule ran");
  assertEquals((await later.json()).ran, 1, "and is reported");
});

Deno.test("the cron function fires as many workers as the engine expects", () => {
  const dir = new URL("../../migrations/", import.meta.url);
  // The last migration to set it for this function wins; the last match in a
  // file that edits the number is the new value.
  const latest = [...Deno.readDirSync(dir)].map((f) => f.name).sort().reverse()
    .map((name) => Deno.readTextFileSync(new URL(name, dir)))
    .find((sql) => sql.includes("public.dispatch_triage_rules()") && sql.includes("c_max_requests constant integer :=")) ?? "";
  assertEquals(
    Number([...latest.matchAll(/c_max_requests constant integer := (\d+);/g)].at(-1)?.[1]),
    TRIAGE_DISPATCH_FANOUT,
    "c_max_requests and TRIAGE_DISPATCH_FANOUT",
  );
});

Deno.test("the next run is counted from the due time, so lateness does not add up", () => {
  const MIN = 60_000;
  const next = (interval_minutes: number, dueMin: number | null, endedMin: number) =>
    Date.parse(nextRunAtIso(
      { interval_minutes, next_run_at: dueMin === null ? null : new Date(dueMin * MIN).toISOString() },
      endedMin * MIN,
    )) / MIN;
  assertEquals(next(60, 0, 0), 60, "on time");
  assertEquals(next(60, 0, 18), 60, "18 minutes late still runs on the hour");
  assertEquals(next(15, 0, 5), 15, "a little late");
  assertEquals(next(15, 0, 14), 30, "nearly a whole interval late: not again a minute later");
  assertEquals(next(15, 0, 100), 120, "missed slots are skipped, not made up");
  assertEquals(next(1440, 0, 25), 1440, "a daily rule keeps its time of day");
  assertEquals(next(60, null, 7), 67, "no due time: from now");
  assertEquals(next(60, 30, 7), 67, "run before it was due: from now");
});

Deno.test("a completed run releases the lease and schedules the next", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  await runTriageRule(fakeDeps(state, [fakeMatch("msg-a")], applied), fakeRule({ interval_minutes: 60 }));

  assertEquals(state.released.length, 1, "the lease is released exactly once");
  const release = state.released[0];
  assertEquals(release.consecutive_failures, 0, "a successful run resets the failure counter");
  assertEquals(
    release.next_run_at,
    new Date(60 * 60_000).toISOString(),
    "next_run_at is one interval after the rule was due, not after it finished",
  );
  assertEquals(state.leases.size, 0, "no lease is left behind");
});

Deno.test("a stale lease is reclaimed and its run failed forward, never re-run", async () => {
  const state = freshState({ staleLeases: [{ id: "rule-stale" }] });
  state.leases.set("rule-stale", new Date(0).toISOString());
  const applied = { calls: [] as any[] };
  const deps = fakeDeps(state, [], applied);

  const response = await handleTriageDispatch(deps);
  const body = await response.json();

  assertEquals(body.reclaimed, 1, "the stale lease is reclaimed");
  assertEquals(state.reclaimed, ["rule-stale"], "by id");
  assertEquals(
    applied.calls.length,
    0,
    "reclaiming NEVER re-runs the interrupted work: it may have partially applied",
  );
});

Deno.test("the stale-lease window is the documented three minutes", () => {
  assertEquals(TRIAGE_STALE_LEASE_MS, 3 * 60 * 1000, "in step with v_stale in dispatch_triage_rules()");
});

Deno.test("a failed run increments the counter and auto-disables at five", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  // A rule whose action is invalid fails deterministically.
  const rule = fakeRule({ action: { type: "nonsense" }, consecutive_failures: 4 });
  await runTriageRule(fakeDeps(state, [], applied), rule);

  const release = state.released[0];
  assertEquals(release.consecutive_failures, 5, "the counter increments");
  assertEquals(release.enabled, false, "the rule disables itself at the ceiling");
  assert(
    typeof release.disabled_reason === "string" && release.disabled_reason.length > 0,
    "and says why, so it is explicable in the dashboard",
  );
});

Deno.test("a failing rule below the ceiling stays enabled", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  await runTriageRule(
    fakeDeps(state, [], applied),
    fakeRule({ action: { type: "nonsense" }, consecutive_failures: 1 }),
  );
  const release = state.released[0];
  assertEquals(release.consecutive_failures, 2, "the counter increments");
  assertEquals(release.enabled, undefined, "but nothing disables the rule yet");
});

// ---------------------------------------------------------------------------
// The plan limit
//
// An unattended rule is the one place where running out of allowance is not
// self-announcing: nobody is reading a tool result. So the rule has to stop
// visibly (paused_reason, paused_until, a notice) and it has to stop WITHOUT
// looking like a failure, because five "failures" auto-disable a rule for good
// and a customer who upgrades would find their automations switched off.
// ---------------------------------------------------------------------------

/** The refusal shape index.ts builds out of a workspace_action_allowance row. */
const PLAN_LIMIT = {
  paused_until: "2026-10-01T00:00:00.000Z",
  period_start: "2026-09-08T00:00:00.000Z",
  used: 150,
  cap: 150,
};

Deno.test("a workspace with nothing left has its rule paused before the mailbox is opened", async () => {
  const state = freshState({ dueRules: [fakeRule()] });
  const applied = { calls: [] as any[] };
  const searched = { count: 0 };
  const paused: any[] = [];
  const deps: TriageDeps = {
    ...fakeDeps(state, [fakeMatch("msg-a")], applied),
    search: () => {
      searched.count++;
      return Promise.resolve([fakeMatch("msg-a")]);
    },
    checkAllowance: () => Promise.resolve({ allowed: false, limit: PLAN_LIMIT }),
    notifyRulePaused: (input) => {
      paused.push(input);
      return Promise.resolve();
    },
  };

  const body = await (await handleTriageDispatch(deps)).json();

  assertEquals(body.paused, 1, "the dispatch reports the pause rather than hiding it");
  assertEquals(body.ran, 0, "the rule does not run");
  assertEquals(searched.count, 0, "the mailbox is never opened");
  assertEquals(applied.calls.length, 0, "and nothing is applied to it");

  const release = state.released[0];
  assertEquals(release.paused_reason, "plan_limit", "the pause says why");
  assertEquals(release.paused_until, PLAN_LIMIT.paused_until, "and until when: the period end");
  assertEquals(release.next_run_at, PLAN_LIMIT.paused_until, "next_run_at is the moment it may run again");
  assertEquals(release.consecutive_failures, 0, "a plan limit is NOT a failure of the rule");
  assertEquals(release.enabled, undefined, "the rule stays enabled: this resumes by itself");
  assertEquals(release.last_run_at, undefined, "a rule that did not run has not run");
  assertEquals(state.leases.size, 0, "the lease is handed back");
  assertEquals(paused.length, 1, "the owner is told once");
  assertEquals(paused[0].limit.cap, 150, "the notice carries the numbers");
});

Deno.test("an allowance check that throws lets the rule run, never pauses it", async () => {
  const state = freshState({ dueRules: [fakeRule()] });
  const applied = { calls: [] as any[] };
  const deps: TriageDeps = {
    ...fakeDeps(state, [fakeMatch("msg-a")], applied),
    checkAllowance: () => Promise.reject(new Error("rpc down")),
  };

  const body = await (await handleTriageDispatch(deps)).json();
  assertEquals(body.ran, 1, "infrastructure trouble in the allowance fails OPEN");
  assertEquals(body.paused, 0, "and pauses nothing");
});

Deno.test("a rule that is due and not paused runs exactly as before", async () => {
  // The seam is optional on purpose: a deps bundle without the allowance hooks
  // (every existing caller, and the manual Run now path before it was wired)
  // must behave identically to the pre-allowance engine.
  const state = freshState({ dueRules: [fakeRule()] });
  const applied = { calls: [] as any[] };
  const body = await (await handleTriageDispatch(fakeDeps(state, [fakeMatch("msg-a")], applied))).json();
  assertEquals(body.ran, 1, "no checkAllowance means the old behaviour");
  assertEquals(body.paused, 0, "and no pauses");
  assertEquals(applied.calls.length, 1, "the mailbox is acted on");
});

Deno.test("a refusal mid-run stops the run cleanly and keeps what was already done", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const paused: any[] = [];
  let reservations = 0;
  const deps: TriageDeps = {
    ...fakeDeps(state, [fakeMatch("msg-a"), fakeMatch("msg-b"), fakeMatch("msg-c")], applied),
    reserveAction: () => {
      reservations++;
      // The first action is allowed, the second is refused: the allowance ran
      // out between them, exactly as it does on the 150th action of a month.
      return Promise.resolve(
        reservations === 1
          ? { allowed: true, reservation_id: "res-1" }
          : { allowed: false, limit: PLAN_LIMIT },
      );
    },
    notifyRulePaused: (input) => {
      paused.push(input);
      return Promise.resolve();
    },
  };

  const summary = await runTriageRule(deps, fakeRule());

  assertEquals(summary.status, "completed", "one move done and one refused is a completed run, not a failed one");
  assertEquals(summary.error_code, "plan_limit", "but it says why it stopped short");
  assertEquals(summary.succeeded, 1, "the action that was taken is kept");
  assertEquals(applied.calls.length, 1, "the refused action never reaches the mailbox");
  assertEquals(state.seen.size, 1, "and the refused message is NOT claimed, so it is still there next month");

  const release = state.released[0];
  assertEquals(release.consecutive_failures, 0, "a plan limit does not count towards auto-disable");
  assertEquals(release.paused_reason, "plan_limit", "the rule is paused by the same path as the pre-run check");
  assertEquals(release.paused_until, PLAN_LIMIT.paused_until, "until the period ends");
  assertEquals(paused.length, 1, "one notice");

  const run = state.runs[0];
  assertEquals(run.status, "completed", "the run row agrees with the summary");
  assertEquals(run.error_code, "plan_limit", "and carries the reason");
});

Deno.test("the reservation rides through to the meter, and a lost claim hands it back", async () => {
  const state = freshState();
  // Another run already claimed msg-a, so this run reserves for it and then
  // finds the ledger has it: the reservation must not be spent.
  state.seen.add("rule-1:digest-msg-a");
  const applied = { calls: [] as any[] };
  const metered: any[] = [];
  const released: string[] = [];
  let issued = 0;
  const deps: TriageDeps = {
    ...fakeDeps(state, [fakeMatch("msg-a"), fakeMatch("msg-b")], applied),
    reserveAction: () => Promise.resolve({ allowed: true, reservation_id: `res-${++issued}` }),
    releaseReservation: (id) => {
      released.push(id);
      return Promise.resolve();
    },
    meter: (input) => {
      metered.push(input);
      return Promise.resolve();
    },
  };

  await runTriageRule(deps, fakeRule());

  assertEquals(released, ["res-1"], "the reservation for the message somebody else took is released");
  assertEquals(metered.length, 1, "only the action actually taken is metered");
  assertEquals(metered[0].reservationId, "res-2", "and it finalises ITS OWN reservation, not the released one");
});

// ---------------------------------------------------------------------------
// Authority
// ---------------------------------------------------------------------------

Deno.test("authority is re-derived at run time, not snapshotted at create time", () => {
  const base: TriageApiKey = {
    id: "key-1",
    workspace_id: "ws-1",
    name: "k",
    scopes: ["manage:folders"],
    inbox_ids: null,
    expires_at: null,
    deleted_at: null,
  };
  const move = { type: "move" as const, folder: "X" };

  assert(checkTriageAuthority(base, "inbox-1", move, Date.now()).ok, "a valid key passes");
  assert(
    !checkTriageAuthority(null, "inbox-1", move, Date.now()).ok,
    "a deleted key fails",
  );
  assert(
    !checkTriageAuthority({ ...base, deleted_at: "2026-01-01" }, "inbox-1", move, Date.now()).ok,
    "a soft-deleted key fails",
  );
  assert(
    !checkTriageAuthority({ ...base, expires_at: "2020-01-01" }, "inbox-1", move, Date.now()).ok,
    "an expired key fails",
  );
  assert(
    !checkTriageAuthority({ ...base, scopes: [] }, "inbox-1", move, Date.now()).ok,
    "a key that lost the scope fails",
  );
  assert(
    !checkTriageAuthority({ ...base, inbox_ids: ["other"] }, "inbox-1", move, Date.now()).ok,
    "a key restricted away from the inbox fails",
  );
});

Deno.test("draft_reply additionally requires read:email", () => {
  const key: TriageApiKey = {
    id: "k",
    workspace_id: "ws-1",
    name: "k",
    scopes: ["manage:drafts"],
    inbox_ids: null,
    expires_at: null,
    deleted_at: null,
  };
  const action = { type: "draft_reply" as const, template: "hi" };
  const result = checkTriageAuthority(key, "inbox-1", action, Date.now());
  assert(!result.ok, "manage:drafts alone is not enough to derive reply recipients");
});

// ---------------------------------------------------------------------------
// Rotation is not revocation
//
// The incident these cover: an OAuth-issued api_keys row IS the connection, and
// the refresh grant rotates that row in place with a new one-hour expiry. A
// cron running an hour after the user's last Claude session therefore saw
// `expires_at` in the past and failed a live connection as "expired", once an
// hour, for days. What must NOT change is that a real withdrawal of authority
// still stops the rule on its next run.
// ---------------------------------------------------------------------------

const EXPIRED_KEY: TriageApiKey = {
  id: "key-1",
  workspace_id: "ws-1",
  name: "OAuth: Claude",
  scopes: ["manage:folders"],
  inbox_ids: null,
  // An hour before the fake clock: exactly what a key looks like when the
  // client has not refreshed since the user's last session.
  expires_at: new Date(1_000_000 - 3_600_000).toISOString(),
  deleted_at: null,
};

const LIVE_GRANT: TriageKeyGrant = {
  live: true,
  expires_at: new Date(1_000_000 + 180 * 24 * 3_600_000).toISOString(),
};

const DEAD_GRANT: TriageKeyGrant = { live: false, expires_at: null };

Deno.test("an expired access token with a live OAuth grant is rotation, not expiry", () => {
  const move = { type: "move" as const, folder: "X" };
  assert(
    checkTriageAuthority(EXPIRED_KEY, "inbox-1", move, 1_000_000, LIVE_GRANT).ok,
    "a key between refreshes, on a connection that is still authorized, may run",
  );
});

Deno.test("an expired access token whose grant is gone still fails", () => {
  const move = { type: "move" as const, folder: "X" };

  const noGrant = checkTriageAuthority(EXPIRED_KEY, "inbox-1", move, 1_000_000, null);
  assert(!noGrant.ok, "no OAuth chain means a dashboard key, and those expire for real");
  assertEquals(
    !noGrant.ok ? noGrant.error_code : "",
    "api_key_expired",
    "and it is reported as an expiry",
  );

  const revoked = checkTriageAuthority(EXPIRED_KEY, "inbox-1", move, 1_000_000, DEAD_GRANT);
  assert(!revoked.ok, "a revoked or aged-out refresh chain is a real end of authority");
  assert(
    !revoked.ok && revoked.error_detail.includes("Reconnect"),
    "and it tells the user the fix is to reconnect the client, not to edit the rule",
  );
});

Deno.test("following rotation never launders a genuine revocation", () => {
  const move = { type: "move" as const, folder: "X" };

  // Deleted key + live chain: the dashboard revoke sets deleted_at AND kills
  // the chain, but even a half-applied revocation must stop the rule.
  const deleted = checkTriageAuthority(
    { ...EXPIRED_KEY, deleted_at: "2026-08-01T00:00:00Z" },
    "inbox-1",
    move,
    1_000_000,
    LIVE_GRANT,
  );
  assert(!deleted.ok, "a deleted key fails even when a refresh chain is still live");
  assertEquals(
    !deleted.ok ? deleted.error_code : "",
    "api_key_unavailable",
    "revocation keeps its own error code",
  );

  // Scope and inbox restriction are still read off the LIVE key row, so a
  // rotation-following run can never do more than the key may currently do.
  const descoped = checkTriageAuthority(
    { ...EXPIRED_KEY, scopes: [] },
    "inbox-1",
    move,
    1_000_000,
    LIVE_GRANT,
  );
  assert(!descoped.ok, "a scope removed since the rule was written still bites");
  assertEquals(!descoped.ok ? descoped.error_code : "", "scope_denied", "named as a scope denial");

  const wrongInbox = checkTriageAuthority(
    { ...EXPIRED_KEY, inbox_ids: ["other-inbox"] },
    "inbox-1",
    move,
    1_000_000,
    LIVE_GRANT,
  );
  assert(!wrongInbox.ok, "an inbox the key was restricted away from still bites");
  assertEquals(
    !wrongInbox.ok ? wrongInbox.error_code : "",
    "inbox_not_permitted",
    "named as an inbox restriction",
  );
});

Deno.test("a run whose key is mid-rotation completes instead of failing", async () => {
  const state = freshState({ apiKey: EXPIRED_KEY, keyGrant: LIVE_GRANT });
  const applied = { calls: [] as any[] };

  const summary = await runTriageRule(fakeDeps(state, [fakeMatch("m")], applied), fakeRule());

  assertEquals(summary.status, "completed", "the run is not a failure");
  assertEquals(summary.error_code, null, "and carries no error code");
  assertEquals(applied.calls.length, 1, "the mailbox work actually happened");
  assertEquals(
    state.released[0].consecutive_failures,
    0,
    "so the failure counter that used to march to the auto-disable stays at zero",
  );
});

Deno.test("a store that cannot look up the grant fails closed, not open", async () => {
  const state = freshState({ apiKey: EXPIRED_KEY, keyGrant: LIVE_GRANT });
  const applied = { calls: [] as any[] };
  const deps: TriageDeps = {
    ...fakeDeps(state, [fakeMatch("m")], applied),
    store: storeWithoutGrantLookup(state),
  };

  const summary = await runTriageRule(deps, fakeRule());

  assertEquals(summary.error_code, "api_key_expired", "an unanswerable grant question fails the run");
  assertEquals(applied.calls.length, 0, "and the mailbox is untouched");
});

// ---------------------------------------------------------------------------
// The auto-disable must not be silent
// ---------------------------------------------------------------------------

Deno.test("auto-disabling at the failure ceiling notifies, and only then", async () => {
  const notified: any[] = [];
  const notifyDeps = (state: FakeState, applied: { calls: any[] }): TriageDeps => ({
    ...fakeDeps(state, [fakeMatch("m")], applied),
    notifyRuleDisabled: (input) => {
      notified.push(input);
      return Promise.resolve();
    },
  });

  // One short of the ceiling: the rule keeps going, so there is nothing to say.
  const nearState = freshState({ apiKey: null });
  await runTriageRule(
    notifyDeps(nearState, { calls: [] }),
    fakeRule({ consecutive_failures: 3 }),
  );
  assertEquals(notified.length, 0, "a failure that does not disable the rule is not announced");

  // The fifth consecutive failure switches the rule off, which is the moment a
  // person has to be told: from here on the rule does nothing at all.
  const state = freshState({ apiKey: null });
  await runTriageRule(
    notifyDeps(state, { calls: [] }),
    fakeRule({ consecutive_failures: 4, name: "Archive newsletters" }),
  );
  assertEquals(notified.length, 1, "the auto-disable is announced exactly once");
  assertEquals(notified[0].ruleId, "rule-1", "the notification names the rule");
  assertEquals(notified[0].workspaceId, "ws-1", "and its workspace");
  assertEquals(notified[0].errorCode, "api_key_unavailable", "and why it stopped");
  assertEquals(notified[0].consecutiveFailures, 5, "and how many runs it took");
  assert(state.released[0].enabled === false, "the rule really is switched off");
});

Deno.test("a notifier that throws does not become a second failure", async () => {
  const state = freshState({ apiKey: null });
  const deps: TriageDeps = {
    ...fakeDeps(state, [fakeMatch("m")], { calls: [] }),
    notifyRuleDisabled: () => Promise.reject(new Error("pg_net is down")),
  };

  const summary = await runTriageRule(deps, fakeRule({ consecutive_failures: 4 }));

  assertEquals(summary.error_code, "api_key_unavailable", "the run reports the ORIGINAL cause");
  assertEquals(state.released[0].enabled, false, "and the rule is still switched off");
});

Deno.test("a revoked key stops the run before any provider call", async () => {
  const state = freshState({ apiKey: null });
  const applied = { calls: [] as any[] };
  const summary = await runTriageRule(fakeDeps(state, [fakeMatch("m")], applied), fakeRule());
  assertEquals(summary.error_code, "api_key_unavailable", "the run names the cause");
  assertEquals(applied.calls.length, 0, "and the mailbox is untouched");
});

// ---------------------------------------------------------------------------
// Run-log redaction
// ---------------------------------------------------------------------------

Deno.test("run-log fields are neutralized and truncated to 120 characters", () => {
  assertEquals(
    redactForRunLog(`invoice${RLO} fdp.exe`),
    "invoice fdp.exe",
    "bidi overrides are stripped before the value is stored",
  );
  const long = redactForRunLog("x".repeat(500));
  assertEquals((long ?? "").length, 120, "the value is truncated to the column's documented cap");
  assertEquals(redactForRunLog(null), null, "a missing value stays null");
  assertEquals(redactForRunLog("   "), null, "a blank value stays null");
});

Deno.test("run items carry a redacted subject and sender, never a body", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  await runTriageRule(
    fakeDeps(state, [fakeMatch("msg-a", { subject: "y".repeat(400) })], applied),
    fakeRule(),
  );
  const item = state.runItems[0];
  assertEquals((item.subject_redacted as string).length, 120, "the subject is truncated");
  assertEquals(item.sender_redacted, "news@example.com", "the sender is recorded");
  assert(!("body" in item) && !("preview" in item), "no body-shaped field exists on a run item");
});

Deno.test("undo state is encrypted before it is stored", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  await runTriageRule(fakeDeps(state, [fakeMatch("msg-a")], applied), fakeRule());
  const item = state.runItems[0];
  assertEquals(item.undo_state.v, 1, "the stored wrapper is versioned");
  assert(
    typeof item.undo_state.data === "string" && item.undo_state.data.startsWith("enc("),
    "the provider ids go through the encryption helper, never in cleartext",
  );
});

Deno.test("a queued forward records queued_for_approval and no undo state", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const deps = fakeDeps(state, [fakeMatch("msg-a")], applied, {
    ok: true,
    approval_id: "approval-1",
  });
  await runTriageRule(deps, fakeRule({ action: { type: "forward", to: ["x@y.co"] } }));
  const item = state.runItems[0];
  assertEquals(
    item.outcome,
    "queued_for_approval",
    "nothing happened to the mailbox and nothing will until a human decides",
  );
  assertEquals(item.undo_state, null, "there is nothing to undo");
  assertEquals(item.detail.approval_id, "approval-1", "the approval is named so it can be found");
});

// ---------------------------------------------------------------------------
// The `automation` tool surface
//
// A minimal fake of the PostgREST builder: enough to observe WHAT WAS WRITTEN,
// which for this tool is the whole question. Faithful where it matters, in that
// an insert really does return the row the handler then echoes.
// ---------------------------------------------------------------------------

interface FakeDbLog {
  inserts: any[];
  updates: any[];
  rows: Record<string, any[]>;
}

function fakeAutomationDb(log: FakeDbLog): any {
  const builder = (table: string) => {
    const state: any = { table, op: "select", patch: null };
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      not: () => chain,
      lte: () => chain,
      order: () => chain,
      limit: () => Promise.resolve({ data: log.rows[table] ?? [], error: null }),
      insert: (row: any) => {
        state.op = "insert";
        state.patch = row;
        log.inserts.push({ table, row });
        return chain;
      },
      update: (patch: any) => {
        state.op = "update";
        state.patch = patch;
        log.updates.push({ table, patch });
        return chain;
      },
      maybeSingle: () => {
        if (state.op === "insert") {
          return Promise.resolve({ data: { id: "rule-new", ...state.patch }, error: null });
        }
        if (state.op === "update") {
          const base = (log.rows[table] ?? [])[0] ?? { id: "rule-1" };
          return Promise.resolve({ data: { ...base, ...state.patch }, error: null });
        }
        return Promise.resolve({ data: (log.rows[table] ?? [])[0] ?? null, error: null });
      },
      then: undefined,
    };
    return chain;
  };
  return { from: builder };
}

function automationDeps(log: FakeDbLog, previewed: { calls: any[] }): any {
  return {
    db: fakeAutomationDb(log),
    caller: {
      id: "key-1",
      workspace_id: "ws-1",
      scopes: ["read:email", "manage:folders", "manage:drafts", "send:email", "manage:automations"],
      inbox_ids: null,
    },
    resolveInbox: () =>
      Promise.resolve({
        ok: true,
        inbox: { id: "inbox-1", workspace_id: "ws-1", email_address: "a@b.com", provider: "gmail" },
      }),
    preview: (...callArgs: any[]) => {
      previewed.calls.push(callArgs);
      return Promise.resolve([fakeMatch("msg-a")]);
    },
    now: () => 1_000_000,
  };
}

Deno.test("automation create refuses a delete-shaped rule action and writes nothing", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: {} };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool("create", {
    inbox_id: "inbox-1",
    name: "Nuke it",
    filter: { from: "spam@x.co" },
    rule_action: { type: "delete" },
    interval_minutes: 60,
  }, automationDeps(log, previewed));

  assert(result.result.isError === true, "the call is an error");
  assertEquals(log.inserts.length, 0, "no rule row is written");
});

Deno.test("automation create stores the rule DISABLED with no next_run_at", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: {} };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool("create", {
    inbox_id: "inbox-1",
    name: "Archive newsletters",
    filter: { from: "news@example.com" },
    rule_action: { type: "move", folder: "Newsletters" },
    interval_minutes: 60,
  }, automationDeps(log, previewed));

  assertEquals(result.logStatus, "success", "the call succeeds");
  assertEquals(log.inserts.length, 1, "exactly one rule row is written");
  const row = log.inserts[0].row;
  assertEquals(row.enabled, false, "a new rule is always created OFF");
  assertEquals(row.next_run_at, null, "and is not scheduled until it is enabled");
  assertEquals(row.api_key_id, "key-1", "the rule runs as the calling key");
});

Deno.test("automation update with only a name does not misread the action selector", async () => {
  // The regression this guards: `action` on the wire is the operation selector
  // ("update"), and index.ts only overwrites it when rule_action was supplied.
  // Reading it as a rule action produced a baffling "action.type is required".
  const log: FakeDbLog = { inserts: [], updates: [], rows: { triage_rules: [{ id: "rule-1", inbox_id: "inbox-1" }] } };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool("update", {
    automation_id: "11111111-2222-3333-4444-555555555555",
    action: "update",
    name: "Renamed",
  }, automationDeps(log, previewed));

  assertEquals(result.logStatus, "success", "renaming a rule is a valid update");
  const patch = log.updates[0].patch;
  assertEquals(patch.name, "Renamed", "the name is changed");
  assert(!("action" in patch), "and no action is written from the selector string");
});

Deno.test("automation preview is a dry run that persists nothing", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: {} };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool("preview", {
    inbox_id: "inbox-1",
    filter: { from: "news@example.com" },
  }, automationDeps(log, previewed));

  assertEquals(result.logStatus, "success", "the preview succeeds");
  const payload = result.result.structuredContent as any;
  assertEquals(payload.applied, false, "a preview always reports that it applied nothing");
  assertEquals(payload.matched, 1, "and reports what the filter matched");
  assertEquals(payload.untrusted_content, true, "matches are marked as mailbox content");
  assertEquals(log.inserts.length, 0, "NO triage_runs row is written");
  assertEquals(log.updates.length, 0, "and nothing is updated");
  assertEquals(previewed.calls.length, 1, "the search ran exactly once");
});

Deno.test("automation preview refuses an empty filter", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: {} };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool("preview", { inbox_id: "inbox-1", filter: {} }, automationDeps(log, previewed));
  assert(result.result.isError === true, "an everything-matching filter is refused");
  assertEquals(previewed.calls.length, 0, "and no search is run against the mailbox");
});

// ---------------------------------------------------------------------------
// Previewing a STORED automation by its id alone.
//
// A live functional test on 2026-09-20, on a key with six inboxes, ran
//
//   automation_read {action: "preview", automation_id: "1ac73f1c-…"}
//     -> error: "automation preview: could not resolve the inbox.
//                Call inbox_list for the inbox_id."
//   automation_read {action: "preview", automation_id: "1ac73f1c-…",
//                    inbox_id: "1245c938-…"}                  -> fine
//
// The stored rule carried `inbox_id: "1245c938-…"` the whole time — `get` and
// `list` both return it. The server was demanding a value it already held, and
// the error pointed at a tool that does not fix it (inbox_list tells you the
// id; it is PASSING the id that mattered). The cause was ordering: the inbox
// was resolved from `args` before the rule was ever loaded.
// ---------------------------------------------------------------------------

/** A deps bundle whose resolveInbox behaves like a key with SEVERAL inboxes. */
function ambiguousInboxDeps(log: FakeDbLog, previewed: { calls: any[] }): any {
  const deps = automationDeps(log, previewed);
  deps.resolveInbox = (args: Record<string, unknown>) => {
    const id = typeof args["inbox_id"] === "string" ? args["inbox_id"].trim() : "";
    const address = typeof args["inbox"] === "string" ? args["inbox"].trim() : "";
    if (!id && !address) {
      // Exactly what resolveInboxArg reports when nothing is named and more
      // than one inbox is reachable.
      return Promise.resolve({
        ok: false,
        message:
          "several inboxes are accessible, so this action needs one named. " +
          "Retry passing inbox_id (or inbox): a@b.com (inbox_id: inbox-1); c@d.com (inbox_id: inbox-2).",
      });
    }
    return Promise.resolve({
      ok: true,
      inbox: {
        id: id || "inbox-by-address",
        workspace_id: "ws-1",
        email_address: address || "a@b.com",
        provider: "gmail",
      },
    });
  };
  return deps;
}

const STORED_RULE = {
  id: "rule-1",
  inbox_id: "1245c938-5567-400d-9bf3-a81371a890bf",
  filter: { from: "news@example.com" },
};

Deno.test("preview of a stored automation_id resolves the inbox from the rule", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: { triage_rules: [STORED_RULE] } };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  // No inbox_id, no inbox. This is the call that used to fail.
  const result = await runAutomationTool(
    "preview",
    { automation_id: "1ac73f1c-5ee5-4a89-a649-96c3c2ee69df" },
    ambiguousInboxDeps(log, previewed),
  );

  assertEquals(result.logStatus, "success", "a stored rule can be previewed by its id alone");
  const payload = result.result.structuredContent as any;
  assertEquals(
    payload.inbox_id,
    STORED_RULE.inbox_id,
    "and it previews the rule's OWN mailbox, which the result names",
  );
  assertEquals(previewed.calls.length, 1, "the search ran once");
  assertEquals(log.inserts.length, 0, "still a dry run: nothing is written");
  assertEquals(log.updates.length, 0, "and nothing is updated");
});

Deno.test("an explicit inbox still wins over the stored rule's own", async () => {
  // Previewing a stored filter against a DIFFERENT mailbox is a legitimate
  // read-only question, and it is the workaround callers were told to use, so
  // it must keep working byte for byte.
  const log: FakeDbLog = { inserts: [], updates: [], rows: { triage_rules: [STORED_RULE] } };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool(
    "preview",
    { automation_id: "1ac73f1c-5ee5-4a89-a649-96c3c2ee69df", inbox_id: "inbox-2" },
    ambiguousInboxDeps(log, previewed),
  );

  assertEquals(result.logStatus, "success", "the explicit selector is honoured");
  assertEquals(
    (result.result.structuredContent as any).inbox_id,
    "inbox-2",
    "and the result names the mailbox that actually ran",
  );
});

Deno.test("a blank inbox_id does not suppress the stored rule's inbox", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: { triage_rules: [STORED_RULE] } };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool(
    "preview",
    { automation_id: "1ac73f1c-5ee5-4a89-a649-96c3c2ee69df", inbox_id: "   " },
    ambiguousInboxDeps(log, previewed),
  );

  assertEquals(result.logStatus, "success", "whitespace is not a selector");
  assertEquals(
    (result.result.structuredContent as any).inbox_id,
    STORED_RULE.inbox_id,
    "the rule's own inbox is still used",
  );
});

Deno.test("previewing an UNSAVED filter still needs an inbox, and the error says so", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: {} };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool(
    "preview",
    { filter: { from: "news@example.com" } },
    ambiguousInboxDeps(log, previewed),
  );

  assert(result.result.isError === true, "there is no record that knows which mailbox is meant");
  const text = result.result.content[0].text;
  assert(
    text.includes("Previewing an unsaved filter needs an inbox"),
    `the error explains what is actually missing: ${text}`,
  );
  assert(
    text.includes("automation_id"),
    `and points at the case that needs nothing: ${text}`,
  );
  // The resolver's own roster survives, so the retry is one call away.
  assert(text.includes("inbox-1"), `the accessible inboxes are named inline: ${text}`);
  assertEquals(previewed.calls.length, 0, "no mailbox was searched");
});

Deno.test("preview of an unknown automation_id never touches a mailbox", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: {} };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool(
    "preview",
    { automation_id: "1ac73f1c-5ee5-4a89-a649-96c3c2ee69df" },
    ambiguousInboxDeps(log, previewed),
  );

  assert(result.result.isError === true, "an id naming no rule is an error");
  assertEquals(result.logErrorCode, "not_found", "the missing RULE is the complaint, not the inbox");
  assertEquals(previewed.calls.length, 0, "and no mailbox was searched");
});

Deno.test("automation delete is a soft delete that keeps run history", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: { triage_rules: [{ id: "rule-1" }] } };
  const previewed = { calls: [] as any[] };
  const { runAutomationTool } = await import("./triage-engine.ts");

  await runAutomationTool("delete", {
    automation_id: "11111111-2222-3333-4444-555555555555",
  }, automationDeps(log, previewed));

  const patch = log.updates[0].patch;
  assert(typeof patch.deleted_at === "string", "deleted_at is stamped");
  assertEquals(patch.enabled, false, "and the rule is switched off");
  assertEquals(patch.next_run_at, null, "so nothing further is scheduled");
});

Deno.test("automation create refuses an action the calling key lacks the scope for", async () => {
  const log: FakeDbLog = { inserts: [], updates: [], rows: {} };
  const previewed = { calls: [] as any[] };
  const deps = automationDeps(log, previewed);
  // A key that may manage automations but may not send.
  deps.caller.scopes = ["read:email", "manage:automations"];
  const { runAutomationTool } = await import("./triage-engine.ts");

  const result = await runAutomationTool("create", {
    inbox_id: "inbox-1",
    name: "Forward invoices",
    filter: { subject: "invoice" },
    rule_action: { type: "forward", to: ["ap@example.com"] },
    interval_minutes: 60,
  }, deps);

  assert(result.result.isError === true, "the rule can never do more than the key itself may do");
  assertEquals(result.logErrorCode, "scope_denied", "and says so plainly");
  assertEquals(log.inserts.length, 0, "nothing is written");
});

// ---------------------------------------------------------------------------
// label on every provider
//
// `label` shipped Gmail-only. It is not: Outlook calls it a category and IMAP
// calls it a keyword, and IMAP is 110 of the 163 connected inboxes, so the
// Gmail-only version was wrong for the majority case. What survives from the
// old restriction is a NAME check, and only on IMAP, where a keyword is an atom.
// ---------------------------------------------------------------------------

/** A create-a-label-rule call against one provider. */
async function createLabelRule(
  provider: string,
  label: string,
): Promise<{ result: any; log: FakeDbLog }> {
  const log: FakeDbLog = { inserts: [], updates: [], rows: {} };
  const previewed = { calls: [] as any[] };
  const deps = automationDeps(log, previewed);
  deps.resolveInbox = () =>
    Promise.resolve({
      ok: true,
      inbox: { id: "inbox-1", workspace_id: "ws-1", email_address: "a@b.com", provider },
    });
  const { runAutomationTool } = await import("./triage-engine.ts");
  const result = await runAutomationTool("create", {
    inbox_id: "inbox-1",
    name: "Tag receipts",
    filter: { subject: "receipt" },
    rule_action: { type: "label", label },
    interval_minutes: 60,
  }, deps);
  return { result, log };
}

Deno.test("a label rule now validates on Gmail, Outlook and IMAP alike", async () => {
  for (const provider of ["gmail", "outlook", "imap"]) {
    const { result, log } = await createLabelRule(provider, "Receipts");
    assertEquals(result.logStatus, "success", `a label rule is accepted on ${provider}`);
    assertEquals(log.inserts.length, 1, `and is stored on ${provider}`);
    assertEquals(
      log.inserts[0].row.action,
      { type: "label", label: "Receipts" },
      "the label is stored VERBATIM, so the rule reads back as it was written",
    );
  }
});

Deno.test("an IMAP label that cannot be a legal keyword is refused when it is written", async () => {
  // An IMAP keyword is an atom, so these characters cannot appear in one.
  // Silently stripping them would leave the mailbox holding a keyword the
  // dashboard never shows, so the rule is refused instead.
  for (const label of ["Sale (50%)", "Work [urgent]", 'Say "hi"', "back\\slash", "{braced}"]) {
    const { result, log } = await createLabelRule("imap", label);
    assert(result.result.isError === true, `"${label}" is refused on IMAP`);
    assertEquals(log.inserts.length, 0, `and no rule row is written for "${label}"`);
    const text = (result.result.content[0] as any).text as string;
    assert(
      text.includes("IMAP keyword"),
      "the refusal names the IMAP keyword, so the user knows what the constraint is",
    );
    assert(text.includes("move action"), "and points at the action that has no such limit");
  }
});

Deno.test("an IMAP label may not begin with a backslash", async () => {
  // That namespace belongs to system flags (\Seen, \Flagged). A rule that set
  // one would be a rule that could mark mail read under another name.
  const { result, log } = await createLabelRule("imap", "\\Seen");
  assert(result.result.isError === true, "a system-flag-shaped keyword is refused");
  assertEquals(log.inserts.length, 0, "and nothing is written");
  const text = (result.result.content[0] as any).text as string;
  assert(text.includes("system flags"), "the refusal says why that namespace is off limits");
});

Deno.test("spaces in an IMAP label become underscores, and the caller is told so", async () => {
  const { result, log } = await createLabelRule("imap", "Order updates");
  assertEquals(result.logStatus, "success", "a multi-word label is accepted");
  assertEquals(
    log.inserts[0].row.action.label,
    "Order updates",
    "the rule stores what the user typed",
  );
  const payload = result.result.structuredContent as any;
  assert(
    String(payload.message).includes("Order_updates"),
    "but the caller is told the KEYWORD the mailbox will actually carry",
  );
  assert(
    String(payload.label_applied_as).includes("IMAP keyword"),
    "and the noun is named, because IMAP does not have labels",
  );
});

Deno.test("an Outlook label rule says it will be applied as a category", async () => {
  const { result } = await createLabelRule("outlook", "Receipts");
  const payload = result.result.structuredContent as any;
  assert(
    String(payload.label_applied_as).includes("Outlook category"),
    "Outlook calls it a category, and the copy should not pretend otherwise",
  );
});

// ---------------------------------------------------------------------------
// What a forward rule discloses when it is created.
//
// MEASURED 2026-09-20: creating a forward rule answered only "Created and
// DISABLED...", while the label rule right beside it explains its own
// keyword/category mapping. Forward is the one rule type whose effect is
// visible OUTSIDE the mailbox, and the fact that every match stops at a human
// approval is the single most important thing about it — the tool description
// says so in capitals, and the result said nothing.
// ---------------------------------------------------------------------------

/** A create-a-forward-rule call, with a key that may actually send. */
async function createForwardRule(): Promise<{ result: any; log: FakeDbLog }> {
  const log: FakeDbLog = { inserts: [], updates: [], rows: {} };
  const previewed = { calls: [] as any[] };
  const deps = automationDeps(log, previewed);
  const { runAutomationTool } = await import("./triage-engine.ts");
  const result = await runAutomationTool("create", {
    inbox_id: "inbox-1",
    name: "Forward invoices",
    filter: { subject: "invoice" },
    rule_action: { type: "forward", to: ["ap@example.com"] },
    interval_minutes: 60,
  }, deps);
  return { result, log };
}

Deno.test("a forward rule's create result says it is held for approval", async () => {
  const { result } = await createForwardRule();
  assertEquals(result.logStatus, "success", "a forward rule is accepted");
  const payload = result.result.structuredContent as any;
  const message = String(payload.message);
  assert(
    message.includes("Created and DISABLED"),
    "the existing disclosure is kept — both facts matter",
  );
  assert(message.includes("approval"), "and the approval hold is now stated too");
  assert(
    message.includes("whatever this inbox's approval setting says"),
    "the inbox's own approval setting does not change it",
  );
  assert(message.includes("no-approval rule"), "and it names the one thing that does");
  assertEquals(
    payload.held_for_approval,
    true,
    "with a machine-readable half, so a client need not parse the prose",
  );
});

Deno.test("a non-forward rule carries no approval note", async () => {
  // Same rule as every other note in this file: a line that says nothing new
  // is noise. move/label/mark_read/draft_reply never leave the mailbox.
  const { result } = await createLabelRule("gmail", "Receipts");
  const payload = result.result.structuredContent as any;
  assertEquals(payload.held_for_approval, undefined, "no held_for_approval flag");
  assertEquals(String(payload.message).includes("approval"), false, "no approval wording");
});

Deno.test("a Gmail label rule carries no rename note, because nothing is renamed", async () => {
  const { result } = await createLabelRule("gmail", "Order updates");
  const payload = result.result.structuredContent as any;
  assert(
    payload.label_applied_as === undefined,
    "a note that says nothing new is noise",
  );
});

Deno.test("the IMAP keyword rules are exactly what the seam will send", () => {
  const ok = normalizeImapKeyword("  Order   updates  ");
  assert(ok.ok === true, "a multi-word label normalises");
  if (ok.ok) {
    assertEquals(ok.target.applied_as, "Order_updates", "runs of whitespace collapse to one underscore");
    assertEquals(ok.target.transformed, true, "and the transformation is reported, never silent");
    assertEquals(ok.target.kind, "keyword", "IMAP calls it a keyword");
  }
  const untouched = normalizeImapKeyword("Receipts");
  assert(untouched.ok === true && untouched.target.transformed === false, "a legal keyword is left alone");
  assert(normalizeImapKeyword("").ok === false, "an empty label is refused");
  assert(normalizeImapKeyword("kvittering-2026_q3").ok === true, "hyphens, digits and underscores are legal");
  assert(normalizeImapKeyword("\u53d7\u636e").ok === false, "non-ASCII cannot be an IMAP atom, so it is refused rather than mangled");
  assert(normalizeImapKeyword("x".repeat(MAX_IMAP_KEYWORD_CHARS + 1)).ok === false, "over-long keywords are refused");
  assert(normalizeImapKeyword("x".repeat(MAX_IMAP_KEYWORD_CHARS)).ok === true, "and the ceiling itself is allowed");
});

Deno.test("labelTargetFor names the right thing per provider", () => {
  const gmail = labelTargetFor("gmail", "Order updates");
  assert(gmail.ok === true && gmail.target.kind === "label", "Gmail has labels");
  assert(gmail.ok === true && gmail.target.applied_as === "Order updates", "and no naming constraint");
  const outlook = labelTargetFor("outlook", "Order updates");
  assert(outlook.ok === true && outlook.target.kind === "category", "Outlook has categories");
  assert(outlook.ok === true && outlook.target.applied_as === "Order updates", "and no naming constraint");
  const imap = labelTargetFor("imap", "Order updates");
  assert(imap.ok === true && imap.target.kind === "keyword", "IMAP has keywords");
  // A service we have never heard of is IMAP-shaped, not waved through: every
  // IMAP service is stored as provider="imap", so an unknown value is a bug or
  // a new IMAP service, and both want the stricter answer.
  const unknown = labelTargetFor("some-new-imap-service", "Order updates");
  assert(unknown.ok === true && unknown.target.kind === "keyword", "an unknown provider is treated as IMAP");
});

// ---------------------------------------------------------------------------
// The Outlook merge
//
// THE DATA-LOSS CASE. Graph's `categories` is a REPLACE: a PATCH carrying one
// category makes it the message's ONLY category. A rule that labelled 200
// messages without reading first would strip every category the user had put on
// them, unrecoverably and unattended, which is the worst thing this feature
// could do.
// ---------------------------------------------------------------------------

Deno.test("the Outlook merge preserves the categories a message already has", () => {
  const merged = mergeOutlookCategories(["Personal", "Tax"], "Receipts");
  assertEquals(
    merged.categories,
    ["Personal", "Tax", "Receipts"],
    "the PATCH body carries the EXISTING categories plus the new one, never the new one alone",
  );
  assertEquals(merged.changed, true, "and the write is worth making");
});

Deno.test("the Outlook merge skips the write when the category is already there", () => {
  const merged = mergeOutlookCategories(["Personal", "Receipts"], "Receipts");
  assertEquals(merged.changed, false, "nothing to add means no PATCH at all");
  assertEquals(merged.categories, ["Personal", "Receipts"], "and nothing is reordered or dropped");
});

Deno.test("the Outlook merge matches case-insensitively and keeps the existing casing", () => {
  // Outlook's own category list is case-insensitive, so "receipts" and
  // "Receipts" are one category. Rewriting the casing would be a silent edit of
  // something the user named.
  const merged = mergeOutlookCategories(["receipts"], "Receipts");
  assertEquals(merged.changed, false, "the category is recognised as already present");
  assertEquals(merged.categories, ["receipts"], "with the user's casing untouched");
});

Deno.test("the Outlook merge on a message with no categories yet writes just the one", () => {
  assertEquals(mergeOutlookCategories([], "Receipts").categories, ["Receipts"], "the empty case still works");
});

Deno.test("an Outlook label run sends a PATCH that keeps the pre-existing categories", async () => {
  // The engine-level half of the same property: `applyAction` here stands in for
  // index.ts's `applyLabelToMessage` and records the body it would have PATCHed,
  // so the assertion is on WHAT REACHES THE PROVIDER, not on the merge alone.
  const state = freshState({
    inbox: { id: "inbox-1", workspace_id: "ws-1", email_address: "a@b.com", provider: "outlook" },
  });
  const patches: any[] = [];
  const mailbox = new Map<string, string[]>([
    ["msg-a", ["Personal", "Tax"]],
    ["msg-b", ["Receipts"]],
  ]);
  const deps: TriageDeps = {
    ...fakeDeps(state, [fakeMatch("msg-a"), fakeMatch("msg-b")], { calls: [] }),
    applyAction: (input) => {
      const label = (input.action as any).label as string;
      const merged = mergeOutlookCategories(mailbox.get(input.match.id) ?? [], label);
      if (merged.changed) patches.push({ id: input.match.id, categories: merged.categories });
      return Promise.resolve({
        ok: true,
        detail: {
          label,
          applied_as: label,
          target: "category",
          ...(merged.changed ? {} : { already_present: true }),
        },
        undo: merged.changed ? { op: "label", message_id: input.match.id } : null,
      });
    },
  };

  const summary = await runTriageRule(deps, fakeRule({ action: { type: "label", label: "Receipts" } }));

  assertEquals(summary.succeeded, 2, "both messages are handled");
  assertEquals(patches.length, 1, "only the message that was missing the category is written to");
  assertEquals(
    patches[0].categories,
    ["Personal", "Tax", "Receipts"],
    "and that write CARRIES THE USER'S EXISTING CATEGORIES: dropping them would be silent data loss",
  );
  const items = state.runItems.filter((i) => i.outcome === "applied");
  assertEquals(items[0].detail.target, "category", "the run log names what the provider actually calls it");
  assertEquals(items[1].detail.already_present, true, "and says when the message already carried it");
  assertEquals(items[1].undo_state, null, "with no undo, because nothing was done to reverse");
});

Deno.test("a run log records the name the mailbox actually carries, not the one typed", async () => {
  const state = freshState({
    inbox: { id: "inbox-1", workspace_id: "ws-1", email_address: "a@b.com", provider: "imap" },
  });
  const deps: TriageDeps = {
    ...fakeDeps(state, [fakeMatch("msg-a")], { calls: [] }),
    applyAction: (input) => {
      const label = (input.action as any).label as string;
      const target = labelTargetFor("imap", label);
      const appliedAs = target.ok ? target.target.applied_as : label;
      return Promise.resolve({
        ok: true,
        detail: { label, applied_as: appliedAs, target: "keyword" },
        undo: { op: "label", message_id: input.match.id, applied_as: appliedAs },
      });
    },
  };

  await runTriageRule(deps, fakeRule({ action: { type: "label", label: "Order updates" } }));

  const item = state.runItems[0];
  assertEquals(item.detail.label, "Order updates", "what was asked for");
  assertEquals(item.detail.applied_as, "Order_updates", "and what the mailbox actually holds");
  assertEquals(item.detail.target, "keyword", "under the name IMAP uses for it");
});

Deno.test("a run that cannot apply a keyword fails loudly rather than reporting success", async () => {
  // The silent-failure case the PERMANENTFLAGS check exists to prevent: a server
  // that does not keep custom keywords must produce a failed run item, not an
  // applied one over a mailbox where nothing changed.
  const state = freshState({
    inbox: { id: "inbox-1", workspace_id: "ws-1", email_address: "a@b.com", provider: "imap" },
  });
  const deps: TriageDeps = {
    ...fakeDeps(state, [fakeMatch("msg-a")], { calls: [] }),
    applyAction: () => Promise.resolve({ ok: false, error_code: "imap_keywords_unsupported" }),
  };

  const summary = await runTriageRule(deps, fakeRule({ action: { type: "label", label: "Receipts" } }));

  assertEquals(summary.failed, 1, "the message counts as failed");
  assertEquals(summary.succeeded, 0, "and never as applied");
  assertEquals(state.runItems[0].outcome, "failed", "the run log says so");
  assertEquals(
    state.runItems[0].detail.error_code,
    "imap_keywords_unsupported",
    "with a code that names the cause instead of a generic provider error",
  );
});

Deno.test("PERMANENTFLAGS decides whether a server takes custom keywords", () => {
  assertEquals(
    permanentFlagsAllowKeyword(["\\Seen", "\\Deleted", "\\*"], "Receipts"),
    true,
    "\\* is the server saying a client may invent keywords",
  );
  assertEquals(
    permanentFlagsAllowKeyword(["\\Seen", "\\Deleted"], "Receipts"),
    false,
    "a fixed list without \\* means this keyword will not stick",
  );
  assertEquals(
    permanentFlagsAllowKeyword(["\\Seen", "Receipts"], "receipts"),
    true,
    "a pre-provisioned keyword counts, case-insensitively",
  );
  assertEquals(
    permanentFlagsAllowKeyword(null, "Receipts"),
    null,
    "no PERMANENTFLAGS at all is an absence of information, not a refusal",
  );
});

Deno.test("PERMANENTFLAGS is parsed out of the SELECT response", () => {
  assertEquals(
    parsePermanentFlags([
      "* 231 EXISTS",
      "* OK [PERMANENTFLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft \\*)] Limited",
    ]),
    ["\\Answered", "\\Flagged", "\\Deleted", "\\Seen", "\\Draft", "\\*"],
    "the untagged OK response code is where custom-keyword support is announced",
  );
  assertEquals(
    parsePermanentFlags(["* 231 EXISTS", "* OK [UIDVALIDITY 1] UIDs valid"]),
    null,
    "a SELECT that never mentions PERMANENTFLAGS yields null, not an empty list",
  );
});

Deno.test("a move whose destination is trash is refused", () => {
  // Blocking an action literally named "delete" is not enough on its own:
  // every provider empties trash on a timer, so a move there is an
  // unattended delete with a delayed fuse. The product claim is that
  // automations never delete mail, so the destination is checked too.
  for (
    const folder of [
      "Trash",
      "trash",
      "TRASH",
      "Bin",
      "Deleted Items",
      "deleted  items",
      "Deleted Messages",
      // Provider-prefixed paths must resolve to the same leaf.
      "[Gmail]/Trash",
      "INBOX.Trash",
      "INBOX/Deleted Items",
    ]
  ) {
    const result = validateTriageAction({ type: "move", folder });
    assert(!result.ok, `move to '${folder}' must be refused`);
    assert(
      !result.ok && /empties its trash/i.test(result.error),
      `refusal for '${folder}' must explain why, got: ${!result.ok ? result.error : ""}`,
    );
  }
});

Deno.test("a move to an ordinary folder is still allowed", () => {
  // The guard must not overreach: only the destination is checked, and only
  // against trash-like leaves. Moving mail OUT of trash, and any folder whose
  // name merely contains one of those words, stay allowed.
  for (
    const folder of [
      "Archive", "Clients", "Receipts 2026", "Trashed drafts", "Junk mail leads",
      // Junk and spam are ordinary destinations (decided 2026-10-20): filing
      // unwanted mail there is a main reason people build automations.
      "Junk", "Spam", "Junk Email", "JunkEmail", "Bulk", "Bulk Mail", "INBOX.Spam", "[Gmail]/Spam",
      "Spamverdacht", "Courrier indésirable", "Correo no deseado", "迷惑メール",
    ]
  ) {
    const result = validateTriageAction({ type: "move", folder });
    assert(result.ok, `move to '${folder}' must be allowed, got: ${!result.ok ? result.error : ""}`);
  }
});

Deno.test("a move to a localized trash folder is refused", () => {
  // Until 2026-10-20 the refused list was a few English words, so a rule moving
  // mail to "Papierkorb" saved and then deleted it on the provider's timer. The
  // set is now derived from the folder resolver's own localized names.
  for (
    const folder of [
      "Papierkorb",
      "INBOX.Papierkorb",
      "Корзина",
      "Éléments supprimés",
      "INBOX/Éléments supprimés",
      // NFD input (e + combining acute) must match the NFC list entry.
      "E\u0301le\u0301ments supprime\u0301s",
      "Gelöschte Elemente",
      "Cestino",
      "Prullenbak",
      "Papirkurv",
      "ごみ箱",
      "휴지통",
      "已删除邮件",
      // Provider-native ids of the same folder.
      "deleteditems",
      "[Gmail]/Bin",
    ]
  ) {
    const result = validateTriageAction({ type: "move", folder });
    assert(!result.ok, `move to '${folder}' must be refused`);
    assert(
      !result.ok && /empties its trash/i.test(result.error),
      `refusal for '${folder}' must explain why, got: ${!result.ok ? result.error : ""}`,
    );
  }
});

Deno.test("every localized trash name the resolver knows is refused", () => {
  // The derivation itself: a name added to IMAP_ALIAS_ALTERNATE_NAMES for
  // resolving is refused here with no second edit.
  for (const name of IMAP_ALIAS_ALTERNATE_NAMES.trash) {
    assert(isForbiddenMoveDestination(name), `trash name '${name}' must be refused`);
    assert(isForbiddenMoveDestination(`INBOX/${name}`), `'INBOX/${name}' must be refused`);
  }
  // And the other roles are not: spam, Sent, Drafts and Archive are ordinary
  // destinations for an automation.
  for (const role of ["spam", "sent", "drafts", "archive"]) {
    for (const name of IMAP_ALIAS_ALTERNATE_NAMES[role]) {
      assert(!isForbiddenMoveDestination(name), `${role} name '${name}' must stay allowed`);
    }
  }
});

Deno.test("a destination the provider flags as trash is refused at run time", async () => {
  // "Müll" is in no name list, so it passes validation; the IMAP server flags
  // it \\Trash, so moving mail there is still a delete on a timer.
  const state = freshState();
  const applied = { calls: [] as any[] };
  const deps = fakeDeps(state, [fakeMatch("msg-a")], applied, undefined, {
    resolveFolder: (_inbox, name) => Promise.resolve({ id: name, verified: true, forbiddenRole: "trash" }),
  });
  const summary = await runTriageRule(deps, fakeRule({ action: { type: "move", folder: "Müll" } }));
  assertEquals(summary.status, "failed", "the run fails");
  assertEquals(summary.error_code, "invalid_action", "as an invalid rule");
  assertEquals(applied.calls.length, 0, "and moves nothing");
});

Deno.test("a destination that resolves to a trash id is refused at run time", async () => {
  // A rule's name can resolve to the provider's own trash by role, e.g. a Gmail
  // alias landing on the TRASH system label.
  for (const id of ["TRASH", "deleteditems", "[Gmail]/Trash", "INBOX.Papierkorb"]) {
    const state = freshState();
    const applied = { calls: [] as any[] };
    const deps = fakeDeps(state, [fakeMatch("msg-a")], applied, undefined, {
      resolveFolder: () => Promise.resolve({ id, verified: true }),
    });
    const summary = await runTriageRule(deps, fakeRule({ action: { type: "move", folder: "Clients" } }));
    assertEquals(summary.error_code, "invalid_action", `resolved id '${id}' must be refused`);
    assertEquals(applied.calls.length, 0, `nothing moved into '${id}'`);
  }
});

Deno.test("only the SPECIAL-USE \\Trash flag is refused", () => {
  assertEquals(purgedRoleFromFlags(["\\HasNoChildren", "\\Trash"]), "trash", "\\Trash");
  assertEquals(purgedRoleFromFlags(["\\trash"]), "trash", "flags compare case-insensitively");
  assertEquals(purgedRoleFromFlags(["\\Junk"]), null, "junk is an allowed destination");
  assertEquals(purgedRoleFromFlags(["\\Archive"]), null, "archive is an ordinary destination");
  assertEquals(purgedRoleFromFlags([]), null, "no flags, no role");
});

// ---------------------------------------------------------------------------
// The reported error code: a folder that exists must never be reported missing
//
// 2026-09-16. One AOL mailbox logged 50 `folder_not_found` rows on triage_move
// while the same rules moved 4380 messages into the same four folders the same
// day. The destination is resolved once per run, against the provider's own
// listing, before any message is touched; when the provider then refuses the
// copy with `[TRYCREATE]` the folder has not evaporated between two commands
// on one connection. The row sent whoever read it after a folder that was
// demonstrably there.
// ---------------------------------------------------------------------------

Deno.test("a verified destination turns a provider's 'no such mailbox' into provider_error", () => {
  assertEquals(
    reportedActionErrorCode("folder_not_found", "move", true),
    "provider_error",
    "the listing said the folder is there, so the refusal is the provider's problem",
  );
});

Deno.test("an UNVERIFIED destination keeps folder_not_found", () => {
  // The name was not in the listing and was passed through on the chance it is
  // a provider id we could not enumerate. Here "that mailbox does not exist" is
  // very probably the literal truth, and it is the only signal a genuinely
  // deleted folder has left.
  assertEquals(
    reportedActionErrorCode("folder_not_found", "move", false),
    "folder_not_found",
    "an unverified destination must stay diagnosable",
  );
});

Deno.test("only move is reinterpreted; every other action keeps its code", () => {
  for (const action of ["label", "mark_read", "forward", "draft_reply"] as const) {
    assertEquals(
      reportedActionErrorCode("folder_not_found", action, true),
      "folder_not_found",
      `${action} has no resolved destination, so it has no grounds to widen`,
    );
  }
});

Deno.test("the widening is narrow: no other code is touched, on either verification", () => {
  for (const verified of [true, false]) {
    for (
      const code of [
        "provider_error",
        "message_not_found",
        "auth_failed",
        "imap_auth_failed",
        "connection_limit",
        "search_timeout",
        "folder_ambiguous",
        "folder_already_exists",
      ]
    ) {
      assertEquals(
        reportedActionErrorCode(code, "move", verified),
        code,
        `${code} must pass through untouched (verified=${verified})`,
      );
    }
  }
});

Deno.test("a missing code is still provider_error, not null", () => {
  // `activity_log.status = 'error'` with no code is the shape this taxonomy
  // spent a bugfix removing; it must not come back through this function.
  assertEquals(reportedActionErrorCode(null, "move", true), "provider_error", "null");
  assertEquals(reportedActionErrorCode(undefined, "move", false), "provider_error", "undefined");
  assertEquals(reportedActionErrorCode("", "label", true), "provider_error", "empty string");
});

Deno.test("a returned folder_not_found on a verified destination is metered as provider_error", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const metered: any[] = [];
  const deps = fakeDeps(state, [fakeMatch("msg-a")], applied, {
    ok: false,
    error_code: "folder_not_found",
  }, { meter: (input) => (metered.push(input), Promise.resolve()) });

  const summary = await runTriageRule(deps, fakeRule());

  assertEquals(summary.failed, 1, "the action still failed; only the noun changes");
  assertEquals(summary.status, "completed_with_errors", "the run is still honest about it");
  assertEquals(metered.length, 1, "one metered action");
  assertEquals(
    metered[0].errorCode,
    "provider_error",
    "activity_log must not say the folder is missing when the listing found it",
  );
  const item = state.runItems.find((i) => i.outcome === "failed");
  assertEquals(
    item.detail.error_code,
    "provider_error",
    "the run item the customer reads must say the same thing as the log",
  );
});

Deno.test("a THROWN [TRYCREATE] on a verified destination is also metered as provider_error", async () => {
  // The two paths out of applyAction (return a failure, throw one) both carry
  // this condition, and before the settling moved below the try/catch they
  // disagreed about the same refusal.
  const state = freshState();
  const applied = { calls: [] as any[] };
  const metered: any[] = [];
  const deps = fakeDeps(state, [fakeMatch("msg-a")], applied, { ok: true }, {
    applyAction: () => {
      throw new Error("UID COPY failed: [TRYCREATE] Mailbox does not exist");
    },
    meter: (input) => (metered.push(input), Promise.resolve()),
  });

  await runTriageRule(deps, fakeRule());

  assertEquals(
    metered[0].errorCode,
    "provider_error",
    "a thrown mailbox-missing on a verified destination is the provider, not the folder",
  );
});

Deno.test("the same thrown [TRYCREATE] on an UNVERIFIED destination stays folder_not_found", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const metered: any[] = [];
  const deps = fakeDeps(state, [fakeMatch("msg-a")], applied, { ok: true }, {
    resolveFolder: (_inbox, name) => Promise.resolve({ id: name, verified: false }),
    applyAction: () => {
      throw new Error("UID COPY failed: [NONEXISTENT] Mailbox does not exist");
    },
    meter: (input) => (metered.push(input), Promise.resolve()),
  });

  await runTriageRule(deps, fakeRule());

  assertEquals(
    metered[0].errorCode,
    "folder_not_found",
    "a folder the provider never listed and then refused is a missing folder",
  );
});

Deno.test("the resolved destination's verification reaches every action", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const deps = fakeDeps(state, [fakeMatch("msg-a"), fakeMatch("msg-b")], applied, undefined, {
    resolveFolder: (_inbox, name) => Promise.resolve({ id: `id-of-${name}`, verified: false }),
  });

  await runTriageRule(deps, fakeRule());

  assertEquals(applied.calls.length, 2, "both messages acted on");
  for (const call of applied.calls) {
    assertEquals(call.destinationId, "id-of-Newsletters", "the resolved id is carried");
    assertEquals(call.destinationVerified, false, "and so is what is known about it");
  }
});

// ---------------------------------------------------------------------------
// A destination that is not there must stop the rule, and tell the owner
//
// 2026-10-02. One rule failed `triage_move` with `folder_not_found` about
// fifteen times a day for a week, with zero successful moves. Every one of
// those runs ended `completed_with_errors`, which reset `consecutive_failures`
// to 0, so the ceiling was never reached: no auto-disable, no notification.
// The 09-16 fix above made the per-message code accurate and stopped there.
// ---------------------------------------------------------------------------

/** The provider never listed the destination: a best-effort pass-through. */
const UNVERIFIED: Partial<TriageDeps> = {
  resolveFolder: (_inbox, name) => Promise.resolve({ id: name, verified: false }),
};

const MISSING: TriageActionOutcome = { ok: false, error_code: "folder_not_found" };

Deno.test("a run whose every move hit a missing destination is a FAILED run and counts", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const deps = fakeDeps(state, [fakeMatch("msg-a"), fakeMatch("msg-b")], applied, MISSING, UNVERIFIED);

  const summary = await runTriageRule(deps, fakeRule({ consecutive_failures: 1 }));

  assertEquals(summary.status, "failed", "nothing the rule exists to do happened");
  assertEquals(summary.error_code, TRIAGE_RUN_ERROR_DESTINATION_MISSING, "and the run says why");
  assertEquals(summary.failed, 2, "the per-message counts are kept");
  assertEquals(summary.succeeded, 0, "nothing was moved");
  const release = state.released[0];
  assertEquals(release.consecutive_failures, 2, "the counter increments instead of resetting");
  assertEquals(release.enabled, undefined, "below the ceiling the rule stays on");
  assertEquals(state.runs[0].status, "failed", "the run row agrees with the summary");
  assert(
    String(state.runs[0].error_detail).includes('"Newsletters"'),
    "the run log names the rule's own destination, which is what the owner has to fix",
  );
});

Deno.test("the fifth such run disables the rule and notifies, naming the missing folder as the cause", async () => {
  const state = freshState();
  const notified: any[] = [];
  const deps = fakeDeps(state, [fakeMatch("msg-a")], { calls: [] }, MISSING, {
    ...UNVERIFIED,
    notifyRuleDisabled: (input) => (notified.push(input), Promise.resolve()),
  });

  await runTriageRule(deps, fakeRule({ consecutive_failures: 4 }));

  const release = state.released[0];
  assertEquals(release.consecutive_failures, 5, "the ceiling is reached");
  assertEquals(release.enabled, false, "so the rule switches itself off");
  const reason = String(release.disabled_reason);
  assert(
    reason.includes("destination folder does not exist"),
    `disabled_reason must say the destination folder is missing, got: ${reason}`,
  );
  // The dashboard reads the code back out of this sentence (LAST_ERROR_RE in
  // apps/web/src/lib/automations/rules.ts), so its shape is a contract.
  assertEquals(
    /Last error:\s*([a-z0-9_]+)/i.exec(reason)?.[1],
    TRIAGE_RUN_ERROR_DESTINATION_MISSING,
    "the dashboard can still parse the code",
  );
  assert(!reason.includes("Newsletters"), "the folder name stays out of disabled_reason");
  assertEquals(notified.length, 1, "the owner is told, once");
  assertEquals(notified[0].errorCode, TRIAGE_RUN_ERROR_DESTINATION_MISSING, "with the real cause");
  assertEquals(notified[0].consecutiveFailures, 5, "and the count");
});

Deno.test("a THROWN mailbox-missing on an unverified destination counts the same way", async () => {
  const state = freshState();
  const deps = fakeDeps(state, [fakeMatch("msg-a")], { calls: [] }, { ok: true }, {
    ...UNVERIFIED,
    applyAction: () => {
      throw new Error("UID COPY failed: [TRYCREATE] Mailbox does not exist");
    },
  });

  const summary = await runTriageRule(deps, fakeRule({ consecutive_failures: 2 }));

  assertEquals(summary.status, "failed", "returned or thrown, it is the same refusal");
  assertEquals(state.released[0].consecutive_failures, 3, "and it counts once per run");
});

Deno.test("a run with NO matching mail is not a failure, and does not wipe the count either", async () => {
  // Not counted: nothing was attempted, so nothing failed.
  const state = freshState();
  const summary = await runTriageRule(
    fakeDeps(state, [], { calls: [] }, MISSING, UNVERIFIED),
    fakeRule({ consecutive_failures: 3 }),
  );
  assertEquals(summary.status, "skipped", "an empty run is still just an empty run");
  assertEquals(summary.error_code, null, "with no error");
  assertEquals(state.released[0].enabled, undefined, "and it disables nothing");
  // Not reset: the rule that prompted this fix matched mail on about fifteen
  // runs a day and nothing on the rest. Resetting here would mean five
  // consecutive failures could never accumulate.
  assertEquals(
    state.released[0].consecutive_failures,
    3,
    "an empty run on an unverified destination leaves the counter where it was",
  );

  // Even one run short of the ceiling, an empty run must not tip it over.
  const near = freshState();
  await runTriageRule(
    fakeDeps(near, [], { calls: [] }, MISSING, UNVERIFIED),
    fakeRule({ consecutive_failures: 4 }),
  );
  assertEquals(near.released[0].consecutive_failures, 4, "still four");
  assertEquals(near.released[0].enabled, undefined, "still enabled");
});

Deno.test("an empty run on a VERIFIED destination still resets the counter, as before", async () => {
  const state = freshState();
  await runTriageRule(fakeDeps(state, [], { calls: [] }), fakeRule({ consecutive_failures: 3 }));
  assertEquals(state.released[0].consecutive_failures, 0, "the listing vouched for the folder");
});

Deno.test("an empty run of a non-move rule still resets the counter, as before", async () => {
  const state = freshState();
  await runTriageRule(
    fakeDeps(state, [], { calls: [] }, { ok: true }, UNVERIFIED),
    fakeRule({ consecutive_failures: 3, action: { type: "mark_read" } }),
  );
  assertEquals(state.released[0].consecutive_failures, 0, "no destination, no exception");
});

Deno.test("a MIXED run keeps today's behaviour: completed_with_errors and a reset counter", async () => {
  const state = freshState();
  let call = 0;
  const deps = fakeDeps(state, [fakeMatch("msg-a"), fakeMatch("msg-b")], { calls: [] }, MISSING, {
    ...UNVERIFIED,
    // The first move lands, the second is refused.
    applyAction: () => Promise.resolve(call++ === 0 ? { ok: true } : MISSING),
  });

  const summary = await runTriageRule(deps, fakeRule({ consecutive_failures: 4 }));

  assertEquals(summary.status, "completed_with_errors", "one move worked, so the run did");
  assertEquals(summary.error_code, null, "no run-level error");
  assertEquals(state.released[0].consecutive_failures, 0, "a success proves the destination");
  assertEquals(state.released[0].enabled, undefined, "and nothing is disabled");
});

Deno.test("a run that failed for a DIFFERENT reason is not read as a missing destination", async () => {
  // All failed, unverified destination, but one refusal was something else
  // entirely. Not every failure was the folder, so the narrow rule stays out.
  const state = freshState();
  let call = 0;
  const deps = fakeDeps(state, [fakeMatch("msg-a"), fakeMatch("msg-b")], { calls: [] }, MISSING, {
    ...UNVERIFIED,
    applyAction: () =>
      Promise.resolve(call++ === 0 ? MISSING : { ok: false, error_code: "connection_limit" }),
  });

  const summary = await runTriageRule(deps, fakeRule({ consecutive_failures: 4 }));

  assertEquals(summary.status, "completed_with_errors", "unchanged");
  assertEquals(state.released[0].consecutive_failures, 0, "unchanged");
});

Deno.test("the same all-failed run on a VERIFIED destination is still the provider's bad minute", async () => {
  // The 09-16 rule and this one must not fight: a folder the listing found is
  // never reported missing, so it can never disable a rule for being missing.
  const state = freshState();
  const deps = fakeDeps(state, [fakeMatch("msg-a"), fakeMatch("msg-b")], { calls: [] }, MISSING);

  const summary = await runTriageRule(deps, fakeRule({ consecutive_failures: 4 }));

  assertEquals(summary.status, "completed_with_errors", "unchanged");
  assertEquals(state.released[0].consecutive_failures, 0, "unchanged");
  assertEquals(state.released[0].enabled, undefined, "the rule stays on");
});

// ---------------------------------------------------------------------------
// The wall-clock budget, checked per MESSAGE
//
// The dispatcher checked its 40s budget between rules and nowhere else, so a
// rule with up to 200 matches at seconds per move ran until the platform killed
// the invocation. The run stayed 'running' until the stale-lease sweep marked
// it `run_interrupted`, which is deliberately never retried: 51 runs died that
// way on 2026-09-16, and every message they had not reached was dropped.
// ---------------------------------------------------------------------------

Deno.test("a run that outlasts its deadline stops cleanly instead of being killed", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const clock = fakeClock();
  const deps = fakeDeps(state, [fakeMatch("a"), fakeMatch("b"), fakeMatch("c")], applied, undefined, {
    now: clock.now,
    // Each action costs 20 seconds of the run's 30 second budget.
    applyAction: (input) => {
      applied.calls.push(input);
      clock.advance(20_000);
      return Promise.resolve({ ok: true, undo: { op: "move" } });
    },
  });

  const summary = await runTriageRule(deps, fakeRule(), "schedule", {
    deadlineMs: clock.now() + 30_000,
  });

  assertEquals(applied.calls.length, 2, "it stops at a message boundary, not mid-message");
  assertEquals(summary.processed, 2, "and reports exactly what it processed");
  assertEquals(summary.succeeded, 2, "the work that happened, happened");
  assertEquals(summary.matched, 3, "while still naming how much it had found");
  assertEquals(summary.error_code, TRIAGE_STOP_REASON_TIME_BUDGET, "and why it stopped");
  assertEquals(summary.status, "completed", "a partial run is not a failed one");
});

Deno.test("a budget stop leaves the unreached messages unclaimed for the next run", async () => {
  // The whole point. A killed invocation dropped them; a clean stop must not.
  const state = freshState();
  const applied = { calls: [] as any[] };
  const clock = fakeClock();
  const matches = [fakeMatch("a"), fakeMatch("b"), fakeMatch("c")];
  const deps = fakeDeps(state, matches, applied, undefined, {
    now: clock.now,
    applyAction: (input) => {
      applied.calls.push(input);
      clock.advance(20_000);
      return Promise.resolve({ ok: true, undo: { op: "move" } });
    },
  });

  await runTriageRule(deps, fakeRule(), "schedule", { deadlineMs: clock.now() + 30_000 });

  assert(state.seen.has("rule-1:digest-a"), "the message it applied is claimed");
  assert(
    !state.seen.has("rule-1:digest-c"),
    "the message it never reached must NOT be in the dedupe ledger",
  );

  // The next invocation, with room to finish.
  const second = { calls: [] as any[] };
  const resumeClock = fakeClock();
  const resumeDeps = fakeDeps(state, matches, second, undefined, { now: resumeClock.now });
  const resumed = await runTriageRule(resumeDeps, fakeRule(), "schedule", {
    deadlineMs: resumeClock.now() + 30_000,
  });

  assertEquals(resumed.succeeded, 1, "the untouched message is picked up");
  assertEquals(second.calls[0].match.id, "c", "and it is the right one");
});

Deno.test("a budget stop re-queues the rule immediately and is not counted as a failure", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const clock = fakeClock();
  const deps = fakeDeps(state, [fakeMatch("a"), fakeMatch("b")], applied, undefined, {
    now: clock.now,
    applyAction: (input) => {
      applied.calls.push(input);
      clock.advance(20_000);
      return Promise.resolve({ ok: true, undo: { op: "move" } });
    },
  });

  // 15s, so the deadline is already past when the second message comes up.
  await runTriageRule(deps, fakeRule({ interval_minutes: 15 }), "schedule", {
    deadlineMs: clock.now() + 15_000,
  });

  assertEquals(state.released.length, 1, "the lease is released");
  const release = state.released[0];
  assertEquals(
    release.consecutive_failures,
    0,
    "being busy must never count towards auto-disabling the rule",
  );
  assertEquals(
    release.next_run_at,
    new Date(clock.now()).toISOString(),
    "a rule with a backlog comes straight back rather than waiting out its interval",
  );
  assert(!state.leases.has("rule-1"), "and it is not left holding a lease for the stale sweep");
});

Deno.test("the run row records the partial stop, with its real counts", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const clock = fakeClock();
  const deps = fakeDeps(state, [fakeMatch("a"), fakeMatch("b")], applied, undefined, {
    now: clock.now,
    applyAction: (input) => {
      applied.calls.push(input);
      clock.advance(20_000);
      return Promise.resolve({ ok: true, undo: { op: "move" } });
    },
  });

  await runTriageRule(deps, fakeRule(), "schedule", { deadlineMs: clock.now() + 15_000 });

  const run = state.runs[0];
  assertEquals(run.status, "completed", "not 'failed', and never left 'running'");
  assertEquals(run.error_code, TRIAGE_STOP_REASON_TIME_BUDGET, "the reason is on the row");
  assertEquals(run.processed, 1, "the counts are the real ones");
  assertEquals(run.matched, 2, "including what it had not got to");
  assert(
    typeof run.error_detail === "string" && run.error_detail.includes("1 of 2"),
    `the detail says how far it got, got: ${run.error_detail}`,
  );
});

Deno.test("a deadline already passed stops before the FIRST message is touched", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const clock = fakeClock();
  const deps = fakeDeps(state, [fakeMatch("a")], applied, undefined, { now: clock.now });

  const summary = await runTriageRule(deps, fakeRule(), "schedule", {
    deadlineMs: clock.now() - 1,
  });

  assertEquals(applied.calls.length, 0, "the mailbox is not touched at all");
  assertEquals(summary.processed, 0, "nothing was processed");
  assertEquals(summary.status, "skipped", "a run that did nothing is 'skipped'");
  assertEquals(summary.error_code, TRIAGE_STOP_REASON_TIME_BUDGET, "and says why");
  assertEquals(state.seen.size, 0, "and claims nothing it did not do");
});

Deno.test("no deadline means no stopping: the manual Run now path is unchanged", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const clock = fakeClock();
  const deps = fakeDeps(state, [fakeMatch("a"), fakeMatch("b"), fakeMatch("c")], applied, undefined, {
    now: clock.now,
    applyAction: (input) => {
      applied.calls.push(input);
      clock.advance(60_000);
      return Promise.resolve({ ok: true, undo: { op: "move" } });
    },
  });

  const summary = await runTriageRule(deps, fakeRule(), "manual");

  assertEquals(applied.calls.length, 3, "every match is acted on");
  assertEquals(summary.error_code, null, "and the run ends ordinarily");
});

Deno.test("the dispatcher hands its own budget down to the rule", async () => {
  // The check it already had only ever decided whether to START another rule,
  // which is no protection against one rule that outlasts the invocation.
  const state = freshState({ dueRules: [fakeRule()] });
  const applied = { calls: [] as any[] };
  const clock = fakeClock();
  const deps = fakeDeps(state, [fakeMatch("a"), fakeMatch("b"), fakeMatch("c")], applied, undefined, {
    now: clock.now,
    applyAction: (input) => {
      applied.calls.push(input);
      // Two of these spend 40s of the dispatcher's 40s budget, so the third
      // is the one that must not be started.
      clock.advance(20_000);
      return Promise.resolve({ ok: true, undo: { op: "move" } });
    },
  });

  await handleTriageDispatch(deps);

  assert(
    applied.calls.length < 3,
    `the rule must stop inside the invocation's budget, applied ${applied.calls.length}`,
  );
  assertEquals(
    state.runs[0].error_code,
    TRIAGE_STOP_REASON_TIME_BUDGET,
    "and say so, rather than being killed and swept up as run_interrupted",
  );
});

// ---------------------------------------------------------------------------
// One provider connection per run
//
// Every action used to open, authenticate and tear down its own connection, so
// a rule moving thirty messages performed thirty IMAP handshakes against one
// account. AOL and Yahoo cap an account at five simultaneous connections, and
// that churn is what makes them start refusing ordinary commands.
// ---------------------------------------------------------------------------

/** Records the session lifecycle, and hands out a token the test can identify. */
function sessionRecorder() {
  const log: string[] = [];
  const token = { id: "session-1" };
  return {
    log,
    token,
    deps: {
      openSession: () => {
        log.push("open");
        return Promise.resolve(token);
      },
      closeSession: (session: unknown) => {
        log.push(session === token ? "close" : "close-wrong-session");
        return Promise.resolve();
      },
    } satisfies Partial<TriageDeps>,
  };
}

Deno.test("a run opens ONE connection, uses it throughout, and closes it once", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const recorder = sessionRecorder();
  const resolved: unknown[] = [];
  const deps = fakeDeps(state, [fakeMatch("a"), fakeMatch("b"), fakeMatch("c")], applied, undefined, {
    ...recorder.deps,
    resolveFolder: (_inbox, name, session) => {
      resolved.push(session);
      return Promise.resolve({ id: `id-of-${name}`, verified: true });
    },
  });

  await runTriageRule(deps, fakeRule());

  assertEquals(recorder.log, ["open", "close"], "opened once, closed once, in that order");
  assertEquals(resolved, [recorder.token], "the destination resolve runs on it");
  assertEquals(applied.calls.length, 3, "all three messages acted on");
  for (const call of applied.calls) {
    assertEquals(call.session, recorder.token, "and every action gets the same connection");
  }
});

Deno.test("the connection is opened AFTER the search, which owns one of its own", async () => {
  // Overlapping the two would put the run at two simultaneous connections on an
  // account that may only have five, to save a single handshake.
  const state = freshState();
  const applied = { calls: [] as any[] };
  const recorder = sessionRecorder();
  const deps = fakeDeps(state, [fakeMatch("a")], applied, undefined, {
    ...recorder.deps,
    search: () => {
      recorder.log.push("search");
      return Promise.resolve([fakeMatch("a")]);
    },
  });

  await runTriageRule(deps, fakeRule());

  assertEquals(recorder.log, ["search", "open", "close"], "search first, then the connection");
});

// Texts as imap-client.ts throws them; the first is Yahoo's of 2026-12-24.
const named = (name: string, message: string) => Object.assign(new Error(message), { name });
const REFUSED = named(
  "ImapConnectionLimitError",
  "IMAP connection limit reached for imap.mail.yahoo.com: the server refused the connection. " +
    "IMAP connection refused at auth: [SERVERBUG] AUTHENTICATE Server error - Please try again later",
);

Deno.test("a mail server that refuses us never switches a rule off", async () => {
  const refusals = [
    REFUSED,
    named("ImapSelectRefusedError", "SELECT failed: NO [SERVERBUG]"),
    new Error("LIST failed: [SERVERBUG] LIST Server error - Please try again later"),
  ];
  for (const error of refusals) {
    for (const [previous, expected] of [[0, 1], [1, 1], [4, 4]]) {
      const state = freshState();
      const deps = fakeDeps(state, [], { calls: [] }, undefined, { search: () => Promise.reject(error) });
      const summary = await runTriageRule(deps, fakeRule({ consecutive_failures: previous }));
      assertEquals(summary.status, "failed", "the run still says it failed");
      assertEquals(state.released[0].consecutive_failures, expected, "kept, and at least 1 so the mailbox rests");
      assertEquals(state.released[0].enabled, undefined, "the rule stays on");
    }
  }
  // The same refusal while looking up the destination.
  const state = freshState();
  const deps = fakeDeps(state, [fakeMatch("a")], { calls: [] }, undefined, {
    resolveFolder: () => Promise.reject(REFUSED),
  });
  await runTriageRule(deps, fakeRule({ consecutive_failures: 4 }));
  assertEquals(state.released[0].enabled, undefined, "nor does it there");
});

Deno.test("a failure the owner can fix, or that may never pass, still switches the rule off", async () => {
  const failures = [
    named("ImapAuthError", "[AUTHENTICATIONFAILED] Invalid credentials"),
    named("ImapConnectionLimitError", "IMAP connection refused at auth: [ALERT] Please sign in on the web"),
    new Error("IMAP connect to imap.example.com:993 timed out after 10000ms"),
    new Error("UID SEARCH failed: [SERVERBUG] internal error"),
  ];
  for (const error of failures) {
    const state = freshState();
    const deps = fakeDeps(state, [], { calls: [] }, undefined, { search: () => Promise.reject(error) });
    await runTriageRule(deps, fakeRule({ consecutive_failures: 4 }));
    assertEquals(state.released[0].enabled, false, error.message);
  }
});

Deno.test("a run with nothing to act on opens no second connection", async () => {
  // 99.5% of scheduled runs. The search has already answered; logging in again
  // only to look up a folder nothing will be moved to doubled a Yahoo run.
  for (const handled of [false, true]) {
    const state = freshState();
    const recorder = sessionRecorder();
    let resolves = 0;
    if (handled) state.seen.add("rule-1:digest-a");
    const deps = fakeDeps(state, handled ? [fakeMatch("a")] : [], { calls: [] }, undefined, {
      ...recorder.deps,
      store: ledgerStore(state),
      resolveFolder: (_inbox, name) => (resolves++, Promise.resolve({ id: name, verified: true })),
    });

    const summary = await runTriageRule(deps, fakeRule({ id: "rule-1" }));

    assertEquals(summary.status, "skipped", "an ordinary empty run");
    assertEquals(recorder.log, [], "no connection past the search");
    assertEquals(resolves, 0, "and no folder lookup");
    assertEquals(state.released[0].consecutive_failures, 0, "the counter stays clear");
  }
});

Deno.test("after a failure an empty run still checks the destination before clearing the counter", async () => {
  for (const verified of [true, false]) {
    const state = freshState();
    const recorder = sessionRecorder();
    const deps = fakeDeps(state, [], { calls: [] }, undefined, {
      ...recorder.deps,
      resolveFolder: (_inbox, name) => Promise.resolve({ id: name, verified }),
    });

    await runTriageRule(deps, fakeRule({ consecutive_failures: 3 }));

    assertEquals(recorder.log, ["open", "close"], "it looks");
    assertEquals(state.released[0].consecutive_failures, verified ? 0 : 3, "and only a folder it saw clears it");
  }
});

Deno.test("the connection is closed when the run stops at its budget", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const recorder = sessionRecorder();
  const clock = fakeClock();
  const deps = fakeDeps(state, [fakeMatch("a"), fakeMatch("b")], applied, undefined, {
    ...recorder.deps,
    now: clock.now,
    applyAction: (input) => {
      applied.calls.push(input);
      clock.advance(20_000);
      return Promise.resolve({ ok: true, undo: { op: "move" } });
    },
  });

  await runTriageRule(deps, fakeRule(), "schedule", { deadlineMs: clock.now() + 30_000 });

  assertEquals(recorder.log, ["open", "close"], "a partial run still closes its connection");
});

Deno.test("the connection is closed when an action throws", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const recorder = sessionRecorder();
  const deps = fakeDeps(state, [fakeMatch("a")], applied, undefined, {
    ...recorder.deps,
    applyAction: () => {
      throw new Error("UID COPY failed: connection reset");
    },
  });

  await runTriageRule(deps, fakeRule());

  assertEquals(recorder.log, ["open", "close"], "a failing action must not leak the connection");
});

Deno.test("the connection is closed when the store throws mid-run", async () => {
  // The one path that leaves runTriageRule by throwing. A leaked connection
  // here would hold one of five slots until the provider's idle timeout.
  const state = freshState();
  const applied = { calls: [] as any[] };
  const recorder = sessionRecorder();
  const store = fakeStore(state);
  const deps = fakeDeps(state, [fakeMatch("a")], applied, undefined, {
    ...recorder.deps,
    store: {
      ...store,
      claimMessage: () => {
        throw new Error("postgres is having a day");
      },
    },
  });

  let threw = false;
  try {
    await runTriageRule(deps, fakeRule());
  } catch {
    threw = true;
  }

  assert(threw, "the store error still propagates");
  assertEquals(recorder.log, ["open", "close"], "and the connection is still closed");
});

Deno.test("a connection that cannot be opened is not a run failure", async () => {
  // The actions all fall back to opening their own, which is what they did
  // before the shared connection existed. An optimisation must not be able to
  // fail a run.
  const state = freshState();
  const applied = { calls: [] as any[] };
  const closed: unknown[] = [];
  const deps = fakeDeps(state, [fakeMatch("a")], applied, undefined, {
    openSession: () => Promise.reject(new Error("imap_auth_failed")),
    closeSession: (session) => (closed.push(session), Promise.resolve()),
  });

  const summary = await runTriageRule(deps, fakeRule());

  assertEquals(summary.succeeded, 1, "the run still does its work");
  assertEquals(summary.status, "completed", "and completes");
  assertEquals(applied.calls[0].session, null, "each action falls back to its own connection");
  assertEquals(closed.length, 0, "and there is nothing to close");
});

Deno.test("deps with no session support at all still run", async () => {
  // fakeDeps without the overrides: openSession and closeSession are absent,
  // which is the shape every caller had before 2026-09-16.
  const state = freshState();
  const applied = { calls: [] as any[] };
  const summary = await runTriageRule(fakeDeps(state, [fakeMatch("a")], applied), fakeRule());

  assertEquals(summary.succeeded, 1, "the run works with no session seam implemented");
  assertEquals(applied.calls[0].session, null, "and the action is told there is no connection");
});

// ---------------------------------------------------------------------------
// When a rule starts, what it looks at, what it counts
// ---------------------------------------------------------------------------

const T0 = Date.parse("2026-10-31T12:00:00Z");
const before = (minutes: number) => new Date(T0 - minutes * 60_000).toISOString();
const after = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

/** A store whose ledger can be read, as index.ts's can. */
function ledgerStore(state: FakeState): TriageStore {
  return {
    ...fakeStore(state),
    seenDigests: (ruleId, digests) =>
      Promise.resolve(new Set(digests.filter((d) => state.seen.has(`${ruleId}:${d}`)))),
  };
}

/** Searches like a provider: newest first, honouring the limit. */
function listingDeps(state: FakeState, matches: TriageMatch[], applied: { calls: any[] }, overrides: Partial<TriageDeps> = {}) {
  const searches: { limit: number; filter: any; options: any }[] = [];
  const deps = fakeDeps(state, matches, applied, { ok: true, undo: null }, {
    store: ledgerStore(state),
    now: () => T0 + 60 * 60_000,
    search: (_inbox, filter, limit, options) => {
      searches.push({ limit, filter, options });
      return Promise.resolve(matches.slice(0, limit));
    },
    ...overrides,
  });
  return { deps, searches };
}

Deno.test("row 2: a new rule leaves mail from before its start alone, to the minute", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const { deps, searches } = listingDeps(state, [
    fakeMatch("after", { date: after(5) }),
    // Same day, a minute before the rule was turned on: SINCE alone lets it through.
    fakeMatch("same-day-before", { date: before(1) }),
    fakeMatch("days-old", { date: before(60 * 24 * 3) }),
  ], applied);
  const summary = await runTriageRule(deps, fakeRule({ include_past_mail: false, active_from: new Date(T0).toISOString() }));
  assertEquals(applied.calls.map((c) => c.match.id), ["after"], "only mail after the start");
  assertEquals(summary.matched, 1, "past mail is not a match of this rule");
  assertEquals(state.runItems.length, 1, "past mail logs nothing");
  assertEquals(searches[0].filter.since, "2026-10-30", "narrowed a day early, by date");
  assertEquals(searches[0].options.arrival, true, "asks for the arrival time");
});

Deno.test("row 2: arrival decides, not the sender's Date header", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const { deps } = listingDeps(state, [
    // Delayed in transit: written before the start, delivered after it. It runs.
    fakeMatch("delayed", { date: before(30), received_at: after(2) }),
    // A Date header written to look new on old mail. It does not.
    fakeMatch("forged", { date: after(30), received_at: before(60) }),
    // Nothing we can read: not let through.
    fakeMatch("unknown", { date: "garbage", received_at: null }),
  ], applied);
  await runTriageRule(deps, fakeRule({ include_past_mail: false, active_from: new Date(T0).toISOString() }));
  assertEquals(applied.calls.map((c) => c.match.id), ["delayed"], "arrival, not Date");
});

Deno.test("row 2: Include past mail, and a rule from before the option, search as before", async () => {
  for (const flags of [{ include_past_mail: true, active_from: new Date(T0).toISOString() }, {}]) {
    const state = freshState();
    const applied = { calls: [] as any[] };
    const { deps, searches } = listingDeps(state, [fakeMatch("old", { date: before(60 * 24 * 365) })], applied);
    await runTriageRule(deps, fakeRule(flags));
    assertEquals(applied.calls.length, 1, "old mail runs");
    assertEquals(searches[0].filter.since, undefined, "no narrowing");
    assertEquals(searches[0].options.arrival, false, "no extra fetch");
  }
});

Deno.test("row 2: start helpers", () => {
  assertEquals(ruleStartMs({ include_past_mail: true, active_from: null }, 5), null, "opted in: no start");
  assertEquals(ruleStartMs({}, 5), null, "from before the option: no start");
  assertEquals(ruleStartMs({ include_past_mail: false, active_from: null }, 5), 5, "not started yet: now");
  assertEquals(isPastMail({ date: before(1) }, T0), true, "before");
  assertEquals(isPastMail({ date: new Date(T0).toISOString() }, T0), false, "at the start");
  assertEquals(isPastMail({ date: before(1) }, null), false, "no start");
  assertEquals(narrowFilterToStart({ from: "a" }, T0).since, "2026-10-30", "narrows");
  assertEquals(narrowFilterToStart({ since: "2026-10-31T06:00:00Z" }, T0).since, "2026-10-31T06:00:00Z", "a later since stands");
  assertEquals(narrowFilterToStart({ since: "2026-01-01" }, T0).since, "2026-10-30", "an earlier since is narrowed");
});

Deno.test("row 21: a limit of 2 with 4 matches works through all 4, oldest first, without starving", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const matches = [
    fakeMatch("m4", { date: before(10) }),
    fakeMatch("m3", { date: before(20) }),
    fakeMatch("m2", { date: before(30) }),
    fakeMatch("m1", { date: before(40) }),
  ];
  const { deps } = listingDeps(state, matches, applied);
  let rule = fakeRule({ max_messages_per_run: 2 });

  await runTriageRule(deps, rule);
  assertEquals(applied.calls.map((c) => c.match.id), ["m1", "m2"], "oldest first");
  assertEquals(state.released.at(-1).scan_drained_at, null, "two left: not caught up");

  await runTriageRule(deps, rule);
  assertEquals(applied.calls.map((c) => c.match.id), ["m1", "m2", "m3", "m4"], "the rest");
  assert(typeof state.released.at(-1).scan_drained_at === "string", "now caught up");

  rule = fakeRule({ max_messages_per_run: 2, scan_drained_at: state.released.at(-1).scan_drained_at });
  const items = state.runItems.length;
  const summary = await runTriageRule(deps, rule);
  assertEquals(applied.calls.length, 4, "nothing done twice");
  assertEquals(state.runItems.length, items, "row 24: no item rows for old mail");
  assertEquals(summary.status, "skipped", "row 24: a healthy run with nothing new");
  assertEquals(summary.skipped, 4, "still counted");
});

Deno.test("row 21: handled mail above a backlog is looked past, with a bound", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const matches = Array.from({ length: 150 }, (_, i) => fakeMatch(`m${i}`, { date: before(i + 1) }));
  // The newest 120 are handled; the 30 below them are not.
  for (let i = 0; i < 120; i++) state.seen.add(`rule-1:digest-m${i}`);
  const { deps, searches } = listingDeps(state, matches, applied);
  await runTriageRule(deps, fakeRule({ max_messages_per_run: 5 }));
  assertEquals(applied.calls.map((c) => c.match.id), ["m149", "m148", "m147", "m146", "m145"], "oldest of the backlog");
  assertEquals(searches.map((s) => s.limit), [25, 100, 400], "the window grows only until it runs out");

  // Far more handled mail than a run will read: stops at the bound, and does not
  // rescan the same mail forever.
  const hugeState = freshState();
  const huge = Array.from({ length: TRIAGE_SCAN_MAX_MATCHES + 50 }, (_, i) => fakeMatch(`h${i}`, { date: before(i + 1) }));
  for (const m of huge) hugeState.seen.add(`rule-1:digest-${m.id}`);
  const hugeRun = listingDeps(hugeState, huge, applied);
  await runTriageRule(hugeRun.deps, fakeRule({ max_messages_per_run: 5 }));
  assertEquals(hugeRun.searches.at(-1)?.limit, TRIAGE_SCAN_MAX_MATCHES, "bounded");
  assert(typeof hugeState.released.at(-1).scan_drained_at === "string", "treated as caught up");
});

Deno.test("row 21: a caught-up rule costs one search; a slow one stops growing; a failed later search keeps what it had", async () => {
  const applied = { calls: [] as any[] };
  const many = Array.from({ length: 60 }, (_, i) => fakeMatch(`m${i}`, { date: before(i + 1) }));

  const caught = freshState();
  caught.seen.add("rule-1:digest-m3");
  const one = listingDeps(caught, many, applied);
  await runTriageRule(one.deps, fakeRule({ scan_drained_at: before(5) }));
  assertEquals(one.searches.length, 1, "one search, as before");

  // Each search takes 10 s of a 15 s budget, so a window four times the size will not fit.
  const slowState = freshState();
  const clock = fakeClock(T0);
  const slow = listingDeps(slowState, many, applied, {
    now: clock.now,
    search: (_i, _f, limit) => {
      clock.advance(10_000);
      return Promise.resolve(many.slice(0, limit));
    },
  });
  const summary = await runTriageRule(slow.deps, fakeRule());
  assertEquals(summary.status, "completed", "works with what it found");
  assertEquals(slowState.released.at(-1).scan_drained_at, null, "not caught up: it never saw the end");

  let calls = 0;
  const flakyState = freshState();
  const flakyApplied = { calls: [] as any[] };
  const flaky = listingDeps(flakyState, many, flakyApplied, {
    search: (_i, _f, limit) => {
      if (++calls > 1) return Promise.reject(new Error("search_timeout"));
      return Promise.resolve(many.slice(0, limit));
    },
  });
  const flakySummary = await runTriageRule(flaky.deps, fakeRule({ max_messages_per_run: 2 }));
  assertEquals(flakySummary.status, "completed", "not a failed run");
  assertEquals(flakyApplied.calls.length, 2, "acted on what the first search found");
});

Deno.test("row 21: a rule from before the option does not reach back past its own creation", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const matches = [
    fakeMatch("after-created", { date: before(10) }),
    fakeMatch("old-newest-1", { date: before(100) }),
    ...Array.from({ length: 40 }, (_, i) => fakeMatch(`ancient${i}`, { date: before(1000 + i) })),
  ];
  const { deps, searches } = listingDeps(state, matches, applied);
  // Limit 2: as before, the newest two run whatever their age. Nothing older does.
  await runTriageRule(deps, fakeRule({ max_messages_per_run: 2, deep_scan_floor: before(50) }));
  assertEquals(applied.calls.map((c) => c.match.id), ["old-newest-1", "after-created"], "the newest two only");
  assertEquals(searches.length, 1, "the floor ends the scan");
});

Deno.test("row 24: a filter a provider cannot run still fails and warns", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const summary = await runTriageRule(
    fakeDeps(state, [], applied),
    fakeRule({ filter: { raw: "anything" } as any }),
  );
  assertEquals(summary.status, "failed", "not Nothing new");
  assertEquals(state.released[0].consecutive_failures, 1, "counts toward the warning");
});

const FORWARD_ACTION = { type: "forward", to: ["staging-b@mcpemails.com"] };

Deno.test("row 15: a rule refuses our own forward, says why, and decides once", async () => {
  const state = freshState({
    apiKey: { id: "key-1", workspace_id: "ws-1", name: "k", scopes: ["send:email", "read:email"], inbox_ids: null, expires_at: null, deleted_at: null },
  });
  const applied = { calls: [] as any[] };
  const metered: any[] = [];
  const { deps } = listingDeps(state, [
    fakeMatch("ours", { subject: "Fwd: invoice", own_rule_forward: true, date: before(2) }),
    // A person's forward has the same subject and no header. It runs.
    fakeMatch("human", { subject: "Fwd: invoice", own_rule_forward: false, date: before(1) }),
  ], applied, {
    applyAction: (input) => {
      applied.calls.push(input);
      return Promise.resolve({ ok: true, approval_id: "appr-1" });
    },
    meter: (input) => {
      metered.push(input);
      return Promise.resolve();
    },
  });
  const rule = fakeRule({ action: FORWARD_ACTION });
  const summary = await runTriageRule(deps, rule);
  assertEquals(applied.calls.map((c) => c.match.id), ["human"], "only the person's forward");
  const item = state.runItems.find((i) => i.outcome === "skipped_loop");
  assert(Boolean(item), "a run item says why");
  assertEquals(item.detail.reason, "own_rule_forward", "the reason");
  assertEquals(metered.length, 1, "the refusal is not metered");
  assertEquals(summary.processed, 1, "the refusal is not processed");

  const again = state.runItems.length;
  await runTriageRule(deps, rule);
  assertEquals(state.runItems.length, again, "not logged again");

  // Only the refusal: that is worth more than "Nothing new", once.
  const alone = freshState({ apiKey: state.apiKey });
  const onlyOurs = listingDeps(alone, [fakeMatch("ours", { own_rule_forward: true, date: before(2) })], applied);
  assertEquals((await runTriageRule(onlyOurs.deps, rule)).status, "completed", "says something happened");
  assertEquals((await runTriageRule(onlyOurs.deps, rule)).status, "skipped", "then nothing new");
});

Deno.test("row 15: when the header cannot be read, nothing is queued and the message is retried", async () => {
  const state = freshState({
    apiKey: { id: "key-1", workspace_id: "ws-1", name: "k", scopes: ["send:email", "read:email"], inbox_ids: null, expires_at: null, deleted_at: null },
  });
  const applied = { calls: [] as any[] };
  let answer: () => Promise<boolean> = () => Promise.reject(new Error("graph 503"));
  const { deps } = listingDeps(state, [fakeMatch("m", { date: before(1) })], applied, {
    isOwnRuleForward: () => answer(),
    applyAction: (input) => {
      applied.calls.push(input);
      return Promise.resolve({ ok: true, approval_id: "appr-1" });
    },
  });
  const rule = fakeRule({ action: FORWARD_ACTION });
  const first = await runTriageRule(deps, rule);
  assertEquals(applied.calls.length, 0, "not queued on an unknown answer");
  assertEquals(first.failed, 1, "shown as a failed item");
  assertEquals(state.released.at(-1).scan_drained_at, null, "not caught up");
  answer = () => Promise.resolve(false);
  await runTriageRule(deps, rule);
  assertEquals(applied.calls.length, 1, "picked up on the next run");
});

Deno.test("row 16 and 25: a queued forward is counted as waiting, takes no reservation and writes no usage", async () => {
  const state = freshState({
    apiKey: { id: "key-1", workspace_id: "ws-1", name: "k", scopes: ["send:email", "read:email"], inbox_ids: null, expires_at: null, deleted_at: null },
  });
  const applied = { calls: [] as any[] };
  const metered: any[] = [];
  let reservations = 0;
  const { deps } = listingDeps(state, [fakeMatch("a", { date: before(2) }), fakeMatch("b", { date: before(1) })], applied, {
    applyAction: (input) => {
      applied.calls.push(input);
      return Promise.resolve({ ok: true, approval_id: `appr-${input.match.id}` });
    },
    reserveAction: () => {
      reservations++;
      return Promise.resolve({ allowed: true, reservation_id: "r" });
    },
    meter: (input) => {
      metered.push(input);
      return Promise.resolve();
    },
  });
  const summary = await runTriageRule(deps, fakeRule({ action: FORWARD_ACTION }));
  assertEquals(reservations, 0, "no reservation at queue");
  assertEquals(metered.map((m) => m.billable), [false, false], "audit only");
  assertEquals(state.runs[0].queued, 2, "two waiting");
  assertEquals(state.runs[0].succeeded, 0, "none applied");
  assertEquals(summary.status, "completed", "the run itself finished");
});

Deno.test("row 25: every other action is metered as before", async () => {
  const state = freshState();
  const applied = { calls: [] as any[] };
  const metered: any[] = [];
  let reservations = 0;
  const deps = fakeDeps(state, [fakeMatch("a")], applied, { ok: true, undo: null }, {
    reserveAction: () => {
      reservations++;
      return Promise.resolve({ allowed: true, reservation_id: "r" });
    },
    meter: (input) => {
      metered.push(input);
      return Promise.resolve();
    },
  });
  await runTriageRule(deps, fakeRule());
  assertEquals(reservations, 1, "reserved");
  assertEquals(metered[0].billable, true, "billable");
  assertEquals(metered[0].reservationId, "r", "finalised");
});

Deno.test("row 19: the AI is told where to approve and by when, from the constant that decides it", () => {
  const where = forwardApprovalWhere("https://staging.example.test/dashboard/approvals");
  assert(where.includes("https://staging.example.test/dashboard/approvals"), "where");
  assert(where.includes("within 7 days"), "by when: the rule forward window");
  assert(where.includes("cannot approve"), "an AI cannot");
  assertEquals(approvalWindowText(7 * 24 * 60 * 60 * 1000), "7 days", "days");
  assertEquals(approvalWindowText(24 * 60 * 60 * 1000), "24 hours", "one day reads as hours");
});

Deno.test("row 2: include_past_mail must be a boolean", () => {
  const bad = validateAutomationBody({ include_past_mail: "yes" }, "imap", true);
  assertEquals(bad.ok, false, "refused");
  const good = validateAutomationBody({ include_past_mail: true }, "imap", true);
  assertEquals(good.ok && good.value.include_past_mail, true, "kept");
});
