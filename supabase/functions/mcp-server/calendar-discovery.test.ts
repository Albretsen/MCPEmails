import { assert, assertEquals } from "jsr:@std/assert@1";

// Exercise the real listing, including OpenAI detection and wire metadata.
// No grants or credentials exist in this fixture.
const before = [
  "MCP_INTROSPECTION_ONLY",
  "MCP_SERVER_NO_LISTEN",
  "APP_URL",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
].map((name) => [name, Deno.env.get(name)] as const);
Deno.env.delete("MCP_INTROSPECTION_ONLY");
Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
Deno.env.set("APP_URL", "https://staging.mcpemails.com");
Deno.env.set("SUPABASE_URL", "https://database.example.invalid");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "placeholder");
const key = {
  id: crypto.randomUUID(),
  workspace_id: crypto.randomUUID(),
  created_by: crypto.randomUUID(),
  name: "OAuth: chatgpt.com (2)",
  key_hash: "",
  key_prefix: "fixture",
  expires_at: new Date(Date.now() + 3600000).toISOString(),
  deleted_at: null,
  last_used_at: null,
  created_at: new Date().toISOString(),
  scopes: ["read:email", "manage:contacts"],
  inbox_ids: null,
};
const enabled = {
  enabled: true,
  writes: true,
  contact_writes: true,
  workspace_ids: null,
  calendar_providers: ["graph"],
  contact_providers: ["graph"],
};
let policy: Record<string, unknown> = enabled;
let role = "member";
const requests: string[] = [];
const audits: unknown[] = [];
globalThis.fetch = ((input: string | Request | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const table = url.pathname.split("/").at(-1)!;
  requests.push(table);
  if (table === "activity_log" && typeof init?.body === "string") {
    const row = JSON.parse(init.body);
    if (row.tool_name === "contact_search") audits.push(row.error_details);
  }
  const rows = table === "calendar_rollout"
    ? [policy]
    : table === "workspace_members" && role
    ? [{ role }]
    : [];
  return Promise.resolve(Response.json(rows));
}) as typeof fetch;
const { handleToolsList, handleToolsCall } = await import("./index.ts");
// Deno workers share process environment. Restore it immediately after boot.
for (const [name, value] of before) {
  if (value === undefined) Deno.env.delete(name);
  else Deno.env.set(name, value);
}
type Key = Parameters<typeof handleToolsList>[2];
type Tool = {
  name: string;
  annotations: { readOnlyHint: boolean };
  securitySchemes?: { type: string; scopes: string[] }[];
};
async function list(
  k: Key = key,
  row: Record<string, unknown> = enabled,
  member = "member",
) {
  requests.length = 0;
  role = member;
  policy = row;
  const response = await handleToolsList(
    { jsonrpc: "2.0", method: "tools/list", id: 1 },
    1,
    k,
  );
  const tools = (response.result as { tools: Tool[] }).tools;
  assertEquals(tools.filter((t) => t.name === "contact_search").length, 1);
  return tools.filter((t) =>
    /^(calendar_|address_book_|contact_(?!search))/.test(t.name)
  );
}
Deno.test("ChatGPT OAuth sees a stable rollout-limited catalog before setup without reading grants", async () => {
  const tools = await list();
  const names = tools.map((t) => t.name);
  assert(
    names.includes("calendar_list") && names.includes("calendar_events") &&
      names.includes("calendar_availability"),
  );
  assert(
    names.includes("calendar_confirm") && names.includes("address_book_list") &&
      names.includes("contact_confirm"),
  );
  assertEquals(new Set(names).size, names.length);
  assert(
    !requests.includes("calendar_connections") &&
      !requests.includes("address_book_connections"),
  );
  assertEquals(
    tools.find((t) => t.name === "contact_create")?.securitySchemes,
    [{ type: "oauth2", scopes: ["manage:contacts"] }],
  );
  assertEquals(
    tools.find((t) => t.name === "calendar_prepare")?.securitySchemes,
    [{ type: "oauth2", scopes: ["read:email"] }],
  );
  assertEquals(
    tools.find((t) => t.name === "calendar_create")?.annotations.readOnlyHint,
    false,
  );
  assertEquals(
    tools.find((t) => t.name === "calendar_list")?.annotations.readOnlyHint,
    true,
  );
});
Deno.test("discovery respects membership, workspace, scope, provider and independent write pauses", async () => {
  for (const member of ["", "viewer"]) {
    assertEquals(await list(key, enabled, member), []);
  }
  assertEquals(await list(key, { ...enabled, workspace_ids: [] }), []);
  assertEquals(await list(key, { ...enabled, enabled: false }), []);
  assertEquals(await list({ ...key, created_by: null }), []);
  const bare = await list({ ...key, scopes: [] });
  assertEquals(bare, await list(key));
  for (
    const name of ["calendar_list", "calendar_create", "address_book_list"]
  ) {
    assertEquals(bare.find((t) => t.name === name)?.securitySchemes, [{
      type: "oauth2",
      scopes: [],
    }]);
  }
  const calendar = await list(key, {
    ...enabled,
    contact_providers: [],
    writes: false,
  });
  assert(
    calendar.length &&
      calendar.every((t) =>
        t.name.startsWith("calendar_") && t.annotations.readOnlyHint
      ),
  );
  const books = await list(key, {
    ...enabled,
    calendar_providers: [],
    contact_writes: false,
  });
  assertEquals(books.map((t) => t.name), ["address_book_list"]);
});
Deno.test("dashboard keys, non-OpenAI clients and directory links do not gain the pre-setup catalog", async () => {
  assertEquals(await list({ ...key, expires_at: null }), []);
  assertEquals(await list({ ...key, name: "OAuth: Claude" }), []);
  for (
    const k of [{ ...key, directory_grant: [crypto.randomUUID()] }, {
      ...key,
      credentialScopeUnavailable: true,
    }]
  ) {
    assertEquals(await list(k), []);
    for (
      const name of [
        "address_book_list",
        "calendar_list",
        "contact_confirm",
        "calendar_confirm",
      ]
    ) {
      const res = await handleToolsCall(
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: {} },
        },
        1,
        k,
        { userAgent: null },
      );
      assert("error" in res && res.error.message.includes("Unknown tool"));
    }
    assert(
      !requests.includes("calendar_connections") &&
        !requests.includes("address_book_connections"),
    );
  }
});

