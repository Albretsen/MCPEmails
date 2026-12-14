import fiken from './fiken.mjs';
import xero from './xero.mjs';
import { GUIDES, PATH } from '../../../../src/lib/invoices/landing.mjs';

export function guideFor(locale) {
  if (!Object.hasOwn(GUIDES, locale)) return null;
  const provider = GUIDES[locale];
  return { ...({ fiken, xero })[provider], provider, path: `${PATH}/${provider}` };
}
