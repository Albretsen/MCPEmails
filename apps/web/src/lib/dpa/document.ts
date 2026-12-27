import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import type { SigningRecord } from './record.ts';

const ink = rgb(0.06, 0.11, 0.21);
const blue = rgb(0.13, 0.27, 0.84);
const muted = rgb(0.25, 0.32, 0.43);
const line = rgb(0.81, 0.85, 0.91);
const amber = rgb(0.54, 0.22, 0.02);
const previewBanner = 'NON-BINDING PREVIEW    /    NO SIGNATURES EXECUTED';

// Cache only the unmodified typeface. Each agreement embeds its own subset.
// The common WinAnsi case loads neither fontkit nor the CJK typeface.
let unicodeFont: Promise<Buffer> | undefined;
async function valueFont(doc: PDFDocument, regular: PDFFont, values: string[]) {
  const chars = [...values.join('')].map(c => c.codePointAt(0)!);
  const latin = new Set(regular.getCharacterSet());
  if (chars.every(cp => latin.has(cp))) return regular;
  const { default: fontkit } = await import('@pdf-lib/fontkit');
  doc.registerFontkit(fontkit);
  unicodeFont ??= readFile(join(process.cwd(), 'src/lib/dpa/NotoSansSC-Regular.ttf.gz'))
    .then(bytes => promisify(gunzip)(bytes))
    .catch(error => { unicodeFont = undefined; throw error; });
  const font = await doc.embedFont(await unicodeFont, { subset: true });
  const supported = new Set(font.getCharacterSet());
  // Never substitute a missing-glyph box in a legal name.
  if (!chars.every(cp => supported.has(cp))) throw new RangeError('Unsupported character in signing details');
  return font;
}

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let current = '';
  for (const c of text) {
    if (font.widthOfTextAtSize(current + c, size) > width) {
      // Pack tightly at the minimum size to fit even maximum-length CJK details.
      const space = size === 8.5 ? -1 : current.lastIndexOf(' ');
      const end = space > current.length / 2 ? space + 1 : current.length;
      lines.push(current.slice(0, end).trimEnd());
      current = current.slice(end);
    }
    current += c;
  }
  lines.push(current);
  return lines;
}

