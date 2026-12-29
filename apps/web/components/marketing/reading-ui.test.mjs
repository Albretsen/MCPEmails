// ---------------------------------------------------------------------------
// The language bar, and the app store links in the footer.
//
// Run with: node --test --experimental-strip-types
//   --import ./scripts/register-dom-tests.mjs components/marketing/reading-ui.test.mjs
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { installDom, mount } from '../../scripts/test-dom.mjs';

const window = installDom();
globalThis.__path = '/pricing';
registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== 'next/navigation') return next(specifier, context);
    return { url: 'data:text/javascript,export const usePathname = () => globalThis.__path;', shortCircuit: true };
  },
});
const { act } = await import('react');
const { default: LanguageBar } = await import('./LanguageBar.jsx');
const { StoresProvider, StoreLinks } = await import('./StoreLinks.jsx');
const { APP_STORE_URL, GOOGLE_PLAY_URL, storesReach } = await import('../../src/lib/store-links.mjs');
const { languageTag } = await import('../../src/i18n/locale-policy.mjs');

const bar = () => createElement(LanguageBar, { locale: 'zh', text: 'TEXT', action: 'GO', close: 'CLOSE' });

/** What the page's own metadata declares. */
function declare(path) {
  document.head.innerHTML = path === null ? '' :
    `<link rel="alternate" hreflang="${languageTag('zh')}" href="https://mcpemails.com${path}">`;
}

async function open(t, path, declared) {
  globalThis.__path = path;
  declare(declared);
  const view = await mount(bar());
  t.after(async () => { await view.unmount(); window.localStorage.clear(); });
  return view;
}

test('offers the Chinese page, in Chinese, with a real link and a close button', async (t) => {
  const { container } = await open(t, '/pricing', '/zh/pricing');
  const aside = container.querySelector('aside.language-bar');
  assert.equal(aside.lang, languageTag('zh'));
  assert.equal(aside.querySelector('a').getAttribute('href'), '/zh/pricing');
  assert.equal(aside.querySelector('button').getAttribute('aria-label'), 'CLOSE');
  assert.equal(aside.querySelector('button').type, 'button');
});

test('is not in the server HTML, so nothing is drawn before it is known to be wanted', () => {
  declare('/zh/pricing');
  assert.equal(renderToString(bar()), '');
});

test('stays away from a page that has no Chinese version', async (t) => {
  assert.equal((await open(t, '/connect/bt', null)).container.innerHTML, '');
});

test('does not take the previous page for this one after a client navigation', async (t) => {
  const { container } = await open(t, '/connect/qq', '/zh/pricing');
  assert.equal(container.innerHTML, '');
  await act(async () => {
    declare('/zh/connect/qq');
    await new Promise((done) => setTimeout(done, 20));
  });
  assert.equal(container.querySelector('a').getAttribute('href'), '/zh/connect/qq');
});

test('closing it is remembered', async (t) => {
  const { container, unmount } = await open(t, '/pricing', '/zh/pricing');
  await act(async () => container.querySelector('button').click());
  assert.equal(container.innerHTML, '');
  await unmount();
  const again = await mount(bar());
  t.after(() => again.unmount());
  assert.equal(again.container.innerHTML, '');
});

test('self-hosted deployments omit the store links', () => {
  assert.equal(storesReach('NO', { EU_SELF_HOSTED: '1' }), false);
});

test('on hosted deployments the store links are left out for mainland China only', () => {
  const html = (country) => renderToString(
    createElement(StoresProvider, { value: storesReach(country, {}) }, createElement(StoreLinks, { locale: 'zh' })),
  );
  assert.equal(html('CN'), '');
  for (const country of ['HK', 'TW', 'SG', 'NO', null]) {
    assert.ok(html(country).includes(APP_STORE_URL) && html(country).includes(GOOGLE_PLAY_URL), String(country));
  }
  assert.ok(renderToString(createElement(StoreLinks, { locale: 'en' })).includes(APP_STORE_URL));
});
