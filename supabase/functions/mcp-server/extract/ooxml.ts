// ---------------------------------------------------------------------------
// Office Open XML: Word (.docx/.docm/.dotx), Excel (.xlsx/.xlsm/.xltx) and
// PowerPoint (.pptx/.pptm/.ppsx/.potx). Text only: macros (vbaProject.bin)
// are never read, embedded objects are not opened, formulas show their cached
// value.
// ---------------------------------------------------------------------------

import { attr, localName, parseRels, relsPathFor, resolvePartPath, walkXml } from "./xml.ts";
import { type ExtractOptions, type ExtractResult, LIMITS, TextSink, tidyText } from "./types.ts";
import { type ZipArchive } from "./zip.ts";

export type OoxmlKind = "docx" | "xlsx" | "pptx";

export function ooxmlKind(zip: ZipArchive): OoxmlKind | null {
  if (zip.has("word/document.xml")) return "docx";
  if (zip.has("xl/workbook.xml")) return "xlsx";
  if (zip.has("ppt/presentation.xml")) return "pptx";
  // Non-default part names: look at the content types.
  return null;
}

function result(format: string, sink: TextSink, units?: number, warnings: string[] = []): ExtractResult {
  const text = tidyText(sink.toString());
  return {
    outcome: text ? "ok" : "empty",
    format,
    text,
    truncated: sink.truncated,
    warnings: sink.truncated ? [...warnings, "Text was truncated to the size limit."] : warnings,
    images: [],
    ...(units !== undefined ? { units } : {}),
  };
}

// ── Word ──────────────────────────────────────────────────────────────────

/** Paragraph text of one WordprocessingML part. */
export function wordPartText(xml: string, sink: TextSink): void {
  let inText = false;
  let cellDepth = 0;
  walkXml(xml, {
    open(name, _attrs, selfClosing) {
      switch (name) {
        case "w:t":
          if (!selfClosing) inText = true;
          break;
        case "w:tab":
          return sink.push("\t");
        case "w:br":
        case "w:cr":
          return sink.push("\n");
        case "w:tc":
          cellDepth++;
          break;
      }
    },
    close(name) {
      switch (name) {
        case "w:t":
          inText = false;
          break;
        case "w:p":
          return sink.push(cellDepth > 0 ? " " : "\n");
        case "w:tc":
          cellDepth = Math.max(0, cellDepth - 1);
          return sink.push(" | ");
        case "w:tr":
          return sink.push("\n");
        case "w:tbl":
          return sink.push("\n");
      }
    },
    text(t) {
      if (inText) return sink.push(t);
    },
  });
}

export async function extractDocx(zip: ZipArchive, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const sink = new TextSink(maxChars);
  const main = await zip.readText("word/document.xml", opts.budget);
  if (main) wordPartText(main, sink);
  const extras: Array<[string, RegExp]> = [
    ["Headers and footers", /^word\/(header|footer)\d*\.xml$/],
    ["Footnotes", /^word\/footnotes\.xml$/],
    ["Endnotes", /^word\/endnotes\.xml$/],
    ["Comments", /^word\/comments\.xml$/],
  ];
  for (const [label, re] of extras) {
    if (sink.full) break;
    const parts = zip.entries.filter((e) => re.test(e.name));
    if (parts.length === 0) continue;
    const sub = new TextSink(maxChars);
    for (const p of parts) {
      const xml = await zip.readText(p.name, opts.budget);
      if (xml) wordPartText(xml, sub);
    }
    const t = tidyText(sub.toString());
    if (t) sink.push(`\n\n--- ${label} ---\n${t}\n`);
  }
  return result("docx", sink);
}

// ── Excel ─────────────────────────────────────────────────────────────────

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function isDateFormatCode(code: string): boolean {
  const stripped = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  return /[dy]/i.test(stripped) || (/m/i.test(stripped) && /[hs:]/i.test(stripped)) || /^m+$/i.test(stripped.trim());
}

function excelSerialToIso(serial: number): string {
  // 1900 date system (the 1904 flag is rare in mail attachments).
  const ms = Math.round((serial - 25569) * 86_400_000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  const iso = d.toISOString();
  return serial % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 19).replace("T", " ");
}

function columnIndex(ref: string): number {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c >= 65 && c <= 90) n = n * 26 + (c - 64);
    else if (c >= 97 && c <= 122) n = n * 26 + (c - 96);
    else break;
  }
  return n - 1;
}

