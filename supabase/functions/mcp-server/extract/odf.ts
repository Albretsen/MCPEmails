// ---------------------------------------------------------------------------
// OpenDocument (.odt/.ods/.odp and templates) and EPUB. Both are zip files
// with an XML manifest; text only.
// ---------------------------------------------------------------------------

import { stripHtmlToText } from "../text-extract.ts";
import { attr, localName, resolvePartPath, walkXml } from "./xml.ts";
import { type ExtractOptions, type ExtractResult, LIMITS, TextSink, tidyText } from "./types.ts";
import { type ZipArchive } from "./zip.ts";
import { csvCell } from "./ooxml.ts";

export type OdfKind = "odt" | "ods" | "odp" | "odg";

const MIME_TO_KIND: Record<string, OdfKind> = {
  "application/vnd.oasis.opendocument.text": "odt",
  "application/vnd.oasis.opendocument.text-template": "odt",
  "application/vnd.oasis.opendocument.text-master": "odt",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "application/vnd.oasis.opendocument.spreadsheet-template": "ods",
  "application/vnd.oasis.opendocument.presentation": "odp",
  "application/vnd.oasis.opendocument.presentation-template": "odp",
  "application/vnd.oasis.opendocument.graphics": "odg",
};

/** "odt" etc. from the archive's `mimetype` entry, or null when not ODF. */
export async function odfKind(zip: ZipArchive): Promise<OdfKind | "epub" | null> {
  const e = zip.get("mimetype");
  if (!e || e.size > 200) return zip.has("content.xml") ? "odt" : null;
  const mime = new TextDecoder().decode(await zip.read(e)).trim();
  if (mime === "application/epub+zip") return "epub";
  return MIME_TO_KIND[mime] ?? (zip.has("content.xml") ? "odt" : null);
}

