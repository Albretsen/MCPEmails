import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import type { FunnelEntryPoint } from '@/lib/analytics/product-funnel';

import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { stripe } from '@/lib/stripe/client';
import { discardNewStripeCustomer, getOrCreateStripeCustomer } from '@/lib/stripe/customer';
import { adaptivePricingParam } from '@/lib/stripe/adaptive-pricing';
import { amountOnPrice } from '@/lib/stripe/billed-amount';
import {
  BRL_PASS_METHODS,
  BRL_SUBSCRIPTION_METHODS,
  brlCandidate,
  brlUnitAmount,
  pixMandateOptions,
} from '@/lib/stripe/brl';
import { jpyCandidate, jpyUnitAmount } from '@/lib/stripe/jpy';
import {
  INR_PASS_METHODS,
  INR_SUBSCRIPTION_METHODS,
  inrCandidate,
  inrUnitAmount,
  upiMandateOptions,
} from '@/lib/stripe/inr';
import {
  CHINA_ARM,
  chinaPassSessionParams,
  chinaWalletsFor,
  missingWallets,
  type ChinaWalletsMode,
} from '@/lib/stripe/china-wallets';
import {
  checkoutCurrencyFor,
  checkoutPresentsEur,
  forceUsdEnabled,
} from '@/lib/stripe/currency';
import {
  automaticTaxEnabled,
  checkoutPaperworkParams,
  checkoutTaxParams,
  paymentMethodConfigurationId,
} from '@/lib/stripe/tax-switch';
import { effectiveStripeEnv } from '@/lib/stripe/eur-launch';
import { localUnitAmount } from '@/lib/stripe/local-currency';
import { sanitizedCountry } from '@/lib/acquisition-country.mjs';
import { checkoutReassurance } from '@/lib/billing/checkout-reassurance.mjs';
import {
  checkoutLocale,
  checkoutLocalePrefix,
  stripeCheckoutLocale,
  type CheckoutLocale,
} from '@/lib/stripe/checkout-locale';
import { checkoutSessionIdOrNull } from '@/lib/email/abandoned-checkout';
import { SWITCH_FREE_METADATA_KEY } from '@/lib/billing/lifecycle-queue';
import { reminderLocale } from '@/lib/email/abandoned-checkout-templates';
import {
  PERSONAL_PASS_3M,
  PLANS,
  basePlanItem,
  businessSeatPriceId,
  businessSeatQuantity,
  isBusinessSeatPriceId,
  personalPassPriceId,
  extraMailboxQuantity,
  mailboxAddonPriceId,
  planCommitmentRank,
  getPlanByStripePriceId,
  retainedPriceGenerationId,
  canonicalPriceId,
  inclusivePriceId,
  isInclusiveTwin,
  subscriptionBillsInclusive,
  type PlanId,
  type BillingInterval,
} from '@/lib/stripe/plans';
import { businessPriceFor, FOUNDER_METADATA_KEY, FOUNDER_OFFER_TAG } from '@/lib/stripe/founder-offer';
import { currentFounderOffer } from '@/lib/stripe/founder-offer-server';
import {
  countOwnedInboxes,
  mailboxAddonItemChanges,
  readMailboxAddonState,
  type MailboxAddonItemChange,
} from '@/lib/stripe/mailbox-addon';
import {
  businessSeatPricingOn,
  countBillablePeople,
  countCompanyInboxes,
} from '@/lib/stripe/business-seats';
import { getActiveSeasonalOffers } from '@/lib/stripe/seasonal-offer-server';
import { keptRestartPrice, restartSubscriptionIdOrNull } from '@/lib/billing/payment-restart';
import {
  BLACK_WEEK_2026,
  SEASONAL_OFFER_METADATA_KEY,
  isSeasonalPlanId,
  type SeasonalOffer,
} from '@/lib/stripe/seasonal-offer';
import {
  billingTarget,
  planCategory,
  recordCheckoutStarted,
  recordAnnualSwitchCompleted,
  recordPassEvent,
  recordPlanChange,
  type PlanChangeDirection,
} from '@/lib/analytics/billing-funnel';
import {
  getActivePass,
  passSubscriptionOpensAt,
  passEligibility,
  passEndsAt,
  passSubscriptionStart,
  personalPassMode,
} from '@/lib/billing/pass';

/**
 * The shared checkout core.
 *
 * ONE implementation, TWO entry points:
 *
 *   POST /api/stripe/checkout        - the in-dashboard fetch, answers JSON.
 *   GET  /api/stripe/checkout/start  - the buy CTA, answers a 303 to Stripe.
 *
 * The GET entry point exists because the old buy path was a link to
 * /dashboard/settings?upgrade=<plan>, which server-rendered the whole dashboard
 * (workspaces, inboxes, usage, keys), hydrated it, and only then let a client
 * effect POST here. Two to three seconds of dead time at the highest-intent
 * moment in the product. `runCheckout` is everything that happened after that
 * wait, lifted out so the CTA can reach Stripe on the first request.
 *
 * NOTHING may be forked between the two callers. This is live billing code with
 * real subscribers: two divergent checkout paths would eventually disagree
 * about who is allowed to be charged, and the comped guard below is the only
 * thing standing between a comped account and a bill for access it already has
 * for nothing.
 *
 * A third caller, the chat checkout link (GET /u/[token]), has no cookie
 * session and enters through `runCheckoutForIdentity` instead. It skips only
 * the cookie lookup; everything below that is the same function.
 *
 * The callers own only presentation: JSON body vs redirect target. Every
 * decision (validation, entitlement guards, price resolution, funnel recording,
 * the in-place price swap, session creation) lives here.
 */

/** The failure vocabulary `recordCheckoutStarted` accepts, without a new import. */
type CheckoutFailure = Parameters<typeof recordCheckoutStarted>[2];

/**
 * The target vocabulary it accepts, likewise. Wider than `BillingTargetCategory`
 * by exactly one member, `'unknown'`, which is what an attempt that never got a
 * valid plan and interval is recorded against.
 */
type CheckoutTarget = Parameters<typeof recordCheckoutStarted>[1];

/**
 * The purchasable plan ids: every plan in the catalogue except `free`.
 *
 * Derived from PLANS rather than listed literally so adding a tier cannot leave
 * checkout silently refusing to sell it. `enterprise` is not in the catalogue
 * and is therefore still rejected, as before.
 *
 * NAMING TRAP: these are internal ids, not display names. `solo` is sold as
 * "Pro" and `pro` is sold as "Business"; `personal` is the one id that matches its
 * own name. Use plan.name for anything a customer reads.
 */
export type PurchasablePlanId = Exclude<PlanId, 'free'>;

export const PURCHASABLE_PLAN_IDS: readonly PurchasablePlanId[] = (
  Object.keys(PLANS) as PlanId[]
).filter((id): id is PurchasablePlanId => id !== 'free');

export function isPurchasablePlanId(value: unknown): value is PurchasablePlanId {
  return (
    typeof value === 'string' &&
    (PURCHASABLE_PLAN_IDS as readonly string[]).includes(value)
  );
}

/**
 * Why a checkout attempt ended the way it did.
 *
 * This is the machine-readable half of the outcome and the reason the two entry
 * points can diverge in presentation without diverging in behaviour: the JSON
 * caller keeps returning the exact `message` and `errorCode` strings it always
 * has (no dashboard client changes), while the redirecting caller maps `reason`
 * onto a status parameter the dashboard can translate.
 *
 * Every value here is a terminal state of `runCheckout`.
 */
export type CheckoutReason =
  | 'unauthenticated'
  | 'invalid_plan'
  | 'invalid_interval'
  | 'workspace_not_found'
  | 'price_not_configured'
  | 'comped'
  // 'grandfathered_personal' was removed on 2026-09-07. It is no longer
  // reachable: holding `unlimited_inboxes` does not refuse any purchase (see
  // the note in runCheckout). The `billing.checkoutErrors.grandfathered_personal`
  // string is deliberately kept in messages/*/dashboard.json so a bookmarked or
  // in-flight ?checkout_error= URL still renders instead of throwing.
  | 'plan_not_self_service'
  // 'already_on_plan' was removed on 2026-09-14, for the same reason
  // 'grandfathered_personal' was: it refused money. It answered a 409 to any
  // request naming the plan the subscriber already holds, BEFORE looking at the
  // interval, so a Personal-monthly customer who clicked the annual price was
  // told they were already on Personal and nothing happened. Every
  // monthly-to-annual and annual-to-monthly switch in the product died there,
  // on top of a swap path that handles interval moves perfectly well.
  // `already_on_plan_interval` below is the genuine no-op (the subscription is
  // already on the exact price being asked for) and is now the only one. The
  // `billing.checkoutErrors.already_on_plan` string is deliberately kept in
  // messages/*/dashboard.json so a bookmarked or in-flight ?checkout_error=
  // URL still renders instead of throwing.
  | 'already_on_plan_interval'
  | 'stripe_customer_failed'
  | 'plan_change_failed'
  | 'stripe_session_failed'
  // The 3-month Personal pass (runPassCheckout). `pass_unavailable` is the
  // kill switch (PERSONAL_PASS_ENABLED=off); `already_subscribed` is a user
  // with an entitled subscription (plan D7); `pass_already_queued` is a pass
  // holder who already has the one stacked pass allowed (plan D6). The
  // dashboard falls back to its generic sentence for a reason it has no key
  // for, so these need no copy until the pass surfaces ship.
  | 'pass_unavailable'
  | 'already_subscribed'
  | 'pass_already_queued'
  // A pass holder asked for MONTHLY Personal more than a month before the
  // pass ends. Stripe only anchors a monthly subscription inside its first
  // period, and the only other way to start it at the pass end (trial_end) is
  // shown by Stripe as a free trial. Yearly is open; monthly opens in the
  // pass's last month (passSubscriptionOpensAt).
  | 'pass_monthly_not_yet'
  // A pause or a switch to Personal is booked on the subscription. Swapping
  // its price in place now would charge a proration for a period already paid
  // at the old plan, or silently undo the booked change. The customer uses
  // Resume / Keep Pro on the billing card first.
  | 'plan_change_pending'
  // Only reachable through `runCheckoutForIdentity` (the chat checkout link,
  // app/u/[token]/route.ts). That caller may open a hosted page and nothing
  // else, so an owner who already holds an entitled subscription is refused
  // here instead of being quoted the in-place swap. The two cookie entry points
  // never see it: they still reach the swap and its consent gate as before.
  | 'subscription_exists';

/**
 * What an in-place plan change will cost, quoted BEFORE anything is changed.
 *
 * Every amount is in the smallest unit of `currency`, exactly as Stripe reports
 * it, and is the answer to a different question the buyer is entitled to have
 * answered before they agree to anything:
 *
 *   amountDueNowCents  what leaves their card the moment they confirm
 *   creditCents        the unused remainder of the plan they are leaving
 *   recurringCents     what the new plan costs every period from the renewal on
 *   nextRenewalAt      when that first full period is billed
 *
 * Computed from Stripe's own invoice preview rather than from the catalogue, so
 * the number shown is the number charged: a mid-cycle upgrade is neither a full
 * period nor a difference of list prices, and only Stripe knows the proration.
 */
export interface PlanChangePreview {
  /** Lowercase ISO currency code, as Stripe reports it. */
  currency: string;
  /** Charged immediately on confirmation. Zero when credit covers the change. */
  amountDueNowCents: number;
  /** Credit for the unused remainder of the current plan, as a positive number. */
  creditCents: number;
  /**
   * What the new plan costs per period from the next renewal onwards: its own
   * price plus, for Business, the extra mailboxes at their per-mailbox price.
   */
  recurringCents: number;
  /**
   * Business only: mailboxes above the included ten that `recurringCents`
   * already prices. Zero for every other plan, so the dialog can say why the
   * figure is above the list price instead of leaving the buyer to wonder.
   */
  extraMailboxes: number;
  /**
   * Business billed per person only: the people `recurringCents` prices
   * (the seat quantity, at least two). Absent for every other price.
   */
  people?: number;
  /** Unix seconds. Null when Stripe reports no period on the subscription. */
  nextRenewalAt: number | null;
  /**
   * The seasonal first-year discount already included in `amountDueNowCents`,
   * as Stripe priced it. Zero when no offer applies.
   */
  discountCents: number;
  /**
   * The seasonal offer this change is priced with (Black Week 2026), or null.
   * When set, `amountDueNowCents` already includes it and `recurringCents` is
   * the normal renewal price, because the coupon applies to the first year only.
   */
  seasonalOffer: SeasonalOffer | null;
}

/** Machine-readable error codes the JSON caller passes through as `error_code`. */
export type CheckoutErrorCode =
  | 'subscription_not_self_service'
  | 'plan_change_pending'
  // The pass refusals, so the dashboard can word them in the buyer's language.
  | 'pass_unavailable'
  | 'already_subscribed'
  | 'pass_already_queued'
  | 'pass_monthly_not_yet';

/** The message for `plan_change_pending`; the dashboard shows its own translation. */
const PLAN_CHANGE_PENDING_MESSAGE =
  'A pause or a plan switch is already booked on your subscription. Resume or keep your plan from the billing page first.';

/**
 * True when the subscription carries a pause (scheduled or running) or a
 * switch to Personal that has not landed yet. See src/lib/billing/pause.ts and
 * src/lib/billing/downgrade.ts for the metadata.
 */
