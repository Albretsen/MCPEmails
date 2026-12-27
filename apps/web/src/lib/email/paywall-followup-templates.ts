/**
 * Copy for the three-step paywall follow-up sequence.
 *
 * LIFECYCLE, NOT TRANSACTIONAL. Every email here is suppressible, carries a
 * one-click List-Unsubscribe header and a visible opt-out link built from the
 * reader's own `users.unsubscribe_token`, and ends with the legal entity and
 * postal line from legal.ts. Composition returns null when there is no token:
 * marketing mail we cannot let someone stop is marketing mail we do not send.
 *
 * EVERY PLAN FACT IS READ FROM plans.ts. Prices, inbox counts, the Free
 * allowance and the "no monthly action cap" line all come from PLANS, and the
 * annual saving is computed by annualOfferFromPlan (never written down). The
 * test file checks the rendered text against the same catalogue, so a
 * repricing cannot leave a stale number in an email.
 *
 * Scheduled send and the approval hold are FREE features. They may appear in
 * an example, and when they do the copy says they are on every plan.
 *
 * DATA MINIMISATION. The body never contains mailbox content, a host name, or
 * any address other than the reader's own (and the reader's address is not
 * printed either; it is only the To header). The examples are generic asks,
 * not anything read from an inbox.
 *
 * STYLE. Plain, short, first person from Asgeir, matching the win-back emails.
 * No em dashes, no fake "Re:", no urgency.
 *
 * LANGUAGES. en, nb, de, pt, ja, es, fr, it, ko, zh, chosen by the
 * caller from the owner's workspaces.acquisition_locale
 * (src/lib/email/email-locale.ts). The sentences live in
 * paywall-followup-copy.ts and lifecycle-copy.ts; this file only supplies the
 * facts. English is what was sent before the translation, byte for byte.
 */

import { quoteIn } from '@/lib/email/email-currency';
import type { PlanCurrency } from '@/lib/stripe/plan-currency';
import { PLANS, FREE_ACTION_ALLOWANCE, type Plan } from '@/lib/stripe/plans';
import { annualOfferFromPlan } from '@/lib/stripe/annual-offer';
import { chargesCny, cnyPassPrice, type ChinaWalletsMode } from '@/lib/stripe/china-wallets';
import { pricingCompareHref } from '@/lib/billing/upgrade-intent.mjs';
import { appUrl, unsubscribeUrl } from '@/lib/email/lifecycle';
import { walletsSentence } from '@/lib/email/china-wallets-copy';
import { POSTAL_ADDRESS_LINE } from '@/lib/email/legal';
import { unsubscribeReasonFor, type LifecycleArm } from '@/lib/email/lifecycle-region';
import { longDateIn, planNameIn, type EmailLocale } from '@/lib/email/email-locale';
import { lifecycleCopy, type LifecycleCopy } from '@/lib/email/lifecycle-copy';
import { paywallCopy, type PlanFacts } from '@/lib/email/paywall-followup-copy';

// ---------------------------------------------------------------------------
// HTML shell
//
// A copy of the private `shell()` in billing-lifecycle.ts (same markup, same
// colours), so these emails look like every other email we send. It is copied
// rather than imported because billing-lifecycle.ts does not export it and the
// live billing sender is deliberately left untouched by this feature. If the
// billing shell changes, change this one with it.
// ---------------------------------------------------------------------------

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function p(text: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;color:#334155;line-height:1.6;">${escapeHtml(text)}</p>`;
}

interface ShellOptions {
  title: string;
  /** Blocks of already-escaped HTML. */
  html: string;
  ctaUrl: string;
  ctaLabel: string;
  footerNote: string;
  unsubscribeUrl: string;
  unsubscribeReason: string;
  /** The footer's language: the opt-out link, its promise and the `lang` attribute. Defaults to English. */
  copy?: LifecycleCopy;
}

