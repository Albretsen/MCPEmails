import { decryptToken, encryptToken } from '@/lib/crypto';
import { bindMailbox, mailboxAddress, sharedGrant } from '../../../../../supabase/functions/mcp-server/outlook-identity.ts';
import type { OutlookTokens } from './outlook';

export { mailboxAddress, outlookCredential, SHARED_SCOPES } from '../../../../../supabase/functions/mcp-server/outlook-identity.ts';

// The random, single-use state row binds this encrypted choice to the user
// and workspace. Never take a mailbox from the callback query or a cookie.
export function outlookState(nonce: string, target?: string): string {
  return target ? `shared.${nonce}.${encryptToken(mailboxAddress(target))}` : nonce;
}

export function outlookTarget(state: string): string | undefined {
  if (!state.startsWith('shared.')) return undefined;
  const parts = state.split('.');
  if (parts.length !== 3 || !parts[1] || !parts[2]) throw new Error('Invalid Outlook state');
  return mailboxAddress(decryptToken(parts[2]));
}

export function delegatedTokens(tokens: OutlookTokens, target: string): OutlookTokens {
  const delegation = { target: mailboxAddress(target), principal: tokens.email };
  if (tokens.email.toLowerCase() === delegation.target || !sharedGrant(tokens.scope)) {
    throw new Error('Missing Microsoft delegation');
  }
  return {
    ...tokens,
    email: delegation.target,
    accessToken: bindMailbox(tokens.accessToken, delegation),
    refreshToken: bindMailbox(tokens.refreshToken, delegation),
  };
}
