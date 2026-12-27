/**
 * The text primitives of newsletters: escaping, a small linear HTML reader
 * (shared by the layout and the checks) and the Markdown subset.
 *
 * Everything here is fed by a stranger's text, so nothing scans the same input
 * twice: brackets are matched in one pass and emphasis with a stack.
 */

// ── Escaping ────────────────────────────────────────────────────────────────

export function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * Breaks up what a platform would run as template code (`*|`, `{{`, `[[`, ...)
 * with a zero-width non-joiner: a reader sees the same characters.
 */
export function neutralizeTags(value: string): string {
  return value.replace(/\*(?=\|)|\|(?=\*)|\{(?=[{%$#])|\[(?=\[)/g, "$&\u200c");
}

export const TEMPLATE_SYNTAX = /\*\||\|\*|\{[{%$#]|\[\[/;

/** A link address as written into `href`. Never a script, never template code. */
export function safeHref(raw: string): string {
  // deno-lint-ignore no-control-regex
  const url = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch { /* a stray % stays as typed */ }
  if (TEMPLATE_SYNTAX.test(decoded)) return "#";
  const scheme = /^[a-z][a-z0-9+.-]*:/i.exec(url)?.[0].toLowerCase();
  // http is kept so that the checks can refuse it by name.
  if (scheme && !["https:", "http:", "mailto:", "tel:"].includes(scheme)) return "#";
  return url.replace(/[ "<>{}|\[\]\\`^]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"));
}

export function isHttpsUrl(url: string): boolean {
  return /^https:\/\/[^\s/?#]/i.test(url.trim());
}

// ── Reading HTML ────────────────────────────────────────────────────────────

export type HtmlToken =
  | { type: "text"; value: string }
  | { type: "comment"; value: string }
  /** `content` is set for elements whose inside is not markup (script, style, ...). */
  | { type: "start"; name: string; attrs: [string, string][]; content?: string }
  | { type: "end"; name: string };

export const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "keygen", "link", "meta", "param", "source", "track", "wbr",
]);
const RAW_TAGS = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"]);

const SPACE = /[ \t\n\r\f]/;

/** Tokenizes the way a browser does, closely enough to rebuild from. Linear. */
export function tokenize(html: string): HtmlToken[] {
  const out: HtmlToken[] = [];
  const lower = html.replace(/[A-Z]+/g, (run) => run.toLowerCase());
  const n = html.length;
  let i = 0;
  const text = (value: string) => {
    if (value) out.push({ type: "text", value });
  };
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      text(html.slice(i));
      break;
    }
    text(html.slice(i, lt));
    i = lt;
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      out.push({ type: "comment", value: html.slice(i + 4, end === -1 ? n : end) });
      i = end === -1 ? n : end + 3;
      continue;
    }
    const marker = html[i + 1] ?? "";
    const closing = marker === "/";
    if (marker === "!" || marker === "?" || (closing && !/[a-z]/i.test(html[i + 2] ?? ""))) {
      const end = html.indexOf(">", i);
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (!closing && !/[a-z]/i.test(marker)) {
      text("<");
      i += 1;
      continue;
    }
    let p = i + (closing ? 2 : 1);
    const nameStart = p;
    while (p < n && !SPACE.test(html[p]) && html[p] !== "/" && html[p] !== ">") p++;
    const name = lower.slice(nameStart, p);
    const attrs: [string, string][] = [];
    let closed = false;
    while (p < n) {
      while (p < n && (SPACE.test(html[p]) || html[p] === "/")) p++;
      if (html[p] === ">") {
        p++;
        closed = true;
        break;
      }
      if (p >= n) break;
      const a = p;
      p++; // a leading "=" belongs to the name
      while (p < n && !SPACE.test(html[p]) && html[p] !== "=" && html[p] !== ">" && html[p] !== "/") p++;
      const attr = lower.slice(a, p);
      while (p < n && SPACE.test(html[p])) p++;
      let value = "";
      if (html[p] === "=") {
        p++;
        while (p < n && SPACE.test(html[p])) p++;
        const quote = html[p];
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, p + 1);
          value = html.slice(p + 1, end === -1 ? n : end);
          p = end === -1 ? n : end + 1;
        } else {
          const s = p;
          while (p < n && !SPACE.test(html[p]) && html[p] !== ">") p++;
          value = html.slice(s, p);
        }
      }
      attrs.push([attr, value]);
    }
    i = p;
    if (!closed) break; // the input ends inside a tag: a browser drops it
    if (closing) {
      out.push({ type: "end", name });
      continue;
    }
    if (name === "plaintext") break;
    if (!RAW_TAGS.has(name)) {
      out.push({ type: "start", name, attrs });
      continue;
    }
    const needle = `</${name}`;
    let end = lower.indexOf(needle, i);
    while (end !== -1 && !/^[ \t\n\r\f/>]?$/.test(html[end + needle.length] ?? "")) {
      end = lower.indexOf(needle, end + 1);
    }
    out.push({ type: "start", name, attrs, content: html.slice(i, end === -1 ? n : end) });
    out.push({ type: "end", name });
    const gt = end === -1 ? -1 : html.indexOf(">", end);
    i = gt === -1 ? n : gt + 1;
  }
  return out;
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", zwnj: "\u200c", zwj: "\u200d", shy: "\u00ad",
  colon: ":", semi: ";", sol: "/", lpar: "(", rpar: ")", lbrace: "{", rbrace: "}", lcub: "{", rcub: "}",
  lsqb: "[", rsqb: "]", verbar: "|", ast: "*", commat: "@", period: ".", comma: ",", dollar: "$", num: "#",
  percnt: "%", Tab: "\t", NewLine: "\n", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "\u2014", ndash: "–",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»", bull: "•", middot: "·", euro: "€",
  pound: "£", deg: "°", times: "×",
  aring: "å", Aring: "Å", oslash: "ø", Oslash: "Ø", aelig: "æ", AElig: "Æ", auml: "ä", Auml: "Ä", ouml: "ö",
  Ouml: "Ö", uuml: "ü", Uuml: "Ü", szlig: "ß", eacute: "é", Eacute: "É", egrave: "è", agrave: "à",
  ccedil: "ç", ntilde: "ñ", aacute: "á", iacute: "í", oacute: "ó", uacute: "ú",
};

export function decodeEntities(value: string): string {
  if (!value.includes("&")) return value;
  return value.replace(/&(#[xX][0-9a-fA-F]{1,6};?|#[0-9]{1,7};?|[a-zA-Z][a-zA-Z0-9]{1,31};)/g, (match, body: string) => {
    if (body[0] !== "#") {
      const name = body.slice(0, -1);
      return Object.hasOwn(NAMED, name) ? NAMED[name] : match;
    }
    const hex = body[1] === "x" || body[1] === "X";
    const code = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\ufffd";
  });
}

export function attr(attrs: [string, string][], name: string): string | null {
  const found = attrs.find((a) => a[0] === name);
  return found ? decodeEntities(found[1]) : null;
}

// ── Markdown ────────────────────────────────────────────────────────────────

export type Block =
  | { type: "heading"; level: 1 | 2; text: string }
  | { type: "paragraph"; lines: string[] }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "quote"; blocks: Block[] }
  | { type: "rule" };

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}>[ \t]?/;
const ITEM = /^[ \t]*(?:([-*+•])|(\d{1,9})[.)])[ \t]+(.*)$/;

