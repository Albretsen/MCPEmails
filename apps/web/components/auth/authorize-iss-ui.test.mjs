// ---------------------------------------------------------------------------
// Where the /authorize screen actually sends the browser: every navigation back
// to a client carries RFC 9207 `iss` (Deny, Cancel after a failed Allow), and
// Allow follows the server's URL, `iss` included.
//
// Run with: npm run test:oauth-iss
// ---------------------------------------------------------------------------

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();

const left = [];
mock.module(new URL('../../src/lib/oauth/leave-for-client.ts', import.meta.url).href, {
  namedExports: { leaveForClient: (url) => left.push(url) },
});

const { NextIntlClientProvider } = await import('next-intl');
const { AuthorizeApp } = await import('./AuthorizeApp.jsx');
const auth = (await import('../../messages/en/auth.json', { with: { type: 'json' } })).default;

const ISSUER = 'https://staging.example.test';
const REDIRECT = 'cursor://anysphere.cursor-mcp/oauth/callback';

async function render(t, extra = {}) {
  const props = {
    client: { client_id: 'dyn_0123456789abcdef01234567', client_name: 'Cursor', client_byline: '', logo_url: null, is_first_party: false },
    workspaceName: 'Acme',
    requestedScopes: [{ scope: 'read:email', icon: 'inbox', title: 'Read your inbox', desc: '', required: false, destructive: false }],
    clientRequestedScopes: ['read:email'],
    inboxes: [{ id: 'ib1', email_address: 'person@example.com', display_name: 'Person', provider: 'imap', status: 'connected' }],
    redirectUri: REDIRECT,
    issuer: ISSUER,
    oauthState: 'st',
    codeChallenge: 'cc',
    challengeMethod: 'S256',
    csrfToken: 'csrf',
    ...extra,
  };
  const view = await mount(
    createElement(NextIntlClientProvider, { locale: 'en', messages: { auth } }, createElement(AuthorizeApp, props)),
  );
  t.after(async () => {
    await view.unmount();
    left.length = 0;
  });
  return view.container;
}

const click = (c, label) => flush(() => [...c.querySelectorAll('button')].find((b) => b.textContent.trim() === label).click());

function answer(t, status, body) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  t.after(() => { globalThis.fetch = realFetch; });
}

function assertDenial(state) {
  assert.equal(left.length, 1);
  const url = new URL(left[0]);
  assert.equal(`${url.protocol}//${url.host}${url.pathname}`, REDIRECT);
  assert.equal(url.searchParams.get('error'), 'access_denied');
  assert.equal(url.searchParams.get('state'), state);
  assert.deepEqual(url.searchParams.getAll('iss'), [ISSUER]);
}

test('Deny redirects with iss', async (t) => {
  const container = await render(t);
  await click(container, 'Deny');
  assertDenial('st');
});

test('Deny without a state still redirects with iss', async (t) => {
  const container = await render(t, { oauthState: '' });
  await click(container, 'Deny');
  assertDenial(null);
});

test('Cancel on the failed screen redirects with iss', async (t) => {
  answer(t, 500, { error: 'Failed to create authorization code.' });
  const container = await render(t);
  await click(container, 'Allow access');
  await waitFor(() => container.textContent.includes('Authorization failed'), { message: 'error step' });
  assert.equal(left.length, 0);
  await click(container, 'Cancel');
  assertDenial('st');
});

test('Allow follows the redirect_to the server built, unchanged', async (t) => {
  const redirectTo = `${REDIRECT}?code=c0de&state=st&iss=${encodeURIComponent(ISSUER)}`;
  answer(t, 200, { redirect_to: redirectTo });
  const container = await render(t);
  await click(container, 'Allow access');
  await waitFor(() => left.length === 1, { message: 'navigation' });
  assert.equal(left[0], redirectTo);
});

test('deferred All approval suggests adding mail, never a read of an empty workspace', async t => {
  const redirectTo = REDIRECT + '?code=demo';
  answer(t, 200, { redirect_to: redirectTo });
  const container = await render(t, { inboxes: [] });
  await click(container, 'Allow access');
  await waitFor(() => container.textContent.includes('Access approved'));
  assert.match(container.textContent, /Add an inbox/);
  assert.doesNotMatch(container.textContent, /three latest emails/);
  await click(container, 'Return to Cursor');
  assert.deepEqual(left, [redirectTo]);
});

