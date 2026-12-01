import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';

/**
 * A permanent bounce of an invite email flags the pending invite (MCPE-8), so
 * the Members page shows "Email bounced" instead of an invite that looks sent.
 * Matched on the Resend id stored by the invite routes. Never throws: the
 * webhook's own job (suppression) must not depend on this.
 *
 * Returns how many invites were flagged (0 or 1 in practice).
 */
export async function markInviteBounced(
  service: SupabaseClient<Database>,
  emailId: string,
): Promise<number> {
  try {
    const { data, error } = await service
      .from('workspace_invites')
      .update({ email_status: 'bounced', email_error: 'hard_bounce' })
      .eq('email_message_id', emailId)
      .is('accepted_at', null)
      .select('id');
    if (error) {
      console.error('[invite-bounce] update failed:', error.message);
      return 0;
    }
    return Array.isArray(data) ? data.length : 0;
  } catch (err) {
    console.error('[invite-bounce] update threw:', err instanceof Error ? err.message : String(err));
    return 0;
  }
}
