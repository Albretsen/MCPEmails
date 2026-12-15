import 'server-only';
import { contactHost, getRollout, rolloutPolicy } from '../../../../../supabase/functions/mcp-server/contacts/rollout.ts';
import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { canOperateWorkspace, fetchWorkspaceRole } from '@/lib/workspace/roles';
import { activeKeys } from './policy.mjs';

const appUrl = process.env.NEXT_PUBLIC_APP_URL;
export const supportedHost = contactHost(appUrl);
export const callback = appUrl + '/auth/outlook/callback';
export const googleCallback = appUrl + '/auth/gmail/callback';

export function recordContactAudit(ctx, kind) {
  return recordWorkspaceAuditEvent(ctx.db, {
    workspaceId: ctx.owner.workspace_id, actorUserId: ctx.owner.user_id, kind,
  });
}

// Recheck membership and the current rollout on every action and OAuth return.
// Keep owner-scoped disconnect available even after a rollout pause or downgrade.
export async function context() {
  if (!supportedHost) return null;
  const client = await createClient();
  const {data: {user}} = await client.auth.getUser();
  if (!user) return null;
  const workspace = await resolveActiveWorkspaceId(client, user.id);
  if (!workspace) return null;
  const db = createServiceRoleClient();
  const [role, rollout] = await Promise.all([
    fetchWorkspaceRole(db, workspace, user.id),
    process.env.CONTACTS_ENABLED === 'true' ? getRollout(db, workspace) : rolloutPolicy(null, workspace),
  ]);
  if (!role) return null;
  const owner = {workspace_id: workspace, user_id: user.id};
  const operator = canOperateWorkspace(role);
  const {data} = operator && rollout.contactProviders.length
    ? await db.from('api_keys').select('id,name,key_prefix,expires_at,scopes')
      .eq('workspace_id', workspace).eq('created_by', user.id).is('deleted_at', null)
    : {data: []};
  return {owner, db, operator, rollout, keys: activeKeys(data ?? [], rollout.contactWrites)};
}
