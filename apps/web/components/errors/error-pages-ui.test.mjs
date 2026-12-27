// ---------------------------------------------------------------------------
// The 404 and error pages: which language they are in, and where they lead.
//
// Run with: npm run test:error-pages
//
// They have no locale provider around them, so the page picks the language
// itself: the one in the address, then the visitor's own choice, then the
// browser's, then English. The server only knows the address. The first render
// in the browser has to match what it sent, or React throws the page away.
//
// The texts themselves are checked in app/error-copy.test.mjs. This file
// compares with that module, never with literal translations.
// ---------------------------------------------------------------------------

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

const window = installDom();
Object.defineProperty(globalThis, 'localStorage', { value: window.localStorage, configurable: true, writable: true });

// The address, as usePathname() reads it. `serverPath` stands in for a render
// on the server, where there is no window.
let serverPath = null;
mock.module(new URL('../../scripts/test-stubs/next-navigation.mjs', import.meta.url).href, {
  namedExports: { usePathname: () => serverPath ?? window.location.pathname },
});

const { act } = await import('react');
const { hydrateRoot } = await import('react-dom/client');
const { renderToString } = await import('react-dom/server');
const { NotFoundPage, ErrorPage, CriticalErrorPage } = await import('./ErrorPages.jsx');
const { errorPageCopy } = await import('../../app/error-copy.mjs');
const { languageTag } = await import('../../src/i18n/locale-policy.mjs');

/** A visitor at `path` with this stored choice and these browser languages. */
function visit(t, { path = '/', stored = null, languages = ['en-US'] }) {
  window.history.replaceState(null, '', path);
  localStorage.clear();
  if (stored) localStorage.setItem('mcpe-locale', stored);
  Object.defineProperty(window.navigator, 'languages', { value: languages, configurable: true });
  t.after(() => {
    window.history.replaceState(null, '', '/dashboard');
    localStorage.clear();
    serverPath = null;
  });
}

async function show(t, element) {
  const view = await mount(element);
  t.after(() => view.unmount());
  return view.container;
}

const langOf = (container) => container.querySelector('.auth-shell').getAttribute('lang');
const hrefs = (container) => [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));

const CHOICES = [
  ['the address wins over everything', { path: '/zh/nonsense', stored: 'de', languages: ['fr-FR'] }, 'zh'],
  ['then the visitor\'s own choice', { path: '/nonsense', stored: 'zh', languages: ['fr-FR'] }, 'zh'],
  ['then the browser', { path: '/nonsense', languages: ['sv-SE', 'zh-CN', 'en'] }, 'zh'],
  ['a stored value that is no language is ignored', { path: '/nonsense', stored: 'klingon', languages: ['ko-KR'] }, 'ko'],
  ['then English', { path: '/nonsense', languages: ['sv-SE'] }, 'en'],
  ['a signed-in address has no language of its own', { path: '/dashboard/zh', languages: ['pt-BR'] }, 'pt'],
];

for (const [name, visitor, locale] of CHOICES) {
  test(`404, ${name}`, async (t) => {
    visit(t, visitor);
    const page = await show(t, createElement(NotFoundPage));
    const copy = errorPageCopy(locale);
    assert.equal(langOf(page), languageTag(locale));
    assert.equal(page.querySelector('h1').textContent, copy.notFoundTitle);
    assert.equal(document.title, `404 – ${copy.notFoundTitle} · MCPEmails`);
  });

  test(`error page, ${name}`, async (t) => {
    visit(t, visitor);
    const page = await show(t, createElement(ErrorPage, { reset() {} }));
    assert.equal(langOf(page), languageTag(locale));
    assert.equal(page.querySelector('h1').textContent, errorPageCopy(locale).errorTitle);
  });
}

test('the links lead to the home and help page of the language on screen', async (t) => {
  visit(t, { path: '/zh/nonsense' });
  const page = await show(t, createElement(NotFoundPage));
  assert.deepEqual(hrefs(page), ['/zh', '/dashboard', '/zh', '/zh/help']);
});

test('in English they are the addresses without a prefix', async (t) => {
  visit(t, { path: '/nonsense' });
  const page = await show(t, createElement(NotFoundPage));
  assert.deepEqual(hrefs(page), ['/', '/dashboard', '/', '/help']);
});

test('the error page offers a retry, and the support address as a link', async (t) => {
  visit(t, { path: '/zh/pricing' });
  let resets = 0;
  const page = await show(t, createElement(ErrorPage, { reset: () => { resets += 1; } }));
  assert.deepEqual(hrefs(page), ['/zh', 'mailto:support@mcpemails.com', '/dashboard', '/zh', '/zh/help']);
  await flush(() => page.querySelector('button').click());
  assert.equal(resets, 1);
  assert.doesNotMatch(page.textContent, /[{}]/, 'no placeholder is left on screen');
});

test('the critical error page takes its language from the page around it', async (t) => {
  visit(t, { path: '/nonsense' });
  let resets = 0;
  const page = await show(t, createElement(CriticalErrorPage, { locale: 'zh', reset: () => { resets += 1; } }));
  assert.equal(langOf(page), languageTag('zh'));
  assert.deepEqual(hrefs(page), ['mailto:support@mcpemails.com', '/zh', '/zh/help']);
  await flush(() => page.querySelector('button').click());
  assert.equal(resets, 1);
});

test('on the server: the language of the address, English when it has none', (t) => {
  visit(t, { stored: 'de', languages: ['fr-FR'] });
  for (const [path, locale] of [['/zh/nonsense', 'zh'], ['/nonsense', 'en'], ['/_not-found', 'en'], [null, 'en']]) {
    serverPath = path ?? '';
    const html = renderToString(createElement(NotFoundPage));
    assert.ok(html.includes(`lang="${languageTag(locale)}"`), `${path}: ${html.slice(0, 80)}`);
  }
  assert.match(renderToString(createElement(ErrorPage)), /class="auth-shell" lang="en"/, 'the error page does not know its address there');
});

for (const [name, path, languages, first, then] of [
  ['English from the server becomes Chinese for a Chinese browser', '/nonsense', ['zh-CN'], 'en', 'zh'],
  ['a Chinese address is Chinese from the start', '/zh/nonsense', ['en-US'], 'zh', 'zh'],
]) {
  test(`hydration: ${name}, with nothing for React to report`, async (t) => {
    visit(t, { path, languages });
    serverPath = path;
    const container = document.createElement('div');
    container.innerHTML = renderToString(createElement(NotFoundPage));
    assert.equal(langOf(container), languageTag(first));
    const sent = container.firstChild;
    document.body.appendChild(container);

    const errors = [];
    const previousError = console.error;
    console.error = (...args) => { errors.push(args.map(String).join(' ')); };
    let root;
    t.after(async () => {
      console.error = previousError;
      await act(async () => { root.unmount(); });
      container.remove();
    });
    await act(async () => {
      root = hydrateRoot(container, createElement(NotFoundPage), { onRecoverableError: (err) => errors.push(String(err)) });
    });

    assert.equal(langOf(container), languageTag(then));
    assert.equal(container.querySelector('h1').textContent, errorPageCopy(then).notFoundTitle);
    assert.equal(container.firstChild === sent, true, 'the page that was sent is kept, not drawn again');
    assert.deepEqual(errors, []);
  });
}
