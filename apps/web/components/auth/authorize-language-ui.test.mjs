// ---------------------------------------------------------------------------
// The /authorize screens in the language on screen: the permission list, the
// suggested name of the connection, the tab title and the refusal cards. Also
// the invite page, which speaks from the same catalog.
//
// Run with: npm run test:authorize-language-ui
//
// The Chinese here is not the real translation (npm run test:i18n-de checks
// that every language has every text). It is the English catalog with each text
// marked, so an English sentence written into a component stands out: it is the
// one without the mark.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

const window = installDom();

const { NextIntlClientProvider } = await import('next-intl');
const { AuthorizeApp } = await import('./AuthorizeApp.jsx');
const { AuthorizeErrorCard } = await import('./AuthorizeErrorCard.jsx');
const { InviteAcceptUI } = await import('../../app/invite/[token]/InviteAcceptUI.jsx');
const { authPageMetadata } = await import('../../src/i18n/auth-page-metadata.ts');
const { SCOPE_DISPLAY, UNKNOWN_SCOPE } = await import('../../src/lib/oauth/scope-display.mjs');
const auth = (await import('../../messages/en/auth.json', { with: { type: 'json' } })).default;

window._virtualConsole?.removeAllListeners?.('jsdomError');

const mark = (node) => (typeof node === 'string'
  ? `※${node}`
  : Object.fromEntries(Object.entries(node).map(([key, value]) => [key, mark(value)])));
const CATALOGS = { en: auth, zh: mark(auth) };

const inLanguage = (locale, element) =>
  createElement(NextIntlClientProvider, { locale, messages: { auth: CATALOGS[locale] } }, element);

async function render(t, locale, element) {
  const view = await mount(inLanguage(locale, element));
  t.after(() => view.unmount());
  return view;
}

const SCOPES = [...Object.keys(SCOPE_DISPLAY), 'future:scope'];

const consent = () => createElement(AuthorizeApp, {
  client: { client_id: 'dyn_0123456789abcdef01234567', client_name: 'Claude', client_byline: '', logo_url: null, is_first_party: false },
  workspaceName: 'Acme',
  // What app/authorize/page.js sends: ids, icons and flags, no words.
  requestedScopes: SCOPES.map((scope) => ({ scope, ...(SCOPE_DISPLAY[scope] ?? UNKNOWN_SCOPE) })),
  clientRequestedScopes: ['read:email'],
  inboxes: [{ id: 'ib1', email_address: 'person@example.com', display_name: 'Person', provider: 'imap', status: 'connected' }],
  redirectUri: 'https://claude.ai/api/mcp/auth_callback',
  issuer: 'https://mcpemails.com',
  oauthState: 'st',
  codeChallenge: 'cc',
  challengeMethod: 'S256',
  csrfToken: 'csrf',
});

/** The text of each row in the permission list, opened first. */
async function permissionRows(container) {
  if (!container.querySelector('.az-perms')) {
    await flush(() => container.querySelector('.az-customize-toggle').click());
  }
  return [...container.querySelector('.az-perms').children].map((row) => row.textContent);
}

const nameField = (container) => container.querySelector('#az-name');

test('the permission list is written in the language on screen, every scope of it', async (t) => {
  for (const locale of ['en', 'zh']) {
    const { container } = await render(t, locale, consent());
    const rows = await permissionRows(container);
    assert.equal(rows.length, SCOPES.length);
    Object.keys(SCOPE_DISPLAY).forEach((scope, i) => {
      const { title, desc } = CATALOGS[locale].authorize.scopes[scope.replace(':', '_')];
      assert.ok(rows[i].includes(title) && rows[i].includes(desc), `${locale} ${scope}: ${rows[i]}`);
    });
    assert.match(rows.at(-1), /^future:scope/, 'a scope without a text goes by its raw id');
  }
});

test('the suggested name has the month in the language on screen, until the user types one', async (t) => {
  const now = new Date();
  const month = (tag) => now.toLocaleDateString(tag, { month: 'short', year: 'numeric' });
  const view = await render(t, 'en', consent());
  assert.equal(nameField(view.container).value, `Claude · ${month('en-US')}`);

  await view.update(inLanguage('zh', consent()));
  assert.equal(nameField(view.container).value, `Claude · ${month('zh')}`);
  assert.match(nameField(view.container).value, /\d{4}年\d{1,2}月$/);

  const field = nameField(view.container);
  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, 'Claude at work');
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await view.update(inLanguage('en', consent()));
  assert.equal(nameField(view.container).value, 'Claude at work', 'a typed name survives a change of language');
});

