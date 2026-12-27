/**
 * Billing lifecycle email: dunning, card expiry, cancellation save, win-back,
 * and the Free allowance notices.
 *
 * Fourteen templates in two categories, and the split between them is the most
 * important thing in this file.
 *
 * TRANSACTIONAL (dunning_1/3/7/14, card_expiry_30/7, cancel_ask,
 * payment_failed_restart)
 *   Service messages about a broken or about-to-break payment on a contract the
 *   customer is already in. They need no opt-in and they are NOT suppressible.
 *   A customer who unsubscribed from a win-back in March must still be told in
 *   June that their card was declined; the alternative is taking their money,
 *   failing to take their money, and telling them neither.
 *
 * TRANSACTIONAL, WORKSPACE-KEYED (usage_warning_80, usage_limit_reached,
 * automation_paused_limit)
 *   Notices about the account's own state: the Free allowance of email actions
 *   is 80% used, used up, or has paused an unattended automation. Queued by the
 *   mcp-server edge function per workspace and per allowance period (the
 *   migration is 20260912200000_free_action_cap_150.sql, the plan is
 *   docs/PLAN-free-action-cap-150.md). The owner may have no Stripe customer
 *   at all, so these rows carry `workspace_id` and `period_start` instead of
 *   `stripe_customer_id`, and the Resend Idempotency-Key is built from those.
 *   "Your service is about to stop" is account status, so they are not
 *   suppressible. Since 2026-11-24 each is composed in one of three arms
 *   (src/lib/email/cap-email-arm.ts): `control` (kill switch only, the original
 *   copy, where the upgrade line is secondary to the numbers), `notice` (Europe, unknown
 *   and everyone without consent outside the US: facts, then both options as
 *   facts, no button, no unsubscribe) and `promote` (consented owners and
 *   known-US owners: facts first, then a Checkout button, the yearly price,
 *   and a one-click opt-out from upgrade offers, after which they get
 *   `notice`). The subject is the account fact in every arm.
 *
 * TRANSACTIONAL, PLAN ENDING (plan_ending_5d)
 *   The customer scheduled their subscription to stop; it stops in 4 to 6
 *   days. The date, what Free means, and two links to the billing page (keep
 *   the plan, or pause instead). Queued by the daily reminder job behind
 *   PLAN_ENDING_REMINDER_ENABLED (src/lib/billing/plan-ending-reminder.ts).
 *
 * TRANSACTIONAL, PASS NOTICES (pass_ending_7d, pass_ended)
 *   The 3-month Personal pass ends in 7 days, or has ended. About the end of a
 *   fixed-term contract the customer bought, so no consent and no unsubscribe;
 *   queued at purchase by src/lib/billing/pass-notices.ts, two per pass.
 *
 * MARKETING-ADJACENT (winback_14, winback_30)
 *   Sent to somebody who has already left. Carries List-Unsubscribe and
 *   List-Unsubscribe-Post for one-click opt-out, and the dispatcher checks
 *   `users.unsubscribed_at` / `unsubscribed_categories` before every send.
 *
 * The two categories cannot be confused by accident: `billing_email_sends`
 * derives `category` from the template name in a GENERATED column, so
 * `dunning_1` is structurally incapable of being marketing, and this module
 * refuses to attach an unsubscribe header to a transactional template.
 *
 * HOW IT SENDS. Resend, exactly as src/lib/email/purchase-confirmation.ts,
 * whose header comment is the reference for this one: one attempt, never a
 * retry, an Idempotency-Key derived from what the email is ABOUT, every failure
 * logged and swallowed. Read that file first. The reasoning there about why not
 * to send through our own MCP endpoint (a Migadu SMTP hop with a measured ~5.6%
 * failure rate) applies here with more force: a purchase confirmation that
 * silently fails costs goodwill, a dunning email that silently fails costs the
 * subscription.
 *
 * WHY BILLING NOTICES COME FROM hello@ AND WIN-BACKS DO NOT.
 * The transactional templates use the same brand address as the purchase
 * confirmation, deliberately. The customer has seen that From line before, on
 * the one email from us they definitely opened, and "the address that confirmed
 * your purchase" is the address you want on "your card was declined". The
 * win-backs go out from the lifecycle address instead, so a reply to one lands
 * with a person rather than in the support mailbox.
 *
 * Sender reputation is split by DOMAIN, not by address. Since 2026-10-30
 * production sets LIFECYCLE_EMAIL_FROM to asgeir@updates.mcpemails.com, a
 * sending-only subdomain verified in Resend with its own DKIM key, so spam
 * complaints on a win-back stay off the root domain that carries receipts and
 * the real Migadu mailboxes. Replies go to lifecycleReplyTo(), since the
 * subdomain has no mailbox. Without that env var both senders share the root
 * domain and one DKIM key again.
 *
 * ENVIRONMENT (all read at call time, never at module load):
 *   RESEND_API_KEY        Resend API key. Missing = no send, logged, not thrown.
 *   BILLING_EMAIL_FROM    OPTIONAL. Default: MCPEmails <hello@mcpemails.com>.
 *   LIFECYCLE_EMAIL_FROM  OPTIONAL, read via lifecycleFrom() in
 *                         src/lib/email/lifecycle.ts. The win-back sender.
 *   CANCEL_REPLY_TO       OPTIONAL. Where "what stopped working for you?" lands.
 *                         Default: support@mcpemails.com.
 *
 * The win-backs additionally require the recipient's `users.unsubscribe_token`
 * in the payload. Without one, composition returns null and nothing is sent:
 * no opt-out link means no marketing mail, which is the correct direction to
 * fail in.
 *   NEXT_PUBLIC_APP_URL   Base URL for the dashboard links.
 *
 * LOCALE. Every template exists in en, nb, de, pt, ja, es, fr, it, ko and zh
 * (src/lib/email/billing-copy, one file per language). The
 * language is the owner's `workspaces.acquisition_locale`, looked up by the
 * dispatcher at send time and handed in as `payload.locale`
 * (src/lib/email/email-locale.ts). The interface language itself never reaches
 * the server, and a Stripe webhook has no request to read one from, so the
 * signup language is the signal. Absent or unknown composes English, byte for
 * byte what this file sent before it was translated.
 *
 * THE FREE ALLOWANCE IS PUBLIC; THE PAID CEILINGS ARE NOT. Since 2026-09-12
 * the Free plan has a stated allowance of 150 email actions a month, and the
 * three usage templates print the numbers the edge function counted. The paid
 * plans still carry silent abuse ceilings that are not a pricing lever and must
 * not appear in customer-facing copy: the dunning and win-back templates never
 * mention them, and the usage templates only ever describe the Free number
 * they were handed in the payload.
 */

import type { Resend } from 'resend';
import { quoteIn } from '@/lib/email/email-currency';
import { planAmount, type PlanCurrency } from '@/lib/stripe/plan-currency';
import { createResend } from '@/lib/email/resend';

import { FREE_ACTION_ALLOWANCE, PLANS, type PlanId } from '@/lib/stripe/plans';
import { chargesCny, chinaPassHref, cnyPassPrice, type ChinaWalletsMode } from '@/lib/stripe/china-wallets';
import { walletsSentence } from '@/lib/email/china-wallets-copy';
import { formatAmount } from '@/lib/email/purchase-confirmation';
import { lifecycleFrom, lifecycleReplyTo, unsubscribeUrl } from '@/lib/email/lifecycle';
import type { CapEmailArm } from '@/lib/email/cap-email-arm';
import { CANCEL_PATH, POSTAL_ADDRESS_LINE, WITHDRAWAL_PATH } from '@/lib/email/legal';
import {
  amountIn,
  emailLocale,
  expiryMonthIn,
  longDateIn,
  planNameIn,
  upperIn,
  type EmailLocale,
} from '@/lib/email/email-locale';
import { billingCopy, type BillingCopy, type BillingTextKey } from '@/lib/email/billing-copy/index';
import { CANCEL_REASONS } from '@/lib/billing/cancel-reasons';
import { issueFeedbackToken } from '@/lib/billing/feedback-token';
import { STRIPE_RETRY_WINDOW_DAYS, finalNoticeDayOffset, retryDaysLeft } from '@/lib/billing/retry-window';
import { planActionUrl, planEndingLinksOn } from '@/lib/billing/plan-action-links';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

// Replies and "write to" links go to the support mailbox; the sender stays hello@.
const SUPPORT_ADDRESS = 'support@mcpemails.com';
const DEFAULT_BILLING_FROM = `MCPEmails <hello@mcpemails.com>`;
const DEFAULT_APP_URL = 'https://mcpemails.com';

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? DEFAULT_APP_URL).replace(/\/+$/, '');
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export const BILLING_TEMPLATES = [
  'dunning_1',
  'dunning_3',
  'dunning_7',
  'dunning_14',
  'card_expiry_30',
  'card_expiry_7',
  'cancel_ask',
  'winback_14',
  'winback_30',
  'usage_warning_80',
  'usage_limit_reached',
  'automation_paused_limit',
  'pass_ending_7d',
  'pass_ended',
  'pause_started',
  'pause_ending_3',
  'payment_failed_restart',
  'plan_ending_5d',
  'annual_renewal_30',
  'automation_switched_off',
] as const;

export type BillingTemplate = (typeof BILLING_TEMPLATES)[number];

/** The three notices keyed by workspace and allowance period, not by Stripe customer. */
export const USAGE_TEMPLATES = [
  'usage_warning_80',
  'usage_limit_reached',
  'automation_paused_limit',
] as const satisfies ReadonlyArray<BillingTemplate>;

export type UsageTemplate = (typeof USAGE_TEMPLATES)[number];

export function isUsageTemplate(template: string): template is UsageTemplate {
  return (USAGE_TEMPLATES as ReadonlyArray<string>).includes(template);
}

/**
 * The two service notices of a 3-month Personal pass (migration
 * 20261025010100, src/lib/billing/pass-notices.ts). Keyed on the Stripe
 * customer with scope_key = the user_passes id. Transactional: they are about
 * the end of a contract the customer bought, so no consent and no unsubscribe.
 */
export const PASS_TEMPLATES = ['pass_ending_7d', 'pass_ended'] as const satisfies ReadonlyArray<BillingTemplate>;

export type PassTemplate = (typeof PASS_TEMPLATES)[number];

export function isPassTemplate(template: string): template is PassTemplate {
  return (PASS_TEMPLATES as ReadonlyArray<string>).includes(template);
}

/**
 * The notice 30 days before an ANNUAL subscription renews (migration
 * 20261111140200, src/lib/billing/annual-renewal-reminder.ts). Keyed on the
 * Stripe customer with scope_key `${subscriptionId}:${periodEndSeconds}`, one
 * per subscription and period. Transactional: it is about the customer's own
 * upcoming charge, so no consent and no unsubscribe. No upsell, no refund
 * line: the 14-day refund in the terms (5.4) covers a FIRST charge only.
 */
export const ANNUAL_RENEWAL_TEMPLATE = 'annual_renewal_30' as const satisfies BillingTemplate;

/**
 * One summary per workspace when automations switched themselves off after
 * repeated failures (src/lib/billing/automation-off-notice.ts). Keyed by
 * workspace like the usage notices, but not one of them: it has no numbers, no
 * offer and its own freshness check. Transactional: the customer's own service
 * has stopped working.
 */
export const AUTOMATION_OFF_TEMPLATE = 'automation_switched_off' as const satisfies BillingTemplate;

/** Why rules stopped; each has one sentence in the copy files. */
export type AutomationOffCause = keyof BillingCopy['automationOff']['causes'];

export type BillingCategory = 'transactional' | 'marketing';

/**
 * The category rule, mirrored from the GENERATED column in
 * 20260902130000_billing_lifecycle_emails.sql, re-declared unchanged in
 * 20260912200000_free_action_cap_150.sql. Both must agree. The database is
 * the authority; this exists so the sender can decide, without a round trip,
 * whether an unsubscribe header belongs on the message. Only winback_* is ever
 * marketing; the usage notices are transactional by the same rule.
 */
export function categoryOf(template: BillingTemplate): BillingCategory {
  return template.startsWith('winback_') ? 'marketing' : 'transactional';
}

/**
 * Offsets from the triggering event, in days. Row 0 is queued due immediately.
 *
 * The last row keeps its template id `dunning_14` (the ledger, the unique index
 * and the admin board key on it) but is timed from the Stripe retry window:
 * the last week of it (src/lib/billing/retry-window.ts). With the 28-day
 * window that is day 21. Its copy reads its own day off this table, so moving
 * the window moves the sentence with it.
 */