Deno.test("advertising setup operations cannot expose any resource without a per-key grant", async () => {
  await list();
  audits.length = 0;
  for (
    const [name, args] of [
      ["calendar_list", {}],
      ["address_book_list", {}],
      ["contact_search", { source: "address_book", query: "example" }],
      ["contact_create", {
        connection_id: crypto.randomUUID(),
        email: "demo@example.invalid",
        name: "Example",
      }],
    ] as const
  ) {
    const response = await handleToolsCall(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      },
      1,
      key,
      { userAgent: null },
    );
    assert(
      "result" in response &&
        (response.result as { isError?: boolean }).isError,
      name + JSON.stringify(response),
    );
  }
  assertEquals(audits, [{
    phase: "contact_search", requested: "address_book", mail: "skipped",
    address_book: "none", mail_match: false, book_match: false,
  }]);
  assert(
    !requests.includes("calendar_reviews") &&
      !requests.includes("contact_reviews"),
  );
});

Deno.test("OAuth step-up names only real scopes and runs before provider access", async () => {
  const bare = { ...key, scopes: [] };
  await list(bare);
  for (
    const [name, scope] of [
      ["calendar_prepare", "read:email"],
      ["calendar_from_email", "read:email"],
      ["contact_confirm", "manage:contacts"],
      ["contact_create", "manage:contacts"],
    ]
  ) {
    const res = await handleToolsCall(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: {} },
      },
      1,
      bare,
      { userAgent: null },
    );
    assert(
      "error" in res && res.error.code === -32004 &&
        res.error.message.includes(scope),
      name,
    );
  }
  assert(
    !requests.includes("calendar_connections") &&
      !requests.includes("address_book_connections"),
  );
});

Deno.test("production Any Mailbox read rollout advertises saved contact arguments and calendar reads before setup", async () => {
  const env = ["APP_URL", "CALENDAR_CONTACTS_RELEASE"].map((name) =>
    [name, Deno.env.get(name)] as const
  );
  try {
    Deno.env.set("APP_URL", "https://mcpemails.com");
    Deno.env.set("CALENDAR_CONTACTS_RELEASE", "read");
    policy = enabled;
    role = "member";
    const response = await handleToolsList(
      { jsonrpc: "2.0", method: "tools/list", id: 1 },
      1,
      { ...key, name: "OAuth: ChatGPT (2)", scopes: ["read:email"] },
    );
    const tools = (response.result as {
      tools: (Tool & {
        inputSchema: { properties: Record<string, { enum?: string[] }> };
      })[];
    }).tools;
    const search = tools.find((t) => t.name === "contact_search")!;
    assertEquals(search.inputSchema.properties.source.enum, [
      "all",
      "mail",
      "address_book",
    ]);
    assert("connection_id" in search.inputSchema.properties);
    assertEquals(
      tools.map((t) => t.name).filter((name) =>
        /^(calendar_|address_book_|contact_(?!search))/.test(name)
      ).sort(),
      [
        "address_book_list",
        "calendar_availability",
        "calendar_events",
        "calendar_find_times",
        "calendar_from_email",
        "calendar_list",
        "calendar_prepare",
      ],
    );
  } finally {
    for (const [name, value] of env) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
});