export async function extractOdf(zip: ZipArchive, kind: OdfKind, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const sink = new TextSink(maxChars);
  const xml = await zip.readText("content.xml", opts.budget);
  const warnings: string[] = [];
  let units = 0;
  if (xml) {
    let cellDepth = 0;
    let cell: string[] = [];
    let cellRepeat = 1;
    let row: string[] = [];
    let rowsInTable = 0;
    let rowsCut = false;
    let paraDepth = 0;
    walkXml(xml, {
      open(name, attrs, selfClosing) {
        switch (name) {
          case "table:table":
            if (kind === "ods") {
              units++;
              rowsInTable = 0;
              return sink.push(`## Sheet: ${attr(attrs, "table:name") ?? `Sheet${units}`}\n`);
            }
            return sink.push("\n");
          case "table:table-row":
            row = [];
            break;
          case "table:table-cell":
          case "table:covered-table-cell":
            cellDepth++;
            cell = [];
            cellRepeat = Math.max(1, Math.min(Number(attr(attrs, "table:number-columns-repeated") ?? "1") || 1, LIMITS.maxSheetCols));
            break;
          case "text:p":
          case "text:h":
            if (!selfClosing) paraDepth++;
            break;
          case "draw:page":
            if (kind === "odp" || kind === "odg") {
              units++;
              return sink.push(`\n## Slide ${units}\n`);
            }
            break;
          case "presentation:notes":
            return sink.push("\nSpeaker notes:\n");
          case "text:tab":
            return pushText("\t");
          case "text:line-break":
            return pushText("\n");
          case "text:s": {
            const c = Math.min(Number(attr(attrs, "text:c") ?? "1") || 1, 100);
            return pushText(" ".repeat(c));
          }
        }
      },
      close(name) {
        switch (name) {
          case "text:p":
          case "text:h":
            paraDepth = Math.max(0, paraDepth - 1);
            return pushText(cellDepth > 0 ? " " : "\n");
          case "table:table-cell":
          case "table:covered-table-cell": {
            cellDepth = Math.max(0, cellDepth - 1);
            const v = cell.join("").trim();
            for (let i = 0; i < cellRepeat && row.length < LIMITS.maxSheetCols; i++) row.push(v);
            break;
          }
          case "table:table-row": {
            while (row.length && row[row.length - 1] === "") row.pop();
            if (row.length === 0) break;
            if (kind === "ods") {
              if (rowsInTable >= LIMITS.maxSheetRows) {
                rowsCut = true;
                break;
              }
              rowsInTable++;
              return sink.push(row.map(csvCell).join(",") + "\n");
            }
            return sink.push(row.join(" | ") + "\n");
          }
        }
      },
      text(t) {
        if (paraDepth > 0) return pushText(t);
      },
    });
    if (rowsCut) warnings.push(`Only the first ${LIMITS.maxSheetRows} rows of each sheet are shown.`);

    // Inside a table cell, text goes to the cell; otherwise to the output.
    function pushText(t: string): boolean {
      if (cellDepth > 0) {
        cell.push(t);
        return true;
      }
      return sink.push(t);
    }
  }
  const text = tidyText(sink.toString());
  return {
    outcome: text.replace(/## (Sheet|Slide).*\n?/g, "").trim() ? "ok" : "empty",
    format: kind,
    text,
    truncated: sink.truncated,
    warnings: sink.truncated ? [...warnings, "Text was truncated to the size limit."] : warnings,
    images: [],
    ...(units ? { units } : {}),
  };
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export async function extractEpub(zip: ZipArchive, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const sink = new TextSink(maxChars);
  const container = await zip.readText("META-INF/container.xml", opts.budget);
  let opfPath: string | null = null;
  if (container) {
    walkXml(container, {
      open(name, attrs) {
        if (localName(name) === "rootfile" && !opfPath) opfPath = attr(attrs, "full-path");
      },
    });
  }
  const order: string[] = [];
  if (opfPath) {
    const opf = await zip.readText(opfPath, opts.budget);
    if (opf) {
      const manifest = new Map<string, string>();
      const spine: string[] = [];
      let title = "";
      let inTitle = false;
      walkXml(opf, {
        open(name, attrs, selfClosing) {
          const ln = localName(name);
          if (ln === "item") {
            const id = attr(attrs, "id");
            const href = attr(attrs, "href");
            // The EPUB 3 navigation document repeats the table of contents.
            if (id && href && !/\bnav\b/.test(attr(attrs, "properties") ?? "")) manifest.set(id, resolvePartPath(opfPath!, safeDecode(href)));
          } else if (ln === "itemref") {
            const idref = attr(attrs, "idref");
            if (idref && attr(attrs, "linear") !== "no") spine.push(idref);
          } else if (ln === "title" && !selfClosing && !title) inTitle = true;
        },
        close(name) {
          if (localName(name) === "title") inTitle = false;
        },
        text(t) {
          if (inTitle) title += t;
        },
      });
      if (title.trim()) sink.push(`# ${title.trim()}\n\n`);
      for (const id of spine) {
        const p = manifest.get(id);
        if (p) order.push(p);
      }
    }
  }
  if (order.length === 0) {
    for (const e of zip.entries) if (/\.x?html?$/i.test(e.name)) order.push(e.name);
  }
  let chapters = 0;
  for (const path of order) {
    if (sink.full) break;
    const html = await zip.readText(path, opts.budget);
    if (!html) continue;
    // The <head> holds a <title> that repeats the chapter heading.
    const t = stripHtmlToText(html.replace(/<head[\s>][\s\S]*?<\/head>/i, "")).trim();
    if (!t) continue;
    chapters++;
    sink.push(t + "\n\n");
  }
  const text = tidyText(sink.toString());
  return {
    outcome: text ? "ok" : "empty",
    format: "epub",
    text,
    truncated: sink.truncated,
    warnings: sink.truncated ? ["Text was truncated to the size limit."] : [],
    images: [],
    units: chapters,
  };
}
