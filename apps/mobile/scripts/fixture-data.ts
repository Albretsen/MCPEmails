// Node only. The loopback session guard authenticates the bearer against
// staging and supplies identity/allowlist from the server's fixture file.
import { isDeepStrictEqual } from 'node:util';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isApprovalChange, isId, isPolicy, isRecord, validPreferences,
  type AppData, type ApprovalChange, type NotificationPreferences, type Policy,
} from '../src/settings/contract.ts';
import { isolated, snapshot as readSnapshot } from '../src/settings/fixtureSnapshot.ts';
import { samePreferences } from '../src/settings/presentation.ts';

type Input = {
  path: string; method: string; body: unknown;
  client: SupabaseClient; userId: string; workspaceId: string; inboxIds: string[]; isCurrent: () => boolean;
};
type Change =
  | { kind: 'approval'; inboxId: string; change: ApprovalChange }
  | { kind: 'policy'; inboxId: string; policy: Policy; expectedPolicy?: Policy }
  | { kind: 'notifications'; inboxId: string; preferences: NotificationPreferences };

export function parseChange(path: string, body: unknown): Change | null {
  if (path === '/settings/approval') {
    if (!isApprovalChange(body)) return null;
    const d = body.draft;
    if (d && (d.attachments || ![...d.to, ...d.cc, ...d.bcc].every(isolated) ||
        (d.sendAt && Date.parse(d.sendAt) <= Date.now()))) return null;
    return { kind: 'approval', inboxId: body.mailboxId, change: body };
  }
  if (!isRecord(body) || !isId(body.mailboxId)) return null;
  if (path === '/settings/policy' && isPolicy(body.policy) && isPolicy(body.expectedPolicy) && Object.keys(body).length === 3) {
    return { kind: 'policy', inboxId: body.mailboxId, policy: body.policy, expectedPolicy: body.expectedPolicy };
  }
  if (Object.keys(body).length !== 2) return null;
  if (path === '/settings/policy' && isPolicy(body.policy)) {
    return { kind: 'policy', inboxId: body.mailboxId, policy: body.policy };
  }
  if (path === '/settings/notifications' && validPreferences(body.preferences)) {
    return { kind: 'notifications', inboxId: body.mailboxId, preferences: body.preferences };
  }
  return null;
}

function snapshot({ client, userId, workspaceId, inboxIds }: Input, canWrite: boolean) {
  // supabase-js wraps the same PostgREST client. Its bundled declarations
  // duplicate private query-builder members, so narrow only the from adapter.
  const reader = client as unknown as Parameters<typeof readSnapshot>[0]['client'];
  return readSnapshot({ client: reader, userId, workspaceId, inboxIds }, canWrite);
}

function matches(data: AppData, change: Exclude<Change, { kind: 'approval' }>) {
  const box = data.mailboxes.find(m => m.id === change.inboxId);
  if (!box) return false;
  if (change.kind === 'policy') return box.policy === change.policy;
  return samePreferences(box.notifications, change.preferences);
}

function apply(cli: string, change: Change, scope: Input) {
  // The pinned fixture tool rechecks ownership and mailbox IDs in its own
  // transaction. Never use a shell, forward a token or invoke seed/reset here.
  const args = change.kind === 'approval'
    ? ['-I', fileURLToPath(new URL('./fixture-approval.py', import.meta.url)), cli]
    : [cli, change.kind];
  const input = change.kind === 'approval'
    ? { userId: scope.userId, workspaceId: scope.workspaceId, change: change.change }
    : change.kind === 'policy' ? { inboxId: change.inboxId, policy: change.policy }
    : { inboxId: change.inboxId, ...change.preferences };
  return new Promise<void>((resolve, reject) => {
    const child = execFile('python3', args, { timeout: 22_000, maxBuffer: 32_768 },
      err => err ? reject(new Error('Write unavailable')) : resolve());
    child.stdin?.on('error', reject);
    child.stdin?.end(JSON.stringify(input));
  });
}

