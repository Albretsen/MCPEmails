/**
 * "Did you mean me@gmail.com?": the address meant when the domain is a slip of
 * a common one (gmail.con, gmial.com, gmx.fe), or null. A suggestion, never a
 * block. Pure and client-safe.
 *
 * Narrow on purpose, so a real domain is never questioned: an ending that does
 * not exist (IANA's list, 2026-12-26), or one slip in a big mail name after
 * its first letter (mail.com, email.com and ymail.com are real).
 */
import { emailDomain } from '../email-providers/host-presets.ts';
import { detectFromTable, isCompleteAddress } from './inbox-detect.ts';

const MAIL_NAMES = ['gmail', 'googlemail', 'hotmail', 'outlook', 'yahoo', 'icloud'];

const NO_SUCH_ENDING: Readonly<Record<string, string>> = {
  con: 'com', cmo: 'com', ocm: 'com', comm: 'com', coom: 'com', cim: 'com', vom: 'com', xom: 'com',
  cpm: 'com', clm: 'com', conm: 'com', comn: 'com',
  fe: 'de', dr: 'de', ed: 'de', nte: 'net', ner: 'net', nett: 'net', ogr: 'org', rog: 'org',
};
/** Real endings, but none of MAIL_NAMES gives out addresses there. */
const NOT_A_MAIL_ENDING = new Set(['co', 'cm', 'om']);

/** One letter wrong, extra, missing, or swapped with the next. The first letter only swapped. */
function oneSlip(typed: string, name: string): boolean {
  let i = 0;
  while (i < typed.length && typed[i] === name[i]) i += 1;
  const a = typed.slice(i);
  const b = name.slice(i);
  if (a.length > 1 && a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2)) return true;
  return i > 0 && (a.slice(1) === b.slice(1) || a.slice(1) === b || a === b.slice(1));
}

export function suggestAddress(email: string | null | undefined): string | null {
  const value = String(email ?? '').trim();
  if (!isCompleteAddress(value)) return null;
  const typed = emailDomain(value);
  const [name, ...rest] = typed.split('.');
  const ending = rest[rest.length - 1];

  let domain = typed;
  if (Object.hasOwn(NO_SUCH_ENDING, ending)) domain = [name, ...rest.slice(0, -1), NO_SUCH_ENDING[ending]].join('.');
  else if (MAIL_NAMES.includes(name) && rest.length === 1 && NOT_A_MAIL_ENDING.has(ending)) domain = `${name}.com`;

  if (!detectFromTable(domain)) {
    const meant = MAIL_NAMES.find((entry) => oneSlip(name, entry));
    const fixed = meant ? [meant, ...domain.split('.').slice(1)].join('.') : '';
    if (detectFromTable(fixed)) domain = fixed;
  }
  return domain === typed ? null : `${value.slice(0, value.lastIndexOf('@'))}@${domain}`;
}
