/**
 * Who may change a mailbox's SETTINGS through the MCP server (and client-api,
 * which runs the same executors). Mirrors `canManageMailbox` in
 * apps/web/src/lib/workspace/roles.ts (PR #601, decided 2026-12-01):
 *
 *   company mailbox   owner and admin only, whatever level a member was given.
 *                     "Can send" lets a member use the mailbox, not run it.
 *   personal mailbox  only the person who connected it.
 *
 * SETTINGS means the mailbox's configuration, which every sender from it
 * inherits: the signature and sender name (`signature_set`) and the per-inbox
 * draft editor switch (`draft_editor_hide{scope:"inbox"}`). Working on the
 * MAIL (send, move, delete, flag, archive, provider folders, automations,
 * reminders) stays at "can send" (mailbox-access.ts, #597): creating or
 * deleting a folder in the provider is the same thing any mail client does
 * with the account, not a setting MCPEmails keeps for the workspace.
 *
 * Fails closed: an unreadable role or mailbox row is refused.
 */

export const MAILBOX_MANAGE_REFUSED_CODE = "insufficient_role";

export interface ManagedMailbox {
  visibility?: string | null;
  owner_user_id?: string | null;
}

/** Same rule as the web app's canManageMailbox. */
export function canManageMailbox(
  role: string | null | undefined,
  mailbox: ManagedMailbox | null | undefined,
  userId: string | null | undefined,
): boolean {
  if (!mailbox || !userId) return false;
  if (role !== "owner" && role !== "admin" && role !== "member") return false;
  if (mailbox.visibility === "private") {
    return mailbox.owner_user_id != null && mailbox.owner_user_id === userId;
  }
  return role === "owner" || role === "admin";
}

/** The lookups the decision needs, injected so tests run without a database. */
export interface MailboxManageDeps {
  /** `inboxes.visibility, owner_user_id` for this workspace's inbox, or null. */
  mailbox(workspaceId: string, inboxId: string): Promise<ManagedMailbox | null>;
  /** `workspaces.owner_id`, the person a key with no creator acts as. */
  workspaceOwner(workspaceId: string): Promise<string | null>;
  /** `workspace_members.role` of that person, or null. */
  role(workspaceId: string, userId: string): Promise<string | null>;
}

export type MailboxManageDecision =
  | { ok: true }
  | { ok: false; personal: boolean };

/**
 * May the person behind this key change this mailbox's settings? A key with
 * no recorded creator acts as the workspace owner, as credential_inbox_scope
 * treats it. Any thrown lookup is a refusal.
 */
export async function decideMailboxManage(
  deps: MailboxManageDeps,
  workspaceId: string,
  createdBy: string | null | undefined,
  inboxId: string,
): Promise<MailboxManageDecision> {
  try {
    const [mailbox, userId] = await Promise.all([
      deps.mailbox(workspaceId, inboxId),
      createdBy ? Promise.resolve(createdBy) : deps.workspaceOwner(workspaceId),
    ]);
    const personal = mailbox?.visibility === "private";
    if (!mailbox || !userId) return { ok: false, personal };
    const role = await deps.role(workspaceId, userId);
    return canManageMailbox(role, mailbox, userId) ? { ok: true } : { ok: false, personal };
  } catch {
    return { ok: false, personal: false };
  }
}

/** What the person reads in ChatGPT, Claude or the web client. */
export function mailboxManageRefusalText(address: string, personal: boolean, what: string): string {
  if (personal) {
    return (
      `Nothing was changed. ${address} is a personal mailbox, and only the person who connected it ` +
      `can change its ${what}. Tell the user this.`
    );
  }
  return (
    `Nothing was changed. ${address} is a company mailbox, and only a workspace owner or admin can ` +
    `change its ${what}. Tell the user this, and that an owner or admin can change it in the MCPEmails ` +
    "dashboard under Inboxes or through their own AI. Reading, drafting and sending from it work as before."
  );
}
