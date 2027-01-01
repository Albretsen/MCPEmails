// ---------------------------------------------------------------------------
// modern-protocol.ts - MCP revision 2026-07-28 ("modern"), served beside the
// initialize-based revisions ("legacy") on the same endpoint. Pure: no I/O,
// no Deno.env reads; index.ts passes in what it needs.
//
// THE FLAG IS THE WHOLE SAFETY STORY. `MCP_MODERN` unset or `off` (production)
// means no request is ever modern, and every answer is byte for byte what it
// was before this module existed (modern-protocol-legacy.test.ts replays a
// golden file recorded before the change). `all` makes every client modern;
// anything else is a comma separated list of `clientLabel(userAgent)` labels,
// for a client-by-client rollout. Flipping it back is the rollback: modern
// clients then get "Method not found" on server/discover and fall back to
// `initialize`, as they do today.
//
// A request is MODERN only when ALL of these hold:
//   * it has an id (a notification is always legacy: 202, as before);
//   * `params` is an object whose `_meta["io.modelcontextprotocol/protocolVersion"]`
//     is a string (the header alone never decides: a legacy client may send
//     `MCP-Protocol-Version: 2026-07-28` and expects the old shape);
//   * the flag allows this client;
//   * it is not the stdio bridge below 1.1.0, which cannot send the request
//     headers this revision requires (packages/mcpemails).
//
// Spec pages: basic/transports/streamable-http, basic/versioning, basic/index,
// server/discover, server/utilities/caching, basic/patterns/subscriptions.
//
// Accepted gaps (decided, not implemented): no Origin allow list, no
// cancellation of work on disconnect, no Tasks, no input_required results.
// ---------------------------------------------------------------------------

import { clientLabel } from "./client-label.ts";
import { PROTOCOL_VERSIONS_NEWEST_FIRST, safeHeaderValueForLog } from "./protocol-version-header.ts";

/** The one modern revision this server speaks. */
export const MODERN_PROTOCOL_VERSION = "2026-07-28";

/** Every revision this server answers, newest first (the single list lives in protocol-version-header.ts). */
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = PROTOCOL_VERSIONS_NEWEST_FIRST;

export const META_PROTOCOL_VERSION = "io.modelcontextprotocol/protocolVersion";
export const META_CLIENT_INFO = "io.modelcontextprotocol/clientInfo";
export const META_CLIENT_CAPABILITIES = "io.modelcontextprotocol/clientCapabilities";
export const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";
export const META_SUBSCRIPTION_ID = "io.modelcontextprotocol/subscriptionId";

export const UI_EXTENSION_ID = "io.modelcontextprotocol/ui";

export const RPC_METHOD_NOT_FOUND = -32601;
export const RPC_INVALID_PARAMS = -32602;
/** Legacy "resource not found"; 2026-07-28 forbids it and uses -32602. */
export const RPC_LEGACY_RESOURCE_NOT_FOUND = -32002;
export const RPC_HEADER_MISMATCH = -32020;
export const RPC_MISSING_CLIENT_CAPABILITY = -32021;
export const RPC_UNSUPPORTED_PROTOCOL_VERSION = -32022;

export const BASE64_SENTINEL_PREFIX = "=?base64?";
export const BASE64_SENTINEL_SUFFIX = "?=";

/** `X-Accel-Buffering: no` on every modern SSE stream (streamable-http, Receiving Messages). */
export const SSE_NO_BUFFERING: Readonly<Record<string, string>> = { "X-Accel-Buffering": "no" };

type Id = string | number | null;
type Rec = Record<string, unknown>;

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// ── Flag ───────────────────────────────────────────────────────────────────

export type ModernFlag =
  | { mode: "off" }
  | { mode: "all" }
  | { mode: "clients"; clients: ReadonlySet<string> };

/**
 * `MCP_MODERN`: unset, empty or `off` is off; `all` is everyone; otherwise a
 * comma separated list of client labels (case-insensitive, blanks ignored). A
 * list with no label in it is off.
 */
