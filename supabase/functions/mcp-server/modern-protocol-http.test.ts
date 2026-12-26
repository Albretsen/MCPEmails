// ---------------------------------------------------------------------------
// MCP 2026-07-28 end to end: the real `handleRequest`, the real supabase-js
// client, a fake PostgREST (http-harness-fake.ts). Every rule of the contract
// that a request can show: the flag, the modern refusals, 404 for methods a
// modern request does not have, the result shape, server/discover,
// subscriptions/listen, identity from this request's `_meta` (OpenAI listing,
// first-use label, instructions), auth/scope/rate-limit answers unchanged,
// no session ids, no list_changed piggyback, and the web ingress path.
// Legacy requests are covered by modern-protocol-legacy.test.ts.
// ---------------------------------------------------------------------------

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  dashboardKey,
  INBOX,
  PER_OPERATION_SERVER_INSTRUCTIONS,
  rpc,
  type RpcOptions,
  run,
  SERVER_INSTRUCTIONS,
  world,
  type World,
} from "./http-harness-fake.ts";
import { REVIEW_CARD_RESOURCE_URI } from "./mcp-app-resources.ts";
import { withSkillsPointer } from "./skills.ts";
import { SERVER_VERSION } from "./server-version.ts";
import { issueSessionId } from "./client-session.ts";

const ALL = { MCP_MODERN: "all", MCP_FILES_EXTENSION: null, FILES_REQUEST_STATE_SECRET: null };
/** A world on `plan`, with the Pro features launched. Both plan reads agree. */
function onPlan(plan: string, base: World = world()): World {
  return {
    ...base,
    workspace: { ...base.workspace, plan },
    allowance: { ...base.allowance, plan },
    proFeatures: { plan, rollout_enabled: true, public_launch: true },
  };
}
const SERVER_INFO = { name: "mcpemails", version: SERVER_VERSION };
const WEB = "http://edge.example.test/mcp-server/web";

function meta(clientName: string | null = "claude-code", extra: Record<string, unknown> = {}) {
  return {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    ...(clientName === null ? {} : { "io.modelcontextprotocol/clientInfo": { name: clientName, version: "1.0.0" } }),
    "io.modelcontextprotocol/clientCapabilities": {},
    ...extra,
  };
}

/** A well-formed modern request: `_meta` plus the three headers, derived from the body. */
function modern(
  method: string,
  params: Record<string, unknown> = {},
  opts: RpcOptions & { clientName?: string | null } = {},
): Request {
  const body: Record<string, unknown> = {
    ...params,
    _meta: params._meta ?? meta(opts.clientName === undefined ? "claude-code" : opts.clientName),
  };
  const nameSource = method === "resources/read" ? body.uri : body.name;
  const headers: Record<string, string> = {
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": method,
    ...(typeof nameSource === "string" ? { "mcp-name": nameSource } : {}),
    ...(opts.headers ?? {}),
  };
  return rpc(method, body, { ...opts, headers });
}

function labelCount(labels: string[], label: string): number {
  return labels.filter((l) => l === label).length;
}

// ── server/discover ───────────────────────────────────────────────────────

Deno.test("server/discover: the full 2026-07-28 answer", async () => {
  const out = await run(onPlan("solo"), modern("server/discover"), ALL);
  assertEquals(out.status, 200);
  assertEquals(out.headers["content-type"], "application/json");
  assertEquals("mcp-session-id" in out.headers, false);
  assertEquals(out.body, {
    jsonrpc: "2.0",
    id: 1,
    result: {
      resultType: "complete",
      supportedVersions: ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"],
      capabilities: {
        tools: { listChanged: false },
        prompts: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
        extensions: { "io.modelcontextprotocol/ui": {}, "io.modelcontextprotocol/skills": {} },
      },
      instructions: withSkillsPointer(SERVER_INSTRUCTIONS),
      _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
      ttlMs: 3_600_000,
      cacheScope: "private",
    },
  });
  // Recorded for the client statistics, from this request's _meta; the key's
  // earlier initialize is never read.
  assertEquals(labelCount(out.labels, "POST mcp_client_capabilities"), 1);
  assertEquals(labelCount(out.labels, "GET mcp_client_capabilities"), 0);
  const row = out.calls.find((c) => c.label === "POST mcp_client_capabilities")!.body as Record<string, unknown>;
  assertEquals(
    [row.client_name, row.client_version, row.protocol_version, row.capabilities, row.supports_ui],
    ["claude-code", "1.0.0", "2026-07-28", {}, false],
  );
});

