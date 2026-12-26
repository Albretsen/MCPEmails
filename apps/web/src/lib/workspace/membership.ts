import type { SupabaseClient } from '@supabase/supabase-js';
import { viewerScopeList } from '@/lib/api-keys/scopes';
import { exceedsViewerToolScopes } from '@/lib/oauth/grant-role';
import type { Database } from '@/types/database.types';

/**
 * The membership side effects that must happen identically wherever a person
 * stops being a member, or stops being allowed to do what their keys do.
 *
 * WHY THESE LIVE TOGETHER. A workspace member's API keys are a credential that
 * outlives the session that created them: they authenticate straight into the
 * MCP server and keep working until `api_keys.deleted_at` is set. So every
 * change to what a person may do in a workspace has to be mirrored onto the
 * keys they are already holding, or the change is cosmetic. Two paths were
 * getting this wrong in opposite directions:
 *
 *   - Admin removal (DELETE /api/workspaces/members/[userId]) got it right,
 *     but its key-revocation step existed only inside that handler, so the
 *     new self-service "leave workspace" flow had nothing to reuse.
 *   - Demotion (PATCH on the same route) did not do it at all. Demoting an
 *     admin to `viewer` changed one row in workspace_members and nothing else,
 *     leaving every key that person had already minted holding `send:email`
 *     and every other write scope, still fully live through the MCP server.
 *
 * Every function here takes the SERVICE-ROLE client. Setting `deleted_at`
 * moves a row out of its own RLS SELECT policy, which Postgres rejects under a
 * user's RLS context ("new row violates row-level security policy"), and the
 * caller is the wrong identity anyway when an admin is acting on someone else.
 * Callers MUST have established authorization before calling in; nothing here
 * authenticates or authorises.
 */

interface WriteFailure {
  error: { message: string } | null;
}

/**
 * Soft-revoke every one of this member's live API keys in this workspace.
 *
 * Used when the person leaves the workspace entirely, by their own hand or an
 * admin's. Scoped to workspace_id so a member of several workspaces keeps the
 * keys they hold in the ones they are still in.
 */
export async function revokeMemberApiKeys(
  service: SupabaseClient<Database>,
  workspaceId: string,
  userId: string,
): Promise<WriteFailure> {
  return service
    .from('api_keys')
    .update({ deleted_at: new Date().toISOString() })
    .eq('workspace_id', workspaceId)
    .eq('created_by', userId)
    .is('deleted_at', null);
}

/**
 * End every OAuth grant this member holds in this workspace that has not yet
 * become (or no longer has) an api_keys row: pending authorization codes are
 * deleted and refresh-token chains are revoked.
 *
 * Revoking the api_keys row alone is not enough. A code issued minutes before
 * removal would still be redeemable at /api/oauth/token, and a LEGACY refresh
 * chain (api_key_id NULL, from before connections were linked to one key row)
 * has no key to revoke and would mint a brand-new one on its next refresh. The
 * token endpoint now re-checks membership on both grants as well; this is the
 * half that does not depend on that check, and it makes the dashboard state
 * true immediately rather than at the next refresh.
 */
export async function revokeMemberOAuthGrants(
  service: SupabaseClient<Database>,
  workspaceId: string,
  userId: string,
): Promise<WriteFailure> {
  const codes = await service
    .from('oauth_auth_codes')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId);
  if (codes.error) return codes;

  return service
    .from('oauth_refresh_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .is('revoked_at', null);
}

/**
 * End the inbox-host keys that would lose their last mailbox when this
 * member's private mailboxes leave. `move_member_mailboxes_on_leave` empties
 * `inbox_ids` on every key naming one, whoever made it and also when it was
 * revoked long ago, and `directory_explicit_grant` refuses an empty list while
 * `directory_grant` is set. The main product's keys have none.
 */
