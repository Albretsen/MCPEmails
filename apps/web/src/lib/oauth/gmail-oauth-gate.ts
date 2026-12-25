import type { SupabaseClient } from '@supabase/supabase-js';
import { isProFeaturePlan } from '@/lib/plans/pro-features';
import type { Database } from '@/types/database.types';

/**
 * Who may start a NEW Gmail connection through Google sign-in (/auth/gmail).
 *
 * WHY THERE IS A GATE. The Google OAuth client behind /auth/gmail is published
 * but unverified (restricted Gmail scopes, no CASA). Google lets such a client
 * be granted by 100 users in its lifetime, the counter never resets, and
 * revoking or deleting an inbox does not give a slot back. On 2026-10-26 the
 * floor we can see (distinct addresses ever on a Gmail OAuth inbox row,
 * soft-deleted included) was 95, growing ~16 a month while the option was open
 * to every plan. Hitting 100 makes Google refuse every new user on its own
 * screen, after they have clicked through our modal.
 *
 * The rule:
 *   - Reconnecting an inbox that already exists is never gated here. The same
 *     Google account re-consenting does not use a new slot, and existing
 *     connections must keep working on every plan.
 *   - A new connection needs Pro or Business (plans `solo` and `pro`).
 *   - And the cap must have more than GMAIL_OAUTH_RESERVE slots left. Below
 *     that, only an explicit, expiring support invite may use the reserve and the owner is alerted.
 *
 * App password stays the default Gmail path on every plan.
 *
 * `used` is the larger of our own floor and the last hand-entered Cloud
 * Console figure in admin_oauth_cap_snapshots, so recording the real number
 * there tightens the gate at once.
 */

export const GMAIL_OAUTH_USER_CAP = 100;
/** Hide the option once fewer than this many lifetime slots remain. */
export const GMAIL_OAUTH_RESERVE = 5;

export type GmailOAuthRefusal = 'plan' | 'cap';

export interface GmailOAuthCapState {
  /** Lifetime grants counted so far (a floor), or null when unreadable. */
  used: number | null;
  /** Slots left, or null when unreadable. */
  remaining: number | null;
  /** True when new connections must stop (also when the count is unreadable). */
  closed: boolean;
}

export interface GmailOAuthAccess {
  allowed: boolean;
  refusal: GmailOAuthRefusal | null;
}

/** Pure: is the cap closed for a given used count? Unknown counts close it. */
export function decideGmailOAuthCap(used: number | null): GmailOAuthCapState {
  if (used == null || !Number.isFinite(used)) return { used: null, remaining: null, closed: true };
  const remaining = Math.max(0, GMAIL_OAUTH_USER_CAP - used);
  return { used, remaining, closed: remaining < GMAIL_OAUTH_RESERVE };
}

/** Pure: may this workspace start a new Gmail OAuth connection? */
export function decideGmailOAuthAccess(input: { plan: string | null; capClosed: boolean }): GmailOAuthAccess {
  if (!isProFeaturePlan(input.plan)) return { allowed: false, refusal: 'plan' };
  if (input.capClosed) return { allowed: false, refusal: 'cap' };
  return { allowed: true, refusal: null };
}

/**
 * Read the cap. Service-role client only (gmail_oauth_cap_summary is granted to
 * service_role alone). Fails closed: a failed read hides the option rather than
 * risk sending someone to Google's refusal screen.
 */
export async function loadGmailOAuthCapState(serviceClient: SupabaseClient<Database>): Promise<GmailOAuthCapState> {
  try {
    const { data, error } = await serviceClient.rpc('gmail_oauth_cap_summary');
    const row = Array.isArray(data) ? data[0] : null;
    if (error || !row) return decideGmailOAuthCap(null);
    const floor = typeof row.distinct_ever === 'number' ? row.distinct_ever : null;
    const reported = typeof row.google_reported_users === 'number' ? row.google_reported_users : null;
    const used = floor == null ? null : Math.max(floor, reported ?? 0);
    return decideGmailOAuthCap(used);
  } catch {
    return decideGmailOAuthCap(null);
  }
}

export const GMAIL_OAUTH_CAP_EVENT = 'gmail.oauth_cap_closed';
/** At most one alert per this window, however many requests see the cap closed. */
export const GMAIL_OAUTH_ALERT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Tell the owner the gate has closed: a system_events row, which system-notify
 * turns into an email. Deduplicated to one per GMAIL_OAUTH_ALERT_WINDOW_MS.
 * Never throws; an unreadable count is logged but not emailed (it is not the
 * cap closing).
 */
