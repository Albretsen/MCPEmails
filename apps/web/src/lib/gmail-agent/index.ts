// Staging-only adapter for the authenticated owner verification page. Keep
// both the tools and their inputs private to this module. Never replay a
// failed write, persist provider payloads, or fall back to Gmail REST.
// https://developers.google.com/workspace/guides/mcp-elicitation
import { parseApproval, resumeParams, type GoogleApproval } from './elicitation.ts';
import { isStaging } from '../env/app-env.ts';
import { GMAIL_AGENT_BODY, GMAIL_AGENT_MARKER, GMAIL_AGENT_PROMPTS, GMAIL_AGENT_SCOPES, GMAIL_AGENT_SUBJECT, GMAIL_AGENT_TOOL_SCOPES } from './constants.ts';
export * from './constants.ts';

if (typeof window !== 'undefined') throw new Error('gmail-agent is server-only');

const ENDPOINT = 'https://gmailmcp.googleapis.com/mcp/v1';
const VERSION = '2026-07-28';
const MAX_RESPONSE_BYTES = 256 * 1024;

// search_threads explicitly excludes drafts. Only list_drafts with a fixed
// marker can check for the draft. Metadata view avoids subjects and bodies.
// https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/list_drafts
const CHECK = Object.freeze({
  name: 'list_drafts',
  arguments: Object.freeze({
    query: 'subject:"' + GMAIL_AGENT_MARKER + '"',
    view: 'DRAFT_VIEW_METADATA_ONLY',
    pageSize: 50,
  }),
} as const);
const CREATE = Object.freeze({
  name: 'create_draft',
  arguments: Object.freeze({ subject: GMAIL_AGENT_SUBJECT, body: GMAIL_AGENT_BODY }),
} as const);

// https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/search_threads
const THREADS = Object.freeze({
  name: 'search_threads',
  arguments: Object.freeze({
    query: CHECK.arguments.query,
    view: 'THREAD_VIEW_IDS_ONLY',
    pageSize: 50,
  }),
} as const);
const UNREAD = Object.freeze({
  name: 'search_threads',
  arguments: Object.freeze({ ...THREADS.arguments, query: 'in:inbox is:unread' }),
} as const);
// https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/list_labels
const LABELS = Object.freeze({ name: 'list_labels', arguments: Object.freeze({}) } as const);
const PLANS = { search: [CHECK], create: [CHECK, CREATE], threads: [THREADS], unread: [UNREAD], labels: [LABELS] } as const;

export function readPlanKey(operation: GmailAgentOperation): string {
  return JSON.stringify(PLANS[operation]);
}

type Fields = Record<string, unknown>;
export type GmailMcpCall = (typeof PLANS)[GmailAgentOperation][number];
export type GmailMcpContext = Readonly<{ workspaceId: string; userId: string; inboxId: string }>;
export type GmailMcpGrant = GmailMcpContext & { agentic: true; accessToken: string; scope: string; expiresAt?: number };
export type GmailAgentOperation = keyof typeof GMAIL_AGENT_PROMPTS;
export type GmailAgentOperationOptions = Readonly<{
  operation: GmailAgentOperation;
  approved: boolean;
  // Required for any request capable of creating a draft. The route owns
  // the cross-instance lock, distinct from the single-use approval ticket.
  beforeWrite?: () => Promise<boolean>;
  elicitation?: { resume?: { requestState: string; choice: string } };
  context: GmailMcpContext;
  // The route owns the session, identity, CSRF, explicit consent and a
  // cross-instance create lock. Recheck eligibility for each tool.
  authorize(context: GmailMcpContext, call: GmailMcpCall): Promise<GmailMcpGrant | null>;
  getWorkloadToken(): Promise<string>;
  location: string;
  template: string;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}>;

type FailureCode =
  | 'denied' | 'not_authorized' | 'screening_failed' | 'approval_required' | 'rate_limited'
  | 'invalid_response' | 'upstream_error' | 'write_unconfirmed';
