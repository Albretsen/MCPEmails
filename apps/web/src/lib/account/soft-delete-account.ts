/**
 * The teardown behind "Delete account", shared by DELETE /api/user/delete-account
 * (the person's own button) and scripts/erase-account.ts (a verified erasure
 * request through support). One code path, so a support erasure can never do
 * less than the button.
 *
 * What it does, in order (any required step that fails stops it and nothing after
 * runs):
 *   1. Looks up every live workspace the user owns (paged: PostgREST cuts an
 *      unpaged select at 1000 rows without an error).
 *   2. Cancels the user's Stripe subscriptions. If Stripe fails, stops here:
 *      the account stays usable rather than an erased account keeps charging.
 *   3. Revokes the Google grants (Gmail, Calendar, Contacts, Drive), while
 *      tokens still exist, then deletes the calendar, address book and drive
 *      connections and disconnects the private mailboxes the person connected
 *      in other people's workspaces. Which ones: revoke-connections.ts.
 *   4. Per owned workspace: soft-deletes API keys, revokes OAuth refresh
 *      chains, disconnects inboxes and nulls their encrypted credentials,
 *      deletes pending invites, soft-deletes the workspace; then cancels
 *      queued scheduled sends and held approvals.
 *   5. In every workspace: revokes the user's own API keys and refresh chains
 *      and deletes pending auth codes. Then removes every membership row.
 *   6. Bans the auth user (~100 years) and stamps app_metadata.deleted_at
 *      (+ deleted_locale). A trigger copies deleted_at to public.users, which
 *      starts the 30-day purge clock (purge_deleted_accounts(), migration
 *      20261208150000). Verify the stamp before reporting success.
 *
 * It never signs anyone out and never sends email: the callers do that.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';
import type { Database } from '@/types/database.types';
import { selectAllRows } from '@/lib/supabase/paginate';
import { cancelSubscriptionsForDeletedAccount } from '@/lib/stripe/cancel-on-account-delete';
import { deleteConnections, findDoomedConnections, revokeDoomedGoogleGrants, type DoomedConnections } from '@/lib/account/revoke-connections';
import { cancelQueuedMail } from '@/lib/inboxes/teardown';

export interface OwnedWorkspace {
  id: string;
  stripe_customer_id: string | null;
  acquisition_locale: string | null;
}

export type SoftDeleteResult =
  | { ok: true; ownedWorkspaces: OwnedWorkspace[]; deletedAt: string }
  | { ok: false; status: number; error: string; log: string };

export async function softDeleteAccount(params: {
  service: SupabaseClient<Database>;
  stripe: Stripe;
  userId: string;
  /** Locale for the later erasure email, stored in app_metadata. */
  locale?: string | null;
  /** Log label, e.g. 'delete-account' or 'erase-account'. */
  label?: string;
  now?: Date;
}): Promise<SoftDeleteResult> {
  const { service, userId } = params;
  const label = params.label ?? 'delete-account';
  const now = (params.now ?? new Date()).toISOString();

  // 1. Every live workspace the user owns.
  const { data: ownedWorkspaces, error: workspaceError } = await selectAllRows<OwnedWorkspace>((from, to) =>
    service
      .from('workspaces')
      .select('id, stripe_customer_id, acquisition_locale')
      .eq('owner_id', userId)
      .is('deleted_at', null)
      // Total order: OFFSET paging over an unordered read may repeat or skip
      // rows, and a skipped workspace keeps its credentials.
      .order('id', { ascending: true })
      .range(from, to),
  );
  if (workspaceError) {
    return { ok: false, status: 500, error: 'Failed to look up account data.', log: `workspace lookup failed: ${workspaceError.message}` };
  }
  const ownedIds = ownedWorkspaces.map((w) => w.id);

  // 2. Stop billing before anything is torn down. The customer is user-level
  //    (user_billing); the legacy per-workspace column is read too.
  const { data: billing, error: billingError } = await service
    .from('user_billing')
    .select('stripe_customer_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (billingError) {
    return {
      ok: false,
      status: 500,
      error: 'Could not check your subscription, so your account was not deleted. Please try again.',
      log: `billing lookup failed: ${billingError.message}`,
    };
  }
  const customerIds = [billing?.stripe_customer_id, ...ownedWorkspaces.map((w) => w.stripe_customer_id)].filter(
    (id): id is string => typeof id === 'string' && id.length > 0,
  );
  try {
    await cancelSubscriptionsForDeletedAccount(params.stripe, customerIds);
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: 'Could not cancel your subscription, so your account was not deleted. Please try again or contact support.',
      log: `subscription cancel failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // 3. Google grants, while the encrypted tokens still exist (best effort),
  //    then the tokens themselves (required). Before the workspaces go, so a
  //    retry after a failure still finds everything.
  let doomed: DoomedConnections;
  try {
    doomed = await findDoomedConnections(service, userId, ownedIds);
  } catch (err) {
    return { ok: false, status: 500, error: 'Failed to delete account data. Please try again.', log: `connection lookup failed: ${(err as Error).message}` };
  }
  await revokeDoomedGoogleGrants(service, doomed, label);
  const connectionError = await deleteConnections(service, doomed, now, label);
  if (connectionError) {
    return { ok: false, status: 500, error: 'Failed to delete account data. Please try again.', log: `connection teardown failed: ${connectionError.message}` };
  }

  // 4. Owned workspaces.
  if (ownedIds.length > 0) {
    const results = await Promise.all([
      service.from('api_keys').update({ deleted_at: now, updated_at: now }).in('workspace_id', ownedIds).is('deleted_at', null),
      service.from('oauth_refresh_tokens').update({ revoked_at: now }).in('workspace_id', ownedIds).is('revoked_at', null),
      service
        .from('inboxes')
        .update({
          deleted_at: now,
          status: 'revoked',
          updated_at: now,
          oauth_access_token: null,
          oauth_refresh_token: null,
          imap_password: null,
        })
        .in('workspace_id', ownedIds)
        .is('deleted_at', null),
      service.from('workspace_invites').delete().in('workspace_id', ownedIds),
      service.from('workspaces').update({ deleted_at: now, updated_at: now }).in('id', ownedIds),
    ]);
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      return { ok: false, status: 500, error: 'Failed to delete account data. Please try again.', log: `teardown failed: ${failed.error.message}` };
    }
    await cancelQueuedMail(service, { workspaceIds: ownedIds }, label);
  }

  // 5. The user's own credentials in every workspace, owned or not. Before the
  //    membership rows go, so a failure leaves an over-revoked member, never an
  //    ex-member with live keys.
  {
    const results = await Promise.all([
      service.from('api_keys').update({ deleted_at: now, updated_at: now }).eq('created_by', userId).is('deleted_at', null),
      service.from('oauth_refresh_tokens').update({ revoked_at: now }).eq('user_id', userId).is('revoked_at', null),
      service.from('oauth_auth_codes').delete().eq('user_id', userId),
    ]);
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      return { ok: false, status: 500, error: 'Failed to delete account data. Please try again.', log: `credential revocation failed: ${failed.error.message}` };
    }
  }
  const { error: membershipError } = await service.from('workspace_members').delete().eq('user_id', userId);
  if (membershipError) {
    return { ok: false, status: 500, error: 'Failed to delete account. Please try again.', log: `membership removal failed: ${membershipError.message}` };
  }

  // 6. Ban + stamp. deleted_locale is read by _erase_account() for the
  //    erasure email 30 days later.
  const appMetadata: Record<string, string> = { deleted_at: now };
  if (params.locale) appMetadata.deleted_locale = params.locale;
  // The user can retry if the ban fails. Earlier steps only process live
  // workspaces and subscriptions. Do not sign out or send a receipt yet.
  try {
    const { error } = await service.auth.admin.updateUserById(userId, {
      ban_duration: '876600h',
      app_metadata: appMetadata,
    });
    if (error) throw error;
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Account deletion could not be completed. Some data may already be removed. Please retry or contact support.',
      log: 'auth ban and deletion stamp request failed',
    };
  }

  // The trigger runs in the auth transaction. A successful admin request
  // alone does not prove the purge job will find the public user.
  const { data: user, error } = await service.from('users').select('deleted_at').eq('id', userId).maybeSingle();
  if (error || !user?.deleted_at) {
    return {
      ok: false,
      status: 500,
      error: 'We could not verify your data erasure request. Please contact support.',
      log: 'could not verify public.users.deleted_at after auth ban',
    };
  }
  return { ok: true, ownedWorkspaces, deletedAt: now };
}
