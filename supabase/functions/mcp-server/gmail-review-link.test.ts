import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  canReviewGmail,
  reviewLink,
  reviewLinkTool,
} from "./gmail-review-link.ts";

// Each Deno test file has its own worker. Preload the server with staging
// settings, then let the standard PostgREST harness reuse that same module.
// The fetch stub is installed BEFORE import. No --allow-net or live credentials.
const origin = "https://staging.mcpemails.com";
const project = "https://wwsstwvvkjfqmuuasecu.supabase.co";
globalThis.fetch = () => {
  throw new Error("No network");
};
for (
  const [k, v] of Object.entries({
    APP_ENV: "staging",
    APP_URL: origin,
    SB_REGION: "eu-central-1",
    MCP_SERVER_NO_LISTEN: "1",
    MCP_INTROSPECTION_ONLY: "0",
    SUPABASE_URL: project,
    SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder",
  })
) Deno.env.set(k, v);
await import("./index.ts");
const {
  dashboardKey,
  KEY_ID,
  OWNER,
  WORKSPACE,
  rpc,
  run,
  SUPABASE_URL,
  world,
} = await import("./http-harness-fake.ts");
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
const fake = globalThis.fetch;
globalThis.fetch = (input, init) => {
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
