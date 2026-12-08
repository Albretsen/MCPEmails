/**
 * The "your account data is erased" email: the second and last email of an
 * account deletion, sent when _erase_account() (migration 20261208150000) has
 * erased the account, 29 to 30 days after deletion, or at once for a support
 * erasure request. The first one is lib/email/account-deleted.ts.
 *
 * WHY. A business has to be able to show its own auditors that an erasure
 * happened, and four customers asked how fast it happens. This is the proof.
 *
 * Every sentence is a published promise: it matches /security#deletion and
 * the DPA (section 8). Change them together.
 *
 * Copy written by a Fable subagent, 2026-12-08. Every locale except en needs
 * a native read. Built by lib/account/erasure-notices.ts, never sent from
 * here directly. Plain, short, no em dashes, no angle brackets in copy.
 */
import { SUPPORT_INBOX } from '@/lib/support/emails';
import type { AccountDeletedLocale } from '@/lib/email/account-deleted';
import { ACCOUNT_ERASED_COPY } from '@/lib/email/account-erased-copy';

/** Supabase keeps the daily database backups this many days (DPA section 4). */
export const BACKUP_RETENTION_DAYS = 7;
/** Erased data has left every backup this many days after the erasure. */
export const BACKUP_GONE_AFTER_DAYS = BACKUP_RETENTION_DAYS + 1;

/** Which Stripe sentence, if any: 'deleted' never paid, 'kept' paid once. */
export type StripeLine = 'deleted' | 'kept' | 'none';

export interface AccountErasedCopy {
  subject: string;
  greeting: string;
  /** {email} {date} */
  erased: string;
  what: string;
  stripeDeleted: string;
  stripeKept: string;
  /** {date} */
  backups: string;
  /** {support} */
  questions: string;
  signoff: string;
}

export interface AccountErasedEmail {
  subject: string;
  text: string;
  html: string;
}

const DATE_LOCALE: Record<AccountDeletedLocale, string> = {
  en: 'en-GB',
  nb: 'nb-NO',
  de: 'de-DE',
  pt: 'pt-BR',
  ja: 'ja-JP',
  es: 'es-ES',
  fr: 'fr-FR',
  zh: 'zh-CN',
  it: 'it-IT',
  ko: 'ko-KR',
};

function formatDate(at: Date, locale: AccountDeletedLocale): string {
  return at.toLocaleDateString(DATE_LOCALE[locale], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Oslo',
  });
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? values[k] : m));
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function buildAccountErasedEmail(params: {
  email: string;
  deletedAt: Date;
  erasedAt: Date;
  locale: AccountDeletedLocale;
  stripe: StripeLine;
  support?: string;
}): AccountErasedEmail {
  const c = ACCOUNT_ERASED_COPY[params.locale] ?? ACCOUNT_ERASED_COPY.en;
  const support = params.support ?? SUPPORT_INBOX;
  const backupsGone = new Date(params.erasedAt.getTime() + BACKUP_GONE_AFTER_DAYS * 24 * 60 * 60 * 1000);
  const paragraphs = [
    fill(c.erased, { email: params.email, date: formatDate(params.deletedAt, params.locale) }),
    c.what,
    ...(params.stripe === 'deleted' ? [c.stripeDeleted] : params.stripe === 'kept' ? [c.stripeKept] : []),
    fill(c.backups, { date: formatDate(backupsGone, params.locale) }),
    fill(c.questions, { support }),
  ];
  const text = [c.greeting, '', ...paragraphs.flatMap((p) => [p, '']), c.signoff].join('\n');
  const html = `<!DOCTYPE html>
<html lang="${params.locale}">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:32px 16px;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;">
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">${escapeHtml(c.greeting)}</p>
${paragraphs.map((p) => `    <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">${escapeHtml(p)}</p>`).join('\n')}
    <p style="margin:0;font-size:15px;line-height:1.5;">${escapeHtml(c.signoff)}</p>
  </div>
</body>
</html>`;
  return { subject: c.subject, text, html };
}