export function parseModernFlag(raw: string | null | undefined): ModernFlag {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "" || value === "off") return { mode: "off" };
  if (value === "all") return { mode: "all" };
  const clients = new Set(value.split(",").map((part) => part.trim()).filter((part) => part !== ""));
  return clients.size === 0 ? { mode: "off" } : { mode: "clients", clients };
}

/** The first stdio bridge release that sends MCP-Protocol-Version, Mcp-Method and Mcp-Name. */
export const BRIDGE_MIN_MODERN_VERSION: readonly [number, number, number] = [1, 1, 0];
const BRIDGE_UA = /mcpemails-stdio-bridge\/(\S*)/i;

/**
 * True for `mcpemails-stdio-bridge/<v>` with v below 1.1.0, or a version that
 * does not parse (fail closed: such a bridge stays legacy). A pre-release of
 * 1.1.0 counts as below it, as in semver.
 */
export function isLegacyStdioBridge(userAgent: string | null | undefined): boolean {
  const match = BRIDGE_UA.exec(userAgent ?? "");
  if (!match) return false;
  const parsed = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.exec(match[1]);
  if (!parsed) return true;
  const version = [Number(parsed[1]), Number(parsed[2]), Number(parsed[3])];
  for (let i = 0; i < 3; i++) {
    if (version[i] !== BRIDGE_MIN_MODERN_VERSION[i]) return version[i] < BRIDGE_MIN_MODERN_VERSION[i];
  }
  return parsed[4] !== undefined;
}

/** Whether the flag lets this caller speak 2026-07-28. */
export function modernAllowedFor(flag: ModernFlag, userAgent: string | null | undefined): boolean {
  if (flag.mode === "off") return false;
  if (isLegacyStdioBridge(userAgent)) return false;
  if (flag.mode === "all") return true;
  return flag.clients.has(clientLabel(userAgent ?? null));
}

// ── Era ──────────────────────────────────────────────────────────────────

/** `params._meta`, when params is an object and `_meta` is one. */
export function requestMeta(params: unknown): Rec | null {
  if (!isRecord(params)) return null;
  const meta = params["_meta"];
  return isRecord(meta) ? meta : null;
}

/** The protocol version a request declares in `_meta`, or null (legacy). */
export function declaredProtocolVersion(params: unknown): string | null {
  const version = requestMeta(params)?.[META_PROTOCOL_VERSION];
  return typeof version === "string" ? version : null;
}

/** What a valid modern request says about its client. Only this request's own `_meta`. */
export interface ModernRequest {
  protocolVersion: string;
  /** `_meta` clientInfo when it is an object, else null (it is optional). */
  clientInfo: { name?: unknown; version?: unknown; [key: string]: unknown } | null;
  /** clientInfo.name when it is a non-empty string. */
  clientName: string | null;
  clientCapabilities: Rec;
}

export interface JsonRpcError {
  jsonrpc: "2.0";
  id: Id;
  error: { code: number; message: string; data?: unknown };
}

export type EraDecision =
  | { era: "legacy" }
  | { era: "modern"; request: ModernRequest }
  /** Modern, but refused before anything else runs. Always HTTP 400. */
  | { era: "refused"; status: 400; body: JsonRpcError; reason: "unsupported_version" | "missing_meta" | "header_mismatch" };

export interface EraInput {
  id: Id | undefined;
  method: string;
  params: unknown;
  /** Header lookup, case-insensitive (a `Headers` object's `get`). */
  header: (name: string) => string | null;
  userAgent: string | null;
  flag: ModernFlag;
}

/** The methods whose Mcp-Name header mirrors a body field, and which field. */
export const MCP_NAME_SOURCE: Readonly<Record<string, "name" | "uri">> = {
  "tools/call": "name",
  "prompts/get": "name",
  "resources/read": "uri",
};

function errorBody(id: Id, code: number, message: string, data?: unknown): JsonRpcError {
  return { jsonrpc: "2.0", id, error: data === undefined ? { code, message } : { code, message, data } };
}

/**
 * Legacy or modern, and for modern, whether the request may proceed. The order
 * of the checks is deliberate:
 *   1. an unsupported version first (-32022): a client on a newer revision may
 *      shape the rest differently, and needs only our `supported` list to retry;
 *   2. the required `_meta` fields (-32602);
 *   3. the request headers against the body (-32020).
 */