Deno.test("server/discover advertises the files extension only when its own flag is on", async () => {
  const out = await run(world(), modern("server/discover"), {
    ...ALL,
    MCP_FILES_EXTENSION: "1",
    FILES_REQUEST_STATE_SECRET: "f".repeat(40),
  });
  const extensions = out.body.result.capabilities.extensions;
  assertEquals(Object.keys(extensions).sort(), ["io.modelcontextprotocol/files", "io.modelcontextprotocol/skills", "io.modelcontextprotocol/ui"]);
  assertEquals(extensions["io.modelcontextprotocol/files"].upload, {});
});

Deno.test("instructions name reminder_list only to a plan that can use it, on both protocols and both surfaces", async () => {
  const initialize = (name: string) =>
    rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name, version: "1.0.0" } });
  for (const [plan, told] of [["free", false], ["personal", false], ["solo", true], ["pro", true]] as const) {
    for (const client of ["claude-code", "openai-mcp"]) {
      for (const request of [initialize(client), modern("server/discover", {}, { clientName: client })]) {
        const out = await run(onPlan(plan), request, ALL);
        const text: string = out.body.result.instructions;
        assertEquals(text.includes("reminder_list"), told, `${plan} ${client}`);
        // Only that sentence goes: the text around it still reads on.
        assert(text.includes("unless the user gave dates. For "), `${plan} ${client}`);
      }
    }
  }
  // An unreadable gate steers nobody.
  const closed = await run(world(), modern("server/discover"), ALL);
  assert(!closed.body.result.instructions.includes("reminder_list"));
});

Deno.test("server/discover instructions: OpenAI from this request's clientInfo or the key name, never the key's past", async () => {
  const rows: Array<[string, World, string | null, string]> = [
    ["openai-mcp in _meta", world(), "openai-mcp", withSkillsPointer(PER_OPERATION_SERVER_INSTRUCTIONS)],
    ["OAuth: ChatGPT key", world({ key: dashboardKey({ name: "OAuth: ChatGPT", expires_at: "2099-01-01T00:00:00Z" }) }), null, withSkillsPointer(PER_OPERATION_SERVER_INSTRUCTIONS)],
    ["claude-code", world(), "claude-code", withSkillsPointer(SERVER_INSTRUCTIONS)],
    ["key last initialized by openai, this request is claude", world({ storedClientName: "openai-mcp" }), "claude-code", withSkillsPointer(SERVER_INSTRUCTIONS)],
    ["no clientInfo", world({ storedClientName: "openai-mcp" }), null, withSkillsPointer(SERVER_INSTRUCTIONS)],
  ];
  for (const [label, w, clientName, want] of rows) {
    const out = await run(onPlan("solo", w), modern("server/discover", {}, { clientName }), ALL);
    assertEquals(out.body.result.instructions, want, label);
    assertEquals(labelCount(out.labels, "GET mcp_client_capabilities"), 0, label);
  }
});

// ── tools/list and identity ───────────────────────────────────────────────

