import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  canReviewGmail,
  reviewLink,
  reviewLinkTool,
} from "./gmail-review-link.ts";

// Environment variables are process-wide across Deno test workers. Keep
// staging settings local to the import and restore every global in finally.
// The HTTP harness also installs its own fetch and temporarily sets env.
const origin = "https://staging.mcpemails.com";
const project = "https://wwsstwvvkjfqmuuasecu.supabase.co";
async function preload() {
  const settings = {
    APP_ENV: "staging",
    APP_URL: origin,
    SB_REGION: "eu-central-1",
    MCP_SERVER_NO_LISTEN: "1",
    MCP_INTROSPECTION_ONLY: "0",
    SUPABASE_URL: project,
    SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder",
  };
  const previous = new Map(
    Object.keys(settings).map((k) => [k, Deno.env.get(k)]),
  );
  const originalFetch = globalThis.fetch;
  const { log, info, debug, warn, error, trace } = console;
  try {
    globalThis.fetch = () => {
      throw new Error("No network");
    };
    for (const [k, v] of Object.entries(settings)) Deno.env.set(k, v);
    await import("./index.ts");
    const harness = await import("./http-harness-fake.ts");
    return { harness, fake: globalThis.fetch };
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(console, { log, info, debug, warn, error, trace });
    for (const [k, v] of previous) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}
const { harness, fake } = await preload();
const { dashboardKey, KEY_ID, OWNER, WORKSPACE, rpc, SUPABASE_URL, world } =
  harness;
const env = {
  APP_ENV: "staging",
  APP_URL: origin,
  GMAIL_AGENT_STAGING_ENABLED: "true",
  GMAIL_AGENT_STAGING_EMAIL: "owner@example.invalid",
  GMAIL_AGENT_STAGING_USER_ID: OWNER,
  GMAIL_AGENT_STAGING_KEY_ID: KEY_ID,
};
const verified = {
  id: OWNER,
  email: env.GMAIL_AGENT_STAGING_EMAIL,
  email_confirmed_at: "2026-01-01T00:00:00Z",
};
const fakeStaging: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== project) throw new Error("Unexpected origin");
  if (
    url.pathname === "/auth/v1/admin/users/" + OWNER &&
    (init?.method ?? "GET") === "GET"
  ) {
    return Promise.resolve(Response.json(verified));
  }
  if (!url.pathname.startsWith("/rest/v1/")) {
    throw new Error("Unexpected operation");
  }
  return fake(SUPABASE_URL + url.pathname + url.search, init);
};
async function run(...args: Parameters<typeof harness.run>) {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = fakeStaging;
    return await harness.run(...args);
  } finally {
    globalThis.fetch = original;
  }
}
const name = reviewLinkTool.name;
const reviewKey = (overrides = {}) =>
  dashboardKey({
    scopes: ["review:gmail-staging"],
    inbox_ids: [],
    ...overrides,
  });
const staging = (overrides = {}) => world({ key: reviewKey(), ...overrides });
const call = (args: unknown) => rpc("tools/call", { name, arguments: args });
const path = origin + "/dashboard/gmail-agent?task=";

Deno.test("real MCP discovery and invocation return only the fixed owner links", async () => {
  const list = await run(staging(), rpc("tools/list"), env);
  assertEquals(list.status, 200);
  const tools = list.body.result.tools.filter((tool: { name: string }) =>
    tool.name === name
  );
  assertEquals(tools.length, 1);
  assertEquals(list.body.result.tools.length, 1);
  assertEquals(tools[0].inputSchema, reviewLinkTool.inputSchema);
  for (const task of ["threads", "labels", "search", "create"]) {
    const result = await run(staging(), call({ task }), env);
    assertEquals(result.body.result, {
      content: [{ type: "text", text: path + task }],
    });
    assert(
      !result.calls.some((c) =>
        ["inboxes", "activity_log", "rpc/reserve_action_usage"].includes(
          c.target,
        )
      ),
    );
  }
});

Deno.test("unknown to unpinned callers, including direct calls after stale discovery", async () => {
  for (
    const override of [
      { key: reviewKey({ id: WORKSPACE }) },
      { key: reviewKey({ created_by: null }) },
      { key: reviewKey({ created_by: WORKSPACE }) },
      { key: reviewKey({ scopes: [] }) },
      { key: dashboardKey() },
      { key: reviewKey({ scopes: ["review:gmail-staging", "read:email"] }) },
      { workspace: { ...world().workspace, owner_id: KEY_ID } },
    ]
  ) {
    const list = await run(staging(override), rpc("tools/list"), env);
    assertEquals(list.status, 200);
    assert(!list.text.includes(name));
    const result = await run(staging(override), call({ task: "create" }), env);
    assertEquals(result.body.error.message, "Unknown tool: " + name);
    assert(!result.text.includes(path));
  }
});