export function decideEra(input: EraInput): EraDecision {
  if (input.id === undefined || input.id === null) return { era: "legacy" };
  const version = declaredProtocolVersion(input.params);
  if (version === null) return { era: "legacy" };
  if (!modernAllowedFor(input.flag, input.userAgent)) return { era: "legacy" };
  const id = input.id;
  const meta = requestMeta(input.params)!;

  if (version !== MODERN_PROTOCOL_VERSION) {
    return {
      era: "refused",
      status: 400,
      reason: "unsupported_version",
      body: errorBody(id, RPC_UNSUPPORTED_PROTOCOL_VERSION, "Unsupported protocol version", {
        supported: [...SUPPORTED_PROTOCOL_VERSIONS],
        requested: version,
      }),
    };
  }

  const capabilities = meta[META_CLIENT_CAPABILITIES];
  if (!isRecord(capabilities)) {
    return {
      era: "refused",
      status: 400,
      reason: "missing_meta",
      body: errorBody(id, RPC_INVALID_PARAMS, `Invalid params: _meta must include ${META_CLIENT_CAPABILITIES} as an object`, {
        missing: [META_CLIENT_CAPABILITIES],
      }),
    };
  }

  const mismatch = headerMismatch(input.method, input.params, version, input.header);
  if (mismatch !== null) {
    return { era: "refused", status: 400, reason: "header_mismatch", body: errorBody(id, RPC_HEADER_MISMATCH, mismatch) };
  }

  const info = meta[META_CLIENT_INFO];
  const clientInfo = isRecord(info) ? info : null;
  const name = clientInfo?.["name"];
  return {
    era: "modern",
    request: {
      protocolVersion: version,
      clientInfo,
      clientName: typeof name === "string" && name.trim() !== "" ? name : null,
      clientCapabilities: capabilities,
    },
  };
}

/** Visible ASCII, space and tab only (RFC 9110 field values, as the spec restricts them). */
const PLAIN_HEADER_VALUE = /^[\x20-\x7e\t]*$/;

/**
 * An `Mcp-Name` (or `Mcp-Param-*`) header value as the client meant it: the
 * Base64 sentinel decoded as UTF-8, a plain value as is. Null when the value
 * holds characters a header may not carry, or the sentinel is not valid
 * Base64 of valid UTF-8.
 */
export function decodeHeaderValue(raw: string): string | null {
  if (raw.startsWith(BASE64_SENTINEL_PREFIX) && raw.endsWith(BASE64_SENTINEL_SUFFIX) &&
    raw.length >= BASE64_SENTINEL_PREFIX.length + BASE64_SENTINEL_SUFFIX.length) {
    const encoded = raw.slice(BASE64_SENTINEL_PREFIX.length, raw.length - BASE64_SENTINEL_SUFFIX.length);
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) return null;
    try {
      const binary = atob(encoded);
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
  }
  return PLAIN_HEADER_VALUE.test(raw) ? raw : null;
}

/** Quoted for an error message: short and printable, whatever the client sent. */
function quoted(value: string): string {
  return `'${safeHeaderValueForLog(value)}'`;
}

/**
 * The HeaderMismatch message for this request, or null when every required
 * header is present, well formed and equal to the body. Header names are
 * case-insensitive (the lookup is); values are compared exactly.
 */
