/**
 * Erase one account at once, for a verified erasure request through support
 * (GDPR Art. 17). The same path as the Delete account button, then the final
 * erasure without the 30-day wait, then the confirmation email.
 *
 * BEFORE RUNNING: confirm the request came from the account's own address (or
 * get a reply from it). Use /ticket for the reply.
 *
 * DRY RUN BY DEFAULT: prints what it found and what it would do. `--apply`
 * does it:
 *   1. If the account is not deleted yet: softDeleteAccount() (cancel Stripe
 *      subscriptions, revoke Google grants, erase mailbox credentials, revoke
 *      keys and AI app connections, cancel queued mail, drop memberships,
 *      ban + stamp deleted_at). Exactly what the button does.
 *   2. public.erase_account_now(): erases the account like the daily purge
 *      (migration 20261208150000) and queues the erasure notice.
 *   3. runErasureNotices(): deletes the Stripe customer when it never paid,
 *      sends the "your account data is erased" email, blanks the address.
 *
 * Usage, from apps/web:
 *   node --experimental-strip-types --import ./scripts/register-ts-alias.mjs \
 *     scripts/erase-account.ts --email person@example.com [--locale nb] [--apply] [--env-file PATH]
 *
 * Env: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY,
 * RESEND_API_KEY (and optionally LIFECYCLE_EMAIL_FROM, APP_ENV,
 * EMAIL_RECIPIENT_ALLOWLIST), read from the environment, else from --env-file,
 * else apps/web/.env.local, which points at PRODUCTION. Staging: pass
 * --env-file with the staging values.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
function arg(name: string): string | null {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
}
const APPLY = args.includes('--apply');
const EMAIL = (arg('--email') ?? '').trim().toLowerCase();
const LOCALE = arg('--locale');
const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = arg('--env-file') ?? resolve(webRoot, '.env.local');

const KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'STRIPE_SECRET_KEY',
  'RESEND_API_KEY',
  'LIFECYCLE_EMAIL_FROM',
  'APP_ENV',
  'EMAIL_RECIPIENT_ALLOWLIST',
];
try {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (m && KEYS.includes(m[1]) && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
} catch {
  // No file: the environment must carry the keys.
}

if (!EMAIL || !EMAIL.includes('@')) {
  console.error('Usage: scripts/erase-account.ts --email person@example.com [--locale nb] [--apply] [--env-file PATH]');
  process.exit(2);
}

const { createServiceRoleClient } = await import('@/lib/supabase/service');
const { stripe } = await import('@/lib/stripe/client');
const { softDeleteAccount } = await import('@/lib/account/soft-delete-account');
const { runErasureNotices } = await import('@/lib/account/erasure-notices');
const { liveStripeOps, pauseBetweenSends, resendErasureSender, supabaseNoticeStore } = await import('@/lib/account/erasure-notices-live');
const { accountDeletedLocale } = await import('@/lib/email/account-deleted');

const service = createServiceRoleClient();
console.log(`Target: ${process.env.NEXT_PUBLIC_SUPABASE_URL}`);

const { data: users, error: userError } = await service
  .from('users')
  .select('id, email, created_at, deleted_at')
  .ilike('email', EMAIL.replace(/[%_\\]/g, (c) => `\\${c}`));
if (userError) {
  console.error(`User lookup failed: ${userError.message}`);
  process.exit(1);
}
if (!users || users.length !== 1) {
  console.error(`Expected exactly one account for that address, found ${users?.length ?? 0}. Nothing done.`);
  process.exit(1);
}
const user = users[0];

const [{ data: owned }, { data: memberships }, { data: billing }] = await Promise.all([
  service.from('workspaces').select('id, deleted_at, plan, stripe_customer_id, acquisition_locale').eq('owner_id', user.id),
  service.from('workspace_members').select('workspace_id, role').eq('user_id', user.id),
  service.from('user_billing').select('plan, subscription_status, stripe_customer_id').eq('user_id', user.id).maybeSingle(),
]);
const ownedIds = (owned ?? []).map((w) => w.id);
const { count: inboxCount } = ownedIds.length
  ? await service.from('inboxes').select('id', { count: 'exact', head: true }).in('workspace_id', ownedIds)
  : { count: 0 };
const otherMemberships = (memberships ?? []).filter((m) => !ownedIds.includes(m.workspace_id)).length;
const customers = new Set(
  [billing?.stripe_customer_id, ...(owned ?? []).map((w) => w.stripe_customer_id)].filter((c): c is string => !!c),
);

console.log(
  JSON.stringify(
    {
      account_created: user.created_at,
      already_deleted_at: user.deleted_at,
      owned_workspaces: ownedIds.length,
      owned_live_workspaces: (owned ?? []).filter((w) => !w.deleted_at).length,
      inboxes: inboxCount ?? 0,
      member_of_other_workspaces: otherMemberships,
      plan: billing?.plan ?? null,
      subscription_status: billing?.subscription_status ?? null,
      stripe_customers: customers.size,
    },
    null,
    2,
  ),
);

if (!APPLY) {
  console.log('\nDry run. Re-run with --apply to delete (if needed), erase now and send the confirmation.');
  process.exit(0);
}

if (!user.deleted_at) {
  const locale =
    accountDeletedLocale(LOCALE) ??
    accountDeletedLocale((owned ?? []).find((w) => w.acquisition_locale)?.acquisition_locale) ??
    null;
  const result = await softDeleteAccount({ service, stripe, userId: user.id, locale, label: 'erase-account' });
  if (!result.ok) {
    console.error(`Teardown stopped, nothing erased: ${result.log}`);
    process.exit(1);
  }
  if (result.banError) console.error(`Auth ban failed (non-fatal): ${result.banError}`);
  // The auth trigger copies the stamp to public.users.deleted_at; wait for it.
  const { data: check } = await service.from('users').select('deleted_at').eq('id', user.id).maybeSingle();
  if (!check?.deleted_at) {
    console.error('public.users.deleted_at is still empty after the teardown. Not erasing; check the auth trigger.');
    process.exit(1);
  }
  console.log('1. Torn down (same as the Delete account button).');
} else {
  console.log('1. Already deleted by the person; teardown skipped.');
}

const { data: erased, error: eraseError } = await service.rpc('erase_account_now', { p_user_id: user.id });
if (eraseError) {
  console.error(`2. Erasure failed, nothing erased: ${eraseError.message}`);
  process.exit(1);
}
console.log(`2. Erased: ${JSON.stringify(erased)}`);

const report = await runErasureNotices({
  store: supabaseNoticeStore(service),
  stripe: liveStripeOps(stripe),
  send: resendErasureSender,
  pause: pauseBetweenSends,
  limit: 20,
});
console.log(`3. Notices: ${JSON.stringify(report)}`);
if (report.sent === 0) {
  console.error('The confirmation was not sent yet. The 15-minute dispatcher retries it.');
}