export function hasPendingPlanChange(subscription: {
  pause_collection?: { behavior?: string | null } | null;
  metadata?: Record<string, string> | null;
}, nowSeconds: number = Math.floor(Date.now() / 1000)): boolean {
  if (subscription.pause_collection?.behavior) return true;
  const effective = Number(subscription.metadata?.mcpe_downgrade_effective_at ?? '');
  return Number.isFinite(effective) && effective > nowSeconds;
}

export type CheckoutOutcome =
  /**
   * A hosted Stripe Checkout page is waiting at `url`. `sessionId` is only read
   * by the chat checkout link, which stores it so a second open of the same
   * link lands on the same session instead of creating another.
   */
  | { kind: 'checkout'; url: string; sessionId: string }
  /**
   * An existing subscriber asked for a different plan. NOTHING has been
   * changed and nothing has been charged: this is the quote, and the caller
   * must come back with `confirmChange: true` to act on it.
   *
   * `preview` is null when Stripe could not price the change. That is not a
   * refusal, it only means the confirmation has to be worded without an exact
   * figure; the change itself is still available.
   */
  | {
      kind: 'confirmation_required';
      planId: PurchasablePlanId;
      planName: string;
      interval: BillingInterval;
      preview: PlanChangePreview | null;
      /**
       * True when the caller confirmed a quote that carried a seasonal offer
       * and the offer is no longer available (window closed, coupon killed,
       * redeemed elsewhere). Nothing was charged; `preview` is the fresh quote
       * at the price that now applies.
       */
      offerEnded?: boolean;
      /**
       * The plan price this quote is priced with. The caller sends it back as
       * `quotedPriceId` on the confirmed pass.
       */
      quotedPriceId: string;
      /**
       * True when the caller confirmed a quote at a different plan price than
       * the one that applies now (the Business founder price closed, filled
       * up or was switched off). Nothing was charged; `preview` is the fresh
       * quote.
       */
      priceChanged?: boolean;
    }
  /**
   * An existing subscriber's price was swapped in place and the proration was
   * invoiced and paid. There is no hosted page for this: the change is done.
   */
  | {
      kind: 'changed';
      planId: PurchasablePlanId;
      planName: string;
      interval: BillingInterval;
      /** What was actually collected. Null if Stripe returned no invoice. */
      amountPaidCents: number | null;
      currency: string | null;
    }
  /**
   * The swap was accepted by Stripe but the money was not: the card needs 3DS
   * authentication, or it failed. The subscription is UNCHANGED and held as a
   * Stripe pending update, which Stripe applies by itself once the invoice at
   * `invoiceUrl` is paid. The customer keeps the plan they already paid for
   * until then, which is the whole point of routing it this way.
   */
  | {
      kind: 'payment_required';
      planId: PurchasablePlanId;
      planName: string;
      interval: BillingInterval;
      invoiceUrl: string | null;
    }
  /** Nothing was created. `message`/`errorCode` are the legacy JSON payload. */
  | {
      kind: 'error';
      reason: CheckoutReason;
      status: number;
      message: string;
      errorCode?: CheckoutErrorCode;
    };

/**
 * Quote an in-place plan change without making one.
 *
 * `invoices.createPreview` is a pure read: it prices the change against the
 * live subscription and creates nothing. A failure here must never block the
 * change, so every error resolves to null and the caller words the
 * confirmation without a figure.
 */
/**
 * When the new plan first renews, read from the preview's own line for the new
 * price. The old item's `current_period_end` is only right when the interval
 * stays the same: a monthly subscriber moving to a yearly price is billed by
 * Stripe up to the next yearly anniversary of the billing anchor, so quoting
 * the old monthly date (MCPE-S9BRK6) read as a second full charge in 5 days.
 */
export function renewalAfterChange(
  lines: ReadonlyArray<{
    amount: number;
    period?: { end?: number | null } | null;
    pricing?: { price_details?: { price?: string | { id: string } | null } | null } | null;
  }>,
  priceId: string,
  fallback: number | null,
): number | null {
  const priceOf = (line: (typeof lines)[number]) => {
    const price = line.pricing?.price_details?.price;
    return typeof price === 'string' ? price : (price?.id ?? null);
  };
  const ends = (match: (line: (typeof lines)[number]) => boolean) =>
    lines
      .filter((line) => line.amount > 0 && match(line))
      .map((line) => line.period?.end ?? 0)
      .filter((end) => end > 0);
  const own = ends((line) => priceOf(line) === priceId);
  const any = own.length > 0 ? own : ends(() => true);
  return any.length > 0 ? Math.max(...any) : fallback;
}

