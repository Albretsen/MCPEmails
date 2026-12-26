import { inboxHealth } from '@/lib/inboxes/health';
import { decryptToken } from '@/lib/crypto';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { assistantNames } from './assistants';
import { MobileError, reviewerContext, type MobileContext } from './auth';
import { loadRevision, readApprovals } from './approvals';
import { released, sealPreview, type Released } from './preview';
import { configured, deliver, type Platform, type Result } from './providers';

type Held = { id: string; createdAt: string; revision: number; mailbox: string };
type Notice = {
  job: string; lease: string; kind: string; platform: Platform; userId: string; workspaceId: string;
  mailbox: string | null; approvals: Held[]; badge: boolean; followed?: boolean; ttl?: number;
  /** As in a new request's job (push.ts). */
  preview?: boolean; widget?: boolean;
};
type NoticeDB = {
  rpc(name: 'mobile_notice', params: { p_operation: 'claim' | 'verify' | 'finish'; p_data: object }):
    PromiseLike<{ data: unknown; error: unknown }>;
};
export type Outcome = Result | 'skip';

async function notice<T>(operation: 'claim' | 'verify' | 'finish', params: object): Promise<T> {
  const db = createServiceRoleClient() as unknown as NoticeDB;
  const result = await db.rpc('mobile_notice', { p_operation: operation, p_data: params });
  if (result.error) throw new MobileError(503);
  return result.data as T;
}

// Reload the person behind a queued job. Undefined means they no longer
// qualify in the job's own workspace, whichever one the app has open. A phone
// that never named a workspace (builds 11 and 14, or a claim from before
// 20261224160000) can open and turn off the default one only.
export async function recipient(job: { userId: string; workspaceId: string; followed?: boolean }): Promise<MobileContext | undefined> {
  const { data: { user }, error } = await createServiceRoleClient().auth.admin.getUserById(job.userId);
  if (error) throw new MobileError(503);
  if (!user || user.id !== job.userId || !user.email_confirmed_at || user.is_anonymous ||
      (user.banned_until && Date.parse(user.banned_until) > Date.now())) return;
  if (job.followed) return reviewerContext(user, job.workspaceId);
  const ctx = await reviewerContext(user);
  return ctx.workspaceId === job.workspaceId ? ctx : undefined;
}

// The same rows and rule as the decidable ones on the Attention screen
// (apps/mobile/src/notifications/badge.ts). A count is never worth losing the
// alert it travels with, so a failed read leaves the icon as it is.
export async function badgeCount(ctx: MobileContext): Promise<number | undefined> {
  try { return (await readApprovals(ctx)).filter(item => item.canDecide).length; }
  catch { return undefined; }
}

async function decidable(ctx: MobileContext, held: Held[]) {
  const rows = await Promise.all(held.map(async row => {
    try {
      const { item, row: request } = await loadRevision(ctx, { ...row, mailboxId: row.mailbox });
      return item.canDecide ? { held: row, item, request } : null;
    } catch (error) {
      if (error instanceof MobileError && error.status < 500) return null;
      throw error;
    }
  }));
  return rows.filter(row => row !== null);
}

async function needsReconnect(ctx: MobileContext, mailbox: string | null) {
  if (!mailbox || !ctx.inboxIds.includes(mailbox)) return false;
  const { data, error } = await ctx.db.from('inboxes').select('provider,status,last_error')
    .eq('workspace_id', ctx.workspaceId).eq('id', mailbox).is('deleted_at', null).is('parked_at', null).maybeSingle();
  if (error) throw new MobileError(503);
  return !!data && inboxHealth(data) === 'reconnect_required';
}

async function send(job: Notice): Promise<Outcome> {
  if (!configured(job.platform)) return 'skip';
  const ctx = await recipient(job);
  if (!ctx) return 'skip';
  const { userId, workspaceId } = ctx;
  const { job: id, lease, widget } = job;
  if (job.kind === 'badge') {
    const badge = await badgeCount(ctx);
    if (badge === undefined) return 'retry';
    const sealed = await notice<string | null>('verify', { job: id, lease });
    return sealed ? deliver(job.platform, decryptToken(sealed), { badge }, { widget }) : 'skip';
  }
  if (job.kind === 'connection') {
    const badge = job.badge ? await badgeCount(ctx) : undefined;
    // Last, so a mailbox reconnected in the meantime stays silent.
    if (!await needsReconnect(ctx, job.mailbox)) return 'skip';
    const sealed = await notice<string | null>('verify', { job: id, lease });
    return sealed ? deliver(job.platform, decryptToken(sealed),
      { notice: { kind: 'connection', userId, workspaceId, mailboxId: job.mailbox! }, job: id, badge, ttl: job.ttl }, { widget }) : 'skip';
  }
  if (job.kind !== 'expiring') return 'skip';
  const badge = job.badge ? await badgeCount(ctx) : undefined;
  const rows = await decidable(ctx, job.approvals);
  if (!rows.length) return 'skip';
  // The first to expire opens. Verify re-reads that one under the live lease.
  const [{ held: { mailbox, ...first }, item, request }] = rows;
  // A reminder about several is about none of their subjects.
  const withPreview = rows.length === 1 && job.preview;
  const names = withPreview ? await assistantNames(ctx, new Map([[item.id, request]])) : undefined;
  const answer = await notice<Released | null>('verify', { job: id, lease, ...first, mailbox, withPreview });
  // Decided at this very moment. The others still deserve their reminder.
  if (!answer) return rows.length > 1 ? 'retry' : 'skip';
  const { token, previewKey } = released(answer);
  const review = { userId, workspaceId, id: first.id, createdAt: first.createdAt, revision: String(first.revision) };
  return deliver(job.platform, decryptToken(token), review,
    { badge, expiring: rows.length, widget, preview: sealPreview(previewKey, review, item.draft, names?.get(item.id)) });
}

// Runs after the approval alerts, on the same wake. Before the migration the
// RPC is missing: the claim fails and nothing else is affected.
export async function drainNotices(platforms: Platform[], deadline: number, limit = 20) {
  for (let i = 0; i < limit && Date.now() < deadline; i++) {
    const job = await notice<Notice | null>('claim', { platforms }).catch(() => null);
    if (!job) return;
    const result = await send(job).catch(error =>
      error instanceof MobileError && error.status < 500 ? 'skip' as const : 'retry' as const);
    if (result !== 'retry')
      await notice('finish', { job: job.job, lease: job.lease, invalid: result === 'invalid' });
  }
}
