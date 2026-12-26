import { production, productionProject } from './deployment.ts';
import { consumeEvents } from './events.ts';
import { locale } from '../i18n/index.ts';
import type { Options } from './fixtureClient.ts';
import { packed, packedType } from './packed.ts';
export const paths = new Set(['GET /settings', 'PATCH /settings/policy', 'PATCH /settings/notifications', 'PATCH /settings/approval',
  'PATCH /settings/approvals']);

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
// Read automations and their runs, and turn one on or off. Nothing else.
const automations = new RegExp(`^(?:GET /automations(?:/${uuid}(?:/runs(?:/${uuid}|\\?before=[\\w%.-]{1,60})?)?)?|PATCH /automations/${uuid})$`, 'i');

const base = process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'production-release'
  ? 'https://mcpemails.com/api/mobile' : 'https://staging.mcpemails.com/api/mobile';

const binary = 'application/octet-stream';
function verified(response: Response, url: string, status: number, type = 'application/json') {
  return response.status === status && !response.redirected && response.url === url &&
    response.headers.get('x-mcpemails-mobile') === 'settings-v1' &&
    response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() === type;
}

/** A dropped connection can look like the end of a file, so what arrived is compared with what was promised. */
async function readFile(response: Response, current: () => boolean, onBytes: NonNullable<Options['onBytes']>) {
  // Of a compressed answer the length is not that of what comes out.
  const length = response.headers.get('content-encoding') ? null : response.headers.get('content-length');
  const total = length === null ? null : Number(length);
  const reader = response.body!.getReader();
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (!current()) throw new Error('Account changed');
      if (done) break;
      received += value.length;
      onBytes(value, total);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (total !== null && received !== total) throw new Error('Request failed');
}

const secure = { credentials: 'omit', redirect: 'error', cache: 'no-store' } as const;
export async function deployed(transport: typeof fetch, signal?: AbortSignal) {
  if (productionProject && !production) return false;
  const url = base + '/settings';
  const response = await transport(url, { ...secure, signal });
  return !signal?.aborted && verified(response, url, 401);
}

const confirmed = new WeakMap<typeof fetch, number>();
const probes = new WeakMap<typeof fetch, Promise<boolean>>();
/** The last check got no answer at all, rather than a wrong one. */
const silent = new WeakSet<typeof fetch>();

// The anonymous check can overlap token rotation. The first settings read
// and its event stream share the probe, never a user's bearer or data.
export function prepareAccount(transport: typeof fetch): Promise<boolean> {
  if ((confirmed.get(transport) ?? 0) > Date.now()) return Promise.resolve(true);
  const pending = probes.get(transport);
  if (pending) return pending;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  const check = deployed(transport, controller.signal).then(ok => {
    if (ok) confirmed.set(transport, Date.now() + 30000);
    silent.delete(transport);
    return ok;
  }, () => { silent.add(transport); return false; }).finally(() => {
    clearTimeout(timer);
    probes.delete(transport);
  });
  probes.set(transport, check);
  return check;
}

export class AccountAccessLost extends Error {
  readonly status?: number;
  constructor(status?: number) {
    super(status === 401 ? 'Session expired' : 'Account changed');
    this.status = status;
  }
}

// The named workspace is gone, or this person left it. The account is fine.
export class WorkspaceUnavailable extends Error {
  readonly workspaceId: string;
  constructor(workspaceId: string) { super('Workspace unavailable'); this.workspaceId = workspaceId; }
}

// The server's answer to something it was asked to do and didn't. A page that can't be read is read again, whatever the reason.
class RequestFailed extends Error {
  readonly status: number;
  readonly reason?: string;
  constructor(status: number, reason?: unknown) {
    super('Request failed');
    this.status = status;
    if (typeof reason === 'string') this.reason = reason;
  }
}
export const hasStatus = (error: unknown): error is { status: number; reason?: string } =>
  error instanceof Error && 'status' in error && typeof error.status === 'number';

/** The server's no to this one request. The same request never gets through. 408 and 429 only mean not now. */
export const turnedDown = (error: unknown) => hasStatus(error) && !(error instanceof AccountAccessLost) &&
  error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;

/** Something answered in the server's place: Vercel with a page of its own, or a company's proxy. There is a connection,
 * and nobody knows what became of the request. */
export class NotOurs extends Error {}

// Nothing left the phone, so the operation certainly did not happen.
export class NotAsked extends Error {
  /** The server gave no answer: the connection is what to check. */
  readonly offline: boolean;
  constructor(message: string, offline = false) { super(message); this.offline = offline; }
}

