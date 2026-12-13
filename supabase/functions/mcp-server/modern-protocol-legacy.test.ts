// ---------------------------------------------------------------------------
// Characterization: every LEGACY request answers byte for byte as before the
// MCP 2026-07-28 work, whatever MCP_MODERN says.
//
// The golden file (testdata/modern-legacy-golden.json) was recorded from the
// real `handleRequest` on origin/staging BEFORE modern-protocol.ts existed,
// with MCP_MODERN unset and the files extension off (production). Each case
// records the HTTP status, every response header, the body (verbatim when
// short, else its SHA-256 and length) and the database round trips the
// request made. This suite then replays every case under each flag setting
// and requires the identical record.
//
// Normalised, and nothing else:
//   * `Mcp-Session-Id` carries a random nonce and a timestamp. Its presence and
//     shape are recorded, and a separate test proves it still names the client.
//   * `Access-Control-Allow-Headers` changed on purpose (the contract's CORS
//     line, which applies regardless of the flag). It is recorded as a
//     placeholder here and pinned to its new exact value in its own test below.
//
// Re-record (only when a legacy change is intended):
//   UPDATE_GOLDEN=1 deno test --node-modules-dir=none --allow-read --allow-env \
//     --allow-write supabase/functions/mcp-server/modern-protocol-legacy.test.ts
// ---------------------------------------------------------------------------

import { assertEquals } from "jsr:@std/assert@1";
import {
  INBOX,
  KEY_ID,
  rpc,
  run,
  SERVICE_ROLE_KEY,
  world,
  type World,
} from "./http-harness-fake.ts";
import { REVIEW_CARD_RESOURCE_URI } from "./mcp-app-resources.ts";
import { sessionClientName } from "./client-session.ts";

const GOLDEN_URL = new URL("./testdata/modern-legacy-golden.json", import.meta.url);
const RECORD = Deno.env.get("UPDATE_GOLDEN") === "1";
const FILES_SECRET = "f".repeat(40);

interface Recorded {
  status: number;
  headers: Record<string, string>;
  body: string | { sha256: string; length: number } | null;
  dbCalls: string[];
}

/** Flag settings every legacy case is replayed under. */
const ENVS: Record<string, Record<string, string | null>> = {
  production: { MCP_MODERN: null, MCP_FILES_EXTENSION: null, FILES_REQUEST_STATE_SECRET: null },
  off: { MCP_MODERN: "off", MCP_FILES_EXTENSION: null, FILES_REQUEST_STATE_SECRET: null },
  all: { MCP_MODERN: "all", MCP_FILES_EXTENSION: null, FILES_REQUEST_STATE_SECRET: null },
  list: { MCP_MODERN: "vscode,claude", MCP_FILES_EXTENSION: null, FILES_REQUEST_STATE_SECRET: null },
  files_only: { MCP_MODERN: null, MCP_FILES_EXTENSION: "1", FILES_REQUEST_STATE_SECRET: FILES_SECRET },
  all_and_files: { MCP_MODERN: "all", MCP_FILES_EXTENSION: "1", FILES_REQUEST_STATE_SECRET: FILES_SECRET },
};

/** Settings under which a request carrying `_meta` protocolVersion is NOT allowed modern (UA "harness-test"). */
const META_STAYS_LEGACY = ["production", "off", "list", "files_only"];

/** A 2026-07-28 `_meta` block, as a modern client would send it. */
const MODERN_META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "harness-client", version: "1.0.0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};
const MODERN_HEADERS = { "mcp-protocol-version": "2026-07-28" };

interface Case {
  name: string;
  request: () => Request;
  world?: () => World;
  /** ENVS keys this case is legacy under (default: all of them). */
  under?: string[];
  /** Extra environment for this case, on top of each ENVS setting. */
  env?: Record<string, string | null>;
}

