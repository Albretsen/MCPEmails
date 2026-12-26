import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { requireLocale } from '@/i18n/require-locale';
import ClientMessages from '../../components/i18n/ClientMessages';
import { PreferredClientProvider } from '../../components/marketing/PreferredClient';
import { getPreferredClient } from '@/lib/clients/preferred-request';
import { headers } from 'next/headers';
import LanguageBar from '../../components/marketing/LanguageBar';
import { StoresProvider } from '../../components/marketing/StoreLinks';
import { offeredLocale } from '@/i18n/suggested-language.mjs';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { storesReach } from '@/lib/store-links.mjs';

/**
 * Layout for the localized marketing routes. The <html>/<body> shell and the
 * locale-only NextIntlClientProvider live in the root layout; this layer
 * validates the locale segment, enables static rendering for it, and hands the
 * browser the two message namespaces every marketing page reads on the client:
 * `home` (the shared nav and footer live in it) and `compare`.
 *
 * A section whose client components read another namespace adds its own layout
 * that lists all it needs (pricing, docs, blog, for/founders). See
 * components/i18n/ClientMessages.jsx for the rules and the test that enforces
 * them.
 */
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);
  // The visitor's AI assistant, if they came from one (src/lib/clients/preferred.mjs).
  // Only reorders client lists in the body; never reaches metadata or JSON-LD.
  const preferredClient = await getPreferredClient();
  // These pages already render per request (the line above, and getLocale in the
  // root layout), so the country and the browser's language cost nothing here.
  const request = await headers();
  const offered = offeredLocale(locale, request);
  const bar = offered && await getTranslations({ locale: offered, namespace: 'home.languageBar' });
  return (
    <ClientMessages namespaces={['home', 'compare']}>
      {bar && <LanguageBar locale={offered} text={bar('text')} action={bar('action')} close={bar('close')} />}
      <StoresProvider value={storesReach(countryFromHeaders(request))}>
        <PreferredClientProvider value={preferredClient}>{children}</PreferredClientProvider>
      </StoresProvider>
    </ClientMessages>
  );
}
