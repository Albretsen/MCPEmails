// Table-driven tests for modern-protocol.ts (MCP 2026-07-28), the pure rules.
// The same rules end to end through handleRequest: modern-protocol-http.test.ts.

import { assertEquals } from "jsr:@std/assert@1";
import {
  CACHE_HINTS,
  decideEra,
  decodeHeaderValue,
  deliveryClientName,
  headerMismatch,
  isLegacyStdioBridge,
  MODERN_METHODS,
  modernAllowedFor,
  modernDiscoverResult,
  type ModernRequest,
  parseModernFlag,
  shapeModernResponse,
  subscriptionsListenMessages,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "./modern-protocol.ts";
import { KNOWN_PROTOCOL_VERSIONS, PROTOCOL_VERSIONS_NEWEST_FIRST } from "./protocol-version-header.ts";
import { DISCOVER_SUPPORTED_VERSIONS } from "./files-extension.ts";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "claude-code", version: "2.0.0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};
const SERVER = { name: "mcpemails", version: "9.9.9" };

function headers(values: Record<string, string>): (name: string) => string | null {
  const h = new Headers(values);
  return (name) => h.get(name);
}

// ── Flag ──────────────────────────────────────────────────────────────────

Deno.test("MCP_MODERN parsing", () => {
  const cases: Array<[string | undefined, unknown]> = [
    [undefined, { mode: "off" }],
    ["", { mode: "off" }],
    ["   ", { mode: "off" }],
    ["off", { mode: "off" }],
    ["OFF", { mode: "off" }],
    [",", { mode: "off" }],
    [" , ,", { mode: "off" }],
    ["all", { mode: "all" }],
    [" ALL ", { mode: "all" }],
    ["claude", { mode: "clients", clients: ["claude"] }],
    ["vscode,claude", { mode: "clients", clients: ["vscode", "claude"] }],
    [" Claude , ,CURSOR ", { mode: "clients", clients: ["claude", "cursor"] }],
  ];
  for (const [raw, want] of cases) {
    const got = parseModernFlag(raw);
    const plain = got.mode === "clients" ? { mode: got.mode, clients: [...got.clients] } : got;
    assertEquals(plain, want, `MCP_MODERN=${JSON.stringify(raw)}`);
  }
});

Deno.test("which callers the flag lets speak 2026-07-28", () => {
  const cases: Array<[string | undefined, string | null, boolean]> = [
    [undefined, "claude-code/2.0", false],
    ["off", "claude-code/2.0", false],
    ["all", "claude-code/2.0", true],
    ["all", null, true],
    ["all", "anything at all", true],
    ["claude", "claude-code/2.0", true],
    ["claude", "Claude-User", true],
    ["claude", "vscode/1.99", false],
    ["vscode,claude", "vscode/1.99", true],
    ["vscode,claude", "openai-mcp/1.0", false],
    ["chatgpt", "openai-mcp/1.0", true],
    ["codex", "codex_cli_rs/0.1", true],
    ["unknown", "some-script/1.0", true],
    ["unknown", null, true],
    ["claude", null, false],
    // The stdio bridge guard wins over every flag value.
    ["all", "mcpemails-stdio-bridge/1.0.4 node/22.1.0", false],
    ["unknown", "mcpemails-stdio-bridge/1.0.4 node/22.1.0", false],
    ["all", "mcpemails-stdio-bridge/1.1.0 node/22.1.0", true],
    ["unknown", "mcpemails-stdio-bridge/1.1.0 node/22.1.0", true],
  ];
  for (const [flag, ua, want] of cases) {
    assertEquals(modernAllowedFor(parseModernFlag(flag), ua), want, `MCP_MODERN=${flag} UA=${ua}`);
  }
});

Deno.test("stdio bridge guard: below 1.1.0, or unparseable, is never modern", () => {
  const cases: Array<[string | null, boolean]> = [
    [null, false],
    ["claude-code/2.0", false],
    ["mcpemails-stdio-bridge/1.0.4 node/22.1.0", true],
    ["mcpemails-stdio-bridge/1.0.99", true],
    ["mcpemails-stdio-bridge/0.9.0", true],
    ["mcpemails-stdio-bridge/1.1.0-beta.1", true],
    ["mcpemails-stdio-bridge/", true],
    ["mcpemails-stdio-bridge/latest", true],
    ["mcpemails-stdio-bridge/1.1", true],
    ["MCPEMAILS-STDIO-BRIDGE/1.0.0", true],
    ["mcpemails-stdio-bridge/1.1.0", false],
    ["mcpemails-stdio-bridge/v1.1.0", false],
    ["mcpemails-stdio-bridge/1.1.0+build.5", false],
    ["mcpemails-stdio-bridge/1.1.1", false],
    ["mcpemails-stdio-bridge/1.2.0 node/24.0.0", false],
    ["mcpemails-stdio-bridge/2.0.0", false],
    ["mcpemails-stdio-bridge/10.0.0", false],
  ];
  for (const [ua, want] of cases) assertEquals(isLegacyStdioBridge(ua), want, `UA=${ua}`);
});

// ── Era ───────────────────────────────────────────────────────────────────

function era(
  params: unknown,
  opts: { id?: string | number | null; method?: string; flag?: string; ua?: string | null; h?: Record<string, string> } = {},
) {
  const method = opts.method ?? "tools/list";
  return decideEra({
    id: "id" in opts ? opts.id : 1,
    method,
    params,
    header: headers(opts.h ?? { "mcp-protocol-version": "2026-07-28", "mcp-method": method }),
    userAgent: opts.ua === undefined ? "claude-code/2.0" : opts.ua,
    flag: parseModernFlag(opts.flag ?? "all"),
  });
}

Deno.test("legacy: anything that does not carry a string _meta protocol version, or is not allowed", () => {
  const legacy = [
    era(undefined),
    era({}),
    era({ _meta: {} }),
    era({ _meta: null }),
    era({ _meta: "2026-07-28" }),
    era({ _meta: { "io.modelcontextprotocol/protocolVersion": 20260728 } }),
    era({ _meta: { "io.modelcontextprotocol/protocolVersion": null } }),
    era([{ _meta: META }]),
    era({ protocolVersion: "2026-07-28" }),
    // Header alone never decides.
    era({}, { h: { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" } }),
    // Notifications are always legacy (202).
    era({ _meta: META }, { id: undefined }),
    era({ _meta: META }, { id: null }),
    // Flag.
    era({ _meta: META }, { flag: "off" }),
    era({ _meta: META }, { flag: "" }),
    era({ _meta: META }, { flag: "vscode" }),
    era({ _meta: META }, { ua: "mcpemails-stdio-bridge/1.0.4 node/22" }),
    // Even malformed, a request the flag does not allow is legacy, not refused.
    era({ _meta: { "io.modelcontextprotocol/protocolVersion": "1999-01-01" } }, { flag: "off", h: {} }),
  ];
  for (const decision of legacy) assertEquals(decision, { era: "legacy" });
});

Deno.test("modern: identity comes from this request's _meta only", () => {
  assertEquals(era({ _meta: META }), {
    era: "modern",
    request: {
      protocolVersion: "2026-07-28",
      clientInfo: { name: "claude-code", version: "2.0.0" },
      clientName: "claude-code",
      clientCapabilities: {},
    },
  });
  const noInfo = era({ _meta: { ...META, "io.modelcontextprotocol/clientInfo": undefined } });
  assertEquals(noInfo.era === "modern" && noInfo.request.clientName, null);
  const badInfo = era({ _meta: { ...META, "io.modelcontextprotocol/clientInfo": "claude" } });
  assertEquals(badInfo.era === "modern" && badInfo.request.clientInfo, null);
  const blankName = era({ _meta: { ...META, "io.modelcontextprotocol/clientInfo": { name: "  " } } });
  assertEquals(blankName.era === "modern" && blankName.request.clientName, null);
  const caps = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } };
  const withCaps = era({ _meta: { ...META, "io.modelcontextprotocol/clientCapabilities": caps } });
  assertEquals(withCaps.era === "modern" && withCaps.request.clientCapabilities, caps);
});

Deno.test("refused: unsupported version is -32022 with supported and requested, before anything else", () => {
  for (const requested of ["2025-11-25", "2025-06-18", "2024-11-05", "2027-03-30", "1999-01-01", "latest", ""]) {
    // Even with no headers and no capabilities: the version is checked first.
    const decision = era({ _meta: { "io.modelcontextprotocol/protocolVersion": requested } }, { id: "x", h: {} });
    assertEquals(decision, {
      era: "refused",
      status: 400,
      reason: "unsupported_version",
      body: {
        jsonrpc: "2.0",
        id: "x",
        error: {
          code: -32022,
          message: "Unsupported protocol version",
          data: {
            supported: ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"],
            requested,
          },
        },
      },
    }, requested);
  }
});

Deno.test("refused: missing or malformed clientCapabilities is -32602", () => {
  for (const caps of [undefined, null, [], "x", 1, true]) {
    const decision = era({ _meta: { ...META, "io.modelcontextprotocol/clientCapabilities": caps } });
    assertEquals(decision.era, "refused", String(caps));
    if (decision.era !== "refused") continue;
    assertEquals(decision.status, 400);
    assertEquals(decision.reason, "missing_meta");
    assertEquals(decision.body.error.code, -32602);
    assertEquals(decision.body.error.data, { missing: ["io.modelcontextprotocol/clientCapabilities"] });
  }
});

// ── Headers ───────────────────────────────────────────────────────────────

Deno.test("header validation table (-32020)", () => {
  type Row = [string, string, unknown, Record<string, string>, string | null];
  const ok = null;
  const rows: Row[] = [
    ["all present", "tools/list", {}, { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list" }, ok],
    ["names are case-insensitive", "tools/list", {}, { "mcp-PROTOCOL-version": "2026-07-28", "MCP-METHOD": "tools/list" }, ok],
    ["version header missing", "tools/list", {}, { "Mcp-Method": "tools/list" }, "Header mismatch: required header MCP-Protocol-Version is missing"],
    [
      "version header differs",
      "tools/list",
      {},
      { "MCP-Protocol-Version": "2025-11-25", "Mcp-Method": "tools/list" },
      "Header mismatch: MCP-Protocol-Version header value '2025-11-25' does not match body value '2026-07-28'",
    ],
    ["method header missing", "tools/list", {}, { "MCP-Protocol-Version": "2026-07-28" }, "Header mismatch: required header Mcp-Method is missing"],
    [
      "method values are case-sensitive",
      "tools/list",
      {},
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "Tools/List" },
      "Header mismatch: Mcp-Method header value 'Tools/List' does not match body value 'tools/list'",
    ],
    [
      "method differs",
      "tools/call",
      { name: "inbox_list" },
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list", "Mcp-Name": "inbox_list" },
      "Header mismatch: Mcp-Method header value 'tools/list' does not match body value 'tools/call'",
    ],
    [
      "tools/call needs Mcp-Name",
      "tools/call",
      { name: "inbox_list" },
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call" },
      "Header mismatch: required header Mcp-Name is missing",
    ],
    ["tools/call with Mcp-Name", "tools/call", { name: "inbox_list" }, {
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "tools/call",
      "Mcp-Name": "inbox_list",
    }, ok],
    [
      "tools/call name differs",
      "tools/call",
      { name: "email_delete" },
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "inbox_list" },
      "Header mismatch: Mcp-Name header value 'inbox_list' does not match body value 'email_delete'",
    ],
    [
      "tools/call name is case-sensitive",
      "tools/call",
      { name: "inbox_list" },
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "INBOX_LIST" },
      "Header mismatch: Mcp-Name header value 'INBOX_LIST' does not match body value 'inbox_list'",
    ],
    [
      "tools/call body has no name",
      "tools/call",
      {},
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "inbox_list" },
      "Header mismatch: Mcp-Name header is present but params.name is not a string",
    ],
    ["Base64 sentinel is decoded before comparing", "tools/call", { name: "inbox_list" }, {
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "tools/call",
      "Mcp-Name": `=?base64?${btoa("inbox_list")}?=`,
    }, ok],
    [
      "Base64 sentinel that is not Base64",
      "tools/call",
      { name: "inbox_list" },
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "=?base64?not base64!?=" },
      "Header mismatch: Mcp-Name header is malformed",
    ],
    ["resources/read compares params.uri", "resources/read", { uri: "ui://mcpemails/x.html" }, {
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "resources/read",
      "Mcp-Name": "ui://mcpemails/x.html",
    }, ok],
    [
      "resources/read uri differs",
      "resources/read",
      { uri: "ui://mcpemails/x.html" },
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "resources/read", "Mcp-Name": "ui://mcpemails/y.html" },
      "Header mismatch: Mcp-Name header value 'ui://mcpemails/y.html' does not match body value 'ui://mcpemails/x.html'",
    ],
    [
      "resources/read needs Mcp-Name",
      "resources/read",
      { uri: "ui://mcpemails/x.html" },
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "resources/read" },
      "Header mismatch: required header Mcp-Name is missing",
    ],
    ["prompts/get compares params.name", "prompts/get", { name: "find_and_brief" }, {
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "prompts/get",
      "Mcp-Name": "find_and_brief",
    }, ok],
    [
      "prompts/get needs Mcp-Name",
      "prompts/get",
      { name: "find_and_brief" },
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "prompts/get" },
      "Header mismatch: required header Mcp-Name is missing",
    ],
    // Mcp-Name is not required elsewhere, and an extra one is ignored.
    ["server/discover needs no Mcp-Name", "server/discover", {}, { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "server/discover" }, ok],
    ["extra Mcp-Name ignored on tools/list", "tools/list", {}, {
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "tools/list",
      "Mcp-Name": "whatever",
    }, ok],
  ];
  for (const [label, method, params, h, want] of rows) {
    assertEquals(headerMismatch(method, params, "2026-07-28", headers(h)), want, label);
  }
});

