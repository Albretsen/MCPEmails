// ---------------------------------------------------------------------------
// The browser tab's title, on the pages whose language only the browser knows.
//
// Run with: npm run test:app-locale
//
// The server sends its own <title>, and React takes that element over just
// after the screen is up, which writes the server's text back. A tab that said
// "登录" for two milliseconds and then "Log in" is what this suite is about.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

installDom();
const { useDocumentTitle } = await import('./useDocumentTitle.js');

function Screen({ title }) {
  useDocumentTitle(title);
  return null;
}
const screen = (title) => createElement(Screen, { title });

/** A page as the server sent it, with this title. */
function served(title) {
  document.head.innerHTML = '<title></title>';
  document.querySelector('title').textContent = title;
}

test('the title is the screen\'s, also after React has put the server\'s back', async (t) => {
  served('Log in · MCPEmails');
  const view = await mount(screen('登录'));
  t.after(() => view.unmount());
  assert.equal(document.title, '登录 · MCPEmails');

  await flush(() => { document.querySelector('title').firstChild.nodeValue = 'Log in · MCPEmails'; });
  assert.equal(document.title, '登录 · MCPEmails', 'the text of the element was changed');

  await flush(() => { document.querySelector('title').textContent = 'Log in · MCPEmails'; });
  assert.equal(document.title, '登录 · MCPEmails', 'the text was replaced');

  await flush(() => {
    const another = document.createElement('title');
    another.textContent = 'Log in · MCPEmails';
    document.head.prepend(another);
  });
  assert.equal(document.title, '登录 · MCPEmails', 'another element was put in front');
});

test('it follows the language on screen', async (t) => {
  served('Log in · MCPEmails');
  const view = await mount(screen('登录'));
  t.after(() => view.unmount());
  await view.update(screen('Anmelden'));
  assert.equal(document.title, 'Anmelden · MCPEmails');
});

test('the next page keeps its own title, whichever comes first', async () => {
  served('Log in · MCPEmails');
  const first = await mount(screen('登录'));
  await first.unmount();
  assert.equal(document.title, 'Log in · MCPEmails', 'the page\'s own title is back');
  await flush(() => { document.title = 'Dashboard · MCPEmails'; });
  assert.equal(document.title, 'Dashboard · MCPEmails', 'nothing writes over it any more');

  served('Log in · MCPEmails');
  const second = await mount(screen('登录'));
  await flush(() => { document.title = 'Dashboard · MCPEmails'; });
  await second.unmount();
  assert.equal(document.title, 'Dashboard · MCPEmails', 'it was there before the screen went');
});

test('two screens at once do not write over each other forever', async (t) => {
  served('Log in · MCPEmails');
  let writes = 0;
  const observer = new window.MutationObserver((records) => { writes += records.length; });
  observer.observe(document.head, { childList: true, characterData: true, subtree: true });
  t.after(() => observer.disconnect());

  const view = await mount(createElement('div', null, screen('一'), screen('二')));
  t.after(() => view.unmount());
  await flush(() => { document.title = 'Log in · MCPEmails'; });
  await flush(() => new Promise((resolve) => { setTimeout(resolve, 20); }));
  assert.equal(document.title, '二 · MCPEmails');
  assert.ok(writes < 20, `${writes} writes`);
});

test('a title the browser tidies is written once', async (t) => {
  served('Log in · MCPEmails');
  const view = await mount(screen('  Log   in '));
  t.after(() => view.unmount());
  await flush(() => new Promise((resolve) => { setTimeout(resolve, 20); }));
  assert.equal(document.title, 'Log in · MCPEmails');
});

// The page the server names, and the text its screen puts in the tab.
const PAGES = [
  ['app/dashboard/[[...section]]/page.js', 'dashboardChrome', 'app.tabTitle'],
  ['app/approvals/[id]/page.js', 'dashboard', 'approvals.review.metaTitle'],
  ['app/approvals/link/[token]/page.js', 'dashboard', 'approvals.review.metaTitle'],
  ['app/approvals/[id]/not-found.js', 'dashboard', 'approvals.review.notFoundMetaTitle'],
  ['app/invite/[token]/page.js', 'auth', 'invite.metaTitle'],
  ['app/(auth)/forgot-password/page.js', 'auth', 'forgot.metaTitle'],
  ['app/(auth)/reset-password/page.js', 'auth', 'reset.metaTitle'],
  ['app/auth/error/page.tsx', 'auth', 'error.metaTitle'],
  ['app/auth/fastmail/app-password/page.tsx', 'auth', 'fastmail.title'],
  ['app/auth/outlook/admin-consent/result/page.tsx', 'dashboardChrome', 'adminConsentResult.metaTitle'],
];

test('an English tab keeps the title the server sent', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  for (const [page, namespace, key] of PAGES) {
    const sent = read(page).match(/^ +title: '([^']+)',$/m)?.[1];
    const shown = key.split('.').reduce((node, part) => node[part], JSON.parse(read(`messages/en/${namespace}.json`)));
    assert.equal(shown, sent, page);
  }
});
