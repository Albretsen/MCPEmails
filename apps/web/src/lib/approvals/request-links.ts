import { isStaging } from '../env/app-env.ts';
import { createHash, randomBytes } from 'node:crypto';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The links in the "a send waits for your approval" email and Slack message
 * (MCPE-12, migration 20261201190000_approval_request_links).
 *
 * A link is /approvals/link/<token>. The token is 32 random bytes, base64url;
 * only its SHA-256 is stored (approval_links.token_hash). It belongs to one
 * held send, and an email link to one person. It expires with the hold and is
 * single-use: the first decision through any link of a send uses them all up.
 *
 * WHAT THE TOKEN DOES NOT DO. It does not sign anyone in. Opening the link
 * still needs a session (the page sits under the /approvals login guard), and
 * an email link refuses a session that is not its person. Approving stays
 * reachable only from an authenticated browser session (decide.ts): an agent
 * that can read the approver's mailbox can read this link, but cannot use it.
 *
 * NOTHING ACTS ON GET. The page renders; the decision is a POST from it.
 */

export type LinkChannel = 'email' | 'slack';

export interface ApprovalLinkRow {
  id: string;
  approval_id: string;
  workspace_id: string;
  user_id: string | null;
  channel: LinkChannel;
  expires_at: string;
  used_at: string | null;
}

/** base64url of 32 bytes: 43 characters. */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function isLinkTokenShape(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_RE.test(value);
}

export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function newLinkToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashLinkToken(token) };
}

export function linkPath(token: string, decision?: 'approve' | 'reject'): string {
  return `/approvals/link/${token}${decision ? `?d=${decision}` : ''}`;
}

/**
 * Stores a new link and returns its token. The token never touches the
 * database or a log; only the caller's email or Slack message carries it.
 */
export async function mintApprovalLink(
  db: any,
  args: { approvalId: string; workspaceId: string; userId: string | null; channel: LinkChannel; expiresAt: string },
): Promise<string> {
  if (args.channel === 'email' && !args.userId) throw new Error('an email link needs its person');
  const { token, hash } = newLinkToken();
  const { error } = await db.from('approval_links').insert({
    approval_id: args.approvalId,
    workspace_id: args.workspaceId,
    user_id: args.userId,
    channel: args.channel,
    token_hash: hash,
    expires_at: args.expiresAt,
  });
  if (error) throw new Error(error.message);
  return token;
}

export type LinkCheck =
  | { ok: true; link: ApprovalLinkRow }
  | { ok: false; reason: 'unknown' | 'other_person' | 'used' | 'expired' };

/**
 * Who may use a link, decided from the stored row alone. `unknown` and
 * `other_person` must be answered the same way (a 404): a link must not
 * confirm that it exists to someone it was not sent to.
 */
export function checkLink(link: ApprovalLinkRow | null, userId: string, now = Date.now()): LinkCheck {
  if (!link) return { ok: false, reason: 'unknown' };
  if (link.user_id !== null && link.user_id !== userId) return { ok: false, reason: 'other_person' };
  if (link.used_at) return { ok: false, reason: 'used' };
  const expires = Date.parse(link.expires_at);
  if (!Number.isFinite(expires) || expires <= now) return { ok: false, reason: 'expired' };
  return { ok: true, link };
}

export async function loadApprovalLink(db: any, token: string): Promise<ApprovalLinkRow | null> {
  if (isStaging()) return null;
  if (!isLinkTokenShape(token)) return null;
  const { data, error } = await db
    .from('approval_links')
    .select('id, approval_id, workspace_id, user_id, channel, expires_at, used_at')
    .eq('token_hash', hashLinkToken(token))
    .maybeSingle();
  if (error) {
    console.error('[approval-links] lookup failed:', error.message);
    return null;
  }
  return (data as ApprovalLinkRow | null) ?? null;
}

/** Uses up every link of a held send once it has been decided. Never throws. */
export async function spendApprovalLinks(db: any, approvalId: string): Promise<void> {
  try {
    const { error } = await db
      .from('approval_links')
      .update({ used_at: new Date().toISOString() })
      .eq('approval_id', approvalId)
      .is('used_at', null);
    if (error) console.error('[approval-links] use-up failed:', error.message);
  } catch (err) {
    console.error('[approval-links] use-up threw:', err instanceof Error ? err.message : String(err));
  }
}
