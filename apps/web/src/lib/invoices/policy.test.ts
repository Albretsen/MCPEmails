import { invoiceCsv, invoiceFilter, recurring } from './bookkeeping.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  defaults,
  destinations,
  destinationsFor,
  email,
  invoiceLanguages,
  nextMonday,
  previewDates,
  validateSettings,
  type Settings,
} from './policy.ts';
import { open, seal, fingerprint } from './store.ts';
import type { InvoiceCandidate } from './engine.ts';

const inbox = '11111111-1111-1111-1111-111111111111';
const address = 'receipts@example.test';
const settings: Settings = {
  ...defaults,
  ocrLanguages: ['en'],
  enabled: true,
  inboxIds: [inbox],
  company: 'Acme Ltd',
  mode: 'automatic',
  destinations: [{ type: 'email', value: address }],
};
const file = {
  sender: 'shop@example.test',
  kind: 'invoice' as const,
  attachmentId: '1',
  confident: true,
  reason: 'matched',
} as InvoiceCandidate;

test('automatic exports require explicit verification, a company and an eligible plan', () => {
  assert.throws(() => validateSettings(settings, 'free', [address], []));
  assert.throws(() => validateSettings(settings, 'personal', [], []));
  assert.throws(() => validateSettings({ ...settings, company: ' ' }, 'personal', [address], []));
  assert.deepEqual(validateSettings(settings, 'personal', [address], []), settings);
  const multi: Settings = {
    ...settings,
    destinations: [...settings.destinations, { type: 'onedrive', value: 'Invoices' }],
  };
  assert.throws(() => validateSettings(multi, 'personal', [address], ['onedrive']));
  assert.throws(() => validateSettings(multi, 'business', [address], []));
  assert.deepEqual(validateSettings(multi, 'business', [address], ['onedrive']), multi);
});
test('reject header injection, paths and duplicate destinations', () => {
  for (const v of ['a@example.test\r\nBcc:remote@example.test', 'A <a@example.test>', 'a@b.test,c@d.test'])
    assert.throws(() => email(v));
  for (const value of ['..', '/root', 'x\\y', 'a:b', 'x\n'])
    assert.throws(() => destinations([{ type: 'google_drive', value }]));
  assert.throws(() => destinations([...settings.destinations, ...settings.destinations]));
});
test('a trusted supplier cannot bypass uncertainty or duplicate checks', () => {
  const s = { ...settings, trustedSenders: [file.sender] };
  assert.equal(classify(file, s, false, false).status, 'ready');
  assert.equal(classify(file, s, false, true).status, 'review');
  assert.equal(classify({ ...file, confident: false }, s, false, false).status, 'review');
  assert.equal(classify({ ...file, sender: address }, s, false, false).status, 'review');
  assert.equal(classify({ ...file, kind: 'credit' }, s, false, false).status, 'skipped');
  assert.equal(classify(file, { ...s, excludedSenders: [file.sender] }, false, false).status, 'skipped');
  assert.equal(classify(file, { ...s, mode: 'review' }, false, false).status, 'review');
});
test('preview date bounds use inclusive UTC days, weekly runs roll to next Monday', () => {
  const now = new Date('2026-12-13T11:00:00Z');
  assert.equal(previewDates('2026-11-14', '2026-12-13', 'free', now).until, now.toISOString());
  assert.throws(() => previewDates('2026-11-13', '2026-12-13', 'free', now));
  assert.throws(() => previewDates('2026-11-31', '2026-12-13', 'personal', now));
  assert.equal(nextMonday(now), '2026-12-14T00:00:00.000Z');
  assert.equal(nextMonday(new Date(nextMonday(now))), '2026-12-21T00:00:00.000Z');
});
test('ciphertext and fingerprints are tenant scoped', () => {
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
  const payload = seal('a', file);
  assert.ok(!payload.includes(file.sender));
  assert.deepEqual(open('a', payload), file);
  assert.throws(() => open('b', payload));
  assert.notEqual(fingerprint('a', file.sender), fingerprint('b', file.sender));
});