export function headerMismatch(
  method: string,
  params: unknown,
  version: string,
  header: (name: string) => string | null,
): string | null {
  const protocol = header("mcp-protocol-version");
  if (protocol === null) return "Header mismatch: required header MCP-Protocol-Version is missing";
  if (!PLAIN_HEADER_VALUE.test(protocol)) return "Header mismatch: MCP-Protocol-Version header contains invalid characters";
  if (protocol !== version) {
    return `Header mismatch: MCP-Protocol-Version header value ${quoted(protocol)} does not match body value ${quoted(version)}`;
  }

  const methodHeader = header("mcp-method");
  if (methodHeader === null) return "Header mismatch: required header Mcp-Method is missing";
  if (!PLAIN_HEADER_VALUE.test(methodHeader)) return "Header mismatch: Mcp-Method header contains invalid characters";
  if (methodHeader !== method) {
    return `Header mismatch: Mcp-Method header value ${quoted(methodHeader)} does not match body value ${quoted(method)}`;
  }

  const source = MCP_NAME_SOURCE[method];
  if (source === undefined) return null;
  const nameHeader = header("mcp-name");
  if (nameHeader === null) return "Header mismatch: required header Mcp-Name is missing";
  const decoded = decodeHeaderValue(nameHeader);
  if (decoded === null) return "Header mismatch: Mcp-Name header is malformed";
  const bodyValue = isRecord(params) ? params[source] : undefined;
  if (typeof bodyValue !== "string") {
    return `Header mismatch: Mcp-Name header is present but params.${source} is not a string`;
  }
  if (decoded !== bodyValue) {
    return `Header mismatch: Mcp-Name header value ${quoted(decoded)} does not match body value ${quoted(bodyValue)}`;
  }
  return null;
}

/**
 * The client a download is shaped for (client-session.ts allowlist). A modern
 * request: its own `_meta` clientInfo name, and nothing else (2026-07-28 has
 * no sessions, and a request must not rely on an earlier one). A legacy
 * request: exactly the staging rule, `_meta` name first, then the session's.
 */
export function deliveryClientName(
  modern: ModernRequest | null,
  metaName: string | null,
  sessionName: string | null | undefined,
): string | null {
  if (modern) return modern.clientName;
  return metaName ?? sessionName ?? null;
}

// ── Methods ───────────────────────────────────────────────────────────────

/** Everything a modern request may call. Anything else (initialize, ping, ...) is HTTP 404 with -32601. */
export const MODERN_METHODS: ReadonlySet<string> = new Set([
  "server/discover",
  "subscriptions/listen",
  "events/list",
  "events/subscribe",
  "events/unsubscribe",
  "tools/list",
  "tools/call",
  "resources/list",
  "resources/read",
  "resources/templates/list",
  "prompts/list",
  "prompts/get",
  // MCP Skills extension (skills.ts); answered only while it is declared.
  "skills/list",
  "skills/get",
]);

/** The modern methods a schema-only introspection container may answer. */
export const MODERN_INTROSPECTABLE_METHODS: ReadonlySet<string> = new Set([
  "server/discover",
  "subscriptions/listen",
  "tools/list",
  "resources/list",
  "resources/templates/list",
  "prompts/list",
  "skills/list",
]);

export function modernMethodNotFound(id: Id, method: string): JsonRpcError {
  return errorBody(id, RPC_METHOD_NOT_FOUND, `Method not found: ${method}`);
}

// ── Results ───────────────────────────────────────────────────────────────

export interface CacheHint {
  ttlMs: number;
  cacheScope: "public" | "private";
}

/**
 * Caching hints per method (server/utilities/caching). tools/list and
 * prompts/list vary by key, as do skill files and resource listings. Only
 * static UI files and the templates list are shared across connections.
 */
export const CACHE_HINTS: Readonly<Record<string, CacheHint>> = {
  "server/discover": { ttlMs: 3_600_000, cacheScope: "private" },
  "tools/list": { ttlMs: 300_000, cacheScope: "private" },
  "prompts/list": { ttlMs: 300_000, cacheScope: "private" },
  "resources/list": { ttlMs: 300_000, cacheScope: "private" },
  "resources/templates/list": { ttlMs: 3_600_000, cacheScope: "public" },
  "resources/read": { ttlMs: 3_600_000, cacheScope: "public" },
  // Skills and resource listings vary with the advertised operations.
  "skills/list": { ttlMs: 300_000, cacheScope: "private" },
  "skills/get": { ttlMs: 300_000, cacheScope: "private" },
};

export interface ServerInfo {
  name: string;
  version: string;
}

/**
 * A routed answer in the 2026-07-28 shape:
 *   * a result gets `resultType` ("complete" unless an extension already set
 *     its own), `_meta[serverInfo]` beside any `_meta` it had, and the caching
 *     hints when its method is cacheable and the result is complete;
 *   * -32002 (resource not found) becomes -32602, message and data kept;
 *   * -32601 is HTTP 404 and -32021 HTTP 400; every other answer keeps 200.
 * Pure: returns a new object, the input is not changed.
 */
