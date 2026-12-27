// ---------------------------------------------------------------------------
// netease-login.ts: a busy NetEase server, or a wrong password?
//
// NetEase answers a login it is throttling with a bare `NO LOGIN Login error`,
// which reads like a wrong password. On 2026-12-26 it refused 103 logins in
// four minutes on two mailboxes while other calls signed in to them with the
// same password, and we told the customer to reconnect both.
//
// The words cannot settle it, so the mailbox's own history does: when it signed
// in within the last few minutes, the refusal is the server's load. It is then
// a connection limit (backed off, retried, never marked "reconnect"). Without
// such a sign-in, or when the lookup fails, it stays a refused password. So a
// password that really was changed is reported at most
// RECENT_SIGN_IN_MINUTES late.
// ---------------------------------------------------------------------------

import { isNeteaseHost } from "./imap-id.ts";

/** How long a successful mail call vouches for the stored password. */
export const RECENT_SIGN_IN_MINUTES = 10;

/**
 * Tools whose success means the mail server accepted a login. A tool that can
 * answer from our own database (reminder_list, inbox_list) proves nothing.
 */
export const SIGN_IN_PROOF_TOOLS = [
  "email_list",
  "email_search",
  "email_read",
  "email_read_batch",
  "folder_list",
] as const;

/** Only the bare text: anything NetEase adds (such as "password error") is about the credential. */
const BARE_LOGIN_ERROR = /^\s*(?:LOGIN\s+)?Login error[.!]?\s*$/i;

export async function isThrottledNeteaseLogin(
  host: string,
  text: string,
  signedInRecently: (() => Promise<boolean>) | undefined,
): Promise<boolean> {
  if (!signedInRecently || !isNeteaseHost(host) || !BARE_LOGIN_ERROR.test(text)) return false;
  try {
    return await signedInRecently();
  } catch {
    return false;
  }
}
