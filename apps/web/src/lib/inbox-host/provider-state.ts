import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { INBOX_STATE_PREFIX } from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';

/**
 * The OAuth `state` of a mailbox sign-in started on the inbox host. The
 * redirects() rule in next.config.js sends exactly this shape to that host. A
 * state from the main product is 43 base64url characters or starts with
 * `task_`, `shared.`, `contacts.`, `calendar.`, `cs.` or the admin-consent
 * prefix, so it can never have it.
 */
const STATE = new RegExp(`^${INBOX_STATE_PREFIX}(switch-)?[0-9a-f]{64}$`);

export function newState(replaceLogin: boolean): string {
  return `${INBOX_STATE_PREFIX}${replaceLogin ? 'switch-' : ''}${randomBytes(32).toString('hex')}`;
}

export function isInboxState(state: string | null | undefined): boolean {
  return !!state && STATE.test(state);
}

export const INBOX_EXISTS_OTHER_LOGIN = 'inbox_exists_other_login';

/**
 * Would saving this sign-in erase a stored login that works today, without the
 * person having chosen that? Asked by the Fastmail and Zoho callbacks. Always
 * false for a sign-in started in the main product, which keeps its behaviour.
 */
export async function replacesStoredLogin(
  db: SupabaseClient<Database>, state: string, workspaceId: string, email: string,
): Promise<boolean> {
  const own = STATE.exec(state);
  if (!own || own[1]) return false;
  const { data, error } = await db.from('inboxes').select('id')
    .eq('workspace_id', workspaceId).eq('email_address', email)
    .is('deleted_at', null).not('imap_password', 'is', null).limit(1);
  return !!error || data.length > 0;
}
