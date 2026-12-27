/**
 * The one email layout: a single 600 px column, inline styles, layout tables,
 * system fonts. Rules and sources: the layout research of 2026-12-26.
 *
 * No tracking, no logo of ours and no "sent with" line, ever.
 */
import type { PlatformId } from "./contract.ts";
import type { Look } from "./core.ts";
import { PLATFORM_INFO } from "./platforms/info.ts";
import { sanitizeStyleAttribute } from "../signature-sanitizer.ts";
import {
  attr, type Block, decodeEntities, escapeAttr, escapeText, type InlineHooks, type InlineNode, isHttpsUrl,
  neutralizeTags, parseBlocks, parseInline, renderInline, safeHref, tokenize, VOID_TAGS,
} from "./markdown.ts";
import { footerTag, missingPictures, requiredParts, walkVisible } from "./checks.ts";
import { footerWords, isRightToLeft } from "./footer-words.ts";

export interface Rendered {
  html: string;
  text: string;
  /** How many buttons it made, so the AI app can see a miss. */
  buttons: number;
  /** Alt texts of pictures without an address yet, in order: `![A loaf on a board]()`. */
  picturesToAdd: string[];
}

interface Input {
  platform: PlatformId;
  subject: string;
  previewText: string;
  look: Look;
  language: string;
}

// ── Colour ──────────────────────────────────────────────────────────────────

export function normaliseColor(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toLowerCase() : null;
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (rgb: number[]) => "#" + rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("");

/** WCAG 2 contrast ratio. */
export function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, bl] = channels(hex).map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function darkened(color: string, ratio: number): string {
  let rgb = channels(color);
  while (contrast(hexOf(rgb), "#ffffff") < ratio) rgb = rgb.map((c) => c * 0.95);
  return hexOf(rgb);
}

function palette(color: string | null) {
  const fill = normaliseColor(color) ?? "#333333";
  return {
    fill,
    onFill: contrast(fill, "#ffffff") >= contrast(fill, "#000001") ? "#ffffff" : "#000001",
    /** A pale button needs an edge to be seen on white. */
    edge: contrast(fill, "#ffffff") < 3 ? darkened(fill, 3) : null,
    link: darkened(fill, 4.5),
    tint: hexOf(channels(fill).map((c) => 255 - (255 - c) * 0.09)),
  };
}

// ── Document ────────────────────────────────────────────────────────────────

function validLanguage(language: string): string {
  return /^[a-z]{2,3}(-[a-z0-9]{1,8}){0,3}$/i.test(language) ? language : "en";
}

function fontFor(language: string): string {
  const base = language.toLowerCase().split("-")[0];
  const fonts: Record<string, string> = {
    ar: "'Segoe UI',Tahoma,Arial,sans-serif", fa: "'Segoe UI',Tahoma,Arial,sans-serif",
    ur: "'Segoe UI',Tahoma,Arial,sans-serif", he: "Arial,sans-serif",
    ja: "'Hiragino Sans',Meiryo,sans-serif", ko: "'Malgun Gothic',sans-serif",
    zh: "'PingFang SC','Microsoft YaHei',sans-serif",
  };
  if (base === "zh" && /hant|tw|hk/i.test(language)) return "'PingFang TC','Microsoft JhengHei',sans-serif";
  return fonts[base] ?? "Arial,Helvetica,sans-serif";
}

// ── Marks ───────────────────────────────────────────────────────────────────

/**
 * What we add is marked, so that HTML sent back to us does not end up with two
 * footers or an old preview line. The class is for platforms that drop data
 * attributes. `footer-full` also says why you get this and links to the web
 * version, so the one that replaces it does too.
 */
const PREHEADER_MARK = 'class="nl-preheader" data-nl="preheader"';
const FOOTER_MARK = 'class="nl-footer" data-nl="footer"';
const FULL_FOOTER_MARK = 'class="nl-footer nl-footer-full" data-nl="footer-full"';

type Ours = "preheader" | "footer" | "footer-full";