export const DUNNING_SCHEDULE: ReadonlyArray<{ template: BillingTemplate; dayOffset: number }> = [
  { template: 'dunning_1', dayOffset: 0 },
  { template: 'dunning_3', dayOffset: 3 },
  { template: 'dunning_7', dayOffset: 7 },
  { template: 'dunning_14', dayOffset: finalNoticeDayOffset() },
];

/** The scheduled day of a dunning template, from DUNNING_SCHEDULE. */
function dunningDay(template: BillingTemplate): number {
  return DUNNING_SCHEDULE.find((s) => s.template === template)?.dayOffset ?? 0;
}

/** Days of retries left on the day `template` is scheduled; the copy phrases it ("about 27 days"). */
function retriesLeftOn(template: BillingTemplate): number {
  return retryDaysLeft(dunningDay(template), STRIPE_RETRY_WINDOW_DAYS);
}

/** Offsets from the date the paid period ENDS, in days. */
export const WINBACK_SCHEDULE: ReadonlyArray<{ template: BillingTemplate; dayOffset: number }> = [
  { template: 'winback_14', dayOffset: 14 },
  { template: 'winback_30', dayOffset: 30 },
];

// ---------------------------------------------------------------------------
// Decline reasons
// ---------------------------------------------------------------------------

/**
 * Stripe decline code to a sentence a human wrote. The sentences live in the
 * copy files (src/lib/email/billing-copy), one set per language.
 *
 * Two rules govern that table.
 *
 * SAY ONLY WHAT THE BANK SAID. Stripe's decline codes are the issuer's own
 * reason, relayed. Where the code is specific and safe we repeat it, because a
 * customer who is told "not enough in the account" fixes it in a minute and a
 * customer told "your payment failed" has to go and find out why.
 *
 * NEVER ACCUSE. `lost_card`, `stolen_card`, `pickup_card` and the fraud codes
 * are deliberately mapped to neutral text. The issuer's classification can be
 * wrong, the person reading the email may not be the person who reported the
 * card, and being told by a vendor that your card is stolen is alarming in a
 * way that helps nobody pay an invoice. They are told the card cannot be used
 * and to try another one, which is the actionable part and is true either way.
 */
interface DeclineCopy {
  /** One clause, lower case start, completes "Your bank said: ...". */
  reason: string;
  /** What the customer should actually do about it. */
  fix: string;
}

type DeclineKey = keyof BillingCopy['decline']['codes'];

const DECLINE_KEYS: Record<string, DeclineKey> = {
  insufficient_funds: 'insufficient_funds',
  expired_card: 'expired_card',
  incorrect_cvc: 'incorrect_cvc',
  invalid_cvc: 'incorrect_cvc',
  incorrect_number: 'incorrect_number',
  invalid_expiry_month: 'invalid_expiry',
  invalid_expiry_year: 'invalid_expiry',
  authentication_required: 'authentication_required',
  card_not_supported: 'card_not_supported',
  currency_not_supported: 'currency_usd',
  withdrawal_count_limit_exceeded: 'spending_limit',
  do_not_honor: 'no_reason',
  transaction_not_allowed: 'no_reason',
  try_again_later: 'try_again',
  processing_error: 'try_again',
  // Neutral by design. See NEVER ACCUSE above.
  lost_card: 'unusable_card',
  stolen_card: 'unusable_card',
  pickup_card: 'unusable_card',
  fraudulent: 'unusable_card',
};

/**
 * Resolve the decline sentence, or null when Stripe gave us nothing specific.
 *
 * `generic_decline` and `card_declined` are deliberately NOT in the table. They
 * carry no information, and printing "your bank said: your card was declined"
 * under a heading that promises a reason is worse than printing no heading, so
 * the composer omits the whole block instead.
 */
export function declineCopy(
  code: string | null | undefined,
  currency?: string | null,
  locale: EmailLocale = 'en',
): DeclineCopy | null {
  if (!code || !Object.prototype.hasOwnProperty.call(DECLINE_KEYS, code)) return null;
  const codes = billingCopy(locale).decline.codes;
  const key = DECLINE_KEYS[code];
  // The one decline that names a currency names the one actually charged: a
  // EUR subscription is not refused "in US dollars".
  if (key === 'currency_usd' && (currency ?? 'usd').toLowerCase() === 'eur') return codes.currency_eur;
  return codes[key];
}

// ---------------------------------------------------------------------------
// Unsubscribe (marketing only): REUSED, NOT REBUILT
// ---------------------------------------------------------------------------
//
// An earlier draft of this file signed its own HMAC opt-out tokens. It was
// removed unrun, because src/lib/email/lifecycle.ts already owns this: a random
// uuid on the user row (`users.unsubscribe_token`), an RFC 8058 one-click
// endpoint at /api/email/unsubscribe that honours it, and an `isSuppressed`
// check the dispatcher calls before every marketing send.
//
// Two opt-out mechanisms would mean a reader who unsubscribed from one kind of
// email still receiving the other, which is the exact failure an unsubscribe
// link exists to prevent. So the win-backs here are category `lifecycle` on the
// shared columns, and this module signs nothing.
//
// The token is supplied by the caller in the payload, read fresh from the user
// row immediately before the send rather than frozen at queue time, so a
// rotated token never produces a dead link at the bottom of an email.

// ---------------------------------------------------------------------------
// Payload
// ---------------------------------------------------------------------------

/**
 * Everything a composer can read. Assembled at QUEUE time and frozen into
 * `billing_email_sends.payload`, so an email written on day 14 describes the
 * failure as it was on day 0 rather than re-deriving it from a Stripe account
 * that has moved on. The dispatcher's freshness check is what stops a stale
 * payload from being sent at all; see the dispatch route.
 *
 * Declared as a TYPE ALIAS, not an interface, on purpose. This object is
 * written straight into a `jsonb` column whose generated type is `Json`, and
 * TypeScript only gives an implicit index signature to an object TYPE, never to
 * an interface. As an interface it failed to satisfy `Json`, and the only way
 * past that was `as unknown as Json` at the call site, which would have
 * switched off checking for the whole insert. Keep it a type alias, and keep
 * every member assignable to `Json`: no Date, no undefined-only unions, no
 * class instances.
 */
export type LifecyclePayload = {
  /** Paid plan the customer is on (or was on). */
  planId?: PlanId | null;
  /** What the failing or upcoming charge is, in minor units. */
  amountCents?: number | null;
  currency?: string | null;
  /** Stripe decline code from the failed payment intent, when there was one. */
  declineCode?: string | null;
  /**
   * The payment method on the failed attempt (a Stripe pm_ id), when known.
   * Never printed in an email: the webhook compares it with the method that
   * finally paid, to tell a customer fix from a silent retry (recovered_by).
   */
  failedPaymentMethodId?: string | null;
  /** Stripe hosted invoice page: lets them pay the exact invoice in one click. */
  hostedInvoiceUrl?: string | null;
  /** ISO date the paid period ends (cancellation) or ended (win-back). */
  periodEnd?: string | null;
  /** Card details for the expiry warnings. Never anything but brand and last4. */
  cardBrand?: string | null;
  cardLast4?: string | null;
  cardExpiry?: string | null;
  /**
   * The recipient's `users.unsubscribe_token`. REQUIRED on the win-back
   * templates and ignored on every other one. Injected by the dispatcher just
   * before the send, never stored in the queued payload, so a rotated token
   * cannot leave a dead opt-out link in an email that goes out a month later.
   */
  unsubscribeToken?: string | null;
  /**
   * The language to compose in (src/lib/email/email-locale.ts), from the
   * owner's `workspaces.acquisition_locale`. Injected by the dispatcher at send
   * time, like the token, and never stored. Absent or unknown composes English.
   */
  locale?: string | null;
  /**
   * Usage and pass notices: the currency plan prices are quoted in
   * (email-currency.ts). Injected by the dispatcher at send time, like the
   * locale, and never stored. Not `currency`, which is what a charge was in.
   */
  priceCurrency?: PlanCurrency | null;
  /**
   * Usage notices only: which version to compose (src/lib/email/cap-email-arm.ts).
   * Decided and injected by the dispatcher at send time. Absent or 'control'
   * composes the pre-2026-11-24 email unchanged.
   */
  capArm?: CapEmailArm | null;
  /**
   * Pass notices only: the owner is in mainland China, so "another 3 months"
   * is the wallet checkout, at its price and with its wallets named
   * (src/lib/stripe/china-wallets.ts).
   * Decided and injected by the dispatcher at send time. Absent composes the
   * ordinary notice.
   */
  chinaWallets?: ChinaWalletsMode | null;
  /**
   * True when the user carries the 2026-08-19 repricing grandfather
   * (`user_usage_entitlements.unlimited_inboxes`). They keep unlimited inboxes
   * on Free forever, so the "your agent loses inboxes 2 and 3" line is FALSE
   * for them and the composer must not print it.
   */
  grandfathered?: boolean;

  // ── Usage notices ────────────────────────────────────────────────────────
  //
  // Written by the mcp-server edge function into `billing_email_sends.payload`
  // in snake_case, exactly as the keys land in the jsonb, so the composer reads
  // what was queued without a mapping layer in between. The numbers are the
  // ones the edge function counted at queue time; the composer prints them and
  // never re-derives them. `period_end` is EXCLUSIVE (the first instant of the
  // next period), which is why "resets on" prints that day.

  /** Billable email actions counted in the period, at queue time. */
  used?: number | null;
  /** The Free allowance the workspace is measured against. */
  cap?: number | null;
  /** ISO timestamp the allowance period began. */
  period_start?: string | null;
  /** ISO timestamp the allowance period ends and the count resets. */
  period_end?: string | null;
  /** Plan id at queue time. Informational; the copy never names it. */
  plan?: string | null;
  /** The triage rule that was paused (automation_paused_limit only). */
  rule_id?: string | null;
  rule_name?: string | null;

  // ── Automations switched off (automation_switched_off only) ──────────────

  /** Every rule the email covers; re-read right before the send. */
  rule_ids?: string[] | null;
  rule_count?: number | null;
  /** The first few names, in order. */
  rule_names?: string[] | null;
  causes?: AutomationOffCause[] | null;

  // ── Pause ────────────────────────────────────────────────────────────────

  /** ISO: when the paid plan stops and the pause begins. */
  pauseStartsAt?: string | null;
  /** ISO: the renewal that bills again (pause_collection.resumes_at + 1h). */
  billingResumesAt?: string | null;
  /** True when the pause replaced a scheduled cancellation. */
  replacedCancel?: boolean;

  // ── Plan-ending reminder (plan_ending_5d) ────────────────────────────────
  //
  // `periodEnd` is the scheduled stop. Both flags are decided at queue time
  // (src/lib/billing/plan-ending-reminder.ts) and default to the quiet side.

  /** Print the Free allowance: false for cap-exempt and grandfathered owners. */
  freeActionCapApplies?: boolean;
  /** Offer "Pause instead": pause is on for this account and the plan may pause. */
  pauseOffered?: boolean;


  // ── Cancellation confirmation (cancel_ask) ─────────────────────────────
  //
  // All optional, so every row queued before these existed still composes.

  /** 'month' | 'year' when the queue wrote it; otherwise inferred from the amount. */
  interval?: 'month' | 'year' | null;
  /**
   * What led to the cancellation. 'billing_switch_free' (the Billing card's
   * switch to Free) leaves out the pause/smaller-plan paragraph: the customer
   * has just chosen the smallest option there is.
   */
  source?: string | null;
  /** ISO time of the subscription's first charge, when known (withdrawal window). */
  firstChargeAt?: string | null;
  /**
   * Decision D3 (src/lib/billing/park-on-cancel.ts). Set at queue time only
   * when this subscription's end will park inboxes: the largest number of
   * active inboxes in one workspace above Free's cap. Above 1, the
   * confirmation adds one factual sentence about parking. Absent on every row
   * queued before D3, and for anyone the marker does not cover.
   */
  parkInboxCount?: number | null;
  /**
   * The cancellation's identity for the signed /billing/feedback links. Not
   * stored in the queued payload: sendInputForQueueRow fills them from the
   * row's stripe_customer_id and scope_key (`${subscriptionId}:${periodEnd}`).
   */
  subscriptionId?: string | null;
  stripeCustomerId?: string | null;
  /** Unix seconds; the period end half of the scope key. */
  periodEndSeconds?: number | null;

  // ── Dunning close-out and the restart email ──────────────────────────────

  /**
   * Set on a pending `dunning_14` when the webhook brings it forward because
   * Stripe has already closed the subscription. The email then says the plan
   * has closed instead of "the retries end in about a week".
   */
  subscriptionClosed?: boolean;
  /**
   * payment_failed_restart: true when the ended subscription's price was
   * checked at queue time and the restart link will keep it
   * (src/lib/billing/payment-restart.ts). False or absent: the copy promises
   * nothing about the price and says the checkout page shows it.
   */
  restartKeepsPrice?: boolean;
  /** payment_failed_restart: the plan's billing interval, for the link. */
  restartInterval?: 'month' | 'year' | null;
  /** payment_failed_restart: the ended subscription, carried in the link. */
  restartFromSubscriptionId?: string | null;
};