export async function alertGmailOAuthCapClosed(
  serviceClient: SupabaseClient<Database>,
  state: GmailOAuthCapState,
  now: Date = new Date(),
): Promise<'sent' | 'deduped' | 'skipped'> {
  try {
    if (!state.closed) return 'skipped';
    if (state.used == null) {
      console.warn('[gmail-oauth-gate] cap count unreadable; Gmail sign-in hidden for new connections');
      return 'skipped';
    }
    console.warn(`[gmail-oauth-gate] Gmail OAuth closed to new connections: ${state.used}/${GMAIL_OAUTH_USER_CAP} used`);
    const since = new Date(now.getTime() - GMAIL_OAUTH_ALERT_WINDOW_MS).toISOString();
    const { count, error } = await serviceClient
      .from('system_events')
      .select('id', { count: 'exact', head: true })
      .eq('event_type', GMAIL_OAUTH_CAP_EVENT)
      .gte('created_at', since);
    if (error || (count ?? 0) > 0) return 'deduped';
    await serviceClient.rpc('emit_system_event', {
      p_event_type: GMAIL_OAUTH_CAP_EVENT,
      p_payload: {
        used: state.used,
        remaining: state.remaining,
        cap: GMAIL_OAUTH_USER_CAP,
        reserve: GMAIL_OAUTH_RESERVE,
      },
    });
    return 'sent';
  } catch (err) {
    console.warn('[gmail-oauth-gate] alert failed', err instanceof Error ? err.message : err);
    return 'skipped';
  }
}


/** Most unknown addresses one app-review invite may add. */
export const GMAIL_OAUTH_MAX_EXTRA_ADDRESSES = 3;

/**
 * Only trust app_metadata from auth.getUser(). Support can invite a confirmed
 * user to connect their own address and an optional second approved mailbox.
 * Check Google's returned identity too: login_hint alone is not enforcement.
 *
 * `extra_addresses` (a small number) is for an app-review account only: the
 * reviewer connects a Google account of their own, whose address we cannot
 * know in advance. Every address ever connected through Google in that
 * workspace, other than the named ones, uses one of them, deleted rows included.
 */

export async function resolveGmailOAuthAccess(
  db: SupabaseClient<Database>,
  input: {
    plan: string | null;
    cap: GmailOAuthCapState;
    workspaceId: string;
    user: { email?: string; email_confirmed_at?: string; app_metadata: Record<string, unknown> };
    returnedEmail?: string;
  },
): Promise<GmailOAuthAccess & { loginHint?: string; selectAccount?: boolean }> {
  const { plan, cap, workspaceId, user, returnedEmail } = input;
  const normal = decideGmailOAuthAccess({ plan, capClosed: cap.closed });
  if (normal.refusal !== 'cap' || !cap.remaining || !workspaceId || !user.email_confirmed_at) return normal;

  const invite = user.app_metadata.gmail_oauth_invite;
  if (!invite || typeof invite !== 'object' || !('workspace_id' in invite)
      || invite.workspace_id !== workspaceId || !('expires_at' in invite)
      || typeof invite.expires_at !== 'string' || !(Date.parse(invite.expires_at) > Date.now())
      || !('email' in invite) || typeof invite.email !== 'string') return normal;
  const email = user.email?.toLowerCase();
  if (!email || invite.email !== email) return normal;
  const addresses = [email];
  if ('secondary_email' in invite && typeof invite.secondary_email === 'string'
      && invite.secondary_email && invite.secondary_email !== email) {
    addresses.push(invite.secondary_email.toLowerCase());
  }
  const returned = returnedEmail?.toLowerCase();
  const extra = 'extra_addresses' in invite && Number.isInteger(invite.extra_addresses)
    ? Math.min(Number(invite.extra_addresses), GMAIL_OAUTH_MAX_EXTRA_ADDRESSES)
    : 0;
  if (extra > 0 && (returned === undefined || !addresses.includes(returned))) {
    const { data: rows, error: rowsError } = await db.from('inboxes').select('email_address,deleted_at')
      .eq('workspace_id', workspaceId).in('provider', ['gmail']);
    if (rowsError || !rows) return normal;
    const others = rows.filter(row => !addresses.includes(row.email_address.toLowerCase()));
    const taken = new Set(others.map(row => row.email_address.toLowerCase()));
    // A counted address may come back after a disconnect: it uses no new place.
    const mayReturn = returned === undefined ? others.some(row => row.deleted_at) : taken.has(returned);
    if (taken.size < extra || mayReturn) {
      return { allowed: true, refusal: null, selectAccount: true };
    }
  }
  if (returned !== undefined && !addresses.includes(returned)) return normal;

  // Retire each grant independently. A disconnected IMAP inbox has never
  // consumed a Gmail grant and can be restored using Google sign-in.
  const { data, error } = await db.from('inboxes').select('email_address,provider,deleted_at')
    .eq('workspace_id', workspaceId).in('email_address', addresses);
  if (error || !data) return normal;
  const available = addresses.filter(address => !data.some(row =>
    row.email_address.toLowerCase() === address && !(row.provider === 'imap' && row.deleted_at)
  ));
  if (!available.length || (returned !== undefined && !available.includes(returned))) return normal;
  return available.length > 1
    ? { allowed: true, refusal: null, selectAccount: true }
    : { allowed: true, refusal: null, loginHint: available[0] };
}
