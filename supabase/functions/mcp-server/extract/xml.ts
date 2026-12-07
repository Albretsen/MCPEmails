// ---------------------------------------------------------------------------
// A small, linear XML walker for office formats. It does not validate, build
// a tree or resolve external entities (so no XXE): it reports open tags, close
// tags and text runs in document order, and the caller keeps whatever state it
// needs. Every character is visited once. Returning false from a callback
// stops the walk (used when an output budget is full).
// ---------------------------------------------------------------------------

export interface XmlHandlers {
  open?(name: string, attrs: string, selfClosing: boolean): boolean | void;
  close?(name: string): boolean | void;
  text?(text: string): boolean | void;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeXmlEntities(s: string): string {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code > 0x10ffff) return m;
      try {
        return String.fromCodePoint(code);
      } catch {
        return m;
      }
    }
    return NAMED[body] ?? m;
  });
}

/** Value of one attribute in a raw attribute string, entity-decoded. */
export function attr(attrs: string, name: string): string | null {
  // Attribute names are matched exactly, including any prefix ("r:id").
  let from = 0;
  while (true) {
    const i = attrs.indexOf(name, from);
    if (i < 0) return null;
    const before = i === 0 ? " " : attrs[i - 1];
    let j = i + name.length;
    while (attrs[j] === " ") j++;
    if ((before === " " || before === "\t" || before === "\n" || before === "\r") && attrs[j] === "=") {
      j++;
      while (attrs[j] === " ") j++;
      const q = attrs[j];
      if (q === '"' || q === "'") {
        const end = attrs.indexOf(q, j + 1);
        if (end < 0) return null;
        return decodeXmlEntities(attrs.slice(j + 1, end));
      }
      return null;
    }
    from = i + name.length;
  }
}

/** Local name without namespace prefix: "w:t" -> "t". */
export function localName(name: string): string {
  const i = name.indexOf(":");
  return i < 0 ? name : name.slice(i + 1);
}

export function walkXml(xml: string, h: XmlHandlers): void {
  const n = xml.length;
  let i = 0;
  while (i < n) {
    const lt = xml.indexOf("<", i);
    const textEnd = lt < 0 ? n : lt;
    if (textEnd > i && h.text) {
      if (h.text(decodeXmlEntities(xml.slice(i, textEnd))) === false) return;
    }
    if (lt < 0) return;
    const c = xml[lt + 1];
    if (c === "!") {
      if (xml.startsWith("<![CDATA[", lt)) {
        const end = xml.indexOf("]]>", lt + 9);
        const stop = end < 0 ? n : end;
        if (h.text && h.text(xml.slice(lt + 9, stop)) === false) return;
        i = end < 0 ? n : end + 3;
      } else if (xml.startsWith("<!--", lt)) {
        const end = xml.indexOf("-->", lt + 4);
        i = end < 0 ? n : end + 3;
      } else {
        const end = xml.indexOf(">", lt);
        i = end < 0 ? n : end + 1;
      }
      continue;
    }
    if (c === "?") {
      const end = xml.indexOf("?>", lt);
      i = end < 0 ? n : end + 2;
      continue;
    }
    // Find the tag end, skipping '>' inside quoted attribute values.
    let j = lt + 1;
    let quote = "";
    while (j < n) {
      const ch = xml[j];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ">") break;
      j++;
    }
    if (j >= n) return;
    if (c === "/") {
      const name = xml.slice(lt + 2, j).trim();
      if (h.close && h.close(name) === false) return;
    } else {
      let body = xml.slice(lt + 1, j);
      const selfClosing = body.endsWith("/");
      if (selfClosing) body = body.slice(0, -1);
      let k = 0;
      while (k < body.length && !/[\s]/.test(body[k])) k++;
      const name = body.slice(0, k);
      const attrs = body.slice(k);
      if (h.open && h.open(name, attrs, selfClosing) === false) return;
      if (selfClosing && h.close && h.close(name) === false) return;
    }
    i = j + 1;
  }
}

/** Resolve a relationship target against the part that owns the .rels file. */
export function resolvePartPath(basePart: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const dir = basePart.includes("/") ? basePart.slice(0, basePart.lastIndexOf("/") + 1) : "";
  const parts = (dir + target).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  return out.join("/");
}

/** Id -> {target, type} from an OOXML .rels part. */
export function parseRels(xml: string | null): Map<string, { target: string; type: string }> {
  const rels = new Map<string, { target: string; type: string }>();
  if (!xml) return rels;
  walkXml(xml, {
    open(name, attrs) {
      if (localName(name) !== "Relationship") return;
      const id = attr(attrs, "Id");
      const target = attr(attrs, "Target");
      if (id && target && attr(attrs, "TargetMode") !== "External") rels.set(id, { target, type: attr(attrs, "Type") ?? "" });
    },
  });
  return rels;
}

/** The .rels path for a part: word/document.xml -> word/_rels/document.xml.rels */
export function relsPathFor(part: string): string {
  const i = part.lastIndexOf("/");
  return i < 0 ? `_rels/${part}.rels` : `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`;
}