Deno.test("only an exact task object is accepted", async () => {
  for (
    const value of [
      null,
      "create",
      [],
      {},
      { task: ["search"] },
      { task: "threads&confirm=true" },
      { task: "constructor" },
      { task: "CREATE" },
      { task: "create", approval: true },
      { task: "labels", inbox_id: WORKSPACE },
    ]
  ) {
    assertEquals(reviewLink(value), null);
  }
  const rejected = await run(
    staging(),
    call({ task: "create", url: origin }),
    env,
  );
  assertEquals(rejected.body.error.code, -32602);
  assert(!rejected.text.includes(path));
});

Deno.test("disabled, production, wrong-project, expired and unverified contexts fail closed", async () => {
  const key = {
    id: KEY_ID,
    workspace_id: WORKSPACE,
    created_by: OWNER,
    scopes: ["review:gmail-staging"],
    expires_at: null,
    deleted_at: null,
  };
  const deployment = {
    stagingAllowed: true,
    projectUrl: project,
    env: (k: string) => (env as Record<string, string>)[k],
  };
  const allow = () => Promise.resolve(verified);
  assert(await canReviewGmail(key, deployment, allow));
  for (const name of Object.keys(env)) {
    assert(
      !await canReviewGmail(key, {
        ...deployment,
        env: (k) => k === name ? undefined : deployment.env(k),
      }, allow),
    );
  }
  for (
    const context of [{ stagingAllowed: false }, {
      projectUrl: "https://elsewhere.supabase.co",
    }, {
      env: (k: string) => k === "APP_ENV" ? "production" : deployment.env(k),
    }]
  ) {
    assert(!await canReviewGmail(key, { ...deployment, ...context }, allow));
  }
  for (
    const overrides of [{ expires_at: "2020-01-01" }, { expires_at: "bad" }, {
      deleted_at: "2026-01-01",
    }]
  ) {
    assert(!await canReviewGmail({ ...key, ...overrides }, deployment, allow));
  }
  for (
    const profile of [null, { ...verified, id: KEY_ID }, {
      ...verified,
      email: "other@example.invalid",
    }, { ...verified, email_confirmed_at: undefined }]
  ) {
    assert(
      !await canReviewGmail(key, deployment, () => Promise.resolve(profile)),
    );
  }
  assert(
    !await canReviewGmail(
      key,
      deployment,
      () => Promise.reject(new Error("offline")),
    ),
  );
});

Deno.test("review keys cannot reach mailbox, compose or other dispatch paths", async () => {
  for (
    const tool of [
      "inbox_list",
      "email_read",
      "email_send",
      "email_compose",
      "draft_create",
      "draft",
      "email_search",
      "calendar_list",
      "signature_set",
    ]
  ) {
    const result = await run(
      staging(),
      rpc("tools/call", { name: tool, arguments: {} }),
      env,
    );
    assertEquals(result.body.error.message, "Unknown tool: " + tool);
    assert(!result.calls.some((c) => c.target === "inboxes"));
  }
});

const checkName = "gmail_agent_check";
const requestId = "98765432-1111-4321-8888-abcdef123456";
const enabled = { ...env, GMAIL_AGENT_CHECK_ENABLED: "true" };

async function check(
  args: unknown,
  answer: unknown,
  overrides = {},
  settings = enabled,
) {
  const calls: { path: string; body: unknown; method?: string }[] = [];
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (
        url.origin === project &&
        url.pathname.startsWith("/rest/v1/rpc/gmail_stage_")
      ) {
        calls.push({
          path: url.pathname,
          body: JSON.parse(String(init?.body)),
          method: init?.method,
        });
        return Promise.resolve(Response.json(answer));
      }
      return fakeStaging(input, init);
    };
    const result = await harness.run(
      staging(overrides),
      rpc("tools/call", { name: checkName, arguments: args }),
      settings,
    );
    assert(
      !result.calls.some((c) =>
        ["inboxes", "rpc/reserve_action_usage", "activity_log"].includes(
          c.target,
        )
      ),
    );
    return { calls, body: result.body };
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("check is opt-in and starts one pinned review, with no mailbox action or polling", async () => {
  const listing = await run(staging(), rpc("tools/list"), enabled);
  const tools = listing.body.result.tools;
  assertEquals(tools.map((t: { name: string }) => t.name), [name, checkName]);
  assertEquals(tools[1].inputSchema.properties.task.enum, [
    "threads",
    "labels",
    "search",
  ]);
  assertEquals(tools[1].inputSchema.maxProperties, 1);
  for (const task of ["threads", "labels", "search"]) {
    const { calls, body } = await check({ task }, requestId);
    assertEquals(calls, [{
      path: "/rest/v1/rpc/gmail_stage_start",
      method: "POST",
      body: { p_key: KEY_ID, p_task: task },
    }]);
    assertEquals(body.result.content.length, 1);
    assertEquals(JSON.parse(body.result.content[0].text), {
      request_id: requestId,
      status: "pending",
      review_url: path + task + "#request=" + requestId,
    });
  }
});

