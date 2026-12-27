import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { decodePDFRawStream, PDFArray, PDFDocument, type PDFPage, PDFRawStream } from 'pdf-lib';
import { agreementPdf } from './document.ts';
import type { SigningRecord } from './record.ts';

const source = readFileSync(new URL('../../../public/legal/mcpemails-dpa-2026-12-27.pdf', import.meta.url));
const record: SigningRecord = {
  id: '0d5cea61-daba-47e6-86a0-ae0398a2de83',
  createdAt: '2026-12-27T12:04:00.000Z',
  email: 'signer@example.test',
  company: 'Example Co',
  address: '1 Sample Road, Paris',
  name: 'René Example',
  role: 'Director',
  version: '2026-12-27',
  digest: createHash('sha256').update(source).digest('hex'),
  seal: 'c'.repeat(64),
  preview: true,
  statement: 'I have read and agree to the standard DPA and sign electronically as the authorized representative of the customer named above.',
};

function streams(page: PDFPage) {
  const contents = page.node.Contents();
  const entries = contents instanceof PDFArray ? contents.asArray() : [contents];
  return entries.map(ref => {
    const stream = page.doc.context.lookup(ref);
    assert.ok(stream instanceof PDFRawStream);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
  });
}

// Our Helvetica and Courier text runs use WinAnsi hex strings.
function annotations(page: PDFPage) {
  return [...streams(page).join('').matchAll(/<([0-9A-F]+)> Tj/g)]
    .map(match => Buffer.from(match[1], 'hex').toString('latin1')).join(' ');
}

test('preview preserves each approved page and marks the entire copy unsigned', async () => {
  const original = await PDFDocument.load(source);
  const sample = await PDFDocument.load(await agreementPdf(source, record));
  const pages = sample.getPages();
  assert.equal(pages.length, original.getPageCount() + 1);
  original.getPages().forEach((page, i) => {
    const retained = streams(pages[i]);
    for (const content of streams(page)) assert.ok(retained.includes(content));
  });
  for (const page of pages) assert.match(annotations(page), /NON-BINDING PREVIEW/);
  assert.match(annotations(pages.at(-2)!), /unsigned sample on page 8/);
  const certificate = annotations(pages.at(-1)!);
  assert.match(certificate, /No countersignature issued/);
  assert.doesNotMatch(certificate, /Automatic electronic countersignature/);
});

test('executed copy records both signatures, statement and source digest reproducibly', async () => {
  const executed = { ...record, preview: false };
  const first = await agreementPdf(source, executed);
  assert.deepEqual(first, await agreementPdf(source, executed));
  const pages = (await PDFDocument.load(first)).getPages();
  for (const page of pages) assert.doesNotMatch(annotations(page), /preview/i);
  assert.match(annotations(pages.at(-2)!), /replaces the blank signature table/);
  const text = annotations(pages.at(-1)!);
  for (const part of [record.id, record.company, record.name, record.address, record.role, record.email,
    record.digest, record.seal, record.statement, 'Automatic electronic countersignature by Albretsen AS']) {
    assert.ok(text.includes(part), part);
  }
});

test('mixed scripts and maximum field lengths fit on a single certificate with a subset font', async () => {
  const multilingual = { ...record, company: '株式会社'.repeat(22), address: '上海市'.repeat(60),
    name: '김한솔 張 Łukasz Østerås', role: '사'.repeat(70), email: '張'.repeat(241) + '@example.test' };
  const bytes = await agreementPdf(source, multilingual);
  const sample = await PDFDocument.load(bytes);
  assert.equal(sample.getPageCount(), 8);
  assert.ok(bytes.length < source.length + 100_000);
  assert.deepEqual(bytes, await agreementPdf(source, multilingual));
});

test('fontkit can use short subset glyph offsets without silently losing glyph outlines', () => {
  // For a short loca table, fontkit stores glyph offsets divided by two.
  // Even one odd-length glyph corrupts later glyphs despite correct extraction.
  const ttf = gunzipSync(readFileSync(new URL('./NotoSansSC-Regular.ttf.gz', import.meta.url)));
  for (let i = 12; i < 12 + 16 * ttf.readUInt16BE(4); i += 16) {
    if (ttf.toString('ascii', i, i + 4) !== 'loca') continue;
    const start = ttf.readUInt32BE(i + 8);
    const end = start + ttf.readUInt32BE(i + 12);
    for (let j = start; j < end; j += 4) assert.equal(ttf.readUInt32BE(j) % 2, 0);
    return;
  }
  assert.fail('Missing glyph locations');
});

test('a different underlying agreement or an unprintable name cannot yield a signed PDF', async () => {
  await assert.rejects(agreementPdf(source, { ...record, digest: 'a'.repeat(64) }), /does not match/);
  await assert.rejects(agreementPdf(source, { ...record, name: 'Example 🦉' }), RangeError);
});
