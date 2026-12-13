// ---------------------------------------------------------------------------
// Shared helpers for the MCP conformance suite: the HTTP/JSON-RPC client, the
// read-only guard, the snapshot normaliser and diff, and the check recorder.
//
// Nothing here can send, move or delete mail: every tools/call goes through
// assertReadOnlyCall(), and the target is refused unless it is the staging
// project (or a local address).
// ---------------------------------------------------------------------------

import { createHash } from 'node:crypto';

import { STAGING_SUPABASE_REF } from '../staging-lib.mjs';

export const DEFAULT_URL = 'https://staging.mcpemails.com/api/mcp';
export const MODERN_VERSION = '2026-07-28';
export const LEGACY_VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
export const SUPPORTED_VERSIONS = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
// Must not contain any needle of client-label.ts, so the label is "unknown".
export const DEFAULT_USER_AGENT = 'mcpemails-conformance/1.0';

export const META_VERSION = 'io.modelcontextprotocol/protocolVersion';
export const META_CLIENT_INFO = 'io.modelcontextprotocol/clientInfo';
export const META_CLIENT_CAPS = 'io.modelcontextprotocol/clientCapabilities';
export const META_SERVER_INFO = 'io.modelcontextprotocol/serverInfo';
export const META_SUBSCRIPTION_ID = 'io.modelcontextprotocol/subscriptionId';

/** Request headers the new code must allow in CORS preflights, flag or no flag. */
export const NEW_CORS_HEADERS = ['mcp-method', 'mcp-name', 'mcp-session-id', 'last-event-id', 'mcp-protocol-version'];

// ── Safety ──────────────────────────────────────────────────────────────────

const isLocal = (url) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);

/** Refuses any target that is not backed by the staging Supabase project. */
export async function assertStagingTarget(url) {
  if (isLocal(url)) return;
  const response = await fetch(url, { method: 'OPTIONS' });
  const ref = response.headers.get('sb-project-ref');
  if (ref !== STAGING_SUPABASE_REF) {
    throw new Error(`Refusing: ${url} is not served by the staging project (sb-project-ref=${ref ?? 'none'}).`);
  }
}

const READ_ONLY_TOOLS = {
  inbox_list: () => true,
  folder_list: () => true,
  email_read: (args) => ['list', 'search'].includes(args?.action),
  draft_list: () => true,
  conformance_no_such_tool: () => true,
};

export function assertReadOnlyCall(params) {
  const allowed = Object.hasOwn(READ_ONLY_TOOLS, params?.name) && READ_ONLY_TOOLS[params.name](params.arguments);
  if (!allowed) throw new Error(`Refusing: tools/call "${params?.name}" is not on the read-only allowlist.`);
}

// ── HTTP ────────────────────────────────────────────────────────────────────

export function parseSse(text) {
  const messages = [];
  for (const event of text.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (data) messages.push(JSON.parse(data));
  }
  return messages;
}

let nextId = 1;

/**
 * One HTTP exchange with the MCP endpoint.
 *
 * `headers` entries set to null remove a default. `body` (a raw string) wins
 * over method/params.
 */
export async function send(config, options = {}) {
  const {
    method,
    params,
    key = config.key,
    id = nextId++,
    notification = false,
    headers = {},
    body,
    httpMethod = 'POST',
    expect429 = false,
  } = options;

  if (method === 'tools/call') assertReadOnlyCall(params);

  const merged = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'user-agent': config.userAgent,
    ...(key ? { authorization: `Bearer ${key}` } : {}),
  };
  for (const [name, value] of Object.entries(headers)) {
    if (value === null || value === undefined) delete merged[name.toLowerCase()];
    else merged[name.toLowerCase()] = value;
  }

  let payload;
  if (httpMethod === 'POST') {
    payload = body ?? JSON.stringify({
      jsonrpc: '2.0',
      ...(notification ? {} : { id }),
      method,
      ...(params === undefined ? {} : { params }),
    });
  }

  const startedAt = Date.now();
  const response = await fetch(config.url, {
    method: httpMethod,
    headers: merged,
    body: payload,
    signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
  });
  const text = await response.text();
  const ms = Date.now() - startedAt;
  const contentType = response.headers.get('content-type') ?? '';

  let json = null;
  let events = null;
  if (contentType.includes('text/event-stream')) {
    events = parseSse(text);
    json = events.find((m) => m.id !== undefined) ?? null;
  } else if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (response.status === 429 && !expect429) {
    throw new Error(`Rate limited (429) on ${method ?? httpMethod}. Wait a minute and run again with a fresh key.`);
  }
  return { id, status: response.status, headers: response.headers, contentType, text, json, events, ms };
}

