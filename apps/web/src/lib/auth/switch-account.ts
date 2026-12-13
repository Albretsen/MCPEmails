/**
 * "Not you? Switch account" (Linear MCPE-16).
 *
 * Signs this browser out and opens the sign-in page, which comes back to
 * `returnTo` once the person signs in with the account they meant. Used by the
 * OAuth consent screen (returnTo is the same /authorize URL, so the Claude or
 * ChatGPT connection carries on), and by the dashboard notices about a
 * mailbox or account that lives in another MCPEmails account.
 *
 * Client side, like the sidebar's sign-out: scope 'local' ends only this
 * browser's session, and the local tokens are cleared even when the server's
 * refresh-token revocation fails.
 */
import { createClient } from '@/lib/supabase/client';

/**
 * The sign-in URL for a return path. Only a same-origin path is carried; the
 * login page refuses anything else too, this keeps the URL honest.
 */
export function switchAccountLoginUrl(returnTo: string | null | undefined): string {
  const safe = typeof returnTo === 'string'
    && returnTo.startsWith('/')
    && !returnTo.startsWith('//')
    && !returnTo.startsWith('/\\');
  return safe ? `/login?redirect=${encodeURIComponent(returnTo)}` : '/login';
}

export async function switchAccount(returnTo: string | null | undefined): Promise<void> {
  try {
    await createClient().auth.signOut({ scope: 'local' });
  } catch {
    // The local session is already cleared; carry on to the sign-in page.
  }
  window.location.assign(switchAccountLoginUrl(returnTo));
}
