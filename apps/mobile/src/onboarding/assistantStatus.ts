import { dayName, startOfDay } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { assistants, clientIds, type Assistant } from './model.ts';
import type { Access } from '../auth/Account';
import { isRecord } from '../settings/contract.ts';

export type AssistantProfile = {
  client: string;
  authorizedAt?: string;
  verifiedAt?: string;
  inboxCount: number | null;
};

export type AssistantStatus = {
  profiles?: AssistantProfile[];
  initialized: string[];
  disconnected?: string[];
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
  return name === 'Other' ? t('Assistant connected') : t('{name} connected', { name });
}

/** `used`: MCPEmails has answered a request from it. Without it nothing is claimed: an assistant can be connected and never asked for anything. */
export type AssistantState = { connected: boolean; used?: boolean; text: string; scope?: string };

function lastUsed(at: string, now: Date) {
  // A phone whose clock is behind doesn’t get a day in the future.
  const start = Math.min(startOfDay(at), startOfDay(now));
  const day = dayName(start, now);
  return day === t('Today') ? t('Connected · Used today') : day === t('Yesterday') ? t('Connected · Used yesterday')
    : t('Connected · Last used {date}', { date: dayName(start, now, true) });
}

/** What is known about one assistant, or undefined. Connected means its access works now, not that it was set up once. */
export function assistantState(name: Assistant, status?: AssistantStatus, now = new Date()): AssistantState | undefined {
  if (!status) return;
  const id = clientIds[name];
  const profile = status.profiles?.find(row => row.client === id);
  const last = profile?.verifiedAt ?? (status.assistant?.client === id ? status.assistant.connectedAt : undefined);
  if (!profile && !last && status.connectedClient !== id && !status.initialized.includes(id))
    return status.disconnected?.includes(id) ? { connected: false, text: t('No longer connected') } : undefined;
  return {
    connected: true, used: !!last,
    // Only a profile says which requests are this assistant's own. Without one, not a word about use.
    text: last ? lastUsed(last, now) : profile ? t('Connected · Not used yet') : t('Connected to MCPEmails'),
    scope: !profile ? undefined : profile.inboxCount === null ? t('Can use all inboxes')
      : profile.inboxCount === 1 ? t('Can use 1 inbox') : t('Can use {count} inboxes', { count: profile.inboxCount }),
  };
}

/** Every assistant there is something to say about, the ones that work first. */
export function knownAssistants(status?: AssistantStatus, now = new Date()) {
  const known = assistants.flatMap(name => {
    const state = assistantState(name, status, now);
    return state ? [{ name, state }] : [];
  });
  return [...known.filter(({ state }) => state.connected), ...known.filter(({ state }) => !state.connected)];
}

/** The assistant somebody chose and hasn't connected. Only when an answer says so: without one it can just as well be connected. */
export function unfinished(chosen?: Assistant, status?: AssistantStatus) {
  if (chosen && chosen !== 'Other' && status && !assistantState(chosen, status)?.connected) return chosen;
}

/** What to do next with an assistant: the one main button of its page. Nothing once it has been used, because then it works. */
export function nextStep(name: Assistant, state?: AssistantState) {
  // An API key has no chat to try a question in.
  if (state?.connected) return state.used || name === 'API / curl' ? undefined : 'try';
  if (name === 'Claude' || name === 'ChatGPT' || name === 'Muse') return 'connect';
  return name === 'Cursor' || name === 'VS Code' ? 'link' : 'instructions';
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
  // Nobody reads it: whoever asked looks again by itself.
  const failure = () => new Error('Assistants unavailable');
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
  if (Object.hasOwn(result, 'profiles')) {
    const profiles: AssistantProfile[] = [];
    if (!snapshot.milestone?.completed || !Array.isArray(result.profiles) || result.profiles.length > clients.size) throw failure();
    for (const profile of result.profiles) {
      if (!isRecord(profile)) throw failure();
      const { client, authorizedAt, verifiedAt, inboxCount } = profile;
      if (typeof client !== 'string' || !clients.has(client) || client === 'other' || profiles.some(row => row.client === client) ||
        !(inboxCount === null || (typeof inboxCount === 'number' && Number.isSafeInteger(inboxCount) && inboxCount >= 0)) ||
        (!authorizedAt && !verifiedAt) || (authorizedAt !== undefined && !canonicalTime(authorizedAt)) ||
        (verifiedAt !== undefined && !canonicalTime(verifiedAt)) ||
        (authorizedAt && verifiedAt && verifiedAt < authorizedAt) ||
        (snapshot.milestone.resetAt && (authorizedAt ?? verifiedAt)! < snapshot.milestone.resetAt)) throw failure();
      profiles.push({ client, authorizedAt, verifiedAt, inboxCount });
    }
    snapshot.status.profiles = profiles;
  }
  if (Object.hasOwn(result, 'disconnected')) {
    const ended = result.disconnected;
    if (!Array.isArray(ended) || ended.length > clients.size ||
        !ended.every(id => typeof id === 'string' && clients.has(id) && id !== 'other')) throw failure();
    snapshot.status.disconnected = ended;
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
