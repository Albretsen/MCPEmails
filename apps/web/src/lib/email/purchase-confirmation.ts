/**
 * Purchase confirmation email.
 *
 * Sent once, on the initial purchase only, when a customer completes Stripe
 * Checkout for a paid plan. Stripe does not fill this gap: it sends no receipt
 * at all for a $0 invoice (a 100%-off comp or a fully discounted first period),
 * and even when it does send one, a Stripe receipt is a finance document, not a
 * welcome that tells the customer what they can now do.
 *
 * HOW IT SENDS: Resend, the same provider and the same verified
 * @mcpemails.com domain that already carries the workspace invite email (see
 * send-invite.ts). Nothing new has to be configured for this to work.
 *
 * WHY NOT OUR OWN MCP ENDPOINT. An earlier version of this file dogfooded the
 * product by sending through https://mcpemails.com/api/mcp. Two things killed
 * that. First, it needed a `send:email` API key that has never existed in
 * production, so in practice it sent nothing at all. Second, the brand address
 * hello@mcpemails.com sits on Migadu, which has a measured ~5.6% intermittent
 * raw-SMTP failure rate (documented in
 * supabase/functions/synthetic-monitor/index.ts, and the reason that monitor
 * deliberately alerts from a Gmail-connected inbox instead). Roughly 1 paying
 * customer in 300 silently receiving no confirmation is not an acceptable
 * transactional path. Resend keeps the brand From address without the Migadu
 * SMTP hop.
 *
 * ONE ATTEMPT, DELIBERATELY. The old two-attempt loop existed to paper over
 * Migadu's SMTP flakiness. Resend is an HTTPS API call, so that reason is gone,
 * and a blind retry after a lost response is how a paying customer gets two
 * confirmations. Duplicate suppression is therefore Stripe-side: the
 * `stripe_webhook_events` ledger rejects a redelivered event id, and this send
 * is the last thing the webhook handler does, so a redelivery never reaches it
 * (see the idempotency note in app/api/stripe/webhook/route.ts). As a second
 * layer that costs nothing, the send also carries a Resend `Idempotency-Key`
 * derived from the Checkout session id. A missed confirmation is recoverable; a
 * duplicate charge-confirmation is not.
 *
 * ENVIRONMENT (all read at call time, never at module load):
 *   RESEND_API_KEY             Resend API key. Already set in Vercel Production
 *                              and Preview. Missing key = no send, logged,
 *                              never thrown.
 *   PURCHASE_EMAIL_FROM        OPTIONAL override for the sender.
 *                              Default: MCPEmails <hello@mcpemails.com>.
 *                              Deliberately NOT RESEND_FROM_EMAIL, which is
 *                              the invite sender (invites@mcpemails.com) and
 *                              is wrong on a purchase confirmation.
 *   NEXT_PUBLIC_APP_URL        Base URL for the dashboard links.
 *
 * LOCALE. en, nb, de, pt, ja, es, fr, it and ko (zh reads English); the sentences live
 * in purchase-confirmation-copy.ts. The customer's chosen interface language is
 * persisted to localStorage by AppLocaleProvider and never reaches the server,
 * and a Stripe webhook has no request context to read it from. So the language
 * is the one server-side signal there is: `workspaces.acquisition_locale`, the
 * locale of the page the buyer signed up from, read through the buyer's user
 * id at send time (src/lib/email/email-locale.ts). It is nullable; a missing
 * or unreadable value sends the English email, byte for byte what this file
 * sent before it was translated.
 *
 * NEVER MENTION the monthly tool-call ceiling. It is a silent abuse ceiling,
 * not a pricing lever, and it must not appear in customer-facing copy.
 */

import type { Resend } from 'resend';
import { createResend } from '@/lib/email/resend';

