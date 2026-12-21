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
