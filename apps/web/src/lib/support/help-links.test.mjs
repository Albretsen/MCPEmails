// ---------------------------------------------------------------------------
// Every link the help page shows, in every language, against the pages that
// really exist: the folders under app/[locale] and the provider and client
// registries the dynamic routes answer from. Also docsPath, the guide links in
// setup, which go through the same list.
//
// Run with: node --test --experimental-strip-types
//   --import ./scripts/register-dom-tests.mjs src/lib/support/help-links.test.mjs
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

import { CLIENTS, clientLocales } from '../clients/clients.mjs';
import { clientHubLocales } from '../clients/content.mjs';
import { providerLocales } from '../connect/providers.mjs';
import { releasedProviders } from '../connect/release.mjs';
import { LOCALES as INVOICE_LOCALES, PATH as INVOICE_PATH } from '../invoices/landing.mjs';
import { CHIP_CLIENTS } from '../onboarding/clients.mjs';
import { docsPath } from '../onboarding/connect-steps.mjs';
import { getHelpCenterData } from './help-center-data.mjs';
import { HELP_LOCALES } from './help-content.mjs';
import { articleLinkHref, partialPages } from './help-links.mjs';

const PAGES = new URL('../../../app/%5Blocale%5D/', import.meta.url);
const released = new Set(releasedProviders().map((p) => p.slug));
const clients = new Set(CLIENTS.map((c) => c.slug));

/** A page in the folder that answers in every language: one that can say notFound() can not be counted on. */
function holdsPage(dir) {
  const page = existsSync(dir) && readdirSync(dir).find((f) => /^page\.(js|jsx|tsx)$/.test(f));
  return Boolean(page) && !readFileSync(new URL(page, dir), 'utf8').includes('notFound()');
}

/** The languages a path (no prefix) answers in, or [] when no page answers. */
function pageLocales(path) {
  const [section, slug, ...deeper] = path.split('/').filter(Boolean);
  if (deeper.length === 0 && section === 'connect' && released.has(slug)) return providerLocales(slug);
  if (path === '/docs/clients') return clientHubLocales();
  if (path === INVOICE_PATH) return INVOICE_LOCALES;
  if (deeper.length === 0 && section === 'docs' && clients.has(slug)) return clientLocales(slug);
  // A route group, app/[locale]/docs/(catalogue), adds nothing to the URL.
  const folder = path.slice(1);
  const candidates = [folder && `${folder}/`, ...(section === 'docs' ? [`docs/(catalogue)/${folder.slice(5)}/`] : [])];
  return candidates.some((c) => holdsPage(new URL(c, PAGES))) ? HELP_LOCALES : [];
}

/** Why a link is dead, or null. */
function dead(href) {
  if (/^(#|https?:|mailto:|\/dashboard)/.test(href)) return null;
  const [path] = href.split(/[?#]/);
  const [, first] = path.split('/');
  const locale = HELP_LOCALES.includes(first) ? first : 'en';
  const bare = locale === 'en' ? path : path.slice(locale.length + 1) || '/';
  return pageLocales(bare).includes(locale) ? null : `${href} has no page`;
}

test('no help link in any language leads to a page that does not exist', async () => {
  const broken = [];
  let checked = 0;
  for (const locale of HELP_LOCALES) {
    const { categories, index } = await getHelpCenterData(locale);
    const articles = categories.flatMap((c) => c.articles);
    const ids = new Set(articles.map((a) => a.id));
    const links = [
      ...articles.flatMap((a) => a.links.map((l) => [a.id, articleLinkHref(locale, l.href)])),
      ...index.map((e) => [e.id, e.href]),
    ];
    for (const [from, href] of links) {
      checked += 1;
      const problem = dead(href);
      if (problem) broken.push(`${locale} ${from}: ${problem}`);
      const anchor = /#article-(.+)$/.exec(href);
      if (anchor && !ids.has(anchor[1])) broken.push(`${locale} ${from}: no article ${anchor[1]}`);
    }
  }
  assert.deepEqual(broken, []);
  assert.ok(checked > 3000, `${checked} links read`);
});

test('the check itself notices a dead link', () => {
  assert.equal(dead('/zh/connect/bt'), '/zh/connect/bt has no page');
  assert.equal(dead('/connect/bt'), null);
  assert.equal(dead('/zh/docs/nothing-here'), '/zh/docs/nothing-here has no page');
  assert.equal(dead('/zh/docs#errors'), null);
  assert.equal(dead('/zh/impressum'), '/zh/impressum has no page');
});

test('a guide missing in the language opens in English, one that exists keeps the language', () => {
  assert.equal(articleLinkHref('zh', '/connect/yahoo-japan'), '/connect/yahoo-japan');
  assert.equal(articleLinkHref('zh', '/invoice-collection'), '/zh/invoice-collection');
  assert.equal(articleLinkHref('ja', '/connect/yahoo-japan'), '/ja/connect/yahoo-japan');
  assert.equal(articleLinkHref('zh', '/connect/qq'), '/zh/connect/qq');
  assert.equal(articleLinkHref('ko', '/docs/cursor#oauth'), '/docs/cursor#oauth');
});

test('the list of partly translated guides matches the registries', () => {
  for (const [path, locales] of partialPages()) {
    assert.deepEqual([...locales].sort(), [...pageLocales(path)].sort(), path);
  }
});

test('the setup guide link keeps the language wherever the guide exists in it', () => {
  for (const client of CHIP_CLIENTS) {
    const english = docsPath(client);
    const locales = clientLocales(english.slice('/docs/'.length));
    assert.ok(locales.includes('en'), client);
    for (const locale of HELP_LOCALES) {
      const want = locale !== 'en' && locales.includes(locale) ? `/${locale}${english}` : english;
      assert.equal(docsPath(client, locale), want, `${client} ${locale}`);
    }
  }
});
