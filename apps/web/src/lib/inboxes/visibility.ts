/**
 * Who may see and use an inbox (the Business privacy model, migration
 * 20261111190000_inbox_owner_visibility).
 *
 *   user U may use inbox I  <=>  U is a member of I's live workspace
 *                                AND (I.visibility = 'company' OR I.owner_user_id = U)
 *
 * RLS enforces this for the user-session client. Service-role clients bypass
 * RLS, so every service-role route that takes an inbox id or lists inboxes
 * asks these helpers instead. Every helper fails CLOSED: an RPC error reads
 * as "not visible".
 *
 * Since 20261201220000 (MCPE-3, MCPE-4) a company mailbox is shared with
 * everyone (`everyone_access` 'read' | 'send') or with chosen people
 * (`everyone_access` null plus `inbox_access` rows), and per-person rows
 * override the everyone level. The SQL helpers below (inbox_visible_to,
 * visible_inbox_ids) know all of it; a row alone cannot see per-person rows,
 * so `isInboxVisibleTo` is only exact for personal mailboxes and for company
 * mailboxes shared with everyone.
 *
 * Personal means private from everyone, owner and admins included: the
 * directory (`workspace_inbox_directory`) lists company mailboxes (all of
 * them for owner/admin, who control them) and your own personal ones, never
 * anyone else's; owners and admins get a per-person count instead
 * (`workspace_personal_mailbox_counts`).
 */

export type InboxVisibility = 'private' | 'company';

export interface VisibilityRow {
  visibility?: string | null;
  owner_user_id?: string | null;
  /** Company mailboxes: 'read' | 'send' for everyone, null = chosen people only. */
  everyone_access?: string | null;
}

export type MailboxAccess = 'read' | 'send';

