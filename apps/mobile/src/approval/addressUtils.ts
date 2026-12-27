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

/** Where large text can go on below: after the @ of an address, and after an address. */
export function addressParts(value: string) {
  return value.match(/[^@,;]*[@,;]?\s*/g)?.filter(Boolean) ?? [];
}

/** Where a part that is still too long for a line may break: behind its dots, never inside a word. */
export const dotted = (part: string) => part.match(/[^.]*\.+|[^.]+/g) ?? [];

/** What a row of many recipients shows at first. The rest is one tap away, and there at once when the wrong one is in it. */
export function firstOf(all: string[], wrong?: string) {
  const first = all.slice(0, 4);
  return all.length <= 5 || (wrong && all.slice(4).some(address => address.toLowerCase() === wrong.toLowerCase())) ? all : first;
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
  // The last three are the commas of a Chinese or Japanese keyboard. No address has one.
  return raw.replace(/[，；、]/g, ',').replace(/(^|[,;\n\r])(?:[ \t]*"[^"@\r\n]*"[ \t]*|[^@,;<>\r\n]*)<([^<>\s,;]+)>(?=$|[\s,;])/g, '$1$2')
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

/**
 * One field of recipients: the addresses, and what is being typed among them. An
 * address that is edited leaves the list and becomes the text, in the same place,
 * so it is never there twice. What is saved is made from this and nothing else.
 */
export type Line = { before: string[]; text: string; after: string[] };
export const lineOf = (raw: string): Line => ({ before: addresses(raw), text: '', after: [] });
export const rawOf = ({ before, text, after }: Line) => addressInput(before, text, after).raw;
/**
 * After a key or a paste. What is finished becomes one of the addresses at once, also a wrong one: it is marked there and
 * never dropped. A name stays text, to look somebody up with. A key that was faster than the app comes with the text in
 * front that is an address by now (`taken`). Then the rest is `late`: the field still shows all of it and has to start over.
 */
export function typeInto(line: Line, text: string, taken = '') {
  const late = !!taken && text.startsWith(taken);
  const own = late ? text.slice(taken.length) : text;
  const typed = own.replace(/^[\s,;，；、]+/, '');
  const all = addresses(typed);
  // The comma in "Chen, Maya" <maya@example.com> is part of the name.
  const separated = /[,;，；、\n\r\t]/.test(typed.replace(/"[^"]*("|$)/g, ''));
  // Pasted, or filled in by the keyboard.
  const whole = own.length > line.text.length + 1 || /[\s>]$/.test(typed);
  const done = !!all.length && (separated || whole && all.every(validEmail));
  return {
    line: done ? { before: [...line.before, ...all], text: late ? ' ' : '', after: line.after } : { ...line, text: own || (late ? ' ' : '') },
    taken: done ? text : late ? taken : '', late,
  };
}
/** Stops typing: the text becomes one or more addresses where it is. */
export const leaveLine = (line: Line): Line => line.text
  ? { before: [...line.before, ...addresses(line.text), ...line.after], text: '', after: [] } : line;
/** Edits an address, counted without the text. What was being typed becomes an address first. */
export function editLine(line: Line, index: number): Line {
  const { before: all } = leaveLine({ ...line, text: line.text || ' ' });
  const at = index < line.before.length ? index : index + addresses(line.text).length;
  return { before: all.slice(0, at), text: all[at], after: all.slice(at + 1) };
}
export const removeFrom = ({ before, text, after }: Line, index: number): Line => ({
  before: before.filter((_, i) => i !== index), text, after: after.filter((_, i) => i !== index - before.length),
});

export type Lines = Record<keyof typeof fields, Line>;
// Which part of a draft was still being typed, for when its editor opens again
// after a lock. It is on the draft itself, so every copy ({ ...draft }) has it
// and it is gone when the draft is. JSON leaves a symbol out: it is never sent.
const typing = Symbol('typing');
type Typing = Recipients & { [typing]?: Lines };
export const keepLines = (draft: Typing, lines: Lines) => { draft[typing] = lines; };
/** A copy for saving, where nothing is being typed any more. */
export function finished<T extends Recipients>(draft: T): T {
  const copy: T & Typing = { ...draft };
  delete copy[typing];
  return copy;
}
/** The fields of an editor that opens. An address that was half typed is text again, not a wrong address. */
export function linesOf(draft: Typing): Lines {
  const last = draft[typing];
  const open = (key: keyof Lines) => last && normalizeRecipients(rawOf(last[key])) === normalizeRecipients(draft[key]) ? last[key] : lineOf(draft[key]);
  return { recipient: open('recipient'), cc: open('cc'), bcc: open('bcc') };
}

/** Which recipient is wrong, and why, for right under it.
 * `unfinished`: a saved draft may still lack recipients. Those it has must be right. */
export function recipientProblem(draft: Recipients, unfinished = false) {
  const seen = new Set<string>();
  if (!unfinished && !addresses(draft.recipient).length) return { field: 'recipient' as const, reason: t('Add a recipient in To.') };
  for (const field of Object.keys(fields) as (keyof Recipients)[]) {
    for (const address of addresses(draft[field])) {
      if (!validEmail(address)) return { field, address, reason: t('Check the spelling of this address.') };
      if (seen.has(address.toLowerCase())) return { field, address, reason: t('Use each recipient only once.') };
      seen.add(address.toLowerCase());
    }
  }
  return null;
}

/** The same without the address in sight. */
export function recipientError(draft: Recipients, unfinished = false) {
  const problem = recipientProblem(draft, unfinished);
  return problem && (problem.address && !validEmail(problem.address)
    ? t('Check the email addresses in {field}.', { field: fields[problem.field] }) : problem.reason);
}

/** The limits of an edited email. `before`: addresses it already had, which may stay outside the `domain`. */
export function limitProblem(draft: Recipients & { title: string; summary: string }, domain?: string, before: string[] = []):
  { field: keyof Recipients | 'title' | 'summary'; address?: string; reason: string } | null {
  if (draft.title.length > 1000 || draft.summary.length > 20000) {
    return { field: draft.title.length > 1000 ? 'title' : 'summary', reason: t('Use up to 1,000 characters for the subject and 20,000 for the message.') };
  }
  const all = (Object.keys(fields) as (keyof Recipients)[]).flatMap(field => addresses(draft[field]).map(address => ({ field, address })));
  if (all.length > 50) return { field: all[0].field, reason: t('Use up to 50 addresses in total.') };
  const outside = domain && all.find(({ address }) => !before.includes(address) && !address.endsWith('@' + domain));
  return outside ? { ...outside, reason: t('Use only @{domain} addresses in this workspace.', { domain }) } : null;
}

// Jose finds José, and half a Korean syllable the whole one.
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Worked out once for each person. There can be thousands in the phone's contacts, and every key goes through all of them.
const known = new WeakMap<Entry, { email: string; name: string; valid: boolean }>();
function termsOf(entry: Entry) {
  let terms = known.get(entry);
  if (!terms) {
    const email = entry.address.toLowerCase();
    known.set(entry, terms = { email, name: plain(entry.name), valid: validEmail(email) });
  }
  return terms;
}

/** Three people at most. `sources`: lists of them, the most likely first. In each, a name or address that starts with the query goes first.
 * An address that is typed out only comes back with whose it is. */
export function suggestions(sources: Entry[][], query: string, used: string[]) {
  const term = plain(query.trim());
  const seen = new Set(used.map(address => address.toLowerCase()));
  const matches: Entry[] = [];
  /** True once there are enough. */
  function take(entry: Entry, email: string) {
    if (!seen.has(email)) matches.push(entry);
    seen.add(email);
    return matches.length === 3;
  }
  for (const entries of sources) {
    const later: Entry[] = [];
    for (const entry of entries) {
      const { email, name, valid } = termsOf(entry);
      if (!valid || seen.has(email) || (email === term && !name)) continue;
      if (email.startsWith(term) || (' ' + name).includes(' ' + term)) {
        if (take(entry, email)) return matches;
      } else if (email.includes(term) || name.includes(term)) later.push(entry);
    }
    for (const entry of later) if (take(entry, termsOf(entry).email)) return matches;
  }
  return matches;
}
