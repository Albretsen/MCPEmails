/**
 * The provider grants an account deletion ends at once: every mailbox,
 * calendar, address book and cloud drive that goes away with the account.
 *
 * WHOSE. Everything in a workspace the person owns (it is deleted whole), and
 * in anyone else's workspace only what is theirs:
 *   - their calendar, address book and drive connections (always personal);
 *   - mailboxes they connected and kept PRIVATE. This is the rule for leaving
 *     a workspace (move_member_mailboxes_on_leave, migration 20261201130000):
 *     private mailboxes belong to the person, company mailboxes stay.
 *
 * SHARED GRANTS. Google keeps one grant per Google account and Cloud project,
 * so revoking any of its tokens ends all of them. When a connection that is
 * NOT being deleted (a company mailbox in someone else's workspace, another
 * person's calendar) uses the same account and project, the grant is left
 * alone and only the stored tokens are deleted. The project is the number a
 * Google client id starts with.
 *
 * Revoking is best effort and never throws. Deleting the tokens is required:
 * `deleteConnections` returns an error and the account deletion stops, to be
 * retried. Nothing logged here can contain a token.
 */
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { decryptToken } from '@/lib/crypto';
import { selectAllRows } from '@/lib/supabase/paginate';
import { cloudOAuthClient } from '@/lib/cloud-storage/config';
import { cancelQueuedMail, revokeGoogleGrant } from '@/lib/inboxes/teardown';
import { googleConnectionsClient } from '../../../../../supabase/functions/mcp-server/google-connections-client.ts';

type Service = SupabaseClient<Database>;
type DbError = { message: string } | null;
type Page<T> = PromiseLike<{ data: T[] | null; error: PostgrestError | null }>;

const INBOX_COLUMNS =
  'id, workspace_id, owner_user_id, visibility, provider, email_address, imap_host, oauth_access_token, oauth_refresh_token';
/** `.in()` lists travel in the URL. */
const CHUNK = 100;

interface InboxGrantRow {
  id: string;
  workspace_id: string;
  provider: string;
  email_address: string;
  imap_host: string | null;
  oauth_access_token: string | null;
  oauth_refresh_token: string | null;
}

interface GoogleGrant {
  /** For the log line, e.g. "calendar <row id>". */
  label: string;
  project: string | null;
  /** The Google account's address, null when the row does not record it. */
  account: string | null;
  /** Reads the stored token. Throws when it cannot be read. */
  token: () => string;
}

export interface DoomedConnections {
  google: GoogleGrant[];
  /** The person's private mailboxes in workspaces they do not own. */
  privateInboxIds: string[];
  ids: {
    inboxes: string[];
    calendar_connections: string[];
    address_book_connections: string[];
    cloud_storage_connections: string[];
  };
}

const CONNECTION_TABLES = ['calendar_connections', 'address_book_connections', 'cloud_storage_connections'] as const;

function googleProject(clientId: string | null | undefined): string | null {
  return clientId?.trim().split('-')[0] || null;
}

function projects() {
  return {
    mail: googleProject(process.env.GMAIL_CLIENT_ID),
    connections: googleProject(googleConnectionsClient((name) => process.env[name])?.id),
    drive: googleProject(cloudOAuthClient('google_drive')?.clientId),
  };
}

const address = (value: string | null | undefined) => value?.trim().toLowerCase() || null;

/** Calendar and address book secrets are encrypted JSON holding `refresh`. */
function refreshFromSecret(secret: string): string {
  const plain = decryptToken(secret);
  let refresh: unknown;
  try {
    refresh = (JSON.parse(plain) as { refresh?: unknown } | null)?.refresh;
  } catch {
    // JSON.parse quotes its input in the error, and the input is the secret.
  }
  if (typeof refresh !== 'string' || !refresh) throw new Error('stored credential is unreadable');
  return refresh;
}

