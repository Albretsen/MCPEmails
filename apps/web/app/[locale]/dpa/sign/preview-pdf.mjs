// Loaded only on request in the staging browser. The approved PDF remains
// intact, including the blank signature fields. The additional page records
// the rehearsal and cannot be mistaken for an executed agreement.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const ink = rgb(0.05, 0.13, 0.27);
const blue = rgb(0.13, 0.26, 0.78);
const muted = rgb(0.28, 0.34, 0.44);
const amber = rgb(0.52, 0.23, 0.05);
const mask = 'NON-BINDING PREVIEW    /    NO SIGNATURES EXECUTED';
const left = 50;
const width = 492;
const size = 12;

function linesOf(value, measure) {
  const lines = [];
  let line = '';
  for (const char of value) {
    if (measure(line + char) > width) {
      const space = line.lastIndexOf(' ');
      const split = space > line.length / 2 ? space + 1 : line.length;
      lines.push(line.slice(0, split).trimEnd());
      line = line.slice(split);
    }
    line += char;
  }
  lines.push(line);
  return lines;
}

// WinAnsi covers most European names. Use installed browser fonts for all
// other scripts without uploading a name or downloading fonts at runtime.
async function drawValue(doc, page, font, value, y) {
  const measure = (line) => font.widthOfTextAtSize(line, size);
  try {
    font.encodeText(value);
  } catch {
    const canvas = document.createElement('canvas');
    const scale = 3;
    canvas.width = width * scale;
    canvas.height = 19 * scale;
    const context = canvas.getContext('2d');
    context.scale(scale, scale);
    context.fillStyle = '#0b2445';
    context.font = size + 'px system-ui, sans-serif';
    for (const line of linesOf(value, (text) => context.measureText(text).width)) {
      context.clearRect(0, 0, width, 19);
      context.fillText(line, 0, 14, width);
      const img = await doc.embedPng(canvas.toDataURL('image/png'));
      page.drawImage(img, { x: left, y: y - 5, width, height: 19 });
      y -= 18;
    }
    return y;
  }
  for (const line of linesOf(value, measure)) {
    page.drawText(line, { x: left, y, font, size, color: ink });
    y -= 18;
  }
  return y;
}

export async function previewPdf(bytes, version, details) {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle('Non-binding preview | MCPEmails DPA ' + version);
  const page = doc.insertPage(0, [595, 842]);
  const text = (value, y, size, color = ink, face = font) =>
    page.drawText(value, { x: left, y, font: face, size, color });

  text('MCPEmails     /     DATA PROCESSING AGREEMENT     /     ' + version, 760, 10, blue, bold);
  text('Signing preview', 709, 27, ink, bold);
  text('Sample only. Neither party has signed this copy.', 681, 13, amber, bold);
  text('The uncompleted agreement follows this page. This preview changes no terms.', 659, 11, muted);
  let y = 610;
  for (const [label, value] of [
    ['CUSTOMER', details.company],
    ['REGISTERED ADDRESS', details.address],
    ['REPRESENTATIVE', details.name],
    ['JOB TITLE', details.role],
    ['SAMPLE TYPED SIGNATURE', details.name],
  ]) {
    text(label, y, 9, muted, bold);
    y = await drawValue(doc, page, font, value, y - 21) - 20;
  }
  if (y < 125) throw new Error('Preview fields exceed the available space');
  page.drawLine({ start: { x: left, y }, end: { x: left + width, y }, thickness: 1, color: rgb(.82, .86, .93) });
  text('PROCESSOR SIGNATURE', y - 30, 9, muted, bold);
  text('No countersignature issued', y - 51, 12, ink);
  text('Preview created ' + new Date().toISOString().slice(0, 10) + ' (UTC)', 52, 10, muted);

  const pages = doc.getPages();
  pages.forEach((part, i) => {
    const { width: w, height: h } = part.getSize();
    part.drawRectangle({ x: 0, y: h - 33, width: w, height: 33, color: rgb(1, .95, .88) });
    part.drawText(mask, { x: left, y: h - 21, size: 9, font: bold, color: amber });
    part.drawText((i + 1) + ' / ' + pages.length, { x: w - 78, y: h - 21, size: 9, font: bold, color: amber });
  });
  return doc.save();
}