Deno.test("one explicit poll returns exactly a safe count or a status, without replay", async () => {
  for (
    const answer of [
      { task: "threads", status: "pending" },
      { task: "search", status: "denied" },
      { task: "labels", status: "shared", count: 0 },
      { task: "threads", status: "shared", count: 7 },
    ]
  ) {
    const { calls, body } = await check({ request_id: requestId }, answer);
    assertEquals(calls, [{
      path: "/rest/v1/rpc/gmail_stage_poll",
      method: "POST",
      body: { p_key: KEY_ID, p_request: requestId },
    }]);
    assertEquals(JSON.parse(body.result.content[0].text), answer);
  }
});

Deno.test("check reauthorizes every request and rejects mixed grants or missing flag", async () => {
  for (
    const overrides of [
      { key: reviewKey({ id: OWNER }) },
      { key: reviewKey({ created_by: WORKSPACE }) },
      { key: reviewKey({ expires_at: "2020-01-01" }) },
      { key: reviewKey({ deleted_at: "2020-01-01" }) },
      { key: reviewKey({ scopes: ["review:gmail-staging", "read:email"] }) },
      { workspace: { ...world().workspace, owner_id: KEY_ID } },
    ]
  ) {
    const listing = await run(staging(overrides), rpc("tools/list"), enabled);
    assert(!listing.text.includes(checkName));
    for (const args of [{ task: "search" }, { request_id: requestId }]) {
      const { calls, body } = await check(args, null, overrides);
      assertEquals(calls, []);
      assertEquals(body.error.message, "Unknown tool: " + checkName);
    }
  }
  for (const flag of ["false", "1", "TRUE", ""]) {
    const settings = { ...enabled, GMAIL_AGENT_CHECK_ENABLED: flag };
    const listing = await run(staging(), rpc("tools/list"), settings);
    assert(!listing.text.includes(checkName));
    assert(listing.text.includes(name));
    const { calls, body } = await check(
      { task: "threads" },
      null,
      {},
      settings,
    );
    assertEquals(calls, []);
    assertEquals(body.error.message, "Unknown tool: " + checkName);
  }
});

Deno.test("no caller URLs, write tasks, aliases, extra fields or malformed request IDs", async () => {
  for (
    const args of [
      {},
      { task: "create" },
      { task: ["labels"] },
      { task: "labels", request_id: requestId },
      { task: "search", p_key: KEY_ID },
      { request_id: requestId + "#next" },
      { request_id: 1 },
      { request_id: requestId, approve: true },
    ]
  ) {
    const { calls, body } = await check(args, null);
    assertEquals(calls, []);
    assertEquals(body.error.code, -32602);
  }
});

Deno.test("unexpected RPC contents and consumed requests return only an opaque error", async () => {
  const shared = { task: "search", status: "shared", count: 7 };
  for (
    const answer of [
      null,
      [],
      {},
      "private",
      { ...shared, body: "private" },
      { ...shared, count: -1 },
      { ...shared, count: 1.4 },
      { ...shared, count: 1e20 },
      { ...shared, count: "7" },
      { ...shared, status: "denied" },
      { ...shared, status: "pending" },
      { ...shared, task: "create" },
      { ...shared, status: "private" },
      { status: "shared", task: "search" },
    ]
  ) {
    const { body, calls } = await check({ request_id: requestId }, answer);
    assertEquals(calls.length, 1);
    assertEquals(body.result.isError, true);
    assert(!JSON.stringify(body).includes("private"));
  }
  for (
    const value of [null, requestId + "&secret=private", { id: requestId }]
  ) {
    const { body, calls } = await check({ task: "threads" }, value);
    assertEquals(calls.length, 1);
    assertEquals(body.result.isError, true);
    assert(!JSON.stringify(body).includes(path));
  }
});
