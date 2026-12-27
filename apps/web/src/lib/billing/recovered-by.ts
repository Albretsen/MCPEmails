import type Stripe from 'stripe';

export const DUNNING_TEMPLATE_LIST = ['dunning_1', 'dunning_3', 'dunning_7', 'dunning_14'] as const;

export type RecoveredBy = 'customer' | 'retry' | 'unknown';

/** The pm_ id on a charge, intent or last_payment_error, whether Stripe expanded it or not. */
export function paymentMethodIdOf(value: unknown): string | null {
  if (typeof value === 'string') return value || null;
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id: unknown }).id;
    return typeof id === 'string' && id ? id : null;
  }
  return null;
}

/**
 * Best-effort attribution, shared by the webhook and the historical repair.
 * A changed method or 3DS is our signal for customer action. The same method
 * without 3DS suggests a retry, including when someone topped up their card.
 * Propagate API errors so the webhook can stamp unknown and a repair can abort.
 */
export async function recoveredBy(
  stripe: Pick<Stripe, 'invoices' | 'charges'>,
  customerId: string,
  invoiceId: string,
  failedPaymentMethodId: string | null,
): Promise<RecoveredBy> {
  // Stripe caps expansions at four levels. Fetch the paying charge separately.
  // Bound measurement latency so Stripe outages don't hold up the webhook.
  const options = { timeout: 3000, maxNetworkRetries: 0 };
  const invoice = await stripe.invoices.retrieve(invoiceId, {
    expand: ['payments.data.payment.payment_intent'],
  }, options);
  const customer = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
  if (invoice.status !== 'paid' || customer !== customerId || !invoice.payments || invoice.payments.has_more) {
    return 'unknown';
  }

  // Never guess which partial payment closed the invoice.
  const paid = invoice.payments.data.filter((entry) => entry.status === 'paid');
  if (paid.length !== 1) return 'unknown';
  const intent = paid[0].payment.payment_intent;
  if (!intent || typeof intent === 'string' || intent.status !== 'succeeded') return 'unknown';
  const charge = typeof intent.latest_charge === 'string'
    ? await stripe.charges.retrieve(intent.latest_charge, {}, options)
    : intent.latest_charge;
  if (!charge || charge.status !== 'succeeded') return 'unknown';
  if (charge.payment_method_details?.card?.three_d_secure) return 'customer';

  const paidWith = paymentMethodIdOf(charge.payment_method) ?? paymentMethodIdOf(intent.payment_method);
  if (!failedPaymentMethodId || !paidWith) return 'unknown';
  return paidWith === failedPaymentMethodId ? 'retry' : 'customer';
}
