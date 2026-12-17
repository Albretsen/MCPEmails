/**
 * Copy for the /for/business persona page, in one locale.
 *
 * The copy lives in messages/<locale>/forBusiness.json, next to forFounders,
 * so translators find it where they expect it. It is deliberately NOT listed in
 * MARKETING_NAMESPACES (src/i18n/request.ts): the root layout hands every
 * namespace in that list to NextIntlClientProvider, which serialises it into
 * the HTML of every marketing page. This page is rendered on the server, so it
 * reads the file here instead and is the only page that pays for it. Same
 * reasoning as src/lib/connect/content.mjs.
 */
export const BUSINESS_PATH = '/for/business';

export const BUSINESS_LOCALES = ['en', 'es', 'fr', 'nb', 'zh', 'de', 'pt', 'ja', 'it', 'ko'];

export async function getBusinessCopy(locale) {
  const safe = BUSINESS_LOCALES.includes(locale) ? locale : 'en';
  const mod = await import(`../../../messages/${safe}/forBusiness.json`);
  return mod.default;
}

// Keep the links with this page's server copy. The own-domain guide only
// exists in English and the new industry guides launch in these four locales.
export const businessGuides = {
  en: {
    teams: 'Set up shared inboxes and permissions for your team',
    label: 'Email workflows by industry',
    agencies: 'Agencies', support: 'Customer support', ecommerce: 'Ecommerce',
    accountants: 'Accountants', property: 'Real estate', legal: 'Law firms',
    customDomain: 'Email on your own domain',
  },
  nb: {
    teams: 'Sett opp delte innbokser og tilganger for teamet',
    label: 'E-post i ulike bransjer',
    agencies: 'Byråer', support: 'Kundeservice', ecommerce: 'Nettbutikker',
    accountants: 'Regnskapsførere', property: 'Eiendomsmeglere', legal: 'Advokatfirmaer',
  },
  es: {
    teams: 'Configura buzones compartidos y permisos para tu equipo',
    label: 'Uso del correo por sector',
    agencies: 'Agencias', support: 'Atención al cliente', ecommerce: 'Comercio electrónico',
    accountants: 'Contables', property: 'Inmobiliarias', legal: 'Despachos de abogados',
  },
  fr: {
    teams: 'Configurez les boîtes partagées et les droits de votre équipe',
    label: 'Usages de la messagerie par secteur',
    agencies: 'Agences', support: 'Service client', ecommerce: 'Vente en ligne',
    accountants: 'Comptables', property: 'Immobilier', legal: "Cabinets d’avocats",
  },
};