async function previewPlanChange(args: {
  subscription: Stripe.Subscription;
  itemId: string;
  priceId: string;
  /** The plan item's quantity change, exactly as the swap sends it. */
  quantity?: number;
  /** The add-on half of the change, exactly as the swap below will send it. */
  addonChanges: MailboxAddonItemChange[];
  extraMailboxes: number;
  addonPriceId: string | null;
  /** The seasonal offer the confirmed swap will apply, so the quote matches. */
  offer: SeasonalOffer | null;
}): Promise<PlanChangePreview | null> {
  const { subscription, itemId, priceId, quantity, addonChanges, extraMailboxes, addonPriceId, offer } = args;

  try {
    const customerId =
      typeof subscription.customer === 'string'
        ? subscription.customer
        : subscription.customer.id;

    const [preview, price, addonPrice] = await Promise.all([
      stripe.invoices.createPreview({
        customer: customerId,
        subscription: subscription.id,
        subscription_details: {
          // The same items the swap below sends, add-on included, or the
          // quote prices a different event from the one the button performs.
          items: [
            { id: itemId, price: priceId, ...(quantity !== undefined ? { quantity } : {}) },
            ...addonChanges,
          ],
          proration_behavior: 'always_invoice',
        },
        // The same discounts the confirmed swap sends. Top-level `discounts`
        // replaces what the preview would inherit from the subscription, so
        // the subscription's existing ones are passed through with it.
        ...(offer ? { discounts: offerDiscounts(subscription, offer) } : {}),
      }),
      stripe.prices.retrieve(priceId, { expand: ['currency_options'] }),
      extraMailboxes > 0 && addonPriceId
        ? stripe.prices.retrieve(addonPriceId, { expand: ['currency_options'] })
        : Promise.resolve(null),
    ]);

    // Proration credit arrives as negative invoice lines (the unused remainder
    // of the old price). Summing them is what lets the dialog show the discount
    // rather than only the net, which is the difference between "you are being
    // charged $62.41" and "you are being charged $62.41, $16.59 already
    // credited back".
    const creditCents = preview.lines.data
      .filter((line) => line.amount < 0)
      .reduce((sum, line) => sum + Math.abs(line.amount), 0);

    // Both prices in the currency the subscription is billed in, never the USD
    // digits under another sign. If either is unreadable the renewal figure is
    // left out (zero hides the row) and the rest of the quote stands.
    const planAmount = amountOnPrice(price, preview.currency);
    const addonAmount = addonPrice ? amountOnPrice(addonPrice, preview.currency) : 0;
    const recurringCents =
      planAmount == null || addonAmount == null
        ? 0
        : planAmount * (quantity ?? 1) + addonAmount * extraMailboxes;

    return {
      currency: preview.currency,
      amountDueNowCents: preview.amount_due,
      creditCents,
      recurringCents,
      extraMailboxes,
      ...(isBusinessSeatPriceId(priceId) && quantity !== undefined ? { people: quantity } : {}),
      nextRenewalAt: renewalAfterChange(
        preview.lines.data,
        priceId,
        basePlanItem(subscription.items.data)?.current_period_end ?? null,
      ),
      discountCents: (preview.total_discount_amounts ?? []).reduce(
        (sum, d) => sum + (d.amount ?? 0),
        0,
      ),
      seasonalOffer: offer,
    };
  } catch (err) {
    console.error(
      '[checkout] plan change preview failed:',
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

// The languages the hosted Checkout page is shown in, and the allow-list that
// turns a request value into one of them, live in checkout-locale.ts (pure,
// so the chat link module and tests that stub this file can share it). They
// are re-exported here because every caller historically imported them from
// the core.
/**
 * The seat quantity a per-person checkout or upgrade is priced for:
 * max(BUSINESS_MIN_SEATS, people billable now) (business-seats.ts), the same
 * rule the sync keeps afterwards, so the first invoice is followed by neither
 * a credit nor a top-up. A failed count prices the minimum; the next sync
 * corrects it.
 */
async function checkoutSeatQuantity(userId: string): Promise<number> {
  const billable = (await countBillablePeople(createServiceRoleClient(), userId)) ?? 0;
  return businessSeatQuantity(billable);
}

export { checkoutLocale, type CheckoutLocale } from '@/lib/stripe/checkout-locale';

/**
 * The two messages the hosted page leaves room for, one deck per locale.
 *
 * Plain sentences in the same register as the pricing page in that locale:
 * no exclamation marks, no urgency, no upsell. Each deck links the
 * cancellation and withdrawal pages in its own language (every locale here
 * has both: app/[locale]/cancel/content.mjs and withdrawal/content.mjs) and
 * keeps the register its pricing page uses: formal Sie in German, vous in
 * French, tú in Spanish, você in Brazilian Portuguese, です/ます in Japanese,
 * tu in Italian, 합니다체 in Korean, du in Norwegian.
 *
 * The order is fixed in every language: the payment obligation first, right
 * next to the button, then the reassurance line, then where to cancel, then
 * the right of withdrawal, then the address for questions.
 */
function checkoutCustomText(
  locale: CheckoutLocale,
  appUrl: string,
  firstChargeLater = false,
): Stripe.Checkout.SessionCreateParams.CustomText {
  // The same line as under every buy button in the product, from the one
  // module that holds it (lib/billing/checkout-reassurance.mjs). `deferred`
  // when a pass holder's subscription is anchored to the pass end: nothing is
  // charged today. It goes SECOND: the first sentence stays the payment
  // obligation, next to the button (see the call site).
  const reassurance = checkoutReassurance(locale, firstChargeLater ? 'deferred' : 'subscription');
  const prefix = checkoutLocalePrefix(locale);
  const cancelUrl = `${appUrl}${prefix}/cancel`;
  const cancelLabel = `mcpemails.com${prefix}/cancel`;
  const withdrawalUrl = `${appUrl}${prefix}/withdrawal`;
  switch (locale) {
    case 'de':
      return {
        submit: {
          message:
            'Mit dem Abonnieren verpflichten Sie sich, den angezeigten Preis in jedem Abrechnungszeitraum zu zahlen, bis Sie kündigen. ' +
            `${reassurance} ` +
            `Kündigen Sie in Ihrem Dashboard oder unter [${cancelLabel}](${cancelUrl}). ` +
            `Verbraucher können innerhalb von 14 Tagen widerrufen: [Widerrufsrecht](${withdrawalUrl}). ` +
            'Fragen vor dem Kauf: hello@mcpemails.com',
        },
        after_submit: {
          message:
            'Sie werden zu mcpemails.com zurückgeleitet, um Ihre Postfächer zu verbinden.',
        },
      };
    case 'fr':
      return {
        submit: {
          message:
            "En vous abonnant, vous vous engagez à payer le prix affiché à chaque période de facturation, jusqu'à la résiliation. " +
            `${reassurance} ` +
            `Résiliez depuis votre tableau de bord ou sur [${cancelLabel}](${cancelUrl}). ` +
            `Les consommateurs disposent de 14 jours pour se rétracter : [droit de rétractation](${withdrawalUrl}). ` +
            "Une question avant d'acheter : hello@mcpemails.com",
        },
        after_submit: {
          message: 'Redirection vers mcpemails.com pour connecter vos boîtes.',
        },
      };
    case 'es':
      return {
        submit: {
          message:
            'Al suscribirte, te comprometes a pagar el precio indicado en cada período de facturación hasta que canceles. ' +
            `${reassurance} ` +
            `Cancela desde tu panel o en [${cancelLabel}](${cancelUrl}). ` +
            `Los consumidores pueden desistir en un plazo de 14 días: [derecho de desistimiento](${withdrawalUrl}). ` +
            'Dudas antes de comprar: hello@mcpemails.com',
        },
        after_submit: {
          message: 'Te llevamos de vuelta a mcpemails.com para conectar tus bandejas.',
        },
      };
    case 'pt':
      return {
        submit: {
          message:
            'Ao assinar, você se compromete a pagar o preço exibido a cada período de cobrança, até cancelar. ' +
            `${reassurance} ` +
            `Cancele pelo seu painel ou em [${cancelLabel}](${cancelUrl}). ` +
            `Consumidores podem desistir da compra em até 14 dias: [direito de arrependimento](${withdrawalUrl}). ` +
            'Dúvidas antes de comprar: hello@mcpemails.com',
        },
        after_submit: {
          message: 'Você será redirecionado ao mcpemails.com para conectar suas caixas de entrada.',
        },
      };
    case 'ja':
      // Japanese runs sentences together without spaces.
      //
      // The 14-day sentence describes OUR refund promise (terms 5.4), not a
      // statutory right: Japan's cooling-off (クーリング・オフ) does not apply
      // to online sales, so "消費者の方は撤回できます" with a "撤回権" link
      // would read as a legal entitlement that does not exist there. The
      // link still goes to /ja/withdrawal, which spells the promise out.
      return {
        submit: {
          message:
            'お申し込みいただくと、解約するまで請求期間ごとに表示の料金をお支払いいただくことになります。' +
            reassurance +
            `解約はダッシュボードまたは[${cancelLabel}](${cancelUrl})から行えます。` +
            `お申し込みから14日以内であれば全額返金します（[14日間の返金について](${withdrawalUrl})）。` +
            'ご購入前のご質問はhello@mcpemails.comまでお寄せください。',
        },
        after_submit: {
          message: 'mcpemails.comに戻り、受信トレイを接続します。',
        },
      };
    case 'it':
      return {
        submit: {
          message:
            "Con l'abbonamento ti impegni a pagare il prezzo indicato a ogni periodo di fatturazione, finché non disdici. " +
            `${reassurance} ` +
            `Disdici dalla dashboard o su [${cancelLabel}](${cancelUrl}). ` +
            `I consumatori possono recedere entro 14 giorni: [diritto di recesso](${withdrawalUrl}). ` +
            "Domande prima dell'acquisto: hello@mcpemails.com",
        },
        after_submit: {
          message: 'Ti riportiamo su mcpemails.com per collegare le tue caselle.',
        },
      };
    case 'ko':
      // As in Japanese, the 14-day sentence is OUR refund promise (terms
      // 5.4), not a statement of Korean consumer law, so it is worded as a
      // refund and the link label says so. The link goes to /ko/withdrawal.
      return {
        submit: {
          message:
            '구독하면 해지하기 전까지 결제 주기마다 표시된 요금을 결제하게 됩니다. ' +
            `${reassurance} ` +
            `해지는 대시보드 또는 [${cancelLabel}](${cancelUrl})에서 할 수 있습니다. ` +
            `결제 후 14일 이내에는 전액 환불해 드립니다: [14일 환불 안내](${withdrawalUrl}). ` +
            '구매 전 문의: hello@mcpemails.com',
        },
        after_submit: {
          message: 'mcpemails.com으로 돌아가 메일함을 연결합니다.',
        },
      };
    case 'zh':
      // As in Japanese and Korean, the 14-day sentence is OUR refund promise
      // (terms 5.4), not a statement of Chinese consumer law, so the link
      // label names the refund. The link goes to /zh/withdrawal. Sentences
      // end in a full-width stop and run together without spaces.
      return {
        submit: {
          message:
            '订阅即表示你同意按所示价格在每个计费周期付款，直到取消订阅为止。' +
            reassurance +
            `可以在控制台取消订阅，也可以前往 [${cancelLabel}](${cancelUrl}) 办理。` +
            `退款的条件和办法见 [14 天退款说明](${withdrawalUrl})。` +
            '购买前有疑问，请写信至 hello@mcpemails.com。',
        },
        after_submit: {
          message: '即将返回 mcpemails.com 连接邮箱。',
        },
      };
    case 'nb':
      return {
        submit: {
          message:
            'Når du abonnerer, forplikter du deg til å betale prisen som vises for hver faktureringsperiode, helt til du sier opp. ' +
            `${reassurance} ` +
            `Si opp fra dashbordet eller på [${cancelLabel}](${cancelUrl}). ` +
            `Forbrukere kan gå fra avtalen innen 14 dager: [angrerett](${withdrawalUrl}). ` +
            'Spørsmål før du kjøper: hello@mcpemails.com',
        },
        after_submit: {
          message: 'Vi tar deg tilbake til mcpemails.com for å koble til innboksene dine.',
        },
      };
    case 'en':
      return {
        submit: {
          message:
            'By subscribing you agree to pay the price shown, every billing period until you cancel. ' +
            `${reassurance} ` +
            `Cancel from your dashboard or at [${cancelLabel}](${cancelUrl}). ` +
            `Consumers can withdraw within 14 days: [right of withdrawal](${withdrawalUrl}). ` +
            'Questions before you buy: hello@mcpemails.com',
        },
        after_submit: {
          message:
            'Taking you back to mcpemails.com to connect your inboxes.',
        },
      };
  }
}

// ---------------------------------------------------------------------------
// Seasonal offer (Black Week 2026) helpers
// ---------------------------------------------------------------------------

/**
 * The `discounts` list for a swap that adds the seasonal coupon: whatever the
 * subscription already carries, then the coupon. Passing `discounts` replaces
 * the list, so dropping the existing entries would silently remove a discount
 * the customer already has.
 */
export function offerDiscounts(
  subscription: Pick<Stripe.Subscription, 'discounts'>,
  offer: SeasonalOffer,
): Array<{ discount: string } | { coupon: string }> {
  const existing = (subscription.discounts ?? [])
    .map((d) => (typeof d === 'string' ? d : d?.id))
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .map((id) => ({ discount: id }));
  return [...existing, { coupon: offer.couponId }];
}

/**
 * Has this Stripe customer ever had a subscription tagged with the offer?
 * One redemption per person. FAILS CLOSED: if Stripe cannot answer, the offer
 * is not applied, and the buyer sees the normal price on Stripe's own page
 * (never a charge different from what that page states).
 */
export async function hasRedeemedSeasonalOffer(customerId: string): Promise<boolean> {
  try {
    const list = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 });
    return list.data.some(
      (sub) => sub.metadata?.[SEASONAL_OFFER_METADATA_KEY] === BLACK_WEEK_2026.id,
    );
  } catch (err) {
    console.error(
      '[checkout] seasonal offer redemption check failed, offer not applied:',
      err instanceof Error ? err.message : String(err),
    );
    return true;
  }
}

/** The live offer for this plan and interval, or null. Never throws. */
async function liveOfferFor(planId: string, interval: string): Promise<SeasonalOffer | null> {
  if (interval !== 'year' || !isSeasonalPlanId(planId)) return null;
  try {
    const offers = await getActiveSeasonalOffers();
    return offers[planId] ?? null;
  } catch {
    return null;
  }
}

function fail(
  reason: CheckoutReason,
  status: number,
  message: string,
  errorCode?: CheckoutErrorCode,
): CheckoutOutcome {
  return { kind: 'error', reason, status, message, errorCode };
}

/**
 * Run a checkout attempt for the currently authenticated user.
 *
 * `planId` and `interval` arrive unvalidated (a JSON body from one caller, a
 * query string from the other) and are validated here, so neither entry point
 * can widen what is purchasable.
 *
 * `confirmChange` is the consent gate on the one branch that can move money
 * without a hosted Stripe page. It defaults to false, so a caller that has not
 * been updated cannot change anyone's billing by accident: the worst it can do
 * is ask for a quote. Only pass true in response to a person confirming the
 * amount they were shown.
 *
 * `locale` is the buyer's language (the app-realm choice from the dashboard,
 * or the page's language on a marketing CTA). It only chooses the language of
 * the hosted page, never what is sold or charged, and is allow-listed by
 * `checkoutLocale` before Stripe sees it.
 *
 * `recoveredFrom` is the expired Checkout session an abandoned-checkout
 * reminder linked from (see src/lib/email/abandoned-checkout.ts). It only lands
 * in the new session's metadata, after a format check, so the completed
 * purchase can be credited to the reminder.
 *
 * `country` is the country Vercel placed the request in (`x-vercel-ip-country`,
 * read by the route with countryFromHeaders). Like `locale` it never changes
 * what is sold: it can only choose EUR for an EU buyer outside the euro area
 * (checkoutCurrencyFor in currency.ts) and, with Stripe Tax on, ride along in
 * the session metadata as location evidence. It is sanitized again here, so a
 * caller cannot put anything but two letters into Stripe.
 *
 * `quotedOffer` is the seasonal offer id the confirmed quote carried (the
 * dashboard echoes `preview.seasonalOffer.offerId`). On the confirmed pass of a
 * plan change, an offer that was quoted but is no longer available stops the
 * swap and returns a fresh quote, so nobody is charged a price they did not see.
 *
 * `quotedPriceId` is the plan price the confirmed quote was priced with (the
 * dashboard echoes the quote's `quotedPriceId`). When the price this pass
 * would put on the subscription is a different one (the founder offer closed,
 * filled up or was switched off between the quote and the click), nothing is
 * charged and a fresh quote comes back with `priceChanged: true`. A confirm
 * without it (a tab opened before this shipped) is accepted as before.
 */
export async function runCheckout(input: {
  planId: unknown;
  interval: unknown;
  confirmChange?: unknown;
  locale?: unknown;
  recoveredFrom?: unknown;
  country?: unknown;
  quotedOffer?: unknown;
  quotedPriceId?: unknown;
  /**
   * The ended subscription a restart email links from (payment-restart.ts).
   * Lets a new Personal or Pro checkout keep that subscription's price when
   * every check there passes; otherwise ignored.
   */
  restartFrom?: unknown;
  /**
   * 'annual_switch' when the confirmed change came from the monthly-to-annual
   * card (src/lib/billing/annual-switch.ts). Only labels the funnel row
   * `annual_switch_completed`; it never changes what is charged.
   */
  source?: unknown;
}): Promise<CheckoutOutcome> {
  // ── 1. Authenticate ────────────────────────────────────────────────────────
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    // NOT RECORDABLE, and that is a schema fact rather than an oversight.
    // `product_funnel_events.workspace_id` is NOT NULL: every row hangs off a
    // workspace, and with no user there is nobody to resolve one from. A
    // synthetic id would be worse than no row at all, because it would put
    // invented attempts in the one column every funnel number is grouped by.
    //
    // So this log IS the trace. It is the only evidence that somebody clicked
    // buy with a missing or lapsed session, which is exactly the case the
    // funnel cannot see: the GET entry point bounces them to /login and they
    // leave nothing behind anywhere else. Nothing identifying is logged (there
    // is no session to identify), which is also how the rest of this codebase
    // logs a failure: the reason, never the person.
    console.warn(
      '[checkout] unauthenticated attempt, not recordable in the funnel:',
      authError ? authError.message : 'no session',
    );
    return fail('unauthenticated', 401, 'Unauthorized');
  }

  // ── 2. Resolve the user's primary workspace ────────────────────────────────
  // Resolved BEFORE validation and before the Stripe price lookup, deliberately.
  // Every funnel row needs a workspace id (`product_funnel_events.workspace_id`
  // is NOT NULL), so a checkout attempt that dies on a bad plan id or an
  // unconfigured price has nothing to attach its trace to until this has run.
  //
  // Hoisting it above validation cannot change what any caller sees, which is
  // the only reason it is allowed to move in live billing code:
  //
  //   - it is a pure read of the caller's OWN oldest active workspace and
  //     writes nothing;
  //   - its result is not ACTED on until after the two validation checks below,
  //     so a bad plan id is still a 400 and never a 404, exactly as before;
  //   - it cannot throw past this function. The Supabase client returns a fetch
  //     failure as an `error` value instead of rejecting unless `throwOnError()`
  //     is set, and it is not set here.
  //
  // The cost is one extra read on a request that was going to be refused
  // anyway. That is the price of being able to see the refusal at all.
  //
  // The subscription itself is tied to the USER, not this workspace; the
  // display name only gives the Stripe customer a friendly label.
  const { data: workspace, error: wsError } = await supabase
    .from('workspaces')
    .select('id, display_name')
    .eq('owner_id', user.id)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .single();

  return checkoutFor(
    { supabase, user: { id: user.id, email: user.email }, workspace, wsError },
    input,
    { allowPlanChange: true },
  );
}

/**
 * Who a checkout is for, when the caller has no cookie session to read it from.
 *
 * Built by the chat checkout link (app/u/[token]/route.ts) from its
 * `checkout_links` row with the service-role client: the owner's id and email
 * from auth, and the workspace the refusal happened in. The subscription is
 * still tied to the USER, exactly as on the cookie path; the workspace only
 * labels the Stripe customer and carries the funnel rows.
 */
export interface CheckoutIdentity {
  userId: string;
  email: string;
  workspaceId: string;
  displayName: string;
}

/**
 * Presentation the identity caller may change. Nothing here can widen what is
 * sold or to whom: the plan, interval and every guard are decided in
 * `checkoutFor`, the same as for the two cookie entry points.
 */
export interface CheckoutOptions {
  /** Defaults to the dashboard's ?checkout=success page. */
  successUrl?: string;
  /** Defaults to the dashboard's ?checkout=cancelled page. */
  cancelUrl?: string;
  /** Stored on the `checkout_started` row, so the funnel can tell the link apart. */
  entryPoint?: FunnelEntryPoint;
  /** Extra session metadata. Can never replace user_id, plan_id or interval. */
  extraMetadata?: Record<string, string>;
  /** Stripe `expires_at`, unix seconds. Stripe's minimum is 30 minutes ahead. */
  sessionExpiresAt?: number;
}

/**
 * The service-role entry point: a checkout for an identity resolved without a
 * cookie session (the chat checkout link).
 *
 * It runs the same `checkoutFor` as `runCheckout`, so the purchasable
 * allowlist, the comped guard, price resolution and the `checkout_started` row
 * are not repeated anywhere. What it can NOT do is reach the in-place price
 * swap: `allowPlanChange: false` turns an entitled subscriber into a
 * `subscription_exists` refusal before the subscription is even read, and
 * `confirmChange` is pinned to false on top of that. A bearer link in a chat
 * transcript must never be able to touch a card on file.
 */
