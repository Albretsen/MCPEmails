import { createClient } from '@/lib/supabase/server';
import { getCache } from '@vercel/functions';
import { connectionId, readMarker } from './assistant-attempt';
import type { MobileContext } from './auth';

// This transient receipt is only a hint to dismiss the browser. Its cache
// key binds it to the particular native session that started the handoff.
// Never store the address, credential, user id or mailbox id in the cache.
function receipts() {
  return getCache({ namespace: 'mobile-inbox-v1', keyHashFunction: id => id });
}

export async function recordInbox(raw: string, user: string, workspace: string, address: string) {
  const marker = readMarker(raw);
  if (!marker || marker.user !== user || marker.workspace !== workspace) return;
  const client = await createClient();
  const { data, error } = await client.auth.getClaims();
  const claims = data?.claims;
  if (error || claims?.sub !== user || claims.role !== 'authenticated' ||
      !claims.session_id || claims.session_id !== (marker.web ? marker.source : marker.session)) return;
  const key = connectionId(user, workspace, 'inbox:' + marker.session + ':' + marker.attempt);
  const digest = connectionId(user, workspace, 'address:' + address.trim().toLowerCase());
  await receipts().set(key, { digest, expires: marker.expires }, { ttl: 300, name: 'Inbox setup' });
}

export async function verifiedMailbox(ctx: MobileContext & { sessionId: string }, attempt: string) {
  const { userId, workspaceId, sessionId, inboxIds, db } = ctx;
  if (!inboxIds.length || !/^[\w-]{43}$/.test(attempt)) return;
  const key = connectionId(userId, workspaceId, 'inbox:' + sessionId + ':' + attempt);
  const receipt = await receipts().get(key) as { digest: string; expires: number } | undefined;
  if (!receipt || !Number.isSafeInteger(receipt.expires) || receipt.expires <= Date.now()) return;
  const { data, error } = await db.from('inboxes').select('id,email_address').eq('workspace_id', workspaceId)
    .in('id', inboxIds).eq('status', 'active').is('deleted_at', null).is('parked_at', null);
  if (error) return;
  return data.find(box => connectionId(userId, workspaceId, 'address:' + box.email_address.trim().toLowerCase()) === receipt.digest)?.id;
}