export function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function parseSharedStrings(xml: string | null, cap: number): string[] {
  const out: string[] = [];
  if (!xml) return out;
  let cur: string[] | null = null;
  let inT = false;
  let inPhonetic = 0;
  walkXml(xml, {
    open(name, _a, selfClosing) {
      const ln = localName(name);
      if (ln === "si") cur = [];
      else if (ln === "rPh") inPhonetic++;
      else if (ln === "t" && !selfClosing) inT = true;
    },
    close(name) {
      const ln = localName(name);
      if (ln === "t") inT = false;
      else if (ln === "rPh") inPhonetic--;
      else if (ln === "si") {
        out.push((cur ?? []).join(""));
        cur = null;
        if (out.length >= cap) return false;
      }
    },
    text(t) {
      if (inT && cur && inPhonetic === 0) cur.push(t);
    },
  });
  return out;
}

function parseDateStyles(xml: string | null): Set<number> {
  const dateStyles = new Set<number>();
  if (!xml) return dateStyles;
  const custom = new Map<number, string>();
  let inCellXfs = false;
  let xfIndex = 0;
  walkXml(xml, {
    open(name, attrs) {
      const ln = localName(name);
      if (ln === "numFmt") {
        const id = Number(attr(attrs, "numFmtId"));
        const code = attr(attrs, "formatCode") ?? "";
        if (Number.isFinite(id)) custom.set(id, code);
      } else if (ln === "cellXfs") {
        inCellXfs = true;
      } else if (ln === "xf" && inCellXfs) {
        const id = Number(attr(attrs, "numFmtId") ?? "0");
        if (BUILTIN_DATE_FORMATS.has(id) || (custom.has(id) && isDateFormatCode(custom.get(id)!))) dateStyles.add(xfIndex);
        xfIndex++;
      }
    },
    close(name) {
      if (localName(name) === "cellXfs") inCellXfs = false;
    },
  });
  return dateStyles;
}

function sheetToCsv(
  xml: string,
  shared: string[],
  dateStyles: Set<number>,
  sink: TextSink,
): { rows: number; rowsCut: boolean; colsCut: boolean } {
  let rows = 0;
  let rowsCut = false;
  let colsCut = false;
  let row: string[] = [];
  let cellType = "";
  let cellStyle = -1;
  let cellCol = -1;
  let nextCol = 0;
  let value: string | null = null;
  let formula: string | null = null;
  let inV = false;
  let inF = false;
  let inIsT = false;
  let inlineText = "";
  walkXml(xml, {
    open(name, attrs, selfClosing) {
      const ln = localName(name);
      if (ln === "row") {
        row = [];
        nextCol = 0;
      } else if (ln === "c") {
        cellType = attr(attrs, "t") ?? "n";
        cellStyle = Number(attr(attrs, "s") ?? "-1");
        const ref = attr(attrs, "r");
        cellCol = ref ? columnIndex(ref) : nextCol;
        value = null;
        formula = null;
        inlineText = "";
      } else if (ln === "v" && !selfClosing) {
        inV = true;
        value = "";
      } else if (ln === "f" && !selfClosing) {
        inF = true;
        formula = "";
      } else if (ln === "t" && !selfClosing) {
        inIsT = true;
      }
    },
    close(name) {
      const ln = localName(name);
      if (ln === "v") inV = false;
      else if (ln === "f") inF = false;
      else if (ln === "t") inIsT = false;
      else if (ln === "c") {
        let out = "";
        if (cellType === "s") out = shared[Number(value)] ?? "";
        else if (cellType === "inlineStr") out = inlineText;
        else if (cellType === "b") out = value === "1" ? "TRUE" : value === "0" ? "FALSE" : (value ?? "");
        else if (value !== null && value !== "") {
          const num = Number(value);
          out = cellType === "n" && dateStyles.has(cellStyle) && Number.isFinite(num) ? excelSerialToIso(num) : value;
        } else if (formula) out = `=${formula}`;
        if (cellCol >= LIMITS.maxSheetCols) colsCut = true;
        else if (cellCol >= 0 && out !== "") {
          while (row.length < cellCol) row.push("");
          row[cellCol] = csvCell(out.replace(/\r\n?/g, "\n"));
        }
        nextCol = cellCol + 1;
      } else if (ln === "row") {
        if (row.length > 0 && row.some((v) => v !== "")) {
          if (rows >= LIMITS.maxSheetRows) {
            rowsCut = true;
            return false;
          }
          rows++;
          if (!sink.push(row.join(",") + "\n")) return false;
        }
      }
    },
    text(t) {
      if (inV) value = (value ?? "") + t;
      else if (inF) formula = (formula ?? "") + t;
      else if (inIsT) inlineText += t;
    },
  });
  return { rows, rowsCut, colsCut };
}

