import type { createServiceRoleClient } from '@/lib/supabase/service';
import { welcomeEligible, welcomeFlags, type WelcomeFlags } from '@/lib/onboarding/welcome-checklist';

/**
 * The facts behind the "Welcome to <workspace>" checklist (MCPE-7) for one
 * person in one workspace, read on the server.
 *
 * Two callers, one answer:
 *   - the dashboard page, so the card is in the first paint (or is known not
 *     to show) and nothing below it moves when the page settles;
 *   - GET /api/onboarding/welcome, which the card polls while it waits for
 *     the first call.
 *
 * `db` is the service-role client. Every query is filtered on `workspaceId`
 * AND `userId`, so it never reads a colleague's rows. Anyone not eligible
 * (owner, joined too long ago, dismissed, not a member) gets
 * `{ eligible: false }` and no further query is made.
 */

type Db = ReturnType<typeof createServiceRoleClient>;

export type WelcomeFacts =
  | { eligible: false }
  | {
      eligible: true;
      workspaceId: string;
      workspaceName: string | null;
      role: string;
      flags: WelcomeFlags;
      aiConnected: boolean;
      firstCallAt: string | null;
    };

export const NOT_ELIGIBLE = { eligible: false } as const;

export async function loadWelcomeFacts(
  db: Db,
  input: { userId: string; userMetadata: unknown; workspaceId: string },
): Promise<WelcomeFacts> {
  const { userId, userMetadata, workspaceId } = input;
  const [{ data: membership }, { data: workspace }] = await Promise.all([
    db
      .from('workspace_members')
      .select('role, joined_at')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .maybeSingle(),
    db
      .from('workspaces')
      .select('id, owner_id, display_name')
      .eq('id', workspaceId)
      .is('deleted_at', null)
      .maybeSingle(),
  ]);
  if (!membership || !workspace) return NOT_ELIGIBLE;

  const flags = welcomeFlags(userMetadata, workspaceId);
  const eligible = welcomeEligible({
    role: membership.role,
    isOwner: workspace.owner_id === userId,
    joinedAt: membership.joined_at,
    dismissed: flags.dismissed === true,
  });
  if (!eligible) return NOT_ELIGIBLE;

  const [keys, firstCall] = await Promise.all([
    db
      .from('api_keys')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId)
      .eq('created_by', userId)
      .is('deleted_at', null),
    db
      .from('activity_log')
      .select('created_at')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      // Automation runs log triage_* rows; they are not the person's AI.
      .not('tool_name', 'like', 'triage_%')
      .gte('created_at', membership.joined_at)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  const firstCallAt: string | null = firstCall.data?.created_at ?? null;
  return {
    eligible: true,
    workspaceId,
    workspaceName: workspace.display_name ?? null,
    role: membership.role,
    flags,
    // A first call proves a connection even if the key has since been revoked.
    aiConnected: (keys.count ?? 0) > 0 || Boolean(firstCallAt),
    firstCallAt,
  };
}
