import type { Database } from '@/types/database.types';
import { inboxHealth } from '@/lib/inboxes/health';
import { canManageMailbox } from '@/lib/workspace/roles';
import type { MobileContext } from './auth.ts';

type Tables = Database['public']['Tables'];
type Box = Pick<Tables['inboxes']['Row'], 'id' | 'provider' | 'status' | 'last_error' | 'visibility' | 'owner_user_id'>;

// Rules stopped by the engine because this mailbox could not be used.
const stopped = /^Automatically disabled .* Last error: (?:inbox_unavailable|search_failed)\./;

/** The web's rule for a broken inbox. A refused password leaves `status`
 * active, so released apps are given 'error' to show the same truth. */
export function connectionStatus(box: Pick<Box, 'provider' | 'status' | 'last_error'>) {
  return inboxHealth(box) === 'ok' ? box.status : 'error';
}

/** What is on hold for each broken mailbox. The provider's error text never
 * leaves the server. Counts are left out when they cannot be read in full. */
export async function readConnections(ctx: MobileContext, boxes: Box[]) {
  const broken = boxes.filter(box => inboxHealth(box) !== 'ok');
  const ids = broken.map(box => box.id);
  if (!ids.length) return new Map<string, never>();
  const [sends, rules] = await Promise.all([
    ctx.db.from('scheduled_sends').select('inbox_id', { count: 'exact' })
      .eq('workspace_id', ctx.workspaceId).in('inbox_id', ids).eq('status', 'pending').is('sent_at', null),
    ctx.db.from('triage_rules').select('inbox_id,enabled,paused_until,disabled_reason', { count: 'exact' })
      .eq('workspace_id', ctx.workspaceId).in('inbox_id', ids).is('deleted_at', null),
  ]);
  const complete = (r: { error: unknown; count: number | null; data: unknown[] | null }) => !r.error && r.count === r.data?.length;
  const now = Date.now();
  return new Map(broken.map(box => {
    const own = complete(rules) ? rules.data!.filter(rule => rule.inbox_id === box.id) : undefined;
    return [box.id, {
      state: inboxHealth(box),
      canReconnect: canManageMailbox(ctx.role, box, ctx.userId),
      scheduled: complete(sends) ? sends.data!.filter(send => send.inbox_id === box.id).length : undefined,
      automations: own?.filter(rule => rule.enabled && !(rule.paused_until && Date.parse(rule.paused_until) > now)).length,
      stopped: own?.filter(rule => !rule.enabled && stopped.test(rule.disabled_reason ?? '')).length,
    }];
  }));
}
