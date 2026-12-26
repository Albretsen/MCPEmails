// ---------------------------------------------------------------------------
// What a visitor's browser does with a sign-in screen that arrived in their
// language: the HTML is already Chinese, the page's script is running, and the
// Chinese catalog is still on its way.
//
// Run with: npm run test:app-locale (its own file, so its own cold process:
// nothing here may render or load a language before the hydration under test).
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { installDom, waitFor } from '../../scripts/test-dom.mjs';

const window = installDom();
Object.defineProperty(globalThis, 'localStorage', { value: window.localStorage, configurable: true, writable: true });

const { act } = await import('react');
const { hydrateRoot } = await import('react-dom/client');
const { useTranslations } = await import('next-intl');
const { default: AuthLocaleProvider } = await import('./AuthLocaleProvider.jsx');

const title = (locale) =>
  JSON.parse(readFileSync(new URL(`../../messages/${locale}/auth.json`, import.meta.url), 'utf8')).login.title;

test('cold hydration in the request language: the Chinese stays on screen, with no React error', async (t) => {
  Object.defineProperty(window.navigator, 'languages', { value: ['zh-CN', 'zh'], configurable: true });
  const rendered = [];
  function Probe() {
    const text = useTranslations('auth')('login.title');
    rendered.push(text);
    return createElement('h1', null, text);
  }
  const container = document.createElement('div');
  container.innerHTML = `<h1>${title('zh')}</h1>`;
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
    root = hydrateRoot(container, createElement(AuthLocaleProvider, { guessLocale: 'zh' }, createElement(Probe)),
      { onRecoverableError: (err) => errors.push(String(err)) });
  });
  await waitFor(() => rendered.length > 0, { message: 'the screen hydrated' });
  await waitFor(() => document.documentElement.lang === 'zh', { message: 'the page marked as Chinese' });

  assert.deepEqual([...new Set(rendered)], [title('zh')], 'never English, never a key path');
  assert.equal(container.firstChild, sent, 'the HTML that was sent is kept, not drawn again');
  assert.deepEqual(errors, [], 'no hydration mismatch and no console error');
});