Deno.test("tools/list: same tools as legacy, in the 2026-07-28 shape, recorded for statistics", async () => {
  const legacy = await run(world(), rpc("tools/list"), {});
  const out = await run(world(), modern("tools/list"), ALL);
  assertEquals(out.status, 200);
  const { tools, ...rest } = out.body.result;
  assertEquals(tools, legacy.body.result.tools);
  assertEquals(rest, {
    resultType: "complete",
    _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
    ttlMs: 300_000,
    cacheScope: "private",
  });
  assertEquals(labelCount(out.labels, "POST mcp_client_capabilities"), 1);
  assertEquals(labelCount(out.labels, "GET mcp_client_capabilities"), 0);
  // Legacy reads the key's last initialize, and records nothing.
  assertEquals(labelCount(legacy.labels, "GET mcp_client_capabilities"), 1);
  assertEquals(labelCount(legacy.labels, "POST mcp_client_capabilities"), 0);
});

Deno.test("OpenAI per-operation listing is chosen from this request's _meta, never an earlier initialize", async () => {
  const perOperation = (await run(world({ storedClientName: "openai-mcp" }), rpc("tools/list"), {})).body.result.tools;
  const consolidated = (await run(world(), rpc("tools/list"), {})).body.result.tools;
  assert(JSON.stringify(perOperation) !== JSON.stringify(consolidated));
  const rows: Array<[string, World, string | null, unknown]> = [
    ["openai-mcp in _meta, nothing stored", world(), "openai-mcp", perOperation],
    ["openai-mcp (Codex) in _meta", world(), "openai-mcp (Codex)", perOperation],
    ["claude in _meta, key last initialized by openai", world({ storedClientName: "openai-mcp" }), "claude-code", consolidated],
    ["no clientInfo, key last initialized by openai", world({ storedClientName: "openai-mcp" }), null, consolidated],
  ];
  for (const [label, w, clientName, want] of rows) {
    const out = await run(w, modern("tools/list", {}, { clientName }), ALL);
    assertEquals(out.body.result.tools, want, label);
  }
});

Deno.test("first-use label comes from this request's _meta (no table read)", async () => {
  const fresh = () =>
    world({
      storedClientName: "openai-mcp",
      workspace: {
        ...world().workspace,
        analytics_first_tool_used_at: null,
        onboarding_value_activated_at: null,
      },
    });
  const call = { name: "signature_get", arguments: { inbox_id: INBOX } };
  const firstUseClient = (out: Awaited<ReturnType<typeof run>>) =>
    (out.calls.find((c) => c.label === "PATCH workspaces" &&
      (c.body as Record<string, unknown>)?.analytics_first_tool_client !== undefined)?.body as Record<string, unknown>)
      ?.analytics_first_tool_client;

  const legacy = await run(fresh(), rpc("tools/call", call), {});
  assertEquals(firstUseClient(legacy), "chatgpt");
  assertEquals(labelCount(legacy.labels, "GET mcp_client_capabilities"), 1);

  const asClaude = await run(fresh(), modern("tools/call", call, { clientName: "claude-code" }), ALL);
  assertEquals(asClaude.status, 200);
  assertEquals(firstUseClient(asClaude), "claude");
  assertEquals(labelCount(asClaude.labels, "GET mcp_client_capabilities"), 0);

  const asOpenAi = await run(fresh(), modern("tools/call", call, { clientName: "openai-mcp" }), ALL);
  assertEquals(firstUseClient(asOpenAi), "chatgpt");
});

// ── tools/call, resources, prompts ────────────────────────────────────────

Deno.test("tools/call: same content as legacy, resultType and serverInfo, no cache hints", async () => {
  const call = { name: "signature_get", arguments: { inbox_id: INBOX } };
  const legacy = await run(world(), rpc("tools/call", call), {});
  const out = await run(world(), modern("tools/call", call), ALL);
  assertEquals(out.status, 200);
  const { resultType, _meta, ...rest } = out.body.result;
  const { _meta: legacyMeta, ...legacyRest } = legacy.body.result;
  assertEquals(resultType, "complete");
  assertEquals(rest, legacyRest);
  assertEquals(_meta, { ...(legacyMeta ?? {}), "io.modelcontextprotocol/serverInfo": SERVER_INFO });
  assertEquals("ttlMs" in out.body.result, false);
  // Same database work: modern adds no round trip to a tool call.
  assertEquals([...out.labels].sort(), [...legacy.labels].sort());
  // Rate-limit headers stay.
  assertEquals(out.headers["ratelimit-limit"], legacy.headers["ratelimit-limit"]);
});

