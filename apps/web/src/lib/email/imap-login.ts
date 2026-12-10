/**
 * The IMAP login for a stored `imap` inbox row: the app password, or, for a
 * mailbox connected with "Sign in with Yahoo" (lib/email-providers/mail-oauth.ts),
 * an OAuth access token over XOAUTH2, refreshed first when it is close to
 * expiry. Every web-side IMAP login of a stored row goes through here, so an
 * OAuth row never reaches `decryptToken(imap_password)`.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { decryptToken, encryptToken } from '@/lib/crypto';
import {
  isImapOAuthRow,
  mailOAuthProviderForHost,
  MailOAuthRevokedError,
  refreshMailOAuthToken,
} from '@/lib/email-providers/mail-oauth';

export interface StoredImapLoginRow {
  id: string;
  provider?: string | null;
  imap_host?: string | null;
  imap_password?: string | null;
  oauth_access_token?: string | null;
  oauth_refresh_token?: string | null;
  oauth_token_expires_at?: string | null;
}

export type StoredImapAuth =
  | { authMethod: 'PLAIN'; appPassword: string }
  | { authMethod: 'XOAUTH2'; accessToken: string };

/** Refresh when the access token has less than this left. */
const REFRESH_WINDOW_MS = 5 * 60 * 1000;

/** The columns imapAuthForStoredRow needs, for a `.select(...)`. */
export const STORED_IMAP_LOGIN_COLUMNS =
  'id, provider, imap_host, imap_password, oauth_access_token, oauth_refresh_token, oauth_token_expires_at';

/**
 * @param db service-role client, used only to persist a refreshed token (and to
 *   mark the inbox for reconnect when the grant is gone).
 * @throws MailOAuthRevokedError when the provider refused the refresh token.
 */
export async function imapAuthForStoredRow(
  row: StoredImapLoginRow,
  db: SupabaseClient<Database>,
  now: number = Date.now(),
): Promise<StoredImapAuth> {
  if (!isImapOAuthRow(row)) {
    return { authMethod: 'PLAIN', appPassword: decryptToken(row.imap_password as string) };
  }
  const expiresAt = row.oauth_token_expires_at ? Date.parse(row.oauth_token_expires_at) : 0;
  if (row.oauth_access_token && expiresAt > now + REFRESH_WINDOW_MS) {
    return { authMethod: 'XOAUTH2', accessToken: decryptToken(row.oauth_access_token) };
  }
  const provider = mailOAuthProviderForHost(row.imap_host);
  if (!provider) throw new Error(`no OAuth provider for IMAP host ${row.imap_host ?? '(none)'}`);
  try {
    const fresh = await refreshMailOAuthToken({ provider, refreshToken: decryptToken(row.oauth_refresh_token as string) });
    const patch: Database['public']['Tables']['inboxes']['Update'] = {
      oauth_access_token: encryptToken(fresh.accessToken),
      oauth_token_expires_at: new Date(now + fresh.expiresIn * 1000).toISOString(),
      updated_at: new Date(now).toISOString(),
    };
    if (fresh.refreshToken) patch.oauth_refresh_token = encryptToken(fresh.refreshToken);
    const { error } = await db.from('inboxes').update(patch).eq('id', row.id);
    if (error) console.error('[imap-login] persisting a refreshed token failed:', error.message);
    return { authMethod: 'XOAUTH2', accessToken: fresh.accessToken };
  } catch (err) {
    if (err instanceof MailOAuthRevokedError) {
      await db
        .from('inboxes')
        .update({
          status: 'error',
          last_error: 'Mailbox sign-in revoked or expired — user must reconnect.',
          updated_at: new Date(now).toISOString(),
        })
        .eq('id', row.id);
    }
    throw err;
  }
}
