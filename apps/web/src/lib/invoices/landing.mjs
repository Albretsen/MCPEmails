export const PATH = '/invoice-collection';
export const LOCALES = ['en', 'nb', 'fr', 'es', 'de', 'zh'];
export const UPDATED = '2026-12-14';

// Only publish a provider where we have a hand-written local workflow.
export const GUIDES = {
  en: { quickbooks: 'QuickBooks Online', xero: 'Xero', freshbooks: 'FreshBooks', wave: 'Wave', 'zoho-books': 'Zoho Books' },
  nb: { fiken: 'Fiken' },
  fr: { pennylane: 'Pennylane' },
  es: { holded: 'Holded' },
  de: { lexware: 'Lexware Office' },
  pt: { 'conta-azul': 'Conta Azul' },
  it: { 'fatture-in-cloud': 'Fatture in Cloud' },
  ja: { freee: 'freee会計' },
  zh: { kingdee: '金蝶精斗云' },
  ko: { ecount: '이카운트' },
};
export const GUIDE_ROUTES = Object.entries(GUIDES).flatMap(([locale, providers]) =>
  Object.entries(providers).map(([provider, name]) => ({
    locale, provider, name, path: PATH + '/' + provider,
  })),
);

export function invoiceFooter(locale) {
  if (LOCALES.includes(locale)) return { path: PATH };
  return GUIDE_ROUTES.find(route => route.locale === locale);
}
