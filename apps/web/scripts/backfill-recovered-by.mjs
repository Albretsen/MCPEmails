/**
 * From apps/web, with the production Supabase URL and service role key set
 * and the Stripe CLI signed in to the corresponding live account:
 *   node --import ./scripts/register-ts-alias.mjs scripts/backfill-recovered-by.mjs
 * Dry run by default. Only after approval, repeat with --apply=<plan digest>.
 * Any changed plan requires a fresh review. No webhook replay or mail dispatch.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DUNNING_TEMPLATE_LIST, recoveredBy } from '../src/lib/billing/recovered-by.ts';
import { createServiceRoleClient } from '../src/lib/supabase/service.ts';

// Like scripts/vat-returns, use the CLI's live profile. Never put a key on argv.
function stripeGet(resource, id, expand = []) {
  // Treat Stripe IDs as opaque path segments. Some payment methods use a
  // different charge prefix, so validate the returned object instead.
  if (!/^[a-zA-Z0-9_]+$/.test(id)) throw new Error('Invalid Stripe ID');
  const json = execFileSync('stripe', [
    'get', '/v1/' + resource + '/' + id, '--live', '--stripe-version', '2026-09-30.endive',
    ...expand.flatMap((path) => ['-e', path]),
  ], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
  const result = JSON.parse(json);
  const object = resource === 'invoices' ? 'invoice' : 'charge';
  if (result.error || !result.livemode || result.id !== id || result.object !== object) {
    throw new Error('Stripe read failed');
  }
  return result;
}

const liveStripe = {
  invoices: { retrieve: (id, params) => stripeGet('invoices', id, params.expand) },
  charges: { retrieve: (id) => stripeGet('charges', id) },
};

export async function backfill(db, stripe, project, applyDigest) {
  // Include already sent rows: the dashboard reads the first attribution
  // anywhere in the sequence. Do not fetch addresses or the entire payload.
  const sequences = new Map();
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from('billing_email_sends')
      .select('id,stripe_customer_id,scope_key,recovered_by,cancel_reason,cancelled_at,sent_at,failed:payload->>failedPaymentMethodId')
      .in('template', DUNNING_TEMPLATE_LIST)
      .order('id').range(from, from + 499);
    if (error) throw error;
    for (const row of data) {
      const key = JSON.stringify([row.stripe_customer_id, row.scope_key]);
      if (!sequences.has(key)) sequences.set(key, []);
      sequences.get(key).push(row);
    }
    if (data.length < 500) break;
  }

  const plan = [];
  const counts = { customer: 0, retry: 0, unresolved: 0, skipped: 0, rows: 0, written: 0 };
  for (const rows of sequences.values()) {
    if (!rows.some((r) => r.recovered_by === 'unknown')) continue;
    const { stripe_customer_id: customer, scope_key: invoice } = rows[0];
    const methods = new Set(rows.map((r) => r.failed).filter(Boolean));
    const recovered = (r) => r.cancel_reason === 'payment_recovered' && r.cancelled_at;
    if (!customer || !invoice.startsWith('in_') || methods.size > 1 || !rows.some(recovered)
        || rows.some((r) => r.recovered_by !== 'unknown' || (!r.sent_at && !recovered(r)))) {
      counts.skipped++;
      continue;
    }
    const by = await recoveredBy(stripe, customer, invoice, [...methods][0] ?? null);
    if (by === 'unknown') {
      counts.unresolved++;
      continue;
    }
    plan.push({ customer, invoice, ids: rows.map((r) => r.id), by });
    counts[by]++;
    counts.rows += rows.length;
  }

  // Finish every Stripe read before any update. Bind approval to this project,
  // the exact rows and their proposed values, even if the counts stay the same.
  const digest = createHash('sha256').update(JSON.stringify([project, plan])).digest('hex');
  if (applyDigest !== undefined && plan.length) {
    if (applyDigest !== digest) throw new Error('Plan changed. Review a fresh dry run.');
    for (const { customer, invoice, ids, by } of plan) {
      const { data, error } = await db.from('billing_email_sends')
        .update({ recovered_by: by })
        .eq('stripe_customer_id', customer).eq('scope_key', invoice)
        .in('template', DUNNING_TEMPLATE_LIST).in('id', ids)
        .eq('recovered_by', 'unknown').select('id');
      if (error) throw error;
      if (data.length !== ids.length) throw new Error('Concurrent change. Review a fresh dry run.');
      counts.written += data.length;
    }
  }
  return { ...counts, digest };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && !/^--apply=[a-f0-9]{64}$/.test(args[0]))) {
    throw new Error('Run without arguments for a dry run, or with --apply=<reviewed digest>.');
  }
  try {
    const report = await backfill(createServiceRoleClient(), liveStripe,
      process.env.NEXT_PUBLIC_SUPABASE_URL, args[0]?.slice('--apply='.length));
    console.log(args.length ? 'Apply' : 'Dry run', report);
  } catch (error) {
    // CLI errors can include full Stripe responses. Keep them out of logs.
    const reason = ['Stripe read failed', 'Invalid Stripe ID', 'Plan changed. Review a fresh dry run.',
      'Concurrent change. Review a fresh dry run.'].includes(error.message) ? error.message : error.code || 'Read or update error';
    console.error(reason, 'Backfill stopped. Check access and run a fresh dry run before applying any remaining changes.');
    process.exitCode = 1;
  }
}