/** A Free workspace whose allowance is used up, its owner's key, a chat checkout link on (internal). */
const capReachedWorld = (): World => {
  const base = world();
  return world({
    workspace: { ...base.workspace, plan: "free", chat_checkout_link_enabled: true },
    allowance: {
      ...base.allowance,
      plan: "free",
      exempt: false,
      exempt_reason: null,
      cap: 150,
      used: 150,
      remaining: 0,
    },
    capReached: true,
  });
};
const CHECKOUT_ENV = { CHAT_CHECKOUT_LINK: "internal", CHECKOUT_LINK_SECRET: "c".repeat(48) };

const CASES: Case[] = [
  {
    name: "initialize",
    request: () =>
      rpc("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "claude-code", version: "2.0.0" },
      }),
  },
  {
    name: "initialize as an OpenAI client",
    request: () =>
      rpc("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "openai-mcp", version: "1.0.0" },
      }),
  },
  { name: "initialize without params", request: () => rpc("initialize") },
  { name: "notifications/initialized", request: () => rpc("notifications/initialized", undefined, { id: null }) },
  {
    name: "notification without a token",
    request: () => rpc("notifications/initialized", undefined, { id: null, token: null }),
  },
  { name: "ping", request: () => rpc("ping") },
  { name: "tools/list", request: () => rpc("tools/list") },
  {
    name: "tools/list for a key an OpenAI client initialized",
    request: () => rpc("tools/list"),
    world: () => world({ storedClientName: "openai-mcp" }),
  },
  {
    name: "tools/call signature_get",
    request: () => rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
  },
  {
    name: "tools/call unknown tool",
    request: () => rpc("tools/call", { name: "no_such_tool", arguments: {} }),
  },
  { name: "resources/list", request: () => rpc("resources/list") },
  { name: "resources/read", request: () => rpc("resources/read", { uri: REVIEW_CARD_RESOURCE_URI }) },
  { name: "resources/read unknown uri", request: () => rpc("resources/read", { uri: "ui://mcpemails/nope.html" }) },
  { name: "resources/templates/list", request: () => rpc("resources/templates/list") },
  { name: "prompts/list", request: () => rpc("prompts/list") },
  {
    name: "prompts/get",
    request: () => rpc("prompts/get", { name: "find_and_brief", arguments: { question: "When is the meeting?" } }),
  },
  { name: "prompts/get unknown", request: () => rpc("prompts/get", { name: "nope" }) },
  { name: "unknown method", request: () => rpc("bogus/method") },
  { name: "subscriptions/listen", request: () => rpc("subscriptions/listen", { notifications: {} }) },
  { name: "server/discover", request: () => rpc("server/discover") },
  {
    name: "server/discover with modern _meta, flag not allowing",
    request: () => rpc("server/discover", { _meta: MODERN_META }, { headers: MODERN_HEADERS }),
    under: META_STAYS_LEGACY,
  },
  {
    name: "tools/list with modern _meta, flag not allowing",
    request: () => rpc("tools/list", { _meta: MODERN_META }, { headers: { ...MODERN_HEADERS, "mcp-method": "tools/list" } }),
    under: META_STAYS_LEGACY,
  },
  {
    name: "initialize with modern _meta, flag not allowing",
    request: () =>
      rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, _meta: MODERN_META }, {
        headers: MODERN_HEADERS,
      }),
    under: META_STAYS_LEGACY,
  },
  {
    name: "server/discover from the stdio bridge 1.0.4 with modern _meta",
    request: () =>
      rpc("server/discover", { _meta: MODERN_META }, {
        headers: { ...MODERN_HEADERS, "user-agent": "mcpemails-stdio-bridge/1.0.4 node/22.1.0" },
      }),
  },
  {
    name: "tools/list from the stdio bridge 1.0.9 with modern _meta",
    request: () =>
      rpc("tools/list", { _meta: MODERN_META }, {
        headers: { "user-agent": "mcpemails-stdio-bridge/1.0.9 node/22.1.0" },
      }),
  },
  {
    name: "header says 2026-07-28, body has no _meta",
    request: () => rpc("tools/list", undefined, { headers: MODERN_HEADERS }),
  },
  {
    name: "_meta protocolVersion that is not a string",
    request: () =>
      rpc("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": 20260728 } }, { headers: MODERN_HEADERS }),
  },
  {
    name: "array params with modern-looking content",
    request: () => rpc("tools/list", [MODERN_META] as unknown as Record<string, unknown>),
  },
  {
    name: "unsupported MCP-Protocol-Version header",
    request: () => rpc("tools/list", undefined, { headers: { "mcp-protocol-version": "1999-01-01" } }),
  },
  {
    name: "malformed MCP-Protocol-Version header",
    request: () => rpc("ping", undefined, { headers: { "mcp-protocol-version": "latest" } }),
  },
  { name: "older MCP-Protocol-Version header", request: () => rpc("ping", undefined, { headers: { "mcp-protocol-version": "2025-03-26" } }) },
  { name: "no bearer token", request: () => rpc("tools/list", undefined, { token: null }) },
  { name: "malformed bearer token", request: () => rpc("tools/list", undefined, { token: "not-a-key" }) },
  { name: "unknown key", request: () => rpc("tools/list"), world: () => world({ key: null }) },
  {
    name: "tools/call with an unknown key",
    request: () => rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
    world: () => world({ key: null }),
  },
  {
    name: "discovery rate limit",
    request: () => rpc("tools/list"),
    world: () => world({ bucketsOver: ["min"] }),
  },
  {
    name: "insufficient scope",
    request: () => rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
    world: () => world({ key: { ...world().key!, scopes: ["send:email"] } }),
  },
  {
    name: "insufficient scope, key last initialized by an OpenAI client (tool result)",
    request: () => rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
    world: () => world({ key: { ...world().key!, scopes: ["send:email"] }, storedClientName: "openai-mcp" }),
  },
  {
    name: "insufficient scope, ChatGPT OAuth key (tool result)",
    request: () => rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
    world: () => world({ key: { ...world().key!, scopes: ["send:email"], name: "OAuth: ChatGPT" } }),
  },
  {
    // The default key predates build tracking and has been used, so its cached
    // listing is presumed stale: a card-bearing call answers over SSE with
    // notifications/tools/list_changed first (card-build-notify.ts).
    name: "card-bearing tools/call accepting SSE (tools/list_changed)",
    request: () =>
      rpc("tools/call", { name: "email_delete", arguments: {} }, {
        headers: { accept: "application/json, text/event-stream" },
      }),
  },
  {
    name: "Free cap refusal with a chat checkout link",
    request: () => rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
    world: capReachedWorld,
    env: CHECKOUT_ENV,
  },
  {
    name: "Free cap refusal, key last initialized by an OpenAI client (no checkout link)",
    request: () => rpc("tools/call", { name: "signature_get", arguments: { inbox_id: INBOX } }),
    world: () => ({ ...capReachedWorld(), storedClientName: "openai-mcp" }),
    env: CHECKOUT_ENV,
  },
  { name: "body is not JSON", request: () => rpc("ping", undefined, { rawBody: "{nope" }) },
  { name: "empty body", request: () => rpc("ping", undefined, { rawBody: "" }) },
  { name: "not JSON-RPC", request: () => rpc("ping", undefined, { rawBody: JSON.stringify({ hello: 1 }) }) },
  { name: "wrong jsonrpc version", request: () => rpc("ping", undefined, { rawBody: JSON.stringify({ jsonrpc: "1.0", id: 4, method: "ping" }) }) },
  { name: "GET", request: () => rpc("ping", undefined, { httpMethod: "GET" }) },
  { name: "DELETE", request: () => rpc("ping", undefined, { httpMethod: "DELETE" }) },
  { name: "OPTIONS", request: () => rpc("ping", undefined, { httpMethod: "OPTIONS" }) },
  {
    name: "web ingress initialize",
    request: () =>
      rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "claude-ai", version: "0.1" } }, {
        url: "http://edge.example.test/mcp-server/web",
      }),
  },
  { name: "web ingress tools/list", request: () => rpc("tools/list", undefined, { url: "http://edge.example.test/mcp-server/web" }) },
  {
    name: "web ingress without credentials",
    request: () => rpc("tools/list", undefined, { url: "http://edge.example.test/mcp-server/web", token: null }),
  },
  {
    name: "web ingress unknown key",
    request: () => rpc("tools/list", undefined, { url: "http://edge.example.test/mcp-server/web" }),
    world: () => world({ key: null }),
  },
  {
    name: "web ingress OPTIONS",
    request: () => rpc("ping", undefined, { url: "http://edge.example.test/mcp-server/web", httpMethod: "OPTIONS" }),
  },
  {
    name: "web ingress server/discover with modern _meta, flag not allowing",
    request: () =>
      rpc("server/discover", { _meta: MODERN_META }, {
        url: "http://edge.example.test/mcp-server/web",
        headers: MODERN_HEADERS,
      }),
    under: META_STAYS_LEGACY,
  },
];

