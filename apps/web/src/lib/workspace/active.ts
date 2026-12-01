import { cookies } from 'next/headers';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';

/**
 * Name of the cookie that stores the user's currently-selected workspace.
 *
 * A user may belong to several workspaces (their own + any they were invited
 * to). Mutations that need a single target (connecting an inbox, creating an
 * API key) resolve "the active workspace" from this cookie, falling back to
 * the user's first workspace when it is absent or stale.
 */
export const ACTIVE_WORKSPACE_COOKIE = 'mcpe_active_ws';

/**
 * Resolves the workspace a request should act on for the given user.
 *
 * 1. If the active-workspace cookie is set AND the user is still a member of
 *    that live workspace, use it.
 * 2. Otherwise fall back to the user's OLDEST live workspace (by
 *    workspaces.created_at), which is exactly what the dashboard page shows
 *    when there is no cookie (app/dashboard/[[...section]]/page.js).
 *
 * The fallback used to be the earliest-JOINED membership. For an invited
 * member that is their own signup workspace, while the page showed the older
 * team workspace, so APIs such as Security > Team changes answered for a
 * different workspace than the one on screen (found 2026-12-01).
 *
 * Returns null only when the user belongs to no live workspace at all.
 */
export async function resolveActiveWorkspaceId(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<string | null> {
  const cookieStore = await cookies();
  const preferred = cookieStore.get(ACTIVE_WORKSPACE_COOKIE)?.value ?? null;
  return loadActiveWorkspaceId(supabase, userId, preferred);
}

/**
 * The same rule, for any client (service role included: membership is
 * matched explicitly, never left to RLS) and an explicit cookie value.
 */
export async function loadActiveWorkspaceId(
  client: SupabaseClient<Database>,
  userId: string,
  preferred: string | null,
): Promise<string | null> {
  const { data: memberships } = await client
    .from('workspace_members')
    .select('workspace_id, joined_at')
    .eq('user_id', userId)
    .order('joined_at', { ascending: true })
    .limit(200);
  const ids = (memberships ?? []).map((m) => m.workspace_id);
  if (ids.length === 0) return null;

  // A failed or empty workspace read falls back to the membership order
  // (the old rule), so a read problem never leaves a member with no workspace.
  const byMembership = () => (preferred && ids.includes(preferred) ? preferred : ids[0]) ?? null;
  try {
    const { data: workspaces, error } = await client
      .from('workspaces')
      .select('id, created_at')
      .in('id', ids)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });
    if (error || !workspaces || workspaces.length === 0) return byMembership();
    return pickActiveWorkspaceId(workspaces, preferred);
  } catch {
    return byMembership();
  }
}

/** Pure: the cookie's workspace if it is among `live`, else the oldest. */
export function pickActiveWorkspaceId(
  live: ReadonlyArray<{ id: string; created_at: string | null }>,
  preferred: string | null,
): string | null {
  if (preferred && live.some((w) => w.id === preferred)) return preferred;
  const oldest = [...live].sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))[0];
  return oldest?.id ?? null;
}
