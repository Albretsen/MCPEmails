import assert from 'node:assert/strict';
import test from 'node:test';
import { invoicePdf, scenarios } from '../src/firstRun/scenarios.ts';

test('each demo has a distinct question and action', () => {
  assert.equal(new Set(scenarios.map(item => item.question)).size, 4);
  assert.deepEqual(scenarios.map(item => item.id), ['summary', 'invoice', 'followup', 'reply']);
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