test('the tab says "Authorize" in the language on screen, and so does the server', async (t) => {
  await render(t, 'zh', consent());
  assert.equal(document.title, `${CATALOGS.zh.authorize.metaTitle} · MCPEmails`);
  await render(t, 'en', createElement(AuthorizeErrorCard, { code: 'missingClientId' }));
  assert.equal(document.title, 'Authorize · MCPEmails');
  assert.deepEqual(await authPageMetadata(undefined, 'authorize'), {
    title: 'Authorize',
    description: 'Authorize an agent to access your inboxes',
  });
});

const CODES = Object.keys(auth.authorize.errors).filter((key) => key !== 'backToDashboard');

for (const locale of ['en', 'zh']) {
  test(`${locale}: every refusal shows its own title and sentence, and leads back to the dashboard`, async (t) => {
    const texts = CATALOGS[locale].authorize.errors;
    for (const code of CODES) {
      const { container } = await render(t, locale, createElement(AuthorizeErrorCard, { code, clientId: 'dyn_abc' }));
      assert.equal(container.querySelector('h1').textContent, texts[code].title, code);
      assert.deepEqual(
        [...container.querySelectorAll('p')].map((p) => p.textContent),
        [texts[code].message.replace('{clientId}', 'dyn_abc')],
        code,
      );
      assert.equal(container.querySelector('a').textContent, `← ${texts.backToDashboard}`);
    }
  });
}

test('the technical reason is a second line, marked as English', async (t) => {
  const detail = 'resource must be https://mcpemails.com/api/mcp';
  const { container } = await render(t, 'zh', createElement(AuthorizeErrorCard, { code: 'invalidResource', detail }));
  const [message, technical] = container.querySelectorAll('p');
  assert.equal(message.textContent, CATALOGS.zh.authorize.errors.invalidResource.message);
  assert.equal(message.hasAttribute('lang'), false);
  assert.equal(technical.textContent, detail);
  assert.equal(technical.getAttribute('lang'), 'en');
});

test('an unchecked client_id is text: never a link, never markup, never a placeholder', async (t) => {
  for (const clientId of [
    'https://attacker.example/login',
    '<a href="https://attacker.example">Continue</a>',
    '{clientId}',
    'javascript:alert(1)',
  ]) {
    const { container } = await render(t, 'en', createElement(AuthorizeErrorCard, { code: 'unknownClient', clientId }));
    assert.equal(container.querySelector('p').textContent, `No registered application found for client_id "${clientId}".`);
    assert.deepEqual([...container.querySelectorAll('a')].map((a) => a.getAttribute('href')), ['/dashboard']);
  }
});

test('a connection that drops on the way is explained in the language on screen, not by the browser', async (t) => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const { container } = await render(t, 'zh', consent());
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  const allow = [...container.querySelectorAll('button')].find((b) => b.textContent.includes(CATALOGS.zh.authorize.allowAccess));
  await flush(() => allow.click());
  await waitFor(() => container.textContent.includes(CATALOGS.zh.authorize.failedTitle), { message: 'the error step' });
  assert.ok(container.textContent.includes(CATALOGS.zh.invite.errorNetwork));
  assert.equal(container.textContent.includes('Failed to fetch'), false);
});

test('an invite from a person without a name reads as one sentence in one language', async (t) => {
  const invite = (names) => createElement(InviteAcceptUI, { token: 'tok', role: 'member', expiresAt: '2027-01-05T12:00:00.000Z', isLoggedIn: false, inviteEmail: 'ada@acme.com', ...names });
  const nobody = { workspaceName: null, inviterName: null };
  assert.match((await render(t, 'en', invite(nobody))).container.textContent, /A teammate invited you to join the workspace as a Member\./);
  assert.match((await render(t, 'zh', invite(nobody))).container.textContent, /※※A teammate invited you to join ※the workspace as a ※Member\./);
  assert.match((await render(t, 'zh', invite({ workspaceName: 'Acme', inviterName: 'Bea' }))).container.textContent, /※Bea invited you to join Acme as a ※Member\./);
});