export type GmailAgentResult =
  | GoogleApproval
  | { ok: true; code: 'threads' | 'unread' | 'labels' | 'searched' | 'created' | 'already_exists'; count: number }
  | { ok: false; code: FailureCode };

function object(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Google may expand the email shorthand in the returned token scope.
// Check the current tool on each step, including after a form continuation.
const allowedScopes = new Set<string>([...GMAIL_AGENT_SCOPES, 'https://www.googleapis.com/auth/userinfo.email']);
function permits(scope: string, call: GmailMcpCall): boolean {
  if (typeof scope !== 'string') return false;
  const granted = scope.trim().split(/\s+/);
  return granted.includes(GMAIL_AGENT_TOOL_SCOPES[call.name]) && granted.every(s => allowedScopes.has(s));
}

function validToken(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 16384 && !/\s/.test(value);
}

function parseEvent(event: string): unknown {
  const data = event.split(/\r?\n/).filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart()).join('\n');
  if (!data) return undefined;
  const rpc = JSON.parse(data);
  // Skip progress notifications. Never act on a server-initiated request.
  if (object(rpc) && !('id' in rpc) && typeof rpc.method === 'string' && rpc.method.startsWith('notifications/')) {
    return undefined;
  }
  return rpc;
}

// Stop on the first reply, even if the SSE connection remains open. Bound
// decompressed bytes across all events, including comments and notifications.
async function readRpc(response: Response): Promise<unknown> {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.body) return null;
  const reader = response.body.getReader();
  try {
    if (type !== 'application/json' && type !== 'text/event-stream') return null;
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0;
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      bytes += value?.byteLength ?? 0;
      if (bytes > MAX_RESPONSE_BYTES) return null;
      buffer += decoder.decode(value, { stream: !done });
      if (type === 'text/event-stream') {
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = done ? '' : events.pop()!;
        for (const event of events) {
          const reply = parseEvent(event);
          if (reply !== undefined) return reply;
        }
      }
      if (done) return type === 'application/json' ? JSON.parse(buffer) : null;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function clean(filter: unknown) {
  return object(filter) && filter.executionState === 'EXECUTION_SUCCESS' &&
    filter.matchState === 'NO_MATCH_FOUND';
}

// https://docs.cloud.google.com/model-armor/reference/rest/v1/SanitizationResult
function passed(value: unknown): boolean {
  if (!object(value) || !object(value.sanitizationResult)) return false;
  const result = value.sanitizationResult;
  const filters = result.filterResults;
  return result.invocationResult === 'SUCCESS' &&
    result.filterMatchState === 'NO_MATCH_FOUND' &&
    object(filters) && object(filters.pi_and_jailbreak) &&
    object(filters.malicious_uris) &&
    clean(filters.pi_and_jailbreak.piAndJailbreakFilterResult) &&
    clean(filters.malicious_uris.maliciousUriFilterResult);
}

// Screen exactly the fixed prompt and fixed tool name/arguments before each
// call. Response screening receives only {ok,code,count} or the display
// fields of a Google approval. Never send mailbox records or requestState.
async function screen(
  options: GmailAgentOperationOptions,
  text: string,
  response: boolean,
  mailboxToken: string,
): Promise<boolean> {
  const { location, template, getWorkloadToken, fetch: send = fetch } = options;
  if (!/^[a-z]+-[a-z]+[0-9]$/.test(location) || !/^[a-z][a-z0-9-]{0,62}$/.test(template)) return false;
  const token = await getWorkloadToken();
  if (!validToken(token) || token === mailboxToken) return false;
  const url = 'https://modelarmor.' + location +
    '.rep.googleapis.com/v1/projects/mcpemails-staging/locations/' + location + '/templates/' + template +
    (response ? ':sanitizeModelResponse' : ':sanitizeUserPrompt');
  const field = response ? 'modelResponseData' : 'userPromptData';
  const res = await send(url, {
    method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ [field]: { text } }),
  });
  if (!res.ok || res.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    if (!res.ok) console.warn('[gmail-agent] Model Armor HTTP status', res.status);
    await res.body?.cancel().catch(() => {});
    return false;
  }
  return passed(await readRpc(res));
}

