import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDERS } from './providers.mjs';
import { ALL_CLIENTS } from '../clients/clients.mjs';
import { PRODUCTION_MCP_URL } from '../clients/mcp-url.mjs';
import { FULL_LOCALES, FROZEN_LOCALES, SCOPED_LOCALES } from '../../i18n/locale-policy.mjs';

/**
 * A translated provider or client page must be the SAME page as its English
 * source, in another language. The first 18 translated provider pages were
 * generated from an early English draft and never refreshed: every one of them
 * shipped without the gotchas, limits, FAQ and auth sections the English page
 * later gained, and Google filed most of them under "Crawled - currently not
 * indexed". This test makes that drift a failure instead of a surprise.
 *
 * What must match English exactly: the key structure (same keys, same array
 * lengths), `_sources`, the non-prose auth fields, internal link hrefs, and
 * every <code> span and every URL in each string. What must differ: the prose, so an untranslated copy of
 * the English file cannot pass as a translation.
 *
 * The exception is a client page a registry entry lists under `originals`
 * (clients.mjs): that language's page is its own text, with other links, steps
 * and questions. It has the English page's top-level sections and is checked by
 * originalProblems() instead.
 */

const here = dirname(fileURLToPath(import.meta.url));
const SETS = [
  { name: 'connect', dir: join(here, 'content'), registry: PROVIDERS },
  { name: 'clients', dir: join(here, '../clients/content'), registry: ALL_CLIENTS },
];
const ALLOWED_TAG = /^<\/?(b|code)>$/;
const VERBATIM = new Set(['_sources', 'auth.method', 'auth.status', 'auth.helpUrl', 'guide.href', 'persona.href', 'seeAlso.href']);

function leaves(value, path = '', out = new Map()) {
  if (Array.isArray(value)) value.forEach((v, i) => leaves(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) leaves(v, path ? `${path}.${k}` : k, out);
  } else out.set(path, value);
  return out;
}

