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

async function render(t, inboxes, options = {}) {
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
        ...options,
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
  assert.equal(Boolean(container.querySelector('[data-testid="az-no-mailbox"]')), false);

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

const airOptions = {
  air: true, chatEnabled: true,
  requestedScopes: [{ scope: 'send:email', icon: 'mail', title: 'Send', desc: '' }],
  clientRequestedScopes: ['send:email'],
};
const sender = { id: 'ib', email_address: 'sender@example.test', status: 'active', reviewMode: 'off', canEditReview: true };

test('Air saves only the chosen mailbox preference, independently of authorization', async t => {
  const { container } = await render(t, [sender], airOptions);
  const select = container.querySelector('.az-mode select');
  assert.equal(select.value, 'off');
  assert.equal(container.querySelector('.az-advanced').open, false);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method, JSON.parse(options.body)]);
    return Response.json({ sendReviewMode: 'chat' });
  });
  await flush(() => {
    select.value = 'chat';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.equal(allowButton(container).disabled, true);
  assert.equal(calls.length, 0);
  await flush(() => container.querySelector('.az-mode-actions button').click());
  assert.deepEqual(calls, [['/api/inboxes/ib', 'PATCH', { send_review_mode: 'chat' }]]);
  assert.equal(allowButton(container).disabled, false);
  assert.equal(container.querySelector('.az-mode [role=status]').textContent, auth.authorize.sending.saved);
});

test('Air shows existing approval rules without granting edit rights', async t => {
  const { container } = await render(t, [{ ...sender, canEditReview: false, reviewMode: 'dashboard' }], airOptions);
  assert.equal(container.querySelector('.az-mode select'), null);
  assert.equal(container.querySelector('.az-mode strong').textContent, auth.authorize.sending.dashboard);
});

test('Air keeps the chat gate and the no-send state explicit', async t => {
  const { container } = await render(t, [sender], { ...airOptions, chatEnabled: false });
  assert.equal(container.querySelector('.az-mode option[value=chat]'), null);
  const read = await render(t, [sender], { air: true });
  assert.equal(read.container.querySelector('.az-readonly').textContent, auth.authorize.sending.none);
});

test('grouped consent respects chat eligibility and saves inline only on explicit save', async t => {
  const { container } = await render(t, [{ ...sender, sendingRuleV2: true, reviewMode: 'dashboard' }],
    { ...airOptions, chatEnabled: false });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ sendReviewMode: 'inline' });
  });
  assert.deepEqual([...container.querySelectorAll('.az-mode option')].map(o => o.value), ['dashboard', 'off']);
  await flush(() => container.querySelector('.az-mode input[type=checkbox]').click());
  assert.equal(allowButton(container).disabled, true);
  assert.deepEqual(calls, []);
  await flush(() => container.querySelector('.az-mode-actions button').click());
  assert.deepEqual(calls, [{ send_review_mode: 'inline' }]);
  assert.equal(allowButton(container).disabled, false);
});

test('rollback renders the original inline option and grouped read-only access never grants edits', async t => {
  const inline = { ...sender, reviewMode: 'inline' };
  const legacy = await render(t, [inline], airOptions);
  assert.equal(legacy.container.querySelector('.az-mode select').value, 'inline');
  const { container } = await render(t, [{ ...inline, sendingRuleV2: true, canEditReview: false }], airOptions);
  assert.equal(container.querySelector('.az-mode select'), null);
  const card = container.querySelector('.az-mode input[type=checkbox]');
  assert.ok(card.checked && card.disabled);
  assert.equal(container.querySelector('.az-mode-actions'), null);
});

test('directory onboarding has OAuth links only, with no deferred or unrestricted grant', async t => {
  const { container } = await render(t, [], { directory: true, directorySetup: {
    returnTo: '/authorize?client_id=claude-directory-inbox', fastmail: true, zoho: true,
  } });
  assert.equal(container.querySelectorAll('input[name="az-inbox-mode"]').length, 0);
  assert.equal(allowButton(container).disabled, true);
  assert.equal(Boolean(container.querySelector('[data-testid="az-no-mailbox"]')), false, 'it has its own setup block');
  const links = [...container.querySelectorAll('a')].map(a => a.getAttribute('href'));
  assert.deepEqual(links.filter(h => h.startsWith('/auth/')).map(h => h.split('?')[0]),
    ['/auth/outlook', '/auth/fastmail', '/auth/zoho']);
  assert.equal(links.some(h => /dashboard|password|gmail|yahoo/.test(h)), false);
  assert.match(container.textContent, /Gmail · Yahoo · Coming soon/);
});

test('phone without a mailbox: All is the only choice that can be allowed, so it is the one selected', async t => {
  const { container } = await render(t, [], { phoneSetup: true });
  assert.equal(container.querySelector('input[name="az-inbox-mode"]').checked, true);
  assert.equal(allowButton(container).disabled, false);
  assert.match(footer(container), /gets access once a mailbox is connected/);
  await chooseSpecific(container);
  assert.equal(allowButton(container).disabled, true);
});

test('phone starts narrow for a step-up limited client and explicitly confirms future inboxes', async t => {
  const { container } = await render(t, ['one','two'].map(id => ({
    id, email_address: id + '@example.test', status:'active', provider:'imap',
  })), { phoneSetup:true, clientCannotStepUp:true,
    requestedScopes: ['read:email','search:email','send:email','manage:drafts','manage:contacts','delete:email','manage:folders','schedule:email','manage:automations']
      .map(scope => ({ scope, title:scope, icon:'inbox' })) });
  assert.match(footer(container), /Read-only/);
  assert.equal(allowButton(container).disabled, true);
  container.querySelector('input[name="az-inbox-mode"]').click();
  await flush();
  assert.match(footer(container), /including ones you connect later/);
  assert.equal(allowButton(container).disabled, false);
});