/** Whether an element is one we added. Only the kinds of element we use can be. */
function addedByUs(name: string, attrs: [string, string][]): Ours | null {
  const data = attr(attrs, "data-nl");
  const classes = (attr(attrs, "class") ?? "").split(/\s+/);
  if (name === "div") return data === "preheader" || classes.includes("nl-preheader") ? "preheader" : null;
  if (name !== "table" && name !== "tr") return null;
  if (data === "footer-full" || classes.includes("nl-footer-full")) return "footer-full";
  return data === "footer" || classes.includes("nl-footer") ? "footer" : null;
}

function preheader(previewText: string): string {
  if (!previewText.trim()) return "";
  // Padding keeps a mail app from filling the preview line with the body text.
  const padding = "&#847;&zwnj;&nbsp;&#8199;&shy;".repeat(40);
  return `<div ${PREHEADER_MARK} style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${
    neutralizeTags(escapeText(previewText.trim()))
  } ${padding}</div>`;
}

const MSO_HEAD =
  "<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->";

function documentShell(o: {
  language: string;
  title: string;
  head?: string;
  bodyAttrs: string;
  body: string;
}): string {
  const dir = isRightToLeft(o.language) ? "rtl" : "ltr";
  return `<!DOCTYPE html>
<html lang="${o.language}" dir="${dir}" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="color-scheme" content="light only">
<title>${neutralizeTags(escapeText(o.title))}</title>
${MSO_HEAD}
${o.head ?? ""}</head>
<body${o.bodyAttrs}>
${o.body}
</body>
</html>
`;
}

const TABLE = '<table role="presentation" cellpadding="0" cellspacing="0" border="0"';

/** Why you get this, who sends it from where, and the way out. */
function footer(input: Input, language: string, need: { unsubscribe: boolean; address: boolean; all: boolean }): string {
  const words = footerWords(language);
  const tags = PLATFORM_INFO[input.platform].tags;
  const name = input.look.businessName.trim();
  const address = input.look.postalAddress.trim();
  const line = (html: string) => `<p style="margin:0 0 8px 0;">${html}</p>`;
  const plain = (s: string) => neutralizeTags(escapeText(s));
  const link = (href: string, label: string) =>
    `<a href="${escapeAttr(href)}" style="color:#595959;text-decoration:underline;">${escapeText(label)}</a>`;
  let out = "";
  if (need.all) {
    const reason = input.look.reason.trim() || (name ? words.reason.replace("{name}", () => name) : "");
    if (reason) out += line(plain(reason));
  }
  if (need.address) {
    // A Latin address inside a right-to-left line reorders itself unless it is kept apart.
    const where = tags.address ?? (address && isRightToLeft(language) ? `<span dir="auto">${plain(address)}</span>` : plain(address));
    const who = name && !address.toLowerCase().startsWith(name.toLowerCase()) ? `${plain(name)}, ` : "";
    if (where) out += line(who + where);
  }
  const links = [
    need.unsubscribe ? link(tags.unsubscribe, words.unsubscribe) : "",
    need.all && tags.view ? link(tags.view, words.view) : "",
  ].filter(Boolean);
  if (links.length) out += `<p style="margin:0;">${links.join(" &nbsp;|&nbsp; ")}</p>`;
  return out;
}

// ── Markdown to the layout ──────────────────────────────────────────────────