const sorted = (xs) => [...xs].sort();
const codeSpans = (s) => sorted(s.match(/<code>[\s\S]*?<\/code>/g) ?? []);
// A URL ends at the first non-ASCII character too: Japanese puts no space
// between a URL and the text after it (https://mcpemails.com/api/mcpを...).
const urls = (s) => sorted((s.match(/https?:\/\/[^\s<"')\u0080-\uffff]+/g) ?? []).map((u) => u.replace(/[.,;:]+$/, '')));
const isVerbatim = (path) => [...VERBATIM].some((v) => path === v || path.startsWith(`${v}[`));

/** What each repeated section of a page needs: how many items at least, and the fields the page renders. */
const ORIGINAL_SECTIONS = {
  setup: { min: 3, fields: ['h', 'p'] },
  gotchas: { min: 2, fields: ['h', 'p'] },
  limits: { min: 2, fields: null },
  faq: { min: 4, fields: ['q', 'a'] },
};
const ORIGINAL_FIELDS = ['meta.title', 'meta.description', 'hero.eyebrow', 'hero.titleLine1', 'hero.titleLine2', 'hero.lead', 'hero.answer', 'method.title', 'method.body', 'ctaBand.title', 'ctaBand.sub'];

/** Everything wrong with a page written for its own language. `en` is the English page of the same client. */
function originalProblems(page, en) {
  const problems = [];
  const missing = Object.keys(en).filter((k) => !(k in page));
  const extra = Object.keys(page).filter((k) => !(k in en));
  if (missing.length || extra.length) problems.push(`top-level sections differ from English: missing [${missing}], extra [${extra}]`);

  const text = leaves(page);
  for (const path of ORIGINAL_FIELDS) if (!text.has(path)) problems.push(`${path} is missing`);
  for (const [section, { min, fields }] of Object.entries(ORIGINAL_SECTIONS)) {
    const items = page[section];
    if (!Array.isArray(items) || items.length < min) {
      problems.push(`${section} needs at least ${min} items`);
      continue;
    }
    items.forEach((item, i) => {
      if (fields ? fields.some((f) => typeof item?.[f] !== 'string') : typeof item !== 'string') {
        problems.push(`${section}[${i}] needs ${fields ? fields.join(' and ') : 'to be a string'}`);
      }
    });
  }
  for (const [path, value] of text) {
    if (typeof value !== 'string' || !value.trim()) { problems.push(`${path} is empty`); continue; }
    if (isVerbatim(path)) continue;
    if (value.includes('\u2014')) problems.push(`${path} contains an em dash`);
    const open = [];
    for (const tag of value.match(/<[^>]*>/g) ?? []) {
      if (!ALLOWED_TAG.test(tag)) problems.push(`${path} has a disallowed tag ${tag}`);
      else if (!tag.startsWith('</')) open.push(tag.slice(1));
      else if (open.pop() !== tag.slice(2)) problems.push(`${path} has unbalanced tags`);
    }
    if (open.length) problems.push(`${path} has unbalanced tags`);
  }
  if (![...text].some(([path, v]) => !isVerbatim(path) && typeof v === 'string' && urls(v).includes(PRODUCTION_MCP_URL))) {
    problems.push(`${PRODUCTION_MCP_URL} is not on the page`);
  }
  return problems;
}

test('a page written for its own language is checked for structure', () => {
  const item = { h: '标题', p: '正文' };
  const good = {
    _sources: ['https://example.com'],
    meta: { title: '标题', description: '描述' },
    hero: { eyebrow: '眉', titleLine1: '一', titleLine2: '二', lead: '导语', answer: `粘贴 ${PRODUCTION_MCP_URL}。` },
    method: { title: '方式', body: '<b>粗体</b>和<code>代码</code>' },
    setup: [item, item, item],
    gotchas: [item, item],
    limits: ['一', '二'],
    faq: Array(4).fill({ q: '问', a: '答' }),
    ctaBand: { title: '开始', sub: '连接' },
  };
  assert.deepEqual(originalProblems(good, good), []);
  const breaks = {
    'top-level': { ...good, extra: 'x' },
    'at least 3': { ...good, setup: [item, item] },
    'needs q and a': { ...good, faq: Array(4).fill({ q: '问' }) },
    'is empty': { ...good, limits: ['一', ' '] },
    'em dash': { ...good, limits: ['一', '二\u2014三'] },
    disallowed: { ...good, limits: ['一', '<a href="x">二</a>'] },
    unbalanced: { ...good, limits: ['一', '<b>二'] },
    'is missing': { ...good, meta: { title: '标题' } },
    'not on the page': { ...good, hero: { ...good.hero, answer: '粘贴 https://mcpemails.com/api/mcp2。' } },
  };
  for (const [expected, page] of Object.entries(breaks)) {
    assert.match(originalProblems(page, good).join('\n'), new RegExp(expected), expected);
  }
});

for (const { name, dir, registry } of SETS) {
  const locales = readdirSync(dir).filter((l) => l !== 'en');
  const originals = new Set(registry.flatMap((e) => (e.originals ?? []).map((l) => `${l}/${e.slug}.json`)));

  test(`${name}: every translated file mirrors its English source`, () => {
    for (const locale of locales) {
      for (const file of readdirSync(join(dir, locale))) {
        const where = `${name}/${locale}/${file}`;
        const enPath = join(dir, 'en', file);
        assert.ok(existsSync(enPath), `${where} has no English source`);
        if (originals.has(`${locale}/${file}`)) {
          const page = (path) => JSON.parse(readFileSync(path, 'utf8'));
          assert.deepEqual(originalProblems(page(join(dir, locale, file)), page(enPath)), [], where);
          continue;
        }
        const en = leaves(JSON.parse(readFileSync(enPath, 'utf8')));
        const tr = leaves(JSON.parse(readFileSync(join(dir, locale, file), 'utf8')));

        assert.deepEqual(sorted(tr.keys()), sorted(en.keys()), `${where}: key structure differs from English`);

        let changed = 0;
        for (const [path, enValue] of en) {
          const value = tr.get(path);
          if (typeof enValue !== 'string') {
            assert.equal(value, enValue, `${where} ${path}`);
            continue;
          }
          assert.equal(typeof value, 'string', `${where} ${path} is not a string`);
          assert.ok(value.trim().length > 0, `${where} ${path} is empty`);
          if (isVerbatim(path)) {
            assert.equal(value, enValue, `${where} ${path} must stay verbatim`);
            continue;
          }
          if (value !== enValue) changed++;
          assert.ok(!value.includes('\u2014'), `${where} ${path} contains an em dash`);
          for (const tag of value.match(/<[^>]*>/g) ?? []) {
            assert.match(tag, ALLOWED_TAG, `${where} ${path} has a disallowed tag ${tag}`);
          }
          assert.equal(
            (value.match(/<b>/g) ?? []).length,
            (value.match(/<\/b>/g) ?? []).length,
            `${where} ${path} has unbalanced <b>`,
          );
          assert.deepEqual(codeSpans(value), codeSpans(enValue), `${where} ${path}: <code> spans differ from English`);
          assert.deepEqual(urls(value), urls(enValue), `${where} ${path}: URLs differ from English`);
        }
        assert.ok(changed > en.size / 3, `${where} looks untranslated (${changed} of ${en.size} strings differ)`);
      }
    }
  });

  // The locale policy (src/i18n/locale-policy.mjs): every page ships in every
  // full locale, and may leave out a scoped (de, pt, ja, it, ko, zh) or frozen one, which then has no
  // page, no hreflang and no switcher link for it. Nothing outside those lists.
  test(`${name}: every entry lists every full locale, and only known locales`, () => {
    const known = new Set([...FULL_LOCALES, ...SCOPED_LOCALES, ...FROZEN_LOCALES]);
    for (const entry of registry) {
      for (const locale of FULL_LOCALES) {
        assert.ok(entry.locales.includes(locale), `${name} ${entry.slug} is missing the full locale ${locale}`);
      }
      for (const locale of entry.locales) {
        assert.ok(known.has(locale), `${name} ${entry.slug} lists ${locale}, which the locale policy does not know`);
      }
      for (const locale of entry.originals ?? []) {
        assert.ok(locale !== 'en' && entry.locales.includes(locale), `${name} ${entry.slug}: originals lists ${locale}, which has no page`);
      }
    }
  });

  test(`${name}: the registry's locales match the files on disk`, () => {
    for (const entry of registry) {
      const onDisk = readdirSync(dir).filter((l) => existsSync(join(dir, l, `${entry.slug}.json`)));
      assert.deepEqual(sorted(entry.locales), sorted(onDisk), `${name} ${entry.slug}`);
    }
  });
}