const entry = {
  id: inbox,
  inboxId: inbox,
  supplier: 'Nord Café',
  sender: 'accounts@shop.example',
  kind: 'invoice' as const,
  amount: '1.234,50',
  currency: 'NOK',
  status: 'review',
  delivered: [],
  sourceType: 'attachment',
  issueDate: '2026-01-31',
  filename: 'file.pdf',
  number: 'AB-982',
  receivedAt: '2026-02-01T01:00:00+01:00',
  updatedAt: '',
  reason: 'image',
  hasFile: true,
};
test('search matches supplier, sender, number and local amounts within the UTC receipt month', () => {
  for (const q of ['nord cafe', 'Café', 'shop.example', 'AB982', '1,234.50', '1234,50', '1 234,50']) {
    assert.ok(invoiceFilter(encodeURIComponent(q), '2026-02')(entry), q);
  }
  assert.ok(!invoiceFilter('Nord', '2026-01')(entry));
  assert.ok(!invoiceFilter('unknown', '')(entry));
  assert.throws(() => invoiceFilter('%', ''));
  assert.throws(() => invoiceFilter('', '2026-13'));
  assert.throws(() => invoiceFilter('a'.repeat(81), ''));
});
test('export safely quotes values, neutralizes formulas and matches archive names', () => {
  const bytes = invoiceCsv([
    { item: { ...entry, supplier: '\t=SUM(1,2)', number: 'A"4\nB' }, filename: 'abc-file.pdf' },
  ]);
  assert.deepEqual([...bytes.slice(0, 3)], [239, 187, 191]);
  const rows = new TextDecoder().decode(bytes).split('\r\n');
  assert.equal(rows.length, 3);
  assert.ok(rows[1].startsWith('"\'=SUM(1,2)"'));
  assert.ok(rows[1].includes('"A""4 B"'));
  assert.ok(rows[1].includes('"1234.50","NOK"'));
  assert.ok(rows[1].endsWith('"abc-file.pdf"'));
});
test('recurring alerts need three consistent months and a grace period, clear when received', () => {
  const seed = (now: string, excluded: string[] = []) => {
    const h = recurring(new Date(now), excluded);
    for (const receivedAt of ['2025-10-04', '2025-11-05', '2025-12-04']) h.add({ ...entry, receivedAt });
    return h;
  };
  assert.deepEqual(seed('2026-01-08').missing(), []);
  assert.deepEqual(seed('2026-01-09', [entry.sender]).missing(), []);
  const h = seed('2026-01-09');
  h.add({ ...entry, status: 'duplicate', receivedAt: '2025-11-05' });
  h.add({ ...entry, kind: 'receipt', receivedAt: '2026-01-05' });
  assert.deepEqual(h.missing(), [{ supplier: entry.sender, month: '2026-01', expectedDay: 4 }]);
  h.add({ ...entry, receivedAt: '2026-01-05' });
  assert.deepEqual(h.missing(), []);
  const frequent = seed('2026-01-09');
  frequent.add({ ...entry, receivedAt: '2025-11-07' });
  assert.deepEqual(frequent.missing(), []);
  const end = recurring(new Date('2028-03-05'), []);
  for (const receivedAt of ['2027-11-30', '2027-12-31', '2028-01-31']) end.add({ ...entry, receivedAt });
  assert.deepEqual(end.missing(), [{ supplier: entry.sender, month: '2028-02', expectedDay: 29 }]);
});
test('body summaries and OCR cannot be automated even if marked confident', () => {
  for (const item of [
    { ...file, attachmentId: 'body' },
    { ...file, reason: 'ocr_review' },
    { ...file, reason: 'image' },
    { ...file, reason: 'unverified_sender' },
  ]) {
    assert.equal(classify(item, settings, false, false).status, 'review');
  }
});

test('OCR language choices survive settings validation and reject unrecognized model names', () => {
  const ocrLanguages = ['nb', 'ja', 'es'] as const;
  assert.deepEqual(validateSettings({ ...settings, ocrLanguages: [...ocrLanguages] }, 'pro', [address], []).ocrLanguages, ocrLanguages);
  assert.deepEqual(invoiceLanguages(undefined), ['en']);
  assert.deepEqual(invoiceLanguages(['de', 'de', 'nb']), ['de', 'nb']);
  for (const value of [[], null, 'eng', ['no'], ['zh', 4], ['__proto__'], ['../eng'], ['en+ita']]) {
    assert.throws(() => invoiceLanguages(value));
  }
});

test('retain three decimal currency amounts in exports and search', () => {
  const item = { ...entry, currency: 'KWD', amount: '35,750' };
  assert.ok(invoiceFilter('35.750', '')(item));
  assert.ok(!invoiceFilter('35750', '')(item));
  const csv = new TextDecoder().decode(invoiceCsv([{ item, filename: 'source.pdf' }]));
  assert.ok(csv.includes('"35.750","KWD"'));
});

test('billing aliases are explicit, bounded names and legacy configurations still work', () => {
  const validate = (companyAliases: string[]) =>
    validateSettings({ ...settings, companyAliases }, 'pro', [address], []);
  assert.deepEqual(validate(['  Alternate Ltd ']).companyAliases, ['Alternate Ltd']);
  for (const aliases of [[''], ['A\nB'], ['Example', 'EXAMPLE'], ['a'.repeat(161)], Array(21).fill('Ltd')])
    assert.throws(() => validate(aliases));
  assert.equal(classify({ ...file, kind: 'refund' }, settings, false, false).status, 'skipped');
  assert.equal(classify({ ...file, kind: 'refund' }, { ...settings, refunds: true }, false, false).status, 'ready');
});

test('exact supplier rules constrain kinds and recipients without relaxing safety checks', () => {
  const other = { type: 'email' as const, value: 'other@example.test' };
  const rule = { sender: file.sender.toUpperCase(), kinds: ['refund' as const], destinations: [other] };
  const validate = (rules = [rule]) => validateSettings({
    ...settings, destinations: [...settings.destinations, other], supplierRules: rules,
  }, 'pro', [address, other.value], []);
  const s = validate();
  const refund = { ...file, kind: 'refund' as const };
  assert.deepEqual(destinationsFor(s, file.sender), [other]);
  assert.deepEqual(destinationsFor(s, address), s.destinations);
  assert.equal(classify(file, s, false, false).status, 'skipped');
  assert.equal(classify(refund, s, false, false).status, 'ready');
  assert.equal(classify({ ...file, sender: 'x' + file.sender }, s, false, false).status, 'review');
  assert.equal(classify(refund, { ...s, trustedSenders: [address] }, false, false).status, 'review');
  assert.equal(classify(refund, { ...s, excludedSenders: [file.sender] }, false, false).status, 'skipped');
  assert.equal(classify({ ...refund, confident: false }, s, false, false).status, 'review');
  assert.throws(() => validate([rule, { ...rule, sender: file.sender }]));
  assert.throws(() => validate([{ ...rule, destinations: [] }]));
  assert.throws(() => validate([{ ...rule, destinations: [{ ...other, value: file.sender }] }]));
  assert.throws(() => validate([{ ...rule, kinds: [] }]));
});