export function shapeModernResponse<T extends { jsonrpc: "2.0"; id: Id }>(
  method: string,
  response: T,
  serverInfo: ServerInfo,
): { body: Rec; status: number } {
  const body = response as unknown as Rec;
  if (isRecord(body.error)) {
    const error = body.error as JsonRpcError["error"];
    if (error.code === RPC_LEGACY_RESOURCE_NOT_FOUND) {
      return { body: { ...body, error: { ...error, code: RPC_INVALID_PARAMS } }, status: 200 };
    }
    const status = error.code === RPC_METHOD_NOT_FOUND ? 404 : error.code === RPC_MISSING_CLIENT_CAPABILITY ? 400 : 200;
    return { body, status };
  }
  const result = isRecord(body.result) ? body.result : {};
  const resultType = typeof result.resultType === "string" ? result.resultType : "complete";
  const meta = isRecord(result._meta) ? result._meta : {};
  const skillRead = method === "resources/read" && Array.isArray(result.contents) &&
    result.contents.some((item) => isRecord(item) && typeof item.uri === "string" && item.uri.startsWith("skill://"));
  const hint = resultType === "complete" ? CACHE_HINTS[skillRead ? "skills/get" : method] : undefined;
  return {
    body: {
      ...body,
      result: {
        resultType,
        ...result,
        _meta: { ...meta, [META_SERVER_INFO]: serverInfo },
        ...(hint ? { ttlMs: hint.ttlMs, cacheScope: hint.cacheScope } : {}),
      },
    },
    status: 200,
  };
}

/**
 * The `server/discover` result. Static apart from the instructions (OpenAI
 * clients get the per-operation variant), no I/O: the TypeScript SDK does not
 * fall back to `initialize` on a timeout or a 5xx, so this must stay fast.
 * `tools.listChanged` is false: this server sends no change notifications to
 * modern clients (the `ttlMs` on tools/list does that job).
 */
export function modernDiscoverResult(input: {
  serverInfo: ServerInfo;
  instructions: string;
  resources: Rec;
  events?: boolean;
  /** The files extension's settings when its own flag is on, else null. */
  filesExtension: { id: string; settings: Rec } | null;
  /** The skills extension's settings when it is on (skills.ts), else null or absent. */
  skillsExtension?: { id: string; settings: Rec } | null;
}): Rec {
  return {
    resultType: "complete",
    supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    capabilities: {
      tools: { listChanged: false },
      prompts: { listChanged: false },
      resources: { ...input.resources },
      ...(input.events ? { events: {} } : {}),
      extensions: {
        [UI_EXTENSION_ID]: {},
        ...(input.filesExtension ? { [input.filesExtension.id]: input.filesExtension.settings } : {}),
        ...(input.skillsExtension ? { [input.skillsExtension.id]: input.skillsExtension.settings } : {}),
      },
    },
    instructions: input.instructions,
    _meta: { [META_SERVER_INFO]: input.serverInfo },
    ttlMs: CACHE_HINTS["server/discover"].ttlMs,
    cacheScope: CACHE_HINTS["server/discover"].cacheScope,
  };
}

/**
 * `subscriptions/listen`: this server has no change notifications to offer, so
 * the smallest compliant answer is to acknowledge an empty filter and end the
 * subscription gracefully at once. The two messages of that SSE stream, in
 * order; the subscription id is the request's JSON-RPC id.
 */
export function subscriptionsListenMessages(id: Id, serverInfo: ServerInfo): [Rec, Rec] {
  return [
    {
      jsonrpc: "2.0",
      method: "notifications/subscriptions/acknowledged",
      params: { _meta: { [META_SUBSCRIPTION_ID]: id }, notifications: {} },
    },
    {
      jsonrpc: "2.0",
      id,
      result: { resultType: "complete", _meta: { [META_SUBSCRIPTION_ID]: id, [META_SERVER_INFO]: serverInfo } },
    },
  ];
}
