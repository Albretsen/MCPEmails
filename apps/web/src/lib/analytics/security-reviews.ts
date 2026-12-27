import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { isInternalAccount } from './internal-accounts.ts';

type Inquiry = Pick<Database['public']['Tables']['support_tickets']['Row'],
  'email' | 'source' | 'workspace_id' | 'created_at'>;
type Workspace = { id: string; ownerEmail: string | null; paidAt: string | null };
const address = (email: string) => email.trim().toLowerCase();

// A later signed-in ticket can identify the workspace even if the first
// question was anonymous. Keep the first inquiry and first checkout across
// all exact matches. Never infer a match from a domain, plus tag or company.
export function securityReviewSummary(
  inquiries: Inquiry[], workspaces: Workspace[], internal: ReadonlySet<string>,
) {
  const byId = new Map(workspaces.map(w => [w.id, w]));
  const ownerCheckout = new Map<string, number>();
  for (const w of workspaces) {
    if (!w.ownerEmail || !w.paidAt || isInternalAccount(w.ownerEmail, internal)) continue;
    const key = address(w.ownerEmail);
    ownerCheckout.set(key, Math.min(Date.parse(w.paidAt), ownerCheckout.get(key) ?? Infinity));
  }

  const people = new Map<string, { asked: number; paid: number }>();
  let tickets = 0;
  for (const ticket of inquiries) {
    const email = address(ticket.email);
    if (!email || isInternalAccount(email, internal)) continue;
    const workspace = ticket.workspace_id ? byId.get(ticket.workspace_id) : undefined;
    if (workspace && isInternalAccount(workspace.ownerEmail, internal)) continue;
    const paid = ticket.source === 'form_signed_out'
      ? ownerCheckout.get(email) ?? Infinity
      : workspace?.paidAt ? Date.parse(workspace.paidAt) : Infinity;
    const previous = people.get(email);
    people.set(email, {
      asked: Math.min(Date.parse(ticket.created_at), previous?.asked ?? Infinity),
      paid: Math.min(paid, previous?.paid ?? Infinity),
    });
    tickets++;
  }

  let prior = 0;
  let later = 0;
  for (const { asked, paid } of people.values()) {
    if (paid <= asked) prior++;
    else if (Number.isFinite(paid)) later++;
  }
  return { tickets, contacts: people.size, prior, later, unmatched: people.size - prior - later };
}

async function pages<T>(get: (start: number, end: number) =>
  PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await get(rows.length, rows.length + 499);
    if (error || !data) throw new Error('Report unavailable');
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

/** Admin only. Keep addresses out of database request URLs and page props. */
export async function loadSecurityReviews(db: SupabaseClient<Database>, now = new Date()) {
  const start = new Date(now.getTime() - 90 * 86_400_000).toISOString();
  const tickets = await pages((lo, hi) => db.from('support_tickets')
    .select('email,source,workspace_id,created_at')
    .eq('context->>from', 'trust').eq('context->>code', 'security-review')
    .in('source', ['form_signed_in', 'form_signed_out'])
    .gte('created_at', start).lte('created_at', now.toISOString())
    .order('created_at').order('id').range(lo, hi));
  if (!tickets.length) return securityReviewSummary([], [], new Set());
  const internal = new Set((await pages((lo, hi) => db.from('internal_accounts')
    .select('email').order('email').range(lo, hi))).map(row => address(row.email)));
  const external = tickets.filter(t => !isInternalAccount(t.email, internal));
  if (!external.length) return securityReviewSummary([], [], internal);

  const ids = new Set(external.flatMap(t => t.workspace_id ? [t.workspace_id] : []));
  const needOwners = external.some(t => t.source === 'form_signed_out');
  if (!needOwners && !ids.size) return securityReviewSummary(external, [], internal);
  const paid = await pages((lo, hi) => {
    const query = db.from('billing_funnel_by_workspace').select('workspace_id,paid_at')
      .lte('paid_at', now.toISOString()).order('workspace_id');
    return (needOwners || ids.size > 100 ? query : query.in('workspace_id', [...ids])).range(lo, hi);
  });
  const paidById = new Map(paid.map(row => [row.workspace_id, row.paid_at]));
  if (needOwners) for (const row of paid) if (row.workspace_id) ids.add(row.workspace_id);
  const workspaceIds = [...ids];
  const workspaces: Workspace[] = [];
  for (let i = 0; i < workspaceIds.length; i += 100) {
    const { data, error } = await db.from('workspaces')
      .select('id, users!workspaces_owner_id_fkey(email)').in('id', workspaceIds.slice(i, i + 100));
    if (error || !data) throw new Error('Report unavailable');
    for (const row of data) {
      workspaces.push({ id: row.id, ownerEmail: row.users?.email ?? null, paidAt: paidById.get(row.id) ?? null });
    }
  }
  return securityReviewSummary(external, workspaces, internal);
}