test('a connected reader can copy a request and return manually', async t => {
  const target = REDIRECT + '?code=reader';
  answer(t, 200, { redirect_to: target });
  let copied;
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied = value; } } });
  t.after(() => { if (previous) Object.defineProperty(navigator, 'clipboard', previous); else delete navigator.clipboard; });
  const container = await render(t);
  await click(container, 'Allow access');
  await waitFor(() => container.textContent.includes('Copy prompt'));
  assert.match(container.querySelector('[role=timer]').textContent, /Returning in/);
  await click(container, 'Copy prompt');
  assert.equal(container.querySelector('[role=timer]').textContent, auth.connector.paused);
  assert.equal(copied, auth.connector.firstRequest);
  assert.ok(container.textContent.includes('Copied'));
  await click(container, 'Return to Cursor');
  assert.deepEqual(left, [target]);
});

test('the originating tab automatically opens review exactly once when foregrounded', async t => {
  const { MobileConsent } = await import('./MobileConsent.jsx');
  const ticket = 'claude.1900000000000' + ('.' + 'A'.repeat(43)).repeat(3);
  const path = '/authorize?state=existing&client_id=claude-ai-web&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback';
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/mobile/consent');
    calls.push(JSON.parse(options.body));
    return Response.json(calls.length === 1 ? { ticket } : { ready: true });
  };
  const view = await mount(createElement(NextIntlClientProvider, { locale: 'en', messages: { auth } },
    createElement(MobileConsent, { scheme: 'mcpemails-dev', client: 'claude', intent: 'signed', fallback: '/signup', path })));
  assert.ok(view.container.querySelector('.connector-progress'));
  assert.ok(view.container.querySelector('.onb-logo'));
  t.after(async () => { globalThis.fetch = realFetch; await view.unmount(); left.length = 0; });
  await click(view.container, 'Continue in MCPEmails');
  assert.deepEqual(left, ['mcpemails-dev://consent/start?ticket=' + ticket]);
  assert.equal(view.container.querySelector('[role=status]').textContent, auth.connector.pending);
  assert.equal(view.container.querySelector('a[href="/signup"]').textContent, auth.connector.web);
  await flush(() => {
    document.dispatchEvent(new window.Event('visibilitychange'));
    window.dispatchEvent(new window.Event('focus'));
    window.dispatchEvent(new window.Event('pageshow'));
  });
  await flush(() => window.dispatchEvent(new window.Event('focus')));
  assert.deepEqual(calls, [{ action: 'start', intent: 'signed', path }, { action: 'review', ticket }]);
  assert.equal(left[1], path);
});

test('paired review requires Allow, then follows the registered vendor immediately without a second screen', async t => {
  const redirectUri = 'https://claude.ai/api/mcp/auth_callback';
  const target = redirectUri + '?code=example&state=st&iss=' + encodeURIComponent(ISSUER);
  answer(t, 200, { redirect_to: target });
  const container = await render(t, { mobileReview: 'paired', redirectUri });
  assert.deepEqual(left, []);
  await click(container, 'Allow access');
  assert.deepEqual(left, [target]);
});

test('a paired empty workspace can authorize All or resume Specific on web', async t => {
  const mobileWebSetup = '/signup?redirect=%2Fauthorize%3Fspecific%3D1';
  const container = await render(t, { inboxes: [], mobileReview: 'paired', mobileWebSetup });
  const allow = container.querySelector('.az-foot .btn-primary');
  assert.equal(allow.disabled, false);
  assert.ok(container.querySelector('[data-testid="az-deferred"]'));
  await flush(() => container.querySelectorAll('input[name=az-inbox-mode]')[1].click());
  assert.equal(allow.disabled, true);
  assert.equal(container.querySelector('.az-body a.btn-primary').getAttribute('href'), mobileWebSetup);
  await flush(() => container.querySelector('.az-customize-toggle').click());
  assert.match(container.querySelector('.az-summary').textContent, /Read your inbox/);
  await flush(() => container.querySelector('input[name=az-inbox-mode]').click());
  answer(t, 200, { redirect_to: REDIRECT + '?code=paired' });
  await click(container, 'Allow access');
  assert.deepEqual(left, [REDIRECT + '?code=paired']);
});
