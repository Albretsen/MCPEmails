import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { parkAboveCap } from '@/lib/billing/parking';
import { resolvePlanLimits } from '@/lib/stripe/plans';

type Db = SupabaseClient<Database>;

/**
 * After a leaver's personal mailboxes moved into a workspace they own
 * (move_member_mailboxes_on_leave), keep that workspace inside its plan's
 * inbox cap the same way a downgrade does: the mailboxes above the cap are
 * PARKED (credentials kept, nothing deleted, back on upgrade or swap), never
 * deleted. Before this, a Free workspace could end up "3 of 1" with every
 * mailbox live (found on staging 2026-12-01).
 *
 * The mailboxes that were already there rank first, so moving in never
 * displaces the person's own active mailbox; the moved ones fill any free
 * slots, then park.
 *
 * The cap mirrors effective_workspace_plan(), which only answers for the
 * caller's own workspaces and so cannot be used from the remove-member route:
 * comped grant (counts as pro), the inbox grandfather, the Pro cap switch and
 * its per-workspace exemption, and a referral month on Free (counts as
 * Personal). Any failed read parks nothing: an uncertain read must never take
 * a mailbox away.
 *
 * Service-role client. Never throws. Returns the ids it parked.
 */
export async function parkMovedMailboxes(
  service: Db,
  targetWorkspaceId: string | null,
  movedInboxIds: readonly string[],
): Promise<string[]> {
  if (!targetWorkspaceId || movedInboxIds.length === 0) return [];
  try {
    const cap = await inboxCapForWorkspace(service, targetWorkspaceId);
    if (cap === null) return [];

    const { data: live, error } = await service
      .from('inboxes')
      .select('id, created_at')
      .eq('workspace_id', targetWorkspaceId)
      .is('deleted_at', null)
      .is('parked_at', null)
      .order('created_at', { ascending: true });
    if (error) {
      console.error('[park-moved] inbox read failed; nothing parked:', error.message);
      return [];
    }
    const moved = new Set(movedInboxIds);
    const preferred = [
      ...(live ?? []).filter((row) => !moved.has(row.id)).map((row) => row.id),
      ...(live ?? []).filter((row) => moved.has(row.id)).map((row) => row.id),
    ];
    const result = await parkAboveCap(service, targetWorkspaceId, cap, preferred, { label: 'member_left' });
    return result.newlyParked;
  } catch (err) {
    console.error('[park-moved] failed, swallowed:', err instanceof Error ? err.message : String(err));
    return [];
  }
}

/** The workspace's inbox cap, null when unlimited or unknown. Exported for tests. */
export async function inboxCapForWorkspace(service: Db, workspaceId: string): Promise<number | null> {
  const { data: workspace, error: wsError } = await service
    .from('workspaces')
    .select('plan, owner_id, pro_unlimited_inboxes_exempt')
    .eq('id', workspaceId)
    .is('deleted_at', null)
    .maybeSingle();
  if (wsError || !workspace) return null;

  const [entitlements, proCap] = await Promise.all([
    service
      .from('user_usage_entitlements')
      .select('kind, unlimited_inboxes, expires_at, referral_personal_until')
      .eq('user_id', workspace.owner_id),
    service.from('pricing_switches').select('enabled').eq('key', 'pro_inbox_cap').maybeSingle(),
  ]);
  if (entitlements.error || proCap.error) return null;

  const now = Date.now();
  const rows = entitlements.data ?? [];
  const live = (expires: string | null) => !expires || new Date(expires).getTime() > now;
  const compedScale = rows.some((r) => r.kind === 'comped_scale' && live(r.expires_at));
  const unlimitedInboxes = rows.some((r) => r.unlimited_inboxes === true);
  const referralPersonal =
    workspace.plan === 'free' &&
    !compedScale &&
    rows.some((r) => r.referral_personal_until != null && new Date(r.referral_personal_until).getTime() > now);
  const proUnlimitedInboxes = workspace.pro_unlimited_inboxes_exempt === true || proCap.data?.enabled !== true;

  const limits = resolvePlanLimits(referralPersonal ? 'personal' : workspace.plan, {
    compedScale,
    unlimitedInboxes,
    proUnlimitedInboxes,
  });
  return Number.isFinite(limits.maxInboxes) ? limits.maxInboxes : null;
}
