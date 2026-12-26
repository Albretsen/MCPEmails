/**
 * Copy for the billing lifecycle emails, one file per language.
 *
 * English (./en.ts) defines the shape; the type below is derived from it, so a
 * language that misses a key, or adds one English does not have, fails
 * `tsc`. billing-lifecycle.test.ts additionally renders every template in
 * every language.
 */

import type { EmailLocale } from '@/lib/email/email-locale';
import { en } from '@/lib/email/billing-copy/en';
import { nb } from '@/lib/email/billing-copy/nb';
import { de } from '@/lib/email/billing-copy/de';
import { pt } from '@/lib/email/billing-copy/pt';
import { ja } from '@/lib/email/billing-copy/ja';
import { es } from '@/lib/email/billing-copy/es';
import { fr } from '@/lib/email/billing-copy/fr';
import { it } from '@/lib/email/billing-copy/it';
import { ko } from '@/lib/email/billing-copy/ko';
import { zh } from '@/lib/email/billing-copy/zh';

type English = typeof en;

/** Every language carries the English keys; `text` (plain-text variants) is optional. */
export type BillingCopy = Omit<English, 'text'> & { text?: Partial<English['text']> };

export type BillingTextKey = keyof English['text'];

const COPY: Record<EmailLocale, BillingCopy> = { en, nb, de, pt, ja, es, fr, it, ko, zh };

export function billingCopy(locale: EmailLocale): BillingCopy {
  return COPY[locale] ?? en;
}
