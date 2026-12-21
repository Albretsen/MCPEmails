import { providers } from './providers.js';
import en from './en.js';
import fr from './fr.js';
import es from './es.js';
import nb from './nb.js';
import { organizerPaths } from './routes.mjs';

export const translations = { en, nb, es, fr };
export const locales = Object.keys(translations);
export const paths = organizerPaths;

export function guide(locale, key) {
  const copy = translations[locale];
  if (!copy) return null;
  if (key === 'calendar' || key === 'contacts') return { ...copy[key], feature: key, path: '/' + key };
  if (!Object.hasOwn(providers, key)) return null;
  return { ...providers[key], ...copy.providers?.[key], path: '/connect/' + key };
}

export const preview = {
  en: ['Preview', 'See how setup works', 'Calendar and address book connections are not yet available in the public dashboard.'],
  nb: ['Forhåndsvisning', 'Se hvordan oppsettet fungerer', 'Kalendere og adressebøker kan ennå ikke kobles til i det offentlige kontrollpanelet.'],
  es: ['Vista previa', 'Ver cómo se configura', 'Las conexiones a calendarios y libretas de direcciones aún no están disponibles en el panel público.'],
  fr: ['Aperçu', 'Voir les étapes', 'La connexion aux agendas et aux carnets d’adresses n’est pas encore disponible dans le tableau de bord public.'],
};
