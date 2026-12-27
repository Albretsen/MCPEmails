import 'server-only';
import { newsletterContext, newsletterDeps } from '@/lib/newsletters/context';
import { canManageWorkspace } from '@/lib/workspace/roles';
import { connectMethod, canConnect, PLATFORM_INFO } from '../../../../../supabase/functions/mcp-server/newsletters/platforms/info.ts';
import { readNewsletterPolicy } from '../../../../../supabase/functions/mcp-server/newsletters/rollout.ts';
import { listConnections, listNewsletters, refreshAccount, waitingRemovals } from '../../../../../supabase/functions/mcp-server/newsletters/core.ts';
import { renewableKeys } from '../calendars/permissions.mjs';
import { appList } from './access.mjs';

/** Lists and senders are a stored copy. Older than this, the platform is asked again. */
const OVERVIEW_AGE_MS = 60 * 60_000;

/**
 * For the dashboard shell: null when newsletters are off for the workspace (no
 * menu entry, and the page is a 404). `waiting` is counted only for someone who
 * can approve.
 */
export async function newsletterMenu(workspaceId, role) {
  const deps = newsletterDeps();
  const policy = await readNewsletterPolicy(deps.db, workspaceId, deps.appUrl);
  if (!policy.enabled) return null;
  if (!canManageWorkspace(await role)) return { waiting: 0 };
  const { count } = await deps.db.from('newsletter_requests')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId).eq('status', 'waiting')
    .gt('expires_at', deps.now().toISOString());
  return { waiting: count ?? 0 };
}

/** The workspace's AI apps, by name. Never the web client's own key or a directory grant. */
async function workspaceApps(db, workspaceId, now) {
  const { data, error } = await db.from('api_keys')
    .select('id,name,expires_at,created_at')
    .eq('workspace_id', workspaceId)
    .is('kind', null).is('deleted_at', null).is('directory_grant', null)
    .order('created_at', { ascending: true });
  if (error) throw new Error('AI apps unavailable');
  // An expired OAuth connection with a live refresh token is still connected.
  const renewable = await renewableKeys(db, { workspace_id: workspaceId }, data, now);
  return appList(data.filter((k) => !k.expires_at || Date.parse(k.expires_at) > now || renewable.has(k.id)));
}

/** Everything the page shows. Null: nothing here for this person. */
export async function newsletterPage(workspace) {
  const context = await newsletterContext(workspace);
  if (!context) return null;
  const { deps, policy, person, canManage, planAllows } = context;
  const workspaceId = person.workspaceId;

  let accounts = await listConnections(deps, policy, workspaceId);
  const now = deps.now().getTime();
  const stale = accounts.filter((a) => a.status === 'active' && !(now - Date.parse(a.overviewAt) < OVERVIEW_AGE_MS));
  if (stale.length) {
    const fresh = await Promise.all(stale.map((a) =>
      refreshAccount(deps, policy, workspaceId, a.id).then((r) => (r.ok ? r.view : null), () => null)));
    // A refused sign-in turns the account expired, so read the rows again when a refresh did not work.
    accounts = fresh.every(Boolean)
      ? accounts.map((a) => fresh.find((f) => f.id === a.id) ?? a)
      : await listConnections(deps, policy, workspaceId);
  }

  let rowsFailed = false;
  const [rows, apps, removals] = await Promise.all([
    accounts.length
      ? listNewsletters(deps, workspaceId, { recent: true }).catch(() => {
        rowsFailed = true;
        return [];
      })
      : [],
    accounts.length ? workspaceApps(deps.db, workspaceId, now) : [],
    accounts.length && canManage ? waitingRemovals(deps, workspaceId).catch(() => []) : [],
  ]);

  const env = (name) => deps.env(name);
  return {
    workspaceId,
    canManage,
    planAllows,
    scheduling: policy.scheduling,
    removals: policy.removals,
    platforms: policy.platforms.filter((id) => canConnect(id, env)).map((id) => ({
      id,
      name: PLATFORM_INFO[id].name,
      method: connectMethod(id, env),
      keyUrl: PLATFORM_INFO[id].keyUrl,
      tests: PLATFORM_INFO[id].tests,
    })),
    accounts,
    rows,
    rowsFailed,
    apps,
    leaving: removals,
  };
}