// Count only returned rows. The unread check explicitly requests the first
// page. All other checks require complete results, especially before a write.
function summarize(data: Fields, call: GmailMcpCall, operation: GmailAgentOperation): GmailAgentResult {
  if (call === CREATE) {
    return validToken(data.id)
      ? { ok: true, code: 'created', count: 1 }
      : { ok: false, code: 'write_unconfirmed' };
  }
  if (call.name === 'search_threads' || call === LABELS) {
    const key = call === LABELS ? 'labels' : 'threads';
    // Never use estimates as counts or follow a pagination token. Reject
    // omissions, unexpected envelopes and pagination outside the unread check.
    for (const field of Object.keys(data)) {
      if (field === key) continue;
      if (key === 'threads' && field === 'resultCountEstimate' &&
        typeof data[field] === 'string' && /^\d+$/.test(data[field])) continue;
      if (call === UNREAD && field === 'nextPageToken' && validToken(data[field])) continue;
      return { ok: false, code: 'invalid_response' };
    }
    const rows = key in data ? data[key] : [];
    if (!Array.isArray(rows) || (call.name === 'search_threads' && rows.length > call.arguments.pageSize) ||
      rows.some(row => !object(row) || !validToken(key === 'threads' ? row.id : row.labelId))) {
      return { ok: false, code: 'invalid_response' };
    }
    return { ok: true, code: call === UNREAD ? 'unread' : key, count: rows.length };
  }
  const rows = Object.keys(data).length === 0 ? [] : data.drafts;
  if (Object.keys(data).some(key => key !== 'drafts') || !Array.isArray(rows) ||
    rows.length > CHECK.arguments.pageSize || rows.some(row => !object(row) || !validToken(row.id))) {
    return { ok: false, code: 'invalid_response' };
  }
  return { ok: true, code: operation === 'create' && rows.length ? 'already_exists' : 'searched', count: rows.length };
}

function normalize(rpc: unknown, id: string, call: GmailMcpCall, operation: GmailAgentOperation, allowPrompt: boolean): GmailAgentResult {
  const invalid = { ok: false, code: call === CREATE ? 'write_unconfirmed' : 'invalid_response' } as const;
  if (!object(rpc) || rpc.jsonrpc !== '2.0' || rpc.id !== id || 'method' in rpc) return invalid;
  if ('error' in rpc) {
    return { ok: false, code: object(rpc.error) && rpc.error.code === -32021 ? 'approval_required' : 'upstream_error' };
  }
  const r = rpc.result;
  if (!object(r)) return invalid;
  if (r.resultType === 'input_required' || 'requestState' in r || 'inputRequests' in r) {
    const challenge = allowPrompt ? parseApproval(r, call.name) : null;
    return challenge ?? { ok: false, code: 'approval_required' };
  }
  if (r.resultType !== 'complete') return invalid;
  if (r.isError !== undefined && r.isError !== false) return { ok: false, code: 'upstream_error' };
  if (object(r.structuredContent)) return summarize(r.structuredContent, call, operation);
  if (Array.isArray(r.content) && r.content.length === 1) {
    const block = r.content[0];
    if (object(block) && block.type === 'text' && typeof block.text === 'string') {
      const parsed: unknown = JSON.parse(block.text);
      if (object(parsed)) return summarize(parsed, call, operation);
    }
  }
  return invalid;
}