Deno.test("resources and prompts in the 2026-07-28 shape", async () => {
  const rows: Array<[string, Record<string, unknown>, unknown]> = [
    ["resources/list", {}, { ttlMs: 300_000, cacheScope: "private" }],
    ["resources/templates/list", {}, { ttlMs: 3_600_000, cacheScope: "public" }],
    ["resources/read", { uri: REVIEW_CARD_RESOURCE_URI }, { ttlMs: 3_600_000, cacheScope: "public" }],
    ["prompts/list", {}, { ttlMs: 300_000, cacheScope: "private" }],
    ["prompts/get", { name: "find_and_brief", arguments: { question: "When?" } }, {}],
  ];
  for (const [method, params, hint] of rows) {
    const legacy = await run(world(), rpc(method, params), {});
    const out = await run(world(), modern(method, params), ALL);
    assertEquals(out.status, 200, method);
    // The skills' SKILL.md files follow the card on a modern list (skills-http.test.ts).
    if (method === "resources/list") {
      out.body.result.resources = out.body.result.resources.filter((r: { uri: string }) => !r.uri.startsWith("skill://"));
    }
    assertEquals(out.body.result, {
      resultType: "complete",
      ...legacy.body.result,
      _meta: { ...(legacy.body.result._meta ?? {}), "io.modelcontextprotocol/serverInfo": SERVER_INFO },
      ...(hint as Record<string, unknown>),
    }, method);
  }
});

Deno.test("unknown resource is -32602 (legacy keeps -32002)", async () => {
  const uri = "ui://mcpemails/nope.html";
  const out = await run(world(), modern("resources/read", { uri }), ALL);
  assertEquals(out.status, 200);
  assertEquals(out.body, {
    jsonrpc: "2.0",
    id: 1,
    error: { code: -32602, message: `Resource not found: ${uri}`, data: { uri } },
  });
  const legacy = await run(world(), rpc("resources/read", { uri }), ALL);
  assertEquals(legacy.body.error.code, -32002);
});

// ── Methods a modern request does not have ────────────────────────────────

Deno.test("initialize, ping and unknown methods are HTTP 404 with -32601", async () => {
  for (const method of ["initialize", "ping", "bogus/method", "logging/setLevel", "resources/subscribe"]) {
    const params = method === "initialize" ? { protocolVersion: "2025-11-25", capabilities: {} } : {};
    const out = await run(world(), modern(method, params), ALL);
    assertEquals(out.status, 404, method);
    assertEquals(out.body, { jsonrpc: "2.0", id: 1, error: { code: -32601, message: `Method not found: ${method}` } }, method);
    assertEquals("mcp-session-id" in out.headers, false, method);
    // A modern initialize records nothing and mints nothing.
    assertEquals(labelCount(out.labels, "POST mcp_client_capabilities"), 0, method);
  }
});

// ── subscriptions/listen ──────────────────────────────────────────────────

function sseMessages(text: string): unknown[] {
  return text.split("\n\n").filter((frame) => frame.startsWith("data: ")).map((frame) => JSON.parse(frame.slice(6)));
}

