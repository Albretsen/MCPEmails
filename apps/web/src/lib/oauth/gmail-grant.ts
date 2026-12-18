import { createHash, randomBytes } from 'node:crypto';

const MODIFY = 'https://www.googleapis.com/auth/gmail.modify';
// Identity identifies the connected mailbox. Supabase login remains independent.
export const GMAIL_SCOPES = ['openid', 'email', MODIFY] as const;

export function grantedGmailScope(scope: unknown): string {
  if (typeof scope !== 'string' || !scope.split(/\s+/).includes(MODIFY)) {
    throw new Error('Gmail token exchange: missing mailbox management grant');
  }
  return scope.trim();
}

// State is matched in full against the single-use server record. Keep the
// internal inbox UUID and address out of the URL Google receives.
function binding(nonce: string, inboxId: string): string {
  return createHash('sha256').update(nonce + ':' + inboxId).digest('base64url');
}

export function gmailState(inboxId: string | null, taskView = false): string {
  // Bind the routing marker into the same digest as the random nonce.
  const nonce = (taskView ? 'task_' : '') + randomBytes(32).toString('base64url');
  return inboxId ? nonce + '.' + binding(nonce, inboxId) : nonce;
}

export function matchesGmailReconnect(state: string, inboxId: string | null): boolean {
  const [nonce, digest] = state.split('.');
  return !!inboxId && !!digest && state === nonce + '.' + binding(nonce, inboxId);
}