export async function runCheckoutForIdentity(
  identity: CheckoutIdentity,
  input: { planId: unknown; interval: unknown; locale?: unknown },
  options: CheckoutOptions = {},
): Promise<CheckoutOutcome> {
  return checkoutFor(
    {
      supabase: createServiceRoleClient(),
      user: { id: identity.userId, email: identity.email },
      workspace: { id: identity.workspaceId, display_name: identity.displayName },
      wsError: null,
    },
    {
      planId: input.planId,
      interval: input.interval,
      locale: input.locale,
      confirmChange: false,
    },
    { ...options, allowPlanChange: false },
  );
}

/**
 * Everything after "who is buying" is known. Shared verbatim by `runCheckout`
 * (cookie session) and `runCheckoutForIdentity` (service role).
 *
 * `supabase` is whichever client resolved the identity. The reads below are
 * all keyed on `user.id`, so the cookie client (RLS: the caller's own rows)
 * and the service-role client (the link's owner, resolved server side from
 * the token) read the same rows for the same user.
 */
async function checkoutFor(
  ctx: {
    supabase: Pick<SupabaseClient<Database>, 'from'>;
    user: { id: string; email?: string | null };
    workspace: { id: string; display_name: string } | null;
    wsError: { code?: string; message: string } | null;
  },
  input: {
    planId: unknown;
    interval: unknown;
    confirmChange?: unknown;
    locale?: unknown;
    recoveredFrom?: unknown;
    quotedOffer?: unknown;
    quotedPriceId?: unknown;
    /** Visitor country from x-vercel-ip-country; see runCheckout. */
    country?: unknown;
    /** See runCheckout. */
    restartFrom?: unknown;
    source?: unknown;
  },
  options: CheckoutOptions & { allowPlanChange: boolean },
): Promise<CheckoutOutcome> {
  const { supabase, user, workspace, wsError } = ctx;

  // The one and only `checkout_started` writer for this request.
  //
  // What this GUARANTEES: every exit below it that the funnel is able to
  // represent writes exactly one row. The `recorded` latch makes a second call
  // a no-op, so a successful checkout can only ever produce one row no matter
  // how the branches below evolve. The latch is per call of `runCheckout`, so
  // the two entry points cannot double-record either: each HTTP request runs
  // this function exactly once.
  //
  // What it knowingly does NOT cover, because the table cannot hold it: the two
  // exits that have no workspace to hang a row off. `unauthenticated` above (no
  // user at all) and `workspace_not_found` below (a user who owns none) are
  // logged instead, each with a comment saying why.
  //
  // And what it deliberately no longer covers, as of 2026-09-14: the in-place
  // plan change. That path creates no Stripe Checkout session, so it has no
  // `checkout_started` to record; it writes its own row in the `plan_upgraded`
  // / `plan_downgraded` stages instead, at whichever of its three exits it
  // reaches. The once-per-request property is unchanged, since those exits are
  // mutually exclusive and each writes once. The two exits that report "you
  // already have exactly this" write nothing at all, and say why inline.
  //
  // Everything else, the validation refusals included, is a row.
  //
  // The attempt is not written eagerly with a provisional outcome: the view
  // over this table reads `outcome = 'success'` as "a checkout was started" and
  // `outcome = 'failure'` as "it never got off the ground", so each request
  // writes its row once, at the first point its outcome is known.
  let recorded = false;
  const recordOnce = async (
    target: CheckoutTarget,
    failure?: CheckoutFailure,
  ): Promise<void> => {
    if (recorded) return;
    recorded = true;
    // recordCheckoutStarted swallows its own errors (analytics must never be
    // able to fail a payment) and no-ops on a null workspace id. That null case
    // is what makes it safe to call from the validation refusals below, which
    // deliberately run before `wsError` has been acted on.
    await recordCheckoutStarted(workspace?.id ?? null, target, failure, options.entryPoint);
  };

  // ── 3. Validate the requested plan and interval ────────────────────────────
  const { planId, interval } = input;
  // Strictly `=== true`: a truthy string from a query parameter must not be
  // able to stand in for a person clicking Confirm.
  const confirmChange = input.confirmChange === true;

  // ORDER IS LOAD-BEARING. Both checks run before the `workspace_not_found`
  // return below, so the refusal a caller sees is unchanged from when
  // validation came first in this function: a bad plan id from a user who owns
  // no workspace is still `invalid_plan` / 400, not a 404.
  if (!isPurchasablePlanId(planId)) {
    // Recorded as `unknown` / `validation_failed`. `billingTarget` cannot build
    // a category out of a plan id that is not a plan, and the caller's own
    // string has no business in a bounded category column, so the row says the
    // part that is actually known: an attempt was made and died on its input.
    // Both values are in the CHECK constraints, whose current definitions are
    // 20260827100000_add_personal_plan.sql (category, which lists 'unknown')
    // and 20260829220000_funnel_consent_required_category.sql (error_category,
    // which lists 'validation_failed').
    await recordOnce('unknown', 'validation_failed');
    return fail(
      'invalid_plan',
      400,
      `planId must be one of: ${PURCHASABLE_PLAN_IDS.map((id) => `"${id}"`).join(', ')}.`,
    );
  }

  if (interval !== 'month' && interval !== 'year') {
    // `unknown` again rather than `${planId}_month`: the plan is valid here but
    // the interval is not, and inventing the missing half to make the category
    // complete would file the attempt under a price nobody asked for.
    await recordOnce('unknown', 'validation_failed');
    return fail('invalid_interval', 400, 'interval must be "month" or "year".');
  }

  if (wsError || !workspace) {
    // NOT RECORDABLE either, for the same NOT NULL reason: this user is
    // authenticated but owns no workspace, so there is no row for the attempt
    // to hang off, and there is no id to invent that would not corrupt someone
    // else's numbers. The log is the trace instead. It carries the shape of the
    // failure (a missing row surfaces as PGRST116; any other code means the
    // database itself is in trouble, which is a different incident) and what
    // was being bought, and deliberately carries no user identifier, matching
    // how failures are logged everywhere else here.
    console.error('[checkout] workspace not found, not recordable in the funnel:', {
      plan: planId,
      interval,
      code: wsError?.code ?? 'none',
      error: wsError?.message ?? 'no active owned workspace',
    });
    return fail('workspace_not_found', 404, 'Workspace not found.');
  }

  // Past this point the attempt has a plan, an interval and a workspace, so
  // every remaining exit records against the real target rather than 'unknown'.
  // `recordAttempt` is the same single latch, with the target already bound.
  const target = billingTarget(planId, interval);
  const recordAttempt = (failure?: CheckoutFailure): Promise<void> =>
    recordOnce(target, failure);

  // ── 4. Resolve the target Stripe price ID ─────────────────────────────────
  const plan = PLANS[planId];
  // Business billed per person (business-seats.ts), behind its switch. Read
  // fresh: a checkout is never priced on a cached switch. Off, or a read that
  // fails, sells the flat Business price exactly as before.
  const seatPricing = planId === 'pro' && (await businessSeatPricingOn({ fresh: true }));
  const flatPriceId =
    interval === 'year' ? plan.stripePriceIdYearly : plan.stripePriceIdMonthly;
  const priceId = seatPricing ? businessSeatPriceId(interval) : flatPriceId;

  if (!priceId) {
    // An unset STRIPE_PRICE_* env var makes a plan silently unbuyable, which is
    // indistinguishable from disinterest unless it is recorded here.
    await recordAttempt('price_not_configured');
    return fail(
      'price_not_configured',
      503,
      `Stripe price ID for ${planId}/${interval} is not configured. ` +
        'Please try again later or contact support.',
    );
  }

  // ── 4b. Guard against a duplicate / no-op subscription ─────────────────────
  // The subscription is per-user. If the user already has an entitled plan,
  // route plan/interval changes through an in-place price swap instead of
  // creating a second Stripe subscription (which would double-charge them).
  const { data: billing } = await supabase
    .from('user_billing')
    .select('plan, subscription_status, stripe_subscription_id')
    .eq('user_id', user.id)
    .maybeSingle();

  // A comped grant lives in user_usage_entitlements, NOT in user_billing, so a
  // comped user can sit at plan 'free' here while already having full paid
  // access. Without this check they fall through to a real Checkout session
  // and pay for what they were given for nothing.
  const { data: entitlement } = await supabase
    .from('user_usage_entitlements')
    .select('kind, expires_at')
    .eq('user_id', user.id)
    .maybeSingle();

  const hasCompedGrant =
    entitlement?.kind === 'comped_scale' &&
    (entitlement.expires_at == null ||
      new Date(entitlement.expires_at) > new Date());

  if (hasCompedGrant) {
    await recordAttempt('subscription_exists');
    return fail(
      'comped',
      409,
      'Your account already has full access at no charge. ' +
        'Contact us if you need to change it.',
      'subscription_not_self_service',
    );
  }

  // GRANDFATHERING (2026-08-19 repricing). There is deliberately NO check here
  // against `entitlement.unlimited_inboxes`. Until 2026-09-07 this spot held a
  // 409 `grandfathered_personal` that refused {planId:'personal'} from anyone
  // holding the grant, on the theory that Personal's three inboxes would be a
  // paid DOWNGRADE from unlimited. That theory was wrong, and it was refusing
  // money from every remaining grandfathered account. Do not put it back. The
  // three facts that make Personal a strict UPGRADE for this cohort:
  //
  //   1. The grant is inbox-only. `resolvePlanLimits` (see plans.ts) spreads
  //      exactly `{ maxInboxes: Infinity }` for it and touches no other field,
  //      so a grandfathered user is still living under Free's other limits.
  //   2. The grant SURVIVES the plan change. Nothing anywhere clears or ignores
  //      `unlimited_inboxes` when a subscription activates: the only writes to
  //      that column in the entire codebase are the two grandfather migrations
  //      (20260819170500 and 20260901120000), the Stripe webhook never touches
  //      user_usage_entitlements, and `effective_workspace_plan` returns the
  //      column unconditionally rather than gating it on the plan. So a buyer
  //      resolves to Personal's limits with maxInboxes still Infinity.
  //   3. Personal therefore ADDS four things they do not have: the monthly
  //      action ceiling goes 5,000 to 100,000, the burst rate 60/min to 120/min,
  //      `billingPortalEnabled` false to true, and support community to email.
  //
  // Nothing is given up in exchange, because the one thing the grant provides
  // is the one thing Personal cannot take away from them. The refusal cost us
  // the whole cohort at the cheapest paid tier, and the last time an equivalent
  // 409 was lifted a full-price annual sale followed 2h15m later.
  //
  // The comped guard above is a different case and correctly stays: a comped
  // grant resolves to Pro with an uncapped action ceiling, so for those users
  // Personal really would be less than they already hold for free.

  const entitledStatuses = ['active', 'trialing', 'past_due', 'unpaid'];
  // A paused subscriber is on Free (status 'paused', our own value) but still
  // has a live subscription. Without this a click on any plan would open a
  // SECOND subscription next to the paused one.
  if (billing?.subscription_status === 'paused' && billing.stripe_subscription_id) {
    return fail('plan_change_pending', 409, PLAN_CHANGE_PENDING_MESSAGE, 'plan_change_pending');
  }

  const hasEntitledSubscription =
    billing != null &&
    billing.plan !== 'free' &&
    (billing.subscription_status == null ||
      entitledStatuses.includes(billing.subscription_status));

  if (hasEntitledSubscription && !options.allowPlanChange) {
    // The chat checkout link. It opens a hosted page or nothing: the swap below
    // charges a card on file without one, and must stay out of reach of a
    // bearer link. Recorded like the other "somebody wanted to pay and was
    // turned away" refusals.
    await recordAttempt('subscription_exists');
    return fail('subscription_exists', 409, 'This account already has a paid plan.');
  }

  if (hasEntitledSubscription) {
    // Different paid plan OR a different interval of the same plan: change the
    // price on the existing subscription rather than opening a second one.
    //
    // SAME-PLAN REQUESTS FALL THROUGH HERE ON PURPOSE (2026-09-14). This spot
    // used to hold a 409 `already_on_plan` keyed on `billing.plan === planId`
    // alone, which ran before anything had looked at the interval. `user_billing`
    // records the TIER, not the price, so that check could not tell "already
    // paying for exactly this" from "paying monthly, asking for annual" and
    // refused both. Annual is sold at the paywall; the refusal meant nobody who
    // had already bought could ever take it, in either direction.
    //
    // Nothing is left unguarded by its removal. The real no-op is a price
    // comparison, not a plan comparison, and it is made below against the live
    // subscription item: if `currentItem.price.id === priceId` the request is
    // genuinely asking for the price already in force and is refused with
    // `already_on_plan_interval`. An interval switch reaches the swap exactly
    // like a tier change does, consent gate and all: `confirmChange` is still
    // required before a card is touched, so the first request only ever quotes.
    //
    // One case changes its wording rather than its outcome: a subscriber whose
    // plan is entitled but has no `stripe_subscription_id` (comped or manually
    // seeded) asking for the plan they already hold now gets
    // `plan_not_self_service` instead of `already_on_plan`. That is the honest
    // answer. Without a subscription to read there is no interval to compare,
    // so "contact support to change it" is what we actually know.
    //
    // This used to send the customer to the Billing Portal, which was a dead
    // end: the portal cannot offer a plan list on this account (the API
    // silently drops features.subscription_update.products), and the account
    // default configuration belongs to a different product, so it must not be
    // reshaped around these plans. Doing the swap here also keeps the customer
    // on our own copy instead of Stripe's.
    const subscriptionId = billing!.stripe_subscription_id;

    if (!subscriptionId) {
      // Entitled with no subscription id is a comped or manually seeded plan.
      // Those are not ours to re-price from a self-service button.
      await recordAttempt('subscription_exists');
      return fail(
        'plan_not_self_service',
        409,
        'Your plan is managed manually. Contact support to change it.',
        'subscription_not_self_service',
      );
    }

    // Where the change is coming FROM, and therefore whether it is expansion or
    // contraction. Filled in once the subscription has been read, because the
    // price the subscription is actually on is the only place the CURRENT
    // interval is written down at all: `user_billing` stores a plan and no
    // interval, so without this a monthly-to-annual switch on one tier would be
    // indistinguishable from no change.
    let fromPrice: { planId: PlanId; interval: BillingInterval } | null = null;

    // One rule, evaluated at whichever exit is reached, on the best inputs that
    // exit has. The fallback (`user_billing.plan` at the target's interval) is
    // for an exit taken before the subscription could be read, and for a price
    // that no longer maps to a plan at all: `getPlanByStripePriceId` returns
    // null for an archived id that was dropped from `legacyStripePriceIds`,
    // which the webhook already treats as an anomaly to reconcile by hand.
    // `>=` rather than `>` so an unresolvable pair defaults to the direction a
    // person clicking a paid plan almost always means.
    const changeDirection = (): PlanChangeDirection => {
      const fromPlanId = fromPrice?.planId ?? planCategory(billing!.plan);
      const fromInterval = fromPrice?.interval ?? interval;
      return planCommitmentRank(planId, interval) >=
        planCommitmentRank(fromPlanId, fromInterval)
        ? 'upgrade'
        : 'downgrade';
    };

    try {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      // The plan's own item. A Business subscription also carries the
      // per-mailbox add-on, and swapping THAT for the new plan's price would
      // bill the new plan once per extra mailbox.
      const currentItem = basePlanItem(subscription.items.data);

      if (!currentItem) {
        throw new Error(`Subscription ${subscriptionId} has no items.`);
      }

      const resolvedFrom = getPlanByStripePriceId(currentItem.price.id);
      if (resolvedFrom) {
        fromPrice = { planId: resolvedFrom.plan.id, interval: resolvedFrom.interval };
      }

      if (hasPendingPlanChange(subscription)) {
        return fail('plan_change_pending', 409, PLAN_CHANGE_PENDING_MESSAGE, 'plan_change_pending');
      }

      // The Business founder price (founder-offer.ts). An upgrade from
      // Personal or Pro to Business takes it while the offer is open; a
      // founder switching monthly <-> yearly keeps the founder pair, offer or
      // no offer; an existing $39 Business subscriber is not moved. Every
      // other plan resolves to `priceId` unchanged.
      // A Business subscription that is NOT per person (flat $39, founder,
      // retired Team) keeps its kind of price across an interval switch, even
      // with per-person pricing on: legacy subscriptions are never moved.
      // And the reverse: a subscription already on a SEAT price stays on seat
      // prices across an interval switch whatever the switch says now. The
      // subscription's current price decides, never the switch, so turning
      // the switch off can never move a seat subscription to the flat price.
      const fromSeatPrice = isBusinessSeatPriceId(currentItem.price.id);
      const legacyBusiness =
        planId === 'pro' &&
        fromPrice?.planId === 'pro' &&
        !fromSeatPrice;
      const keepSeatPrice = planId === 'pro' && fromSeatPrice;
      const normalPriceId = legacyBusiness
        ? flatPriceId
        : keepSeatPrice
          ? businessSeatPriceId(interval)
          : priceId;
      if (!normalPriceId) {
        await recordPlanChange({
          workspaceId: workspace.id,
          direction: changeDirection(),
          target,
          outcome: 'failure',
          failure: 'price_not_configured',
        });
        return fail(
          'price_not_configured',
          503,
          `Stripe price ID for ${planId}/${interval} is not configured. ` +
            'Please try again later or contact support.',
        );
      }

      const founderOffer =
        planId === 'pro' && fromPrice?.planId !== 'pro' && !seatPricing
          ? await currentFounderOffer({ ownerId: user.id, fresh: true })
          : null;
      const targetPriceId = businessPriceFor({
        planId,
        interval,
        normalPriceId,
        offer: founderOffer,
        currentPriceId: currentItem.price.id,
        currentPlanId: fromPrice?.planId ?? null,
      }).priceId;

      // The same no-op reached through a RETIRED price. A subscriber still
      // billing on Personal's $5 (or any legacy id) who asks for the same plan
      // at the same interval is asking for what they already have; comparing
      // price ids alone would read that as a change and quote them onto the
      // current, higher price. Grandfathered prices are kept, never re-priced
      // from a button. An interval or tier change is unaffected.
      const samePlanAndInterval =
        fromPrice?.planId === planId && fromPrice?.interval === interval;

      // A Pro subscriber who kept $15 / $144 at the Pro price change keeps
      // that generation when switching interval: monthly $15 goes to yearly
      // $144, not to the $182.40 Pro now sells. Null for everyone else, who
      // move to the sold price as before (the founder price above included).
      // See retainedPriceGenerationId.
      //
      // A subscription that bills tax-inclusive (Stripe Tax on, or already on
      // a twin) moves to the inclusive twin of that price, so the switch keeps
      // VAT inside the amount instead of adding it on top (MCPE-28).
      const billsInclusive = subscriptionBillsInclusive(subscription);
      const swapPriceId = inclusivePriceId(
        retainedPriceGenerationId(currentItem.price.id, planId, interval) ?? targetPriceId,
        billsInclusive,
      );

      if (currentItem.price.id === swapPriceId || samePlanAndInterval) {
        // THE no-op, and the only one left since `already_on_plan` was removed
        // on 2026-09-14 (see the note at the top of this branch): the
        // subscription is already on the exact price being asked for.
        //
        // Not recorded, and not a checkout failure. Nothing was attempted,
        // nothing was refused and nothing could have been bought, so a
        // `checkout_started / failure` row would put a no-op click in the
        // bucket the growth board captions "our bug, not a change of mind".
        // The two refusals that DO stay in that bucket are the comped guard
        // and the manually-managed plan above, where somebody wanted to pay us
        // and was turned away.
        return fail(
          'already_on_plan_interval',
          409,
          `You are already on ${plan.name}, billed ${interval}ly.`,
        );
      }

      // ── The add-on half of the change ─────────────────────────────────────
      //
      // Business bills mailboxes past ten as a second item. Moving TO Business
      // adds it (or re-prices it on an interval switch) at the owner's current
      // count; moving AWAY removes it. Computed once and sent identically to
      // the quote and to the swap, so what the buyer confirms is what Stripe
      // bills: no silent re-pricing on the second call.
      // Per person: the seat quantity, max(2, people billable now), the same
      // rule the sync applies, and only company-wide mailboxes toward the
      // ten. Any other target keeps quantity 1 (set back to 1 when leaving a
      // per-person price, or a Pro subscription would bill three Pros).
      const seatTarget = isBusinessSeatPriceId(swapPriceId);
      const seatQuantity = seatTarget
        ? await checkoutSeatQuantity(user.id)
        : undefined;
      const itemQuantity =
        seatQuantity ?? ((currentItem.quantity ?? 1) !== 1 ? 1 : undefined);
      const extraMailboxes =
        planId === 'pro'
          ? extraMailboxQuantity(
              (await (seatTarget ? countCompanyInboxes : countOwnedInboxes)(
                createServiceRoleClient(),
                user.id,
              )) ?? 0,
            )
          : 0;
      let addonChanges: MailboxAddonItemChange[];
      try {
        addonChanges = mailboxAddonItemChanges({
          targetPlan: planId,
          interval,
          extra: extraMailboxes,
          addonItem: readMailboxAddonState(subscription).addonItem,
          inclusive: billsInclusive,
        });
      } catch {
        await recordPlanChange({
          workspaceId: workspace.id,
          direction: changeDirection(),
          target,
          outcome: 'failure',
          failure: 'price_not_configured',
        });
        return fail(
          'price_not_configured',
          503,
          `Stripe price ID for the ${planId}/${interval} mailbox add-on is not configured. ` +
            'Please try again later or contact support.',
        );
      }

      // ── The seasonal offer on a switch ───────────────────────────────────
      //
      // Black Week 2026: a MONTHLY Personal or Pro subscriber on the current
      // monthly price who moves to annual Personal or Pro gets the first-year
      // coupon on this swap. Existing annual subscribers, Business, legacy
      // Team and the retired Personal $5 price get nothing. One redemption per
      // customer (any subscription ever tagged offer=bw2026, this one included).
      let offer: SeasonalOffer | null = null;
      const fromCurrentMonthly =
        fromPrice !== null &&
        fromPrice.interval === 'month' &&
        isSeasonalPlanId(fromPrice.planId) &&
        currentItem.price.id === PLANS[fromPrice.planId].stripePriceIdMonthly;
      // Only on the price the offer was checked against: the offer reader
      // vetted the SOLD yearly price, so a retained-generation swap (Pro price
      // change, see retainedPriceGenerationId) never carries the coupon.
      if (fromCurrentMonthly && interval === 'year' && canonicalPriceId(swapPriceId) === priceId) {
        offer = await liveOfferFor(planId, interval);
        if (offer) {
          const customerId =
            typeof subscription.customer === 'string'
              ? subscription.customer
              : subscription.customer.id;
          const redeemed =
            subscription.metadata?.[SEASONAL_OFFER_METADATA_KEY] === BLACK_WEEK_2026.id ||
            (await hasRedeemedSeasonalOffer(customerId));
          if (redeemed) offer = null;
        }
      }

      // ── The consent gate ───────────────────────────────────────────────────
      //
      // Everything above this line is a read. Below it, a card gets charged.
      //
      // A first-time buyer gets Stripe's hosted page, which states the amount
      // and takes an explicit action before any money moves. An existing
      // subscriber has a card on file and no hosted page, so without this gate
      // a single click on "Get Team" both changed their plan and their bill,
      // with the amount never once shown to them. Quote first, act only on the
      // way back.
      //
      // Nothing is recorded here: the funnel counts attempts, and asking the
      // price is not one. The row is written below, on the confirmed pass,
      // exactly once per completed decision.
      // The quote the customer confirmed carried the offer, and it is gone
      // now (typically: shown at 23:58 on 1 December, clicked at 00:01). Do
      // not charge the full price they never saw; quote again instead.
      const offerEnded =
        Boolean(confirmChange) && input.quotedOffer === BLACK_WEEK_2026.id && offer === null;
      // The same rule for the plan price itself: the quote was for one price
      // and this pass would charge another (the founder price closed, filled
      // up or was switched off in between). Quote again, charge nothing.
      const priceChanged =
        Boolean(confirmChange) &&
        typeof input.quotedPriceId === 'string' &&
        input.quotedPriceId !== swapPriceId;

      if (!confirmChange || offerEnded || priceChanged) {
        return {
          kind: 'confirmation_required',
          planId,
          planName: plan.name,
          interval,
          quotedPriceId: swapPriceId,
          ...(offerEnded ? { offerEnded: true } : {}),
          ...(priceChanged ? { priceChanged: true } : {}),
          preview: await previewPlanChange({
            subscription,
            itemId: currentItem.id,
            priceId: swapPriceId,
            ...(itemQuantity !== undefined ? { quantity: itemQuantity } : {}),
            addonChanges,
            extraMailboxes,
            addonPriceId: mailboxAddonPriceId(interval),
            offer,
          }),
        };
      }

      // NOTHING IS RECORDED HERE, and until 2026-09-14 that was the bug. This
      // spot held `recordAttempt('subscription_exists')`, so the funnel's only
      // trace of a confirmed, invoiced, PAID upgrade was a row saying the
      // checkout had failed because a subscription already existed. Workspace
      // dbed58c7 bought Personal at 10:21 on 2026-09-14, hit the three-inbox
      // ceiling at 10:46 and upgraded to Pro; Stripe invoiced and collected it,
      // `user_billing` and `workspaces.plan` both moved, and the funnel
      // recorded the opposite. It made expansion revenue invisible and put the
      // one real customer who had ever expanded into the failure bucket.
      //
      // A checkout is not what happens here: no hosted page is created, so a
      // `checkout_started` row of either outcome would be a claim about a
      // Stripe Checkout session that does not exist, and a success row would
      // additionally read as an abandonment in the view (started with no
      // matching completion). The row this path owns is written at the three
      // exits below, in the `plan_upgraded` / `plan_downgraded` stages, once
      // the outcome is known.

      // `always_invoice` invoices and charges the proration NOW, at the moment
      // access changes. The old `create_prorations` deferred it to the next
      // invoice, which meant a subscriber could upgrade, use the higher tier,
      // and cancel before the proration was ever collected: access granted for
      // up to a month, billed for none of it.
      //
      // `pending_if_incomplete` decides what happens when that charge does not
      // succeed. Stripe holds the swap as a PENDING UPDATE and leaves the
      // subscription on the price it has, so an unpaid upgrade grants nothing;
      // Stripe applies it by itself the moment the invoice is paid. The
      // alternatives were both wrong here: the default `allow_incomplete`
      // upgrades first and chases the money afterwards (the same hole in a new
      // place), and `error_if_incomplete` throws away the invoice, which would
      // make every 3DS card in the EU and UK an outright failure with nothing
      // to authenticate against.
      //
      // Pending updates accept only a subset of parameters, so the metadata
      // this call used to write is gone. Nothing read it: `user_id` is already
      // on the subscription from `subscription_data` at creation and survives
      // untouched, and the webhook resolves the plan from the price id.
      //
      // A seasonal offer rides on the same call: `discounts` and `metadata`
      // are both supported on a pending update (Stripe "Pending updates"
      // reference), so an unpaid switch neither consumes the coupon on the
      // monthly plan nor tags a subscription that did not move.
      const updated = await stripe.subscriptions.update(subscriptionId, {
        items: [
          {
            id: currentItem.id,
            price: swapPriceId,
            ...(itemQuantity !== undefined ? { quantity: itemQuantity } : {}),
          },
          ...addonChanges,
        ],
        proration_behavior: 'always_invoice',
        payment_behavior: 'pending_if_incomplete',
        expand: ['latest_invoice'],
        ...(offer
          ? {
              discounts: offerDiscounts(subscription, offer),
              metadata: { [SEASONAL_OFFER_METADATA_KEY]: offer.offerId },
            }
          : {}),
      });

      const latestInvoice =
        updated.latest_invoice && typeof updated.latest_invoice === 'object'
          ? updated.latest_invoice
          : null;

      if (updated.pending_update) {
        // Held, not applied. The plan the customer already paid for is intact,
        // so this is `started` and not `success`: the change has begun and the
        // money has not moved. See recordPlanChange for why no later row closes
        // it when Stripe applies the update by itself.
        await recordPlanChange({
          workspaceId: workspace.id,
          direction: changeDirection(),
          target,
          outcome: 'started',
        });
        return {
          kind: 'payment_required',
          planId,
          planName: plan.name,
          interval,
          invoiceUrl: latestInvoice?.hosted_invoice_url ?? null,
        };
      }

      // A plan bought on top of a booked "switch to Free" (or a portal cancel)
      // means the customer wants the new plan to renew. Stripe keeps the
      // cancel through an item swap and only moves it to the new period end,
      // so the plan they just paid for would quietly stop a year later.
      // Pending updates refuse `cancel_at`, hence a second call, made only
      // once the swap is paid and applied.
      if (subscription.cancel_at_period_end || subscription.cancel_at) {
        try {
          await stripe.subscriptions.update(subscriptionId, {
            cancel_at: '',
            metadata: { [SWITCH_FREE_METADATA_KEY]: '' },
          });
        } catch (err) {
          console.error(
            '[checkout] could not clear the booked cancel after a plan change:',
            err instanceof Error ? err.message : String(err),
          );
        }
      }

      // Paid and applied. The subscription.updated webhook projects the new
      // plan onto user_billing and every workspace the user owns.
      //
      // Recorded from here rather than from that webhook, which is the opposite
      // of the rule `recordCheckoutCompleted` follows, for a reason that only
      // applies to this path: the webhook is handed a subscription and nothing
      // about what it replaced, and nothing anywhere stores the price a
      // subscription was previously on. It can therefore see neither the
      // interval half of the move nor, without a second read, the direction.
      // This is not a client's claim either: `pending_if_incomplete` above
      // guarantees Stripe would have returned a pending update instead of an
      // applied one if the invoice had not been paid, so reaching this line IS
      // Stripe's confirmation that the money arrived.
      await recordPlanChange({
        workspaceId: workspace.id,
        direction: changeDirection(),
        target,
        outcome: 'success',
      });
      // The annual card's own completion row: a monthly subscription that
      // moved to the same plan's yearly price from that card.
      if (
        input.source === 'annual_switch' &&
        interval === 'year' &&
        fromPrice?.interval === 'month' &&
        fromPrice.planId === planId
      ) {
        await recordAnnualSwitchCompleted(workspace.id, planId);
      }

      return {
        kind: 'changed',
        planId,
        planName: plan.name,
        interval,
        amountPaidCents: latestInvoice?.amount_paid ?? null,
        currency: latestInvoice?.currency ?? null,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[checkout] plan change failed:', message);
      // Recorded, where before it was only logged. A subscriber who confirmed
      // an amount and got a 500 is the most expensive failure on this path and
      // was the one the funnel could not see at all: it left no row of any
      // stage, because the single `checkout_started` write sat inside the try
      // below the throw. `stripe_error` rather than `subscription_exists`,
      // since what failed is the call to Stripe and not the entitlement check.
      await recordPlanChange({
        workspaceId: workspace.id,
        direction: changeDirection(),
        target,
        outcome: 'failure',
        failure: 'stripe_error',
      });
      return fail(
        'plan_change_failed',
        500,
        'Could not change your plan. Please try again.',
      );
    }
  }

  // ── 4c. Business: the mailboxes past ten ───────────────────────────────────
  // A first-time Business buyer who already runs more than ten mailboxes is
  // billed for them from the first invoice, on Stripe's own page, where the
  // line and its quantity are shown before they pay. The per-mailbox price must
  // be configured for EVERY Business checkout, not only one with extras today:
  // the next connect past ten would otherwise have nothing to bill against.
  //
  // A new Business subscription takes the founder price while the offer is
  // open to this owner (founder-offer.ts); otherwise `priceId` as resolved.
  //
  // Billed per person (the switch on): one seat-price line, quantity =
  // max(2, people billable now), the rule the sync keeps afterwards, so no
  // credit follows the purchase. No founder price: the offer is closed while
  // per-person pricing is on.
  const sold = businessPriceFor({
    planId,
    interval,
    normalPriceId: priceId,
    offer:
      planId === 'pro' && !seatPricing
        ? await currentFounderOffer({ ownerId: user.id, fresh: true })
        : null,
  });
  const seatQuantity = seatPricing
    ? await checkoutSeatQuantity(user.id)
    : null;
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    { price: sold.priceId, quantity: seatQuantity ?? 1 },
  ];
  if (planId === 'pro') {
    const addonPriceId = mailboxAddonPriceId(interval);
    if (!addonPriceId) {
      await recordAttempt('price_not_configured');
      return fail(
        'price_not_configured',
        503,
        `Stripe price ID for the ${planId}/${interval} mailbox add-on is not configured. ` +
          'Please try again later or contact support.',
      );
    }
    const extra = extraMailboxQuantity(
      (await (seatPricing ? countCompanyInboxes : countOwnedInboxes)(
        createServiceRoleClient(),
        user.id,
      )) ?? 0,
    );
    if (extra > 0) lineItems.push({ price: addonPriceId, quantity: extra });
  }

  // ── 4d. A pass holder subscribing to Personal pays from the pass's end ─────
  // A 3-month pass already paid for Personal up to its end date. A Personal
  // subscription bought during it starts billing on that date, so nobody pays
  // twice for the same days. Higher tiers are charged from today: they give
  // more than the pass does from the first minute. Tolerant read: a failure
  // here only means no anchor, never a refused checkout.
  //
  // Monthly is refused until the pass's last month (pass_monthly_not_yet):
  // only then does Stripe take the anchor, and the trial_end alternative is
  // shown to the buyer as a free trial. The Billing panel says from when.
  const passCover =
    planId === 'personal' ? await getActivePass(supabase, user.id).then((active) => active?.coveredUntil ?? null) : null;
  if (passCover && passSubscriptionOpensAt(passCover, interval)) {
    await recordAttempt('conflict');
    return fail(
      'pass_monthly_not_yet',
      409,
      'Monthly billing can start in the last month of your pass. Yearly is available now.',
      'pass_monthly_not_yet',
    );
  }
  const passStart = passCover ? passSubscriptionStart(passCover, interval) : null;

  // ── 5. Get or create the single Stripe Customer for this user ─────────────
  const ownerEmail = user.email ?? '';
  let customerId: string;
  // True when this request created the customer: a session that then fails
  // discards it, so a failed checkout leaves no empty customer in Stripe.
  let customerCreated = false;

  try {
    const result = await getOrCreateStripeCustomer({
      userId: user.id,
      ownerEmail,
      displayName: workspace.display_name,
    });
    customerId = result.customerId;
    customerCreated = result.created;
  } catch (err) {
    console.error('[checkout] getOrCreateStripeCustomer failed:', err);
    await recordAttempt('stripe_error');
    return fail(
      'stripe_customer_failed',
      500,
      'Failed to create Stripe customer. Please try again.',
    );
  }

  // ── 6. Build success / cancel URLs ────────────────────────────────────────
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  // The interval rides along with the plan because the confirmation panel on
  // the other side cannot derive it: a plan id alone does not say whether the
  // buyer just paid the monthly or the yearly price, so without this the panel
  // can name the plan but not state what it cost or when it renews. Both values
  // are validated above (`planId` against PURCHASABLE_PLAN_IDS, `interval`
  // against 'month' | 'year'), so neither can put anything unexpected in the
  // query string. The panel treats a missing `interval` as "price unknown" and
  // simply omits those two rows, which is what any session created before this
  // shipped will still do when its buyer returns.
  // `offer=founder` tells the panel the buyer paid the founder price, so it
  // never quotes the $39 list price back to them.
  const successUrl =
    options.successUrl ??
    `${appUrl}/dashboard?checkout=success&plan=${planId}&interval=${interval}` +
      (sold.founder ? '&offer=founder' : '');
  // `plan` lets the dashboard tell an abandoned Personal checkout (the one
  // post-decline surface of the 3-month pass) from any other.
  const cancelUrl = options.cancelUrl ?? `${appUrl}/dashboard?checkout=cancelled&plan=${planId}`;

  // ── 6a. Restart after a card-failure cancel ───────────────────────────────
  // The restart email's link names the subscription that ended. Its price is
  // kept only when keptRestartPrice says it safely may (same customer, ended
  // for payment_failed within the window, same plan and interval, Personal or
  // Pro, still active in Stripe, and no dearer than today's price). Anything
  // else sells today's price, which the email did not promise to avoid.
  const restartFrom = restartSubscriptionIdOrNull(input.restartFrom);
  const keptPriceId = restartFrom
    ? await keptRestartPrice({
        stripe,
        stripeCustomerId: customerId,
        subscriptionId: restartFrom,
        planId,
        interval,
      })
    : null;
  if (keptPriceId) lineItems[0] = { price: keptPriceId, quantity: 1 };
  const restartMetadata: Record<string, string> = restartFrom
    ? { restart_from: restartFrom, restart_kept_price: keptPriceId ? 'yes' : 'no' }
    : {};

  // ── 6b. Seasonal offer (Black Week 2026) ──────────────────────────────────
  // Annual Personal or Pro inside the window, coupon live, price unchanged,
  // and this customer has never had a subscription tagged with the offer.
  // Not on a kept restart price: the restart is the old price, no discount.
  let offer = keptPriceId ? null : await liveOfferFor(planId, interval);
  if (offer && (await hasRedeemedSeasonalOffer(customerId))) offer = null;
  const offerMetadata: Record<string, string> = offer
    ? { [SEASONAL_OFFER_METADATA_KEY]: offer.offerId }
    : {};

  // ── 7. Create the Stripe Checkout session ─────────────────────────────────
  const locale = checkoutLocale(input.locale);
  const lang = reminderLocale(input.locale);
  const reminderLang = lang === 'en' ? null : lang;
  const recoveredFrom = checkoutSessionIdOrNull(input.recoveredFrom);
  // The EUR launch switches (all default OFF; see tax-switch.ts and
  // currency.ts). Each one only ADDS keys when it is on, so with every switch
  // off the session below is byte for byte the one created before they existed.
  //
  // STRIPE_FORCE_USD is the rollback and beats the others: it pins the session
  // to USD and drops Stripe Tax with it, because the tax setup assumes the
  // VAT-inclusive EUR amounts. The payment method configuration stays, since
  // it is about how a buyer pays, not in what currency.
  //
  // `switchEnv` is the environment with the EUR launch applied: from
  // 2026-12-07, once the launch dispatcher has passed its preflight and set
  // the `eur_launch_live` flag, STRIPE_EUR_PRICES and STRIPE_AUTOMATIC_TAX
  // read as on here without anyone touching Vercel (eur-launch.ts). Before
  // the date it is process.env itself and costs no read.
  const country = sanitizedCountry(input.country);
  const switchEnv = await effectiveStripeEnv();
  const forceUsd = forceUsdEnabled(switchEnv);
  // Stripe Tax never changes what the buyer pays (MCPE-28): with tax on,
  // every line moves to its tax-inclusive twin, so the VAT comes out of the
  // shown amount. A line with no twin known here (STRIPE_PRICE_TWINS unset or
  // missing a price) would get VAT added on top, so then the whole session
  // goes without Stripe Tax, as before the switch, and says so in the log.
  let taxOn = !forceUsd && automaticTaxEnabled(switchEnv);
  if (taxOn) {
    const twinned = lineItems.map((li) =>
      typeof li.price === 'string' ? { ...li, price: inclusivePriceId(li.price, true) } : li,
    );
    if (twinned.every((li) => typeof li.price === 'string' && isInclusiveTwin(li.price))) {
      lineItems.splice(0, lineItems.length, ...twinned);
    } else {
      console.error('[checkout] STRIPE_AUTOMATIC_TAX is on but a line has no inclusive twin; session sent without Stripe Tax');
      taxOn = false;
    }
  }
  // Brazil (brl.ts): BRL + Pix Automatico for a one-line Personal or Pro
  // session whose sold price carries a BRL option. Anything else, including
  // a failed lookup, keeps the session below exactly as before.
  const brlAmount =
    brlCandidate(country, switchEnv, forceUsd) &&
    lineItems.length === 1 &&
    typeof lineItems[0].price === 'string' &&
    (planId === 'personal' || planId === 'solo')
      ? await brlUnitAmount(stripe, lineItems[0].price)
      : null;
  // Japan (jpy.ts): JPY for the same one-line Personal or Pro session. The
  // payment methods stay the account's configuration: Stripe drops any that
  // does not take JPY.
  const jpyAmount =
    !brlAmount &&
    jpyCandidate(country, switchEnv, forceUsd) &&
    lineItems.length === 1 &&
    typeof lineItems[0].price === 'string' &&
    (planId === 'personal' || planId === 'solo')
      ? await jpyUnitAmount(stripe, lineItems[0].price)
      : null;
  // India (inr.ts): INR + UPI AutoPay, same shape as Brazil. Default off.
  const inrAmount =
    !brlAmount &&
    !jpyAmount &&
    inrCandidate(country, switchEnv, forceUsd) &&
    lineItems.length === 1 &&
    typeof lineItems[0].price === 'string' &&
    (planId === 'personal' || planId === 'solo')
      ? await inrUnitAmount(stripe, lineItems[0].price)
      : null;
  const currency = brlAmount
    ? 'brl'
    : jpyAmount
      ? 'jpy'
      : inrAmount
        ? 'inr'
        : checkoutCurrencyFor(country, switchEnv);
  const paymentMethodConfiguration = paymentMethodConfigurationId(switchEnv);
  // The confirmation panel (components/dashboard/App.jsx) reads
  // `currency=eur` to word the amount in EUR. Only added when the page will
  // really be in EUR, so with every switch off the URL is unchanged. A BRL
  // (or JPY) session says `currency=brl` (`jpy`), and the panel then leaves out the USD price
  // rows rather than quote a price the buyer was not charged.
  const checkoutSuccessUrl = brlAmount
    ? `${successUrl}&currency=brl`
    : jpyAmount
      ? `${successUrl}&currency=jpy`
      : inrAmount
        ? `${successUrl}&currency=inr`
        : checkoutPresentsEur(country, switchEnv)
          ? `${successUrl}&currency=eur`
          : successUrl;
  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: lineItems,
      success_url: checkoutSuccessUrl,
      cancel_url: cancelUrl,
      // `discounts` and `allow_promotion_codes` cannot be combined in one
      // session, so an offer session applies the coupon server side and
      // shows no promotion-code field. The Business founder price takes
      // neither: nothing stacks on it. (The seasonal offer is Personal and
      // Pro only, so the two never meet in one session.)
      ...(offer
        ? { discounts: [{ coupon: offer.couponId }] }
        : sold.founder
          ? {}
          : { allow_promotion_codes: true }),
      // Billing address is collected by Stripe: required for tax calculation.
      billing_address_collection: 'auto',
      // Local-currency checkout for buyers outside the US and, once the EUR
      // currency options exist, outside the EU. See adaptive-pricing.ts. It
      // converts the amount only, so the language pin below is unaffected.
      adaptive_pricing: adaptivePricingParam(),
      // EUR for an EU buyer outside the euro area, USD for everyone under
      // STRIPE_FORCE_USD, and otherwise omitted so Stripe's own localization
      // decides (currency.ts).
      ...(currency ? { currency } : {}),
      // The payment methods on offer, pinned in code once STRIPE_PMC_ID is set.
      // Unset leaves the account's default configuration in charge.
      // A BRL session lists card, Link and Pix itself instead (brl.ts): Stripe
      // refuses both parameters together.
      ...(brlAmount
        ? {
            allowed_payment_method_types: [...BRL_SUBSCRIPTION_METHODS],
            // Pix Automatico's mandate, matching the BRL price and the interval.
            payment_method_options: { pix: pixMandateOptions(brlAmount, interval) },
          }
        : inrAmount
          ? {
              allowed_payment_method_types: [...INR_SUBSCRIPTION_METHODS],
              // UPI AutoPay's mandate, at most the INR price per charge.
              payment_method_options: { upi: upiMandateOptions(inrAmount) },
            }
        : paymentMethodConfiguration
          ? { payment_method_configuration: paymentMethodConfiguration }
          : {}),
      // ── Presentation ────────────────────────────────────────────────────
      //
      // THE LANGUAGE IS OURS TO SET, never Stripe's guess. Left to itself
      // Stripe localises its chrome from the buyer's browser (Accept-Language),
      // which can disagree with the page the buyer was reading and with the
      // text we put beside the button. So the session carries the language of
      // the page the buyer came from, allow-listed in checkout-locale.ts, and
      // the custom_text below is written in the same one. A language without
      // a deck there is English, with English text: never a page in one
      // language with our words in another.
      //
      // What Stripe renders from OUR data still cannot follow: the product
      // name and description on the line item live once, in English, on the
      // Stripe Product. The decks are written knowing "MCPEmails Personal"
      // stays English above them.
      locale: stripeCheckoutLocale(locale),
      // The two moments the hosted page leaves room for our own voice.
      //
      // `submit` sits directly above the subscribe button, where the
      // hesitation is, and is also the closest we can put consumer-law text to
      // it. Stripe renders Markdown links there (checked in test mode
      // 2026-10-20). `after_submit` covers the redirect back to us.
      //
      // THE BUTTON LABEL IS STRIPE'S, and in subscription mode it cannot be
      // changed: `submit_type: 'pay'` is rejected ("You can not pass
      // submit_type: 'pay' in subscription mode"), and the label follows
      // `locale`. Under 'en' it reads "Subscribe"; under 'de' it reads
      // "Zahlungspflichtig abonnieren", the wording §312j BGB asks for. The
      // first sentence of the message states the payment obligation in words
      // next to the button, in every language; it does not replace a
      // compliant label.
      custom_text: checkoutCustomText(locale, appUrl, passStart !== null),
      // Pass USER context through to the subscription for the webhook handler.
      // The subscription is tied to the user; the webhook resolves the owner
      // from user_id (or the customer) and propagates to all owned workspaces.
      subscription_data: {
        metadata: {
          user_id: user.id,
          ...offerMetadata,
          // The founder cohort tag, on its own `founder_offer` key so the
          // seasonal `offer` tag is never overwritten. The webhook also
          // sets it after an in-place upgrade, which cannot carry metadata
          // (pending updates refuse it).
          ...(sold.founder ? { [FOUNDER_METADATA_KEY]: FOUNDER_OFFER_TAG } : {}),
        },
        ...(passStart ?? {}),
      },
      // Unset unless the caller asks (the chat link's 31 minutes). Every other
      // session keeps Stripe's 24-hour default, which the abandoned-checkout
      // reminder is timed around.
      ...(options.sessionExpiresAt ? { expires_at: options.sessionExpiresAt } : {}),
      metadata: {
        // Spread FIRST, so a caller's extra key can never replace the three
        // the webhook trusts.
        ...(options.extraMetadata ?? {}),
        user_id: user.id,
        plan_id: planId,
        interval,
        ...offerMetadata,
        // The buyer's app language, so an abandoned-checkout reminder for this
        // session can be written in it. Allow-listed; English adds nothing.
        ...(reminderLang ? { lang: reminderLang } : {}),
        ...(recoveredFrom ? { recovered_from: recoveredFrom } : {}),
        ...restartMetadata,
        ...(sold.founder ? { [FOUNDER_METADATA_KEY]: FOUNDER_OFFER_TAG } : {}),
        // The people a per-person Business checkout was priced for.
        ...(seatQuantity !== null ? { business_people: String(seatQuantity) } : {}),
        // Second piece of location evidence for EU VAT, beside the billing
        // address Stripe Tax collects. Only while Stripe Tax is on: that is
        // when a sale is taxed and the evidence has a use.
        ...(taxOn && country ? { ip_country: country } : {}),
      },
      // Stripe Tax, behind STRIPE_AUTOMATIC_TAX (default OFF; tax-switch.ts).
      //
      // Planned to go on at the EUR launch, 2026-12-07, once the account holds
      // its registrations: EU non-Union OSS (one registration covering every
      // EU consumer sale) and Norway MVA. Stripe only calculates tax where the
      // account is registered; anywhere else the buyer sees no tax line.
      //
      // How the shown amount relates to the tax: the EUR amounts come from
      // each price's currency_options with tax_behavior=inclusive, so an EU
      // buyer pays exactly the EUR price on the page and Stripe extracts the
      // VAT from it. The USD prices stay tax_behavior=exclusive, so tax is
      // added on top of a USD amount where a registration applies.
      //
      // Switch off, this spreads nothing.
      ...(taxOn ? checkoutTaxParams(switchEnv) : {}),
      // Company name and VAT / org number, on every session whatever the tax
      // switch says, so a company's invoices carry them (tax-switch.ts). The
      // address is written back only when this session calculates tax.
      ...checkoutPaperworkParams(taxOn),
    });

    if (!session.url) {
      throw new Error('Stripe returned a session without a URL.');
    }

    // The user is now on Stripe's hosted page. A `checkout_completed` event
    // that never follows this one is the abandonment signal.
    await recordAttempt();
    return { kind: 'checkout', url: session.url, sessionId: session.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[checkout] stripe.checkout.sessions.create failed:', message);
    if (customerCreated) await discardNewStripeCustomer(user.id, customerId);
    await recordAttempt('stripe_error');
    return fail(
      'stripe_session_failed',
      500,
      'Failed to create checkout session. Please try again.',
    );
  }
}