export function isMailboxAccess(value: unknown): value is MailboxAccess {
  return value === 'read' || value === 'send';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export function isInboxVisibility(value: unknown): value is InboxVisibility {
  return value === 'private' || value === 'company';
}

/**
 * For a row already loaded with `visibility` and `owner_user_id`. Workspace
 * membership is the caller's job (the row was read scoped to a workspace the
 * user belongs to). Select both columns: a row without them reads as not
 * visible (fails closed).
 */
export function isInboxVisibleTo(row: VisibilityRow | null | undefined, userId: string | null | undefined): boolean {
  if (!row || !userId) return false;
  if (row.visibility === 'company') {
    // A row read without the column keeps the old meaning (every member).
    return row.everyone_access === undefined || isMailboxAccess(row.everyone_access);
  }
  return row.visibility === 'private' && row.owner_user_id != null && row.owner_user_id === userId;
}

/** Does `userId` own this inbox (and so may change its visibility)? */
export function ownsInbox(row: VisibilityRow | null | undefined, userId: string | null | undefined): boolean {
  return Boolean(row && userId && row.owner_user_id && row.owner_user_id === userId);
}

/** inbox_visible_to(): membership + visibility in one call. False on any error. */
export async function canAccessInbox(db: Db, inboxId: string, userId: string): Promise<boolean> {
  if (!inboxId || !userId) return false;
  try {
    const { data, error } = await db.rpc('inbox_visible_to', { p_inbox_id: inboxId, p_user_id: userId });
    if (error) {
      console.error('[inbox-visibility] inbox_visible_to failed:', error.message);
      return false;
    }
    return data === true;
  } catch (err) {
    console.error('[inbox-visibility] inbox_visible_to threw:', (err as Error).message);
    return false;
  }
}

/**
 * inbox_send_allowed(): "can send" on this mailbox (MCPE-3): its personal
 * owner, or a company mailbox shared with them at send. False on any error.
 */
export async function canSendFromInbox(db: Db, inboxId: string, userId: string): Promise<boolean> {
  if (!inboxId || !userId) return false;
  try {
    const { data, error } = await db.rpc('inbox_send_allowed', { p_inbox_id: inboxId, p_user_id: userId });
    if (error) {
      console.error('[inbox-visibility] inbox_send_allowed failed:', error.message);
      return false;
    }
    return data === true;
  } catch (err) {
    console.error('[inbox-visibility] inbox_send_allowed threw:', (err as Error).message);
    return false;
  }
}

/**
 * visible_inbox_ids(): every inbox id in the workspace the user may see. An
 * empty set on any error, so a caller filtering by it shows nothing rather
 * than everything.
 */
export async function visibleInboxIds(db: Db, workspaceId: string, userId: string): Promise<Set<string>> {
  if (!workspaceId || !userId) return new Set();
  try {
    const { data, error } = await db.rpc('visible_inbox_ids', { p_workspace_id: workspaceId, p_user_id: userId });
    if (error) {
      console.error('[inbox-visibility] visible_inbox_ids failed:', error.message);
      return new Set();
    }
    return new Set(Array.isArray(data) ? (data as string[]).map((id) => String(id).toLowerCase()) : []);
  } catch (err) {
    console.error('[inbox-visibility] visible_inbox_ids threw:', (err as Error).message);
    return new Set();
  }
}

/** True when every id is in `visible` (ids compared case-insensitively). */
export function allVisible(ids: readonly string[], visible: Set<string>): boolean {
  return ids.every((id) => visible.has(String(id).toLowerCase()));
}

/**
 * Before a connect route writes (workspace_id, email_address): is there a
 * LIVE inbox with that address that this user may not see? The upsert would
 * otherwise overwrite another person's credentials on their private inbox.
 * A soft-deleted row never blocks: the DB trigger gives a different person a
 * fresh row (the old one keeps its owner and history) and lets the same
 * person revive their own.
 *
 * `exists` says whether a live row is there at all, read with the service
 * role so a hidden row still counts (the plan cap and reconnect logic need the
 * true answer, not the RLS-filtered one).
 */
export type ConnectTarget =
  | { ok: true; exists: boolean }
  | { ok: false; reason: 'owned_by_other' | 'not_admin' | 'unavailable' };

/**
 * `role` is the caller's workspace role. Connecting an address that is
 * already a live COMPANY mailbox replaces its login for everyone, so it is a
 * reconnect, and reconnecting a company mailbox is owner/admin only
 * (canManageMailbox in lib/workspace/roles.ts): anyone else gets 'not_admin'.
 */
export async function checkConnectTarget(
  db: Db,
  workspaceId: string,
  email: string,
  userId: string,
  role: string | null | undefined,
): Promise<ConnectTarget> {
  try {
    const { data, error } = await db
      .from('inboxes')
      .select('id, owner_user_id, visibility')
      .eq('workspace_id', workspaceId)
      .eq('email_address', email)
      .is('deleted_at', null)
      .maybeSingle();
    if (error) {
      console.error('[inbox-visibility] connect target lookup failed:', error.message);
      return { ok: false, reason: 'unavailable' };
    }
    if (!data) return { ok: true, exists: false };
    // canManageMailbox (lib/workspace/roles.ts) for a company mailbox, kept
    // inline: this module is imported by tests that run without the @/ alias.
    if (data.visibility === 'company') {
      return role === 'owner' || role === 'admin' ? { ok: true, exists: true } : { ok: false, reason: 'not_admin' };
    }
    if (!isInboxVisibleTo(data, userId)) return { ok: false, reason: 'owned_by_other' };
    return { ok: true, exists: true };
  } catch (err) {
    console.error('[inbox-visibility] connect target lookup threw:', (err as Error).message);
    return { ok: false, reason: 'unavailable' };
  }
}

/** The one-line refusal every connect route returns for `owned_by_other`. */
export const INBOX_OWNED_BY_OTHER_CODE = 'inbox_owned_by_other';
export function inboxOwnedByOtherBody(): { error: string; error_code: string } {
  return {
    error: 'Someone else in this workspace has already connected this address as a private mailbox.',
    error_code: INBOX_OWNED_BY_OTHER_CODE,
  };
}

/**
 * The refusal for the Business per-person private mailbox cap
 * (src/lib/plans/check-private-inbox-limit.ts). Its own code, not
 * `inbox_limit_reached`: upgrading does not lift it, making a mailbox
 * company-wide does, so the dashboard must not open the upgrade panel.
 */
export const PRIVATE_INBOX_LIMIT_CODE = 'private_inbox_limit_reached';
export function privateInboxLimitErrorBody(result: { currentCount: number; maxPrivateInboxes: number | null }): {
  error: string;
  error_code: string;
  current_count: number;
  max_private_inboxes: number;
} {
  const max = result.maxPrivateInboxes ?? 0;
  return {
    error: `Private mailbox limit reached: each person can keep ${max} private mailboxes. Make one company-wide to connect another.`,
    error_code: PRIVATE_INBOX_LIMIT_CODE,
    current_count: result.currentCount,
    max_private_inboxes: max,
  };
}

/** One row of workspace_inbox_directory(). */
export interface DirectoryRow {
  id: string;
  email_address: string;
  display_name: string | null;
  provider: string;
  service: string | null;
  status: string;
  visibility: string;
  owner_user_id: string | null;
  owner_email: string | null;
  owner_display_name: string | null;
  parked_at: string | null;
  created_at: string;
  can_access: boolean;
  /** The caller's own level, null when they cannot open it (20261201220000). */
  my_access?: MailboxAccess | null;
  /** Company mailboxes: the everyone level, null = chosen people only. */
  everyone_access?: MailboxAccess | null;
  /** Owner/admin only, company mailboxes: every per-person row. Null otherwise. */
  grants?: Array<{ user_id: string; access: MailboxAccess }> | null;
}

/** Every directory row the caller may see. Empty on any error. */
export async function inboxDirectory(supabase: Db, workspaceId: string): Promise<DirectoryRow[]> {
  try {
    const { data, error } = await supabase.rpc('workspace_inbox_directory', { p_workspace_id: workspaceId });
    if (error || !Array.isArray(data)) return [];
    return data as DirectoryRow[];
  } catch {
    return [];
  }
}

/**
 * userId -> number of personal mailboxes they keep (owner/admin: everyone;
 * anyone else: only themselves). The only thing anyone learns about another
 * person's personal mailboxes (MCPE-4). Empty on any error.
 */
export async function personalMailboxCounts(supabase: Db, workspaceId: string): Promise<Record<string, number>> {
  try {
    const { data, error } = await supabase.rpc('workspace_personal_mailbox_counts', { p_workspace_id: workspaceId });
    if (error || !Array.isArray(data)) return {};
    const out: Record<string, number> = {};
    for (const row of data as Array<{ user_id?: unknown; personal_count?: unknown }>) {
      if (typeof row.user_id === 'string' && typeof row.personal_count === 'number') out[row.user_id] = row.personal_count;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * The metadata rows an owner/admin sees for COMPANY mailboxes they cannot
 * open (shared with chosen people they are not one of). Never anyone's
 * personal mailbox. Empty for anyone else, and on any error.
 */
export async function hiddenInboxDirectory(supabase: Db, workspaceId: string): Promise<DirectoryRow[]> {
  try {
    const { data, error } = await supabase.rpc('workspace_inbox_directory', { p_workspace_id: workspaceId });
    if (error || !Array.isArray(data)) return [];
    return (data as DirectoryRow[]).filter((row) => row.can_access === false);
  } catch {
    return [];
  }
}
