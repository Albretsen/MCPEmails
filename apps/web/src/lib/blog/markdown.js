import python from 'highlight.js/lib/languages/python';
import { createHighlighter } from '../syntax.mjs';
import { titleJoin } from '../../i18n/title-join.mjs';

const highlight = createHighlighter({ python });

/**
 * Tiny Markdown → HTML renderer for blog posts.
 *
 * Blog content is authored by us (trusted), so this favours a small, fast,
 * server-side render over a heavyweight client library: the full article HTML
 * lands in the SSR payload (great for crawlers and LCP) and ships zero
 * client-side JavaScript for the prose itself.
 *
 * Supported: ATX headings (with auto-slug ids), fenced code blocks,
 * blockquotes, unordered/ordered lists, horizontal rules, images,
 * paragraphs, and inline bold / italic / code / links.
 */

/**
 * Slugify heading text into a stable, URL-safe anchor id.
 *
 * Keeps every Unicode letter and number (\p{L}\p{N}), not just ASCII \w: a
 * heading written entirely in Chinese used to slug to "" and every zh TOC link
 * rendered as href="#". Combining marks (\p{M}) are kept too, so a decomposed
 * "é" stays one letter. Everything else (punctuation, CJK full-width
 * punctuation, emoji) is dropped. Browsers match percent-encoded fragments
 * against the decoded id, so non-ASCII ids work as ordinary anchors.
 *
 * Hand-written "Jump to" anchors in posts and translations must equal this
 * function's output for their heading; anchors.test.mjs enforces that.
 */
export function slugify(text) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/<[^>]+>/g, '') // strip any inline html that slipped in
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