// ---------------------------------------------------------------------------
// The 3-month Personal pass
// ---------------------------------------------------------------------------

// passSubscriptionStart lives in src/lib/billing/pass.ts (pure, so the
// dashboard can show the same first-charge date without importing Stripe).
export { passSubscriptionStart };

/**
 * The Intl locale each checkout language formats its pass end date in. English
 * keeps the short en-GB form ("3 Feb 2027"); every other language spells the
 * month out the way its own calendar does ("3. Februar 2027", "3 février
 * 2027", "3 de febrero de 2027", "3 de fevereiro de 2027", "2027年2月3日",
 * "3. februar 2027").
 */
const PASS_DATE_LOCALES: Record<CheckoutLocale, string> = {
  en: 'en-GB',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES',
  pt: 'pt-BR',
  ja: 'ja-JP',
  it: 'it-IT',
  ko: 'ko-KR',
  nb: 'nb-NO',
  zh: 'zh-CN',
};

/** "3 Feb 2027" / "3. Februar 2027", always in UTC like the pass itself. */
export function passEndDateLabel(date: Date, locale: CheckoutLocale): string {
  return new Intl.DateTimeFormat(PASS_DATE_LOCALES[locale], {
    day: 'numeric',
    month: locale === 'en' ? 'short' : 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/**
 * The hosted page text for a pass. The obligation and the end date sit right
 * above the pay button, with the 14-day full refund and its link. No discount,
 * no urgency, and never the word trial. One deck per locale, in the same
 * register as checkoutCustomText above.
 */
function passCustomText(
  locale: CheckoutLocale,
  appUrl: string,
  endsAt: Date,
): Stripe.Checkout.SessionCreateParams.CustomText {
  const until = passEndDateLabel(endsAt, locale);
  const withdrawalUrl = `${appUrl}${checkoutLocalePrefix(locale)}/withdrawal`;
  switch (locale) {
    case 'de':
      return {
        submit: {
          message:
            `Einmalige Zahlung. Personal bis zum ${until}. Es verlängert sich nichts automatisch, es gibt nichts zu kündigen. ` +
            `Volle Erstattung innerhalb von 14 Tagen: [Widerrufsrecht](${withdrawalUrl}). ` +
            'Fragen vor dem Kauf: hello@mcpemails.com',
        },
        after_submit: {
          message: 'Sie werden zu mcpemails.com zurückgeleitet.',
        },
      };
    case 'fr':
      return {
        submit: {
          message:
            `Paiement unique. Personal jusqu'au ${until}. Rien ne se renouvelle, rien à résilier. ` +
            `Remboursement intégral pendant 14 jours : [droit de rétractation](${withdrawalUrl}). ` +
            "Une question avant d'acheter : hello@mcpemails.com",
        },
        after_submit: {
          message: 'Redirection vers mcpemails.com.',
        },
      };
    case 'es':
      return {
        submit: {
          message:
            `Un solo pago. Personal hasta el ${until}. Nada se renueva y no hay nada que cancelar. ` +
            `Reembolso completo en un plazo de 14 días: [derecho de desistimiento](${withdrawalUrl}). ` +
            'Dudas antes de comprar: hello@mcpemails.com',
        },
        after_submit: {
          message: 'Te llevamos de vuelta a mcpemails.com.',
        },
      };
    case 'pt':
      return {
        submit: {
          message:
            `Pagamento único. Personal até ${until}. Nada se renova e não há nada para cancelar. ` +
            `Reembolso integral em até 14 dias: [direito de arrependimento](${withdrawalUrl}). ` +
            'Dúvidas antes de comprar: hello@mcpemails.com',
        },
        after_submit: {
          message: 'Você será redirecionado ao mcpemails.com.',
        },
      };
    case 'ja':
      return {
        submit: {
          message:
            `お支払いは1回のみです。${until}までPersonalをご利用いただけます。自動更新はなく、解約の手続きも不要です。` +
            `14日以内なら全額返金します（[14日間の返金について](${withdrawalUrl})）。` +
            'ご購入前のご質問はhello@mcpemails.comまでお寄せください。',
        },
        after_submit: {
          message: 'mcpemails.comに戻ります。',
        },
      };
    case 'it':
      return {
        submit: {
          message:
            `Un solo pagamento. Personal fino al ${until}. Non si rinnova nulla e non c'è niente da disdire. ` +
            `Rimborso completo entro 14 giorni: [diritto di recesso](${withdrawalUrl}). ` +
            "Domande prima dell'acquisto: hello@mcpemails.com",
        },
        after_submit: {
          message: 'Ti riportiamo su mcpemails.com.',
        },
      };
    case 'ko':
      return {
        submit: {
          message:
            `한 번만 결제합니다. ${until}까지 Personal을 이용할 수 있습니다. 자동 갱신이 없어 해지할 것도 없습니다. ` +
            `14일 이내에는 전액 환불해 드립니다: [14일 환불 안내](${withdrawalUrl}). ` +
            '구매 전 문의: hello@mcpemails.com',
        },
        after_submit: {
          message: 'mcpemails.com으로 돌아갑니다.',
        },
      };
    case 'zh':
      return {
        submit: {
          message:
            `一次性付款。Personal 可使用至 ${until}。不会自动续费，也无需取消。` +
            `14 天内可全额退款：[14 天退款说明](${withdrawalUrl})。` +
            '购买前有疑问，请写信至 hello@mcpemails.com。',
        },
        after_submit: {
          message: '即将返回 mcpemails.com。',
        },
      };
    case 'nb':
      return {
        submit: {
          message:
            `Betales én gang. Personal til ${until}. Ingenting fornyes, og det er ingenting å si opp. ` +
            `Full refusjon innen 14 dager: [angrerett](${withdrawalUrl}). ` +
            'Spørsmål før du kjøper: hello@mcpemails.com',
        },
        after_submit: {
          message: 'Vi tar deg tilbake til mcpemails.com.',
        },
      };
    case 'en':
      return {
        submit: {
          message:
            `Paid once. Personal until ${until}. Nothing renews and there is nothing to cancel. ` +
            `Full refund within 14 days: [right of withdrawal](${withdrawalUrl}). ` +
            'Questions before you buy: hello@mcpemails.com',
        },
        after_submit: {
          message: 'Taking you back to mcpemails.com.',
        },
      };
  }
}

/**
 * The experiment arm and offer surface, as they arrive from a request. Only a
 * short lowercase token reaches Stripe metadata; anything else is 'unknown'.
 */
function metadataToken(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9_]{1,32}$/.test(value) ? value : 'unknown';
}

/**
 * The wallet session for mainland China (china-wallets.ts), or null when Stripe
 * would not make one. The caller then sells the card-only USD session, so a
 * switch turned on before the wallets are active on the account never leaves a
 * buyer without a checkout.
 */
async function createChinaPassSession(
  params: Stripe.Checkout.SessionCreateParams,
  priceId: string,
  mode: ChinaWalletsMode,
): Promise<Stripe.Checkout.Session | null> {
  const switchedOn = `[checkout] pass: STRIPE_CHINA_WALLETS=${mode}`;
  const hint = 'Check that every wallet is active in the Stripe payment method settings.';
  try {
    const session = await stripe.checkout.sessions.create({
      ...params,
      ...(await chinaPassSessionParams(stripe, priceId, mode)),
    });
    if (!session.url) throw new Error('Stripe returned a session without a URL.');
    const missing = missingWallets(session.payment_method_types, mode);
    if (missing.length > 0) {
      console.error(`${switchedOn}, but the session does not offer ${missing.join(' and ')}. ${hint}`);
    }
    return session;
  } catch (err) {
    console.error(
      `${switchedOn}, but Stripe refused the wallet session; selling the card-only USD session instead. ${hint}`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

/**
 * Run a 3-month Personal pass checkout for the signed-in user.
 *
 * A payment-mode Checkout: one $29 charge, no subscription. The webhook turns
 * the paid session into a `user_passes` row and projects Personal.
 *
 * Refuses, in this order: the kill switch (PERSONAL_PASS_ENABLED=off), a user
 * with no workspace, an unconfigured price, a comped account, an entitled
 * subscriber (plan D7), and a pass holder who already has a stacked pass
 * (plan D6). Every refusal past the kill switch and the workspace check writes
 * one `pass_checkout_started / failure` row, and a created session writes one
 * success row. Never a `checkout_started` row: that stage is the
 * subscription funnel.
 *
 * `experimentArm` and `surface` are passed in by the caller (the dashboard
 * surface that showed the offer) and only travel to Stripe metadata.
 *
 * A buyer in mainland China also gets Alipay and WeChat Pay while
 * STRIPE_CHINA_WALLETS is on, and the arm `china` whatever the link said:
 * they are not part of the holdout experiment.
 */
export async function runPassCheckout(input: {
  locale?: unknown;
  /** The buyer's two-letter country (x-vercel-ip-country), for BRL + Pix. */
  country?: unknown;
  /** The browser's time zone, for a buyer in mainland China behind a VPN. */
  timeZone?: unknown;
  experimentArm?: unknown;
  surface?: unknown;
}): Promise<CheckoutOutcome> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    console.warn('[checkout] pass: unauthenticated attempt:', authError ? authError.message : 'no session');
    return fail('unauthenticated', 401, 'Unauthorized');
  }

  if (personalPassMode() === 'off') {
    // Not recorded: with the switch off no surface offers the pass, so an
    // attempt here is a stale link, not a buyer turned away.
    return fail('pass_unavailable', 404, 'The 3-month Personal pass is not available.', 'pass_unavailable');
  }

  const { data: workspace, error: wsError } = await supabase
    .from('workspaces')
    .select('id, display_name')
    .eq('owner_id', user.id)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .single();
  if (wsError || !workspace) {
    console.error('[checkout] pass: workspace not found, not recordable in the funnel:', {
      code: wsError?.code ?? 'none',
    });
    return fail('workspace_not_found', 404, 'Workspace not found.');
  }

  let recorded = false;
  const record = async (failure?: Parameters<typeof recordPassEvent>[0]['failure']) => {
    if (recorded) return;
    recorded = true;
    await recordPassEvent({ workspaceId: workspace.id, stage: 'pass_checkout_started', failure });
  };

  const priceId = personalPassPriceId();
  if (!priceId) {
    await record('price_not_configured');
    return fail(
      'price_not_configured',
      503,
      'Stripe price ID for the 3-month Personal pass is not configured. ' +
        'Please try again later or contact support.',
    );
  }

  const [{ data: billing }, { data: entitlement }, active] = await Promise.all([
    supabase
      .from('user_billing')
      .select('plan, subscription_status, stripe_subscription_id')
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase
      .from('user_usage_entitlements')
      .select('kind, expires_at')
      .eq('user_id', user.id)
      .maybeSingle(),
    getActivePass(supabase, user.id),
  ]);

  const hasCompedGrant =
    entitlement?.kind === 'comped_scale' &&
    (entitlement.expires_at == null || new Date(entitlement.expires_at) > new Date());
  if (hasCompedGrant) {
    await record('subscription_exists');
    return fail(
      'comped',
      409,
      'Your account already has full access at no charge. Contact us if you need to change it.',
      'subscription_not_self_service',
    );
  }

  const eligibility = passEligibility({ billing, active });
  if (!eligibility.eligible) {
    if (eligibility.reason === 'already_subscribed') {
      await record('subscription_exists');
      return fail(
        'already_subscribed',
        409,
        'You already have a subscription, which includes everything the pass does.',
        'already_subscribed',
      );
    }
    if (eligibility.reason === 'subscription_paused') {
      // A paused subscription resumes and charges again: a pass beside it
      // would pay twice for the same months.
      await record('subscription_exists');
      return fail('plan_change_pending', 409, PLAN_CHANGE_PENDING_MESSAGE, 'plan_change_pending');
    }
    await record('conflict');
    return fail(
      'pass_already_queued',
      409,
      'You already have another 3-month pass queued after this one.',
      'pass_already_queued',
    );
  }

  let customerId: string;
  let customerCreated = false;
  try {
    const result = await getOrCreateStripeCustomer({
      userId: user.id,
      ownerEmail: user.email ?? '',
      displayName: workspace.display_name,
    });
    customerId = result.customerId;
    customerCreated = result.created;
  } catch (err) {
    console.error('[checkout] pass: getOrCreateStripeCustomer failed:', err);
    await record('stripe_error');
    return fail('stripe_customer_failed', 500, 'Failed to create Stripe customer. Please try again.');
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  const locale = checkoutLocale(input.locale);
  // The end date the buyer is shown: from today, or from the end of the pass
  // they already hold. The webhook computes the stored dates the same way
  // from the moment the payment lands, so a slow buyer gets the later date.
  const endsAt = passEndsAt(active?.coveredUntil ?? new Date());

  const passEnv = await effectiveStripeEnv();
  // Mainland China: Alipay and WeChat Pay (china-wallets.ts). Decided first,
  // so its fallback below is the card-only USD session.
  const china = chinaWalletsFor(
    { country: sanitizedCountry(input.country), timeZone: input.timeZone },
    passEnv,
    forceUsdEnabled(passEnv),
  );
  // Brazil: the pass in BRL with Pix, when its price carries a BRL option.
  const passBrl =
    !china &&
    brlCandidate(sanitizedCountry(input.country), passEnv, forceUsdEnabled(passEnv)) &&
    (await brlUnitAmount(stripe, priceId)) !== null;
  // Japan: the pass in JPY, cards only as everywhere else.
  const passJpy =
    !china &&
    !passBrl &&
    jpyCandidate(sanitizedCountry(input.country), passEnv, forceUsdEnabled(passEnv)) &&
    (await jpyUnitAmount(stripe, priceId)) !== null;
  // India: the pass in INR with UPI (inr.ts), when its price carries INR.
  const passInr =
    !china &&
    !passBrl &&
    !passJpy &&
    inrCandidate(sanitizedCountry(input.country), passEnv, forceUsdEnabled(passEnv)) &&
    (await inrUnitAmount(stripe, priceId)) !== null;
  // The EU: the pass in EUR, when its price carries EUR. Stripe would choose
  // EUR by itself in the euro area; naming it covers the rest of the EU too.
  const passEur =
    !china &&
    checkoutPresentsEur(sanitizedCountry(input.country), passEnv) &&
    (await localUnitAmount(stripe, priceId, 'eur')) !== null;

  const metadata = {
    user_id: user.id,
    workspace_id: workspace.id,
    product: PERSONAL_PASS_3M.id,
    plan_id: PERSONAL_PASS_3M.plan,
    experiment_arm: china ? CHINA_ARM : metadataToken(input.experimentArm),
    surface: metadataToken(input.surface),
  };

  try {
    const params: Stripe.Checkout.SessionCreateParams = {
      mode: 'payment',
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${appUrl}/dashboard/settings?pass=started`,
      cancel_url: `${appUrl}/dashboard/settings?pass=cancelled`,
      // Never discounted: the pass is priced above three months of monthly.
      allow_promotion_codes: false,
      // Cards only (wallets such as Apple Pay ride on the card type). A
      // delayed method (SEPA Direct Debit, bank transfer) completes the
      // session 'unpaid' and pays days later; a one-off pass is paid when it
      // starts. stripe-node 23 dropped `payment_method_types`; this is its
      // filter on the account's enabled methods.
      // Brazil adds Pix (brl.ts): it confirms within seconds of the scan, so
      // the session completes paid like a card does.
      // India adds UPI (inr.ts), which also confirms within seconds.
      // Mainland China adds Alipay and WeChat Pay (createChinaPassSession),
      // which do too.
      allowed_payment_method_types: passBrl
        ? [...BRL_PASS_METHODS]
        : passInr
          ? [...INR_PASS_METHODS]
          : ['card'],
      ...(passBrl
        ? { currency: 'brl' }
        : passJpy
          ? { currency: 'jpy' }
          : passInr
            ? { currency: 'inr' }
            : passEur
              ? { currency: 'eur' }
              : forceUsdEnabled(passEnv)
                ? { currency: 'usd' }
                : {}),
      billing_address_collection: 'auto',
      adaptive_pricing: adaptivePricingParam(),
      locale: stripeCheckoutLocale(locale),
      submit_type: 'pay',
      custom_text: passCustomText(locale, appUrl, endsAt),
      // A real invoice for the buyer and for bookkeeping, which books sales
      // from Stripe invoices.
      invoice_creation: { enabled: true, invoice_data: { metadata } },
      // Company name and VAT / org number, as on every session (tax-switch.ts).
      // The pass is never taxed by Stripe Tax, so the name only.
      ...checkoutPaperworkParams(false),
      // On the PaymentIntent too, so `charge.refunded` can be traced back to a
      // pass without another lookup.
      payment_intent_data: { metadata },
      metadata,
    };
    const session =
      (china && (await createChinaPassSession(params, priceId, china))) ||
      (await stripe.checkout.sessions.create(params));
    if (!session.url) throw new Error('Stripe returned a session without a URL.');
    await record();
    return { kind: 'checkout', url: session.url, sessionId: session.id };
  } catch (err) {
    console.error(
      '[checkout] pass: stripe.checkout.sessions.create failed:',
      err instanceof Error ? err.message : String(err),
    );
    if (customerCreated) await discardNewStripeCustomer(user.id, customerId);
    await record('stripe_error');
    return fail('stripe_session_failed', 500, 'Failed to create checkout session. Please try again.');
  }
}