export function renderNewsletter(input: Input & { body: string }): Rendered {
  const language = validLanguage(input.language);
  const rtl = isRightToLeft(language);
  const [start, end] = rtl ? ["right", "left"] : ["left", "right"];
  const font = fontFor(language);
  const colors = palette(input.look.color);
  const type = `font-family:${font};color:#222222;mso-line-height-rule:exactly;`;
  const copy = `${type}font-size:16px;line-height:24px;text-align:${start};`;
  let buttons = 0;

  const pictureSlot = (alt: string) =>
    `${TABLE} width="100%" class="nl-picture-slot" data-nl="picture-slot" data-alt="${escapeAttr(alt)}" style="margin:0 0 16px 0;">` +
    `<tr><td align="center" bgcolor="#e8e8e8" style="background-color:#e8e8e8;border:2px dashed #b5b5b5;padding:48px 16px;${type}font-size:14px;line-height:22px;color:#4a4a4a;text-align:center;">${
      escapeText(alt) || "&nbsp;"
    }</td></tr></table>`;

  const picture = (url: string, alt: string, href?: string) => {
    if (!isHttpsUrl(url)) return pictureSlot(alt);
    const img = `<img src="${escapeAttr(safeHref(url))}" width="552" alt="${escapeAttr(alt)}" style="display:block;width:100%;max-width:552px;height:auto;border:0;margin:0 0 16px 0;${type}font-size:14px;line-height:22px;">`;
    return href === undefined ? img : `<a href="${escapeAttr(href)}">${img}</a>`;
  };

  const hooks: InlineHooks = {
    link: (href, inner) => `<a href="${escapeAttr(href)}" style="color:${colors.link};text-decoration:underline;">${inner}</a>`,
    image: (url, alt) => picture(url, alt),
  };
  const inline = (s: string) => renderInline(parseInline(s), hooks);

  const button = (href: string, label: InlineNode[]) => {
    buttons++;
    const border = colors.edge ? `border:2px solid ${colors.edge};` : "";
    return `${TABLE} style="margin:4px 0 20px 0;"><tr><td bgcolor="${colors.fill}" style="background-color:${colors.fill};${border}border-radius:6px;mso-padding-alt:12px 28px;">` +
      `<a class="nl-btn" data-nl="button" href="${escapeAttr(href)}" style="display:inline-block;padding:12px 28px;font-family:${font};font-size:16px;line-height:24px;font-weight:bold;color:${colors.onFill};text-decoration:none;">${
        renderInline(label, hooks)
      }</a></td></tr></table>`;
  };

  /** A line that holds nothing but one link or one picture, bold or not. */
  const only = (line: string): InlineNode | null => {
    const nodes = parseInline(line).filter((n) => n.type !== "delim" && !(n.type === "text" && !n.value.trim()));
    return nodes.length === 1 && (nodes[0].type === "link" || nodes[0].type === "image") ? nodes[0] : null;
  };
  const linkedPicture = (node: InlineNode) =>
    node.type === "link" && node.label.length === 1 && node.label[0].type === "image" ? node.label[0] : null;

  const paragraph = (lines: string[], top: boolean): string => {
    const found = lines.map(only);
    if (top && found.every((n) => n?.type === "link" && !linkedPicture(n))) {
      return found.map((n) => n!.type === "link" ? button(n!.href, n!.label) : "").join("");
    }
    let out = "";
    let text: string[] = [];
    const flush = () => {
      if (text.length) out += `<p style="margin:0 0 16px 0;">${inline(text.join("\n"))}</p>`;
      text = [];
    };
    lines.forEach((line, i) => {
      const node = found[i];
      const inside = node && linkedPicture(node);
      if (node?.type === "image") {
        flush();
        out += picture(node.url, node.alt);
      } else if (node?.type === "link" && inside) {
        flush();
        out += picture(inside.url, inside.alt, node.href);
      } else text.push(line);
    });
    flush();
    return out;
  };

  const heading = (level: 1 | 2, html: string) => {
    const size = level === 1 ? "font-size:26px;line-height:32px;margin:0 0 16px 0;" : "font-size:20px;line-height:28px;margin:8px 0 12px 0;";
    return `<h${level} style="${type}${size}font-weight:bold;">${html}</h${level}>`;
  };

  const blocks = parseBlocks(input.body);
  let titled = false;
  const render = (list: Block[], top: boolean): string =>
    list.map((block) => {
      switch (block.type) {
        case "heading": {
          const level = block.level === 1 && !titled && top ? 1 : 2;
          if (level === 1) titled = true;
          return heading(level, inline(block.text));
        }
        case "paragraph":
          return paragraph(block.lines, top);
        case "list": {
          const tag = block.ordered ? "ol" : "ul";
          return `<${tag} style="margin:0 0 16px 0;padding-${start}:24px;padding-${end}:0;">${
            block.items.map((item) => `<li style="margin:0 0 8px 0;">${inline(item)}</li>`).join("")
          }</${tag}>`;
        }
        case "quote":
          return `${TABLE} width="100%" style="margin:0 0 16px 0;"><tr><td bgcolor="${colors.tint}" style="background-color:${colors.tint};border-${start}:4px solid ${colors.fill};padding:16px 20px 0 20px;${copy}">${
            render(block.blocks, false)
          }</td></tr></table>`;
        case "rule":
          return '<hr style="border:0;border-top:1px solid #d9d3ca;height:1px;margin:8px 0 24px 0;">';
      }
    }).join("");

  const hasTitle = blocks.some((b) => b.type === "heading" && b.level === 1);
  const main = (hasTitle ? "" : heading(1, escapeText(input.subject))) + render(blocks, true);
  // All at once, so nothing typed can join up into template code across pieces.
  const content = neutralizeTags(main);

  const name = input.look.businessName.trim();
  const logo = input.look.logoUrl && isHttpsUrl(input.look.logoUrl)
    ? `<img src="${escapeAttr(safeHref(input.look.logoUrl))}" width="200" alt="${neutralizeTags(escapeAttr(name))}" style="display:block;width:200px;max-width:100%;height:auto;border:0;margin:0 auto;${type}font-size:20px;line-height:28px;">`
    : neutralizeTags(escapeText(name));
  const header = logo
    ? `<tr><td align="center" style="padding:20px 24px 12px 24px;${type}font-size:20px;line-height:28px;font-weight:bold;text-align:center;">${logo}</td></tr>`
    : "";

  const dir = rtl ? "rtl" : "ltr";
  const body = `${preheader(input.previewText)}
<div role="article" aria-roledescription="email" aria-label="${neutralizeTags(escapeAttr(input.subject))}" lang="${language}" dir="${dir}">
${TABLE} width="100%" dir="${dir}" bgcolor="#f1eeea" style="background-color:#f1eeea;">
<tr><td align="center" style="padding:16px 8px;">
<!--[if mso]>${TABLE} width="600" align="center"><tr><td><![endif]-->
${TABLE} width="100%" dir="${dir}" bgcolor="#ffffff" style="max-width:600px;background-color:#ffffff;">
<tr><td bgcolor="${colors.fill}" style="background-color:${colors.fill};height:6px;font-size:0;line-height:6px;">&nbsp;</td></tr>
${header}
<tr><td style="padding:12px 24px 8px 24px;${copy}word-wrap:break-word;">
${content}
</td></tr>
<tr ${FULL_FOOTER_MARK}><td style="padding:16px 24px 24px 24px;border-top:1px solid #d9d3ca;font-family:${font};mso-line-height-rule:exactly;font-size:14px;line-height:22px;color:#595959;text-align:center;">
${footer(input, language, { unsubscribe: true, address: true, all: true })}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</div>`;

  const html = documentShell({
    language,
    title: input.subject,
    bodyAttrs: ' style="margin:0;padding:0;width:100%;background-color:#f1eeea;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;"',
    body,
  });
  return { html, text: plainText(html, input.platform, language), buttons, picturesToAdd: missingPictures(html) };
}