async function endKeysLeftWithoutMailbox(
  service: SupabaseClient<Database>,
  workspaceId: string,
  userId: string,
): Promise<WriteFailure> {
  const keys = await service
    .from('api_keys')
    .select('id, inbox_ids')
    .eq('workspace_id', workspaceId)
    .not('directory_grant', 'is', null);
  if (keys.error || keys.data.length === 0) return keys;

  // The same mailboxes the function moves or drops.
  const leaving = await service
    .from('inboxes')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('owner_user_id', userId)
    .eq('visibility', 'private')
    .is('deleted_at', null);
  if (leaving.error) return leaving;

  const gone = new Set(leaving.data.map(({ id }) => id));
  const ids = keys.data.filter((key) => key.inbox_ids?.every((id) => gone.has(id))).map(({ id }) => id);
  if (ids.length === 0) return { error: null };

  // Revoked first: a live key is never without its bound.
  const revoked = await service
    .from('api_keys')
    .update({ deleted_at: new Date().toISOString() })
    .in('id', ids)
    .is('deleted_at', null);
  if (revoked.error) return revoked;
  return service.from('api_keys').update({ directory_grant: null }).in('id', ids);
}

/** What happened to the leaving person's mailboxes (MCPE-6). */
export interface MailboxHandover {
  /** The workspace their private mailboxes moved to (theirs), if any moved. */
  targetWorkspaceId: string | null;
  /** True when that workspace had to be created for them. */
  targetCreated: boolean;
  movedInboxIds: string[];
  /** Private copies of an address they already had at home, disconnected. */
  disconnectedDuplicateIds: string[];
  /** Company mailboxes they connected, now owned by the workspace owner. */
  companyInboxesHandedOver: number;
}

export function parseMailboxHandover(raw: unknown): MailboxHandover {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return {
    targetWorkspaceId: typeof r.target_workspace_id === 'string' ? r.target_workspace_id : null,
    targetCreated: r.target_created === true,
    movedInboxIds: ids(r.moved_inbox_ids),
    disconnectedDuplicateIds: ids(r.disconnected_duplicate_ids),
    companyInboxesHandedOver: typeof r.company_inboxes_handed_over === 'number' ? r.company_inboxes_handed_over : 0,
  };
}

/**
 * Remove a member from a workspace: revoke their keys and OAuth grants, move
 * their mailboxes out (private ones go with them, company ones stay and pass
 * to the owner), then drop the membership row. The order matters. Revoking
 * first means a failure part-way through leaves an over-revoked member rather
 * than an ex-member holding live credentials, and the mailbox move runs while
 * they are still a member so no mailbox is ever left with an owner outside
 * the workspace.
 */
export async function removeWorkspaceMember(
  service: SupabaseClient<Database>,
  workspaceId: string,
  userId: string,
): Promise<WriteFailure & { mailboxes?: MailboxHandover }> {
  const revoked = await revokeMemberApiKeys(service, workspaceId, userId);
  if (revoked.error) return revoked;

  const grants = await revokeMemberOAuthGrants(service, workspaceId, userId);
  if (grants.error) return grants;

  const ended = await endKeysLeftWithoutMailbox(service, workspaceId, userId);
  if (ended.error) return { error: ended.error };

  const moved = await service.rpc('move_member_mailboxes_on_leave', {
    p_workspace_id: workspaceId,
    p_user_id: userId,
  });
  if (moved.error) return { error: moved.error };
  const mailboxes = parseMailboxHandover(moved.data);

  const removed = await service
    .from('workspace_members')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId);
  return { error: removed.error, mailboxes };
}

export interface DemotionKeyRevocation {
  /** Ids of the keys that were revoked because a viewer may not hold them. */
  revokedKeyIds: string[];
  error: { message: string } | null;
}

/**
 * Bring a newly-demoted viewer's existing keys back inside the read-only
 * allow-list, by revoking the ones that fall outside it.
 *
 * WHY REVOKE RATHER THAN NARROW. Rewriting a live key's `scopes` down to the
 * viewer allow-list is the tempting alternative and it is the wrong one: the
 * user would still be holding a credential they were handed under a
 * description that no longer matches what it does, in a client config they
 * cannot see the scopes of. Their agent would start failing mid-task with
 * permission errors from a key the dashboard still lists as working. Revoking
 * says the true thing out loud: that credential is gone, mint a new one within
 * what you may now do. Keys already inside the allow-list are untouched, so a
 * demoted member does not lose read access they are still entitled to.
 *
 * The scope filter is applied in JS rather than SQL because `scopes` is a
 * text[] and "contains anything outside this set" has no clean PostgREST
 * expression; the row count here is a handful of keys per member.
 */