// The caller validates the signing record against its stored seal. The digest
// here is of the approved source bytes, before PDF serialization or annotations.
export async function agreementPdf(source: Uint8Array, record: SigningRecord): Promise<Uint8Array> {
  if (createHash('sha256').update(source).digest('hex') !== record.digest) {
    throw new Error('The agreement does not match the signed version');
  }
  const doc = await PDFDocument.load(source, { updateMetadata: false });
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const preview = record.preview !== false;
  const date = new Date(record.createdAt);
  const time = date.toISOString().replace('T', ' ').replace('Z', ' UTC');
  doc.setTitle((preview ? 'Non-binding preview' : 'Signed copy') + ' | MCPEmails DPA ' + record.version);
  doc.setModificationDate(date);
  doc.setSubject(record.id);

  // Leave the legal text and optional paper-signature table intact. Place a
  // cross-reference in the blank margin so it survives printing or detaching.
  const original = doc.getPages();
  const count = original.length + 1;
  const page = doc.addPage([595, 842]);
  for (const [i, sheet] of [...original, page].entries()) {
    const { width, height } = sheet.getSize();
    if (preview) {
      sheet.drawRectangle({ x: 0, y: height - 30, width, height: 30, color: rgb(1, 0.94, 0.84) });
      sheet.drawText(previewBanner, { x: 48, y: height - 19, font: bold, size: 9, color: amber });
    }
    if (i === count - 2) {
      const crossReference = preview ? 'The signature table is blank. See the unsigned sample on page ' :
        'The electronic signature certificate replaces the blank signature table. See page ';
      sheet.drawText(crossReference + count + '.', { x: 48, y: 39, font: bold, size: 9, color: preview ? amber : blue });
    }
    const note = preview ? 'Unsigned sample' : 'Electronic signatures';
    const footer = sheet === page
      ? 'MCPEmails    /    Data Processing Agreement    /    ' + record.version
      : note + '    /    See certificate on page ' + count + '    /    ' + record.id;
    sheet.drawText(footer, { x: 48, y: 23, font: regular, size: 8.5, color: muted });
    sheet.drawText((i + 1) + ' / ' + count, { x: width - 72, y: 23, font: bold, size: 9, color: muted });
  }

  const text = (s: string, x: number, y: number, size: number, font = regular, color = ink) =>
    page.drawText(s, { x, y, size, font, color });
  const section = (s: string, y: number) => {
    page.drawLine({ start: { x: 48, y: y + 18 }, end: { x: 547, y: y + 18 }, color: line, thickness: 0.8 });
    text(s, 48, y, 9, bold, blue);
  };

  text('MCPEmails', 48, 778, 16, bold, blue);
  text('DATA PROCESSING AGREEMENT    /    ' + record.version, 320, 779, 9, bold, muted);
  text(preview ? 'Signature certificate preview' : 'Electronic signature certificate', 48, 736, 24, bold);
  text(preview ? 'Sample only. Neither party has signed this agreement.' :
    'This certificate records both signatures for the preceding agreement. Its terms are unchanged.',
  48, 714, 11, regular, preview ? amber : muted);
  section('CUSTOMER    /    CONTROLLER', 674);
  const rows = [
    ['Legal name', record.company],
    ['Registered address', record.address],
    ['Representative', record.name],
    ['Job title', record.role],
    ['Account email', record.email],
    [preview ? 'Sample typed name' : 'Electronic signature', record.name],
  ];
  const face = await valueFont(doc, regular, rows.map(([, value]) => value));
  let y = 0;
  // Measure the whole block before drawing. Even a long unbroken address or
  // internationalized email must fit without covering the acceptance text.
  for (const size of [11.5, 10.5, 9.5, 8.5]) {
    const blocks = rows.map(([, value]) => wrap(value, face, size, 371));
    const leading = size * 1.35;
    const lines = blocks.flat().length;
    const gap = Math.min(16, (258 - lines * leading) / rows.length);
    if (gap < 4) continue;
    y = 649;
    blocks.forEach((block, i) => {
      text(rows[i][0], 48, y, 10, bold, muted);
      for (const value of block) {
        text(value, 175, y, size, face);
        y -= leading;
      }
      y -= gap;
    });
    break;
  }
  if (!y) throw new RangeError('Signing details exceed available space');

  for (const value of wrap(record.statement, regular, 11, 498)) {
    text(value, 48, y, 11);
    y -= 15;
  }
  if (y < 331) throw new RangeError('Signing statement exceeds available space');
  section('ALBRETSEN AS    /    PROCESSOR', y - 28);
  text(preview ? 'No countersignature issued' : 'Albretsen AS', 48, y - 52, 13, bold);
  text(preview ? 'The live service countersigns electronically on behalf of Albretsen AS.' :
    'Automatic electronic countersignature by Albretsen AS, Norway, organisation no. 938 702 373.',
  48, y - 70, 10.5, regular, muted);

  section(preview ? 'PREVIEW RECORD' : 'SIGNATURE RECORD', 223);
  text(preview ? 'Prepared' : 'Both signatures', 48, 201, 10, bold, muted);
  text(time, 175, 201, 10.5);
  text('Record ID', 48, 181, 10, bold, muted);
  text(record.id, 175, 181, 10.5, mono);
  text('Source PDF    /    SHA-256', 48, 154, 9.5, bold, muted);
  text(record.digest, 48, 138, 10, mono);
  text('Record seal    /    HMAC-SHA256', 48, 115, 9.5, bold, muted);
  text(record.seal, 48, 99, 10, mono);
  text('The seal authenticates the stored record. It does not certify personal identity or signing authority.',
    48, 65, 10, regular, muted);
  return doc.save();
}
