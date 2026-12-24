import { alertOperation } from './device-alert';
import { productionWakeSecret } from './deployment';
import { createHash } from 'node:crypto';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { directStagingReady } from '@/lib/deploy/direct-staging';
import { managedStagingReady } from '@/lib/env/app-env';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { mobileContext, MobileError } from './auth';
import { loadRevision } from './approvals';
import { badgeCount, drainNotices, recipient } from './notices';
import { configured, deliver, type Platform, type Review } from './providers';

export function managedWakeSecret() {
  const secret = process.env.MOBILE_PUSH_WAKE_SECRET;
  return managedStagingReady() && process.env.MOBILE_MANAGED_PUSH === 'enabled' &&
    secret && /^[a-zA-Z0-9_-]{32,128}$/.test(secret) ? secret : productionWakeSecret();
}

export function pushReady() {
  return directStagingReady() || !!managedWakeSecret();
}

type Operation = 'register' | 'remove' | 'claim' | 'verify' | 'finish';
type PushDB = {
  rpc(name: 'mobile_push', params: { p_operation: Operation; p_data: object }):
    PromiseLike<{ data: unknown; error: unknown }>;
};
// One phone, several workspaces. Each keeps its own registration, so claims,
// leases, reminders and membership checks stay per workspace. The same call
// removes whatever another account or an earlier session left on this phone.
async function follow(params: object) {
  if (!pushReady()) throw new MobileError(404);
  const db = createServiceRoleClient() as unknown as {
    rpc(name: 'mobile_push_follow', params: { p_data: object }): PromiseLike<{ error: unknown }>;
  };
  if ((await db.rpc('mobile_push_follow', { p_data: params })).error) throw new MobileError(503);
}

async function push<T>(operation: Operation, params: object): Promise<T> {
  if (!pushReady()) throw new MobileError(404);
  const db = createServiceRoleClient() as unknown as PushDB;
  const result = await db.rpc('mobile_push', { p_operation: operation, p_data: params });
  if (result.error) throw new MobileError(503);
  return result.data as T;
}

// Build 11 and older send four fields and get approval alerts only. Later
// builds list what they can show. Names this server does not know are dropped,
// so a newer app can register here.
const known = ['expiring', 'connection', 'badge'];
function capabilities(value: unknown) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20 ||
      !value.every(name => typeof name === 'string' && /^[a-z]{1,32}$/.test(name))) throw new MobileError(400);
  return known.filter(name => value.includes(name));
}

export function device(input: unknown) {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== ('capabilities' in input ? 5 : 4)) throw new MobileError(400);
  const { platform, token, installationId, workspaceId, ...rest } = input as Record<string, unknown>;
  if (typeof workspaceId !== 'string' || typeof installationId !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(installationId)
    || (platform !== 'ios' && platform !== 'android') || typeof token !== 'string'
    || !(platform === 'ios' ? /^(?:[0-9a-f]{2}){32,128}$/i : /^[a-zA-Z0-9_:\-]{32,2048}$/).test(token))
    throw new MobileError(400);
  return { workspaceId, capabilities: capabilities(rest.capabilities), installation: installationId, platform: platform as Platform, token: platform === 'ios' ? token.toLowerCase() : token };
}

export async function registerDevice(ctx: Awaited<ReturnType<typeof mobileContext>>, body: unknown, remove: boolean) {
  const { installation, platform, token, workspaceId, capabilities } = device(body);
  // A stale snapshot must never enable push in a different workspace.
  if (!remove && workspaceId !== ctx.workspaceId) throw new MobileError(409);
  const params = { installation, user: ctx.userId, session: ctx.sessionId };
  const ready = configured(platform);
  if (remove) await push('remove', params);
  else if (ready) {
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    const phone = hash(platform + '/' + token);
    const registration = { ...params, platform, workspace: ctx.workspaceId,
      ...(capabilities.length ? { capabilities } : {}), ciphertext: encryptToken(token) };
    // An app that names no workspace has one registration per phone, as before.
    if (ctx.selected) await follow({ ...registration, phone, fingerprint: hash(phone + '/' + ctx.workspaceId) });
    else await push('register', { ...registration, fingerprint: phone });
  }
  return { user: { id: ctx.userId }, workspaceId: ctx.workspaceId, ready };
}

type Job = Omit<Review, 'revision'> & { revision: number; job: string; lease: string; platform: Platform; mailbox: string; badge?: boolean; followed?: boolean };

async function send(job: Job) {
  if (!configured(job.platform)) return 'skip';
  const ctx = await recipient(job);
  if (!ctx) return 'skip';
  const { item } = await loadRevision(ctx, { ...job, mailboxId: job.mailbox });
  if (!item.canDecide) return 'skip';
  // Quiet time suppresses only this device's push. No delayed replay.
  if (await alertOperation({ action: 'quiet', job: job.job, lease: job.lease, mailbox: job.mailbox })) return 'skip';
  const badge = job.badge ? await badgeCount(ctx) : undefined;
  // Fetch the sealed token only after eligibility checks. Logout or replacement
  // cascades through the device FK, invalidating the lease.
  const sealed = await push<string | null>('verify', job);
  if (!sealed) return 'skip';
  return deliver(job.platform, decryptToken(sealed), { ...job, revision: String(job.revision) }, { badge });
}

export async function drain() {
  const platforms = (['ios', 'android'] as const).filter(configured);
  if (!pushReady() || !platforms.length) return;
  const deadline = Date.now() + 35_000;
  for (let i = 0; i < 20 && Date.now() < deadline; i++) {
    const job = await push<Job | null>('claim', { platforms });
    if (!job) break;
    const result = await send(job).catch(error =>
      error instanceof MobileError && error.status < 500 ? 'skip' : 'retry');
    // Transient failure leaves the job leased until the retry window.
    if (result !== 'retry') await push('finish', { job: job.job, lease: job.lease, invalid: result === 'invalid' });
  }
  await drainNotices(platforms, deadline);
}

export function startPushWorker() {
  if (!directStagingReady() || !(configured('ios') || configured('android'))) return;
  const runtime = globalThis as typeof globalThis & { mobileWorker?: boolean };
  if (runtime.mobileWorker) return;
  runtime.mobileWorker = true;
  async function cycle() {
    const delay = await drain().then(() => 2000, () => 30000);
    setTimeout(cycle, delay).unref();
  }
  void cycle();
}