// ── Modern requests ─────────────────────────────────────────────────────────

export function encodeHeaderValue(value) {
  const safe = /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(value) &&
    !(value.startsWith('=?base64?') && value.endsWith('?='));
  return safe ? value : `=?base64?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

export const sentinel = (value) => `=?base64?${Buffer.from(value, 'utf8').toString('base64')}?=`;

export function modernMeta(config, { version = MODERN_VERSION, clientName, capabilities = {} } = {}) {
  return {
    [META_VERSION]: version,
    [META_CLIENT_INFO]: { name: clientName ?? 'mcpemails-conformance', version: '1.0.0' },
    [META_CLIENT_CAPS]: capabilities,
  };
}

/** A fully conforming 2026-07-28 request. `headers` overrides (null removes). */
export function sendModern(config, method, params = {}, options = {}) {
  const meta = options.meta ?? modernMeta(config, options);
  const name = params.name ?? params.uri;
  const needsName = ['tools/call', 'resources/read', 'prompts/get'].includes(method);
  return send(config, {
    ...options,
    method,
    params: { ...params, _meta: meta },
    headers: {
      'mcp-protocol-version': meta[META_VERSION],
      'mcp-method': method,
      ...(needsName && typeof name === 'string' ? { 'mcp-name': encodeHeaderValue(name) } : {}),
      ...(options.headers ?? {}),
    },
  });
}

// ── Assertions and results ──────────────────────────────────────────────────

export function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function assertEqual(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
}

export function assertError(res, status, code) {
  assert(res.json?.error, `expected a JSON-RPC error ${code}, got HTTP ${res.status} ${res.text.slice(0, 200)}`);
  assertEqual([res.status, res.json.error.code], [status, code], 'HTTP status and error code');
}

export function createReporter() {
  const results = [];
  return {
    results,
    async check(name, fn) {
      try {
        const note = await fn();
        results.push({ name, ok: true });
        console.log(`  ok    ${name}${typeof note === 'string' ? `  (${note})` : ''}`);
      } catch (error) {
        results.push({ name, ok: false, message: error.message });
        console.log(`  FAIL  ${name}\n          ${redact(error.message).slice(0, 600)}`);
      }
    },
    skip(name, why) {
      results.push({ name, ok: true, skipped: true });
      console.log(`  skip  ${name}  (${why})`);
    },
    section(title) {
      console.log(`\n${title}`);
    },
  };
}

// ── Normalisation ───────────────────────────────────────────────────────────

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const DATETIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?/g;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(\.[A-Z0-9-]+)+/gi;
const API_KEY = /mcpe_[0-9a-f]{16,}/gi;
const SESSION_ID = /s1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;

export function redact(text) {
  return String(text)
    .replace(API_KEY, '<api-key>')
    .replace(SESSION_ID, '<session>')
    .replace(UUID, '<uuid>')
    .replace(DATETIME, '<datetime>')
    .replace(EMAIL, '<email>');
}

const sortKeys = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));

export function clean(value) {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') {
    return sortKeys(Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)])));
  }
  return value;
}

/** Types and key names only, never values: safe for anything holding mail. */
export function shape(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.length ? [value.map(shape).reduce(mergeShape)] : [];
  if (typeof value === 'object') {
    return sortKeys(Object.fromEntries(Object.entries(value).map(([k, v]) => [redact(k), shape(v)])));
  }
  return typeof value;
}

function mergeShape(a, b) {
  if (a === 'null') return b;
  if (b === 'null') return a;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (!a.length) return b;
    if (!b.length) return a;
    return [mergeShape(a[0], b[0])];
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return sortKeys(Object.fromEntries([...keys].map((k) => [k, mergeShape(a[k] ?? 'null', b[k] ?? 'null')])));
  }
  const left = typeof a === 'string' ? a : JSON.stringify(a);
  const right = typeof b === 'string' ? b : JSON.stringify(b);
  return [...new Set([...left.split('|'), ...right.split('|')])].sort().join('|');
}

/** A tools/call result reduced to structure. Error texts are kept (redacted). */
export function toolResultShape(result) {
  if (!result) return result;
  const out = {};
  for (const [name, value] of Object.entries(result)) {
    if (name === 'content') {
      out.content = value.map((block) => {
        if (block.type !== 'text') return shape(block);
        if (result.isError) return { type: 'text', text: redact(block.text) };
        let parsed;
        try {
          parsed = shape(JSON.parse(block.text));
        } catch {
          parsed = '<text>';
        }
        const { type, text, ...rest } = block;
        return { type, text: parsed, ...clean(rest) };
      });
    } else if (name === 'structuredContent') out[name] = shape(value);
    else out[name] = clean(value);
  }
  return sortKeys(out);
}

function normaliseMessage(message, method) {
  if (!message || typeof message !== 'object') return message;
  const out = { ...message };
  if (out.id !== undefined && out.id !== null) out.id = '<id>';
  const result = out.result;
  if (method === 'tools/call' && result) out.result = toolResultShape(result);
  else if (method === 'resources/read' && result?.contents) {
    out.result = clean({
      ...result,
      contents: result.contents.map((c) =>
        typeof c.text === 'string'
          ? { ...c, text: `<sha256:${createHash('sha256').update(c.text).digest('hex').slice(0, 16)} length:${c.text.length}>` }
          : c,
      ),
    });
  }
  return out.result === result ? clean(out) : { ...clean({ ...out, result: undefined }), result: out.result };
}

// Added by the platform (Vercel, Cloudflare, Supabase), not by our code.
const VOLATILE_HEADERS =
  /^(date|age|server|via|connection|keep-alive|transfer-encoding|content-length|content-encoding|set-cookie|etag|alt-svc|nel|report-to|strict-transport-security|server-timing|priority|vary|x-request-id|sb-.*|cf-.*|x-vercel-.*|x-deno-.*|x-sb-.*|x-served-by|x-envoy-.*|x-matched-path|endpoint-load-metrics)$/i;

export function normaliseHeaders(headers) {
  const out = {};
  for (const [name, value] of headers) {
    if (VOLATILE_HEADERS.test(name)) continue;
    if (name === 'mcp-session-id') out[name] = '<session>';
    else if (/^(x-)?ratelimit-(remaining|reset|limit)$|^retry-after$/.test(name)) out[name] = '<n>';
    else out[name] = redact(value);
  }
  return sortKeys(out);
}

/** What the snapshot stores for one exchange: status, headers, body. */
export function record(res, method) {
  let body = null;
  if (res.events) body = { sse: res.events.map((m) => normaliseMessage(m, method)) };
  else if (res.json) body = normaliseMessage(res.json, method);
  else if (res.text) body = { raw: redact(res.text).slice(0, 2000) };
  return { status: res.status, headers: normaliseHeaders(res.headers), body };
}

// ── Compare ─────────────────────────────────────────────────────────────────

function isExpectedDifference(path, before, after) {
  const header = path[path.length - 1];
  if (path[path.length - 2] !== 'headers') return false;
  // The contract widens the CORS allow list regardless of the flag.
  if (header === 'access-control-allow-headers' && before && after) {
    const list = (v) => v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const next = list(after);
    return list(before).every((h) => next.includes(h)) &&
      next.every((h) => list(before).includes(h) || NEW_CORS_HEADERS.includes(h));
  }
  // And asks for X-Accel-Buffering on SSE answers.
  return header === 'x-accel-buffering' && before === undefined && after === 'no';
}

export function diff(before, after, path = [], out = { failures: [], expected: [] }) {
  if (JSON.stringify(before) === JSON.stringify(after)) return out;
  const isObject = (v) => v !== null && typeof v === 'object';
  if (isObject(before) && isObject(after) && Array.isArray(before) === Array.isArray(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      diff(before[key], after[key], [...path, key], out);
    }
    // Same keys and values but a different key order is not a difference.
    return out;
  }
  const show = (v) => (v === undefined ? '(absent)' : JSON.stringify(v).slice(0, 300));
  const line = `${path.join(' > ')}\n          baseline: ${show(before)}\n          now:      ${show(after)}`;
  (isExpectedDifference(path, before, after) ? out.expected : out.failures).push(line);
  return out;
}
