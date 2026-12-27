// ---------------------------------------------------------------------------
// http-harness-fake.ts - the real `handleRequest` against a fake PostgREST,
// for the MCP 2026-07-28 suites (modern-protocol-legacy.test.ts and
// modern-protocol-http.test.ts). Test support only: nothing in the function
// imports it, so it is never bundled.
//
// The fake is a trimmed copy of the one in request-pipeline.test.ts: the real
// supabase-js client, the real query builders, and a `fetch` that answers the
// rows the request path reads. One fetch is one round trip, and every round
// trip is recorded by label, so a suite can pin "this request costs exactly
// these database calls" as well as its status, headers and body.
//
// Importing this module installs the fake `fetch` and imports index.ts with
// MCP_SERVER_NO_LISTEN=1 and a database URL that points at the fake. Deno runs
// each test file in its own worker, so no other suite sees either.
// ---------------------------------------------------------------------------

import { preflightAvailability } from "./tools-call-preflight.ts";

export const SUPABASE_URL = "http://postgrest.example.test";
export const WORKSPACE = "55555555-5555-4555-8555-555555555555";
export const OWNER = "66666666-6666-4666-8666-666666666666";
export const KEY_ID = "11111111-1111-4111-8111-111111111111";
export const INBOX = "77777777-7777-4777-8777-777777777777";
export const TOKEN = `mcpe_${"a".repeat(64)}`;
/** The service-role key the server signs session ids with (client-session.ts). */
export const SERVICE_ROLE_KEY = "service-role-placeholder";

export type Row = Record<string, unknown>;

export interface Call {
  label: string;
  method: string;
  target: string;
  query: URLSearchParams;
  body: unknown;
}

export interface World {
  /** null answers the key lookup with no row: unknown, revoked or expired. */
  key: Row | null;
  workspace: Row;
  allowance: Row;
  inboxes: Row[];
  proFeatures?: Row;
  agentContext?: Row[];
  invoiceCounts?: Row | null;
  /** The client name `mcp_client_capabilities` holds for the key (an earlier initialize). */
  storedClientName: string | null;
  /** Cheap-method buckets (`min`, `hr`) whose rate_limit_check answers false. */
  bucketsOver: string[];
  /** Rows the plan quota's workspace-wide activity_log count answers (the per-key count stays 0). */
  workspaceActivityCount?: number;
  /** reserve_action_usage refuses: the allowance is used up. */
  capReached?: boolean;
  calls: Call[];
  inserted: Record<string, unknown[]>;
}

export const ALL_SCOPES = [
  "read:email", "send:email", "delete:email", "schedule:email",
  "manage:drafts", "manage:folders", "manage:contacts", "manage:automations",
];