import {
  BUSINESS_EXTRA_INBOX_MONTHLY_CENTS,
  BUSINESS_INCLUDED_INBOXES,
  BUSINESS_MIN_SEATS,
  BUSINESS_PRIVATE_INBOXES_PER_PERSON,
  PLANS,
  planDisplayName,
  type BillingInterval,
  type PlanId,
} from '@/lib/stripe/plans';
import { WITHDRAWAL_PATH } from '@/lib/email/legal';
import { formatPriceCents } from '@/lib/stripe/annual-offer';
import { euroizeAmounts } from '@/lib/stripe/eur-prices';
import { QUALIFY_DAYS } from '@/lib/referrals/constants';
import {
  INTL_TAG,
  amountIn,
  emailLocale,
  minorUnitDivisor,
  priceIn,
  upperIn,
  type EmailLocale,
} from '@/lib/email/email-locale';
import { purchaseCopy, type PurchaseCopy } from '@/lib/email/purchase-confirmation-copy';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

// Replies and "write to" links go to the support mailbox; the sender stays hello@.
const SUPPORT_ADDRESS = 'support@mcpemails.com';
const DEFAULT_FROM = `MCPEmails <hello@mcpemails.com>`;
const DEFAULT_APP_URL = 'https://mcpemails.com';

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? DEFAULT_APP_URL).replace(/\/+$/, '');
}

// ---------------------------------------------------------------------------
// Composition (pure, and unit-testable without sending anything)
// ---------------------------------------------------------------------------

export interface PurchaseConfirmationInput {
  /** Paid plan the customer actually bought. `free` is not a purchase. */
  planId: Exclude<PlanId, 'free'>;
  /** Billing interval, resolved from the Stripe price where possible. */
  interval: BillingInterval;
  /** What Stripe actually charged, in minor units. Null falls back to the catalogue. */
  amountTotalCents: number | null;
  /** ISO currency from the Stripe session. Null defaults to USD. */
  currency: string | null;
  /**
   * What the customer was actually charged when Stripe Adaptive Pricing showed
   * them the price in their local currency (`session.presentment_details`).
   * `amountTotalCents`/`currency` stay in our USD integration currency either
   * way; this is only shown when its currency differs from that one.
   */
  presentment?: { amountCents: number; currency: string } | null;
  /**
   * The Checkout session's `payment_status`. 'unpaid' means a delayed method
   * (SEPA Direct Debit) is still processing: the plan is already granted, but
   * no money has arrived, so the email must not say it has. Anything else,
   * including absent, keeps the paid wording.
   */
  paymentStatus?: string | null;
  /**
   * Business billed per person (the base price is a seat price, sold only
   * while `business_seat_pricing` is on). The email then describes what a
   * per-person subscription includes instead of the flat plan's list, which
   * promises members "at no extra cost". Absent or false: unchanged.
   */
  perPerson?: boolean;
  /**
   * The buyer's referral link (src/lib/referrals/link.ts), or null/absent when
   * the program is off for them. When present the email carries one short
   * "give a month, get a month" line with it; nothing else changes.
   */
  referralLink?: string | null;
  /**
   * The language to compose in (src/lib/email/email-locale.ts). Absent
   * composes English. The sender looks it up from `userId` when it is not
   * given.
   */
  locale?: EmailLocale;
}

/**
 * The referral line, in the program's own terms (Terms 5.11, the Invite
 * page): both sides get a free month once the friend's first payment is
 * QUALIFY_DAYS old. Only an https /r/<CODE> link is used.
 */
