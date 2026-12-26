/**
 * Copy for the monthly "your Free actions reset" email
 * (src/lib/email/free-reset-email.ts decides who gets it).
 *
 * LANGUAGES. en, nb, de, pt, ja, es, fr, it, ko, zh, chosen by the
 * caller from the owner's workspaces.acquisition_locale
 * (src/lib/email/email-locale.ts). The sentences live in
 * paywall-followup-copy.ts (`reset`) and lifecycle-copy.ts. The Free allowance
 * is public and is printed from plans.ts; no paid plan's ceiling is ever
 * mentioned.
 *
 * TWO VERSIONS, picked by the arm (lifecycle-region.ts):
 *   promotional (consented, soft_opt_in)  adds the same Personal line and link
 *                                         the usage_limit_reached email uses,
 *                                         and the 3-month pass line when the
 *                                         pass experiment shows it
 *   service_notice                        the facts only: no price, no offer
 *
 * Same shell, footer, opt-out link and List-Unsubscribe headers as every
 * lifecycle email. No token, no email.
 */

import type { PlanCurrency } from '@/lib/stripe/plan-currency';
import { FREE_ACTION_ALLOWANCE } from '@/lib/stripe/plans';
import { appUrl, unsubscribeUrl } from '@/lib/email/lifecycle';
import { POSTAL_ADDRESS_LINE } from '@/lib/email/legal';
import { personalMonthlyPrice, usageUpgradeUrl } from '@/lib/email/billing-lifecycle';
import { lifecycleParagraph as p, lifecycleShell as shell, passSentence, type PaywallPassLine } from '@/lib/email/paywall-followup-templates';
import { mayPromote, unsubscribeReasonFor, type LifecycleArm } from '@/lib/email/lifecycle-region';
import { dayMonthIn, type EmailLocale } from '@/lib/email/email-locale';
import { lifecycleCopy } from '@/lib/email/lifecycle-copy';
import { paywallCopy } from '@/lib/email/paywall-followup-copy';

export const FREE_RESET_CATEGORY = 'lifecycle' as const;

export interface FreeResetInput {
  arm: LifecycleArm;
  /** Distinct UTC days in the previous month with a refused action. */
  refusedDays: number;
  /** The first day of the month that just started (UTC). */
  resetOn: Date;
  unsubscribeToken: string | null | undefined;
  /** Promotional arms only; ignored for the service notice. */
  pass?: PaywallPassLine | null;
  /** The language to compose in. Absent composes English. */
  locale?: EmailLocale;
  /** The currency prices are quoted in. Absent quotes dollars. */
  currency?: PlanCurrency;
}

export interface ComposedFreeReset {
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl: string;
  headers: Record<string, string>;
}

export function composeFreeReset(input: FreeResetInput): ComposedFreeReset | null {
  const token = typeof input.unsubscribeToken === 'string' ? input.unsubscribeToken.trim() : '';
  if (!token) return null;
  if (!Number.isFinite(input.refusedDays) || input.refusedDays < 1) return null;

  const locale = input.locale ?? 'en';
  const currency = input.currency ?? 'usd';
  const lc = lifecycleCopy(locale);
  const c = paywallCopy(locale).reset;
  const base = appUrl();
  const unsub = unsubscribeUrl(token, FREE_RESET_CATEGORY);
  const reason = unsubscribeReasonFor(input.arm, 'reset', locale);
  const usageUrl = `${base}/dashboard/usage`;
  const promote = mayPromote(input.arm);

  const subject = c.subject;
  const lead = c.lead(FREE_ACTION_ALLOWANCE, dayMonthIn(locale, input.resetOn));
  const last = c.lastMonth(input.refusedDays);
  const upgradeLine = c.upgradeLine(personalMonthlyPrice(locale, currency));
  const upgradeUrl = usageUpgradeUrl(base);
  const pass = promote && input.pass ? input.pass : null;
  const passLine = pass ? passSentence(pass, locale, currency) : null;

  const text = [
    lc.hi,
    '',
    lead,
    '',
    last,
    '',
    c.usageLine,
    usageUrl,
    '',
    ...(promote ? [upgradeLine, upgradeUrl, ''] : []),
    ...(pass && passLine ? [passLine, pass.url, ''] : []),
    'MCPEmails',
    '',
    `${reason} ${lc.textUnsubscribe}${lc.colon}${unsub}`,
    lc.separate,
    '',
    POSTAL_ADDRESS_LINE,
  ].join('\n');

  const link = (label: string, url: string) =>
    `<p style="margin:0 0 16px;font-size:15px;color:#334155;line-height:1.6;">${escape(label)} <a href="${escape(url)}" style="color:#0f172a;">${escape(url)}</a></p>`;

  const html = shell({
    title: subject,
    html:
      p(lc.hi) +
      p(lead) +
      p(last) +
      (promote ? link(upgradeLine, upgradeUrl) : '') +
      (pass && passLine ? link(passLine, pass.url) : ''),
    ctaUrl: usageUrl,
    ctaLabel: c.cta,
    footerNote: promote ? lc.repliesToMe : c.noticeFooter,
    unsubscribeUrl: unsub,
    unsubscribeReason: reason,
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

function escape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
