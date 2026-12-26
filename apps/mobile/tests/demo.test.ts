import assert from 'node:assert/strict';
import test from 'node:test';
import { addressParts, stackAddresses } from '../src/approval/addressUtils.ts';
import { invoicePdf, scenarios } from '../src/firstRun/scenarios.ts';

test('each demo has a distinct question and action', () => {
  assert.equal(new Set(scenarios.map(item => item.question)).size, 4);
  assert.deepEqual(scenarios.map(item => item.id), ['reply', 'summary', 'invoice', 'followup']);
});

test('sample invoice is a self-contained PDF with correct byte offsets', () => {
  const pdf = invoicePdf();
  assert.equal(Buffer.byteLength(pdf), pdf.length);
  const xref = Number(pdf.split('startxref\n')[1].split('\n')[0]);
  const table = pdf.slice(xref).split('\n');
  assert.equal(table[0], 'xref');
  table.slice(3, 9).forEach((entry, i) => {
    assert.ok(pdf.slice(Number(entry.slice(0, 10))).startsWith((i + 1) + ' 0 obj'));
  });
  assert.match(pdf, /Fictional invoice/);
  assert.doesNotMatch(pdf, /JavaScript|Launch|OpenAction|https?:/);
});

test('approval addresses use the full row on compact screens or with large text', () => {
  assert.equal(stackAddresses(375, 1), false);
  assert.equal(stackAddresses(375, 1.2), true);
  assert.equal(stackAddresses(430, 1.8), true);
  assert.equal(stackAddresses(320, 2.5), true);
});

test('a large address goes on below after its @ or a dot, without changing a single character', () => {
  assert.deepEqual(addressParts('alex@example.com'), ['alex@', 'example.com']);
  assert.deepEqual(addressParts('a.lee@example.com, b@example.org'), ['a.lee@', 'example.com, ', 'b@', 'example.org']);
  for (const raw of ['Maya Chen · maya@example.com', 'Alex+sales@example.org, Sam@example.net', 'bad@@example.org', 'a@b.org; c@d.com']) {
    assert.equal(addressParts(raw).join(''), raw);
  }
});