// ── Cleaning somebody else's HTML ───────────────────────────────────────────

const KEPT_TAGS = new Set([
  "a", "abbr", "address", "article", "aside", "b", "bdi", "bdo", "big", "blockquote", "br", "caption", "center",
  "cite", "code", "col", "colgroup", "dd", "del", "dfn", "div", "dl", "dt", "em", "figcaption", "figure", "font",
  "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "i", "img", "ins", "kbd", "li", "main", "mark",
  "nav", "ol", "p", "pre", "q", "s", "samp", "section", "small", "span", "strike", "strong", "sub", "sup",
  "table", "tbody", "td", "tfoot", "th", "thead", "time", "tr", "u", "ul", "wbr",
]);

/** These go together with everything inside them. */
const DROPPED_WHOLE = new Set([
  "applet", "audio", "button", "canvas", "frameset", "iframe", "math", "noembed", "noframes", "noscript", "object",
  "script", "select", "svg", "template", "textarea", "video", "xmp",
]);

const KEPT_ATTRS = new Set([
  "align", "alt", "aria-hidden", "aria-label", "aria-roledescription", "bgcolor", "border", "cellpadding",
  "cellspacing", "class", "color", "colspan", "data-alt", "data-nl", "dir", "face", "height", "hidden", "id",
  "lang", "role", "rowspan", "size", "span", "title", "valign", "width",
]);

