import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { stripe } from '@/lib/stripe/client';
import { softDeleteAccount } from '@/lib/account/soft-delete-account';
import { accountDeletedLocale, sendAccountDeletedEmail } from '@/lib/email/account-deleted';

/**
 * DELETE /api/user/delete-account
 *
 * Soft-deletes every workspace the authenticated user owns (and all associated
 * data), removes the user from any workspace they were invited to, then signs
 * them out.
 *
 * Steps:
 *   1. Authenticate the requesting user via Supabase session cookie.
 *   2. Validate the request body: confirmEmail must exactly match the user's email.
 *   3. Look up ALL workspaces the user owns.
 *   3b. Cancel the user's Stripe subscriptions immediately. If Stripe fails,
 *      stop here: nothing is torn down and the account stays usable, rather
 *      than leaving a subscription charging an account that no longer exists.
 *   3c. Revoke the Google grant of every Gmail inbox in the owned workspaces,
 *      while the tokens still exist. Best effort, never blocks.
 *   4. For each owned workspace: revoke API keys + OAuth refresh chains,
 *      disconnect inboxes and null their encrypted credentials, drop pending
 *      invites, and soft-delete the workspace. Then cancel the scheduled
 *      sends and held approvals queued for those inboxes (best effort).
 *   4b. In EVERY workspace (owned or not): revoke the user's own API keys and
 *      OAuth refresh chains and delete their pending authorization codes.
 *   5. Remove the user's membership rows everywhere (owned + invited).
 *   6. Ban the auth user via the service-role admin API (~100-year ban_duration)
 *      so the credentials can no longer be used to log in. Its
 *      app_metadata.deleted_at stamp is copied to public.users.deleted_at by
 *      a trigger, which starts the 30-day purge clock.
 *   7. Sign the user out (invalidate session cookies).
 *   8. After the response: the confirmation email (lib/email/account-deleted).
 *   9. Return { success: true }.
 *
 * The 30-day purge (purge_deleted_accounts() -> _erase_account(), migration
 * 20261208150000): everything above is a soft delete. A daily job erases what
 * is left once public.users.deleted_at is 29 days old: the account's activity
 * log, auth log, support-ticket contents, signup event, and then the
 * auth.users row itself, which cascades to public.users, the owned workspaces
 * and everything under them. It queues the "your data is erased" email
 * (account_erasure_notices). Until then the banned row keeps the address taken.
 * Published at /security#deletion and in the DPA, section 8.
 *
 * Security:
 *   - Requires a valid session cookie.
 *   - Requires exact email confirmation: prevents accidental or CSRF-driven deletion.
 *   - Only the workspace owner may delete it (verified via the owner_id lookup
 *     on the authenticated client below).
 *   - The soft-delete mutations use the service-role client: setting deleted_at
 *     moves each row out of its SELECT policy (deleted_at IS NULL, or, for
 *     workspaces, my_workspace_ids() no longer returning the id), which
 *     Postgres rejects under the user's RLS context as "new row violates
 *     row-level security policy". Authorization is fully established before any
 *     mutation, and every write is scoped to the owned workspace_id.
 *   - After teardown, the auth user is permanently banned (ban_duration ~100 years)
 *     via auth.admin.updateUserById so that credentials can never be reused to log in.
 *   - No credentials, tokens, or secrets are logged.
 *   - Data is soft-deleted here and purged 30 days later (see above).
 */
export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const supabase = await createClient();

  // 1. Authenticate.
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  // 2. Parse and validate request body.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }

  const { confirmEmail, locale: requestedLocale } = body as { confirmEmail?: unknown; locale?: unknown };

  if (typeof confirmEmail !== 'string' || confirmEmail.trim().length === 0) {
    return NextResponse.json(
      { error: 'Email confirmation is required.' },
      { status: 400 },
    );
  }

  // Compare case-insensitively to be tolerant of capitalisation differences.
  if (confirmEmail.trim().toLowerCase() !== (user.email ?? '').toLowerCase()) {
    return NextResponse.json(
      { error: 'Email address does not match. Please type your exact email address.' },
      { status: 400 },
    );
  }

  // 3-6. The shared teardown (src/lib/account/soft-delete-account.ts): look up
  //      owned workspaces, cancel Stripe subscriptions (a failure stops here),
  //      revoke Google grants, tear down owned workspaces, revoke the user's
  //      own credentials everywhere, drop memberships, then ban + stamp
  //      deleted_at, which starts the 30-day purge clock. The same function
  //      runs for support erasure requests (scripts/erase-account.ts).
  const service = createServiceRoleClient();
  const emailLocale = accountDeletedLocale(requestedLocale);
  const result = await softDeleteAccount({
    service,
    stripe,
    userId: user.id,
    locale: emailLocale,
    label: 'delete-account',
  });
  if (!result.ok) {
    console.error(`[delete-account] ${result.log}`);
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  if (result.banError) {
    console.error('[delete-account] auth ban failed (non-fatal):', result.banError);
  }
  const { ownedWorkspaces } = result;
  const now = result.deletedAt;

  // 7. Sign the user out to invalidate all session cookies.
  //    Failures here are non-fatal: the workspace is already deleted and the
  //    user will be locked out on next page load regardless.
  const { error: signOutError } = await supabase.auth.signOut();
  if (signOutError) {
    console.error('[delete-account] signOut failed (non-fatal):', signOutError.message);
  }

  // 8. The written confirmation, after the response. Language: the dashboard's
  //    interface locale when it sent one, else the landing-page locale of an
  //    owned workspace, else English.
  const to = user.email;
  if (to) {
    const locale =
      emailLocale ??
      accountDeletedLocale(ownedWorkspaces.find((w) => w.acquisition_locale)?.acquisition_locale) ??
      'en';
    const deletedAt = new Date(now);
    after(() => sendAccountDeletedEmail({ to, deletedAt, locale }));
  }

  return NextResponse.json({ success: true }, { status: 200 });
}
