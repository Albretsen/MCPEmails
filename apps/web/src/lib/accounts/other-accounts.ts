/**
 * One person, one MCPEmails account (Linear MCPE-16).
 *
 * People ended up with two accounts: signed up with email and password, later
 * pressed "Continue with Google" with another address, and got a second, empty
 * account. Their mailbox, plan or a held send was then in the account they
 * were not looking at. Row level security hides other accounts, so nothing
 * noticed. This module is the web side of the lookups in
 * supabase/migrations/20261201200000_one_account_lookups.sql.
 *
 * Privacy rule, enforced in SQL and kept here: another account is only ever
 * described to someone who provably owns it (see the migration header for the
 * matching rule), and then only by a masked sign-in address and counts. A
 * mailbox connected "somewhere else" is said without saying where or whose.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';

/** One row of public.my_other_accounts(). */
export interface OtherAccountRow {
  match: string;
  masked_email: string | null;
  mailbox_count: number | null;
  paid: boolean | null;
  held_count: number | null;
}

/** What the dashboard banner shows. */
export type OtherAccountNotice =
  | { kind: 'owned'; maskedEmail: string; mailboxes: number; paid: boolean; held: number }
  | { kind: 'login_connected' };

/**
 * The banner's model from the RPC rows: owned accounts that hold something
 * first (an empty second account is noise; the one holding mailboxes, a plan
 * or a held send is what the person is missing), then the bare
 * "your sign-in address is a mailbox in another account" notice when nothing
 * else explains it. At most one notice: the dashboard shows one line.
 */
export function otherAccountNotice(rows: readonly OtherAccountRow[] | null | undefined): OtherAccountNotice | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const owned = rows
    .filter((r) => (r.match === 'mailbox' || r.match === 'identity') && typeof r.masked_email === 'string' && r.masked_email.includes('***@'))
    .map((r) => ({
      kind: 'owned' as const,
      maskedEmail: r.masked_email as string,
      mailboxes: Math.max(0, Number(r.mailbox_count) || 0),
      paid: r.paid === true,
      held: Math.max(0, Number(r.held_count) || 0),
    }))
    .filter((n) => n.mailboxes > 0 || n.paid || n.held > 0)
    .sort((a, b) => weight(b) - weight(a));
  if (owned.length > 0) return owned[0];
  if (rows.some((r) => r.match === 'login_connected')) return { kind: 'login_connected' };
  return null;
}

function weight(n: { mailboxes: number; paid: boolean; held: number }): number {
  return n.held * 1000 + (n.paid ? 100 : 0) + n.mailboxes;
}

type RpcClient = Pick<SupabaseClient<Database>, 'rpc'>;

/**
 * The dashboard's notice for the signed-in user, or null. Never throws: a
 * failed lookup shows no banner rather than breaking the page.
 */
export async function loadOtherAccountNotice(supabase: RpcClient): Promise<OtherAccountNotice | null> {
  try {
    const { data, error } = await supabase.rpc('my_other_accounts');
    if (error) {
      console.error('[other-accounts] lookup failed:', error.message);
      return null;
    }
    return otherAccountNotice(data);
  } catch (error) {
    console.error('[other-accounts] lookup threw:', error instanceof Error ? error.message : String(error));
    return null;
  }
}

/**
 * Ids of the signed-in user's own mailboxes that are also connected in an
 * account they are not a member of. Empty on any failure.
 */
export async function loadInboxesConnectedElsewhere(supabase: RpcClient): Promise<Set<string>> {
  try {
    const { data, error } = await supabase.rpc('my_inboxes_connected_elsewhere');
    if (error || !Array.isArray(data)) return new Set();
    return new Set(data.map((r) => r.inbox_id).filter((id) => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

/** Whether the signed-in user's account has a password. Null when unknown. */
export async function loadHasPassword(supabase: RpcClient): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.rpc('my_has_password');
    if (error || typeof data !== 'boolean') return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Right after a connect: is this address also live in a workspace the person
 * connecting is not a member of? Service-role client (RLS hides those rows).
 * The answer is about the person's own mailbox, which they just proved they
 * control, and says nothing about whose account it is. False on any failure:
 * a warning that cannot be computed is not shown, and the connect stands.
 */
export async function connectedInAnotherAccount(db: Pick<SupabaseClient<Database>, 'from'>, userId: string, email: string): Promise<boolean> {
  const address = (email ?? '').trim();
  if (!address || !userId) return false;
  try {
    const [{ data: memberships, error: mErr }, { data: rows, error: iErr }] = await Promise.all([
      db.from('workspace_members').select('workspace_id').eq('user_id', userId),
      db.from('inboxes').select('workspace_id').in('email_address', [...new Set([address, address.toLowerCase()])]).is('deleted_at', null),
    ]);
    if (mErr || iErr || !Array.isArray(rows)) return false;
    const mine = new Set((memberships ?? []).map((m) => m.workspace_id));
    return rows.some((r) => !mine.has(r.workspace_id));
  } catch {
    return false;
  }
}

/** The query flag the OAuth connect callbacks add to their success redirect. */
export const CONNECTED_ELSEWHERE_PARAM = 'elsewhere';
