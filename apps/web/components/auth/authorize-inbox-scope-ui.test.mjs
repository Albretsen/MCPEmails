// ---------------------------------------------------------------------------
// The /authorize consent screen: which inboxes Allow grants.
//
// Run with: npm run test:authorize-inbox-scope-ui
//
// Real inboxes have status 'active' (or 'error' / 'revoked'). Switching to
// "Specific inboxes" must start with every active mailbox ticked, the footer
// must say what Allow grants, and Allow must post exactly that list.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

const window = installDom();

const { NextIntlClientProvider } = await import('next-intl');
const { AuthorizeApp } = await import('./AuthorizeApp.jsx');
const auth = (await import('../../messages/en/auth.json', { with: { type: 'json' } })).default;

window._virtualConsole?.removeAllListeners?.('jsdomError');

async function render(t, inboxes) {
  const view = await mount(
    createElement(
      NextIntlClientProvider,
      { locale: 'en', messages: { auth } },
      createElement(AuthorizeApp, {
        client: { client_id: 'dyn_test', client_name: 'Test Client' },
        workspaceName: 'Acme',
        requestedScopes: [{ scope: 'read:email', icon: 'inbox', title: 'Read', desc: '' }],
        inboxes,
        redirectUri: 'https://client.example.test/cb',
        oauthState: 's',
        codeChallenge: 'c',
        challengeMethod: 'S256',
        csrfToken: 'csrf',
      }),
    ),
  );
  t.after(() => view.unmount());
  return view;
}

const footer = (c) => c.querySelector('.az-foot .grow').textContent;
const allowButton = (c) =>
  [...c.querySelectorAll('button')].find((b) => b.textContent.includes(auth.authorize.allowAccess));
const chooseSpecific = async (c) => {
  c.querySelectorAll('input[name="az-inbox-mode"]')[1].click();
  await flush();
};

test('one active inbox: Specific starts ticked, says 1 of 1, and Allow posts only that inbox', async (t) => {
  const { container } = await render(t, [
    { id: 'ib-1', email_address: 'a@acme.test', provider: 'imap', status: 'active' },
  ]);
  assert.equal(footer(container), 'Granting access to all inboxes');

  await chooseSpecific(container);
  assert.equal(container.querySelector('.az-inbox-grid input[type="checkbox"]').checked, true);
  assert.equal(footer(container), 'Granting access to 1 of 1 inbox');

  let body = null;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ redirect_to: null }), { status: 200 });
  };
  t.after(() => { globalThis.fetch = realFetch; });

  const allow = allowButton(container);
  assert.equal(allow.disabled, false);
  allow.click();
  await flush();
  await flush();
  assert.equal(body.all_inboxes, false);
  assert.deepEqual(body.inbox_ids, ['ib-1']);
});

test('an inbox in error starts unticked in Specific mode', async (t) => {
  const { container } = await render(t, [
    { id: 'ib-1', email_address: 'a@acme.test', provider: 'imap', status: 'active' },
    { id: 'ib-2', email_address: 'b@acme.test', provider: 'imap', status: 'error' },
  ]);
  await chooseSpecific(container);
  const boxes = [...container.querySelectorAll('.az-inbox-grid input[type="checkbox"]')].map((b) => b.checked);
  assert.deepEqual(boxes, [true, false]);
  assert.equal(footer(container), 'Granting access to 1 of 2 inboxes');
});