export function dashboardKey(overrides: Row = {}): Row {
  return {
    id: KEY_ID,
    workspace_id: WORKSPACE,
    created_by: OWNER,
    name: "Harness test key",
    key_prefix: "mcpe_aaa",
    scopes: ALL_SCOPES,
    inbox_ids: null,
    expires_at: null,
    last_used_at: "2026-09-01T00:00:00.000Z",
    deleted_at: null,
    created_at: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

export function world(overrides: Partial<World> = {}): World {
  return {
    key: dashboardKey(),
    workspace: {
      id: WORKSPACE,
      plan: "personal",
      grandfathered: false,
      owner_id: OWNER,
      analytics_first_tool_used_at: "2026-09-02T00:00:00.000Z",
      onboarding_value_activated_at: "2026-09-02T00:05:00.000Z",
    },
    allowance: {
      plan: "personal",
      owner_id: OWNER,
      exempt: true,
      exempt_reason: "early_member",
      cap: null,
      period_start: "2026-10-01T00:00:00.000Z",
      period_end: "2026-11-01T00:00:00.000Z",
      grace_ends_at: null,
      in_grace: false,
      used: 11,
      remaining: null,
    },
    inboxes: [{
      id: INBOX,
      workspace_id: WORKSPACE,
      provider: "imap",
      service: "generic",
      email_address: "someone@example.com",
      display_name: "Someone",
      status: "active",
      deleted_at: null,
      signature_html: null,
      signature_text: "Regards",
      signature_enabled: true,
      signature_reply_mode: "always",
      signature_source: null,
      signature_updated_at: null,
      send_approval_required: false,
    }],
    storedClientName: null,
    bucketsOver: [],
    calls: [],
    inserted: {},
    ...overrides,
  };
}

let current: World = world();

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}

function eqValue(query: URLSearchParams, column: string): string | null {
  const raw = query.get(column);
  return raw?.startsWith("eq.") ? raw.slice(3) : null;
}

function labelOf(method: string, target: string): string {
  return target.startsWith("rpc/") ? `RPC ${target.slice(4)}` : `${method} ${target}`;
}

function answer(w: World, call: Call, wantsObject: boolean): Response {
  const { method, target, query } = call;
  const body = (call.body ?? {}) as Row;
  const one = (row: Row | null) => {
    if (!wantsObject) return json(row ? [row] : []);
    return row
      ? json(row)
      : json({ code: "PGRST116", details: "The result contains 0 rows", hint: null, message: "no rows" }, 406);
  };
  if (target === "api_keys" && method === "GET") {
    return one(w.key ? { ...w.key, key_hash: eqValue(query, "key_hash") } : null);
  }
  if (target === "activity_log" && (method === "HEAD" || method === "GET")) {
    const count = eqValue(query, "workspace_id") !== null && !query.has("api_key_id") ? w.workspaceActivityCount ?? 0 : 0;
    return new Response(null, { status: 200, headers: { "content-range": `*/${count}` } });
  }
  if (target === "rpc/reserve_action_usage" && w.capReached) {
    return json({ allowed: false, reservation_id: null, used_actions: Number(body.p_cap ?? 0) });
  }
  // A checkout link (checkout-link.ts): a fixed row, so the link is the same on every run.
  if (target === "rpc/checkout_link_issue") {
    return json([{ id: "88888888-8888-4888-8888-888888888888", expires_at: "2099-01-01T00:30:00.000Z", reused: false }]);
  }
  if (target === "workspaces" && method === "GET") return one(w.workspace);
  // The card-build compare-and-swap (card-build-notify.ts) asks for the rows it moved.
  if (target === "api_keys" && method === "PATCH") return json(w.key ? [{ id: w.key.id }] : []);
  if (target === "mcp_client_capabilities" && method === "GET") {
    return one(w.storedClientName === null ? null : { client_name: w.storedClientName });
  }
  if (target === "rpc/credential_inbox_scope_for_key") {
    return json(w.key ? { restricted: false, inbox_ids: w.key.inbox_ids ?? null, key_id: w.key.id, directory_grant: w.key.directory_grant } : null);
  }
  if (target === "rpc/mcp_tools_call_gate") {
    if (!w.key) return json({ key: null });
    return json({
      key: { ...w.key, key_hash: body.p_key_hash },
      key_counts: ((body.p_key_window_starts as string[] | undefined) ?? []).map(() => 0),
      workspace: { ...w.workspace, card_diagnostics: false },
      entitlement: null,
      workspace_count: 0,
      allowance: body.p_include_allowance ? { ...w.allowance, used: null, remaining: null } : null,
      reservation: null,
      last_used_stamped: false,
    });
  }
  if (target === "rpc/workspace_pro_features" && w.proFeatures) return json([w.proFeatures]);
  if (target === "rpc/agent_inbox_context") return json(w.agentContext ?? []);
  if (target === "rpc/personal_inbox_memory") return json({ inbox_id: body.p_inbox, shortcuts: [] });
  if (target === "rpc/invoice_status") return json(w.invoiceCounts ?? null);
  if (target === "rpc/workspace_action_allowance") return one(w.allowance);
  if (target === "rpc/rate_limit_check") {
    const bucket = String(body.p_key ?? "").split(":")[2];
    return json(!w.bucketsOver.includes(bucket));
  }
  if (target === "inboxes" && method === "GET") {
    const id = eqValue(query, "id");
    const allowed = query.get("id")?.match(/^in\.\((.*)\)$/)?.[1].split(",");
    const rows = w.inboxes.filter(row => (!id || row.id === id) && (!allowed || allowed.includes(String(row.id))));
    return wantsObject ? one(rows[0] ?? null) : json(rows);
  }
  if (target.startsWith("rpc/")) return new Response(null, { status: 204 });
  if (method === "POST") {
    (w.inserted[target] ??= []).push(call.body);
    return new Response(null, { status: 201 });
  }
  if (method === "GET") return wantsObject ? one(null) : json([]);
  return new Response(null, { status: 204 });
}

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const w = current;
  const url = new URL(input instanceof Request ? input.url : String(input));
  const prefix = `${SUPABASE_URL}/rest/v1/`;
  if (!url.href.startsWith(prefix)) {
    return Promise.reject(new Error(`http-harness-fake: unexpected network call to ${url.origin}`));
  }
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const target = url.pathname.slice("/rest/v1/".length);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  let body: unknown = null;
  if (typeof init?.body === "string") {
    try {
      body = JSON.parse(init.body);
    } catch {
      body = init.body;
    }
  }
  const call: Call = { label: labelOf(method, target), method, target, query: url.searchParams, body };
  w.calls.push(call);
  // Never in the same turn: no network answers inside the microtask that asked.
  return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() =>
    answer(w, call, (headers.get("accept") ?? "").includes("vnd.pgrst.object"))
  );
}

