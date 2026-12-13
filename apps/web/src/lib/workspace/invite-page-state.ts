/**
 * Which screen /invite/[token] shows (MCPE-8: an invite never ends in a dead
 * end). Pure, so every branch is tested without a database.
 *
 *   live            the invite can be accepted (signed in as the invited
 *                   address, or signed out: sign in / sign up first)
 *   wrong_account   signed in as a different address: say which address the
 *                   invite is for and how to switch
 *   already_member  the signed-in person is already in the workspace
 *   used            accepted by someone (not this signed-in person)
 *   expired         past its 7 days (row still there, or tombstoned by the
 *                   daily cleanup)
 *   revoked         cancelled by an admin
 *   replaced        a resend or a fresh link replaced this token
 *   not_found       no trace of the token at all
 */

export type InvitePageState =
  | 'live'
  | 'wrong_account'
  | 'already_member'
  | 'used'
  | 'expired'
  | 'revoked'
  | 'replaced'
  | 'not_found';

export interface InvitePageInput {
  invite: { email: string; expires_at: string; accepted_at: string | null } | null;
  tombstone: { reason: string } | null;
  /** The signed-in person's address, or null when signed out. */
  userEmail: string | null;
  /** The signed-in person is a member of the invite's workspace. */
  isMember: boolean;
  now?: Date;
}

export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function resolveInvitePageState(input: InvitePageInput): InvitePageState {
  const { invite, tombstone, userEmail, isMember } = input;
  const now = input.now ?? new Date();

  if (invite) {
    if (isMember) return 'already_member';
    if (invite.accepted_at) return 'used';
    if (new Date(invite.expires_at).getTime() <= now.getTime()) return 'expired';
    if (userEmail && !sameAddress(userEmail, invite.email)) return 'wrong_account';
    return 'live';
  }

  if (tombstone) {
    if (isMember) return 'already_member';
    if (tombstone.reason === 'expired') return 'expired';
    if (tombstone.reason === 'revoked') return 'revoked';
    if (tombstone.reason === 'replaced') return 'replaced';
  }
  return 'not_found';
}

/**
 * Where the switch-account button sends someone after signing out: the login
 * page, coming back to this invite. Signup is linked from there and keeps the
 * same redirect.
 */
export function switchAccountHref(rawToken: string): string {
  return `/login?redirect=${encodeURIComponent(`/invite/${rawToken}`)}`;
}