export async function extractXlsx(zip: ZipArchive, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const sink = new TextSink(maxChars);
  const warnings: string[] = [];
  const wbXml = await zip.readText("xl/workbook.xml", opts.budget);
  const rels = parseRels(await zip.readText(relsPathFor("xl/workbook.xml"), opts.budget));
  const sheets: Array<{ name: string; path: string; hidden: boolean }> = [];
  if (wbXml) {
    walkXml(wbXml, {
      open(name, attrs) {
        if (localName(name) !== "sheet") return;
        const rid = attr(attrs, "r:id") ?? attr(attrs, "relationships:id");
        const rel = rid ? rels.get(rid) : undefined;
        if (rel) {
          sheets.push({
            name: attr(attrs, "name") ?? `Sheet${sheets.length + 1}`,
            path: resolvePartPath("xl/workbook.xml", rel.target),
            hidden: (attr(attrs, "state") ?? "visible") !== "visible",
          });
        }
      },
    });
  }
  const shared = parseSharedStrings(await zip.readText("xl/sharedStrings.xml", opts.budget), 2_000_000);
  const dateStyles = parseDateStyles(await zip.readText("xl/styles.xml", opts.budget));
  let read = 0;
  for (const sheet of sheets) {
    if (sink.full) break;
    const xml = await zip.readText(sheet.path, opts.budget);
    if (xml === null) continue; // chart sheets and dialog sheets have no cells
    read++;
    sink.push(`## Sheet: ${sheet.name}${sheet.hidden ? " (hidden)" : ""}\n`);
    const r = sheetToCsv(xml, shared, dateStyles, sink);
    if (r.rows === 0) sink.push("(empty)\n");
    if (r.rowsCut) warnings.push(`Sheet "${sheet.name}": only the first ${LIMITS.maxSheetRows} rows are shown.`);
    if (r.colsCut) warnings.push(`Sheet "${sheet.name}": only the first ${LIMITS.maxSheetCols} columns are shown.`);
    sink.push("\n");
  }
  if (sheets.length > read && sink.full) warnings.push(`Read ${read} of ${sheets.length} sheets before the size limit.`);
  const res = result("xlsx", sink, read, warnings);
  // Sheets that only hold "(empty)" markers are empty.
  if (res.text.replace(/## Sheet: .*\n?|\(empty\)/g, "").trim() === "") res.outcome = "empty";
  return res;
}

// ── PowerPoint ────────────────────────────────────────────────────────────

function drawingText(xml: string, sink: TextSink): void {
  let inT = false;
  walkXml(xml, {
    open(name, _a, selfClosing) {
      const ln = localName(name);
      if (ln === "t" && !selfClosing && name.startsWith("a:")) inT = true;
      else if (ln === "br" && name.startsWith("a:")) return sink.push("\n");
    },
    close(name) {
      if (name === "a:t") inT = false;
      else if (name === "a:p") return sink.push("\n");
    },
    text(t) {
      if (inT) return sink.push(t);
    },
  });
}

export async function extractPptx(zip: ZipArchive, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const sink = new TextSink(maxChars);
  const presXml = await zip.readText("ppt/presentation.xml", opts.budget);
  const rels = parseRels(await zip.readText(relsPathFor("ppt/presentation.xml"), opts.budget));
  const slides: string[] = [];
  if (presXml) {
    walkXml(presXml, {
      open(name, attrs) {
        if (localName(name) !== "sldId") return;
        const rid = attr(attrs, "r:id");
        const rel = rid ? rels.get(rid) : undefined;
        if (rel) slides.push(resolvePartPath("ppt/presentation.xml", rel.target));
      },
    });
  }
  if (slides.length === 0) {
    // Fall back to file order.
    for (const e of zip.entries) if (/^ppt\/slides\/slide\d+\.xml$/.test(e.name)) slides.push(e.name);
    slides.sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]));
  }
  let n = 0;
  for (const slidePath of slides) {
    if (sink.full) break;
    n++;
    const xml = await zip.readText(slidePath, opts.budget);
    sink.push(`## Slide ${n}\n`);
    if (xml) drawingText(xml, sink);
    const slideRels = parseRels(await zip.readText(relsPathFor(slidePath), opts.budget));
    for (const rel of slideRels.values()) {
      if (!rel.type.endsWith("/notesSlide")) continue;
      const notesXml = await zip.readText(resolvePartPath(slidePath, rel.target), opts.budget);
      if (!notesXml) continue;
      const notes = new TextSink(20_000);
      drawingText(notesXml, notes);
      // Notes pages repeat the slide number placeholder; drop a lone number.
      const t = tidyText(notes.toString()).replace(/\n?^\d+$/m, "").trim();
      if (t) sink.push(`\nSpeaker notes:\n${t}\n`);
    }
    sink.push("\n");
  }
  return result("pptx", sink, n);
}
