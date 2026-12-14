export const PATH = '/invoice-collection';
export const LOCALES = ['en', 'nb', 'fr', 'es', 'de'];
export const UPDATED = '2026-12-14';
export const GUIDES = { nb: 'fiken', en: 'xero' };
export const GUIDE_ROUTES = Object.entries(GUIDES).map(([locale, slug]) => ({
  locale, path: PATH + '/' + slug,
}));
