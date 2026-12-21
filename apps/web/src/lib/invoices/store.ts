import { createHmac, randomUUID } from 'node:crypto';
import { encryptToken, decryptToken } from '@/lib/crypto';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { canManageWorkspace } from '@/lib/workspace/roles';
import { visibleInboxIds } from '@/lib/inboxes/visibility';
import type { Database } from '@/types/database.types';
import { defaults, plans, requireInput, type Settings, type Plan } from './policy.ts';
import type { InvoiceCandidate } from './engine.ts';

type Tables = Database['public']['Tables'];
export type Collector = Tables['invoice_collectors']['Row'];
export type Document = Tables['invoice_documents']['Row'];
export type Db = ReturnType<typeof createServiceRoleClient>;
export type Config = {
  settings: Settings;
  verified: string[];
  challenge?: { email: string; code: string; expires: number; attempts: number };
  storage: Record<string, string>;
};
export type Payload = { ocrVersion?: number; ocrLanguages?: Settings['ocrLanguages']; item: InvoiceCandidate; delivered: string[] };
export type Job = {
  companyAliases?: string[];
  ocrLanguages?: Settings['ocrLanguages'];
  inboxIds: string[];
  since: string;
  until: string;
  company: string;
  preview: boolean;
  cursor?: string;
  scannedMessages?: number;
};
export const time = (ms = 0) => new Date(Date.now() + ms).toISOString();
export function seal(workspace: string, value: unknown) {
  return encryptToken(JSON.stringify({ workspace, value }));
}
export function open<T>(workspace: string, token: string): T {
  const stored = JSON.parse(decryptToken(token));
  if (stored.workspace !== workspace) throw new Error('Wrong workspace.');
  return stored.value;
}
export function fingerprint(workspace: string, ...parts: string[]) {
  return createHmac('sha256', process.env.ENCRYPTION_KEY!)
    .update(JSON.stringify(['invoice', workspace, ...parts]))
    .digest('hex');
}
export function checked<T>(result: { data: T; error: unknown }) {
  if (result.error) throw new Error('Invoice storage unavailable.');
  return result.data;
}
export async function access(db: Db, workspace: string, user: string) {
  const [member, planResult, visible, mail, cloud] = await Promise.all([
    db
      .from('workspace_members')
      .select('role')
      .eq('workspace_id', workspace)
      .eq('user_id', user)
      .maybeSingle(),
    db.rpc('invoice_plan', { p_workspace: workspace }),
    visibleInboxIds(db, workspace, user),
    db
      .from('inboxes')
      .select('id,email_address')
      .eq('workspace_id', workspace)
      .is('deleted_at', null)
      .is('parked_at', null)
      .eq('status', 'active'),
    db
      .from('cloud_storage_connections')
      .select('id,provider,account_email')
      .eq('workspace_id', workspace)
      .eq('user_id', user)
      .eq('status', 'active'),
  ]);
  const plan = checked(planResult) as Plan;
  if (!canManageWorkspace(checked(member)?.role) || !Object.hasOwn(plans, plan)) return null;
  const inboxes = (checked(mail) ?? [])
    .filter((i) => visible.has(i.id))
    .map((i) => ({ id: i.id, email: i.email_address }));
  const storage = Object.fromEntries(
    (checked(cloud) ?? []).map((c) => [c.provider, c.id + ':' + c.account_email]),
  );
  return { db, workspace, user, plan, inboxes, storage };
}
export type Context = NonNullable<Awaited<ReturnType<typeof access>>>;
export function allowed(c: Context, ids: string[]) {
  return ids.every((id) => c.inboxes.some((i) => i.id === id));
}
export async function collector(c: Context, initialize = false) {
  if (initialize)
    checked(
      await c.db.from('invoice_collectors').upsert(
        {
          workspace_id: c.workspace,
          user_id: c.user,
          config: seal(c.workspace, { settings: defaults, verified: [], storage: {} }),
        },
        { onConflict: 'workspace_id', ignoreDuplicates: true },
      ),
    );
  return checked(
    await c.db.from('invoice_collectors').select('*').eq('workspace_id', c.workspace).maybeSingle(),
  );
}
export function config(row: Collector | null): Config {
  if (!row) return { settings: defaults, verified: [], storage: {} };
  const data = open<Config>(row.workspace_id, row.config);
  data.settings.enabled = row.enabled;
  return data;
}
export async function change(
  c: Context,
  row: Collector,
  update: Tables['invoice_collectors']['Update'],
  interrupt = false,
) {
  let q = c.db
    .from('invoice_collectors')
    .update({ ...update, config_version: randomUUID() })
    .eq('workspace_id', c.workspace)
    .eq('revision', row.revision)
    .eq('config_version', row.config_version);
  if (!interrupt) q = q.lte('lease_until', time());
  requireInput(
    checked(await q.select('workspace_id').maybeSingle()),
    'Collection changed or is busy. Refresh and try again.',
  );
}
export async function event(db: Db, workspace: string, name: string) {
  await db.from('invoice_events').insert({ workspace_id: workspace, event: name });
}
export function scanProgress(row: Collector | null) {
  if (!row?.job) return null;
  const job = open<Job>(row.workspace_id, row.job);
  return { scanned: job.scannedMessages ?? 0, total: null };
}