/** Rows that belong to the person, or sit in a workspace they own. */
async function mine<T extends { id: string }>(
  read: (column: 'user_id' | 'workspace_id', value: string, from: number, to: number) => Page<T>,
  userId: string,
  ownedIds: string[],
): Promise<T[]> {
  const rows = new Map<string, T>();
  for (const [column, value] of [['user_id', userId] as const, ...ownedIds.map((id) => ['workspace_id', id] as const)]) {
    const { data, error } = await selectAllRows<T>((from, to) => read(column, value, from, to));
    if (error) throw new Error(error.message);
    for (const row of data) rows.set(row.id, row);
  }
  return [...rows.values()];
}

/** Everything that goes away with the account. Throws when a lookup fails. */
export async function findDoomedConnections(service: Service, userId: string, ownedIds: string[]): Promise<DoomedConnections> {
  const project = projects();
  const owned = new Set(ownedIds);

  const [ownedInboxes, personalInboxes, calendars, books, drives] = await Promise.all([
    Promise.all(ownedIds.map((id) =>
      selectAllRows<InboxGrantRow>((from, to) =>
        service.from('inboxes').select(INBOX_COLUMNS).eq('workspace_id', id).is('deleted_at', null)
          .order('id', { ascending: true }).range(from, to)))),
    selectAllRows<InboxGrantRow>((from, to) =>
      service.from('inboxes').select(INBOX_COLUMNS).eq('owner_user_id', userId).eq('visibility', 'private')
        .is('deleted_at', null).order('id', { ascending: true }).range(from, to)),
    mine((column, value, from, to) =>
      service.from('calendar_connections').select('id, provider, account, secret').eq(column, value)
        .order('id', { ascending: true }).range(from, to), userId, ownedIds),
    mine((column, value, from, to) =>
      service.from('address_book_connections').select('id, provider, secret').eq(column, value)
        .order('id', { ascending: true }).range(from, to), userId, ownedIds),
    mine((column, value, from, to) =>
      service.from('cloud_storage_connections').select('id, provider, account_email, oauth_refresh_token').eq(column, value)
        .order('id', { ascending: true }).range(from, to), userId, ownedIds),
  ]);
  for (const { error } of [...ownedInboxes, personalInboxes]) {
    if (error) throw new Error(error.message);
  }

  const elsewhere = personalInboxes.data.filter((row) => !owned.has(row.workspace_id));
  const inboxes = [...ownedInboxes.flatMap((page) => page.data), ...elsewhere];
  const google: GoogleGrant[] = [
    // An app-password Gmail inbox (imap_host set) has no grant.
    ...inboxes
      .filter((row) => row.provider === 'gmail' && !row.imap_host && (row.oauth_refresh_token || row.oauth_access_token))
      .map((row) => ({
        label: `inbox ${row.id}`,
        project: project.mail,
        account: address(row.email_address),
        token: () => decryptToken((row.oauth_refresh_token ?? row.oauth_access_token) as string),
      })),
    ...calendars.filter((row) => row.provider === 'google').map((row) => ({
      label: `calendar ${row.id}`,
      project: project.connections,
      account: address(row.account),
      token: () => refreshFromSecret(row.secret),
    })),
    ...books.filter((row) => row.provider === 'google').map((row) => ({
      label: `address book ${row.id}`,
      project: project.connections,
      account: null,
      token: () => refreshFromSecret(row.secret),
    })),
    ...drives.filter((row) => row.provider === 'google_drive').map((row) => ({
      label: `drive ${row.id}`,
      project: project.drive,
      account: address(row.account_email),
      token: () => decryptToken(row.oauth_refresh_token),
    })),
  ];
  const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);
  return {
    google,
    privateInboxIds: ids(elsewhere),
    ids: {
      inboxes: ids(inboxes),
      calendar_connections: ids(calendars),
      address_book_connections: ids(books),
      cloud_storage_connections: ids(drives),
    },
  };
}

