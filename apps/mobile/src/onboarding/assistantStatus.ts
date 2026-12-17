import type { Access } from '../auth/Account';
import { isRecord } from '../settings/contract.ts';

export type AssistantStatus = { client: string; connectedAt: string };
const clients = new Set(['claude', 'chatgpt', 'claude_code', 'cursor', 'vscode', 'muse', 'cline', 'windsurf',
  'gemini', 'zed', 'jetbrains', 'raycast', 'warp', 'curl', 'codex', 'other']);

export async function readAssistant(
  auth: Pick<Access, 'request'> & { userId: string | null },
  workspaceId: string,
  signal: AbortSignal,
): Promise<AssistantStatus | undefined> {
  const failure = () => new Error('Couldn’t check assistant status.');
  if (signal.aborted || !auth.userId || !workspaceId) throw failure();
  const result = await auth.request<unknown>('/assistant', { method: 'GET', signal });
  if (signal.aborted || !isRecord(result) || result.workspaceId !== workspaceId ||
      !isRecord(result.user) || result.user.id !== auth.userId) throw failure();
  if (!Object.hasOwn(result, 'assistant')) return undefined;
  const row = result.assistant;
  if (!isRecord(row) || typeof row.client !== 'string' || !clients.has(row.client) ||
      typeof row.connectedAt !== 'string' || !Number.isFinite(Date.parse(row.connectedAt)) ||
      new Date(row.connectedAt).toISOString() !== row.connectedAt) throw failure();
  return { client: row.client, connectedAt: row.connectedAt };
}
