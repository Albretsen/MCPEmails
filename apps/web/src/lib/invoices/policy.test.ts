import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  defaults,
  destinations,
  email,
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
  enabled: true,
  inboxIds: [inbox],
  company: 'Acme Ltd',
  mode: 'automatic',
  destinations: [{ type: 'email', value: address }],
};
const file = {
  sender: 'shop@example.test',
  kind: 'invoice',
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