const SESSION_SHAPE = /^s1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function record(c: Case, env: Record<string, string | null>): Promise<Recorded> {
  const outcome = await run(c.world ? c.world() : world(), c.request(), { ...env, ...c.env });
  const headers: Record<string, string> = {};
  for (const name of Object.keys(outcome.headers).sort()) {
    let value = outcome.headers[name];
    if (name === "mcp-session-id") value = SESSION_SHAPE.test(value) ? "<session-id>" : `<MALFORMED ${value}>`;
    if (name === "access-control-allow-headers") value = "<cors-allow-headers>";
    headers[name] = value;
  }
  return {
    status: outcome.status,
    headers,
    body: outcome.text === ""
      ? null
      : outcome.text.length <= 2_000
      ? outcome.text
      : { sha256: await sha256(outcome.text), length: outcome.text.length },
    dbCalls: [...outcome.labels].sort(),
  };
}

if (RECORD) {
  Deno.test("record the legacy golden file (UPDATE_GOLDEN=1)", async () => {
    const golden: Record<string, Recorded> = {};
    for (const c of CASES) golden[c.name] = await record(c, ENVS.production);
    await Deno.mkdir(new URL("./testdata/", import.meta.url), { recursive: true });
    await Deno.writeTextFile(GOLDEN_URL, JSON.stringify(golden, null, 2) + "\n");
  });
} else {
  const golden = JSON.parse(await Deno.readTextFile(GOLDEN_URL)) as Record<string, Recorded>;

  Deno.test("the golden file covers every case, and only those", () => {
    assertEquals(Object.keys(golden).sort(), CASES.map((c) => c.name).sort());
  });

  for (const c of CASES) {
    for (const envName of c.under ?? Object.keys(ENVS)) {
      Deno.test(`legacy unchanged [${envName}]: ${c.name}`, async () => {
        assertEquals(await record(c, ENVS[envName]), golden[c.name]);
      });
    }
  }
}

