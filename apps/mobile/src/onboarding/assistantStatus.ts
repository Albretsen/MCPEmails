import { assistants, clientIds, type Assistant } from './model.ts';
import type { Access } from '../auth/Account';
import { isRecord } from '../settings/contract.ts';

export type AssistantStatus = {
  initialized: string[];
  connected?: boolean;
  connectedClient?: string;
  assistant?: { client: string; connectedAt: string };
};

// Unknown state is deliberately neutral. Settings always offers setup.
export function needsAssistant(status?: AssistantStatus) {
  return !!status && !status.connected && !status.initialized.length && !status.assistant;
}

const clients = new Set<string>(Object.values(clientIds));

// Prefer an active redemption over activity on unrelated credentials. If
// the redemption is unattributed, do not guess a name from another key.
export function connectedAssistant(status?: AssistantStatus) {
  if (!status || needsAssistant(status)) return;
  const id = status.connected ? status.connectedClient : status.assistant?.client ??
    (status.initialized.length === 1 ? status.initialized[0] : undefined);
  return assistants.find(name => clientIds[name] === id) ?? 'Other';
}

export function connectionLabel(name: Assistant) {
  return (name === 'Other' ? 'Assistant' : name) + ' connected';
}

export type Milestone = { completed: boolean; resetAt: string | null };
export type Connection = { id: string; client: string; connectedAt: string; attempt?: string };
export type AssistantResult = {
  workspaceId: string;
  status: AssistantStatus;
  milestone?: Milestone;
  connection?: Connection;
};

export function canonicalTime(value: unknown): value is string {
  return typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}
function opaque(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export class AssistantScopeChanged extends Error {}

export async function readAssistantSnapshot(
  auth: Pick<Access, 'request'> & { userId: string | null },
  signal: AbortSignal,
): Promise<AssistantResult> {
  const failure = () => new Error('Couldn’t check assistant status.');
  if (signal.aborted || !auth.userId) throw failure();
  const result = await auth.request<unknown>('/assistant', { method: 'GET', signal });
  if (signal.aborted || !isRecord(result)) throw failure();
  if (!isRecord(result.user) || result.user.id !== auth.userId ||
      typeof result.workspaceId !== 'string' || !result.workspaceId) throw new AssistantScopeChanged();
  const workspaceId = result.workspaceId;
  const initialized = Object.hasOwn(result, 'initialized') ? result.initialized : [];
  if (!Array.isArray(initialized) || initialized.length > clients.size ||
      !initialized.every(id => typeof id === 'string' && clients.has(id))) throw failure();
  const snapshot: AssistantResult = { workspaceId, status: { initialized } };
  if (Object.hasOwn(result, 'assistant')) {
    const row = result.assistant;
    if (!isRecord(row) || typeof row.client !== 'string' || !clients.has(row.client) ||
        !canonicalTime(row.connectedAt)) throw failure();
    snapshot.status.assistant = { client: row.client, connectedAt: row.connectedAt };
  }
  if (Object.hasOwn(result, 'milestone')) {
    const row = result.milestone;
    if (!isRecord(row) || typeof row.completed !== 'boolean' ||
        !(row.resetAt === null || canonicalTime(row.resetAt))) throw failure();
    snapshot.milestone = { completed: row.completed, resetAt: row.resetAt };
  }
  if (Object.hasOwn(result, 'connection')) {
    const row = result.connection;
    if (!snapshot.milestone?.completed || !isRecord(row) || !opaque(row.id) ||
        typeof row.client !== 'string' || !clients.has(row.client) || !canonicalTime(row.connectedAt) ||
        (snapshot.milestone.resetAt && Date.parse(row.connectedAt) < Date.parse(snapshot.milestone.resetAt)) ||
        (Object.hasOwn(row, 'attempt') && !opaque(row.attempt))) throw failure();
    snapshot.status.connected = true;
    snapshot.status.connectedClient = row.client;
    snapshot.connection = { id: row.id, client: row.client, connectedAt: row.connectedAt,
      ...(opaque(row.attempt) && { attempt: row.attempt }) };
  }
  return snapshot;
}

export async function readAssistant(auth: Parameters<typeof readAssistantSnapshot>[0], workspaceId: string, signal: AbortSignal) {
  const result = await readAssistantSnapshot(auth, signal);
  if (result.workspaceId !== workspaceId) throw new AssistantScopeChanged();
  return result.status;
}
