// ---------------------------------------------------------------------------
// Inbox visibility (the Business privacy model), as client-api enforces it.
//
//   a user U may see and use inbox I  <=>  U is a member of I's (live)
//   workspace AND (I.visibility = 'company' OR I.owner_user_id = U)
//
// Since 20261201170000 (MCPE-3) a company mailbox is shared with everyone or
// with chosen people, each at "can read" or "can send": the level is
// inbox_level_of() in SQL, mirrored by `levelOf` below. `send` lists what the
// person may send from when something they read is read-only for them; the
// executors apply it (mcp-server/mailbox-access.ts).
//
// Migration 20261111190000_inbox_owner_visibility defines the rule and puts it
// in RLS. client-api runs as the service role, so RLS does not protect it: the
// rule is applied here, per (user, workspace), as an `InboxScope`:
//
//   { restricted: false }           nothing in the workspace is hidden from
//                                   this user (every single-member workspace,
//                                   and every workspace where all inboxes are
//                                   company-wide). The key keeps inbox_ids null,
//                                   exactly as before this model existed.
//   { restricted: true, ids: [...] } exactly these inboxes; [] reaches nothing.
//
// The scope comes from the membership load when it carried the inbox ACL
// (store.ts, same round trip), else from `credential_inbox_scope` (one RPC,
// cached per user and workspace). A failed read is never "unrestricted":
// the request is refused.
// ---------------------------------------------------------------------------

export type InboxScope =
  | { restricted: false; send?: readonly string[] | null }
  | { restricted: true; ids: readonly string[]; send?: readonly string[] | null };

/**
 * An inbox id no row can have. Executors treat `inbox_ids: []` as "no
 * allow-list" in several places, so "reach nothing" is this one-element list.
 */
export const NO_INBOX_ID = "00000000-0000-0000-0000-000000000000";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Nothing visible: a removed member, or a failed shape check. */
export const NOTHING: InboxScope = { restricted: true, ids: [] };

export function scopeAllows(scope: InboxScope, inboxId: string): boolean {
  if (!scope.restricted) return true;
  const id = inboxId.toLowerCase();
  return scope.ids.includes(id);
}

/** What the executor's key carries as `inbox_ids` for this scope. */
export function keyInboxIds(scope: InboxScope): string[] | null {
  if (!scope.restricted) return null;
  return scope.ids.length > 0 ? [...scope.ids] : [NO_INBOX_ID];
}

/** What the executor's key carries as `send_inbox_ids`: null when nothing is read-only. */
export function keySendInboxIds(scope: InboxScope): string[] | null {
  const send = scope.send;
  if (send === null || send === undefined) return null;
  return send.length > 0 ? [...send] : [NO_INBOX_ID];
}

/** May this person send from (and otherwise change) this inbox? */
export function scopeAllowsSend(scope: InboxScope, inboxId: string): boolean {
  if (!scopeAllows(scope, inboxId)) return false;
  const send = scope.send;
  if (send === null || send === undefined) return true;
  return send.includes(inboxId.toLowerCase());
}

/** 'read' | 'send' for an inbox the scope allows, else null. */
export function scopeAccess(scope: InboxScope, inboxId: string): "read" | "send" | null {
  if (!scopeAllows(scope, inboxId)) return null;
  return scopeAllowsSend(scope, inboxId) ? "send" : "read";
}

export interface InboxAclRow {
  id: string;
  workspace_id?: string;
  visibility?: unknown;
  owner_user_id?: unknown;
  /** 'read' | 'send' | null (20261201170000). */
  everyone_access?: unknown;
  /** This user's per-person row(s), embedded (`inbox_access(user_id, access)`). */
  inbox_access?: unknown;
}

/** inbox_level_of() from 20261201170000, for one row and one user. */
function levelOf(row: InboxAclRow, user: string): "read" | "send" | null | undefined {
  const owner = typeof row.owner_user_id === "string" ? row.owner_user_id.toLowerCase() : null;
  if (row.visibility === "private") return owner === user ? "send" : null;
  if (row.visibility !== "company") return undefined;
  if (!("everyone_access" in row) || !Array.isArray(row.inbox_access)) return undefined;
  for (const grant of row.inbox_access as Array<{ user_id?: unknown; access?: unknown }>) {
    if (typeof grant?.user_id === "string" && grant.user_id.toLowerCase() === user) {
      if (grant.access === "read" || grant.access === "send") return grant.access;
      return undefined;
    }
  }
  const everyone = row.everyone_access;
  if (everyone === null) return null;
  if (everyone === "read" || everyone === "send") return everyone;
  return undefined;
}

/**
 * The scope for `userId`, from every live inbox row of ONE workspace the user
 * is a member of (the caller guarantees the membership). Null when the rows do
 * not carry the ACL columns, so the caller falls back to the RPC rather than
 * guessing.
 */
export function scopeFromAcl(rows: readonly InboxAclRow[], userId: string): InboxScope | null {
  const user = userId.toLowerCase();
  const visible: string[] = [];
  const send: string[] = [];
  let hidden = 0;
  let readOnly = 0;
  for (const row of rows) {
    if (typeof row.id !== "string" || typeof row.visibility !== "string") return null;
    const level = levelOf(row, user);
    // Rows without the access columns: ask the database instead of guessing.
    if (level === undefined) return null;
    const id = row.id.toLowerCase();
    if (level === null) {
      hidden++;
      continue;
    }
    visible.push(id);
    if (level === "send") send.push(id);
    else readOnly++;
  }
  const sendPart = readOnly > 0 ? { send } : {};
  return hidden === 0 ? { restricted: false, ...sendPart } : { restricted: true, ids: visible, ...sendPart };
}

/** `credential_inbox_scope(...)`'s jsonb. Anything unexpected reaches nothing. */
export function parseCredentialScope(data: unknown): InboxScope {
  const value = Array.isArray(data) ? data[0] : data;
  if (!value || typeof value !== "object") return NOTHING;
  const { restricted, inbox_ids, send_restricted, send_inbox_ids } = value as {
    restricted?: unknown;
    inbox_ids?: unknown;
    send_restricted?: unknown;
    send_inbox_ids?: unknown;
  };
  const ids = (list: unknown[]) =>
    list.filter((id): id is string => typeof id === "string" && UUID_RE.test(id)).map((id) => id.toLowerCase());
  // A send list that is promised but unreadable sends from nothing.
  const sendPart = send_restricted === true
    ? { send: Array.isArray(send_inbox_ids) ? ids(send_inbox_ids) : [] }
    : {};
  if (restricted === false) return { restricted: false, ...sendPart };
  if (restricted !== true || !Array.isArray(inbox_ids)) return NOTHING;
  return { restricted: true, ids: ids(inbox_ids), ...sendPart };
}