function referralLine(link: string | null | undefined, c: PurchaseCopy): { text: string; url: string } | null {
  if (!link || !/^https:\/\/[^\s"<>]+\/r\/[A-Z0-9]+$/.test(link)) return null;
  return { text: c.referral(QUALIFY_DAYS), url: link };
}

/**
 * What per-person Business includes, in the email's own words. Only what the
 * code does: private mailboxes per person (inboxes.visibility), company-wide
 * mailboxes with the add-on past the included ten, can read / can send per
 * company mailbox, admin approval of held sends, recipient rules, the audit
 * log and its export.
 */
export const BUSINESS_SEAT_EMAIL_FEATURES: readonly string[] = [
  'Everything in Pro',
  `Private mailboxes for each person, up to ${BUSINESS_PRIVATE_INBOXES_PER_PERSON} each`,
  'Choose who can read or send from each company mailbox',
  'Admins approve held sends',
  'Recipient rules for outgoing mail',
  'Audit log with CSV export',
  'Several workspaces on one subscription',
  'Webhooks for new mail',
];

export interface ComposedEmail {
  subject: string;
  body: string;
  htmlBody: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Format minor units as a currency string, e.g. 500 + 'usd' -> "$5.00". */
export function formatAmount(amountCents: number, currency: string): string {
  const code = (currency || 'usd').toUpperCase();
  const major = amountCents / minorUnitDivisor(code);
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).format(major);
  } catch {
    // Unknown currency code: never fail composition over formatting.
    return `${major.toFixed(2)} ${code}`;
  }
}

/** The same amount in the email's language. English is formatAmount, unchanged. */
function formatAmountIn(locale: EmailLocale, amountCents: number, currency: string): string {
  return locale === 'en' ? formatAmount(amountCents, currency) : amountIn(locale, amountCents, currency);
}

/**
 * The local-currency charge, when there was one.
 *
 * With Adaptive Pricing a buyer in, say, Germany sees and pays the converted
 * amount, while the session (and this email's Price line) stays in USD. Without
 * this row the email would state a figure that matches nothing on their card
 * statement. Renewals are converted again on each billing date, so the note
 * says that instead of promising today's local figure forever.
 */
function localCharge(
  input: PurchaseConfirmationInput,
  locale: EmailLocale,
  c: PurchaseCopy,
): { amount: string; note: string } | null {
  const p = input.presentment;
  if (!p || !p.currency || !Number.isFinite(p.amountCents)) return null;
  const base = (input.currency || 'usd').toLowerCase();
  if (p.currency.toLowerCase() === base) return null;
  return {
    amount: formatAmountIn(locale, p.amountCents, p.currency),
    note: c.localNote(p.currency.toUpperCase(), base.toUpperCase()),
  };
}

/**
 * The one line that explains the value metric in the customer's own terms.
 * Inboxes are what they are paying for, so the jump from Free is stated
 * explicitly rather than left for them to work out.
 */
function inboxHeadline(
  planId: Exclude<PlanId, 'free'>,
  currency: string | null,
  perPerson: boolean,
  locale: EmailLocale,
  c: PurchaseCopy,
): string {
  const max = PLANS[planId].limits.maxInboxes;
  const free = PLANS.free.limits.maxInboxes;
  // In the currency they bought in: EUR 3 next to a EUR 39 plan, not $3.
  const extraPrice =
    locale === 'en'
      ? formatPriceCents(BUSINESS_EXTRA_INBOX_MONTHLY_CENTS, 'en-US', currency ?? 'usd')
      : priceIn(locale, BUSINESS_EXTRA_INBOX_MONTHLY_CENTS, currency ?? 'usd');
  if (planId === 'pro' && perPerson) {
    return c.headline.seat(BUSINESS_MIN_SEATS, BUSINESS_INCLUDED_INBOXES, extraPrice);
  }
  // Business is uncapped because it bills past the included mailboxes, not
  // because they are free. "Unlimited" here would contradict the invoice.
  if (planId === 'pro') return c.headline.business(BUSINESS_INCLUDED_INBOXES, free, extraPrice);
  return c.headline.standard(Number.isFinite(max) ? max : null, free);
}

/**
 * The feature list in the email's language. plans.ts writes the lines in
 * English; purchase-confirmation-copy.ts maps each to the language's wording
 * (a line with no entry stays English). The per-mailbox price is written in
 * USD; a EUR buyer reads it in EUR, same digits (src/lib/stripe/eur-prices.ts).
 */
export function purchaseFeatures(
  planId: Exclude<PlanId, 'free'>,
  options: { perPerson?: boolean; currency?: string | null; locale?: EmailLocale } = {},
): string[] {
  const locale = options.locale ?? 'en';
  const translated = purchaseCopy(locale).features;
  const lines = planId === 'pro' && options.perPerson === true ? BUSINESS_SEAT_EMAIL_FEATURES : PLANS[planId].features;
  const tag = locale === 'en' ? 'en-US' : INTL_TAG[locale];
  return lines.map((feature) => {
    const line = Object.prototype.hasOwnProperty.call(translated, feature) ? translated[feature] : feature;
    return (options.currency ?? 'usd').toLowerCase() === 'eur' ? euroizeAmounts(line, tag) : line;
  });
}

/**
 * Build the confirmation email, in `input.locale` (English when absent).
 *
 * Everything customer-visible about the plan comes from the catalogue:
 * `planDisplayName` because the internal ids do not match what we sell
 * (`solo` is sold as "Pro", `pro` is sold as "Business"), and `plan.features`
 * because that copy is already reviewed, already consistent with the pricing
 * page, and already free of the silent action ceiling.
 */
export function buildPurchaseConfirmationEmail(input: PurchaseConfirmationInput): ComposedEmail {
  const { planId, interval } = input;
  const locale = input.locale ?? 'en';
  const c = purchaseCopy(locale);
  const plan = PLANS[planId];
  const name = planDisplayName(planId);

  const catalogueCents =
    interval === 'year' ? plan.yearlyPriceCents ?? plan.monthlyPriceCents : plan.monthlyPriceCents;
  const cents = input.amountTotalCents ?? catalogueCents;
  const price = c.pricePer(formatAmountIn(locale, cents, input.currency ?? 'usd'), interval === 'year' ? 'year' : 'month');
  const charged = localCharge(input, locale, c);
  // SEPA Direct Debit: the session completes before the money moves. The
  // plan is live either way (provisional access, see sepa-entitlement.ts), but
  // "Charged today" and "nothing to wait for" would describe a payment that
  // has not happened yet.
  const processing = input.paymentStatus === 'unpaid';
  const lead = processing ? c.leadProcessing(name) : c.lead(name);
  const htmlLead = processing ? c.htmlLeadProcessing : c.htmlLead;
  const chargedLabel = processing ? c.beingDebited : c.chargedToday;

  const base = appUrl();
  const inboxesUrl = `${base}/dashboard/inboxes`;
  const billingUrl = `${base}/dashboard/settings`;
  const withdrawalUrl = `${base}${WITHDRAWAL_PATH}`;

  const subject = c.subject(name);
  const referral = referralLine(input.referralLink, c);

  const perPerson = planId === 'pro' && input.perPerson === true;
  const features = purchaseFeatures(planId, { perPerson, currency: input.currency, locale });
  const headline = inboxHeadline(planId, input.currency, perPerson, locale, c);
  const upper = (text: string) => upperIn(locale, text);

  const body = [
    lead,
    '',
    upper(c.boughtHeading),
    `${c.planLabel}${c.colon}${name}`,
    `${c.priceLabel}${c.colon}${price}`,
    ...(charged ? [`${chargedLabel}${c.colon}${charged.amount}`, charged.note] : []),
    '',
    upper(c.getHeading),
    headline,
    ...features.map((feature) => `- ${feature}`),
    '',
    upper(c.connectHeading),
    c.text?.connect ?? `${c.connectBody} ${c.connectHere}`,
    inboxesUrl,
    '',
    ...(referral ? [upper(c.referralHeading), referral.text, referral.url, ''] : []),
    upper(c.manageHeading),
    c.text?.manage ?? c.manageText,
    billingUrl,
    '',
    // The contract confirmation on a durable medium carries the withdrawal
    // information: the sentence, then the full notice and the online form.
    `${c.withdraw} ${c.howItWorks}${c.colon}${withdrawalUrl}`,
    '',
    (c.text?.footer ?? c.footerText)(SUPPORT_ADDRESS),
    '',
    'MCPEmails',
    base,
  ].join('\n');

  const featureItems = features
    .map(
      (feature) =>
        `<li style="margin:0 0 6px;font-size:15px;color:#334155;line-height:1.5;">${escapeHtml(feature)}</li>`,
    )
    .join('');

  const htmlBody = `<!DOCTYPE html>
<html lang="${escapeHtml(c.lang)}">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(subject)}</title>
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
              <p style="margin:0 0 6px;font-size:22px;font-weight:700;color:#0f172a;letter-spacing:-0.3px;">
                ${escapeHtml(c.title(name))}
              </p>
              <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.5;">
                ${escapeHtml(htmlLead)}
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:0 0 24px;">
                <tr>
                  <td style="padding:14px 18px;font-size:14px;color:#64748b;">${escapeHtml(c.planLabel)}</td>
                  <td style="padding:14px 18px;font-size:14px;color:#0f172a;font-weight:600;" align="right">${escapeHtml(name)}</td>
                </tr>
                <tr>
                  <td style="padding:0 18px 14px;font-size:14px;color:#64748b;">${escapeHtml(c.priceLabel)}</td>
                  <td style="padding:0 18px 14px;font-size:14px;color:#0f172a;font-weight:600;" align="right">${escapeHtml(price)}</td>
                </tr>${charged ? `
                <tr>
                  <td style="padding:0 18px 14px;font-size:14px;color:#64748b;">${escapeHtml(chargedLabel)}</td>
                  <td style="padding:0 18px 14px;font-size:14px;color:#0f172a;font-weight:600;" align="right">${escapeHtml(charged.amount)}</td>
                </tr>
                <tr>
                  <td colspan="2" style="padding:0 18px 14px;font-size:13px;color:#64748b;line-height:1.5;">${escapeHtml(charged.note)}</td>
                </tr>` : ''}
              </table>
              <p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#0f172a;">${escapeHtml(c.getHeading)}</p>
              <p style="margin:0 0 10px;font-size:15px;color:#0f172a;line-height:1.5;font-weight:600;">
                ${escapeHtml(headline)}
              </p>
              <ul style="margin:0 0 26px;padding:0 0 0 20px;">${featureItems}</ul>
              <p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#0f172a;">${escapeHtml(c.connectHeading)}</p>
              <p style="margin:0 0 18px;font-size:15px;color:#64748b;line-height:1.5;">
                ${escapeHtml(c.connectBody)}
              </p>
              <table cellpadding="0" cellspacing="0" style="margin:0 0 28px;">
                <tr>
                  <td style="background:#0f172a;border-radius:8px;">
                    <a href="${inboxesUrl}" style="display:inline-block;padding:12px 28px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">
                      ${escapeHtml(c.connectCta)}
                    </a>
                  </td>
                </tr>
              </table>
${referral ? `
              <p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#0f172a;">${escapeHtml(c.referralHeading)}</p>
              <p style="margin:0 0 28px;font-size:15px;color:#64748b;line-height:1.5;">
                ${escapeHtml(referral.text)}
                <a href="${escapeHtml(referral.url)}" style="color:#3b82f6;">${escapeHtml(referral.url)}</a>
              </p>` : ''}
              <p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#0f172a;">${escapeHtml(c.manageHeading)}</p>
              <p style="margin:0 0 28px;font-size:15px;color:#64748b;line-height:1.5;">
                ${escapeHtml(c.manageBefore)}
                <a href="${billingUrl}" style="color:#3b82f6;">${escapeHtml(c.manageLink)}</a>${escapeHtml(c.manageStop)}
                ${escapeHtml(c.manageAfter)}
              </p>
              <p style="margin:0 0 28px;font-size:14px;color:#64748b;line-height:1.5;">
                ${escapeHtml(c.withdraw)}
                <a href="${withdrawalUrl}" style="color:#3b82f6;">${escapeHtml(c.howWithdrawalWorks)}</a>${escapeHtml(c.stop)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:20px 40px;border-top:1px solid #e2e8f0;">
              <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6;">
                ${escapeHtml(c.footerBefore)}
                <a href="mailto:${SUPPORT_ADDRESS}" style="color:#3b82f6;">${SUPPORT_ADDRESS}</a>${escapeHtml(c.footerAfter)}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, body, htmlBody };
}

// ---------------------------------------------------------------------------
// Sending (via Resend)
// ---------------------------------------------------------------------------

/**
 * Same construction as send-invite.ts: the key is read at call time, never at
 * module load, so a missing key is a runtime decision here rather than an
 * import-time crash.
 */
function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  return key ? createResend(key, undefined, undefined, 'account') : null;
}

/** Keep anything unexpected out of the logs verbatim; short safe strings only. */
function safeCode(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9_.:\- ]{1,120}$/i.test(value)
    ? value
    : 'unexpected_response';
}

export interface SendPurchaseConfirmationInput extends PurchaseConfirmationInput {
  /** The purchaser's email address, from the Stripe Checkout session. */
  to: string;
  /** Stripe Checkout session id. Logged so a send can be traced to a purchase. */
  sessionId: string;
  /**
   * The buyer's user id (checkout metadata). When set and `referralLink` is
   * not, the link is looked up here with the service role. A failed lookup
   * sends the email without the line.
   */
  userId?: string | null;
}

/**
 * The buyer's language: their workspaces' acquisition_locale. English on any
 * failure, so a lookup problem can never cost a customer their confirmation.
 */
async function lookUpLocale(userId: string): Promise<EmailLocale> {
  try {
    // Imported here so composing (and its tests) never needs Supabase env.
    const [{ createServiceRoleClient }, { emailLocaleForUser }] = await Promise.all([
      import('@/lib/supabase/service'),
      import('@/lib/email/email-locale'),
    ]);
    return await emailLocaleForUser(createServiceRoleClient(), userId);
  } catch (err) {
    console.error('[purchase-email] locale lookup failed; sending in English', {
      error: err instanceof Error ? err.message : String(err),
    });
    return 'en';
  }
}

/** The buyer's referral link, or null. Never throws. */
async function lookUpReferralLink(userId: string): Promise<string | null> {
  try {
    // Imported here so composing (and its tests) never needs Supabase env.
    const [{ createServiceRoleClient }, { referralLinkForUser }] = await Promise.all([
      import('@/lib/supabase/service'),
      import('@/lib/referrals/link'),
    ]);
    return await referralLinkForUser(createServiceRoleClient(), userId);
  } catch (err) {
    console.error('[purchase-email] referral link lookup failed; sending without it', {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/**
 * Send the confirmation. NEVER THROWS, and never rejects.
 *
 * Every failure path here (missing key, unusable recipient, Resend error,
 * network failure) is logged and swallowed. A customer must get the plan they
 * paid for whether or not the welcome mail lands, so this function is
 * deliberately incapable of failing the caller.
 *
 * It also never retries; see the "ONE ATTEMPT, DELIBERATELY" note at the top of
 * this file. Duplicate suppression is the webhook's event ledger, backed up by
 * the per-session Resend Idempotency-Key sent below.
 */
export async function sendPurchaseConfirmationEmail(
  input: SendPurchaseConfirmationInput,
): Promise<void> {
  try {
    const resend = getResend();
    if (!resend) {
      console.error('[purchase-email] no RESEND_API_KEY configured; skipping confirmation email');
      return;
    }

    const to = input.to?.trim() ?? '';
    if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
      console.error('[purchase-email] no usable recipient on the checkout session; skipping');
      return;
    }

    const from = process.env.PURCHASE_EMAIL_FROM ?? DEFAULT_FROM;
    const referralLink = input.referralLink !== undefined
      ? input.referralLink
      : input.userId ? await lookUpReferralLink(input.userId) : null;
    const locale = input.locale !== undefined
      ? emailLocale(input.locale)
      : input.userId ? await lookUpLocale(input.userId) : 'en';
    const { subject, body, htmlBody } = buildPurchaseConfirmationEmail({ ...input, referralLink, locale });

    const { error } = await resend.emails.send(
      {
        from,
        to,
        replyTo: SUPPORT_ADDRESS,
        subject,
        html: htmlBody,
        text: body,
      },
      // Belt and braces on top of the Stripe-side guard: Resend collapses two
      // sends carrying the same Idempotency-Key, so even a replay from some
      // other code path within its window delivers one email, not two.
      { idempotencyKey: `purchase-confirmation-${input.sessionId}`.slice(0, 256) },
    );

    if (error) {
      // Loud, but contained. A confirmation path failing is otherwise
      // completely invisible, and this is the only signal that it is.
      console.error(
        `[purchase-email] confirmation FAILED (session ${input.sessionId}, plan ${input.planId}): ${safeCode(error.message)}`,
      );
      return;
    }

    console.log(
      `[purchase-email] confirmation sent for plan "${input.planId}" (session ${input.sessionId})`,
    );
  } catch (err) {
    // Belt and braces: nothing in this module may escape to the webhook.
    console.error('[purchase-email] unexpected failure, swallowed:', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
