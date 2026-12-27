import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { resolveEffectiveWorkspacePlan } from '@/lib/plans/effective-plan';
import { isProFeaturePlan } from '@/lib/plans/pro-features';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { canManageWorkspace, fetchWorkspaceRole } from '@/lib/workspace/roles';
import { guardHttpHost } from '@/lib/email/host-guard';
import { publicHost } from '../../../../../supabase/functions/mcp-server/newsletters/links.ts';
import {
  readNewsletterPolicy,
  type NewsletterPolicy,
} from '../../../../../supabase/functions/mcp-server/newsletters/rollout.ts';
import type { Deps, Person } from '../../../../../supabase/functions/mcp-server/newsletters/core.ts';

/** What the shared newsletter code needs from the web app. */
export function newsletterDeps(): Deps {
  return {
    db: createServiceRoleClient() as unknown as Deps['db'],
    encrypt: async (text) => encryptToken(text),
    decrypt: async (text) => decryptToken(text),
    fetch: (input, init) => fetch(input, init),
    now: () => new Date(),
    appUrl: (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, ''),
    env: (name) => process.env[name],
    hostAllowed: publicHost(guardHttpHost),
  };
}

export interface NewsletterContext {
  deps: Deps;
  policy: NewsletterPolicy;
  person: Person;
  user: { id: string; email: string };
  /** Owner or admin: connects, changes settings, approves, rejects, cancels. */
  canManage: boolean;
  /** Pro or Business. A smaller plan can still read, see results and cancel. Null: the plan could not be read, so nobody is told to upgrade. */
  planAllows: boolean | null;
}

/**
 * Who is asking and what they may do, checked anew on every request. Null means
 * "there is nothing here": not signed in, not a member, or newsletters are off
 * for the workspace. Callers answer all three the same way.
 */
export async function newsletterContext(workspaceId?: string): Promise<NewsletterContext | null> {
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return null;
  const workspace = workspaceId ?? (await resolveActiveWorkspaceId(client, user.id));
  if (!workspace) return null;
  const deps = newsletterDeps();
  const [role, policy, plan] = await Promise.all([
    fetchWorkspaceRole(createServiceRoleClient(), workspace, user.id),
    readNewsletterPolicy(deps.db, workspace, deps.appUrl),
    // Answers only for the caller's own workspaces, so it needs their client.
    resolveEffectiveWorkspacePlan(client, workspace),
  ]);
  if (!role || !policy.enabled) return null;
  return {
    deps,
    policy,
    person: { workspaceId: workspace, userId: user.id, role },
    user: { id: user.id, email: user.email ?? '' },
    canManage: canManageWorkspace(role),
    planAllows: plan.resolved ? isProFeaturePlan(plan.plan) : null,
  };
}

/** The same for a page that belongs to one newsletter or one request, whatever workspace is active. */
export async function newsletterContextFor(
  table: 'newsletters' | 'newsletter_requests',
  id: string,
): Promise<NewsletterContext | null> {
  const { data } = await newsletterDeps().db.from(table).select('workspace_id').eq('id', id).maybeSingle();
  return data?.workspace_id ? newsletterContext(data.workspace_id) : null;
}
