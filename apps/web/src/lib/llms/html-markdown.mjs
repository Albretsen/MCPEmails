import { parse } from 'parse5';

// Turns one of our own rendered pages into Markdown. Reading the page itself,
// rather than each page's copy module, keeps the two from ever disagreeing.

const DROP = new Set(['script', 'style', 'svg', 'template', 'noscript', 'nav', 'footer', 'button', 'form', 'input', 'select', 'textarea', 'img', 'video', 'iframe']);
// Eyebrow labels, the closing sales band and the help page's feedback buttons.
const DROP_CLASS = ['eye-label', 'cta-band', 'help-feedback'];
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'br', 'cite', 'code', 'em', 'i', 'kbd', 'mark', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr']);

const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value;
const classes = (node) => (attr(node, 'class') ?? '').split(/\s+/);
const isText = (node) => node.nodeName === '#text';

function dropped(node) {
  return node.nodeName === '#comment' || DROP.has(node.nodeName)
    || attr(node, 'aria-hidden') === 'true'
    || DROP_CLASS.some((name) => classes(node).includes(name))
    || (node.nodeName === 'header' && classes(node).includes('nav'));
}

function find(node, test) {
  if (test(node)) return node;
  for (const child of node.childNodes ?? []) {
    const hit = find(child, test);
    if (hit) return hit;
  }
  return null;
}

function rawText(node) {
  if (isText(node)) return node.value;
  if (dropped(node)) return '';
  if (node.nodeName === 'br') return '\n';
  return (node.childNodes ?? []).map(rawText).join('');
}

const squash = (text) => text.replace(/\s+/g, ' ');

function wrap(text, mark) {
  const inner = text.trim();
  if (!inner) return text;
  return `${/^\s/.test(text) ? ' ' : ''}${mark}${inner}${mark}${/\s$/.test(text) ? ' ' : ''}`;
}

/** @param {{ link: (href: string) => string | null }} options */
export function htmlToMarkdown(html, { link }) {
  // Badges and labels sit side by side with only CSS between them.
  const inlineAll = (nodes) => nodes.map((n, i) => {
    const gap = i > 0 && !isText(n) && !isText(nodes[i - 1]) ? ' ' : '';
    return gap + inline(n);
  }).join('');
  const inline = (node) => {
    if (isText(node)) return squash(node.value);
    if (dropped(node)) return '';
    const inner = () => inlineAll(node.childNodes ?? []);
    switch (node.nodeName) {
      case 'br': return ' ';
      case 'code': case 'kbd': return wrap(squash(rawText(node)), '`');
      case 'b': case 'strong': return wrap(inner(), '**');
      case 'a': {
        const text = squash(inner()).trim();
        const href = attr(node, 'href');
        const target = href && link(href);
        return target && text ? `[${text}](${target})` : text;
      }
      default: return INLINE.has(node.nodeName) ? inner() : ` ${inner()} `;
    }
  };
  const line = (node) => squash(inlineAll(node.childNodes ?? [])).trim();

  const table = (node) => {
    const rows = [];
    const walk = (n) => {
      if (n.nodeName === 'tr') {
        rows.push(n.childNodes.filter((c) => c.nodeName === 'td' || c.nodeName === 'th')
          .map((c) => line(c).replaceAll('|', '\\|')));
      } else (n.childNodes ?? []).forEach(walk);
    };
    walk(node);
    if (!rows.length) return [];
    const width = Math.max(...rows.map((r) => r.length));
    const row = (cells) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
    return [[row(rows[0]), row(Array(width).fill('---')), ...rows.slice(1).map(row)].join('\n')];
  };

  const list = (node) => {
    const items = node.childNodes.filter((c) => c.nodeName === 'li' && !dropped(c));
    const out = items.map((item, i) => {
      const mark = node.nodeName === 'ol' ? `${i + 1}. ` : '- ';
      return mark + blocks(item).join('\n\n').replace(/\n(?=[^\n])/g, `\n${' '.repeat(mark.length)}`);
    }).filter((text) => !/^(?:-|\d+\.) $/.test(text));
    return out.length ? [out.join('\n')] : [];
  };

  // A disclosure title, sometimes followed by a one-line hint.
  const summary = (node) => {
    if (find(node, (n) => /^h[1-6]$/.test(n.nodeName))) return blocks(node);
    let parts = node;
    let children;
    do {
      children = parts.childNodes.filter((c) => !dropped(c) && rawText(c).trim());
      parts = children[0];
    } while (children.length === 1 && !isText(parts));
    if (children.length < 2 || children.some(isText)) return [`### ${line(node)}`];
    return [`### ${squash(inline(children[0])).trim()}`, squash(inlineAll(children.slice(1))).trim()];
  };

  const block = (node) => {
    const heading = /^h([1-6])$/.exec(node.nodeName);
    if (heading) return line(node) ? [`${'#'.repeat(Number(heading[1]))} ${line(node)}`] : [];
    switch (node.nodeName) {
      case 'summary': return summary(node);
      case 'pre': return ['```\n' + rawText(node).replace(/^\n+|\s+$/g, '') + '\n```'];
      case 'table': return table(node);
      case 'ul': case 'ol': return list(node);
      default: return blocks(node);
    }
  };

  // Runs of text and inline tags become one paragraph; everything else is its own block.
  const blocks = (node) => {
    const out = [];
    let run = '';
    let last = null;
    const flush = () => {
      const text = squash(run).trim();
      // Decorative step numbers ("01") carry nothing the order does not.
      if (text && !/^0\d$/.test(text)) out.push(text);
      run = '';
      last = null;
    };
    for (const child of node.childNodes ?? []) {
      if (dropped(child)) continue;
      const hasBlock = !isText(child) && find(child, (n) => !isText(n) && !INLINE.has(n.nodeName) && !dropped(n));
      if (isText(child) || !hasBlock) {
        run += (last && !isText(last) && !isText(child) ? ' ' : '') + inline(child);
        last = child;
      } else {
        flush();
        out.push(...block(child));
      }
    }
    flush();
    return out;
  };

  const document = parse(html);
  const root = find(document, (n) => n.nodeName === 'main') ?? find(document, (n) => n.nodeName === 'body');
  return blocks(root).join('\n\n') + '\n';
}
