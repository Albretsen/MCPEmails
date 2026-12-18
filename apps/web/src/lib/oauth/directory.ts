import { isStaging } from '@/lib/env/app-env';
import { zohoOAuthConfigured } from '@/lib/email-providers/zoho-oauth';
import { DIRECTORY_CLIENT, directoryInbox } from '../../../../../supabase/functions/mcp-server/directory-inbox.ts';
import { createServiceRoleClient } from '@/lib/supabase/service';

export { DIRECTORY_CLIENT };

export function directoryZohoEnabled() {
  return zohoOAuthConfigured() && (isStaging() || process.env.CLAUDE_DIRECTORY_ZOHO === 'verified');
}

// Input IDs have already passed the signed-in user's RLS query. Read encrypted
// credential fields only on the server and return IDs only to the page.
export async function directoryIds(workspace: string, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const { data, error } = await createServiceRoleClient().from('inboxes')
    .select('id, provider, imap_host, imap_password, oauth_refresh_token')
    .eq('workspace_id', workspace).eq('status', 'active').is('deleted_at', null)
    .is('parked_at', null).in('id', ids);
  if (error) return new Set<string>();
  return new Set((data ?? []).filter(directoryInbox).map(row => row.id));
}