globalThis.fetch = fakeFetch as typeof fetch;

const ENV_FOR_IMPORT: Record<string, string | null> = {
  MCP_INTROSPECTION_ONLY: null,
  MCP_SERVER_NO_LISTEN: "1",
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY,
};
const envBefore = Object.fromEntries(Object.keys(ENV_FOR_IMPORT).map((name) => [name, Deno.env.get(name) ?? null]));
export function applyEnv(values: Record<string, string | null | undefined>): Record<string, string | null> {
  const before: Record<string, string | null> = {};
  for (const [name, value] of Object.entries(values)) {
    before[name] = Deno.env.get(name) ?? null;
    if (value === null || value === undefined) Deno.env.delete(name);
    else Deno.env.set(name, value);
  }
  return before;
}
applyEnv(ENV_FOR_IMPORT);
const indexModule = await import("./index.ts");
applyEnv(envBefore);

export const handleRequest: (req: Request) => Promise<Response> = indexModule.handleRequest;
export const SERVER_INSTRUCTIONS: string = indexModule.SERVER_INSTRUCTIONS;
export const PER_OPERATION_SERVER_INSTRUCTIONS: string = indexModule.PER_OPERATION_SERVER_INSTRUCTIONS;

export interface Outcome {
  status: number;
  headers: Record<string, string>;
  text: string;
  // deno-lint-ignore no-explicit-any
  body: any;
  labels: string[];
  calls: Call[];
  logs: Array<{ level: string; args: unknown[] }>;
  w: World;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Drive one request to completion, with `env` applied only while it runs. */
export async function run(
  w: World,
  request: Request,
  env: Record<string, string | null | undefined> = {},
): Promise<Outcome> {
  current = w;
  preflightAvailability.missingUntil = 0;
  const original = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const logs: Outcome["logs"] = [];
  for (const level of ["log", "info", "warn", "error"] as const) {
    console[level] = (...args: unknown[]) => void logs.push({ level, args });
  }
  const before = applyEnv(env);
  try {
    const response = await handleRequest(request);
    const text = await response.text();
    // Fire-and-forget writes (last_used_at, card_listed) land with their request.
    await sleep(10);
    const headers: Record<string, string> = {};
    for (const [name, value] of response.headers) headers[name.toLowerCase()] = value;
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: response.status, headers, text, body, labels: w.calls.map((c) => c.label), calls: w.calls, logs, w };
  } finally {
    applyEnv(before);
    Object.assign(console, original);
  }
}

export const EDGE_URL = "http://edge.example.test/mcp-server";

export interface RpcOptions {
  id?: string | number | null;
  token?: string | null;
  headers?: Record<string, string>;
  url?: string;
  /** Raw body text instead of the JSON-RPC envelope. */
  rawBody?: string;
  httpMethod?: string;
}

export function rpc(method: string, params?: Row, opts: RpcOptions = {}): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "user-agent": "harness-test/1.0",
    ...(opts.token === null ? {} : { authorization: `Bearer ${opts.token ?? TOKEN}` }),
    ...(opts.headers ?? {}),
  };
  const id = opts.id === undefined ? 1 : opts.id;
  const envelope: Row = { jsonrpc: "2.0", method, ...(id === null ? {} : { id }), ...(params ? { params } : {}) };
  const httpMethod = opts.httpMethod ?? "POST";
  return new Request(opts.url ?? EDGE_URL, {
    method: httpMethod,
    headers,
    ...(httpMethod === "GET" || httpMethod === "HEAD" ? {} : { body: opts.rawBody ?? JSON.stringify(envelope) }),
  });
}