export function parseBlocks(source: string, inQuote = false): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let open: { type: "paragraph"; lines: string[] } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      open = null;
      continue;
    }
    const heading = HEADING.exec(line);
    const item = ITEM.exec(line);
    if (heading) {
      let text = heading[2].trimEnd();
      let end = text.length;
      while (end > 0 && text[end - 1] === "#") end--;
      if (end < text.length && (end === 0 || text[end - 1] === " ")) text = text.slice(0, end).trimEnd();
      blocks.push({ type: "heading", level: heading[1].length === 1 ? 1 : 2, text });
    } else if (RULE.test(line)) {
      blocks.push({ type: "rule" });
    } else if (!inQuote && QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(lines[i++].replace(QUOTE, ""));
      i--;
      blocks.push({ type: "quote", blocks: parseBlocks(inner.join("\n"), true) });
    } else if (item && !(open && item[2] && item[2] !== "1")) {
      // A numbered line inside a paragraph only starts a list at 1: "13. februar" wraps.
      const ordered = !!item[2];
      const last = blocks[blocks.length - 1];
      const list = !open && last?.type === "list" && last.ordered === ordered
        ? last
        : { type: "list" as const, ordered, items: [] as string[] };
      if (list !== last) blocks.push(list);
      list.items.push(item[3].trim());
    } else if (!open && /^[ \t]+\S/.test(line) && blocks[blocks.length - 1]?.type === "list" && lines[i - 1]?.trim()) {
      const list = blocks[blocks.length - 1] as { items: string[] };
      list.items[list.items.length - 1] += "\n" + line.trim();
    } else {
      if (!open) blocks.push(open = { type: "paragraph", lines: [] });
      open.lines.push(line.trim());
      continue;
    }
    open = null;
  }
  return blocks;
}

export interface InlineHooks {
  /** `inner` is already HTML. */
  link(href: string, inner: string): string;
  /** `url` is empty when there is no picture yet. */
  image(url: string, alt: string): string;
}

export type InlineNode =
  | { type: "text"; value: string }
  | { type: "delim"; mark: string; canOpen: boolean; canClose: boolean; tag?: string }
  | { type: "link"; href: string; label: InlineNode[] }
  | { type: "image"; url: string; alt: string };