export async function revokeApiKeysBeyondViewerScopes(
  service: SupabaseClient<Database>,
  workspaceId: string,
  userId: string,
): Promise<DemotionKeyRevocation> {
  const { data: keys, error: readError } = await service
    .from('api_keys')
    .select('id, scopes')
    .eq('workspace_id', workspaceId)
    .eq('created_by', userId)
    .is('deleted_at', null);

  if (readError) return { revokedKeyIds: [], error: readError };

  // Identity scopes (`openid`, `email`) on an OAuth key are not a write
  // permission, so they do not make a read-only connection over-privileged.
  const overPrivileged = (keys ?? [])
    .filter((k: { scopes: string[] | null }) => exceedsViewerToolScopes(k.scopes))
    .map((k: { id: string }) => k.id);

  if (overPrivileged.length > 0) {
    const { error: writeError } = await service
      .from('api_keys')
      .update({ deleted_at: new Date().toISOString() })
      .in('id', overPrivileged)
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null);

    if (writeError) return { revokedKeyIds: [], error: writeError };
  }

  // The OAuth half: chains and pending codes that would hand the write scopes
  // straight back. Done even when no key was revoked, because a legacy chain or
  // a pending code has no key row for the filter above to find.
  const grants = await revokeOAuthGrantsBeyondViewerScopes(service, workspaceId, userId, overPrivileged);
  if (grants.error) return { revokedKeyIds: overPrivileged, error: grants.error };

  return { revokedKeyIds: overPrivileged, error: null };
}

/**
 * The OAuth side of a demotion to viewer.
 *
 *  - Pending authorization codes carrying a write scope are deleted, so a
 *    consent given minutes before the demotion cannot be redeemed for it.
 *  - Refresh chains carrying a write scope, or hanging off a key that was just
 *    revoked, are revoked. The connection then ends cleanly with invalid_grant
 *    and the client asks the user to reconnect, within what a viewer may hold.
 *
 * Chains already inside the allow-list are left alone, like keys are. The token
 * endpoint also narrows any chain to the grantee's current role on every
 * refresh, so a chain this sweep missed still cannot rotate a write scope.
 */
export async function revokeOAuthGrantsBeyondViewerScopes(
  service: SupabaseClient<Database>,
  workspaceId: string,
  userId: string,
  revokedKeyIds: readonly string[] = [],
): Promise<WriteFailure> {
  const { data: codes, error: codeReadError } = await service
    .from('oauth_auth_codes')
    .select('id, scopes')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId);
  if (codeReadError) return { error: codeReadError };

  const overCodes = (codes ?? [])
    .filter((c: { scopes: string[] | null }) => exceedsViewerToolScopes(c.scopes))
    .map((c: { id: string }) => c.id);
  if (overCodes.length > 0) {
    const { error } = await service.from('oauth_auth_codes').delete().in('id', overCodes);
    if (error) return { error };
  }

  const { data: chains, error: chainReadError } = await service
    .from('oauth_refresh_tokens')
    .select('id, scopes, api_key_id')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .is('revoked_at', null);
  if (chainReadError) return { error: chainReadError };

  const revokedKeys = new Set(revokedKeyIds);
  const overChains = (chains ?? [])
    .filter((c: { scopes: string[] | null; api_key_id: string | null }) =>
      exceedsViewerToolScopes(c.scopes) || (c.api_key_id !== null && revokedKeys.has(c.api_key_id)))
    .map((c: { id: string }) => c.id);
  if (overChains.length === 0) return { error: null };

  return service
    .from('oauth_refresh_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .in('id', overChains)
    .is('revoked_at', null);
}

/** Sentence for the demotion response, naming what a viewer is left with. */
export function demotionRevocationNotice(count: number): string {
  return count === 1
    ? `1 API key was revoked because a viewer may only hold keys scoped to ${viewerScopeList()}.`
    : `${count} API keys were revoked because a viewer may only hold keys scoped to ${viewerScopeList()}.`;
}
