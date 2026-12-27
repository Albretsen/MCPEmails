// ---------------------------------------------------------------------------
// Rules a Chinese reader depends on that live in stylesheets and metadata.
//
// Run with: node --test --experimental-strip-types
//   --import ./scripts/register-dom-tests.mjs src/i18n/chinese-reading.test.mjs
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { TRUST_LOCALES, trustPageCopy } from '../../app/[locale]/trust/content.mjs';

const styles = new URL('../../styles/', import.meta.url);
const css = (file) => readFileSync(new URL(file, styles), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const FONTS = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC"';

/** Every rule as [selector with its parents, declarations], nesting included. */
function rules(source) {
  const out = [];
  const open = [];
  let text = '';
  for (const c of source) {
    if (c === '{') {
      open.push({ selector: text.trim().replace(/\s+/g, ' '), body: '' });
      text = '';
    } else if (c === '}') {
      const rule = open.pop();
      out.push([rule.selector, rule.body + text]);
      text = '';
    } else {
      text += c;
      if (c === ';') {
        if (open.length) open.at(-1).body += text;
        text = '';
      }
    }
  }
  return out;
}

const chinese = [...rules(css('marketing.css')), ...rules(css('air/foundation.css'))].filter(([s]) => s.includes(':lang(zh)'));
const upright = chinese.filter(([, body]) => /font-style: normal !important/.test(body) && /letter-spacing: 0 !important/.test(body));

test('Chinese pages name Chinese fonts, and the slanted display face is out', () => {
  const root = [...rules(css('colors_and_type.css')), ...chinese].filter(([s]) => s === ':root:lang(zh)').map(([, body]) => body).join('');
  for (const name of ['--font-sans', '--font-mono', '--font-display']) {
    assert.match(root, new RegExp(`${name}: [^;]*${FONTS}`), name);
  }
  assert.equal(root.includes('Instrument Serif'), false);
  assert.match(root, /line-break: strict/);
  assert.match(root, /word-break: normal/);
});

test('every slanted text in either design is upright in Chinese', () => {
  const covered = upright.map(([s]) => s).join(' ');
  const missed = [];
  for (const file of ['marketing.css', 'theme.css', ...readdirSync(new URL('air/', styles)).filter((f) => f.endsWith('.css')).map((f) => `air/${f}`)]) {
    for (const [selector, body] of rules(css(file))) {
      if (!/font-style: *italic|font: *italic/.test(body)) continue;
      const last = selector.split(' ').at(-1).replace(/[()]/g, '');
      if (!new RegExp(`(^|[ (,])${last.replace('.', '\\.')}([ ,)]|$)`).test(covered)) missed.push(`${file} ${selector}`);
    }
  }
  assert.deepEqual(missed, []);
});

test('no web font is loaded for Chinese', () => {
  for (const file of ['marketing.css', 'air/foundation.css']) {
    for (const [selector, body] of rules(css(file)).filter(([s]) => s === '@font-face')) {
      assert.equal(/PingFang|YaHei|Noto|unicode-range: *U\+[4-9]/i.test(body), false, `${file} ${selector}`);
    }
  }
});

test('/trust is announced only in the languages it is written in', () => {
  assert.equal(TRUST_LOCALES.includes('zh'), true);
  assert.equal(TRUST_LOCALES.includes('ja'), true);
  for (const locale of TRUST_LOCALES.filter((l) => l !== 'en')) {
    assert.notEqual(trustPageCopy(locale).meta.title, trustPageCopy('en').meta.title, locale);
  }
  const sitemap = readFileSync(new URL('../../app/sitemap.ts', import.meta.url), 'utf8');
  assert.deepEqual(sitemap.match(/\{ path: '\/trust',.*/g)?.map((l) => /locales: TRUST_LOCALES/.test(l)), [true]);
  const page = readFileSync(new URL('../../app/[locale]/trust/page.js', import.meta.url), 'utf8');
  assert.match(page, /alternates: metaAlternatesFor\([^\n]*, TRUST_LOCALES\)/);
});