Deno.test("non-ASCII Mcp-Name: plain is malformed, the sentinel form matches", () => {
  const name = "Hello, 世界";
  const encoded = `=?base64?${btoa(String.fromCharCode(...new TextEncoder().encode(name)))}?=`;
  assertEquals(encoded, "=?base64?SGVsbG8sIOS4lueVjA==?=");
  assertEquals(
    headerMismatch("prompts/get", { name }, "2026-07-28", (n) =>
      ({ "mcp-protocol-version": "2026-07-28", "mcp-method": "prompts/get", "mcp-name": encoded } as Record<string, string>)[n] ?? null),
    null,
  );
  // A raw value outside visible ASCII (possible on a lookup that is not a Headers object).
  assertEquals(
    headerMismatch("prompts/get", { name }, "2026-07-28", (n) =>
      ({ "mcp-protocol-version": "2026-07-28", "mcp-method": "prompts/get", "mcp-name": name } as Record<string, string>)[n] ?? null),
    "Header mismatch: Mcp-Name header is malformed",
  );
});

Deno.test("header values: decoding table (spec Value Encoding examples)", () => {
  const rows: Array<[string, string | null]> = [
    ["us-west1", "us-west1"],
    ["=?base64?SGVsbG8sIOS4lueVjA==?=", "Hello, 世界"],
    ["=?base64?IHBhZGRlZCA=?=", " padded "],
    ["=?base64?bGluZTEKbGluZTI=?=", "line1\nline2"],
    ["=?base64?PT9iYXNlNjQ/bGl0ZXJhbD89?=", "=?base64?literal?="],
    ["=?base64??=", ""],
    ["=?base64?***?=", null],
    ["=?base64?SGVsbG8?=", null],
    // Base64 of invalid UTF-8.
    [`=?base64?${btoa("\xff\xfe")}?=`, null],
    // Markers are case-sensitive: an upper-case prefix is a plain value.
    ["=?BASE64?SGk=?=", "=?BASE64?SGk=?="],
    ["tab\tinside", "tab\tinside"],
    ["café", null],
    ["line\nbreak", null],
  ];
  for (const [raw, want] of rows) assertEquals(decodeHeaderValue(raw), want, raw);
});

