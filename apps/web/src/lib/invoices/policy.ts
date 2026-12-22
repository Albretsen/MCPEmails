import ocrModels from './ocr-models.json' with { type: 'json' };
import type { InvoiceCandidate, InvoiceDestination } from './engine.ts';

import { destinationLimit, plans } from './limits.ts';

export { plans };
export type Plan = keyof typeof plans;
export type OcrLanguage = keyof typeof ocrModels;

export function invoiceLanguages(input: unknown): OcrLanguage[] {
  if (input === undefined) return ['en'];
  requireInput(
    Array.isArray(input) && input.length > 0 && input.length <= Object.keys(ocrModels).length &&
    input.every(code => typeof code === 'string' && Object.hasOwn(ocrModels, code)),
    'Choose supported invoice languages.',
  );
  return [...new Set(input)];
}

type DocumentKind = Exclude<InvoiceCandidate['kind'], 'unknown'>;
export type SupplierRule = {
  sender: string;
  kinds: DocumentKind[];
  destinations: InvoiceDestination[];
};
export type Settings = {
  companyAliases?: string[];
  refunds?: boolean;
  supplierRules?: SupplierRule[];
  ocrLanguages?: OcrLanguage[];
  inboxIds: string[];
  mode: 'review' | 'automatic' | 'collect';
  frequency: 'weekly' | 'immediate';
  company: string;
  enabled: boolean;
  receipts: boolean;
  creditNotes: boolean;
  monthlySummary: boolean;
  destinations: InvoiceDestination[];
  trustedSenders: string[];
  excludedSenders: string[];
};
export const defaults: Settings = {
  inboxIds: [],
  mode: 'review',
  frequency: 'immediate',
  company: '',
  companyAliases: [],
  refunds: false,
  supplierRules: [],
  enabled: false,
  receipts: false,
  creditNotes: false,
  monthlySummary: false,
  destinations: [],
  trustedSenders: [],
  excludedSenders: [],
};
export class InputError extends Error {}
export function requireInput(condition: unknown, message = 'Invalid request.'): asserts condition {
  if (!condition) throw new InputError(message);
}
export function email(input: unknown) {
  requireInput(
    typeof input === 'string' &&
      input.length <= 254 &&
      !input.includes('..') &&
      /^[a-z0-9_+%-][a-z0-9_.+%-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(input),
    'Check the email address.',
  );
  return input.toLowerCase();
}
export function ids(input: unknown, max = 25): string[] {
  requireInput(
    Array.isArray(input) &&
      input.length &&
      input.length <= max &&
      input.every((x) => typeof x === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x)),
  );
  return [...new Set(input)];
}
export function destinations(input: unknown): InvoiceDestination[] {
  requireInput(
    Array.isArray(input) && input.length <= destinationLimit,
    `Choose up to ${destinationLimit} destinations.`,
  );
  const result = input.map((d) => {
    requireInput(d && ['email', 'google_drive', 'onedrive'].includes(d.type));
    if (d.type === 'email') return { type: d.type, value: email(d.value) };
    requireInput(
      typeof d.value === 'string' &&
        /^[^.][^/\\:*?"<>|]{0,79}$/u.test(d.value) &&
        !/[\p{Cc}/\\:*?"<>|]/u.test(d.value) &&
        d.value === d.value.trim(),
      'Check the folder name.',
    );
    return { type: d.type, value: d.value };
  });
  requireInput(
    new Set(result.map((d) => JSON.stringify(d))).size === result.length,
    'Remove duplicate destinations.',
  );
  return result;
}
export function companyAliases(input: unknown = []) {
  requireInput(Array.isArray(input) && input.length <= 20, 'Choose up to 20 billing aliases.');
  const values = input.map((v) => {
    requireInput(typeof v === 'string' && v.trim().length >= 3 && v.length <= 160 &&
      !/[\p{Cc}\p{Cf}]/u.test(v), 'Check each billing alias.');
    return v.trim();
  });
  requireInput(new Set(values.map(v => v.toLowerCase())).size === values.length, 'Remove duplicate aliases.');
  return values;
}

function supplierRules(input: unknown = [], targets: InvoiceDestination[]): SupplierRule[] {
  requireInput(Array.isArray(input) && input.length <= 100, 'Choose up to 100 supplier rules.');
  const rules = input.map((rule) => {
    requireInput(rule && Array.isArray(rule.kinds) && rule.kinds.length > 0 && rule.kinds.length <= 4 &&
      rule.kinds.every((k: unknown) => typeof k === 'string' && ['invoice', 'receipt', 'credit', 'refund'].includes(k)) &&
      new Set(rule.kinds).size === rule.kinds.length, 'Check each supplier document selection.');
    const subset = destinations(rule.destinations);
    requireInput(subset.length && subset.every(d => targets.some(t => t.type === d.type && t.value === d.value)),
      'Choose configured destinations for each supplier.');
    return { sender: email(rule.sender), kinds: rule.kinds, destinations: subset };
  });
  requireInput(new Set(rules.map(r => r.sender)).size === rules.length, 'Use one rule per sender.');
  return rules;
}

export function destinationsFor(settings: Settings, sender: string) {
  return settings.supplierRules?.find(r => r.sender === sender.toLowerCase())?.destinations ?? settings.destinations;
}

export function validateSettings(s: Settings, plan: Plan, verified: string[], cloud: string[]) {
  requireInput(
    s &&
      typeof s === 'object' &&
      ['automatic', 'review', 'collect'].includes(s.mode) &&
      ['weekly', 'immediate'].includes(s.frequency) &&
      typeof s.company === 'string' &&
      s.company.length <= 160 &&
      (s.refunds === undefined || typeof s.refunds === 'boolean') &&
      [s.enabled, s.receipts, s.creditNotes, s.monthlySummary ?? false].every((v) => typeof v === 'boolean'),
  );
  const targets = destinations(s.destinations);
  requireInput(plan !== 'free' || !s.enabled, 'Choose a paid plan to enable collection.');
  requireInput(plan !== 'personal' || targets.length <= 1, 'Personal includes one destination.');
  if (s.enabled && s.mode === 'automatic') {
    requireInput(s.company.trim().length >= 3 && targets.length, 'Enter your company and a destination.');
    requireInput(
      targets.every((d) => d.type !== 'email' || verified.includes(d.value)),
      'Confirm each automatic email destination.',
    );
  }
  requireInput(
    targets.every((d) => d.type === 'email' || cloud.includes(d.type)),
    'Connect your storage account first.',
  );
  const senders = (values: string[]) => {
    requireInput(Array.isArray(values) && values.length <= 200);
    return [...new Set(values.map(email))];
  };
  return {
    inboxIds: ids(s.inboxIds, 10),
    ocrLanguages: invoiceLanguages(s.ocrLanguages),
    mode: s.mode,
    frequency: s.frequency,
    company: s.company.trim(),
    companyAliases: companyAliases(s.companyAliases),
    supplierRules: supplierRules(s.supplierRules, targets),
    refunds: s.refunds ?? false,
    enabled: s.enabled,
    receipts: s.receipts,
    creditNotes: s.creditNotes,
    monthlySummary: s.monthlySummary ?? false,
    trustedSenders: senders(s.trustedSenders),
    excludedSenders: senders(s.excludedSenders),
    destinations: targets,
  };
}
export function previewDates(from: unknown, to: unknown, plan: Plan, now = new Date()) {
  const parse = (v: unknown) => {
    requireInput(
      typeof v === 'string' &&
        /^\d{4}-\d\d-\d\d$/.test(v) &&
        Number.isFinite(Date.parse(v)) &&
        new Date(v).toISOString().startsWith(v),
      'Check the scan dates.',
    );
    return Date.parse(v);
  };
  const day = 86400000;
  const start = parse(from),
    end = parse(to);
  const today = Math.floor(+now / day) * day;
  requireInput(
    start <= end && end <= today && start >= today - (plans[plan].historyDays - 1) * day,
    'Choose dates within your plan history.',
  );
  return {
    since: new Date(start).toISOString(),
    until: new Date(Math.min(+now, end + day - 1)).toISOString(),
  };
}
export function classify(item: InvoiceCandidate, s: Settings, preview: boolean, similar: boolean) {
  const sender = item.sender.toLowerCase();
  if (s.excludedSenders.includes(sender)) return { status: 'skipped', reason: 'excluded' };
  const rule = s.supplierRules?.find(r => r.sender === sender);
  if (rule ? item.kind !== 'unknown' && !rule.kinds.includes(item.kind) :
    (item.kind === 'receipt' && !s.receipts) || (item.kind === 'credit' && !s.creditNotes) ||
    (item.kind === 'refund' && !s.refunds))
    return { status: 'skipped', reason: 'disabled_kind' };
  if (similar) return { status: 'review', reason: 'possible_duplicate' };
  if (
    item.attachmentId === 'body' ||
    item.reason !== 'matched' ||
    !item.confident ||
    !item.attachmentId ||
    item.kind === 'unknown'
  )
    return { status: 'review', reason: item.reason };
  if ((s.supplierRules?.length && !rule) || (s.trustedSenders.length && !s.trustedSenders.includes(sender)))
    return { status: 'review', reason: 'unverified_sender' };
  if (s.mode === 'review' && !preview) return { status: 'review', reason: item.reason };
  return { status: 'ready', reason: preview ? 'preview' : item.reason };
}
export function nextMonday(now: Date) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + ((8 - now.getUTCDay()) % 7 || 7)),
  ).toISOString();
}
