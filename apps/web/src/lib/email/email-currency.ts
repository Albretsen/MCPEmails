/**
 * The currency an email quotes plan prices in, and the quote itself.
 *
 * An email has no visitor, so the country is the one stored at signup
 * (workspaces.acquisition_country, the same Vercel header checkout reads). A
 * pass bought in EUR, BRL, JPY or INR is fresher evidence of what the next
 * checkout opens in, so it wins. The rule itself is plan-currency.ts, shared
 * with checkout. Unknown country or a failed read: dollars.
 */
import { formatPriceCents } from '@/lib/stripe/annual-offer';
import { forceUsdEnabled } from '@/lib/stripe/currency';
import { effectiveStripeEnv } from '@/lib/stripe/eur-launch';
import {
  asPlanCurrency,
  formatPlanMoney,
  isLocalCurrency,
  planAmount,
  planCurrencyFor,
  type PlanCurrency,
  type SoldItem,
} from '@/lib/stripe/plan-currency';
import { emailIntlTag, priceIn, type EmailLocale } from '@/lib/email/email-locale';

type Env = Record<string, string | undefined>;

/** "$9", "€86.40", "R$ 49": what `item` costs, in the email's language. */
export function quoteIn(item: SoldItem | 'free', currency: PlanCurrency, locale: EmailLocale): string {
  const amount = item === 'free' ? 0 : planAmount(item, currency);
  if (isLocalCurrency(currency)) return formatPlanMoney(amount, currency, emailIntlTag(locale));
  if (currency === 'eur') return priceIn(locale, amount, 'eur');
  return locale === 'en' ? formatPriceCents(amount) : priceIn(locale, amount);
}

/** The rule, on facts already read. */
export function emailCurrencyFor(
  facts: { countries: ReadonlyArray<string | null | undefined>; passCurrency?: string | null },
  env: Env,
): PlanCurrency {
  const paid = asPlanCurrency(facts.passCurrency);
  if (paid && paid !== 'usd' && !forceUsdEnabled(env)) return paid;
  return planCurrencyFor(facts.countries.find(Boolean) ?? null, env);
}

/**
 * Reads the facts for one recipient. The named workspace's country comes
 * first, then the owner's other workspaces, oldest first. Never throws.
 */
export async function resolveEmailCurrency(
  db: unknown,
  ids: { workspaceId?: string | null; userId?: string | null },
  stripeEnv: () => Promise<Env> = effectiveStripeEnv,
): Promise<PlanCurrency> {
  try {
    // Loosely typed like emailLocaleForUser: callers pass clients of several shapes.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = db as any;
    const countries: Array<string | null> = [];
    let passCurrency: string | null = null;
    if (ids.workspaceId) {
      const { data, error } = await client
        .from('workspaces').select('acquisition_country').eq('id', ids.workspaceId).maybeSingle();
      if (error) throw new Error(error.message);
      countries.push(data?.acquisition_country ?? null);
    }
    if (ids.userId) {
      const [owned, pass] = await Promise.all([
        client
          .from('workspaces').select('acquisition_country').eq('owner_id', ids.userId)
          .order('created_at', { ascending: true }),
        client
          .from('user_passes').select('currency').eq('user_id', ids.userId)
          .order('created_at', { ascending: false }).limit(1),
      ]);
      if (owned.error) throw new Error(owned.error.message);
      if (pass.error) throw new Error(pass.error.message);
      for (const row of owned.data ?? []) countries.push(row.acquisition_country);
      passCurrency = pass.data?.[0]?.currency ?? null;
    }
    return emailCurrencyFor({ countries, passCurrency }, await stripeEnv());
  } catch (err) {
    console.error('[email-currency] read failed, quoting USD:', err instanceof Error ? err.message : String(err));
    return 'usd';
  }
}