export async function used(c: Context) {
  const result = await c.db
    .from('invoice_documents')
    .select('id', { head: true, count: 'exact' })
    .eq('workspace_id', c.workspace)
    .eq('counted', true)
    .eq('free_preview', c.plan === 'free')
    .gte('created_at', time().slice(0, 7) + '-01');
  checked(result);
  return result.count ?? 0;
}
// Identical copies are never metered. A possible reissue first counts when
// deliberately selected for send or ZIP, within its original scan month.
// Share the scan lease so two concurrent exports cannot race the plan limit.
export async function countSelected(c: Context, docs: Document[]) {
  const month = time().slice(0, 7) + '-01';
  const pending = docs.filter(d => !d.counted && d.reason === 'possible_duplicate' &&
    d.status !== 'duplicate' && d.created_at >= month);
  if (!pending.length) return;
  requireInput(c.plan !== 'free' && allowed(c, pending.map(d => d.inbox_id)));
  const lease = time(60_000);
  const collectors = () => c.db.from('invoice_collectors');
  const claimed = checked(await collectors().update({ lease_until: lease })
    .eq('workspace_id', c.workspace).lte('lease_until', time()).select('workspace_id').maybeSingle());
  requireInput(claimed, 'Collection is busy. Try again when the scan finishes.');
  try {
    requireInput((await used(c)) + pending.length <= plans[c.plan].limit, 'Monthly document limit reached.');
    checked(await c.db.from('invoice_documents')
      .update({ counted: true, free_preview: false })
      .eq('workspace_id', c.workspace).eq('counted', false)
      .eq('reason', 'possible_duplicate').neq('status', 'duplicate')
      .in('id', pending.map(d => d.id)));
  } finally {
    checked(await collectors().update({ lease_until: time() })
      .eq('workspace_id', c.workspace).eq('lease_until', lease));
  }
}

export function publicItem(
  row: Pick<Document, 'workspace_id' | 'id' | 'inbox_id' | 'payload' | 'status' | 'reason' | 'updated_at'>,
) {
  const { item, delivered } = open<Payload>(row.workspace_id, row.payload);
  return {
    id: row.id,
    inboxId: row.inbox_id,
    sender: item.sender,
    supplier: item.supplier ?? null,
    sourceType:
      item.attachmentId === 'body' ? 'email_body' : item.reason === 'ocr_review' ? 'ocr' : 'attachment',
    filename: item.filename,
    receivedAt: item.date,
    kind: item.kind,
    status: row.status,
    reason: row.reason,
    updatedAt: row.updated_at,
    delivered: delivered.map((key) => JSON.parse(key).value),
    number: item.number,
    amount: item.amount,
    currency: item.currency,
    issueDate: item.issueDate,
    hasFile: !!item.attachmentId,
  };
}
export async function selected(c: Context, ids: string[]) {
  const rows = checked(
    await c.db.from('invoice_documents').select('*').eq('workspace_id', c.workspace).in('id', ids),
  );
  requireInput(
    rows?.length === ids.length &&
      allowed(
        c,
        rows.map((r) => r.inbox_id),
      ),
    'Document unavailable.',
  );
  return rows;
}
export async function pause(c: Context, row: Collector) {
  await change(
    c,
    row,
    { enabled: false, revision: randomUUID(), next_run: null, job: null, error_code: null },
    true,
  );
  await event(c.db, c.workspace, 'paused');
}
