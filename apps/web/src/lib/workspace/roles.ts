import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';

/**
 * The workspace role model, and the one place that decides what each role may
 * do outside its own feature area.
 *
 * WHY THIS EXISTS. Membership is not permission, and until this module landed
 * several routes treated it as if it were. The inbox routes (connect,
 * disconnect, settings, and both OAuth callbacks) established only that the
 * caller belonged to the workspace, then acted. Proven against production: a
 * real `viewer` member of somebody else's workspace reached the destructive
 * branch of DELETE /api/inboxes/[id] (which revokes the Google OAuth grant and
 * soft-deletes the mailbox) and got a 404 for a random id rather than a 403,
 * meaning a real id would have succeeded. The same viewer got past
 * authorization on POST /api/inboxes/imap and could attach a mailbox to a
 * workspace they can only read.
 *
 * THE POLICY, stated once so the routes do not each invent one:
 *
 *   owner   full control, including billing, deletion and role changes.
 *   admin   manages the workspace day to day: invites, member removal,
 *           approvals decisions, renaming. Mirrors `canDecide` in
 *           lib/approvals/decide.ts.
 *   member  operates the workspace: connects mailboxes, manages their own
 *           personal mailboxes, creates keys, runs automations. A company
 *           mailbox is managed by owner and admin only (canManageMailbox).
 *   viewer  READ ONLY. May hold keys carrying the read-only scope allow-list
 *           (see lib/api-keys/scopes.ts) and nothing else, and may not change
 *           workspace state.
 *
 * WHERE THE INBOX LINE IS DRAWN, and why it is drawn there. Connecting a
 * mailbox is treated as an OPERATOR action (owner/admin/member), not an
 * owner/admin one. `member` is the default invite role, and connecting your own
 * mailbox to the team workspace is the thing a person is invited in order to
 * do; restricting it to owner/admin would refuse the product's main team flow
 * in the name of closing a viewer hole. Once connected, a mailbox is managed
 * per mailbox (canManageMailbox, since 2026-12-01): the person who connected a
 * personal mailbox manages it; a company mailbox is managed by owner and admin
 * only, so a member can still remove what they added by keeping it personal.
 *
 * The one inbox setting that is NOT operator-level is the outbound review gate
 * (`send_review_mode` / `send_approval_required`). Turning review off removes
 * the human check on every outbound send from that mailbox, and the decision it
 * governs is owner/admin-only by design (see the SECURITY note in
 * lib/approvals/decide.ts). A member who could switch it off could approve
 * their own sends by abolishing approval, so that field requires
 * `canManageWorkspace`.
 */
export const WORKSPACE_ROLES = ['owner', 'admin', 'member', 'viewer'] as const;

export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return typeof value === 'string' && (WORKSPACE_ROLES as readonly string[]).includes(value);
}

/** owner/admin: may change who is in the workspace and how it is configured. */
export function canManageWorkspace(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

/**
 * owner/admin/member: may change workspace CONTENT (mailboxes, signatures,
 * keys) but not necessarily its configuration. Viewers are excluded, and so is
 * any unrecognised value: an unknown role is refused rather than assumed
 * harmless, because the roles list is a CHECK constraint on
 * workspace_members.role and a value outside it means something is wrong.
 */
export function canOperateWorkspace(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'member';
}

/**
 * Whether this role may connect or disconnect a mailbox. An alias of
 * `canOperateWorkspace` with a name that says which decision is being made, so
 * a future change to the inbox policy has one call site to change and does not
 * silently drag every other operator action with it.
 */
export function canManageInboxes(role: string | null | undefined): boolean {
  return canOperateWorkspace(role);
}

/** The two columns that decide who manages a mailbox. */
export interface ManagedMailbox {
  visibility?: string | null;
  owner_user_id?: string | null;
}

/**
 * Whether this person may disconnect, reconnect or change the settings of ONE
 * mailbox (signature, sender name, instructions, folders, Send As, connection).
 *
 * Since per-mailbox access (20261201220000) a workspace role alone is not
 * enough. Decided 2026-12-01 (PR "company mailbox manage access"):
 *
 *   company mailbox   owner and admin only, whatever level a member was given.
 *                     "Can send" lets a member use the mailbox, not run it: a
 *                     member could otherwise disconnect it for the whole
 *                     workspace or rewrite the signature everyone sends with.
 *                     This matches the role table on the Members page.
 *   personal mailbox  only the person who connected it. Owners and admins
 *                     never act on someone else's personal mailbox.
 *
 * A row read without `visibility` is treated as a company mailbox, the
 * stricter side. Callers still prove the caller can see the row first.
 */
export function canManageMailbox(
  role: string | null | undefined,
  mailbox: ManagedMailbox | null | undefined,
  userId: string | null | undefined,
): boolean {
  if (!mailbox || !userId || !canOperateWorkspace(role)) return false;
  if (mailbox.visibility === 'private') {
    return mailbox.owner_user_id != null && mailbox.owner_user_id === userId;
  }
  return canManageWorkspace(role);
}

/** The 403 every per-mailbox refusal returns (see canManageMailbox). */
export function mailboxManageRefusal(mailbox: ManagedMailbox | null | undefined): InsufficientRoleBody {
  return insufficientRoleBody(
    mailbox?.visibility === 'private'
      ? 'Only the person who connected a personal mailbox can change or disconnect it.'
      : 'Only workspace owners and admins can change or disconnect a company mailbox.',
  );
}

/** Read-only: exists so `role === 'viewer'` checks stop being written by hand. */
export function isViewer(role: string | null | undefined): boolean {
  return role === 'viewer';
}

/**
 * The 403 body every role refusal returns.
 *
 * Shape matches the viewer-scope refusal already shipped in
 * app/api/api-keys/route.ts so a client can branch on one `error_code` for all
 * of them.
 */
export interface InsufficientRoleBody {
  error: string;
  error_code: 'insufficient_role';
}

export function insufficientRoleBody(message: string): InsufficientRoleBody {
  return { error: message, error_code: 'insufficient_role' };
}

/**
 * The `?error=` code the OAuth callbacks redirect with when the caller's role
 * is too low. The callbacks answer with a redirect rather than JSON, so they
 * cannot use `insufficientRoleBody`; this keeps the two surfaces naming the
 * same condition the same way.
 */
export const INSUFFICIENT_ROLE_REDIRECT_CODE = 'insufficient_role';

/**
 * Reads the caller's role in a workspace, or null when they are not a member.
 *
 * MUST be called with the request-scoped USER client. Under the service-role
 * client this bypasses the workspace_members RLS policy and would happily
 * report a role in a workspace the caller has no relationship with, which
 * turns an authorization check into a rubber stamp.
 */
export async function fetchWorkspaceRole(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  userId: string,
): Promise<WorkspaceRole | null> {
  const { data, error } = await supabase
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) return null;
  return isWorkspaceRole(data.role) ? data.role : null;
}