const STYLE_PROPS = new Set([
  "background-color", "border", "border-bottom", "border-collapse", "border-color", "border-left", "border-radius",
  "border-right", "border-spacing", "border-style", "border-top", "border-width", "box-sizing", "clear", "color",
  "direction", "display", "float", "font", "font-family", "font-size", "font-style", "font-variant", "font-weight",
  "height", "letter-spacing", "line-height", "list-style", "list-style-position", "list-style-type", "margin",
  "margin-bottom", "margin-left", "margin-right", "margin-top", "max-height", "max-width", "min-height",
  "min-width", "mso-hide", "mso-line-height-rule", "mso-padding-alt", "opacity", "outline", "overflow",
  "overflow-wrap", "padding", "padding-bottom", "padding-left", "padding-right", "padding-top", "table-layout",
  "text-align", "text-decoration", "text-decoration-color", "text-decoration-line", "text-indent",
  "text-transform", "vertical-align", "visibility", "white-space", "width", "word-break", "word-spacing",
  "word-wrap", "-ms-text-size-adjust", "-webkit-text-size-adjust",
]);

/** A `<style>` block is kept whole, and only when it cannot fetch or run anything. */
function safeStyleSheet(css: string): boolean {
  // No backslash: escapes are how `url(` is spelled without its letters.
  return !/[\\<]|@import|@font-face|@namespace|javascript:|behavior|-moz-binding/i.test(css) &&
    !/(url|expression|image-set|image|cross-fade|element|paint|src)\s*(\/\*|\()/i.test(css);
}

/** The two markers around "everything but Outlook". What is between them is ordinary HTML and cleaned as such. */
const NOT_MSO_OPEN = "[if !mso]><!";
const NOT_MSO_CLOSE = "<![endif]";

/** An attribute value with nothing in it that could hide a tag or spell a word in another way. */
const PLAIN_VALUE = "(?:\"[^\"<>&\\\\]*\"|'[^'<>&\\\\]*'|[^\\s\"'<>&=`\\\\]+)";
/** Nothing but whitespace and layout tags, with attributes that cannot load or link. */
const LAYOUT_ONLY = new RegExp(
  "^(?:\\s|</?(?:table|tbody|tr|td|th|div|center|br)" +
    "(?:\\s+(?:align|bgcolor|border|cellpadding|cellspacing|class|colspan|dir|height|id|lang|role|rowspan|style|valign|width)" +
    `\\s*=\\s*${PLAIN_VALUE})*\\s*/?>)*$`,
  "i",
);
/** Fetches something, or hides from Outlook readers what everybody else is shown. */
const NOT_LAYOUT = /url\s*\(|expression|behavior|image-set|\/\*|mso-hide|display\s*:\s*none|visibility|opacity/i;

/**
 * What Outlook alone reads. Nobody sees it in the preview, the text or the
 * checks, so it may hold layout and not one word.
 */
function layoutComment(value: string): boolean {
  const conditional = /^\[if [!()&|a-z0-9. ]{1,60}\]>([\s\S]*)<!\[endif\]$/i.exec(value);
  return !!conditional && LAYOUT_ONLY.test(conditional[1]) && !NOT_LAYOUT.test(conditional[1]);
}

/**
 * A marker without its partner is taken out: an opening one alone would hide
 * the rest of the newsletter, footer and all, from Outlook.
 */
function pairMarkers(out: string[]): void {
  let openedAt = -1;
  out.forEach((piece, i) => {
    if (piece === `<!--${NOT_MSO_OPEN}-->`) {
      if (openedAt < 0) openedAt = i;
      else out[i] = "";
    } else if (piece === `<!--${NOT_MSO_CLOSE}-->`) {
      if (openedAt < 0) out[i] = "";
      else openedAt = -1;
    }
  });
  if (openedAt >= 0) out[openedAt] = "";
}

interface Cleaned {
  head: string;
  bodyAttrs: string;
  body: string;
  /** A full footer of ours was taken out, and the one put back has to be full too. */
  hadFullFooter: boolean;
}

/**
 * Rebuilds HTML from an allow-list. `preview` is for showing it in a frame:
 * nothing can be opened, and the platform's tags read as words.
 */
function clean(html: string, platform: PlatformId, preview: boolean): Cleaned {
  let head = "";
  let bodyAttrs = "";
  const out: string[] = [];
  const open: string[] = [];
  /** How deep we are inside something dropped whole. */
  let dropped: { name: string; depth: number } | null = null;
  let inHead = false;
  /** Where each open element of ours began: its place among the open tags, and in the output. */
  const ours: { kind: Ours; depth: number; from: number }[] = [];
  let hadFullFooter = false;
  const closeTo = (length: number) => {
    while (open.length > length) out.push(`</${open.pop()}>`);
  };

  const attributes = (tag: string, attrs: [string, string][]) => {
    let result = "";
    const seen = new Set<string>();
    for (const [name, raw] of attrs) {
      if (seen.has(name)) continue;
      seen.add(name);
      if (name === "style") {
        const style = sanitizeStyleAttribute(raw.replace(/!important/gi, ""), STYLE_PROPS);
        if (style) result += ` style="${escapeAttr(style)}"`;
      } else if (name === "href" && (tag === "a" || tag === "area")) {
        const value = decodeEntities(raw).trim();
        const href = footerTag(value, platform) ? value : safeHref(value);
        // A script or other scheme: the link goes, the words stay.
        if (href === "#" && !value.startsWith("#") && /^[a-z][a-z0-9+.-]*:/i.test(value.replace(/\s/g, ""))) continue;
        result += preview ? ` data-href="${escapeAttr(href)}"` : ` href="${escapeAttr(href)}"`;
      } else if (name === "src" && tag === "img") {
        const value = decodeEntities(raw).trim();
        if (/^https?:\/\//i.test(value)) result += ` src="${escapeAttr(value)}"`;
      } else if (KEPT_ATTRS.has(name)) {
        const value = decodeEntities(raw);
        result += ` ${name}="${escapeAttr(value)}"`;
      }
    }
    return result;
  };

  for (const token of tokenize(html)) {
    if (dropped) {
      if (token.type === "start" && token.name === dropped.name) dropped.depth++;
      else if (token.type === "end" && token.name === dropped.name && --dropped.depth === 0) dropped = null;
      continue;
    }
    if (token.type === "text") {
      let value = token.value;
      if (inHead && !open.length) continue;
      if (preview) value = tagWords(value, platform);
      out.push(value.replace(/</g, "&lt;").replace(/>/g, "&gt;"));
    } else if (token.type === "comment") {
      const marker = token.value === NOT_MSO_OPEN || token.value === NOT_MSO_CLOSE;
      if (!preview && !inHead && (marker || layoutComment(token.value))) out.push(`<!--${token.value}-->`);
    } else if (token.type === "start") {
      const { name } = token;
      if (name === "style") {
        if (safeStyleSheet(token.content ?? "")) head += `<style>${token.content}</style>\n`;
        // The end token that follows matches nothing open.
      } else if (name === "title") {
        continue;
      } else if (name === "head") {
        inHead = true;
      } else if (name === "body") {
        inHead = false;
        bodyAttrs ||= attributes(name, token.attrs);
      } else if (DROPPED_WHOLE.has(name)) {
        // Raw-text elements arrive with their end token right behind.
        if (!VOID_TAGS.has(name)) dropped = { name, depth: 1 };
      } else if (KEPT_TAGS.has(name)) {
        inHead = false;
        if (name === "img" && !attr(token.attrs, "src")?.trim().match(/^https?:\/\//i)) {
          const alt = attr(token.attrs, "alt") ?? "";
          out.push(
            `<span class="nl-picture-slot" data-nl="picture-slot" data-alt="${escapeAttr(alt)}" style="display:block;background-color:#e8e8e8;color:#4a4a4a;border:2px dashed #b5b5b5;padding:48px 16px;text-align:center;">${
              escapeText(alt) || "&nbsp;"
            }</span>`,
          );
          continue;
        }
        if (VOID_TAGS.has(name)) {
          out.push(`<${name}${attributes(name, token.attrs)}>`);
        } else if (open.length < 128) {
          // Only the HTML we send on loses what we added earlier. A preview shows what is there.
          const kind = preview ? null : addedByUs(name, token.attrs);
          if (kind) ours.push({ kind, depth: open.length, from: out.length });
          out.push(`<${name}${attributes(name, token.attrs)}>`);
          open.push(name);
        }
      }
    } else if (token.name === "head") {
      inHead = false;
    } else {
      const at = open.lastIndexOf(token.name);
      if (at >= 0) {
        closeTo(at);
        // Only an element closed by its own tag is removed. One that never
        // closes would take everything after it along.
        while (ours.length && ours[ours.length - 1].depth >= at) {
          const found = ours.pop()!;
          if (found.depth !== at) continue;
          out.length = found.from;
          hadFullFooter ||= found.kind === "footer-full";
        }
      }
    }
  }
  closeTo(0);
  pairMarkers(out);
  return { head, bodyAttrs, body: out.join("").trim(), hadFullFooter };
}

export function finishOwnHtml(input: Input & { html: string }): Rendered {
  const language = validLanguage(input.language);
  const cleaned = clean(input.html, input.platform, false);
  const have = requiredParts(cleaned.body, input.platform, input.look.postalAddress);
  const need = { unsubscribe: !have.unsubscribeLink, address: !have.postalAddress, all: cleaned.hadFullFooter };
  const added = need.unsubscribe || need.address || need.all ? footer(input, language, need) : "";
  let body = cleaned.body;
  const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  if (input.previewText.trim() && !squash(decodeEntities(body.slice(0, 4000))).includes(squash(input.previewText))) {
    body = preheader(input.previewText) + "\n" + body;
  }
  if (added) {
    body += `\n${TABLE} width="100%" ${need.all ? FULL_FOOTER_MARK : FOOTER_MARK}><tr><td align="center" style="padding:16px 8px;">${TABLE} width="100%" bgcolor="#ffffff" style="max-width:600px;background-color:#ffffff;"><tr><td style="padding:16px 24px;font-family:${
      fontFor(language)
    };font-size:14px;line-height:22px;color:#595959;text-align:center;">${added}</td></tr></table></td></tr></table>`;
  }
  const html = documentShell({
    language,
    title: input.subject,
    head: cleaned.head,
    bodyAttrs: cleaned.bodyAttrs || ' style="margin:0;padding:0;"',
    body,
  });
  let buttons = 0;
  for (const token of tokenize(html)) {
    if (token.type === "start" && token.name === "a" && attr(token.attrs, "data-nl") === "button") buttons++;
  }
  return { html, text: plainText(html, input.platform, language), buttons, picturesToAdd: missingPictures(html) };
}

// ── Plain text and preview ──────────────────────────────────────────────────

const TAG_SYNTAX: Record<PlatformId, RegExp> = {
  mailchimp: /\*\|[^|*\n]{1,100}\|\*/g,
  brevo: /\{\{[^{}\n]{1,100}\}\}|\{%[^{}\n]{1,100}%\}/g,
  mailerlite: /\{\$[^{}\n]{1,100}\}/g,
  mailjet: /\[\[[^\[\]\n]{1,100}\]\]|\{\{[^{}\n]{1,100}\}\}|\{%[^{}\n]{1,100}%\}/g,
  practice: /\{\{[^{}\n]{1,100}\}\}/g,
};

function tagWords(text: string, platform: PlatformId): string {
  return text.replace(TAG_SYNTAX[platform], (tag) =>
    footerTag(tag, platform) === "unsubscribe"
      ? "(unsubscribe link)"
      : footerTag(tag, platform) === "view"
      ? "(web version link)"
      : /ADDRESS/i.test(tag)
      ? "(postal address)"
      : "(filled in when sent)");
}

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "caption", "center", "div", "dl", "dt", "dd", "figure", "footer",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "nav", "ol", "p", "pre", "section", "table", "tr", "ul",
]);

const ANY_PLATFORM_TAG = /\*\|[^|*\n]{1,100}\|\*|\{\{[^{}\n]{1,100}\}\}|\{%[^{}\n]{1,100}%\}|\{\$[^{}\n]{1,100}\}|\[\[[^\[\]\n]{1,100}\]\]/g;

export function htmlToText(html: string, readbackFrom?: PlatformId): string {
  const platforms = Object.keys(PLATFORM_INFO) as PlatformId[];
  let out = "";
  let link: { href: string; from: number; tag: boolean } | null = null;
  const line = () => {
    if (out && !out.endsWith("\n")) out += "\n";
  };
  const endLink = () => {
    if (!link) return;
    if (link.tag) out = out.slice(0, link.from);
    // Preserve the label but don't append the recipient merge tag as a literal address.
    else if (readbackFrom !== "mailchimp" || link.href !== "mailto:*|EMAIL|*") {
      const words = out.slice(link.from).trim();
      const address = link.href.replace(/^(mailto|tel):/i, "");
      if (/^(https?|mailto|tel):/i.test(link.href) && words !== link.href && words !== address) {
        out = out.trimEnd() + (words ? ` (${address})` : address);
      }
    }
    link = null;
  };
  walkVisible(html, (token) => {
    if (token.type === "text") {
      // Spaces between tags are layout; the zero-width non-joiner stays, it is what disarms template code.
      let value = decodeEntities(token.value).replace(/[ \t\r\n\u00a0]+/g, " ").replace(ANY_PLATFORM_TAG, "");
      if (!out || out.endsWith("\n") || out.endsWith(" ")) value = value.trimStart();
      out += value;
    } else if (token.type === "start") {
      const { name } = token;
      if (name === "br") out = out.trimEnd() + "\n";
      else if (name === "img") {
        const alt = attr(token.attrs, "alt")?.trim();
        if (alt) out += alt;
        if (!link) line();
      } else if (name === "a") {
        endLink();
        const href = (attr(token.attrs, "href") ?? attr(token.attrs, "data-href") ?? "").trim();
        link = { href, from: out.length, tag: platforms.some((p) => footerTag(href, p) !== null) };
      } else if (name === "li") {
        line();
        out += "- ";
      } else if (BLOCK_TAGS.has(name)) {
        line();
        if (/^(h\d|p|table|hr|ul|ol)$/.test(name) && out && !out.endsWith("\n\n")) out += "\n";
      } else if ((name === "td" || name === "th") && out && !/\s$/.test(out)) out += " ";
    } else if (token.type === "end") {
      if (token.name === "a") endLink();
      else if (BLOCK_TAGS.has(token.name)) line();
    }
  });
  endLink();
  return out.split("\n").map((l) => l.trim()).filter((l) => !/^[|·•]+$/.test(l)).join("\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}

/** The text part that goes to the platform: it needs its own way out. */
function plainText(html: string, platform: PlatformId, language: string): string {
  const words = footerWords(language);
  const tags = PLATFORM_INFO[platform].tags;
  const lines = [`${words.unsubscribe}: ${tags.unsubscribe}`];
  if (tags.view) lines.push(`${words.view}: ${tags.view}`);
  return `${htmlToText(html)}\n\n${lines.join("\n")}\n`;
}

export function previewHtml(html: string, platform: PlatformId): string {
  const cleaned = clean(html, platform, true);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
${cleaned.head}</head>
<body${cleaned.bodyAttrs}>
${cleaned.body}
</body>
</html>
`;
}