Deno.test("refusal order: version, then _meta fields, then headers", () => {
  // Bad headers AND missing capabilities: -32602 wins over -32020.
  const both = era({ _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } }, { h: {} });
  assertEquals(both.era === "refused" && both.body.error.code, -32602);
  // Only the headers wrong: -32020.
  const headersOnly = era({ _meta: META }, { h: { "mcp-protocol-version": "2026-07-28" } });
  assertEquals(headersOnly.era === "refused" && [headersOnly.status, headersOnly.reason, headersOnly.body.error.code], [
    400,
    "header_mismatch",
    -32020,
  ]);
  assertEquals(headersOnly.era === "refused" && headersOnly.body.id, 1);
});

// ── Results ───────────────────────────────────────────────────────────────

Deno.test("result shaping per method: resultType, serverInfo, cache hints", () => {
  const rows: Array<[string, unknown]> = [
    ["server/discover", { ttlMs: 3_600_000, cacheScope: "private" }],
    ["tools/list", { ttlMs: 300_000, cacheScope: "private" }],
    ["prompts/list", { ttlMs: 300_000, cacheScope: "private" }],
    ["resources/list", { ttlMs: 300_000, cacheScope: "private" }],
    ["resources/templates/list", { ttlMs: 3_600_000, cacheScope: "public" }],
    ["resources/read", { ttlMs: 3_600_000, cacheScope: "public" }],
    ["skills/list", { ttlMs: 300_000, cacheScope: "private" }],
    ["skills/get", { ttlMs: 300_000, cacheScope: "private" }],
    ["tools/call", null],
    ["prompts/get", null],
  ];
  for (const [method, hint] of rows) {
    const { body, status } = shapeModernResponse(method, { jsonrpc: "2.0", id: 7, result: { x: 1 } }, SERVER);
    assertEquals(status, 200, method);
    assertEquals(body, {
      jsonrpc: "2.0",
      id: 7,
      result: {
        resultType: "complete",
        x: 1,
        _meta: { "io.modelcontextprotocol/serverInfo": SERVER },
        ...(hint ?? {}),
      },
    }, method);
  }
  assertEquals(Object.keys(CACHE_HINTS).sort(), rows.filter(([, h]) => h).map(([m]) => m).sort());
});

