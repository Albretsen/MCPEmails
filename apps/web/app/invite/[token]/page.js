import crypto from 'node:crypto';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { InviteAcceptUI } from './InviteAcceptUI';
import { InviteStatusCard } from './InviteStatusCard';
import { InviteWrongAccount } from './InviteWrongAccount';
import { resolveInvitePageState } from '@/lib/workspace/invite-page-state';
import '../../../styles/marketing.css';
import '../../../styles/theme.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }) {
  await params;
  // Don't expose workspace name in the title before the user has been verified.
  return {
    title: 'Accept invite',
    // Prevent invite pages from being indexed.
    robots: { index: false, follow: false },
  };
}

function hashToken(raw) {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * /invite/[token]
 *
 * Every link resolves to a screen that says what to do next (MCPE-8). The
 * token is looked up whether or not the invite is still pending, then in the
 * tombstones the database keeps for links that stopped working (cancelled,
 * expired, replaced by a resend), so a dead link still names the workspace and
 * who to ask. Someone signed in with another account sees the invited address
 * and a sign-out-and-switch button that comes back here. The invited address
 * is shown in full: the holder of the link was sent it at that address, and a
 * full address is what lets them spot a typo in the invite.
 */
export default async function InvitePage({ params }) {
  const { token: rawToken } = await params;

  if (!rawToken || typeof rawToken !== 'string') {
    return <InviteStatusCard state="not_found" />;
  }

  const tokenHash = hashToken(rawToken);
  const service = createServiceRoleClient();

  // Service role bypasses RLS so signed-out visitors can still resolve it.
  const { data: invite } = await service
    .from('workspace_invites')
    .select('workspace_id, invited_by, email, role, expires_at, accepted_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  let tombstone = null;
  if (!invite) {
    const { data } = await service
      .from('workspace_invite_tombstones')
      .select('workspace_id, invited_by, reason')
      .eq('token_hash', tokenHash)
      .maybeSingle();
    tombstone = data ?? null;
  }

  const source = invite ?? tombstone;
  if (!source) {
    return <InviteStatusCard state="not_found" />;
  }

  const supabase = await createClient();
  const [{ data: workspace }, { data: inviter }, { data: { user } }] = await Promise.all([
    service.from('workspaces').select('display_name, slug').eq('id', source.workspace_id).maybeSingle(),
    source.invited_by
      ? service.from('users').select('display_name, email').eq('id', source.invited_by).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.auth.getUser(),
  ]);

  let isMember = false;
  if (user) {
    const { data: membership } = await service
      .from('workspace_members')
      .select('user_id')
      .eq('workspace_id', source.workspace_id)
      .eq('user_id', user.id)
      .maybeSingle();
    isMember = !!membership;
  }

  const state = resolveInvitePageState({
    invite,
    tombstone,
    userEmail: user?.email ?? null,
    isMember,
  });

  const workspaceName = workspace?.display_name ?? null;
  const inviterName = inviter?.display_name || inviter?.email || null;

  if (state === 'wrong_account') {
    return (
      <InviteWrongAccount
        token={rawToken}
        workspaceName={workspaceName}
        inviterName={inviterName}
        inviteEmail={invite.email}
        userEmail={user.email}
      />
    );
  }

  if (state !== 'live') {
    return <InviteStatusCard state={state} workspaceName={workspaceName} inviterName={inviterName} />;
  }

  return (
    <InviteAcceptUI
      token={rawToken}
      workspaceName={workspaceName ?? 'the workspace'}
      inviterName={inviterName ?? 'A teammate'}
      role={invite.role}
      expiresAt={invite.expires_at}
      isLoggedIn={!!user}
      userEmail={user?.email ?? null}
      inviteEmail={invite.email}
    />
  );
}
