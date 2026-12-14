import fiken from './fiken.mjs';
import xero from './xero.mjs';
import quickbooks from './quickbooks.mjs';
import wave from './wave.mjs';
import freshbooks from './freshbooks.mjs';
import zoho from './zoho-books.mjs';
import pennylane from './pennylane.mjs';
import holded from './holded.mjs';
import lexware from './lexware.mjs';
import contaAzul from './conta-azul.mjs';
import fatture from './fatture-in-cloud.mjs';
import freee from './freee.mjs';
import kingdee from './kingdee.mjs';
import ecount from './ecount.mjs';
import { GUIDE_ROUTES } from '../../../../src/lib/invoices/landing.mjs';

const articles = {
  fiken, xero, quickbooks, wave, freshbooks, 'zoho-books': zoho, pennylane, holded,
  lexware, 'conta-azul': contaAzul, 'fatture-in-cloud': fatture, freee, kingdee, ecount,
};

export function guideFor(locale, provider) {
  const route = GUIDE_ROUTES.find(r => r.locale === locale && r.provider === provider);
  return route ? { ...articles[provider], ...route } : null;
}

export function guideLinks(locale) {
  return GUIDE_ROUTES.filter(route => route.locale === locale).map(({ provider, path }) => {
    const { linkTitle, linkText } = articles[provider];
    return { path, title: linkTitle, text: linkText };
  });
}