export interface ComposedLifecycleEmail {
  subject: string;
  body: string;
  htmlBody: string;
  category: BillingCategory;
  /** Present on marketing templates, and on the `promote` arm of the usage notices. */
  unsubscribeUrl?: string;
  /**
   * True on the `promote` arm of the usage notices (cap-email-arm.ts): a
   * transactional template carrying an upgrade offer, so it gets the one-click
   * List-Unsubscribe header too.
   */
  promotional?: boolean;
}

// ---------------------------------------------------------------------------
// Copy helpers
// ---------------------------------------------------------------------------

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Everything a composer needs to speak one language. */
interface Lang {
  locale: EmailLocale;
  /** What the plan prices are quoted in. */
  currency: PlanCurrency;
  c: BillingCopy;
}

function lang(locale: EmailLocale, currency: PlanCurrency = 'usd'): Lang {
  return { locale, currency, c: billingCopy(locale) };
}

/** The plain-text wording of a sentence, where a language has a separate one. */
function plain(l: Lang, key: BillingTextKey, fallback: string): string {
  return l.c.text?.[key] ?? fallback;
}

/** A plain-text section heading: the HTML heading in upper case. */
function heading(l: Lang, text: string): string {
  return upperIn(l.locale, text);
}

/**
 * The plan's display name, or null when the price could not be resolved to one.
 *
 * It used to default to `personal`. That is the wrong direction to fail in: an
 * unresolvable price is exactly what happens when a webhook endpoint is pinned
 * to an API version whose line-item shape we did not read, and the result was a
 * Team subscriber at $79 being told about their "Personal plan" in an email
 * about their money. Naming no plan is honest; naming the cheapest one is not.
 */
function planName(planId: PlanId | null | undefined, locale: EmailLocale): string | null {
  return planId ? planNameIn(locale, planId) : null;
}

function amountLabel(payload: LifecyclePayload, locale: EmailLocale): string | null {
  if (payload.amountCents == null || payload.amountCents <= 0) return null;
  const currency = payload.currency ?? 'usd';
  return locale === 'en'
    ? formatAmount(payload.amountCents, currency)
    : amountIn(locale, payload.amountCents, currency);
}

/**
 * The one sentence that says what actually stops working, computed from the
 * plan catalogue rather than written down, so a repricing cannot make it a lie.
 *
 * Returns null for a grandfathered user, whose inbox count does NOT drop on
 * Free. Telling 151 grandfathered users their agent is about to lose inboxes it
 * will in fact keep would be the single most damaging sentence in this file.
 */
function consequenceLine(payload: LifecyclePayload, c: BillingCopy): string | null {
  // No resolved plan means no honest sentence about what is lost. Silence beats
  // describing the wrong plan's limits.
  if (!payload.planId) return null;
  const plan = PLANS[payload.planId as PlanId];
  if (!plan || plan.id === 'free') return null;

  const freeRpm = PLANS.free.limits.maxRequestsPerMinute;
  const paidRpm = plan.limits.maxRequestsPerMinute;
  const rateDrops = paidRpm > freeRpm;

  if (payload.grandfathered) {
    // They keep unlimited inboxes free forever, so only the rate limit moves.
    return rateDrops ? c.consequence.grandfathered(paidRpm, freeRpm) : null;
  }

  const paidInboxes = plan.limits.maxInboxes;
  return c.consequence.standard({
    freeInboxes: PLANS.free.limits.maxInboxes,
    paidInboxes: Number.isFinite(paidInboxes) ? paidInboxes : null,
    rate: rateDrops ? { paid: paidRpm, free: freeRpm } : null,
  });
}

/** "09/2026" to "September 2026". Falls back to the input on anything odd. */
function monthName(expiry: string, locale: EmailLocale): string {
  if (locale !== 'en') return expiryMonthIn(locale, expiry);
  const match = /^(\d{1,2})\/(\d{4})$/.exec(expiry.trim());
  if (!match) return expiry;
  const month = Number(match[1]);
  if (month < 1 || month > 12) return expiry;
  const names = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  return `${names[month - 1]} ${match[2]}`;
}

// ---------------------------------------------------------------------------
// Usage notice helpers
// ---------------------------------------------------------------------------

/** "2026-10-01T00:00:00+00:00" to "2026-10-01" (UTC). Null on anything odd. */
function isoDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function wholeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

/**
 * The facts every usage notice is built from, or null when the payload cannot
 * back them up. A notice that reads "undefined of undefined email actions" is
 * worse than no notice, so a payload without real numbers and a real reset date
 * composes to nothing and the dispatcher cancels the row as undeliverable.
 */
interface UsageFacts {
  used: number;
  cap: number;
  /**
   * The day the count resets (UTC): YYYY-MM-DD in English, as these notices
   * have always printed it, and the long date in every other language.
   */
  resetsOn: string;
}

function usageFacts(payload: LifecyclePayload, locale: EmailLocale): UsageFacts | null {
  const used = wholeNumber(payload.used);
  const cap = wholeNumber(payload.cap);
  const iso = isoDate(payload.period_end);
  if (used == null || cap == null || cap <= 0 || !iso) return null;
  const resetsOn = locale === 'en' ? iso : longDateIn(locale, `${iso}T00:00:00Z`) ?? iso;
  return { used, cap, resetsOn };
}

/**
 * "$9", read off the plan catalogue so a repricing of Personal cannot leave a
 * stale number in an email, in the recipient's currency (email-currency.ts).
 */
export function personalMonthlyPrice(locale: EmailLocale = 'en', currency: PlanCurrency = 'usd'): string {
  return quoteIn('personal_month', currency, locale);
}

/**
 * The dashboard link that starts the Personal upgrade.
 *
 * `upgrade` and `interval` are the pair components/dashboard/App.jsx validates
 * through parseUpgradeIntent; BOTH must be present or the intent is dropped and
 * the reader lands on a plain settings page. `interval=month` is deliberate: the
 * email quotes a monthly price, and the default at every in-product paywall
 * stays monthly. `offer=usage_cap` names the surface for attribution and is
 * ignored by consumers that do not read it.
 */
export function usageUpgradeUrl(base: string): string {
  return `${base}/dashboard/settings?upgrade=personal&interval=month&offer=usage_cap`;
}

/** Decision D3: the one sentence about parking, stated as a fact (English). */
export const CANCEL_PARKING_SENTENCE = billingCopy('en').cancel.parking;

/** True when the cancel confirmation carries the parking sentence. */
function cancelMentionsParking(payload: LifecyclePayload): boolean {
  return typeof payload.parkInboxCount === 'number' && payload.parkInboxCount > 1 && payload.grandfathered !== true;
}

// ---------------------------------------------------------------------------
// Pass notice helpers
// ---------------------------------------------------------------------------

/**
 * The three ways to keep Personal, as links to the checkout start route. A
 * Personal subscription bought by a pass holder is anchored to the pass end
 * by checkout-core, so nobody pays twice for the same days.
 *
 * The first one becomes the button. In mainland China that is another pass:
 * someone who paid with a wallet often has no card a subscription could charge.
 */
function passOptions(base: string, firstChargeOn: string | null, l: Lang, china?: ChinaWalletsMode | null) {
  const monthly = personalMonthlyPrice(l.locale, l.currency);
  const yearlyCents = PLANS.personal.yearlyPriceCents;
  const options: Array<{ label: string; url: string }> = [
    {
      label: l.c.pass.optionMonthly(monthly, firstChargeOn),
      url: `${base}/api/stripe/checkout/start?plan=personal&interval=month`,
    },
  ];
  if (yearlyCents) {
    options.push({
      label: l.c.pass.optionYearly(quoteIn('personal_year', l.currency, l.locale), firstChargeOn),
      url: `${base}/api/stripe/checkout/start?plan=personal&interval=year`,
    });
  }
  const again = {
    label: l.c.pass.optionAgain(
      // The wallet checkout is in yuan or in dollars, whatever the country.
      chargesCny(china) ? cnyPassPrice(l.locale) : quoteIn('pass', china ? 'usd' : l.currency, l.locale),
    ),
    url: china
      ? chinaPassHref({ base, locale: l.locale, surface: 'pass_reminder' })
      : `${base}/api/stripe/checkout/start?product=personal_pass_3m&arm=holder&from=pass_reminder`,
  };
  return china ? [again, ...options] : [...options, again];
}

// ---------------------------------------------------------------------------
// The HTML shell
// ---------------------------------------------------------------------------

/** Shared with src/lib/email/referral-emails.ts, so every transactional email looks alike. */
export interface ShellOptions {
  title: string;
  /** Blocks of already-escaped HTML. */
  html: string;
  ctaUrl?: string;
  ctaLabel?: string;
  /** Already-escaped HTML rendered under the button. */
  afterCta?: string;
  footerNote: string;
  unsubscribe?: string | null;
  /** Plain text: why this reader gets the email. Defaults to the win-back reason. */
  unsubscribeReason?: string;
  /** Plain text: the link label. Defaults to "Unsubscribe from these". */
  unsubscribeLabel?: string;
  /** Plain text after the link. Defaults to the win-back promise. */
  unsubscribeAfter?: string;
  /** The document language (the `lang` attribute). Defaults to English. */
  lang?: string;
}

export function shell(options: ShellOptions): string {
  const cta =
    options.ctaUrl && options.ctaLabel
      ? `<table cellpadding="0" cellspacing="0" style="margin:0 0 28px;">
                <tr>
                  <td style="background:#0f172a;border-radius:8px;">
                    <a href="${options.ctaUrl}" style="display:inline-block;padding:12px 28px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">
                      ${escapeHtml(options.ctaLabel)}
                    </a>
                  </td>
                </tr>
              </table>`
      : '';

  const english = billingCopy('en').unsubscribe;
  const unsub = options.unsubscribe
    ? `<p style="margin:12px 0 0;font-size:12px;color:#94a3b8;line-height:1.6;">
                ${escapeHtml(options.unsubscribeReason ?? english.reason)}
                <a href="${options.unsubscribe}" style="color:#94a3b8;text-decoration:underline;">${escapeHtml(options.unsubscribeLabel ?? english.label)}</a>
                ${escapeHtml(options.unsubscribeAfter ?? english.after)}
              </p>`
    : '';

  return `<!DOCTYPE html>
<html lang="${escapeHtml(options.lang ?? 'en')}">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(options.title)}</title>
</head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08);">
          <tr>
            <td style="background:#0f172a;padding:28px 40px;">
              <span style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:-0.3px;">MCPEmails</span>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 40px 8px;">
              <p style="margin:0 0 18px;font-size:22px;font-weight:700;color:#0f172a;letter-spacing:-0.3px;">
                ${escapeHtml(options.title)}
              </p>
              ${options.html}
              ${cta}${options.afterCta ?? ''}
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:20px 40px;border-top:1px solid #e2e8f0;">
              <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6;">${options.footerNote}</p>
              ${unsub}
              <p style="margin:14px 0 0;font-size:11px;color:#94a3b8;line-height:1.6;">${escapeHtml(POSTAL_ADDRESS_LINE)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function p(text: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;color:#334155;line-height:1.6;">${escapeHtml(text)}</p>`;
}

function h(text: string): string {
  return `<p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#0f172a;">${escapeHtml(text)}</p>`;
}

/**
 * A sentence followed by a real link, for the secondary URLs the CTA button
 * does not carry. The href is attribute-escaped, so a query string's `&`
 * renders as `&amp;` in the source and as `&` in the reader's browser.
 */
function pLink(text: string, url: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;color:#334155;line-height:1.6;">${escapeHtml(text)} <a href="${escapeHtml(url)}" style="color:#3b82f6;word-break:break-all;">${escapeHtml(url)}</a></p>`;
}

