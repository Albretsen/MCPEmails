const MODIFY = 'https://www.googleapis.com/auth/gmail.modify';

/**
 * The only scopes the Gmail mailbox sign-in asks for. openid and email identify
 * the mailbox. gmail.modify covers reading, drafting, sending, labels, trash and
 * reading verified Send As addresses. This list must match the scopes declared
 * in Google's Data Access page and in section 3.7 of the privacy policy.
 */
export const GMAIL_SCOPES = ['openid', 'email', MODIFY] as const;

/** The scopes Google says it granted. Throws when mailbox access is missing. */
export function grantedGmailScope(scope: unknown): string {
  if (typeof scope !== 'string' || !scope.split(/\s+/).includes(MODIFY)) {
    throw new Error('Gmail token exchange: missing mailbox management grant');
  }
  return scope.trim();
}
