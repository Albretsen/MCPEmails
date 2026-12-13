import type { InboxAccess, SessionInfo } from "../api/types";
import { useSessionStore } from "../auth/session-store";
import { showToast } from "./toast-store";

/* What the signed-in person may do, per mailbox.
 *
 * The server is the authority. Each `/session` inbox carries `access`:
 * "send" (everything) or "read" (read, search, open, download, and drafts).
 * Every send-level op on a "read" inbox (send, reply, forward, draft_send,
 * schedule_create, schedule_cancel, flag, move, archive, delete) answers 403
 * `forbidden` with tool_code `mailbox_read_only`. This module only keeps the
 * client from offering what the server will refuse.
 *
 * Fallbacks: an inbox without `access` (older server) is "send". The retired
 * workspace role "viewer" is still read-only everywhere, drafts included.
 * With no session (mock mode, or before the session has loaded) everything
 * is allowed: the mock has no roles.
 *
 * A target is an inbox id, a message key (`inbox:id`, see api/types
 * `makeKey`; inbox ids never contain a colon), or a list of either. A list is
 * allowed only when every inbox in it is.
 */

/** The workspace-wide (retired viewer role) label and explanation. */
export const READ_ONLY_LABEL = "Read only";
export const READ_ONLY_EXPLANATION = "You have read-only access to this workspace.";
/** One read-only mailbox. */
export const MAILBOX_READ_ONLY_EXPLANATION = "You can read this mailbox but not send from it.";
export const MAILBOX_READ_ONLY_DRAFT_NOTE = "You can read this mailbox but not send from it. Your draft is saved.";

export type InboxTarget = string | readonly string[] | null | undefined;

function roleAllowsWrite(role: string | null | undefined): boolean {
  return role !== "viewer";
}

function inboxIdOf(idOrKey: string): string {
  const i = idOrKey.indexOf(":");
  return i < 0 ? idOrKey : idOrKey.slice(0, i);
}

function targetInboxes(target: InboxTarget): string[] {
  if (target == null) return [];
  const list = typeof target === "string" ? [target] : target;
  return [...new Set(list.filter(Boolean).map(inboxIdOf))];
}

function accessIn(session: SessionInfo | null, inboxId: string): InboxAccess {
  if (!session) return "send";
  if (!roleAllowsWrite(session.role)) return "read";
  return session.inboxes.find((i) => i.inbox_id === inboxId)?.access ?? "send";
}

/** Why `target` may not be acted on, or null when it may. Pure: for a
 *  component that already reads the session (a list of many mailboxes). */
export function refusalIn(session: SessionInfo | null, target: InboxTarget): string | null {
  if (!session) return null;
  if (!roleAllowsWrite(session.role)) return READ_ONLY_EXPLANATION;
  return targetInboxes(target).some((id) => accessIn(session, id) === "read") ? MAILBOX_READ_ONLY_EXPLANATION : null;
}

const current = () => useSessionStore.getState().session;

/** The session, for `refusalIn` in a component that renders many mailboxes. */
export function usePermissionSession(): SessionInfo | null {
  return useSessionStore((s) => s.session);
}

/** "read" or "send" for one inbox. */
export function inboxAccess(inboxId: string): InboxAccess {
  return accessIn(current(), inboxIdOf(inboxId));
}

export function useInboxReadOnly(inboxId: string | null | undefined): boolean {
  return useSessionStore((s) => !!inboxId && !!s.session && roleAllowsWrite(s.session.role) && accessIn(s.session, inboxIdOf(inboxId)) === "read");
}

/** Send-level ops (send, reply, schedule, flag, move, archive, delete) on
 *  every inbox in `target`. With no target: the workspace-wide check only,
 *  which is also what drafts need (they are allowed on a read inbox). */
export function canSendFrom(target?: InboxTarget): boolean {
  return refusalIn(current(), target) == null;
}

export function useCanSendFrom(target?: InboxTarget): boolean {
  // A stable string so the selector result compares by value.
  const ids = targetInboxes(target).join("\n");
  return useSessionStore((s) => refusalIn(s.session, ids ? ids.split("\n") : null) == null);
}

/** The explanation for `target`, or undefined when it is allowed (for `title`). */
export function useRefusal(target?: InboxTarget): string | undefined {
  const ids = targetInboxes(target).join("\n");
  return useSessionStore((s) => refusalIn(s.session, ids ? ids.split("\n") : null) ?? undefined);
}

/** Aliases kept for callers: `canWrite()` with no target is the workspace check. */
export const canWrite = canSendFrom;
export const useCanWrite = useCanSendFrom;

/** Tells the person why nothing happened. Returns true when the caller must
 *  stop: `if (refuseWrite(keys)) return;`. */
export function refuseWrite(target?: InboxTarget): boolean {
  const why = refusalIn(current(), target);
  if (why == null) return false;
  showToast(why);
  return true;
}

/** Wraps an action so a refused target gets the explanation instead.
 *  `target` is read when the action runs. */
export function guardWrite<A extends unknown[]>(run: (...args: A) => void, target?: () => InboxTarget): (...args: A) => void {
  return (...args) => {
    if (refuseWrite(target?.())) return;
    run(...args);
  };
}
