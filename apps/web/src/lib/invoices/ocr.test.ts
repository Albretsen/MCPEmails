import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import sharp from 'sharp';
import { enrichInvoice, type InvoiceCandidate } from './engine.ts';
import { extractOcrFields, invoiceText } from './ocr.ts';

const company = 'Example Company';
const image: InvoiceCandidate = {
  messageId: 'one', attachmentId: '0', filename: 'scan.png', contentType: 'image/png',
  hash: '', sender: 'supplier@example.test', date: '2026-01-11',
  kind: 'unknown', number: null, amount: null, currency: null, issueDate: null,
  confident: false, reason: 'image',
};

function page(lines = ['Invoice Number 123456', 'Invoice Date 2026-01-10', 'Bill to Example Company', 'Total USD 234.00']) {
  const text = lines.map((line, i) => `<text x="50" y="${100 + i * 100}">${line}</text>`).join('');
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="980" height="600">
    <rect width="100%" height="100%" fill="white"/><g font-family="sans-serif" font-size="40">${text}</g></svg>`));
}

// A one-page PDF containing just a JPEG. No text layer to extract.
function scannedPdf(jpeg: Buffer) {
  const draw = 'q 490 0 0 300 0 0 cm /Scan Do Q';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 490 300] /Resources << /XObject << /Scan 4 0 R >> >> /Contents 5 0 R >>',
    `<< /Type /XObject /Subtype /Image /Width 980 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n${jpeg.toString('latin1')}\nendstream`,
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  let xref = 'xref\n0 6\n0000000000 65535 f \n';
  objects.forEach((object, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  return Buffer.from(pdf + xref + `trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${pdf.length}\n%%EOF\n`, 'latin1');
}

test('local OCR enriches JPEG, PNG and raster PDF using only the verified mailbox attachment', async t => {
  const old = process.env;
  process.env = { ...old, NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-key' };
  t.after(() => { process.env = old; });
  const jpeg = await page().jpeg().toBuffer();
  const fixtures = [
    { contentType: 'image/png', bytes: await page().png().toBuffer() },
    { contentType: 'image/jpeg', bytes: jpeg },
    { contentType: 'application/pdf', bytes: scannedPdf(jpeg) },
  ];
  let index = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://example.invalid/functions/v1/mcp-server/invoice-collection');
    assert.equal(JSON.parse(String(init.body)).operation, 'read');
    return new Response(new Uint8Array(fixtures[index++].bytes));
  });
  for (const { contentType, bytes } of fixtures) {
    const input = { ...image, contentType, hash: createHash('sha256').update(bytes).digest('hex') };
    const result = await enrichInvoice({ workspaceId: 'w', userId: 'u', inboxId: 'i' }, input, company);
    assert.ok(result, contentType);
    assert.equal(result.kind, 'invoice');
    assert.equal(result.number, '123456');
    assert.equal(result.confident, false);
    assert.equal(result.reason, 'ocr_review');
    assert.deepEqual(Object.keys(result).sort(), Object.keys(input).sort());
    assert.ok(!JSON.stringify(result).includes(company));
  }
  assert.equal(index, 3);
});

test('only OCR candidates consume work and failed scans preserve only labelled review items', async () => {
  let reads = 0;
  const unavailable = async () => { reads++; throw new Error('private'); };
  const deadline = Date.now() + 5000;
  const known = { ...image, kind: 'invoice' as const };
  for (const reason of ['matched', 'locked', 'portal', 'email_body', 'incomplete']) {
    const item = { ...image, reason };
    assert.equal(await extractOcrFields(item, company, unavailable, deadline), item);
  }
  assert.equal(await extractOcrFields(image, company, unavailable, 0), null);
  assert.equal(reads, 0);
  assert.equal(await extractOcrFields(image, company, unavailable, deadline), null);
  assert.deepEqual(await extractOcrFields(known, company, unavailable, deadline), known);
  assert.equal(reads, 2);
  assert.equal(await invoiceText(Buffer.alloc(7 * 1024 * 1024), false, deadline), '');
  assert.equal(await invoiceText(Buffer.from('%PDF-'), true, Date.now() + 2), '');
  assert.equal(await extractOcrFields(image, company, () => page(['Holiday schedule']).png().toBuffer(), deadline), null);
  assert.equal(await extractOcrFields(known, company, () => page(['Invoice template']).png().toBuffer(), deadline), null);
});

test('every dashboard language has an installed offline OCR model and can read a mixed-language scan', async () => {
  const { default: models } = await import('./ocr-models.json', { with: { type: 'json' } });
  const { APP_LOCALES } = await import('../../i18n/reading-lang.mjs');
  assert.deepEqual(Object.keys(models).sort(), [...APP_LOCALES].sort());
  const bytes = await page().png().toBuffer();
  const text = await invoiceText(bytes, false, Date.now() + 15000, Object.keys(models) as (keyof typeof models)[]);
  assert.match(text, /123456/);
});