Deno.test("result shaping keeps existing _meta, an extension's resultType, and the input untouched", () => {
  const input = {
    jsonrpc: "2.0" as const,
    id: 1,
    result: { content: [], isError: true, _meta: { "com.mcpemails/x": { a: 1 } } },
  };
  const before = structuredClone(input);
  const { body } = shapeModernResponse("tools/call", input, SERVER);
  assertEquals(input, before);
  assertEquals((body.result as Record<string, unknown>)._meta, {
    "com.mcpemails/x": { a: 1 },
    "io.modelcontextprotocol/serverInfo": SERVER,
  });
  const upload = shapeModernResponse("tools/call", {
    jsonrpc: "2.0",
    id: 1,
    result: { resultType: "upload_required", uploads: [], requestState: "s" },
  }, SERVER).body.result as Record<string, unknown>;
  assertEquals(upload.resultType, "upload_required");
  // A non-complete result on a cacheable method carries no cache hints.
  const interim = shapeModernResponse("tools/list", { jsonrpc: "2.0", id: 1, result: { resultType: "input_required" } }, SERVER)
    .body.result as Record<string, unknown>;
  assertEquals("ttlMs" in interim || "cacheScope" in interim, false);
});

Deno.test("error shaping: -32002 becomes -32602; statuses", () => {
  const rows: Array<[number, number, number]> = [
    [-32002, -32602, 200],
    [-32601, -32601, 404],
    [-32021, -32021, 400],
    [-32602, -32602, 200],
    [-32004, -32004, 200],
    [-32603, -32603, 200],
  ];
  for (const [code, wantCode, wantStatus] of rows) {
    const { body, status } = shapeModernResponse("resources/read", {
      jsonrpc: "2.0",
      id: 3,
      error: { code, message: "m", data: { uri: "u" } },
    }, SERVER);
    assertEquals([body.error, status], [{ code: wantCode, message: "m", data: { uri: "u" } }, wantStatus], String(code));
    assertEquals("result" in body, false);
  }
});

