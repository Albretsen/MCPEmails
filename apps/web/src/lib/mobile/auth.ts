import { createBearerClient } from '@/lib/supabase/bearer';
import { directStagingReady } from '@/lib/deploy/direct-staging';
import { admittedAccount, type VerifiedAccount } from './apple-admission';
import { managedMobileReady, mobileOrigin, productionMobileReady } from '@/lib/mobile/deployment';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { loadActiveWorkspaceId } from '@/lib/workspace/active';
import { isWorkspaceRole } from '@/lib/workspace/roles';
import { workspaceHeader, workspaceUnavailable } from './workspace';

export type MobileContext = {
  db: ReturnType<typeof createServiceRoleClient>;
  userId: string;
  workspaceId: string;
  role: string;
  fixture: boolean;
  email: string;
  inboxIds: string[];
  language?: string;
  /** The caller named this workspace. False or absent means the default one. */
  selected?: boolean;
};

export class MobileError extends Error {
  readonly status: number;
  /** Why one approval was refused. One word, for a batch and for the app's editor. */
  readonly reason?: string;
  constructor(status: number, reason?: string) {
    super('Mobile request unavailable');
    this.status = status;
    this.reason = reason;
  }
}

const fixtureEmail = 'mobile@fixture.invalid';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Only the direct stack hosts isolated fixtures. Managed deployments use
// their own pinned projects. Check before constructing a bearer client or
// the privileged workspace client.
function requireMobileDeployment() {
  if (!directStagingReady() && !managedMobileReady()) throw new MobileError(404);
}

export function admit(account: VerifiedAccount) {
  requireMobileDeployment();
  const { email } = account;
  if (!email) throw new MobileError(403);
  const marker = account.app_metadata?.fixture;
  if (email.toLowerCase() === fixtureEmail || marker === 'mobile-v1') {
    if (!directStagingReady() || email !== fixtureEmail || marker !== 'mobile-v1') throw new MobileError(403);
    return true;
  }
  if (!admittedAccount(account)) throw new MobileError(403);
  return false;
}

// Require a dedicated, isolated owner. Never transport provider secrets.
async function verifyFixture(db: MobileContext['db'], userId: string, workspaceId: string, ids: string[]) {
  const [members, boxes, inert] = await Promise.all([
    db.from('workspace_members').select('user_id, workspace_id, role')
      .or(`workspace_id.eq.${workspaceId},user_id.eq.${userId}`).single(),
    db.from('inboxes').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId),
    db.from('inboxes').select('id,email_address', { count: 'exact' }).eq('workspace_id', workspaceId)
      .eq('owner_user_id', userId).eq('visibility', 'private').is('imap_password', null)
      .is('oauth_access_token', null).is('oauth_refresh_token', null).is('smtp_host', null).is('imap_host', null),
  ]);
  if (members.error || members.data.role !== 'owner' || members.data.user_id !== userId ||
      members.data.workspace_id !== workspaceId || boxes.error || inert.error || !boxes.count ||
      inert.count !== boxes.count || inert.data.length !== boxes.count ||
      !inert.data.every(box => /^mobile-\d+@fixture\.invalid$/.test(box.email_address)) ||
      !ids.every(id => inert.data.some(box => box.id === id))) throw new MobileError(403);
}

// A bearer must belong to a current Auth session. Never accept browser cookies,
// caller-supplied user IDs or editable user_metadata as an admission signal.
export async function mobileContext(request: Request): Promise<MobileContext & { sessionId: string }> {
  requireMobileDeployment();
  if (productionMobileReady() && new URL(request.url).origin !== mobileOrigin()) throw new MobileError(404);
  const token = /^Bearer ([a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) throw new MobileError(401);
  const auth = createBearerClient(token);
  const { data: { user }, error } = await auth.auth.getUser(token);
  if (error || !user?.email || !user.email_confirmed_at || user.is_anonymous || !uuid.test(user.id))
    throw new MobileError(401);
  admit(user);
  // Read claims only after Auth verified this exact token.
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  if (claims.sub !== user.id || claims.role !== 'authenticated' || !uuid.test(claims.session_id))
    throw new MobileError(401);
  const sessions = await auth.rpc('get_current_user_sessions');
  if (sessions.error) throw new MobileError(503);
  if (!sessions.data?.some(row => row.id === claims.session_id && (!row.not_after || Date.parse(row.not_after) > Date.now())))
    throw new MobileError(401);

  const context = await reviewerContext(user, request.headers.get(workspaceHeader) ?? undefined);
  return { ...context, sessionId: claims.session_id, language: request.headers.get('accept-language')?.slice(0, 2) };
}

// A worker has no interactive bearer. It reloads the verified Auth user and
// repeats the same current membership and mailbox checks as the mobile API.
// A named workspace is used exactly or refused. It never falls back to another.
export async function reviewerContext(user: VerifiedAccount, named?: string): Promise<MobileContext> {
  if (!user.email || !uuid.test(user.id)) throw new MobileError(401);
  const fixture = admit(user);
  const db = createServiceRoleClient();
  const userId = user.id;
  const selected = named !== undefined;
  // Ids are compared as strings further on, so only the stored spelling counts.
  if (selected && (!uuid.test(named) || named !== named.toLowerCase())) throw new MobileError(workspaceUnavailable);
  const workspaceId = named ?? await loadActiveWorkspaceId(db, userId, null);
  if (!workspaceId || !uuid.test(workspaceId)) throw new MobileError(403);
  const [membership, workspace, profile, visible] = await Promise.all([
    db.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle(),
    db.from('workspaces').select('owner_id').eq('id', workspaceId).is('deleted_at', null).maybeSingle(),
    db.from('users').select('email').eq('id', userId).is('deleted_at', null).maybeSingle(),
    db.rpc('visible_inbox_ids', { p_workspace_id: workspaceId, p_user_id: userId }),
  ]);
  if (membership.error || workspace.error || profile.error || visible.error) throw new MobileError(503);
  const role = membership.data?.role;
  // Only the workspace is gone. The account itself may still be fine.
  if (selected && profile.data && (!workspace.data || !membership.data)) throw new MobileError(workspaceUnavailable);
  if (!workspace.data || !profile.data || !isWorkspaceRole(role) || !Array.isArray(visible.data) ||
      !visible.data.every(id => uuid.test(id))) throw new MobileError(403);
  if (fixture) {
    if (workspace.data.owner_id !== userId || profile.data.email !== fixtureEmail || role !== 'owner') throw new MobileError(403);
    await verifyFixture(db, userId, workspaceId, visible.data);
  }
  return { db, userId, workspaceId, role, email: user.email, fixture, inboxIds: visible.data, selected };
}
