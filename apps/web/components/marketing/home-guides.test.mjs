// ---------------------------------------------------------------------------
// Home page: the row of setup-guide links under "What is an email MCP server".
//
// Run with: npm run test:home-guides
//
// Until 2026-10-20 the home page linked no blog post at all, while the three
// setup guides below take 58% of blog search clicks. This renders the real
// WhatIs section with the real messages in every locale and pins the three
// links, their locale-aware Link, and their anchor text.
// ---------------------------------------------------------------------------

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { JSDOM } from 'jsdom';

mock.module(new URL('../../src/i18n/navigation.ts', import.meta.url).href, {
  namedExports: {
    Link: ({ href, children, ...rest }) => createElement('a', { ...rest, href, 'data-intl-link': '' }, children),
    usePathname: () => '/',
    useRouter: () => ({}),
    redirect: () => {},
    getPathname: () => '/',
  },
});

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://mcpemails.com/' });
globalThis.window ??= dom.window;
globalThis.document ??= dom.window.document;
globalThis.self ??= globalThis;

const { NextIntlClientProvider } = await import('next-intl');
const { renderToStaticMarkup } = await import('react-dom/server');
const { WhatIs, Features, HeroTextBlock, Pricing, Faq } = await import('./Sections.jsx');

const LOCALES = ['en', 'nb', 'es', 'fr', 'zh', 'de', 'ja', 'pt', 'ko', 'it'];
const { FREE_ACTION_ALLOWANCE, FREE_ACTION_GRACE_DAYS } = await import('../../src/lib/stripe/plans.ts');
const GUIDES = [
  ['/blog/connect-claude-to-email', 'guideClaude'],
  ['/blog/connect-chatgpt-to-email', 'guideChatgpt'],
  ['/blog/claude-imap-connector', 'guideImap'],
];
const homeFor = (locale) =>
  JSON.parse(readFileSync(new URL(`../../messages/${locale}/home.json`, import.meta.url), 'utf8'));

for (const locale of LOCALES) {
  test(`${locale}: the home page links the three setup guides`, () => {
    const home = homeFor(locale);
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, { locale, messages: { home }, timeZone: 'UTC' }, createElement(WhatIs)),
    );
    const anchors = [...new JSDOM(html).window.document.querySelectorAll('a')];
    for (const [href, key] of GUIDES) {
      const a = anchors.find((el) => el.getAttribute('href') === href);
      assert.ok(a, `no link to ${href}`);
      assert.ok(home.whatIs[key]?.trim(), `no whatIs.${key}`);
      assert.equal(a.textContent, home.whatIs[key]);
      assert.equal(a.hasAttribute('data-intl-link'), true, `${href} is not a locale Link`);
    }
  });
}

for (const locale of LOCALES) {
  test(`${locale}: the hero, Free card and FAQ agree on the monthly allowance`, () => {
    const home = homeFor(locale);
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, { locale, messages: { home }, timeZone: 'UTC' },
        createElement(HeroTextBlock), createElement(Pricing), createElement(Faq)),
    );
    const doc = new JSDOM(html).window.document;
    assert.ok(doc.querySelector('h1 .accent')?.textContent.trim());
    const allowance = String(FREE_ACTION_ALLOWANCE);
    assert.ok(doc.querySelector('.hero-meta').textContent.includes(allowance));
    for (const selector of ['.price li', '.faq-a']) {
      const answers = [...doc.querySelectorAll(selector)].map((el) => el.textContent);
      assert.ok(answers.some((line) => line.includes(allowance) && line.includes(String(FREE_ACTION_GRACE_DAYS))), selector);
    }
  });
}

const { default: Meeting } = await import('../../app/[locale]/Meeting.tsx');

for (const locale of LOCALES) {
  test(`${locale}: meeting example links both setup pages in a supported language`, () => {
    const html = renderToStaticMarkup(createElement(Meeting, { locale }));
    const page = new JSDOM(html).window.document;
    const prefix = ['nb', 'es', 'fr'].includes(locale) ? '/' + locale : '';
    assert.deepEqual([...page.links].map(a => a.getAttribute('href')), [
      prefix + '/calendar', prefix + '/contacts',
    ]);
    assert.ok(page.querySelector('blockquote')?.textContent.includes('Nina'));
    assert.ok(page.querySelector('figcaption')?.textContent.trim());
  });
}

const { Permissions } = await import('../../app/lab/air-final/Mail.tsx');
const { StoresProvider } = await import('./StoreLinks.jsx');
const { routing } = await import('../../src/i18n/routing.ts');
const { phoneAlert } = await import('./phone-alert-copy.ts');
// The native workspace is present on staging only. Check parity there as well.
const noticeFile = new URL('../../../mobile/src/i18n/notices.ts', import.meta.url);
const notices = existsSync(noticeFile) ? (await import(noticeFile.href)).default : null;

function renderPermissions(Section, locale, stores) {
  const html = renderToStaticMarkup(
    createElement(NextIntlClientProvider, { locale, messages: { home: homeFor(locale) }, timeZone: 'UTC' },
      createElement(StoresProvider, { value: stores }, createElement(Section))),
  );
  return new JSDOM(html).window.document;
}

test('the sending section shows the actual phone alert in every language, with stores behind a disclosure', () => {
  for (const locale of LOCALES) {
    const doc = renderPermissions(Features, locale, true);
    const item = doc.querySelector('#features li:nth-child(3)');
    const sample = item.querySelector('figure');
    assert.ok(sample.querySelector('figcaption').textContent.includes('MCPEmails'), locale);
    const [label, message] = phoneAlert[locale];
    assert.ok(sample.querySelector('figcaption').textContent.includes(label), locale);
    assert.ok(sample.textContent.includes(message), locale);
    if (notices) assert.equal(message, notices['An approval is ready for review.'][routing.locales.indexOf(locale)], locale);
    assert.equal(item.querySelector('[data-phone-companion="home"] button')?.getAttribute('aria-expanded'), 'false', locale);
    assert.equal(item.querySelectorAll('[data-phone-companion] a').length, 0, locale);
  }
});

test('both home variants omit the entire example where stores are unavailable', () => {
  for (const section of [Features, Permissions]) {
    for (const available of [false, true]) {
      const doc = renderPermissions(section, 'en', available);
      assert.equal(doc.body.textContent.includes('A request is waiting for your decision.'), available);
      assert.equal(doc.querySelectorAll('[data-phone-companion="home"]').length, Number(available));
    }
  }
});