Deno.test("server/discover result", () => {
  const base = { serverInfo: SERVER, instructions: "Use the tools.", resources: { subscribe: false, listChanged: false } };
  assertEquals(modernDiscoverResult({ ...base, filesExtension: null }), {
    resultType: "complete",
    supportedVersions: ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"],
    capabilities: {
      tools: { listChanged: false },
      prompts: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
      extensions: { "io.modelcontextprotocol/ui": {} },
    },
    instructions: "Use the tools.",
    _meta: { "io.modelcontextprotocol/serverInfo": SERVER },
    ttlMs: 3_600_000,
    cacheScope: "private",
  });
  const withFiles = modernDiscoverResult({ ...base, filesExtension: { id: "io.modelcontextprotocol/files", settings: { upload: {} } } });
  assertEquals((withFiles.capabilities as { extensions: unknown }).extensions, {
    "io.modelcontextprotocol/ui": {},
    "io.modelcontextprotocol/files": { upload: {} },
  });
});

Deno.test("subscriptions/listen: acknowledged with an empty filter, then completed, both carrying the id", () => {
  for (const id of [1, "sub-1"]) {
    assertEquals(subscriptionsListenMessages(id, SERVER), [
      {
        jsonrpc: "2.0",
        method: "notifications/subscriptions/acknowledged",
        params: { _meta: { "io.modelcontextprotocol/subscriptionId": id }, notifications: {} },
      },
      {
        jsonrpc: "2.0",
        id,
        result: {
          resultType: "complete",
          _meta: { "io.modelcontextprotocol/subscriptionId": id, "io.modelcontextprotocol/serverInfo": SERVER },
        },
      },
    ]);
  }
});

