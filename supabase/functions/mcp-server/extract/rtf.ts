// ---------------------------------------------------------------------------
// RTF to plain text. A single linear pass over the control words: groups that
// are not body text (font and colour tables, stylesheets, pictures, embedded
// objects, any `\*` destination) are skipped, `\'hh` bytes are decoded with
// the document's code page, and `\uN` takes its Unicode value and skips the
// `\ucN` fallback characters. Embedded objects are never opened.
// ---------------------------------------------------------------------------

import { TextSink, tidyText } from "./types.ts";

const SKIP_DESTINATIONS = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "objdata", "themedata",
  "colorschememapping", "datastore", "latentstyles", "listtable", "listoverridetable",
  "rsidtbl", "generator", "xmlnstbl", "mmathPr", "fldinst", "filetbl", "revtbl",
  "header", "headerl", "headerr", "headerf", "footer", "footerl", "footerr", "footerf",
  "bkmkstart", "bkmkend", "pgdsctbl", "operator", "author", "company", "title",
]);

const SPECIAL: Record<string, string> = {
  par: "\n", line: "\n", sect: "\n\n", page: "\n\n", row: "\n", cell: " | ", tab: "\t",
  emdash: "—", endash: "–", bullet: "•", lquote: "‘", rquote: "’",
  ldblquote: "“", rdblquote: "”", emspace: " ", enspace: " ", qmspace: " ",
};

function decoderFor(codepage: number): TextDecoder {
  const label = codepage === 65001 ? "utf-8" : codepage === 10000 ? "macintosh" : `windows-${codepage}`;
  try {
    return new TextDecoder(label);
  } catch {
    return new TextDecoder("windows-1252");
  }
}

export function isRtf(bytes: Uint8Array): boolean {
  return bytes.length > 5 && bytes[0] === 0x7b && bytes[1] === 0x5c && bytes[2] === 0x72 && bytes[3] === 0x74 && bytes[4] === 0x66;
}

export function rtfToText(bytes: Uint8Array, maxChars: number): { text: string; truncated: boolean } {
  // RTF is 7-bit; latin1 maps bytes 1:1 to code units.
  const src = new TextDecoder("latin1").decode(bytes);
  const sink = new TextSink(maxChars);
  let decoder = decoderFor(1252);
  const stack: Array<{ skip: boolean; uc: number }> = [];
  let skip = false;
  let uc = 1;
  let pendingSkip = 0; // fallback chars to drop after \uN
  let hexBytes: number[] = [];

  const flushHex = () => {
    if (hexBytes.length) {
      if (!skip) sink.push(decoder.decode(new Uint8Array(hexBytes)));
      hexBytes = [];
    }
  };
  const emit = (s: string) => {
    if (skip) return;
    flushHex();
    sink.push(s);
  };

  const n = src.length;
  let i = 0;
  while (i < n && !sink.full) {
    const ch = src[i];
    if (ch === "{") {
      flushHex();
      stack.push({ skip, uc });
      i++;
      // `{\*\dest ...}` is an optional destination: skip it entirely.
      if (src.startsWith("\\*", i)) skip = true;
      continue;
    }
    if (ch === "}") {
      flushHex();
      const top = stack.pop();
      if (top) {
        skip = top.skip;
        uc = top.uc;
      }
      i++;
      continue;
    }
    if (ch === "\\") {
      const next = src[i + 1];
      if (next === "'" ) {
        const hex = parseInt(src.slice(i + 2, i + 4), 16);
        i += 4;
        if (pendingSkip > 0) {
          pendingSkip--;
          continue;
        }
        if (!Number.isNaN(hex) && !skip) hexBytes.push(hex);
        continue;
      }
      if (next === "\\" || next === "{" || next === "}") {
        if (pendingSkip > 0) pendingSkip--;
        else emit(next);
        i += 2;
        continue;
      }
      if (next === "~") {
        emit(" ");
        i += 2;
        continue;
      }
      if (next === "-" || next === "_") {
        if (next === "_") emit("-");
        i += 2;
        continue;
      }
      if (next === "\n" || next === "\r") {
        emit("\n");
        i += 2;
        continue;
      }
      // Control word: letters, optional signed number, optional space.
      let j = i + 1;
      while (j < n && /[a-zA-Z]/.test(src[j])) j++;
      const word = src.slice(i + 1, j);
      let k = j;
      if (src[k] === "-") k++;
      while (k < n && src[k] >= "0" && src[k] <= "9") k++;
      const numStr = src.slice(j, k);
      const param = numStr && numStr !== "-" ? parseInt(numStr, 10) : null;
      if (src[k] === " ") k++;
      i = k;
      if (!word) {
        i = j + 1;
        continue;
      }
      if (word === "u" && param !== null) {
        flushHex();
        if (!skip) emit(String.fromCharCode(param < 0 ? param + 65536 : param));
        pendingSkip = uc;
        continue;
      }
      if (word === "uc" && param !== null) {
        uc = param;
        continue;
      }
      if (word === "ansicpg" && param !== null) {
        decoder = decoderFor(param);
        continue;
      }
      if (word === "bin" && param !== null) {
        i += Math.max(0, param);
        continue;
      }
      if (SKIP_DESTINATIONS.has(word)) {
        skip = true;
        continue;
      }
      const special = SPECIAL[word];
      if (special !== undefined) emit(special);
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      i++;
      continue;
    }
    if (pendingSkip > 0) {
      pendingSkip--;
      i++;
      continue;
    }
    // Plain text run up to the next special character.
    let j = i;
    while (j < n && src[j] !== "\\" && src[j] !== "{" && src[j] !== "}" && src[j] !== "\r" && src[j] !== "\n") j++;
    emit(src.slice(i, j));
    i = j;
  }
  flushHex();
  return { text: tidyText(sink.toString()), truncated: sink.truncated };
}
