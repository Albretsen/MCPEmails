import { invoicePdf } from '../firstRun/scenarios.ts';
import { ending } from './kind.ts';
import type { OnBytes } from './server.ts';

// Development only: one file of every kind, made here so that none has to come with the app.
const text = (value: string) => new TextEncoder().encode(value);
function join(parts: Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
}

const table = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) byte = byte & 1 ? byte >>> 1 ^ 0xedb88320 : byte >>> 1;
  return byte;
});
const crc = (bytes: Uint8Array) => ~bytes.reduce((sum, byte) => sum >>> 8 ^ table[(sum ^ byte) & 255], -1);

/** A PNG with lines and dots one pixel wide, so that zooming in shows something new. Large enough to take a moment. */
function picture(width = 1440, height = 1080) {
  const pixels = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const line = x % 120 === 0 || y % 120 === 0, dot = x % 8 === 0 && y % 8 === 0;
    pixels[y * (width + 1) + x + 1] = line ? 3 : dot ? 2 : (Math.floor(x / 120) + Math.floor(y / 120)) % 2;
  }
  let a = 1, b = 0;
  for (const byte of pixels) { a = (a + byte) % 65521; b = (b + a) % 65521; }
  // Not compressed: blocks of at most 65535 bytes, and a sum over all of them.
  const blocks = [Uint8Array.of(0x78, 0x01)];
  for (let from = 0; from < pixels.length; from += 65535) {
    const part = pixels.subarray(from, from + 65535);
    const { length } = part;
    blocks.push(Uint8Array.of(from + length < pixels.length ? 0 : 1, length, length >> 8, ~length, ~length >> 8), part);
  }
  blocks.push(Uint8Array.of(b >> 8, b, a >> 8, a));
  const number = (value: number) => Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value);
  const chunk = (name: string, data: Uint8Array) => {
    const body = join([text(name), data]);
    return [number(data.length), body, number(crc(body))];
  };
  return join([Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10),
    ...chunk('IHDR', join([number(width), number(height), Uint8Array.of(8, 3, 0, 0, 0)])),
    ...chunk('PLTE', Uint8Array.of(0xe8, 0xf1, 0xfb, 0xc9, 0xdf, 0xf5, 0x2f, 0x6f, 0xb5, 0x12, 0x2b, 0x45)),
    ...chunk('IDAT', join(blocks)), ...chunk('IEND', new Uint8Array())]);
}

const make: Record<string, () => Uint8Array> = {
  png: picture,
  pdf: () => text(invoicePdf()),
  rtf: () => text('{\\rtf1\\ansi{\\fonttbl{\\f0 Helvetica;}}\\f0\\fs40\\b Notes\\b0\\par\\fs28 The prints arrive on \\i Thursday\\i0 .\\par}'),
  // Nothing of this may run or load: the word Blocked stays, and no picture comes.
  html: () => text('<h1>Newsletter</h1><p id="a">Blocked</p><script>document.getElementById("a").textContent = "A script ran"</script>' +
    '<img src="https://example.com/picture.png" alt="A picture from the internet"><p><a href="https://example.com">A link</a></p>'),
  csv: () => text('Size,Price\n50 x 70 cm,120\n70 x 100 cm,180\n'),
  txt: () => text('Hi,\n\nThe prints arrive on Thursday, at Bj\u00f8rk & S\u00f8n.\n'),
  zip: () => join([text('PK\u0005\u0006'), new Uint8Array(18)]),
};
const made = new Map<string, Uint8Array>();
/** What is in a sample file, by its ending. */
export function sampleBytes(name: string) {
  const type = ending(name);
  if (!make[type]) return text(name);
  if (!made.has(type)) made.set(type, make[type]());
  return made.get(type)!;
}
export const sampleFile = (name: string) => ({ name, bytes: /^Too large/.test(name) ? 45_000_000 : sampleBytes(name).length });
export const everyKind = ['Photo from the first floor, seen from the street on a clear day.png', 'Invoice.pdf', 'Notes.rtf', 'Newsletter.html', 'Prices.csv', 'Read me.txt', 'Drawings.zip'];
export const troubles = ['Invoice.pdf.exe', 'Fails.pdf', 'Opens the second time.pdf', 'Too large.mov'];

const tried = new Set<string>();
/** Sends one the way the server does, piece by piece. */
export async function sendSample(name: string, { signal, onBytes }: { signal?: AbortSignal; onBytes?: OnBytes }) {
  if (/^Fails/.test(name) || /second time/.test(name) && !tried.has(name)) {
    tried.add(name);
    throw Object.assign(new Error('Sample'), { status: 503 });
  }
  if (/^Too large/.test(name)) return { status: 'too_large' };
  const bytes = sampleBytes(name);
  for (let from = 0; from < bytes.length; from += 65536) {
    await new Promise(done => setTimeout(done, 60));
    if (signal?.aborted) throw new Error('Stopped');
    onBytes?.(bytes.subarray(from, from + 65536), bytes.length);
  }
  return undefined;
}