/** `project account` pairs still used by a connection that is not going away. */
async function survivingGrants(service: Service, doomed: DoomedConnections): Promise<Set<string>> {
  const project = projects();
  const accounts = [...new Set(doomed.google.flatMap((grant) => (grant.account ? [grant.account] : [])))];
  const kept = new Set<string>();
  // Addresses are stored as entered, so match without case. `_`, `%` and `*`
  // are wildcards here; the exact comparison below decides.
  for (const account of accounts) {
    const pattern = account.replace(/[\\%_]/g, (char) => `\\${char}`);
    const [inboxes, calendars, drives] = await Promise.all([
      service.from('inboxes').select('id, email_address, imap_host').eq('provider', 'gmail').is('deleted_at', null)
        .ilike('email_address', pattern),
      service.from('calendar_connections').select('id, account').eq('provider', 'google').ilike('account', pattern),
      service.from('cloud_storage_connections').select('id, account_email').eq('provider', 'google_drive')
        .ilike('account_email', pattern),
    ]);
    const failed = inboxes.error ?? calendars.error ?? drives.error;
    if (failed) throw new Error(failed.message);
    const note = (rows: Array<{ id: string; at: string | null }>, going: string[], id: string | null) => {
      if (rows.some((row) => address(row.at) === account && !going.includes(row.id))) kept.add(`${id} ${account}`);
    };
    note((inboxes.data ?? []).filter((row) => !row.imap_host).map((row) => ({ id: row.id, at: row.email_address })),
      doomed.ids.inboxes, project.mail);
    note((calendars.data ?? []).map((row) => ({ id: row.id, at: row.account })),
      doomed.ids.calendar_connections, project.connections);
    note((drives.data ?? []).map((row) => ({ id: row.id, at: row.account_email })),
      doomed.ids.cloud_storage_connections, project.drive);
  }
  return kept;
}

/** Revokes the Google grants, while the tokens still exist. Never throws. */
export async function revokeDoomedGoogleGrants(service: Service, doomed: DoomedConnections, label: string): Promise<void> {
  if (doomed.google.length === 0) return;
  let kept: Set<string> | null = null;
  try {
    kept = await survivingGrants(service, doomed);
  } catch (err) {
    // Unknown means a colleague's mailbox could break. The person's own
    // tokens are deleted either way.
    console.error(`[${label}] shared Google grant lookup failed, grants not revoked:`, (err as Error).message);
  }
  if (!kept) return;
  const inUse = (grant: GoogleGrant) =>
    grant.account
      ? kept.has(`${grant.project} ${grant.account}`)
      // An address book does not record its account. Next to a grant that is
      // kept in the same project it may well be the same one.
      : doomed.google.some((other) => other.account && other.project === grant.project && kept.has(`${other.project} ${other.account}`));
  await Promise.all(
    doomed.google.map(async (grant) => {
      if (inUse(grant)) {
        console.warn(`[${label}] Google grant kept for ${grant.label}: another connection still uses it`);
        return;
      }
      try {
        await revokeGoogleGrant(grant.token());
      } catch (err) {
        console.error(`[${label}] Google revocation failed for ${grant.label}:`, (err as Error)?.message ?? 'unknown error');
      }
    }),
  );
}

/**
 * Deletes the calendar, address book and drive connections, and disconnects
 * the private mailboxes in other people's workspaces. Mailboxes in owned
 * workspaces are disconnected by the caller with the workspace itself.
 */
export async function deleteConnections(service: Service, doomed: DoomedConnections, now: string, label: string): Promise<DbError> {
  const chunks = (ids: string[]) =>
    Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
  for (const table of CONNECTION_TABLES) {
    for (const ids of chunks(doomed.ids[table])) {
      const { error } = await service.from(table).delete().in('id', ids);
      if (error) return error;
    }
  }
  for (const ids of chunks(doomed.privateInboxIds)) {
    const { error } = await service
      .from('inboxes')
      .update({
        deleted_at: now,
        status: 'revoked',
        updated_at: now,
        oauth_access_token: null,
        oauth_refresh_token: null,
        imap_password: null,
      })
      .in('id', ids)
      // Shared with the workspace since the lookup: no longer the person's.
      .eq('visibility', 'private');
    if (error) return error;
    await cancelQueuedMail(service, { inboxIds: ids }, label);
  }
  return null;
}