// ── The two normalised fields, pinned on their own ─────────────────────────

Deno.test("legacy initialize still mints a session id that names its own client", async () => {
  for (const env of Object.values(ENVS)) {
    const outcome = await run(
      world(),
      rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "claude-code", version: "2" } }),
      env,
    );
    const id = outcome.headers["mcp-session-id"];
    assertEquals(await sessionClientName(id, KEY_ID, SERVICE_ROLE_KEY), "claude-code");
  }
});

Deno.test("CORS allows the 2026-07-28 request headers on both paths, whatever the flag says", async () => {
  for (const env of Object.values(ENVS)) {
    const bare = await run(world(), rpc("ping", undefined, { httpMethod: "OPTIONS" }), env);
    assertEquals(
      bare.headers["access-control-allow-headers"],
      "authorization, content-type, x-request-id, user-agent, " +
        "mcp-protocol-version, mcp-session-id, last-event-id, mcp-method, mcp-name",
    );
    const web = await run(
      world(),
      rpc("ping", undefined, { httpMethod: "OPTIONS", url: "http://edge.example.test/mcp-server/web" }),
      env,
    );
    assertEquals(
      web.headers["access-control-allow-headers"],
      "Authorization, Content-Type, MCP-Protocol-Version, Accept, Mcp-Session-Id, Mcp-Method, Mcp-Name, Last-Event-ID",
    );
    // A plain answer carries the same set as the preflight.
    const answered = await run(world(), rpc("ping"), env);
    assertEquals(answered.headers["access-control-allow-headers"], bare.headers["access-control-allow-headers"]);
  }
});