/** A quiet grey box for the facts (amount, card, date). Never the message. */
function facts(rows: Array<[string, string]>): string {
  const cells = rows
    .map(
      ([label, value], i) => `<tr>
                  <td style="padding:${i === 0 ? '14px' : '0'} 18px 14px;font-size:14px;color:#64748b;">${escapeHtml(label)}</td>
                  <td style="padding:${i === 0 ? '14px' : '0'} 18px 14px;font-size:14px;color:#0f172a;font-weight:600;" align="right">${escapeHtml(value)}</td>
                </tr>`,
    )
    .join('');
  return `<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:0 0 24px;">${cells}</table>`;
}

/**
 * The human footers. Neither carries the postal address: `shell()` renders
 * POSTAL_ADDRESS_LINE beneath whichever of these it was given, and every
 * plain-text body ends with the same line, so the legal identifier reaches all
 * the templates from one place. Adding it to the copy would put a registration
 * number in the middle of a sentence written to sound like a person.
 *
 * The cancellation email gets its own footer (`support.cancelFooter`), because
 * the standard one ends in a question ("is this a bad time?") and that email is
 * asking exactly one question on purpose. A second question mark in a message
 * whose whole value is the reply gives the reader two things to answer and
 * reliably gets neither. The unit test asserts the body contains one question
 * mark, which is how this was found.
 */
function supportFooterText(c: BillingCopy): string {
  return c.support.footer(SUPPORT_ADDRESS);
}

/** The same sentence with the address as a mailto link. */
function supportFooterHtml(c: BillingCopy): string {
  return escapeHtml(c.support.footer(SUPPORT_ADDRESS)).replace(
    SUPPORT_ADDRESS,
    `<a href="mailto:${SUPPORT_ADDRESS}" style="color:#3b82f6;">${SUPPORT_ADDRESS}</a>`,
  );
}

/** The end of every plain-text body: the footer, our name, the site, the legal line. */
function signOff(c: BillingCopy, base: string): string[] {
  return [supportFooterText(c), '', 'MCPEmails', base, '', POSTAL_ADDRESS_LINE];
}

/** `Label: value` with the language's own colon. */
function labelled(c: BillingCopy, label: string, value: string): string {
  return `${label}${c.common.colon}${value}`;
}

/** A line that ends in a colon, before a link or a list on the next line. */
function opening(c: BillingCopy, label: string): string {
  return `${label}${c.common.colon.trimEnd()}`;
}

/** Drops a blank line that follows a blank line. */
function collapse(lines: string[]): string {
  return lines.filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n');
}

// ---------------------------------------------------------------------------
// Cancellation confirmation helpers (cancel_ask only)
// ---------------------------------------------------------------------------

const WITHDRAWAL_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * The withdrawal sentence, without its link, or null when it must not show.
 *
 * When the payload says when the first charge was (`firstChargeAt`), the line
 * shows only inside the 14-day window and says so plainly. When it does not
 * (every row queued today), the conditional wording stays, because the line is
 * also the customer's written pointer to the stronger remedy.
 */
function cancelWithdrawalSentence(payload: LifecyclePayload, nowMs: number, c: BillingCopy): string | null {
  const first = payload.firstChargeAt ? new Date(payload.firstChargeAt).getTime() : Number.NaN;
  if (Number.isNaN(first)) return c.cancel.withdrawalMaybe;
  return nowMs - first < WITHDRAWAL_WINDOW_MS ? c.cancel.withdrawalInWindow : null;
}

