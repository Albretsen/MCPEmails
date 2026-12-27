#!/usr/bin/env node
// From apps/web: node scripts/build-questionnaire.mjs [en fr ...]
// Uses the same local Chrome workflow as build-dpa-pdf.mjs. For all ten
// languages install CJK fonts or use a Mac with the system fonts enabled.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { questionnaire, QUESTIONNAIRE_LOCALES } from '../app/[locale]/trust/questionnaire.mjs';

const web = dirname(dirname(fileURLToPath(import.meta.url)));
const chrome = process.env.CHROME ||
  ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) throw new Error('No Chrome found. Set CHROME=/path/to/chrome');

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const mark = readFileSync(join(web, 'public/logo-mark.svg'), 'utf8');
const digits = n => String(n).padStart(2, '0');

function layout(locale, doc) {
  const prefix = locale === 'en' ? '' : '/' + locale;
  const links = ['trust', 'dpa', 'security', 'privacy', 'terms'].map(path => {
    const address = 'mcpemails.com' + prefix + '/' + path;
    return `<a href="https://${address}">${address}</a>`;
  });
  const signing = '/dpa/sign';
  const answer = text => escape(text).replaceAll('privacy@mcpemails.com',
    '<a href="mailto:privacy@mcpemails.com">privacy@mcpemails.com</a>').replace(signing,
    `<a href="https://mcpemails.com${prefix}${signing}">${signing}</a>`);
  let item = 0;
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8">
<title>MCPEmails · ${escape(doc.title)} · ${doc.date} · v${doc.edition}</title>
<link rel="stylesheet" href="${pathToFileURL(join(web, 'fonts/fonts.css')).href}">
<style>
  @page { size:A4; margin:0 }
  * { box-sizing:border-box; print-color-adjust:exact }
  body { margin:0; font:11.5pt/1.45 Geist, Arial, sans-serif; color:#111b32 }
  :lang(ko) { word-break:keep-all }
  section { break-after:page; display:flex; flex-direction:column; min-height:296mm; padding:14mm 16mm 11mm }
  section:last-child { break-after:auto }
  header, footer { display:flex; align-items:center; justify-content:space-between }
  .brand { display:flex; align-items:center; gap:7pt; font-size:17pt; font-weight:600; letter-spacing:-.6pt }
  svg { width:25pt; height:25pt }
  .meta { color:#47556b; text-align:right; font-size:10pt }
  .rail { display:flex; gap:3pt; margin:14pt 0 20pt }
  .rail span { flex:1; height:3pt; background:#dfe5f3 }
  .rail .active { background:#2547e5 }
  h1 { font-size:25pt; line-height:1.2; margin:0 0 15pt; letter-spacing:-.6pt }
  main { display:flex; flex-direction:column; justify-content:space-around; flex:1 }
  article { display:flex; gap:12pt; align-items:baseline; padding:10pt 0; border-top:1px solid #dfe5f3; break-inside:avoid }
  .number { color:#2547e5; font:600 11pt 'Geist Mono', monospace }
  h2 { margin:0 0 5pt; font-size:12.75pt; line-height:1.3; font-weight:600 }
  p { margin:0; color:#3d4960 }
  footer { margin-top:14pt; padding-top:11pt; border-top:1px solid #cbd2e4; color:#4d596f; font-size:9pt }
  nav { display:flex; flex-wrap:wrap; gap:3pt 11pt; max-width:82% }
  a { color:#2547e5; text-decoration:none }
</style></head><body>
${doc.sections.map((s, i) => `<section>
<header>
  <div class="brand">${mark}MCPEmails</div>
  <div class="meta">${escape(doc.title)}<br>${locale.toUpperCase()} &nbsp;·&nbsp; ${doc.date} &nbsp;·&nbsp; v${doc.edition}</div>
</header>
<div class="rail">${doc.sections.map((_, j) => `<span class="${j === i ? 'active' : ''}"></span>`).join('')}</div>
<h1>${escape(s.title)}</h1>
<main>${s.items.map(({ q, a }) => `<article>
  <span class="number">${digits(++item)}</span>
  <div><h2>${escape(q)}</h2><p>${answer(a)}</p></div>
</article>`).join('')}</main>
<footer><nav>${links.join('')}</nav><div>${digits(i + 1)} / ${digits(doc.sections.length)}</div></footer>
</section>`).join('\n')}
</body></html>`;
}

const languages = process.argv.slice(2);
const temp = mkdtempSync(join(tmpdir(), 'questionnaire-'));
try {
  for (const locale of languages.length ? languages : QUESTIONNAIRE_LOCALES) {
    if (!QUESTIONNAIRE_LOCALES.includes(locale)) throw new Error('Unknown language ' + locale);
    const doc = questionnaire(locale);
    const html = join(temp, locale + '.html');
    const pdf = join(temp, locale + '.pdf');
    writeFileSync(html, layout(locale, doc));
    execFileSync(chrome, [
      '--headless', '--disable-gpu', '--no-pdf-header-footer',
      '--user-data-dir=' + join(temp, 'profile'), '--print-to-pdf=' + pdf, pathToFileURL(html).href,
    ], { stdio: 'pipe', timeout: 30000 });
    const result = await PDFDocument.load(readFileSync(pdf));
    if (result.getPageCount() !== doc.sections.length) throw new Error('Page overflow in ' + locale);
    // Bind each published file to the exact review copy tested by node:test.
    result.setSubject(createHash('sha256').update(JSON.stringify(doc)).digest('hex'));
    result.setAuthor('Albretsen AS');
    writeFileSync(join(web, 'public', doc.href), await result.save());
    console.log(doc.href);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
