/**
 * The live adapters for lib/account/erasure-notices.ts: the Supabase store,
 * Stripe and Resend. Kept apart so the runner stays testable without them.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';
import type { Database } from '@/types/database.types';
import { createResend } from '@/lib/email/resend';
import { lifecycleFrom } from '@/lib/email/lifecycle';
import { SUPPORT_INBOX } from '@/lib/support/emails';
import type { ErasureNoticeRow, ErasureNoticeStore, Sender, StripeOps } from '@/lib/account/erasure-notices';

export function supabaseNoticeStore(service: SupabaseClient<Database>): ErasureNoticeStore {
  return {
    async claim(limit) {
      const { data, error } = await service.rpc('claim_account_erasure_notices', { p_limit: limit });
      if (error) throw new Error(`claim failed: ${error.message}`);
      return (data ?? []) as unknown as ErasureNoticeRow[];
    },
    async close(id, fields) {
      const { error } = await service
        .from('account_erasure_notices')
        .update({
          status: fields.status,
          stripe_outcome: fields.stripe_outcome,
          last_error: fields.last_error,
          sent_at: fields.status === 'sent' ? new Date().toISOString() : null,
          email: null,
          stripe_customer_ids: [],
        })
        .eq('id', id);
      if (error) throw new Error(`close failed: ${error.message}`);
    },
    async retry(id, fields) {
      const { error } = await service
        .from('account_erasure_notices')
        .update({ stripe_outcome: fields.stripe_outcome, last_error: fields.last_error })
        .eq('id', id);
      if (error) throw new Error(`retry failed: ${error.message}`);
    },
  };
}

export function liveStripeOps(stripe: Stripe): StripeOps {
  return {
    async hasPaid(customerId) {
      const charges = await stripe.charges.list({ customer: customerId, limit: 100 });
      if (charges.data.some((c) => c.status === 'succeeded' && (c.amount_captured ?? c.amount) > 0)) return true;
      const invoices = await stripe.invoices.list({ customer: customerId, status: 'paid', limit: 100 });
      return invoices.data.some((i) => (i.amount_paid ?? 0) > 0);
    },
    async deleteCustomer(customerId) {
      try {
        await stripe.customers.del(customerId);
      } catch (err) {
        if ((err as { code?: string }).code === 'resource_missing') return;
        throw err;
      }
    },
  };
}

/** Resend allows 2 requests per second per team. */
export const pauseBetweenSends = () => new Promise<void>((resolve) => setTimeout(resolve, 600));

function safeCode(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9_.:\- ]{1,120}$/i.test(value) ? value : 'unexpected_response';
}

/** One attempt per call; the Idempotency-Key stops a double send on retry. */
export const resendErasureSender: Sender = async (email) => {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, reason: 'no_api_key' };
  try {
    const { data, error } = await createResend(key, undefined, undefined, 'account').emails.send(
      {
        from: lifecycleFrom(),
        replyTo: SUPPORT_INBOX,
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
      },
      { idempotencyKey: email.idempotencyKey },
    );
    // The name (e.g. rate_limit_exceeded) is short and stable; the message is not.
    if (error) return { ok: false, reason: safeCode((error as { name?: string }).name ?? error.message) };
    return { ok: true, id: data?.id ?? null };
  } catch (err) {
    return { ok: false, reason: safeCode(err instanceof Error ? err.message : 'unexpected_error') };
  }
};