const fallback = fileURLToPath(new URL('../../../scripts/mobile-fixture/run.py', import.meta.url));
let writing = false;
const failure = (status: number) => ({ status, body: { error: 'Settings unavailable' } });
// This helper writes through a command line tool, one row at a time. The
// deployed API decides a batch in one go (apps/web/src/lib/mobile/approvals.ts).
async function handleBatch(input: Input): Promise<{ status: number; body: unknown }> {
  const { action, items } = isRecord(input.body) ? input.body : {};
  if (input.method !== 'PATCH' || (action !== 'approve' && action !== 'reject') || !Array.isArray(items) ||
      !items.length || items.length > 50) return failure(400);
  const changes = items.map(item => ({ ...item, action }));
  if (!changes.every(isApprovalChange) || new Set(changes.map(c => c.id)).size !== changes.length) return failure(400);
  const results = [];
  for (const change of changes) {
    const { status } = await handleFixtureRequest({ ...input, path: '/settings/approval', body: change });
    if (status === 401) return failure(401);
    results.push({ id: change.id, outcome: status === 200 ? 'done' : status === 403 ? 'not_allowed' : status === 409 ? 'changed' : 'unknown' });
  }
  const { status, body } = await handleFixtureRequest({ ...input, method: 'GET', path: '/settings', body: undefined });
  return status === 200 ? { status, body: { ...body as object, results } } : failure(status);
}

export async function handleFixtureRequest(input: Input): Promise<{status: number; body: unknown}> {
  if (input.path === '/settings/approvals') return handleBatch(input);
  const read = input.path === '/settings';
  if (!read && input.path !== '/settings/approval' && input.path !== '/settings/policy' && input.path !== '/settings/notifications') return failure(404);
  if (input.method !== (read ? 'GET' : 'PATCH')) return failure(405);
  const change = read ? null : parseChange(input.path, input.body);
  if (!read && !change) return failure(400);
  if (change && !input.inboxIds.includes(change.inboxId)) return failure(403);
  const cli = process.env.MOBILE_FIXTURE_CLI || fallback;
  const canWrite = isAbsolute(cli) && existsSync(cli);
  if (change && !canWrite) return failure(503);
  if (change && writing) return failure(409);
  if (change) writing = true;
  try {
    const current = await snapshot(input, canWrite);
    if (!current) return failure(403);
    if (change?.kind === 'approval') {
      const c = change.change;
      const find = (data: AppData) => data.attention.find(item => item.kind === 'approval' &&
        item.id === c.id && item.mailboxId === c.mailboxId && item.createdAt === c.createdAt);
      const item = find(current);
      if (!item?.draft || item.revision !== c.revision) return failure(409);
      if (c.action === 'edit' && isDeepStrictEqual(item.draft, c.draft)) return { status: 200, body: current };
      if (!input.isCurrent()) return failure(401);
      await apply(cli, change, input);
      const saved = await snapshot(input, canWrite);
      if (!saved) return failure(403);
      const updated = find(saved);
      if (c.action === 'edit' ? updated?.revision !== c.revision + 1 ||
          !isDeepStrictEqual(updated.draft, c.draft) : saved.attention.some(row => row.id === c.id)) return failure(409);
      return { status: 200, body: saved };
    }
    if (change?.kind === 'policy' && change.expectedPolicy &&
        current.mailboxes.find(box => box.id === change.inboxId)?.policy !== change.expectedPolicy) return failure(409);
    if (!change || matches(current, change)) return { status: 200, body: current };
    if (change.kind === 'policy' && change.policy === 'chat' && !current.chatEnabled) return failure(403);
    if (!input.isCurrent()) return failure(401);
    await apply(cli, change, input);
    const saved = await snapshot(input, canWrite);
    return saved && matches(saved, change) ? { status: 200, body: saved } : failure(409);
  } catch {
    return failure(503);
  } finally {
    if (change) writing = false;
  }
}