function shell(o: ShellOptions): string {
  const c = o.copy ?? lifecycleCopy('en');
  return `<!DOCTYPE html>
<html lang="${escapeHtml(c.lang)}">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(o.title)}</title>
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
                ${escapeHtml(o.title)}
              </p>
              ${o.html}
              <table cellpadding="0" cellspacing="0" style="margin:0 0 28px;">
                <tr>
                  <td style="background:#0f172a;border-radius:8px;">
                    <a href="${escapeHtml(o.ctaUrl)}" style="display:inline-block;padding:12px 28px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">
                      ${escapeHtml(o.ctaLabel)}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:20px 40px;border-top:1px solid #e2e8f0;">
              <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6;">${escapeHtml(o.footerNote)}</p>
              <p style="margin:12px 0 0;font-size:12px;color:#94a3b8;line-height:1.6;">
                ${escapeHtml(o.unsubscribeReason)}
                <a href="${escapeHtml(o.unsubscribeUrl)}" style="color:#94a3b8;text-decoration:underline;">${escapeHtml(c.unsubscribeLabel)}</a>${escapeHtml(c.stop)}
                ${escapeHtml(c.notAffected)}
              </p>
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

export const PAYWALL_FOLLOWUP_STEPS = [1, 2, 3] as const;
export type PaywallFollowupStep = (typeof PAYWALL_FOLLOWUP_STEPS)[number];

/** Which wall the reader hit first. Decides only the opening sentence. */
export type PaywallKind = 'inbox_cap' | 'action_cap' | 'unknown';

export interface PaywallFollowupInput {
  step: PaywallFollowupStep;
  paywallKind: PaywallKind;
  /** The recipient's own users.unsubscribe_token. Required; null = no email. */
  unsubscribeToken: string | null | undefined;
  /**
   * Step 3 only: the 3-month Personal pass line for a workspace in the pass
   * arm of the holdout test. Placed after every subscription option, never
   * the call to action. Null or absent: the email is exactly as before.
   */
  pass?: PaywallPassLine | null;
  /**
   * consented (default) or soft_opt_in; only the unsubscribe footer differs.
   * The service_notice arm never gets these emails (composePaywallNotice).
   */
  arm?: Exclude<LifecycleArm, 'service_notice'>;
  /** The language to compose in. Absent composes English. */
  locale?: EmailLocale;
  /** The currency prices are quoted in. Absent quotes dollars. */
  currency?: PlanCurrency;
}

export interface PaywallPassLine {
  /** The end date a pass bought on the send day runs to, already formatted (English). */
  endsOn: string;
  /** The same date as an ISO timestamp, so another language can format it. */
  endsAt?: string | null;
  /** The pass checkout start URL, absolute. */
  url: string;
  /** Mainland China: the link is the wallet checkout, at its price (china-wallets.ts). */
  wallets?: ChinaWalletsMode;
}

/**
 * The pass sentence of step 3, and for mainland China what it can be paid
 * with. Exported for the test and the reset email.
 */
export function passSentence(
  pass: PaywallPassLine,
  locale: EmailLocale = 'en',
  currency: PlanCurrency = 'usd',
): string {
  const endsOn = locale === 'en' ? pass.endsOn : longDateIn(locale, pass.endsAt) ?? pass.endsOn;
  const offer = paywallCopy(locale).step3.pass(
    planNameIn(locale, 'personal'),
    // The wallet checkout is in yuan or in dollars, whatever the country.
    chargesCny(pass.wallets) ? cnyPassPrice(locale) : quoteIn('pass', pass.wallets ? 'usd' : currency, locale),
    endsOn,
  );
  const wallets = walletsSentence(pass.wallets, locale);
  if (!wallets) return offer;
  // No space after a full-width stop (Chinese, Japanese).
  return `${offer}${offer.endsWith('。') ? '' : ' '}${wallets}`;
}

export interface ComposedPaywallFollowup {
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl: string;
  /** The exact header values the sender attaches. */
  headers: Record<string, string>;
}

/** Suppression category. Must be one of LIFECYCLE_CATEGORIES. */
export const PAYWALL_FOLLOWUP_CATEGORY = 'lifecycle' as const;

/** Mirrors the signup checkbox (messages/en/auth.json, marketingConsent). English: the one-off notices below use it. */
const UNSUBSCRIBE_REASON = lifecycleCopy('en').reasonConsented;

const SIGN_OFF = ['Asgeir', 'MCPEmails'];

// ---------------------------------------------------------------------------
// Plan facts, from the catalogue
// ---------------------------------------------------------------------------

function planFacts(id: 'free' | 'personal' | 'solo', locale: EmailLocale, currency: PlanCurrency): PlanFacts {
  const plan = PLANS[id];
  const n = plan.limits.maxInboxes;
  return {
    name: planNameIn(locale, plan.id),
    price: quoteIn(id === 'free' ? 'free' : `${id}_month`, currency, locale),
    inboxes: Number.isFinite(n) ? n : null,
  };
}

/** "1 connected inbox", "3 connected inboxes", "Unlimited connected inboxes". */
export function inboxLine(plan: Plan): string {
  const n = plan.limits.maxInboxes;
  if (!Number.isFinite(n)) return 'Unlimited connected inboxes';
  return `${n} connected ${n === 1 ? 'inbox' : 'inboxes'}`;
}

/**
 * Read a feature line from the catalogue rather than retyping it, and fail
 * loudly if it is gone: a sentence about a feature the plan no longer lists
 * is exactly the stale claim this module exists to prevent.
 */
export function catalogueFeature(plan: Plan, needle: string): string {
  const hit = plan.features.find((f) => f.toLowerCase().includes(needle.toLowerCase()));
  if (!hit) throw new Error(`plans.ts no longer lists "${needle}" for ${plan.name}`);
  return hit;
}

/**
 * The annual sentence, or null when annual cannot be sold (no configured
 * yearly Stripe price) or saves nothing. Monthly is always the default; this
 * is a secondary mention only.
 */
export function annualSentence(locale: EmailLocale = 'en', currency: PlanCurrency = 'usd'): string | null {
  const personal = annualOfferFromPlan(PLANS.personal);
  const pro = annualOfferFromPlan(PLANS.solo);
  const parts: Array<{ name: string; price: string }> = [];
  if (personal) parts.push({ name: planNameIn(locale, 'personal'), price: quoteIn('personal_year', currency, locale) });
  if (pro) parts.push({ name: planNameIn(locale, 'solo'), price: quoteIn('solo_year', currency, locale) });
  if (parts.length === 0) return null;

  const savings = [personal?.savingPercent, pro?.savingPercent].filter(
    (v): v is number => typeof v === 'number',
  );
  // One saving for the sentence, only when every plan in it saves the same.
  const same = savings.length > 0 && savings.every((v) => v === savings[0]);
  return paywallCopy(locale).step3.annual(parts, same ? savings[0] : null);
}

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

/**
 * Build one email of the sequence. Returns null when it must not be sent:
 * no unsubscribe token means no working opt-out, so no email.
 */
export function composePaywallFollowup(input: PaywallFollowupInput): ComposedPaywallFollowup | null {
  const token = typeof input.unsubscribeToken === 'string' ? input.unsubscribeToken.trim() : '';
  if (!token) return null;
  if ((input.arm as LifecycleArm | undefined) === 'service_notice') return null;
  const locale = input.locale ?? 'en';
  const lc = lifecycleCopy(locale);
  const c = paywallCopy(locale);
  const currency = input.currency ?? 'usd';
  const unsubscribeReason = unsubscribeReasonFor(input.arm ?? 'consented', 'paywall', locale);

  const base = appUrl();
  const unsub = unsubscribeUrl(token, PAYWALL_FOLLOWUP_CATEGORY);
  const compareUrl = `${base}${pricingCompareHref('personal', false)}`;
  const free = planFacts('free', locale, currency);
  const personal = planFacts('personal', locale, currency);
  const pro = planFacts('solo', locale, currency);
  // Read from the catalogue in every language: a feature that is gone throws.
  const noCap = catalogueFeature(PLANS.personal, 'no monthly action cap');
  // The opening sentence. Not "you tried to add an inbox": the inbox-cap row is
  // written when the upgrade panel is shown, which is not proof of an attempt.
  const opening = (when: 'first' | 'later'): string => {
    const o = c.opening[when];
    if (input.paywallKind === 'inbox_cap') return o.inbox_cap(PLANS.free.limits.maxInboxes);
    if (input.paywallKind === 'action_cap') return o.action_cap(FREE_ACTION_ALLOWANCE);
    return o.unknown;
  };

  let subject: string;
  let title: string;
  let paragraphs: string[];
  let ctaLabel: string;

  switch (input.step) {
    case 1: {
      subject = c.step1.subject;
      title = c.step1.title;
      paragraphs = [opening('first'), c.step1.changes, c.step1.prices(personal, pro, noCap), c.step1.reply];
      ctaLabel = c.step1.cta;
      break;
    }
    case 2: {
      subject = c.step2.subject;
      title = c.step2.title;
      paragraphs = [opening('later'), c.step2.intro, ...c.step2.steps, c.step2.coverage(free, personal, pro)];
      ctaLabel = c.step2.cta;
      break;
    }
    case 3: {
      subject = c.step3.subject;
      title = c.step3.title;
      const annual = annualSentence(locale, currency);
      paragraphs = [
        c.step3.intro,
        c.step3.free(free, FREE_ACTION_ALLOWANCE),
        c.step3.personal(personal, noCap, catalogueFeature(PLANS.personal, 'email support')),
        c.step3.pro(pro, catalogueFeature(PLANS.solo, `everything in ${PLANS.personal.name}`), personal.name),
        ...(annual ? [annual] : []),
        ...(input.pass ? [`${passSentence(input.pass, locale, currency)} ${input.pass.url}`] : []),
        c.step3.everyPlan,
      ];
      ctaLabel = c.step3.cta;
      break;
    }
    default:
      return null;
  }

  const text = [
    lc.hi,
    '',
    ...paragraphs.flatMap((para, i) => {
      // Numbered steps sit together without blank lines between them.
      const next = paragraphs[i + 1];
      const tight = /^\d\. /.test(para) && next !== undefined && /^\d\. /.test(next);
      return tight ? [para] : [para, ''];
    }),
    `${ctaLabel}${lc.colon}${compareUrl}`,
    '',
    ...SIGN_OFF,
    '',
    `${unsubscribeReason} ${lc.textUnsubscribe}${lc.colon}${unsub}`,
    lc.separate,
    '',
    POSTAL_ADDRESS_LINE,
  ].join('\n');

  const html = shell({
    title,
    html: p(lc.hi) + paragraphs.map((para) => p(para)).join('') + p(SIGN_OFF[0]),
    ctaUrl: compareUrl,
    ctaLabel,
    footerNote: lc.repliesToMe,
    unsubscribeUrl: unsub,
    unsubscribeReason,
    copy: lc,
  });

  return {
    subject,
    text,
    html,
    unsubscribeUrl: unsub,
    headers: {
      'List-Unsubscribe': `<${unsub}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

// ---------------------------------------------------------------------------
// The service notice (European or unknown-region owners without consent)
//
// ONE email, caused by the reader's own action, purely informative: what
// happened, what Free includes, where to manage inboxes and usage, and a
// neutral link to the plans. No price, no offer, no discount, no "upgrade",
// no follow-ups. Same footer and opt-out as every lifecycle email.
// ---------------------------------------------------------------------------

export interface PaywallNoticeInput {
  paywallKind: PaywallKind;
  unsubscribeToken: string | null | undefined;
  /** The language to compose in. Absent composes English. */
  locale?: EmailLocale;
}

export function composePaywallNotice(input: PaywallNoticeInput): ComposedPaywallFollowup | null {
  const token = typeof input.unsubscribeToken === 'string' ? input.unsubscribeToken.trim() : '';
  if (!token) return null;
  const locale = input.locale ?? 'en';
  const lc = lifecycleCopy(locale);
  const c = paywallCopy(locale).notice;

  const base = appUrl();
  const unsub = unsubscribeUrl(token, PAYWALL_FOLLOWUP_CATEGORY);
  const unsubscribeReason = unsubscribeReasonFor('service_notice', 'paywall', locale);
  const freeInboxes = PLANS.free.limits.maxInboxes;
  const inboxesUrl = `${base}/dashboard/inboxes`;
  const usageUrl = `${base}/dashboard/usage`;
  const plansUrl = `${base}/pricing`;

  let what: string;
  let ctaUrl: string;
  let ctaLabel: string;
  if (input.paywallKind === 'action_cap') {
    what = c.whatAction(FREE_ACTION_ALLOWANCE);
    ctaUrl = usageUrl;
    ctaLabel = c.ctaUsage;
  } else if (input.paywallKind === 'inbox_cap') {
    what = c.whatInbox(freeInboxes);
    ctaUrl = inboxesUrl;
    ctaLabel = c.ctaInboxes;
  } else {
    what = c.whatUnknown;
    ctaUrl = usageUrl;
    ctaLabel = c.ctaUsage;
  }

  const paragraphs = [
    what,
    c.includes(freeInboxes, FREE_ACTION_ALLOWANCE),
    c.nothingDeleted,
    `${c.inboxesLabel}${lc.colon}${inboxesUrl}`,
    `${c.usageLabel}${lc.colon}${usageUrl}`,
    `${c.plansLabel}${lc.colon}${plansUrl}`,
  ];

  const text = [
    lc.hi,
    '',
    ...paragraphs.flatMap((para) => [para, '']),
    'MCPEmails',
    '',
    `${unsubscribeReason} ${lc.textUnsubscribe}${lc.colon}${unsub}`,
    lc.separate,
    '',
    POSTAL_ADDRESS_LINE,
  ].join('\n');

  const html = shell({
    title: c.title,
    html: p(lc.hi) + paragraphs.map((para) => p(para)).join(''),
    ctaUrl,
    ctaLabel,
    footerNote: c.footer,
    unsubscribeUrl: unsub,
    unsubscribeReason,
    copy: lc,
  });

  return {
    subject: c.subject,
    text,
    html,
    unsubscribeUrl: unsub,
    headers: {
      'List-Unsubscribe': `<${unsub}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

// The same HTML shell and paragraph helper for the other one-off lifecycle
// emails (pro-price-notice.ts, black-week-email-template.ts), so every
// lifecycle email keeps one look and one footer.
export { shell as lifecycleShell, p as lifecycleParagraph, UNSUBSCRIBE_REASON as LIFECYCLE_UNSUBSCRIBE_REASON };
export type { ShellOptions as LifecycleShellOptions };
