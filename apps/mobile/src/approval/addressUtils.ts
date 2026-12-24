import { t } from '../i18n/index.ts';
// Let the entire card width carry an address on narrow screens and at
// larger Dynamic Type sizes. Keep the original string intact for assistive tech.
export function stackAddresses(width: number, fontScale: number) {
  return fontScale > 1.25 || width / fontScale < 320;
}

/** Width for a column of short labels, so none of them breaks in any language. */
export function labelColumn(labels: string[], size: number, fontScale: number) {
  // Generous averages: a CJK or Hangul character is as wide as the text is high.
  const width = (label: string) => [...label].reduce((sum, char) => sum + (/[\u1100-\uffef]/.test(char) ? 1.05 : .64), 0);
  return Math.ceil(Math.max(...labels.map(width)) * size * Math.max(1, fontScale));
}

export function addressParts(value: string) {
  return value.match(/@?[^@,;]*[,;]?\s*/g)?.filter(Boolean) ?? [];
}

export const fields = { recipient: t('To'), cc: t('Cc'), bcc: t('Bcc') };
type Recipients = Record<keyof typeof fields, string>;
export type Entry = { name: string; address: string };

export const examples: Entry[] = [
  { name: 'Maya Chen', address: 'maya@example.com' },
  { name: 'Sam Lee', address: 'sam@example.com' },
  { name: 'Theo Martin', address: 'theo@example.com' },
  { name: 'Lina Park', address: 'lina@example.com' },
  { name: 'Alex Taylor', address: 'alex@example.com' },
  { name: 'Studio', address: 'studio@example.org' },
];

export function validEmail(address: string) {
  const [local, domain, extra] = address.split('@');
  return extra === undefined && !!domain && domain.includes('.') && address.length <= 254 &&
    local.length <= 64 && /^[a-z0-9.!#$%&'*+/=?^_{|}~-]+$/i.test(local) &&
    !local.startsWith('.') && !local.endsWith('.') && !local.includes('..') &&
    domain.split('.').every(part => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(part));
}

// Retain bad tokens so a paste can't silently drop an intended recipient.
export function addresses(raw: string) {
  return raw.replace(/(^|[,;\n\r])(?:[ \t]*"[^"@\r\n]*"[ \t]*|[^@,;<>\r\n]*)<([^<>\s,;]+)>(?=$|[\s,;])/g, '$1$2')
    .split(/[\s,;]+/).filter(Boolean);
}

export function normalizeRecipients(raw: string) {
  return addresses(raw).join(', ');
}

// Native events contain the *whole* editing buffer. Never convert its prefix
// into chips mid-keystroke: a later queued event can still include that prefix.
/** `after`: the addresses behind the one that is being edited. */
export function addressInput(chips: string[], text: string, after: string[] = []) {
  const raw = [...chips, text, ...after].filter(Boolean).join(', ');
  const last = text.split(/[,;\n\r\t]/).pop()!;
  const query = last.includes('@') ? last.split(/\s/).pop()! : last.trimStart();
  const before = text.slice(0, text.length - query.length);
  return { raw, query, completed: [...chips, ...addresses(before)] };
}

/** The addresses before and after the input, from a field that addressInput wrote. `tail` is `after`, joined. */
export function aroundInput(raw: string, text: string, tail: string) {
  const head = tail ? raw.slice(0, -tail.length).replace(/, $/, '') : raw;
  return { before: addresses(text ? head.slice(0, -text.length) : head), after: addresses(tail) };
}

/** `unfinished`: a saved draft may still lack recipients. Those it has must be right. */
export function recipientError(draft: Recipients, unfinished = false) {
  const seen = new Set<string>();
  if (!unfinished && !addresses(draft.recipient).length) return t('Add a recipient in To.');
  for (const key of Object.keys(fields) as (keyof Recipients)[]) {
    for (const address of addresses(draft[key])) {
      if (!validEmail(address)) return t('Check the email addresses in {field}.', { field: fields[key] });
      if (seen.has(address.toLowerCase())) return t('Use each recipient only once.');
      seen.add(address.toLowerCase());
    }
  }
  return null;
}

export function suggestions(entries: Entry[], query: string, used: string[]) {
  const term = query.trim().toLowerCase();
  const seen = new Set(used.map(address => address.toLowerCase()));
  const matches: Entry[] = [];
  for (const entry of entries) {
    const email = entry.address.toLowerCase();
    if (seen.has(email) || !validEmail(email)) continue;
    if (email.includes(term) || entry.name.toLowerCase().includes(term)) {
      matches.push(entry);
      seen.add(email);
      if (matches.length === 3) break;
    }
  }
  return matches;
}