/** Unix seconds of the cancelled period's end, from the queue scope or the payload. */
function cancelPeriodEndSeconds(payload: LifecyclePayload): number | null {
  if (typeof payload.periodEndSeconds === 'number' && Number.isInteger(payload.periodEndSeconds)) {
    return payload.periodEndSeconds;
  }
  if (!payload.periodEnd) return null;
  const ms = new Date(payload.periodEnd).getTime();
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

/**
 * The seven one-tap reason links, or null when no signed token can be made
 * (no subscription id on the row, or no usable secret). The links only OPEN
 * /billing/feedback with the reason preselected; nothing is recorded until the
 * reader presses Send there, because mail scanners prefetch every link.
 */
function cancelReasonLinks(
  base: string,
  payload: LifecyclePayload,
  c: BillingCopy,
): Array<{ label: string; url: string }> | null {
  if (!payload.subscriptionId) return null;
  const token = issueFeedbackToken({
    subscriptionId: payload.subscriptionId,
    customerId: payload.stripeCustomerId ?? null,
    periodEnd: cancelPeriodEndSeconds(payload),
  });
  if (!token) return null;
  return CANCEL_REASONS.map((reason) => ({
    label: c.cancel.reasons[reason],
    url: `${base}/billing/feedback?t=${encodeURIComponent(token)}&r=${reason}`,
  }));
}

/**
 * Monthly or not. `interval` when the queue wrote it; otherwise read off the
 * charged amount, which is far below half a year's price on every monthly
 * price we have sold (including the older Personal and Pro prices) and above
 * it on every annual one. Unknown means not monthly: the paragraph is left out
 * rather than shown to an annual customer.
 */
function cancelIsMonthly(payload: LifecyclePayload): boolean {
  if (payload.interval) return payload.interval === 'month';
  if (!payload.planId || payload.amountCents == null || payload.amountCents <= 0) return false;
  // The catalogue is in USD and EUR has the same digits. In any other currency
  // the comparison means nothing: 49900 paise is a month, not a year.
  if (!['usd', 'eur'].includes((payload.currency ?? 'usd').toLowerCase())) return false;
  const plan = PLANS[payload.planId];
  if (!plan?.yearlyPriceCents) return false;
  return payload.amountCents < plan.yearlyPriceCents / 2;
}

/**
 * The one neutral paragraph about pausing or a smaller plan, or null.
 *
 * Shown only when BILLING_PAUSE_ENABLED is 'on' (read at call time, so the
 * switch needs no deploy), on a monthly Personal or Pro plan, and never after a
 * cancellation that came from switching to Free (`source` 'billing_switch_free').
 * Pro gets both options; Personal is already the smallest paid plan, so it gets
 * the pause only. Business and annual plans get nothing.
 */
function cancelRetentionOffer(
  base: string,
  payload: LifecyclePayload,
  l: Lang,
): { text: string; url: string } | null {
  if (process.env.BILLING_PAUSE_ENABLED !== 'on') return null;
  if (payload.source === 'billing_switch_free') return null;
  if (payload.planId !== 'personal' && payload.planId !== 'solo') return null;
  if (!cancelIsMonthly(payload)) return null;
  // With the plan-ending links on, the link opens the pause dialog directly
  // and the pause it leads to is attributed to this email.
  const url = planEndingLinksOn()
    ? planActionUrl(base, 'pause', 'cancel_email')
    : `${base}/dashboard/settings?src=cancel_email#billing`;
  const text =
    payload.planId === 'solo'
      ? l.c.cancel.offerPauseOrSmaller(planNameIn(l.locale, 'personal'))
      : l.c.cancel.offerPause;
  return { text, url };
}

// ---------------------------------------------------------------------------
// Confirm-the-payment variant (SCA / 3DS)
// ---------------------------------------------------------------------------

/**
 * Stripe's code for a renewal the customer's bank wants them to approve in
 * person (EU Strong Customer Authentication). Set either by the decline code
 * on the failed payment intent or, forced, by `invoice.payment_action_required`.
 */
export const CONFIRM_PAYMENT_DECLINE_CODE = 'authentication_required';

/** True when this dunning payload is a bank approval, not a declined card. */
export function isConfirmPayment(payload: LifecyclePayload): boolean {
  return payload.declineCode === CONFIRM_PAYMENT_DECLINE_CODE;
}

/**
 * dunning_1/3/7 for a renewal the bank wants approved.
 *
 * The card works, so nothing here asks for a new one, and Stripe's automatic
 * retries cannot answer a 3DS challenge, so nothing here promises a retry will
 * fix it. The CTA is the hosted invoice page, which runs the challenge.
 */
function composeConfirmPayment(
  template: 'dunning_1' | 'dunning_3' | 'dunning_7',
  ctx: {
    l: Lang;
    category: BillingCategory;
    base: string;
    payUrl: string;
    plan: string | null;
    amount: string | null;
    consequence: string | null;
  },
): ComposedLifecycleEmail {
  const { l, category, base, payUrl, plan, amount, consequence } = ctx;
  const { c } = l;
  const end = ['', ...signOff(c, base)];

  if (template === 'dunning_1') {
    const t = c.confirm.d1;
    const lead = t.lead(plan, amount);

    return {
      subject: t.subject,
      category,
      body: collapse([
        lead,
        '',
        heading(l, c.common.nothingStopped),
        t.running,
        '',
        heading(l, t.whyHeading),
        t.why,
        consequence ?? '',
        '',
        heading(l, t.howHeading),
        plain(l, 'confirmD1How', t.how),
        payUrl,
        '',
        t.stop,
        ...end,
      ]),
      htmlBody: shell({
        lang: c.lang,
        title: t.title,
        html:
          p(lead) +
          h(c.common.nothingStopped) +
          p(t.running) +
          h(t.whyHeading) +
          p(t.why) +
          (consequence ? p(consequence) : '') +
          h(t.howHeading) +
          p(t.how) +
          p(t.stop),
        ctaUrl: payUrl,
        ctaLabel: c.common.confirmPayment,
        footerNote: supportFooterHtml(c),
      }),
    };
  }

  if (template === 'dunning_3') {
    const t = c.confirm.d3;
    const lead = t.lead(plan, amount);

    return {
      subject: t.subject,
      category,
      body: collapse([lead, '', t.running, '', t.fixLine, payUrl, '', t.stop, ...end]),
      htmlBody: shell({
        lang: c.lang,
        title: t.title,
        html: p(lead) + p(t.running) + p(t.stop),
        ctaUrl: payUrl,
        ctaLabel: c.common.confirmPayment,
        footerNote: supportFooterHtml(c),
      }),
    };
  }

  const t = c.confirm.d7;
  const lead = t.lead(plan);
  const running = c.common.stillRunningToday;
  return {
    subject: t.subject,
    category,
    body: collapse([
      lead,
      '',
      running,
      '',
      consequence ? heading(l, c.common.whenItCloses) : '',
      consequence ?? '',
      consequence ? c.common.nothingDeleted : '',
      consequence ? '' : '',
      t.fixLine,
      payUrl,
      ...end,
    ]),
    htmlBody: shell({
      lang: c.lang,
      title: t.title,
      html:
        p(lead) +
        p(running) +
        (consequence ? h(c.common.whenItCloses) + p(consequence) + p(c.common.nothingDeleted) : ''),
      ctaUrl: payUrl,
      ctaLabel: c.common.confirmPayment,
      footerNote: supportFooterHtml(c),
    }),
  };
}

// ---------------------------------------------------------------------------
// The final dunning notice, in the last week of the retry window
// ---------------------------------------------------------------------------

/**
 * `dunning_14` on its scheduled day: the last reminder while the plan is
 * still running. Days are read from the retry window constant, never written
 * down, so this sentence moves with the Stripe setting.
 */
function composeFinalDunningNotice(ctx: {
  l: Lang;
  category: BillingCategory;
  base: string;
  payUrl: string;
  plan: string | null;
  consequence: string | null;
  confirm: boolean;
}): ComposedLifecycleEmail {
  const { l, category, base, payUrl, plan, consequence, confirm } = ctx;
  const { c } = l;
  const t = c.finalNotice;
  const left = retriesLeftOn('dunning_14');
  const lead = confirm ? t.leadConfirm(plan, left) : t.lead(plan, left);
  const running = c.common.stillRunningToday;
  const fix = confirm ? t.fixConfirm : t.fix;

  const body = collapse([
    lead,
    '',
    running,
    '',
    consequence ? heading(l, c.common.whenItCloses) : '',
    consequence ?? '',
    consequence ? c.common.nothingDeleted : '',
    consequence ? '' : '',
    fix,
    payUrl,
    '',
    t.stop,
    '',
    ...signOff(c, base),
  ]);

  return {
    subject: confirm ? t.subjectConfirm : t.subject,
    category,
    body,
    htmlBody: shell({
      lang: c.lang,
      title: t.title,
      html:
        p(lead) +
        p(running) +
        (consequence ? h(c.common.whenItCloses) + p(consequence) + p(c.common.nothingDeleted) : '') +
        p(t.stop),
      ctaUrl: payUrl,
      ctaLabel: confirm ? c.common.confirmPayment : c.common.updateCard,
      footerNote: supportFooterHtml(c),
    }),
  };
}

// ---------------------------------------------------------------------------
// The restart email (payment_failed_restart)
// ---------------------------------------------------------------------------

/**
 * The restart link: the checkout start route with the same plan and interval
 * and the ended subscription, which lets checkout keep the old price when it
 * still may (src/lib/billing/payment-restart.ts). Null without a plan or an
 * interval: a link to the wrong plan is worse than the pricing page.
 */
export function paymentRestartUrl(base: string, payload: LifecyclePayload): string | null {
  const interval = payload.restartInterval;
  if (!payload.planId || payload.planId === 'free') return null;
  if (interval !== 'month' && interval !== 'year') return null;
  const params = new URLSearchParams({ plan: payload.planId, interval });
  if (payload.restartFromSubscriptionId) params.set('restart', payload.restartFromSubscriptionId);
  return `${base}/api/stripe/checkout/start?${params.toString()}`;
}

/**
 * The plan ended because the card payment did not go through. Plain and
 * factual: what happened, that nothing is deleted, one link to restart the
 * same plan. No threat, no discount, no other plan.
 */
function composePaymentRestart(ctx: {
  l: Lang;
  category: BillingCategory;
  base: string;
  payload: LifecyclePayload;
  name: string | null;
  amount: string | null;
}): ComposedLifecycleEmail {
  const { l, category, base, payload, name, amount } = ctx;
  const { c } = l;
  const t = c.restart;
  const url = paymentRestartUrl(base, payload) ?? `${base}/pricing`;
  const lead = t.lead(name);
  const priceLine =
    payload.restartKeepsPrice && amount
      ? t.priceKept(amount, payload.restartInterval === 'year' ? 'year' : 'month')
      : payload.restartKeepsPrice
        ? t.priceKeptNoAmount
        : t.priceShown;

  const body = [
    lead,
    '',
    t.free,
    c.common.nothingDeleted,
    '',
    t.noAction,
    '',
    priceLine,
    url,
    '',
    ...signOff(c, base),
  ].join('\n');

  return {
    subject: t.subject(name),
    category,
    body,
    htmlBody: shell({
      lang: c.lang,
      title: t.title,
      html: p(lead) + p(t.free) + p(c.common.nothingDeleted) + p(t.noAction) + p(priceLine),
      ctaUrl: url,
      ctaLabel: t.cta(name),
      footerNote: supportFooterHtml(c),
    }),
  };
}

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

/** The plan-ending reminder (plan_ending_5d). Composed by composeBillingEmail. */
function composePlanEnding(
  payload: LifecyclePayload,
  ctx: {
    l: Lang;
    category: BillingCategory;
    base: string;
    name: string | null;
    endsOn: string;
    consequence: string | null;
  },
): ComposedLifecycleEmail {
  const { l, category, base, name, endsOn, consequence } = ctx;
  const { c } = l;
  const t = c.planEnding;
  const keepUrl = planActionUrl(base, 'keep', 'plan_ending_email');
  const pauseUrl = payload.pauseOffered ? planActionUrl(base, 'pause', 'plan_ending_email') : null;

  const lead = t.lead(name, endsOn);
  const free = consequence ?? t.backToFree;
  const allowance = payload.freeActionCapApplies ? t.allowance(FREE_ACTION_ALLOWANCE) : null;

  const factRows: Array<[string, string]> = [];
  if (name) factRows.push([c.common.plan, name]);
  factRows.push([t.endsOnLabel, endsOn]);

  const body = [
    lead,
    '',
    ...factRows.map(([label, value]) => labelled(c, label, value)),
    '',
    free,
    ...(allowance ? [allowance] : []),
    c.common.nothingDeleted,
    '',
    t.keepText,
    labelled(c, t.keepCta, keepUrl),
    '',
    ...(pauseUrl ? [t.pauseText, labelled(c, t.pauseLabel, pauseUrl), ''] : []),
    t.nothingToDo,
    '',
    ...signOff(c, base),
  ].join('\n');

  return {
    subject: t.subject(name, endsOn),
    category,
    body,
    htmlBody: shell({
      lang: c.lang,
      title: t.title(endsOn),
      html:
        p(lead) +
        facts(factRows) +
        p(free) +
        (allowance ? p(allowance) : '') +
        p(c.common.nothingDeleted) +
        p(t.keepText),
      ctaUrl: escapeHtml(keepUrl),
      ctaLabel: t.keepCta,
      // The pause link and the closing line sit under the button.
      afterCta: (pauseUrl ? pLink(t.pauseText, pauseUrl) : '') + p(t.nothingToDo),
      footerNote: supportFooterHtml(c),
    }),
  };
}

// ---------------------------------------------------------------------------
// Usage notices, 2026-11-24 versions (src/lib/email/cap-email-arm.ts)
// ---------------------------------------------------------------------------

/**
 * Straight to Stripe Checkout for Personal. The start route bounces a signed-out
 * reader through /login and back, and a link scanner creates nothing (see
 * app/api/stripe/checkout/start/route.ts). `from` and `arm` are not read by
 * the plan path of that route today; they only make the click identifiable in
 * request logs. Attribution is billing_email_sends.payload.cap_arm.
 */
export function capCheckoutUrl(
  base: string,
  interval: 'month' | 'year',
  template: UsageTemplate,
  arm: 'promote' | 'notice',
): string {
  return `${base}/api/stripe/checkout/start?plan=personal&interval=${interval}&from=${template}&arm=${arm}`;
}

/** "$86.40 a year, 20% less than monthly", from the catalogue, or null without a yearly price. */
function personalYearlyLine({ locale, currency }: Lang): { price: string; saving: number | null } | null {
  if (!PLANS.personal.yearlyPriceCents) return null;
  const yearly = planAmount('personal_year', currency);
  const monthlyYear = planAmount('personal_month', currency) * 12;
  const saving = monthlyYear > yearly ? Math.round((1 - yearly / monthlyYear) * 100) : null;
  return { price: quoteIn('personal_year', currency, locale), saving: saving && saving > 0 ? saving : null };
}

/** A sentence followed by a link with a readable label, never a raw URL. */
function pLabelLink(text: string, label: string, url: string, small = false): string {
  const size = small ? '14px' : '15px';
  const color = small ? '#475569' : '#334155';
  return `<p style="margin:0 0 14px;font-size:${size};color:${color};line-height:1.6;">${escapeHtml(text)} <a href="${escapeHtml(url)}" style="color:#2563eb;font-weight:600;text-decoration:underline;">${escapeHtml(label)}</a></p>`;
}

/** Short checklist of what Personal changes. Facts from the catalogue only. */
function personalBullets(grandfathered: boolean, c: BillingCopy): string[] {
  const inboxes = PLANS.personal.limits.maxInboxes;
  // A grandfathered Free owner already has unlimited inboxes, so "up to 3"
  // would read as a downgrade.
  const inboxLine = grandfathered || !Number.isFinite(inboxes) ? [] : [c.usage.promote.bulletInboxes(inboxes)];
  return [c.usage.promote.bulletNoCap, ...inboxLine, c.usage.promote.bulletCancel];
}

function bulletList(items: string[]): string {
  const rows = items
    .map(
      (item) => `<tr>
                  <td style="padding:0 10px 8px 0;font-size:15px;color:#16a34a;vertical-align:top;">&#10003;</td>
                  <td style="padding:0 0 8px;font-size:15px;color:#334155;line-height:1.5;">${escapeHtml(item)}</td>
                </tr>`,
    )
    .join('');
  return `<table cellpadding="0" cellspacing="0" style="margin:0 0 22px;">${rows}</table>`;
}

/**
 * The `promote` and `notice` versions of the three usage notices.
 *
 * Both keep the transactional shape: the subject is the account fact (never an
 * offer) and the numbers come first. That ordering is what keeps a CAN-SPAM
 * primary purpose transactional (16 CFR 316.3(a)(2)) for the US owners who get
 * `promote` without having ticked the consent box.
 *
 *   promote  primary button = Personal monthly, straight to Checkout; yearly
 *            and "or just wait" right under it; List-Unsubscribe plus a footer
 *            opt-out ('lifecycle'), after which the owner gets `notice`.
 *   notice   no button, no selling copy: "Your options" states both choices
 *            as facts, the paid one as a plain labelled link to Checkout.
 */
function composeCapArmEmail(
  template: UsageTemplate,
  usage: UsageFacts,
  payload: LifecyclePayload,
  base: string,
  category: BillingCategory,
  l: Lang,
): ComposedLifecycleEmail {
  const { c, locale } = l;
  const u = c.usage;
  const unsub =
    payload.capArm === 'promote' && payload.unsubscribeToken
      ? unsubscribeUrl(payload.unsubscribeToken, 'lifecycle')
      : null;
  // No working opt-out means no offer: fall back to the notice.
  const arm: 'promote' | 'notice' = unsub ? 'promote' : 'notice';

  const monthly = personalMonthlyPrice(locale, l.currency);
  const yearly = personalYearlyLine(l);
  const monthUrl = capCheckoutUrl(base, 'month', template, arm);
  const yearUrl = capCheckoutUrl(base, 'year', template, arm);
  const usageUrl = `${base}/dashboard/usage`;
  const automationsUrl = `${base}/dashboard/automations`;
  const { used, cap, resetsOn } = usage;
  const ruleName = payload.rule_name?.trim() || u.unnamedAutomation;

  // ── The account facts, identical in both arms ──────────────────────────
  let subject: string;
  let title: string;
  let lead: string;
  let factRows: Array<[string, string]>;
  let after: string; // what happens if they do nothing
  if (template === 'usage_warning_80') {
    subject = u.warning.subject(used, cap);
    title = subject;
    lead = u.warning.lead(used, cap, resetsOn);
    factRows = [
      [u.usedLabel, u.usedOf(used, cap)],
      [u.resetsOnLabel, resetsOn],
    ];
    after = u.warning.after(cap, resetsOn);
  } else if (template === 'usage_limit_reached') {
    subject = u.limit.subject(used, cap, resetsOn);
    title = subject;
    lead = u.limit.lead(cap, resetsOn);
    factRows = [
      [u.usedLabel, u.usedOf(used, cap)],
      [u.resetsOnLabel, resetsOn],
    ];
    after = u.limit.after(resetsOn);
  } else {
    subject = u.automation.subject(ruleName, resetsOn);
    title = u.automation.title(resetsOn);
    lead = u.automation.lead(ruleName, used, cap, resetsOn);
    factRows = [
      [u.automationLabel, ruleName],
      [u.usedLabel, u.usedOf(used, cap)],
      [u.resumesOnLabel, resetsOn],
    ];
    after = u.automation.after(resetsOn);
  }

  const secondary =
    template === 'automation_paused_limit'
      ? { text: u.onAutomationsPage, label: u.openAutomations, url: automationsUrl }
      : { text: u.onUsagePage, label: u.openUsage, url: usageUrl };

  const yearlyText = yearly ? u.promote.yearly(yearly.price, yearly.saving) : null;

  const footer = ['', ...signOff(c, base)];

  if (arm === 'promote') {
    const headingText = template === 'usage_warning_80' ? u.promote.headingWarning(cap) : u.promote.heading;
    const pitch =
      template === 'usage_warning_80' ? u.promote.pitchWarning(monthly, cap) : u.promote.pitch(monthly);
    const ctaLabel = u.promote.cta(monthly);
    const bullets = personalBullets(payload.grandfathered === true, c);

    const body = [
      lead,
      '',
      u.usedLine(used, cap, resetsOn),
      '',
      heading(l, headingText),
      pitch,
      ...bullets.map((b) => `- ${b}`),
      '',
      opening(c, ctaLabel),
      monthUrl,
      ...(yearlyText ? ['', yearlyText, yearUrl] : []),
      '',
      after,
      '',
      secondary.text,
      secondary.url,
      ...footer,
      '',
      `${u.promote.unsubReason} ${labelled(c, u.promote.unsubLabel, unsub!)} ${u.promote.unsubAfter}`,
    ].join('\n');

    return {
      subject,
      category,
      body,
      unsubscribeUrl: unsub!,
      promotional: true,
      htmlBody: shell({
        lang: c.lang,
        title,
        html: p(lead) + facts(factRows) + h(headingText) + p(pitch) + bulletList(bullets),
        ctaUrl: escapeHtml(monthUrl),
        ctaLabel,
        afterCta:
          (yearlyText ? pLabelLink(yearlyText, u.promote.payYearly, yearUrl, true) : '') +
          p(after) +
          pLabelLink(secondary.text, secondary.label, secondary.url, true),
        footerNote: supportFooterHtml(c),
        unsubscribe: escapeHtml(unsub!),
        unsubscribeReason: u.promote.unsubReason,
        unsubscribeLabel: u.promote.unsubLabel,
        unsubscribeAfter: u.promote.unsubAfter,
      }),
    };
  }

  // ── notice ─────────────────────────────────────────────────────────────
  const waitOption =
    template === 'usage_warning_80'
      ? u.notice.waitWarning(cap, resetsOn)
      : template === 'automation_paused_limit'
        ? u.notice.waitAutomations(resetsOn)
        : u.notice.waitActions(resetsOn);
  const paidOption = u.notice.paid(monthly);

  const body = [
    lead,
    '',
    u.usedLine(used, cap, resetsOn),
    '',
    heading(l, u.notice.heading),
    waitOption,
    paidOption,
    monthUrl,
    '',
    u.keeps,
    '',
    secondary.text,
    secondary.url,
    ...footer,
  ].join('\n');

  return {
    subject,
    category,
    body,
    htmlBody: shell({
      lang: c.lang,
      title,
      html:
        p(lead) +
        facts(factRows) +
        h(u.notice.heading) +
        p(waitOption) +
        pLabelLink(paidOption, u.notice.switchLabel, monthUrl) +
        p(u.keeps) +
        pLabelLink(secondary.text, secondary.label, secondary.url, true),
      footerNote: supportFooterHtml(c),
    }),
  };
}

/**
 * Build one lifecycle email, in the language named by `payload.locale`
 * (English when it is absent or unknown).
 *
 * Returns null when the email must not be sent at all: a marketing template
 * whose recipient has no `users.unsubscribe_token`, so no one-click opt-out
 * link can be offered (sending marketing mail without a working unsubscribe is
 * worse than not sending it), or a payload without the facts the template is
 * about (an end date, the usage numbers).
 */
export function composeBillingEmail(
  template: BillingTemplate,
  payload: LifecyclePayload,
): ComposedLifecycleEmail | null {
  const category = categoryOf(template);
  const base = appUrl();
  const billingUrl = `${base}/dashboard/settings`;
  const payUrl = payload.hostedInvoiceUrl ?? billingUrl;
  const l = lang(emailLocale(payload.locale), payload.priceCurrency ?? 'usd');
  const { c, locale } = l;

  let unsub: string | null = null;
  if (category === 'marketing') {
    // Category `lifecycle`, matching the CHECK on users.unsubscribed_categories
    // and the founder-email opt-out. Somebody who stopped one has stopped both,
    // which is what they meant.
    unsub = payload.unsubscribeToken
      ? unsubscribeUrl(payload.unsubscribeToken, 'lifecycle')
      : null;
    if (!unsub) {
      console.error(
        `[billing-email] ${template} not composed: no unsubscribe token for this recipient, so no one-click opt-out can be offered.`,
      );
      return null;
    }
  }

  const name = planName(payload.planId, locale);
  const amount = amountLabel(payload, locale);
  const decline = declineCopy(payload.declineCode, payload.currency, locale);
  const consequence = consequenceLine(payload, c);
  const endsOn = longDateIn(locale, payload.periodEnd);
  const cancelLine = `${c.common.cancelWithoutSignIn} ${base}${CANCEL_PATH}`;

  // A renewal the bank wants approved (EU SCA / 3DS) gets its own copy for the
  // first three dunning emails. The card is fine and Stripe's retries cannot
  // answer a 3DS challenge, so "update the card" and "the retry picks it up"
  // are both false here. dunning_14 is the same for every decline code.
  if (
    isConfirmPayment(payload) &&
    (template === 'dunning_1' || template === 'dunning_3' || template === 'dunning_7')
  ) {
    return composeConfirmPayment(template, {
      l,
      category,
      base,
      payUrl,
      plan: name,
      amount,
      consequence,
    });
  }

  switch (template) {
    // ─────────────────────────────────────────────────────────────────────
    // Dunning. Tone is help, not collections: the first email exists because
    // the customer's own bank notification is still on their phone, and the
    // job is to connect our name to that notification while it is, not to
    // tell them what they owe.
    // ─────────────────────────────────────────────────────────────────────
    case 'dunning_1': {
      const t = c.dunning1;
      const lead = t.lead(name, amount);
      const keepsFailing = t.keepsFailing(STRIPE_RETRY_WINDOW_DAYS);
      const lines: string[] = [lead, ''];
      const blocks: string[] = [p(lead)];

      if (decline) {
        lines.push(heading(l, c.decline.why), c.decline.bankSaid(decline.reason), decline.fix, '');
        blocks.push(h(c.decline.why), p(c.decline.bankSaid(decline.reason)), p(decline.fix));
      }

      lines.push(
        heading(l, c.common.nothingStopped),
        plain(l, 'dunning1Running', t.running),
        '',
        heading(l, t.keepsFailingHeading),
        keepsFailing,
      );
      blocks.push(h(c.common.nothingStopped), p(t.running), h(t.keepsFailingHeading), p(keepsFailing));
      if (consequence) {
        lines.push(consequence);
        blocks.push(p(consequence));
      }

      lines.push(
        '',
        heading(l, t.fixHeading),
        plain(l, 'dunning1Fix', t.fix),
        payUrl,
        '',
        plain(l, 'dunning1Stop', t.stop),
        '',
        ...signOff(c, base),
      );
      blocks.push(h(t.fixHeading), p(t.fix));

      return {
        subject: t.subject,
        category,
        body: lines.join('\n'),
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html: blocks.join('') + p(t.stop),
          ctaUrl: payUrl,
          ctaLabel: c.common.updateCard,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    case 'dunning_3': {
      const t = c.dunning3;
      const lead = t.lead(name, amount);
      const stillRunning = t.stillRunning(retriesLeftOn('dunning_3'));
      const body = collapse([
        lead,
        '',
        stillRunning,
        '',
        decline ? c.decline.bankStillSays(decline.reason) : '',
        decline ? decline.fix : '',
        decline ? '' : '',
        t.fixLine,
        payUrl,
        '',
        plain(l, 'dunning3Stop', t.stop),
        '',
        ...signOff(c, base),
      ]);

      return {
        subject: t.subject,
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html:
            p(lead) +
            p(stillRunning) +
            (decline ? p(`${c.decline.bankStillSays(decline.reason)} ${decline.fix}`) : '') +
            p(t.stop),
          ctaUrl: payUrl,
          ctaLabel: c.common.updateCard,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    case 'dunning_7': {
      const t = c.dunning7;
      const lead = t.lead(name, retriesLeftOn('dunning_7'));
      const body = collapse([
        lead,
        '',
        c.common.stillRunningToday,
        '',
        consequence ? heading(l, c.common.whenItCloses) : '',
        consequence ?? '',
        consequence ? c.common.nothingDeleted : '',
        consequence ? '' : '',
        t.fixLine,
        payUrl,
        '',
        ...signOff(c, base),
      ]);

      return {
        subject: t.subject,
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html:
            p(lead) +
            p(c.common.stillRunningToday) +
            (consequence ? h(c.common.whenItCloses) + p(consequence) + p(c.common.nothingDeleted) : ''),
          ctaUrl: payUrl,
          ctaLabel: c.common.updateCard,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    case 'dunning_14': {
      // Two moments, one template id. Scheduled, it goes out in the last week
      // of Stripe's retry window while the plan is still running (the
      // ordinary case). Brought forward by the webhook because Stripe has
      // already closed the subscription, it says so (`subscriptionClosed`).
      if (!payload.subscriptionClosed) {
        return composeFinalDunningNotice({
          l,
          category,
          base,
          payUrl,
          plan: name,
          consequence,
          confirm: isConfirmPayment(payload),
        });
      }
      const t = c.closed;
      const lead = t.lead(name);
      const body = collapse([
        lead,
        '',
        consequence ?? '',
        c.common.nothingDeleted,
        '',
        plain(l, 'closedRestartLine', t.restartLine),
        `${base}/pricing`,
        '',
        plain(l, 'closedPrice', t.price),
        '',
        ...signOff(c, base),
      ]);

      return {
        subject: t.subject,
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html: p(lead) + (consequence ? p(consequence) : '') + p(c.common.nothingDeleted) + p(t.price),
          ctaUrl: `${base}/pricing`,
          ctaLabel: t.cta,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    // ─────────────────────────────────────────────────────────────────────
    // Card expiry. Preventing the failure beats recovering it, and this is
    // the only email here that costs the customer nothing to read: there is
    // no problem yet, which is exactly why it works.
    // ─────────────────────────────────────────────────────────────────────
    case 'card_expiry_30':
    case 'card_expiry_7': {
      const t = c.cardExpiry;
      const soon = template === 'card_expiry_7';
      const card = payload.cardBrand && payload.cardLast4 ? t.cardName(payload.cardBrand, payload.cardLast4) : null;
      // "expires at the end of 09/2026" reads like a form field. The fact box
      // below keeps the numeric form, which is what somebody comparing it
      // against the card in their hand actually wants; the sentence gets the
      // month by name.
      const lead = t.lead({
        card,
        expiryMonth: payload.cardExpiry ? monthName(payload.cardExpiry, locale) : null,
        plan: name,
      });
      const nudge = soon ? t.nudgeSoon : t.nudge;

      const rows: Array<[string, string]> = [];
      if (card) rows.push([t.cardLabel, card]);
      if (payload.cardExpiry) rows.push([t.expiresLabel, payload.cardExpiry]);
      if (amount) rows.push([t.renewsAtLabel, amount]);

      const body = [lead, '', nudge, '', t.updateHere, billingUrl, '', ...signOff(c, base)].join('\n');

      return {
        subject: soon ? t.subjectSoon : t.subject,
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: soon ? t.titleSoon : t.title,
          html: p(lead) + (rows.length ? facts(rows) : '') + p(nudge),
          ctaUrl: billingUrl,
          ctaLabel: c.common.updateCard,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    // The plan ended on a failed card, and the owner is still using the
    // product. Transactional: it is about this customer's own bill and the
    // contract that just ended, with one link back to the same plan.
    case 'payment_failed_restart':
      return composePaymentRestart({ l, category, base, payload, name, amount });

    // ─────────────────────────────────────────────────────────────────────
    // Cancellation confirmed. The template keeps its NAME (`cancel_ask`): the
    // unique index, the tombstones and cancelOpenSequence all key on it.
    //
    // Order is fixed (Documents/plans/pause-downgrade-20261024.md, section 5):
    // the confirmation, the withdrawal line, the optional one-tap reason, and
    // LAST, after a divider, one neutral paragraph about pausing or a smaller
    // plan. Nothing is keyed to a reason, nothing asks "are you sure", and no
    // discount: the email confirms what the customer did.
    // ─────────────────────────────────────────────────────────────────────
    case 'cancel_ask': {
      const t = c.cancel;
      const lead = t.lead(name, endsOn);
      const parking = cancelMentionsParking(payload) ? t.parking : null;

      const withdrawalUrl = `${base}${WITHDRAWAL_PATH}`;
      const withdrawalText = cancelWithdrawalSentence(payload, Date.now(), c);

      const reasonLinks = cancelReasonLinks(base, payload, c);
      const reasonLead = reasonLinks ? t.reasonLead : t.reasonLeadReply;

      const offer = cancelRetentionOffer(base, payload, l);
      // "Keep my plan", right under the facts, only with PLAN_ENDING_REMINDER_ENABLED
      // on. The confirmation, withdrawal line and reasons are unchanged.
      const keep = planEndingLinksOn()
        ? { text: t.keep(endsOn), url: planActionUrl(base, 'keep', 'cancel_email') }
        : null;

      const body = [
        lead,
        ...(parking ? [parking] : []),
        c.common.nothingDeleted,
        '',
        ...(keep ? [keep.text, keep.url, ''] : []),
        ...(withdrawalText ? [labelled(c, withdrawalText, withdrawalUrl), ''] : []),
        reasonLead,
        ...(reasonLinks
          ? [...reasonLinks.map(({ label, url }) => labelled(c, label, url)), t.replyLine]
          : []),
        '',
        ...(offer ? ['----------', '', offer.text, offer.url, ''] : []),
        c.support.cancelFooter,
        '',
        'MCPEmails',
        base,
        '',
        POSTAL_ADDRESS_LINE,
      ].join('\n');

      const reasonHtml = reasonLinks
        ? h(reasonLead) +
          `<ul style="margin:0 0 12px;padding:0 0 0 20px;font-size:15px;color:#334155;line-height:1.9;">${reasonLinks
            .map(
              ({ label, url }) =>
                `<li><a href="${escapeHtml(url)}" style="color:#3b82f6;">${escapeHtml(label)}</a></li>`,
            )
            .join('')}</ul>` +
          p(t.replyLine)
        : p(reasonLead);

      return {
        subject: t.subject,
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html:
            p(lead) +
            (parking ? p(parking) : '') +
            p(c.common.nothingDeleted) +
            (keep ? pLink(keep.text, keep.url) : '') +
            (withdrawalText ? pLink(`${withdrawalText}${c.common.fullStop}`, withdrawalUrl) : '') +
            reasonHtml +
            (offer
              ? '<hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0;"/>' + pLink(offer.text, offer.url)
              : ''),
          footerNote: escapeHtml(c.support.cancelFooter),
        }),
      };
    }

    // ─────────────────────────────────────────────────────────────────────
    // Pause. Both transactional: they are about money on a contract that is
    // still running. The receipt says what stays active and when billing
    // comes back; the reminder 3 days before says it again, with the cancel
    // route, so nobody is charged by surprise after a quiet few months.
    // ─────────────────────────────────────────────────────────────────────
    case 'pause_started': {
      const t = c.pauseStarted;
      const startsOn = longDateIn(locale, payload.pauseStartsAt);
      const resumesOn = longDateIn(locale, payload.billingResumesAt);
      const lead = t.lead(name);
      const replaced = payload.replacedCancel ? t.replaced : null;
      const untilStart = t.untilStart(startsOn);
      const whileLines = [
        payload.grandfathered ? null : t.whileInbox,
        t.whileAllowance(FREE_ACTION_ALLOWANCE),
        t.whileScheduled,
        t.whileKeys,
      ].filter((line): line is string => line !== null);
      const resumes = t.resumes(resumesOn, amount);

      const factRows: Array<[string, string]> = [];
      if (name) factRows.push([c.common.plan, name]);
      if (startsOn) factRows.push([t.pauseStartsLabel, startsOn]);
      if (resumesOn) factRows.push([c.common.billingResumes, resumesOn]);
      if (amount) factRows.push([t.thenBilledLabel, amount]);

      const body = [
        lead,
        '',
        ...factRows.map(([label, value]) => labelled(c, label, value)),
        '',
        ...(replaced ? [replaced, ''] : []),
        untilStart,
        '',
        opening(c, t.whileHeading),
        ...whileLines.map((line) => `- ${line}`),
        '',
        resumes,
        '',
        `${t.options} ${billingUrl}`,
        cancelLine,
        '',
        ...signOff(c, base),
      ].join('\n');

      return {
        subject: t.subject(startsOn),
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html:
            p(lead) +
            (factRows.length > 0 ? facts(factRows) : '') +
            (replaced ? p(replaced) : '') +
            p(untilStart) +
            h(t.whileHeading) +
            whileLines.map((line) => p(line)).join('') +
            p(resumes) +
            pLink(t.options, billingUrl) +
            pLink(c.common.cancelWithoutSignIn, `${base}${CANCEL_PATH}`),
          ctaUrl: billingUrl,
          ctaLabel: c.common.openBilling,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    case 'annual_renewal_30': {
      const t = c.annualRenewal;
      const renewsOn = longDateIn(locale, payload.periodEnd);
      // Without a date and an amount this email has nothing true to say.
      if (!renewsOn || !amount) return null;
      // Opens the billing page's quote for the same plan, billed monthly
      // (BillingSection reads ?switch_interval=month). No plan id in the URL.
      const monthlyUrl = `${billingUrl}?switch_interval=month`;
      const lead = t.lead(name, renewsOn, amount);
      const cancelText = t.cancelText(renewsOn);
      const monthlyText = t.monthlyText(renewsOn);

      const factRows: Array<[string, string]> = [];
      if (name) factRows.push([c.common.plan, t.planBilledYearly(name)]);
      factRows.push([t.renewsOnLabel, renewsOn]);
      factRows.push([c.common.amount, amount]);

      const body = [
        lead,
        '',
        t.nothing,
        '',
        `${cancelText} ${billingUrl}`,
        `${monthlyText} ${monthlyUrl}`,
        cancelLine,
        '',
        ...signOff(c, base),
      ].join('\n');

      return {
        subject: t.subject(name, renewsOn),
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html:
            p(lead) +
            facts(factRows) +
            p(t.nothing) +
            pLink(cancelText, billingUrl) +
            pLink(monthlyText, monthlyUrl) +
            pLink(c.common.cancelWithoutSignIn, `${base}${CANCEL_PATH}`),
          ctaUrl: billingUrl,
          ctaLabel: c.common.openBilling,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    case 'pause_ending_3': {
      const t = c.pauseEnding;
      const resumesOn = longDateIn(locale, payload.billingResumesAt);
      const lead = t.lead(name, resumesOn, amount);

      const factRows: Array<[string, string]> = [];
      if (name) factRows.push([c.common.plan, name]);
      if (resumesOn) factRows.push([c.common.billingResumes, resumesOn]);
      if (amount) factRows.push([c.common.amount, amount]);

      const body = [
        lead,
        '',
        t.nothing,
        '',
        `${t.options} ${billingUrl}`,
        cancelLine,
        '',
        ...signOff(c, base),
      ].join('\n');

      return {
        subject: t.subject(resumesOn),
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html:
            p(lead) +
            (factRows.length > 0 ? facts(factRows) : '') +
            p(t.nothing) +
            pLink(t.options, billingUrl) +
            pLink(c.common.cancelWithoutSignIn, `${base}${CANCEL_PATH}`),
          ctaUrl: billingUrl,
          ctaLabel: c.common.openBilling,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    // ─────────────────────────────────────────────────────────────────────
    // Plan ending in 4 to 6 days. Transactional: it is about the end of the
    // customer's own subscription, on a date they chose. Facts first (plan,
    // date, what Free means, nothing deleted), then two links to the billing
    // page. No discount, no price, no "are you sure": the last line says that
    // doing nothing is a fine answer.
    // ─────────────────────────────────────────────────────────────────────
    case 'plan_ending_5d': {
      if (!endsOn) {
        console.error(`[billing-email] ${template} not composed: no end date in the payload.`);
        return null;
      }
      return composePlanEnding(payload, { l, category, base, name, endsOn, consequence });
    }

    // ─────────────────────────────────────────────────────────────────────
    // Win-back. Marketing-adjacent, so: unsubscribe link, suppression check,
    // and a hard stop after two. The day-30 email says out loud that it is
    // the last one, because that promise is the only reason the day-14 one
    // is not an imposition.
    // ─────────────────────────────────────────────────────────────────────
    case 'winback_14': {
      const t = c.winback14;
      const lead = t.lead(name);
      const body = [
        lead,
        '',
        plain(l, 'winback14StillThere', t.stillThere),
        `${base}/pricing`,
        '',
        plain(l, 'winback14TellMe', t.tellMe),
        '',
        labelled(c, c.unsubscribe.label, unsub ?? ''),
        c.unsubscribe.separate,
        '',
        'MCPEmails',
        base,
        '',
        POSTAL_ADDRESS_LINE,
      ].join('\n');

      return {
        subject: t.subject,
        category,
        unsubscribeUrl: unsub ?? undefined,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html: p(lead) + p(t.stillThere) + p(t.tellMe),
          ctaUrl: `${base}/pricing`,
          ctaLabel: t.cta,
          footerNote: supportFooterHtml(c),
          unsubscribe: unsub,
          unsubscribeReason: c.unsubscribe.reason,
          unsubscribeLabel: c.unsubscribe.label,
          unsubscribeAfter: c.unsubscribe.after,
        }),
      };
    }

    case 'winback_30': {
      const t = c.winback30;
      const body = [
        t.lead,
        '',
        plain(l, 'winback30Stays', t.stays),
        '',
        plain(l, 'winback30Back', t.back),
        `${base}/pricing`,
        '',
        labelled(c, c.unsubscribe.label, unsub ?? ''),
        c.unsubscribe.separate,
        '',
        'MCPEmails',
        base,
        '',
        POSTAL_ADDRESS_LINE,
      ].join('\n');

      return {
        subject: t.subject,
        category,
        unsubscribeUrl: unsub ?? undefined,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title,
          html: p(t.lead) + p(t.stays) + p(t.back),
          ctaUrl: `${base}/pricing`,
          ctaLabel: t.cta,
          footerNote: supportFooterHtml(c),
          unsubscribe: unsub,
          unsubscribeReason: c.unsubscribe.reason,
          unsubscribeLabel: c.unsubscribe.label,
          unsubscribeAfter: c.unsubscribe.after,
        }),
      };
    }

    // ─────────────────────────────────────────────────────────────────────
    // 3-month Personal pass. Two service notices per pass, nothing after:
    // the date, what Free means, what stays, and the same three options.
    // No countdown, no urgency, no discount, never the word trial.
    // ─────────────────────────────────────────────────────────────────────
    case 'pass_ending_7d':
    case 'pass_ended': {
      if (!endsOn) {
        console.error(`[billing-email] ${template} not composed: no end date in the payload.`);
        return null;
      }
      const t = c.pass;
      const ending = template === 'pass_ending_7d';
      // What Free means after a pass, from the catalogue.
      const free = { actions: FREE_ACTION_ALLOWANCE, inboxes: PLANS.free.limits.maxInboxes };
      const lead = ending ? t.leadEnding(endsOn, free) : t.leadEnded(endsOn, free);
      const ask = ending ? t.askEnding : t.askEnded;
      // The first charge lands on the pass end only while the pass still runs.
      const options = passOptions(base, ending ? endsOn : null, l, payload.chinaWallets);
      const wallets = walletsSentence(payload.chinaWallets, l.locale);
      const body = [
        lead,
        '',
        ask,
        '',
        ...options.flatMap((option) => [opening(c, option.label), option.url, '']),
        ...(wallets ? [wallets, ''] : []),
        ...signOff(c, base),
      ].join('\n');

      return {
        subject: ending ? t.subjectEnding(endsOn) : t.subjectEnded,
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: ending ? t.titleEnding(endsOn) : t.titleEnded,
          html:
            p(lead) +
            p(ask) +
            options.slice(1).map((option) => pLink(opening(c, option.label), option.url)).join('') +
            (wallets ? p(wallets) : ''),
          ctaUrl: options[0].url,
          ctaLabel: options[0].label,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    // ─────────────────────────────────────────────────────────────────────
    // Automations that switched themselves off. What stopped, why, and what
    // to do. No offer of any kind.
    // ─────────────────────────────────────────────────────────────────────
    case 'automation_switched_off': {
      const count = payload.rule_count ?? 0;
      const names = (payload.rule_names ?? []).map((n) => n.trim() || c.usage.unnamedAutomation);
      if (count < 1 || names.length === 0) {
        console.error(`[billing-email] ${template} not composed: no rules in the payload.`);
        return null;
      }
      const t = c.automationOff;
      const automationsUrl = `${base}/dashboard/automations`;
      const lead = t.lead(count, names[0]);
      const listed = count > 1 ? [...names, ...(count > names.length ? [t.more(count - names.length)] : [])] : [];
      const known = (payload.causes ?? []).filter((cause) => Object.prototype.hasOwnProperty.call(t.causes, cause));
      const causes = (known.length ? known : (['unknown'] as const)).map((cause) => t.causes[cause]);
      const restart = t.restart(count);
      const body = [
        lead,
        ...(listed.length ? ['', ...listed.map((name) => `- ${name}`)] : []),
        '',
        heading(l, t.whyHeading),
        ...causes,
        '',
        restart,
        automationsUrl,
        '',
        ...signOff(c, base),
      ].join('\n');

      return {
        subject: t.subject(count, names[0]),
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title(count),
          html:
            p(lead) +
            (listed.length
              ? `<ul style="margin:0 0 20px;padding-left:20px;font-size:15px;color:#334155;line-height:1.6;">${listed.map((name) => `<li>${escapeHtml(name)}</li>`).join('')}</ul>`
              : '') +
            h(t.whyHeading) +
            causes.map((cause) => p(cause)).join('') +
            p(restart),
          ctaUrl: automationsUrl,
          ctaLabel: t.cta,
          footerNote: supportFooterHtml(c),
        }),
      };
    }

    // ─────────────────────────────────────────────────────────────────────
    // Free allowance notices. Numbers first, declarative, no imperatives and
    // no exclamation marks: the reader is being told the state of their own
    // account, not sold to. The upgrade line is one sentence at the end and
    // is the same sentence in all three, so nobody reads two different
    // prices for the same thing.
    // ─────────────────────────────────────────────────────────────────────
    case 'usage_warning_80':
    case 'usage_limit_reached':
    case 'automation_paused_limit': {
      const usage = usageFacts(payload, locale);
      if (!usage) {
        console.error(
          `[billing-email] ${template} not composed: payload is missing used, cap or period_end, so there are no numbers to print.`,
        );
        return null;
      }
      // The 2026-11-24 versions (cap-email-arm.ts). Absent or 'control' falls
      // through to the original copy below, unchanged (kill switch).
      if (payload.capArm === 'promote' || payload.capArm === 'notice') {
        return composeCapArmEmail(template, usage, payload, base, category, l);
      }

      const u = c.usage;
      const { used, cap, resetsOn } = usage;
      const usageUrl = `${base}/dashboard/usage`;
      const automationsUrl = `${base}/dashboard/automations`;
      const upgradeUrl = usageUpgradeUrl(base);
      const upgradeLine = u.upgradeLine(personalMonthlyPrice(locale, l.currency));
      const usedRows: Array<[string, string]> = [
        [u.usedLabel, u.usedOf(used, cap)],
        [u.resetsOnLabel, resetsOn],
      ];

      if (template === 'usage_warning_80') {
        const t = u.warning;
        const subject = t.subject(used, cap);
        const lead = t.leadControl(used, cap, resetsOn);
        const stops = t.stops(cap, resetsOn);
        const body = [
          lead,
          '',
          heading(l, t.whatStops(cap)),
          stops,
          '',
          heading(l, t.whatDoesNot),
          u.keeps,
          '',
          t.currentCount,
          usageUrl,
          '',
          upgradeLine,
          upgradeUrl,
          '',
          ...signOff(c, base),
        ].join('\n');

        return {
          subject,
          category,
          body,
          htmlBody: shell({
            lang: c.lang,
            title: subject,
            html:
              p(lead) +
              facts(usedRows) +
              h(t.whatStops(cap)) +
              p(stops) +
              h(t.whatDoesNot) +
              p(u.keeps) +
              pLink(t.currentCount, usageUrl) +
              pLink(upgradeLine, upgradeUrl),
            ctaUrl: usageUrl,
            ctaLabel: t.ctaControl,
            footerNote: supportFooterHtml(c),
          }),
        };
      }

      if (template === 'usage_limit_reached') {
        const t = u.limit;
        const subject = t.subject(used, cap, resetsOn);
        const lead = t.leadControl(used, cap, resetsOn);
        const automations = t.automationsControl(resetsOn);
        const body = [
          lead,
          '',
          automations,
          u.keeps,
          '',
          u.onUsagePage,
          usageUrl,
          '',
          upgradeLine,
          upgradeUrl,
          '',
          ...signOff(c, base),
        ].join('\n');

        return {
          subject,
          category,
          body,
          htmlBody: shell({
            lang: c.lang,
            title: subject,
            html:
              p(lead) +
              facts(usedRows) +
              p(automations) +
              p(u.keeps) +
              pLink(u.onUsagePage, usageUrl) +
              pLink(upgradeLine, upgradeUrl),
            ctaUrl: usageUrl,
            ctaLabel: t.ctaControl,
            footerNote: supportFooterHtml(c),
          }),
        };
      }

      // automation_paused_limit
      const t = u.automation;
      const ruleName = payload.rule_name?.trim() || u.unnamedAutomation;
      const lead = t.lead(ruleName, used, cap, resetsOn);
      const body = [
        lead,
        '',
        t.keepsControl,
        '',
        u.onAutomationsPage,
        automationsUrl,
        '',
        upgradeLine,
        upgradeUrl,
        '',
        ...signOff(c, base),
      ].join('\n');

      return {
        subject: t.subject(ruleName, resetsOn),
        category,
        body,
        htmlBody: shell({
          lang: c.lang,
          title: t.title(resetsOn),
          html:
            p(lead) +
            facts([
              [u.automationLabel, ruleName],
              [u.usedLabel, u.usedOf(used, cap)],
              [u.resumesOnLabel, resetsOn],
            ]) +
            p(t.keepsControl) +
            pLink(u.onAutomationsPage, automationsUrl) +
            pLink(upgradeLine, upgradeUrl),
          ctaUrl: automationsUrl,
          ctaLabel: t.ctaControl,
          footerNote: supportFooterHtml(c),
        }),
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  return key ? createResend(key) : null;
}

/** Keep anything unexpected out of the logs verbatim; short safe strings only. */
function safeCode(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9_.:\- ]{1,120}$/i.test(value)
    ? value
    : 'unexpected_response';
}

export interface SendBillingEmailInput {
  to: string;
  template: BillingTemplate;
  /**
   * Invoice id, subscription id or card key on the Stripe-keyed rows; the
   * period start (usage_*) or the rule id (automation_paused_limit) on the
   * workspace-keyed ones. Part of the Resend idempotency key for Stripe rows.
   */
  scopeKey: string;
  /**
   * Set on the workspace-keyed usage rows, where `stripe_customer_id` is NULL.
   * With `periodStart` and the template it forms the idempotency key, matching
   * the database's UNIQUE (workspace_id, template, period_start).
   */
  workspaceId?: string | null;
  periodStart?: string | null;
  payload: LifecyclePayload;
}

export type SendBillingEmailResult =
  | { ok: true; resendId: string | null }
  | { ok: false; reason: string };

/**
 * The minimum of a `billing_email_sends` row the dispatcher hands to the
 * sender. Declared here, next to the key derivation, so the route's QueueRow
 * and this module cannot disagree about which columns matter.
 */
export interface LifecycleQueueRowInput {
  stripe_customer_id: string | null;
  workspace_id?: string | null;
  period_start?: string | null;
  recipient: string;
  template: BillingTemplate;
  scope_key: string;
  payload: LifecyclePayload | null;
}

/** A claimed queue row to the sender's input. Pure; no resolution happens here. */
export function sendInputForQueueRow(row: LifecycleQueueRowInput): SendBillingEmailInput {
  return {
    to: row.recipient,
    template: row.template,
    scopeKey: row.scope_key,
    workspaceId: row.workspace_id ?? null,
    periodStart: row.period_start ?? null,
    payload: payloadForQueueRow(row),
  };
}

/**
 * The payload a queued row composes from. For `cancel_ask` it adds the
 * cancellation's identity, which the queue writer already put in the row
 * (queueCancellationSequence: scope_key `${subscriptionId}:${periodEndSeconds}`
 * or just the subscription id), so the signed reason links can be made without
 * storing anything new. Values already in the payload win. Pure.
 */
export function payloadForQueueRow(row: LifecycleQueueRowInput): LifecyclePayload {
  const payload = row.payload ?? {};
  if (row.template !== 'cancel_ask') return payload;
  const match = /^(sub_[A-Za-z0-9]+)(?::(\d+))?$/.exec(row.scope_key);
  if (!match) return payload;
  return {
    ...payload,
    subscriptionId: payload.subscriptionId ?? match[1],
    stripeCustomerId: payload.stripeCustomerId ?? row.stripe_customer_id,
    periodEndSeconds: payload.periodEndSeconds ?? (match[2] ? Number(match[2]) : null),
  };
}

/**
 * The Resend Idempotency-Key. Keyed on what the email is ABOUT, matching the
 * database's uniqueness, so a dispatcher retry after a lost response delivers
 * one email, not two.
 *
 *   Stripe-keyed rows      `${template}-${scope_key}`
 *                          (UNIQUE (stripe_customer_id, template, scope_key);
 *                          scope_key is already unique per customer).
 *   Workspace-keyed rows   `${template}-${workspace_id}-${period_start}`
 *                          (UNIQUE (workspace_id, template, period_start)).
 *
 * `period_start` is normalised to a UTC ISO string because Postgres serialises
 * a timestamptz as "+00:00" and JavaScript as "Z"; the key must not depend on
 * which side last touched the value. Resend caps the key at 256 characters.
 */
export function lifecycleIdempotencyKey(
  input: Pick<SendBillingEmailInput, 'template' | 'scopeKey' | 'workspaceId' | 'periodStart'>,
): string {
  const key =
    input.workspaceId && isUsageTemplate(input.template)
      ? `${input.template}-${input.workspaceId}-${normaliseIso(input.periodStart) ?? input.scopeKey}`
      : `${input.template}-${input.scopeKey}`;
  return key.slice(0, 256);
}

function normaliseIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toISOString();
}

/**
 * Send one lifecycle email. NEVER THROWS.
 *
 * Unlike sendPurchaseConfirmationEmail this one RETURNS its outcome, because
 * the caller is a dispatcher holding a claimed queue row and it has to record
 * whether the row is sent or should be retried. It still cannot throw: a
 * failure comes back as {ok:false}, never as a rejection, so a Resend outage
 * can never take down the dispatcher or, through it, the webhook.
 *
 * ONE ATTEMPT, as in purchase-confirmation.ts. Retrying inside this function
 * after a lost response is how a customer gets two copies of "your payment
 * failed". Retrying is the queue's job, on the next tick, under the same
 * Idempotency-Key, which Resend collapses.
 */
export async function sendBillingLifecycleEmail(
  input: SendBillingEmailInput,
): Promise<SendBillingEmailResult> {
  try {
    const resend = getResend();
    if (!resend) {
      console.error('[billing-email] no RESEND_API_KEY configured; skipping send');
      return { ok: false, reason: 'no_api_key' };
    }

    const to = input.to?.trim() ?? '';
    if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
      return { ok: false, reason: 'unusable_recipient' };
    }

    const composed = composeBillingEmail(input.template, input.payload);
    if (!composed) return { ok: false, reason: 'not_composable' };

    const category = categoryOf(input.template);
    // lifecycleFrom() is the shared founder/lifecycle sender, deliberately a
    // different address from the transactional one: a spam complaint on a
    // win-back must not be able to take a payment-failure notice down with it.
    const from =
      category === 'marketing'
        ? lifecycleFrom()
        : process.env.BILLING_EMAIL_FROM ?? DEFAULT_BILLING_FROM;

    // Win-backs go out from the founder sender, so a reply goes back to the
    // founder (lifecycleReplyTo), never to support@. Transactional mail keeps
    // support@. The cancellation question is the one transactional email whose
    // entire purpose is the reply, so it can be pointed elsewhere.
    const replyTo =
      category === 'marketing'
        ? lifecycleReplyTo()
        : input.template === 'cancel_ask'
          ? process.env.CANCEL_REPLY_TO ?? SUPPORT_ADDRESS
          : SUPPORT_ADDRESS;

    // List-Unsubscribe on MARKETING ONLY. Putting it on a payment-failure
    // notice would advertise an opt-out from a message the customer is not
    // permitted to opt out of, and some clients surface it as a one-tap button.
    const headers: Record<string, string> = {};
    if ((category === 'marketing' || composed.promotional) && composed.unsubscribeUrl) {
      headers['List-Unsubscribe'] = `<${composed.unsubscribeUrl}>`;
      headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }

    const { data, error } = await resend.emails.send(
      {
        from,
        to,
        replyTo,
        subject: composed.subject,
        html: composed.htmlBody,
        text: composed.body,
        ...(Object.keys(headers).length ? { headers } : {}),
      },
      // Keyed on what the email is ABOUT, matching the database's uniqueness
      // for whichever way the row is keyed. See lifecycleIdempotencyKey.
      { idempotencyKey: lifecycleIdempotencyKey(input) },
    );

    if (error) {
      console.error(
        `[billing-email] ${input.template} FAILED (scope ${input.scopeKey}): ${safeCode(error.message)}`,
      );
      return { ok: false, reason: safeCode(error.message) };
    }

    console.log(`[billing-email] ${input.template} sent (scope ${input.scopeKey})`);
    return { ok: true, resendId: data?.id ?? null };
  } catch (err) {
    console.error('[billing-email] unexpected failure, swallowed:', {
      template: input.template,
      error: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, reason: 'unexpected_error' };
  }
}