export async function hosted<T>(transport: typeof fetch, id: string, token: string, current: () => boolean,
  path: string, options?: Options, onAccessLost?: () => void): Promise<T> {
  const method = options?.method ?? 'GET';
  const signal = options?.signal;
  const workspaceId = options?.workspaceId;
  const valid = () => current() && !signal?.aborted;
  const setup = (path === '/mailbox' || path === '/handoff' || path === '/consent' || path === '/allow' || path === '/original' || path === '/formatted' || path === '/held') && method === 'POST';
  const assistant = path === '/assistant' && method === 'GET';
  const devices = path === '/devices' && (method === 'POST' || method === 'DELETE');
  const recovery = method === 'PATCH' && path === '/settings';
  const review = method === 'POST' && path === '/settings/review';
  const attachment = method === 'POST' && path === '/settings/attachment';
  const support = method === 'POST' && path === '/support';
  const drafts = method === 'POST' && path === '/drafts';
  const file = options?.onBytes && (attachment || drafts || path === '/original') ? options.onBytes : undefined;
  const stream = method === 'GET' && path === '/events' && !!options?.onEvent;
  if (!id || !token || !(setup || assistant || devices || recovery || review || attachment || support || drafts || stream || automations.test(method + ' ' + path) || paths.has(method + ' ' + path)) || !valid())
    throw new NotAsked('Account unavailable');
  if (!await prepareAccount(transport)) throw new NotAsked('Account unavailable', silent.has(transport));
  if (!valid()) throw new NotAsked('Account unavailable');
  const url = base + path;
  const files = options?.files?.length ? options.files : undefined;
  const response = await transport(url, {
    ...secure, signal, method,
    // The server words some review text. Android sends no language by itself.
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': files ? packedType : 'application/json', 'Accept-Language': locale,
      ...(workspaceId ? { 'X-MCPEmails-Workspace': workspaceId } : {}), ...(file ? { Accept: binary } : {}) },
    body: files ? packed(options?.body, files) : method !== 'GET' ? JSON.stringify(options?.body) : undefined,
  });
  if (stream && options?.onEvent && valid() && response.ok && response.url === url &&
      !response.redirected && response.headers.get('x-mcpemails-mobile') === 'settings-v1' &&
      response.headers.get('content-type')?.split(';')[0] === 'text/event-stream' && response.body) {
    await consumeEvents(response.body, valid, options.onEvent);
    return undefined as T;
  }
  if (file && valid() && response.body && verified(response, url, 200, binary)) {
    await readFile(response, valid, file);
    return undefined as T;
  }
  if (workspaceId && response.status === 412 && valid() && verified(response, url, 412)) throw new WorkspaceUnavailable(workspaceId);
  // A forbidden mutation concerns one operation. Only an account-wide denial
  // or expired bearer invalidates the displayed account. The scoped review
  // is a read with a POST body. An unavailable draft returns 409, not 403.
  if (valid() && (response.status === 401 || ((method === 'GET' || review) && response.status === 403)) &&
      verified(response, url, response.status)) {
    onAccessLost?.();
    throw new AccountAccessLost(response.status);
  }
  // The editor keeps the person's text and says why it was not saved, or why its
  // expired request could not go back up. A decision that was refused isn't asked again.
  if ((path.startsWith('/settings/approval') || recovery) && response.status !== 200 && verified(response, url, response.status)) {
    const answer: unknown = await response.json().catch(() => undefined);
    if (!valid()) throw new Error('Account changed');
    throw new RequestFailed(response.status, (answer as { reason?: unknown } | undefined)?.reason);
  }
  // Every other no has its number as well. Without one it looks like no answer, and what waits for an answer asks for ever.
  if (method !== 'GET' && valid() && response.status !== 200 && verified(response, url, response.status)) throw new RequestFailed(response.status);
  if (!valid()) throw new Error('Request failed');
  // Also from whoever stands before the server. The same request never gets through, so this is no reason to try again.
  if (response.status === 413) throw new RequestFailed(413);
  if (!verified(response, url, response.status)) throw new NotOurs('Request failed');
  if (response.status !== 200) throw new Error('Request failed');
  const data = await response.json();
  if (!valid()) throw new Error('Account changed');
  if (!attachment && data?.user?.id !== id) {
    onAccessLost?.();
    throw new AccountAccessLost();
  }
  return data as T;
}
