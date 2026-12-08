/**
 * The three referral reward emails, sent once when a reward is issued by the
 * dispatcher (app/api/internal/referrals/dispatch/route.ts):
 *
 *   referral_referrer_credit    a paying referrer got a month of credit
 *   referral_referrer_personal  a Free referrer got a month of Personal
 *   referral_friend_credit      the friend got their second month as credit
 *
 * TRANSACTIONAL. Each one confirms a change to the recipient's own account
 * (credit on their next invoice, a plan turned on until a date), so they go
 * from the billing address with no unsubscribe, exactly like the billing
 * lifecycle notices, and through the same HTML shell. Nobody is ever emailed
 * about a voided, held or capped referral.
 *
 * HOW IT SENDS. Resend, one attempt, never throws, an Idempotency-Key per
 * referral and side, as src/lib/email/billing-lifecycle.ts. The dispatcher
 * skips deleted accounts before calling this (accountState).
 *
 * LOCALE. en, nb, de, pt, ja, es, fr, it and ko (zh reads English), like the billing
 * emails. The dispatcher looks up the recipient's
 * `workspaces.acquisition_locale` and passes it in as `locale`
 * (src/lib/email/email-locale.ts); absent or unknown sends English. The copy
 * is in transactional-copy.ts.
 *
 * COPY. Section 8 of the referral plan. Plan names through planDisplayName,
 * never a slug; no amounts in dollars (the credit is "one month of <plan>"),
 * no durations in days.
 */

import { createResend } from '@/lib/email/resend';

import { POSTAL_ADDRESS_LINE } from '@/lib/email/legal';
import { appUrl } from '@/lib/email/lifecycle';
import { p, shell } from '@/lib/email/billing-lifecycle';
import { emailLocale, longDateIn, planNameIn, type EmailLocale } from '@/lib/email/email-locale';
import { transactionalCopy } from '@/lib/email/transactional-copy';

// Replies and "write to" links go to the support mailbox; the sender stays hello@.
const SUPPORT_ADDRESS = 'support@mcpemails.com';
const DEFAULT_FROM = `MCPEmails <hello@mcpemails.com>`;

export type ReferralEmailTemplate =
  | 'referral_referrer_credit'
  | 'referral_referrer_personal'
  | 'referral_friend_credit';

export interface ReferralEmailInput {
  template: ReferralEmailTemplate;
  to: string;
  referralId: string;
  /** Plan slug the credit is a month of (credit templates). */
  plan?: string | null;
  /** End of the Personal month, ISO (referral_referrer_personal). */
  until?: string | null;
  /** The recipient's language (any stored locale value). Absent or unknown sends English. */
  locale?: EmailLocale | string | null;
}

export interface ComposedReferralEmail {
  subject: string;
  text: string;
  html: string;
}

/** Null when the input cannot make an honest email (no plan, no date). */
export function composeReferralEmail(input: ReferralEmailInput): ComposedReferralEmail | null {
  const locale = emailLocale(input.locale);
  const c = transactionalCopy(locale);
  const t = c.referral;
  let subject: string;
  let paragraphs: string[];
  if (input.template === 'referral_referrer_credit' || input.template === 'referral_friend_credit') {
    if (!input.plan || input.plan === 'free') return null;
    const plan = planNameIn(locale, input.plan);
    if (input.template === 'referral_referrer_credit') {
      subject = t.subjectEarned;
      paragraphs = [t.friendIsCustomer, t.creditAdded(plan)];
    } else {
      subject = t.subjectFriend;
      paragraphs = [t.thanksForJoining, t.friendCredit(plan)];
    }
  } else {
    const until = input.until ? longDateIn(locale, input.until) : null;
    if (!until) return null;
    subject = t.subjectEarned;
    paragraphs = [t.friendIsCustomer, t.personalOn(until)];
  }

  const dashboard = `${appUrl()}/dashboard`;
  const footerText = t.footer(SUPPORT_ADDRESS);
  const text = [
    ...paragraphs.flatMap((para) => [para, '']),
    `${t.cta}${c.colon}${dashboard}`,
    '',
    footerText,
    '',
    POSTAL_ADDRESS_LINE,
  ].join('\n');
  const html = shell({
    lang: c.lang,
    title: subject,
    html: paragraphs.map((para) => p(para)).join(''),
    ctaUrl: dashboard,
    ctaLabel: t.cta,
    // The same sentence with the address as a mailto link. Nothing in the
    // sentence needs escaping beyond what the copy rules already forbid.
    footerNote: footerText.replace(
      SUPPORT_ADDRESS,
      `<a href="mailto:${SUPPORT_ADDRESS}" style="color:#3b82f6;">${SUPPORT_ADDRESS}</a>`,
    ),
  });
  return { subject, text, html };
}

export type ReferralEmailResult = { ok: true } | { ok: false; reason: string };

/** Send one reward email. NEVER THROWS. */
export async function sendReferralEmail(input: ReferralEmailInput): Promise<ReferralEmailResult> {
  try {
    const key = process.env.RESEND_API_KEY;
    if (!key) {
      console.error('[referral-email] no RESEND_API_KEY configured; skipping send');
      return { ok: false, reason: 'no_api_key' };
    }
    const to = input.to?.trim() ?? '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { ok: false, reason: 'unusable_recipient' };
    const composed = composeReferralEmail(input);
    if (!composed) return { ok: false, reason: 'not_composable' };

    const { error } = await createResend(key).emails.send(
      {
        from: process.env.BILLING_EMAIL_FROM ?? DEFAULT_FROM,
        to,
        replyTo: SUPPORT_ADDRESS,
        subject: composed.subject,
        html: composed.html,
        text: composed.text,
      },
      { idempotencyKey: `${input.template}-${input.referralId}` },
    );
    if (error) {
      console.error(`[referral-email] ${input.template} FAILED`, { referral: input.referralId });
      return { ok: false, reason: 'resend_error' };
    }
    console.log(`[referral-email] ${input.template} sent`, { referral: input.referralId });
    return { ok: true };
  } catch (err) {
    console.error('[referral-email] unexpected failure, swallowed:', {
      template: input.template,
      error: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, reason: 'unexpected_error' };
  }
}
