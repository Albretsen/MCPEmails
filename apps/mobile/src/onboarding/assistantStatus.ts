import type { Access } from '../auth/Account';
import { isRecord } from '../settings/contract.ts';

export type AssistantStatus = {
  initialized: string[];
  assistant?: { client: string; connectedAt: string };
};

// Unknown state is deliberately neutral. Settings always offers setup.
export function needsAssistant(status?: AssistantStatus) {
  return !!status && !status.initialized.length && !status.assistant;
}

const clients = new Set(['claude', 'chatgpt', 'claude_code', 'cursor', 'vscode', 'muse', 'cline', 'windsurf',
  'gemini', 'zed', 'jetbrains', 'raycast', 'warp', 'curl', 'codex', 'other']);

export async function readAssistant(
  auth: Pick<Access, 'request'> & { userId: string | null },
  workspaceId: string,
  signal: AbortSignal,
): Promise<AssistantStatus> {
  const failure = () => new Error('Couldn’t check assistant status.');
  if (signal.aborted || !auth.userId || !workspaceId) throw failure();
  const result = await auth.request<unknown>('/assistant', { method: 'GET', signal });
  if (signal.aborted || !isRecord(result) || result.workspaceId !== workspaceId ||
      !isRecord(result.user) || result.user.id !== auth.userId) throw failure();
  const initialized = Object.hasOwn(result, 'initialized') ? result.initialized : [];
  if (!Array.isArray(initialized) || initialized.length > clients.size ||
      !initialized.every(id => typeof id === 'string' && clients.has(id))) throw failure();
  if (!Object.hasOwn(result, 'assistant')) return { initialized };
  const row = result.assistant;
  if (!isRecord(row) || typeof row.client !== 'string' || !clients.has(row.client) ||
      typeof row.connectedAt !== 'string' || !Number.isFinite(Date.parse(row.connectedAt)) ||
      new Date(row.connectedAt).toISOString() !== row.connectedAt) throw failure();
  return { initialized, assistant: { client: row.client, connectedAt: row.connectedAt } };
}