/** Chinese and Japanese are written without spaces, so there words cannot be counted by them. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

/** Estimated reading time in whole minutes (200 words or 400 Chinese or Japanese characters a minute, min 1). */
export function readingTime(markdown) {
  const text = markdown.replace(/```[\s\S]*?```/g, ' '); // drop code blocks from the count
  const characters = text.match(UNSPACED)?.length ?? 0;
  const words = (characters > 0 ? text.replace(UNSPACED, ' ').replace(/[\p{P}\p{S}]/gu, ' ') : text)
    .replace(/[#>*`_\-[\]()!]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 200 + characters / 400));
}

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Inline formatting: code, bold, italic, links. Operates on escaped text. */
function inline(text, hrefFor = (href) => href) {
  let out = escapeHtml(text);
  // inline code first so its contents aren't touched by other rules
  out = out.replace(/`([^`]+)`/g, (_m, c) => `<code>${c}</code>`);
  // images  ![alt](src)
  out = out.replace(
    /!\[([^\]]*)\]\(([^)\s]+)\)/g,
    (_m, alt, src) => `<img src="${src}" alt="${alt}" loading="lazy" decoding="async" />`,
  );
  // links  [text](href)
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => {
    const ext = /^https?:\/\//.test(href);
    const rel = ext ? ' target="_blank" rel="noopener noreferrer"' : '';
    const target = ext ? href : hrefFor(href);
    return target === null ? label : `<a href="${target}"${rel}>${label}</a>`;
  });
  // bold then italic
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // "**谁定的。** 密码": Markdown needs that space. The page does not, because
  // full-width punctuation already carries its own gap.
  out = out.replace(/(.)<\/strong> /gu, (_m, last) => `${last}</strong>${titleJoin(last, '')}`);
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  return out;
}

/**
 * Render markdown to an HTML string and collect headings for a table of
 * contents. Returns { html, headings: [{ id, text, level }] }.
 *
 * `hrefFor` rewrites each internal (non-http) link target. The post page passes
 * one that adds the locale prefix where the target exists in that locale (see
 * links.mjs); without it, links render exactly as written. When it returns null
 * the link's text is kept and the link is dropped (isMissingGuide in links.mjs).
 */
export function renderMarkdown(markdown, { hrefFor = (href) => href, headingAliases } = {}) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const headings = [];
  let i = 0;

  const flushParagraph = (buf) => {
    if (buf.length) html.push(`<p>${inline(buf.join(' '), hrefFor)}</p>`);
    return [];
  };

  let paragraph = [];
  // Ids already used in this document. A repeated heading ("Setup" under two
  // providers) gets "-2", "-3", ... so every TOC link lands on its own heading,
  // and a heading with no letters or numbers at all falls back to "section".
  const usedIds = new Set();
  const uniqueId = (text) => {
    const base = slugify(text) || 'section';
    let id = base;
    for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
    usedIds.add(id);
    return id;
  };

  while (i < lines.length) {
    const line = lines[i];

    // fenced code block
    if (/^```/.test(line)) {
      paragraph = flushParagraph(paragraph);
      const lang = line.slice(3).trim();
      const code = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) {
        code.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      const cls = /^[a-z0-9_-]+$/i.test(lang) ? ` class="language-${lang}"` : '';
      const source = code.join('\n');
      html.push(`<pre><code${cls}>${highlight(source, lang) ?? escapeHtml(source)}</code></pre>`);
      continue;
    }

    // headings
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      paragraph = flushParagraph(paragraph);
      const level = h[1].length;
      const text = h[2].trim();
      const id = uniqueId(text);
      if (level === 2 || level === 3) headings.push({ id, text, level });
      // The TOC keeps the current id. A link with an older fragment still
      // targets the same heading, even before the client hydrates.
      const label = inline(text, hrefFor);
      const previous = headingAliases && Object.hasOwn(headingAliases, id) ? slugify(headingAliases[id]) : '';
      const body = previous ? `<span id="${previous}">${label}</span>` : label;
      html.push(`<h${level} id="${id}">${body}</h${level}>`);
      i++;
      continue;
    }

    // horizontal rule
    if (/^---+\s*$/.test(line)) {
      paragraph = flushParagraph(paragraph);
      html.push('<hr />');
      i++;
      continue;
    }

    // blockquote (one or more consecutive > lines)
    if (/^>\s?/.test(line)) {
      paragraph = flushParagraph(paragraph);
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      html.push(`<blockquote>${inline(quote.join(' '), hrefFor)}</blockquote>`);
      continue;
    }

    // table: a header row, a separator row of dashes, then body rows. Cells
    // are split on `|`; the outer pipes are optional. Wrapped in a div so a
    // wide comparison scrolls sideways on a phone instead of breaking the page.
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      paragraph = flushParagraph(paragraph);
      const cells = (row) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => inline(c.trim(), hrefFor));
      const head = cells(lines[i]);
      i += 2;
      const body = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        body.push(cells(lines[i]));
        i++;
      }
      const tr = (cols, tag) => `<tr>${cols.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
      html.push(
        `<div class="blog-table-wrap"><table><thead>${tr(head, 'th')}</thead><tbody>${body.map((r) => tr(r, 'td')).join('')}</tbody></table></div>`,
      );
      continue;
    }

    // unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      paragraph = flushParagraph(paragraph);
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i++;
      }
      html.push(`<ul>${items.map((it) => `<li>${inline(it, hrefFor)}</li>`).join('')}</ul>`);
      continue;
    }

    // ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      paragraph = flushParagraph(paragraph);
      // A list that resumes after a code block ("4." after a fenced URL) must
      // keep its number, or every step after the block renders as "1.".
      const start = Number(line.match(/^\s*(\d+)\./)[1]);
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      const startAttr = start === 1 ? '' : ` start="${start}"`;
      html.push(`<ol${startAttr}>${items.map((it) => `<li>${inline(it, hrefFor)}</li>`).join('')}</ol>`);
      continue;
    }

    // blank line ends a paragraph
    if (/^\s*$/.test(line)) {
      paragraph = flushParagraph(paragraph);
      i++;
      continue;
    }

    // standalone image line → figure
    const img = line.match(/^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/);
    if (img) {
      paragraph = flushParagraph(paragraph);
      const caption = img[1] ? `<figcaption>${inline(img[1], hrefFor)}</figcaption>` : '';
      html.push(
        `<figure><img src="${img[2]}" alt="${img[1]}" loading="lazy" decoding="async" />${caption}</figure>`,
      );
      i++;
      continue;
    }

    // accumulate paragraph text
    paragraph.push(line.trim());
    i++;
  }

  flushParagraph(paragraph);
  return { html: html.join('\n'), headings };
}
