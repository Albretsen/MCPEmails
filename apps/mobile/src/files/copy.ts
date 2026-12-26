// What the viewer is given in place of a web page or a text: the same words, made
// safe and readable. Everything here works on bytes, because the file can be in
// any encoding, and only the viewer finds out in which.

const ascii = (text: string) => Uint8Array.from(text, letter => letter.charCodeAt(0));
const utf8 = (text: string) => new TextEncoder().encode(text);
const mark = [0xef, 0xbb, 0xbf];
const marked = (bytes: Uint8Array) => mark.every((value, i) => bytes[i] === value);

function joined(...parts: (Uint8Array | number[])[]) {
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { whole.set(part, at); at += part.length; }
  return whole;
}

/** UTF-16 is the one encoding where a tag isn't written with its own letters. Null: something else. */
function wide(bytes: Uint8Array) {
  const little = bytes[0] === 0xff && bytes[1] === 0xfe;
  if (!little && !(bytes[0] === 0xfe && bytes[1] === 0xff)) return null;
  const units: string[] = [];
  for (let at = 2; at + 1 < bytes.length; at += 8192) {
    const part: number[] = [];
    for (let i = at; i < Math.min(at + 8192, bytes.length - 1); i += 2)
      part.push(little ? bytes[i] | bytes[i + 1] << 8 : bytes[i] << 8 | bytes[i + 1]);
    units.push(String.fromCharCode(...part));
  }
  return utf8(units.join(''));
}

/** `plain`: only letters every encoding writes the same way. */
function encoding(bytes: Uint8Array): 'plain' | 'utf-8' | 'other' {
  let more = 0, seen = false;
  for (const byte of bytes) {
    if (more) {
      if ((byte & 0xc0) !== 0x80) return 'other';
      more--;
    } else if (byte > 0x7f) {
      more = byte >= 0xc2 && byte <= 0xdf ? 1 : (byte & 0xf0) === 0xe0 ? 2 : byte >= 0xf0 && byte <= 0xf4 ? 3 : -1;
      if (more < 0) return 'other';
      seen = true;
    }
  }
  return more ? 'other' : seen ? 'utf-8' : 'plain';
}

// No scripts, and nothing from the internet: a page would tell its sender that it
// was opened, when and from where. Not even a picture. The styles in it stay.
const guard = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'\">";

// Without this a page is drawn for a desk and shrunk to the phone. A page that says something else itself, later on, still decides.
const narrow = '<meta name="viewport" content="width=device-width">';

const lower = (byte: number) => byte >= 0x41 && byte <= 0x5a ? byte | 0x20 : byte;
const at = (bytes: Uint8Array, start: number, word: Uint8Array) => {
  for (let i = 0; i < word.length; i++) if (lower(bytes[start + i]) !== word[i]) return false;
  return true;
};
const equiv = ascii('http-equiv'), link = ascii('<link');
const says = /^\s*=\s*["']?\s*content-type/i;

/**
 * A web page for the viewer. The policy stops everything a page can load, but not a
 * page that sends the reader on, and not a link that only has an address looked up.
 * Those two are made unreadable, letter for letter.
 */
export function pageCopy(file: Uint8Array) {
  const bytes = wide(file) ?? file.slice();
  for (let i = 0; i < bytes.length; i++) {
    // One old Japanese encoding switches in the middle of a word with this. It could split the words looked for here.
    if (bytes[i] === 0x1b) bytes[i] = 0x20;
    else if (lower(bytes[i]) === equiv[0] && at(bytes, i, equiv)) {
      if (!says.test(String.fromCharCode(...bytes.subarray(i + equiv.length, i + equiv.length + 40)))) bytes[i] = 0x78;
    } else if (bytes[i] === link[0] && at(bytes, i, link)) bytes[i + 1] = 0x78;
  }
  const start = ascii('<!doctype html>' + guard + narrow);
  // With the mark nobody has to guess, and a wrong word about it in the page doesn't count.
  return marked(bytes) ? joined(mark, start, bytes.subarray(3)) : encoding(bytes) === 'utf-8' ? joined(mark, start, bytes) : joined(start, bytes);
}

/** A text whose encoding the viewer would guess wrong, with the mark that names it. Null: it reads well as it is. */
export function textCopy(file: Uint8Array) {
  return !marked(file) && encoding(file) === 'utf-8' ? joined(mark, file) : null;
}

// How texts were saved before UTF-8, by the language of the phone.
const older: Record<string, string> = { ja: 'shift_jis', ko: 'euc-kr', zh: 'gb18030' };
const codes: Record<number, Uint8Array> = { 0x26: ascii('&amp;'), 0x3c: ascii('&lt;'), 0x3e: ascii('&gt;') };

/** A text as a page, for Android, whose viewer for pages can also zoom and find the encoding. */
export function textPage(file: Uint8Array, language: string, colors: { ink: string; page: string }) {
  const bytes = wide(file) ?? (marked(file) ? file.subarray(3) : file);
  const parts: Uint8Array[] = [];
  let from = 0;
  for (let i = 0; i < bytes.length; i++) {
    const code = codes[bytes[i]];
    if (!code) continue;
    parts.push(bytes.subarray(from, i), code);
    from = i + 1;
  }
  return joined(ascii('<!doctype html>' + guard + '<meta charset="' + (encoding(bytes) === 'other' ? older[language] ?? 'windows-1252' : 'utf-8') +
    '"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:16px;font:16px/1.5 sans-serif;' +
    `white-space:pre-wrap;overflow-wrap:anywhere;color:${colors.ink};background:${colors.page}}</style><body>`), ...parts, bytes.subarray(from));
}