Deno.test("subscriptions/listen: acknowledged, completed, closed; no buffering", async () => {
  for (const url of [undefined, WEB]) {
    const out = await run(
      world(),
      modern("subscriptions/listen", { notifications: { toolsListChanged: true } }, { id: "s1", url }),
      ALL,
    );
    assertEquals(out.status, 200, url);
    assertEquals(out.headers["content-type"], "text/event-stream", url);
    assertEquals(out.headers["x-accel-buffering"], "no", url);
    assertEquals(out.headers["access-control-allow-origin"], "*", url);
    assertEquals(sseMessages(out.text), [
      {
        jsonrpc: "2.0",
        method: "notifications/subscriptions/acknowledged",
        params: { _meta: { "io.modelcontextprotocol/subscriptionId": "s1" }, notifications: {} },
      },
      {
        jsonrpc: "2.0",
        id: "s1",
        result: {
          resultType: "complete",
          _meta: { "io.modelcontextprotocol/subscriptionId": "s1", "io.modelcontextprotocol/serverInfo": SERVER_INFO },
        },
      },
    ], url);
  }
});

// ── Refusals (one key lookup; bad credentials get the 401 first) ──────────

Deno.test("modern refusals: -32022, -32602, -32020, all HTTP 400; missing or invalid credentials get the legacy 401 instead", async () => {
  type Row = [string, Request, number, unknown];
  const rows: Row[] = [
    [
      "older version in _meta",
      modern("tools/list", { _meta: meta("c", { "io.modelcontextprotocol/protocolVersion": "2025-11-25" }) }, {
        headers: { "mcp-protocol-version": "2025-11-25" },
      }),
      -32022,
      { supported: ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"], requested: "2025-11-25" },
    ],
    [
      "future version in _meta",
      modern("server/discover", { _meta: meta("c", { "io.modelcontextprotocol/protocolVersion": "2027-03-30" }) }, {
        headers: { "mcp-protocol-version": "2027-03-30" },
      }),
      -32022,
      { supported: ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"], requested: "2027-03-30" },
    ],
    [
      "no clientCapabilities",
      modern("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } }),
      -32602,
      { missing: ["io.modelcontextprotocol/clientCapabilities"] },
    ],
    ["no MCP-Protocol-Version", rpc("tools/list", { _meta: meta() }, { headers: { "mcp-method": "tools/list" } }), -32020, undefined],
    [
      "no Mcp-Method",
      rpc("tools/list", { _meta: meta() }, { headers: { "mcp-protocol-version": "2026-07-28" } }),
      -32020,
      undefined,
    ],
    ["Mcp-Method mismatch", modern("tools/list", {}, { headers: { "mcp-method": "prompts/list" } }), -32020, undefined],
    [
      "no Mcp-Name on tools/call",
      rpc("tools/call", { name: "signature_get", arguments: {}, _meta: meta() }, {
        headers: { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call" },
      }),
      -32020,
      undefined,
    ],
    [
      "Mcp-Name mismatch on tools/call",
      modern("tools/call", { name: "signature_get", arguments: {} }, { headers: { "mcp-name": "email_delete" } }),
      -32020,
      undefined,
    ],
    [
      "Mcp-Name mismatch on resources/read",
      modern("resources/read", { uri: REVIEW_CARD_RESOURCE_URI }, { headers: { "mcp-name": "ui://other" } }),
      -32020,
      undefined,
    ],
    [
      "Mcp-Name mismatch on prompts/get",
      modern("prompts/get", { name: "find_and_brief" }, { headers: { "mcp-name": "other" } }),
      -32020,
      undefined,
    ],
  ];
  // A valid key: the refusal, after the one key lookup (no last_used_at write).
  for (const [label, request, code, data] of rows) {
    const out = await run(world(), request.clone(), ALL);
    assertEquals(out.status, 400, label);
    assertEquals(out.body.error.code, code, label);
    assertEquals(out.body.id, 1, label);
    if (data !== undefined) assertEquals(out.body.error.data, data, label);
    assertEquals(out.labels, ["GET api_keys"], label);
  }
  // Missing or invalid credentials win: exactly the legacy 401, whatever is malformed.
  const credentials: Array<[string, (h: Headers) => Headers, () => World, string]> = [
    ["no token", (h) => withAuth(h, null), world, ""],
    ["malformed token", (h) => withAuth(h, "Bearer nope"), world, ""],
    ["not a Bearer scheme", (h) => withAuth(h, "Basic abc"), world, ""],
    ["unknown key", (h) => h, () => world({ key: null }), ""],
    ["no token, web ingress", (h) => withAuth(h, null), world, "/web"],
    ["unknown key, web ingress", (h) => h, () => world({ key: null }), "/web"],
  ];
  for (const [label, request] of rows) {
    for (const [credLabel, headersFor, w, suffix] of credentials) {
      const r = request.clone();
      const url = suffix ? r.url + suffix : r.url;
      const malformed = new Request(url, { method: "POST", headers: headersFor(new Headers(r.headers)), body: await r.text() });
      const plain = rpc("tools/list", undefined, { url });
      const legacyReq = new Request(url, { method: "POST", headers: headersFor(new Headers(plain.headers)), body: await plain.text() });
      const want = await run(w(), legacyReq, ALL);
      const out = await run(w(), malformed, ALL);
      const tag = `${label} / ${credLabel}`;
      assertEquals(want.status, 401, tag);
      assertEquals(out.status, 401, tag);
      assertEquals(out.body, want.body, tag);
      assertEquals(out.headers, want.headers, tag);
    }
  }
});

function withAuth(headers: Headers, value: string | null): Headers {
  const copy = new Headers(headers);
  if (value === null) copy.delete("authorization");
  else copy.set("authorization", value);
  return copy;
}

Deno.test("header names case-insensitive, Base64 Mcp-Name accepted end to end", async () => {
  const req = rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX }, _meta: meta() }, {
    headers: {
      "MCP-PROTOCOL-VERSION": "2026-07-28",
      "MCP-METHOD": "tools/call",
      "MCP-NAME": `=?base64?${btoa("signature_get")}?=`,
    },
  });
  const out = await run(world(), req, ALL);
  assertEquals(out.status, 200);
  assertEquals(out.body.result.resultType, "complete");
});

// ── Auth, scope and rate limits keep their answers ────────────────────────

Deno.test("401, 403 and 429 keep their status and shape for modern requests", async () => {
  const rows: Array<[string, () => World, () => Request, () => Request]> = [
    ["no token", world, () => rpc("tools/list", undefined, { token: null }), () => modern("tools/list", {}, { token: null })],
    ["bad token", world, () => rpc("tools/list", undefined, { token: "nope" }), () => modern("tools/list", {}, { token: "nope" })],
    ["unknown key", () => world({ key: null }), () => rpc("tools/list"), () => modern("tools/list")],
    [
      "unknown key on tools/call",
      () => world({ key: null }),
      () => rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
      () => modern("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
    ],
    ["rate limited", () => world({ bucketsOver: ["min"] }), () => rpc("server/discover"), () => modern("server/discover")],
    [
      "insufficient scope",
      () => world({ key: dashboardKey({ scopes: ["send:email"] }) }),
      () => rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
      () => modern("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
    ],
    [
      "no token, web ingress",
      world,
      () => rpc("tools/list", undefined, { token: null, url: WEB }),
      () => modern("tools/list", {}, { token: null, url: WEB }),
    ],
    [
      "unknown key, web ingress",
      () => world({ key: null }),
      () => rpc("tools/list", undefined, { url: WEB }),
      () => modern("tools/list", {}, { url: WEB }),
    ],
  ];
  for (const [label, w, legacyRequest, modernRequest] of rows) {
    const legacy = await run(w(), legacyRequest(), ALL);
    const out = await run(w(), modernRequest(), ALL);
    assert(legacy.status >= 400, label);
    assertEquals(out.status, legacy.status, label);
    assertEquals(out.body, legacy.body, label);
    assertEquals(out.headers["www-authenticate"], legacy.headers["www-authenticate"], label);
    assertEquals(out.headers["retry-after"], legacy.headers["retry-after"], label);
  }
});

Deno.test("plan-quota 429 wording comes from this request's _meta, not the key's last initialize", async () => {
  // The workspace is over its per-minute plan ceiling; the per-key limiter is not.
  const over = (storedClientName: string | null) => world({ workspaceActivityCount: 100_000, storedClientName });
  const message = (out: Awaited<ReturnType<typeof run>>) => out.body.error.data.human_message ?? out.body.error.message;
  const standard = await run(over(null), rpc("tools/list"), ALL);
  const directory = await run(over("openai-mcp"), rpc("tools/list"), ALL);
  assertEquals([standard.status, directory.status], [429, 429]);
  assert(JSON.stringify(standard.body).includes("/pricing"));
  assertEquals(JSON.stringify(directory.body).includes("/pricing"), false);

  // OpenAI in _meta, nothing stored: the directory wording, no table read.
  const asOpenAi = await run(over(null), modern("tools/list", {}, { clientName: "openai-mcp" }), ALL);
  assertEquals(asOpenAi.status, 429);
  assertEquals(asOpenAi.body, directory.body, message(asOpenAi));
  assertEquals(labelCount(asOpenAi.labels, "GET mcp_client_capabilities"), 0);
  // Claude in _meta, though the key was last initialized by OpenAI: the standard wording.
  const asClaude = await run(over("openai-mcp"), modern("tools/list", {}, { clientName: "claude-code" }), ALL);
  assertEquals(asClaude.status, 429);
  assertEquals(asClaude.body, standard.body, message(asClaude));
  assertEquals(labelCount(asClaude.labels, "GET mcp_client_capabilities"), 0);
});

Deno.test("insufficient scope for an OpenAI client (from _meta) is a tool result over 200, in the modern shape", async () => {
  const w = () => world({ key: dashboardKey({ scopes: ["send:email"] }) });
  const call = { name: "signature_get", arguments: { inbox_id: INBOX } };
  const asOpenAi = await run(w(), modern("tools/call", call, { clientName: "openai-mcp" }), ALL);
  assertEquals(asOpenAi.status, 200);
  assertEquals(asOpenAi.body.result.isError, true);
  assertEquals(asOpenAi.body.result.resultType, "complete");
  assertEquals(asOpenAi.body.result._meta["io.modelcontextprotocol/serverInfo"], SERVER_INFO);
  assert(typeof asOpenAi.body.result._meta["mcp/www_authenticate"] !== "undefined");
  // Claude in _meta, though the key was last initialized by OpenAI: the 403.
  const asClaude = await run(
    world({ key: dashboardKey({ scopes: ["send:email"] }), storedClientName: "openai-mcp" }),
    modern("tools/call", call, { clientName: "claude-code" }),
    ALL,
  );
  assertEquals(asClaude.status, 403);
  assert(asClaude.headers["www-authenticate"]?.includes("insufficient_scope"));
});

// ── Sessions and list_changed ─────────────────────────────────────────────

Deno.test("a modern request never gets, echoes or uses an Mcp-Session-Id", async () => {
  const session = await issueSessionId({ keyId: world().key!.id as string, clientName: "openai-mcp" }, "service-role-placeholder");
  // A valid session naming OpenAI must not pick the OpenAI listing for a
  // modern request whose _meta names Claude.
  const consolidated = (await run(world(), rpc("tools/list"), {})).body.result.tools;
  const out = await run(world(), modern("tools/list", {}, { headers: { "mcp-session-id": session! } }), ALL);
  assertEquals("mcp-session-id" in out.headers, false);
  assertEquals(out.body.result.tools, consolidated);
});

Deno.test("no notifications/tools/list_changed on a modern tools/call; legacy keeps it", async () => {
  // The default harness key predates build tracking and has been used, so its
  // cached listing is presumed stale (card-build-notify.ts, blind cache): a
  // legacy card-bearing call delivers the notification. The fixture does not
  // name the build column, which apps/web card-listing.test.ts reserves for
  // writers of the shared sentinel constant.
  const call = { name: "email_delete", arguments: {} };
  const accept = { accept: "application/json, text/event-stream" };
  // The claim is the one api_keys PATCH that writes more than last_used_at.
  const claims = (calls: { label: string; body: unknown }[]) =>
    calls.filter((c) =>
      c.label === "PATCH api_keys" && Object.keys((c.body ?? {}) as Record<string, unknown>).some((k) => k !== "last_used_at")
    ).length;
  const legacy = await run(world(), rpc("tools/call", call, { headers: accept }), ALL);
  assertEquals(legacy.headers["content-type"], "text/event-stream");
  assert(legacy.text.includes("notifications/tools/list_changed"));
  assertEquals(claims(legacy.calls), 1);
  const out = await run(world(), modern("tools/call", call, { headers: accept }), ALL);
  assertEquals(out.headers["content-type"], "application/json");
  assertEquals(out.text.includes("list_changed"), false);
  assertEquals(out.body.result.resultType, "complete");
  // And it does not claim the notification as delivered.
  assertEquals(claims(out.calls), 0);
});

// ── Flag and bridge guard, end to end ─────────────────────────────────────

Deno.test("flag table end to end: server/discover is modern only where allowed", async () => {
  const rows: Array<[string | null, string, boolean]> = [
    [null, "claude-code/2.0", false],
    ["off", "claude-code/2.0", false],
    ["", "claude-code/2.0", false],
    ["all", "claude-code/2.0", true],
    ["claude", "claude-code/2.0", true],
    ["claude", "vscode/1.99", false],
    ["vscode,claude", "vscode/1.99", true],
    ["chatgpt", "openai-mcp/1.0.0", true],
    ["codex", "openai-mcp/1.0.0", false],
    ["all", "mcpemails-stdio-bridge/1.0.4 node/22.1.0", false],
    ["all", "mcpemails-stdio-bridge/1.1.0 node/22.1.0", true],
  ];
  for (const [flag, ua, wantModern] of rows) {
    const out = await run(world(), modern("server/discover", {}, { headers: { "user-agent": ua } }), {
      MCP_MODERN: flag,
      MCP_FILES_EXTENSION: "1",
      FILES_REQUEST_STATE_SECRET: "f".repeat(40),
    });
    const label = `MCP_MODERN=${flag} UA=${ua}`;
    assertEquals(out.status, 200, label);
    if (wantModern) {
      assertEquals(out.body.result.resultType, "complete", label);
    } else {
      // Exactly production's answer, even with the files extension on.
      assertEquals(out.body, { jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found: server/discover" } }, label);
    }
  }
});

Deno.test("a notification carrying modern _meta is still a 202", async () => {
  const out = await run(world(), rpc("notifications/initialized", { _meta: meta() }, { id: null }), ALL);
  assertEquals(out.status, 202);
  assertEquals(out.text, "");
});

// ── Web ingress ───────────────────────────────────────────────────────────

Deno.test("web ingress passes modern answers through: 200, 400, 404", async () => {
  const bare = await run(world(), modern("server/discover"), ALL);
  const web = await run(world(), modern("server/discover", {}, { url: WEB }), ALL);
  assertEquals([web.status, web.body], [bare.status, bare.body]);
  const refused = await run(world(), modern("tools/list", {}, { url: WEB, headers: { "mcp-method": "x" } }), ALL);
  assertEquals([refused.status, refused.body.error.code], [400, -32020]);
  const missing = await run(world(), modern("ping", {}, { url: WEB }), ALL);
  assertEquals([missing.status, missing.body.error.code], [404, -32601]);
});