/** For each opening character, where its partner is. One pass. */
function pairs(s: string, open: string, close: string): Map<number, number> {
  const found = new Map<number, number>();
  const stack: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === open) stack.push(i);
    else if (s[i] === close && stack.length) found.set(stack.pop()!, i);
  }
  return found;
}

const PUNCTUATION = /[!-/:-@[-`{-~]/;
const ALNUM = /[\p{L}\p{N}]/u;

export function parseInline(s: string, inLabel = false): InlineNode[] {
  const nodes: InlineNode[] = [];
  const brackets = pairs(s, "[", "]");
  const parens = pairs(s, "(", ")");
  let text = "";
  const flush = () => {
    if (text) nodes.push({ type: "text", value: text });
    text = "";
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\" && PUNCTUATION.test(s[i + 1] ?? "")) {
      text += s[++i];
      continue;
    }
    const picture = c === "!" && s[i + 1] === "[";
    if (picture || (c === "[" && !inLabel)) {
      const start = picture ? i + 1 : i;
      const end = brackets.get(start);
      if (end !== undefined) {
        let paren = s[end + 1] === "(" ? parens.get(end + 1) : undefined;
        // Far longer than any address: not worth reading, and reading it at every bracket would be quadratic.
        if (paren !== undefined && paren - end > 2100) paren = undefined;
        let url = paren === undefined ? "" : s.slice(end + 2, paren).trim();
        const title = url.endsWith('"') ? url.lastIndexOf(' "') : -1;
        if (title > 0) url = url.slice(0, title).trim();
        if (url.startsWith("<") && url.endsWith(">")) url = url.slice(1, -1);
        const inside = s.slice(start + 1, end);
        // `[[x]]` is a gap or a tag somebody typed, never a picture or a link.
        if (picture && (paren !== undefined || !inside.startsWith("["))) {
          flush();
          nodes.push({ type: "image", url, alt: inside.replace(/\s+/g, " ").trim() });
          i = paren ?? end;
          continue;
        }
        if (!picture && paren !== undefined && url && !url.includes("\n") && url.length <= 2000 && inside.trim()) {
          flush();
          nodes.push({ type: "link", href: safeHref(url), label: parseInline(inside, true) });
          i = paren;
          continue;
        }
      }
    }
    if (!inLabel && (c === "h" || c === "H") && !ALNUM.test(s[i - 1] ?? "")) {
      const scheme = /^https?:\/\//i.exec(s.slice(i, i + 8))?.[0];
      if (scheme) {
        let end = i + scheme.length;
        while (end < s.length && !/[\s<>"`]/.test(s[end])) end++;
        while (end > i && ".,;:!?)]'*_".includes(s[end - 1])) end--;
        if (end > i + scheme.length) {
          const url = s.slice(i, end);
          flush();
          nodes.push({ type: "link", href: safeHref(url), label: [{ type: "text", value: url }] });
          i = end - 1;
          continue;
        }
      }
    }
    if (c === "*" || c === "_") {
      let run = 1;
      while (s[i + run] === c) run++;
      const before = s[i - 1] ?? " ";
      const after = s[i + run] ?? " ";
      const canOpen = !/\s/.test(after) && (c === "*" || !ALNUM.test(before));
      const canClose = !/\s/.test(before) && (c === "*" || !ALNUM.test(after));
      // Mailchimp's `*|` is never emphasis.
      if (run > 3 || (!canOpen && !canClose) || after === "|" || before === "|") {
        text += c.repeat(run);
      } else {
        flush();
        const marks = run === 1 ? [c] : run === 2 ? [c + c] : canOpen ? [c + c, c] : [c, c + c];
        for (const mark of marks) nodes.push({ type: "delim", mark, canOpen, canClose });
      }
      i += run - 1;
      continue;
    }
    text += c;
  }
  flush();
  pairEmphasis(nodes);
  return nodes;
}

function pairEmphasis(nodes: InlineNode[]): void {
  const open: Record<string, number[]> = {};
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.type !== "delim") continue;
    const stack = (open[node.mark] ??= []);
    if (node.canClose && stack.length && stack[stack.length - 1] !== i - 1) {
      const from = stack.pop()!;
      const tag = node.mark.length === 2 ? "strong" : "em";
      (nodes[from] as { tag?: string }).tag = `<${tag}>`;
      node.tag = `</${tag}>`;
      // Anything opened inside this pair can no longer close: it would cross it.
      for (const other of Object.values(open)) {
        while (other.length && other[other.length - 1] > from) other.pop();
      }
    } else if (node.canOpen) {
      stack.push(i);
    }
  }
}

export function renderInline(nodes: InlineNode[], hooks: InlineHooks): string {
  return nodes.map((node) => {
    switch (node.type) {
      case "text":
        return escapeText(node.value).replace(/\n/g, "<br>");
      case "delim":
        return node.tag ?? node.mark;
      case "link":
        return hooks.link(node.href, renderInline(node.label, hooks));
      case "image":
        return hooks.image(node.url, node.alt);
    }
  }).join("");
}
