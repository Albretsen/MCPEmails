// Pins the claim rules for the /for/<profession> pages (src/lib/personas/verticals.mjs).
// These pages are read by lawyers and brokers who will hold us to every word,
// so the cheap mistakes are caught here rather than in review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { professionFooter, teamFooter } from './team-footer.mjs';
import { safeLandingPath } from '../acquisition-context.mjs';
import { VERTICAL_SLUGS, VERTICALS, verticalPath, verticalSourceLocale } from './verticals.mjs';

// Read from disk: Node needs an import attribute for JSON that the Next
// bundler path in verticals.mjs does not use. Without a locale: the language the
// page is written in, English for all but the pages made for one language.
const getVerticalCopy = async (slug, locale = verticalSourceLocale(slug)) =>
  JSON.parse(readFileSync(new URL(`./verticals/${locale}/${slug}.json`, import.meta.url), 'utf8'));

function shape(value, path = '') {
  if (Array.isArray(value)) return [`${path}[${value.length}]`, ...value.flatMap((v, i) => shape(v, `${path}[${i}]`))];
  if (value && typeof value === 'object') return Object.entries(value).filter(([k]) => k !== '_rules').flatMap(([k, v]) => shape(v, `${path}.${k}`));
  return [path];
}

function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) if (k !== '_rules') strings(v, out);
  }
  return out;
}

for (const slug of VERTICAL_SLUGS) {
  test(`${slug}: copy loads and has every section`, async () => {
    const copy = await getVerticalCopy(slug);
    for (const key of ['meta', 'hero', 'pains', 'day', 'safety', 'providers', 'faq', 'ctaBand']) {
      assert.ok(copy[key], `${slug} is missing ${key}`);
    }
    assert.ok(copy.meta.title.length <= 60 && copy.meta.description.length <= 160);
    assert.ok(copy.day.prompts.length >= 3);
    if (slug !== 'law-firms') assert.equal(copy.ctaBand.secondaryPath, '/pricing');
    assert.ok(copy._rules, `${slug} needs a _rules note`);
  });

  test(`${slug}: house style and claim rules`, async () => {
    const all = strings(await getVerticalCopy(slug));
    for (const s of all) {
      assert.ok(!s.includes('—'), `em dash in: ${s}`);
      assert.ok(!/<(?!\/?b>)/.test(s), `only <b> tags allowed: ${s}`);
      assert.ok(!/HIPAA|GDPR[- ]compliant|ISO 27001|certified|privilege/i.test(s), `compliance claim: ${s}`);
      assert.ok(!/30 days|one click|MCP Emails/i.test(s), `banned phrase: ${s}`);
      if (/SOC 2/.test(s)) assert.match(s, /does not hold a SOC 2/, `SOC 2 may only be named to say we have none: ${s}`);
      if (/Microsoft 365/.test(s) && /connect/i.test(s) && /Sign in with Microsoft|signing in with Microsoft/.test(s)) {
        assert.match(s, /admin/, `Microsoft 365 connect copy must name the admin approval: ${s}`);
      }
      if (/Microsoft 365/.test(s) && /Microsoft 登录/.test(s)) {
        assert.match(s, /管理员/, `Microsoft 365 connect copy must name the admin approval: ${s}`);
      }
    }
  });

  for (const locale of VERTICALS[slug].locales.filter((l) => l !== verticalSourceLocale(slug))) {
    test(`${slug} ${locale}: same shape and links as English, no em dashes, only <b>`, async () => {
      const en = await getVerticalCopy(slug, 'en');
      const tr = await getVerticalCopy(slug, locale);
      assert.deepEqual(shape(tr), shape(en));
      const hrefs = (c) => JSON.stringify(c).match(/"href":"[^"]+"/g);
      assert.deepEqual(hrefs(tr), hrefs(en));
      for (const s of strings(tr)) {
        assert.ok(!s.includes('\u2014'), `em dash in: ${s}`);
        assert.ok(!/<(?!\/?b>)/.test(s), `only <b> tags allowed: ${s}`);
        assert.ok(!/HIPAA|ISO 27001|MCP Emails/i.test(s), `banned claim or brand: ${s}`);
      }
      assert.ok(tr.meta.title.length <= 60, `${locale} title ${tr.meta.title.length}`);
      assert.ok(tr.meta.description.length <= 160, `${locale} description ${tr.meta.description.length}`);
    });
  }

  test(`${slug}: internal links point at pages that exist`, () => {
    const source = verticalSourceLocale(slug);
    const raw = readFileSync(new URL(`./verticals/${source}/${slug}.json`, import.meta.url), 'utf8');
    for (const [, href] of raw.matchAll(/"href": "([^"]+)"/g)) {
      if (href.startsWith('/blog/')) {
        if (source === 'en') assert.ok(existsSync(new URL(`../blog/posts/${href.slice(6)}.js`, import.meta.url)), href);
        for (const locale of VERTICALS[slug].locales.filter((l) => l !== 'en')) {
          assert.ok(existsSync(new URL(`../blog/translations/${href.slice(6)}/${locale}.js`, import.meta.url)), href);
        }
        continue;
      }
      assert.match(href, /^\/(connect\/[a-z0-9-]+|invoice-collection|privacy|dpa|self-hosting|security|docs\/providers)$/, href);
    }
  });
}

test('vertical routes are public, attributable and advertise only published translations', () => {
  const proxy = readFileSync(new URL('../../../proxy.ts', import.meta.url), 'utf8');
  const locales = readdirSync(new URL('./verticals/', import.meta.url), { withFileTypes: true })
    .filter((dir) => dir.isDirectory()).map((dir) => dir.name);
  for (const slug of VERTICAL_SLUGS) {
    const path = verticalPath(slug);
    assert.ok(proxy.includes(`'${path}'`), path);
    assert.equal(safeLandingPath(path), path);
    const published = locales.filter((locale) =>
      existsSync(new URL(`./verticals/${locale}/${slug}.json`, import.meta.url)));
    assert.deepEqual([...VERTICALS[slug].locales].sort(), published.sort(), slug);
  }
});

test('footer links point only to translated team pages', () => {
  assert.deepEqual(Object.keys(teamFooter).sort(), [...VERTICALS.teams.locales].sort());
});

test('a page without English is written in its first language and linked from that footer', () => {
  const own = VERTICAL_SLUGS.filter((slug) => !VERTICALS[slug].locales.includes('en'));
  assert.deepEqual(own, ['foreign-trade']);
  for (const slug of own) {
    const source = verticalSourceLocale(slug);
    assert.equal(source, VERTICALS[slug].locales[0]);
    assert.equal(professionFooter[source].path, verticalPath(slug));
  }
  assert.deepEqual(Object.keys(professionFooter), own.map(verticalSourceLocale));
  assert.equal(verticalSourceLocale('teams'), 'en');
});