Deno.test("modern method set: no initialize, no ping", () => {
  assertEquals(MODERN_METHODS.has("initialize"), false);
  assertEquals(MODERN_METHODS.has("ping"), false);
  assertEquals(MODERN_METHODS.has("notifications/initialized"), false);
  assertEquals(MODERN_METHODS.has("server/discover"), true);
  assertEquals(MODERN_METHODS.has("subscriptions/listen"), true);
});

Deno.test("one version list: discover, -32022, the legacy header check and the files extension agree", () => {
  assertEquals([...SUPPORTED_PROTOCOL_VERSIONS], ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]);
  assertEquals(SUPPORTED_PROTOCOL_VERSIONS, PROTOCOL_VERSIONS_NEWEST_FIRST);
  assertEquals(DISCOVER_SUPPORTED_VERSIONS, PROTOCOL_VERSIONS_NEWEST_FIRST);
  // The legacy 400 body has always listed them oldest first; unchanged.
  assertEquals([...KNOWN_PROTOCOL_VERSIONS], ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25", "2026-07-28"]);
});

// ── Identity for file delivery (client-session.ts allowlist) ──────────────

Deno.test("file delivery client: a modern request uses only its own _meta, never a session", () => {
  const modern = (clientName: string | null): ModernRequest => ({
    protocolVersion: "2026-07-28",
    clientInfo: clientName ? { name: clientName } : null,
    clientName,
    clientCapabilities: {},
  });
  const rows: Array<[ModernRequest | null, string | null, string | null | undefined, string | null]> = [
    // Modern: _meta wins, a session (even a valid one naming Claude) is ignored.
    [modern("some-script"), "some-script", "claude-code", "some-script"],
    [modern(null), null, "claude-code", null],
    [modern("openai-mcp"), "openai-mcp", null, "openai-mcp"],
    // Legacy: exactly the staging rule, _meta name first, then the session's.
    [null, "claude-code", "openai-mcp", "claude-code"],
    [null, null, "claude-code", "claude-code"],
    [null, null, undefined, null],
    [null, null, null, null],
  ];
  for (const [m, metaName, session, want] of rows) {
    assertEquals(deliveryClientName(m, metaName, session), want, JSON.stringify([m?.clientName, metaName, session]));
  }
});