export async function runGmailAgentOperation(options: GmailAgentOperationOptions): Promise<GmailAgentResult> {
  let code: FailureCode = 'not_authorized';
  try {
    const { operation, approved, context, authorize, fetch: send = fetch } = options;
    if (!isStaging() || approved !== true || typeof operation !== 'string' || !Object.prototype.hasOwnProperty.call(PLANS, operation)) return { ok: false, code };
    const forms = object(options.elicitation);
    const resume = options.elicitation?.resume;
    const continuation = forms ? resumeParams(resume) : null;
    if (resume !== undefined && !continuation) return { ok: false, code };
    const denied = continuation?.inputResponses.approval_choice.content.approval_choice === 'DENY_ONCE';
    const { workspaceId, userId, inboxId } = context;
    if (![workspaceId, userId, inboxId].every(validToken)) return { ok: false, code };
    const identity = Object.freeze({ workspaceId, userId, inboxId });
    const prompt = GMAIL_AGENT_PROMPTS[operation];
    let checkedToken: string | undefined;
    for (const call of PLANS[operation]) {
      // An approval always belongs to the final tool. A fresh preflight
      // must succeed on every create attempt, including after an approval.
      // A refusal submits only Google's bound DENY_ONCE, without reading.
      const preflight = operation === 'create' && call === CHECK;
      if (preflight && denied) continue;
      const allowForms = forms && !preflight;
      code = 'not_authorized';
      const grant = await authorize(identity, call);
      if (!grant || grant.workspaceId !== workspaceId || grant.userId !== userId || grant.inboxId !== inboxId ||
        grant.agentic !== true || !validToken(grant.accessToken) ||
        !permits(grant.scope, call)) return { ok: false, code };
      const { accessToken: token, expiresAt } = grant;
      if (expiresAt !== undefined && (!Number.isSafeInteger(expiresAt) || Date.now() >= expiresAt)) {
        return { ok: false, code };
      }
      if (call === CREATE && (operation !== 'create' || (!denied && token !== checkedToken))) return { ok: false, code };
      code = 'screening_failed';
      if (!await screen(options, prompt, false, token) ||
        !await screen(options, JSON.stringify(call), false, token)) return { ok: false, code };

      if (call === CREATE && !denied) {
        code = 'rate_limited';
        if (await options.beforeWrite?.() !== true) return { ok: false, code };
      }
      // Screening and lock acquisition can outlast a short-lived grant.
      if (expiresAt !== undefined && Date.now() >= expiresAt) return { ok: false, code: 'not_authorized' };
      const id = crypto.randomUUID();
      code = call === CREATE && !denied ? 'write_unconfirmed' : 'upstream_error';
      const res = await send(ENDPOINT, {
        method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
        headers: {
          'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
          Authorization: 'Bearer ' + token, 'MCP-Protocol-Version': VERSION,
          'Mcp-Method': 'tools/call', 'Mcp-Name': call.name,
        },
        body: JSON.stringify({
          jsonrpc: '2.0', id, method: 'tools/call',
          params: {
            ...call,
            ...(allowForms ? continuation : null),
            _meta: {
              'io.modelcontextprotocol/protocolVersion': VERSION,
              'io.modelcontextprotocol/clientInfo': { name: 'MCPEmails', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': allowForms ? { elicitation: { form: {} } } : {},
            },
          },
        }),
      });
      if (denied) {
        await res.body?.cancel().catch(() => {});
        return { ok: false, code: 'denied' };
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        if (res.status === 401 || res.status === 403) return { ok: false, code: 'not_authorized' };
        if (res.status === 429) return { ok: false, code: 'rate_limited' };
        return { ok: false, code };
      }
      if (call !== CREATE) code = 'invalid_response';
      const result = normalize(await readRpc(res), id, call, operation, allowForms && !continuation);
      if (result.code === 'input_required') {
        code = 'screening_failed';
        const { message, title, choices } = result.form;
        if (!await screen(options, JSON.stringify({ message, title, choices }), true, token)) return { ok: false, code };
        return result;
      }
      if (!result.ok) return result;
      if (call !== CREATE) code = 'screening_failed';
      if (!await screen(options, JSON.stringify(result), true, token)) return { ok: false, code };
      if (operation !== 'create' || result.code !== 'searched' || result.count !== 0) return result;
      checkedToken = token;
    }
    return { ok: false, code: 'invalid_response' };
  } catch {
    return { ok: false, code };
  }
}
