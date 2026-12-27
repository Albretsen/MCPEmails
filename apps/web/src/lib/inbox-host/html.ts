import crypto from 'node:crypto';

/** Markup that is already safe to print. Only `html` and `raw` make one. */
export class Html {
  readonly value: string;
  constructor(value: string) { this.value = value; }
  toString() { return this.value; }
}

type Value = Html | string | number | null | undefined | false | Value[];

function escape(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function print(value: Value): string {
  if (value === null || value === undefined || value === false) return '';
  if (Array.isArray(value)) return value.map(print).join('');
  return value instanceof Html ? value.value : escape(String(value));
}

/** Tagged template that escapes every interpolated value that is not Html. */
export function html(strings: TemplateStringsArray, ...values: Value[]): Html {
  return new Html(strings.reduce((out, part, i) => out + part + (i < values.length ? print(values[i]) : ''), ''));
}

/** For fixed markup written in this repository. Never pass request data. */
export function raw(value: string): Html {
  return new Html(value);
}

const STYLE = `
:root{color-scheme:light dark;--bg:#f7f6f2;--card:#fff;--ink:#163530;--soft:#54706a;--line:#dcdfd8;--brand:#134e43;--on:#fff;--warn:#8a3b12;--ok:#17633f}
@media (prefers-color-scheme:dark){:root{--bg:#0e1b18;--card:#15262280;--ink:#e8efe9;--soft:#a5b9b2;--line:#2b3f39;--brand:#8fd3bd;--on:#0b1f1a;--warn:#f0a47c;--ok:#8fd3a8}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:break-word}
a{color:var(--brand)}header,main,footer{max-width:44rem;margin:0 auto;padding:1rem 1.25rem}
header{display:flex;align-items:center;gap:.6rem;padding-top:1.5rem;font-weight:650}header img{width:26px;height:26px;border-radius:6px}header a{color:inherit;text-decoration:none}
nav{margin-left:auto;display:flex;gap:1rem;font-weight:400;font-size:.93rem}nav a{color:var(--soft)}
footer{color:var(--soft);font-size:.88rem;padding:2.5rem 1.25rem 3rem}footer a{color:inherit}
h1{font-size:1.75rem;line-height:1.25;margin:1.2rem 0 .6rem}h2{font-size:1.2rem;margin:2.2rem 0 .5rem}h3{font-size:1rem;margin:1.4rem 0 .3rem}
p,ul,ol,table{margin:.6rem 0}li{margin:.3rem 0}code{font:.9em ui-monospace,Menlo,monospace;background:color-mix(in srgb,var(--ink) 8%,transparent);padding:.1em .35em;border-radius:4px;overflow-wrap:anywhere}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:1.4rem;margin:1.2rem 0}
.narrow{max-width:30rem}.soft{color:var(--soft);font-size:.92rem}.warn{color:var(--warn)}.ok{color:var(--ok)}
.btn{display:flex;align-items:center;justify-content:center;gap:.6rem;width:100%;min-height:46px;margin:.6rem 0;padding:.6rem 1rem;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--ink);font:inherit;font-weight:550;text-decoration:none;cursor:pointer}
.btn.main{background:var(--brand);border-color:var(--brand);color:var(--on)}.btn:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid color-mix(in srgb,var(--brand) 55%,transparent);outline-offset:2px}
.btn.link{border:0;width:auto;min-height:0;display:inline;padding:0;margin:0;color:var(--soft);text-decoration:underline;font-weight:400}
label.row{display:flex;gap:.7rem;align-items:flex-start;padding:.55rem 0;border-top:1px solid var(--line)}label.row:first-of-type{border-top:0}label.row input{margin-top:.35rem;width:18px;height:18px;flex:none}label.row small{display:block;color:var(--soft)}label.row span{overflow-wrap:anywhere}
input[type=email],input[inputmode=numeric]{width:100%;min-height:46px;font:inherit;padding:.5rem .8rem;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);margin:.3rem 0 .6rem}
fieldset{border:0;padding:0;margin:1.2rem 0}legend{font-weight:650;padding:0}table{border-collapse:collapse;width:100%;font-size:.95rem}td,th{text-align:left;vertical-align:top;padding:.5rem .6rem .5rem 0;border-top:1px solid var(--line)}
.mail{display:flex;gap:.8rem;align-items:center;justify-content:space-between;border-top:1px solid var(--line);padding:.7rem 0;flex-wrap:wrap}.mail span{overflow-wrap:anywhere}.mail form{margin:0}
`.trim();

const STYLE_HASH = `'sha256-${crypto.createHash('sha256').update(STYLE).digest('base64')}'`;

export interface PageOptions {
  title: string;
  description?: string;
  status?: number;
  /** false on sign-in, consent and connect pages. */
  index?: boolean;
  /** Path of this page on the inbox host, for the canonical link. */
  canonical?: string;
  /**
   * Browsers apply form-action to the redirect after a POST as well, so the
   * consent page names the origin or scheme of its validated redirect_uri.
   */
  formTarget?: string;
  headers?: HeadersInit;
}

/** A whole page. No script, no third-party request, and no main-site link in the frame around the body. */
export function page(body: Html, options: PageOptions): Response {
  const formAction = options.formTarget ? `'self' ${options.formTarget}` : `'self'`;
  const document = html`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${options.title}</title>
${options.description && html`<meta name="description" content="${options.description}">`}
${options.index ? options.canonical && html`<link rel="canonical" href="${options.canonical}">` : html`<meta name="robots" content="noindex">`}
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><style>${raw(STYLE)}</style></head>
<body><header><a href="/"><img src="/favicon.svg" alt="" width="26" height="26"></a><a href="/">MCPEmails Mailboxes</a>
<nav><a href="/docs">Docs</a><a href="/connect">Mailboxes</a><a href="/support">Support</a></nav></header>
<main>${body}</main>
<footer><a href="/docs">Docs</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/support">Support</a><br>
Albretsen AS, Norway</footer></body></html>`;
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', options.index ? 'public, max-age=0, must-revalidate' : 'no-store');
  headers.set('Content-Security-Policy',
    `default-src 'none'; style-src ${STYLE_HASH}; img-src 'self'; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`);
  // Not no-referrer: a browser then sends `Origin: null` with a form on the
  // page, and router.ts refuses the post.
  headers.set('Referrer-Policy', options.index ? 'strict-origin-when-cross-origin' : 'same-origin');
  return new Response(document.value, { status: options.status ?? 200, headers });
}
