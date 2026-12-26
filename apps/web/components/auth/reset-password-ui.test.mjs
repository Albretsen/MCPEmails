// node --test --experimental-strip-types --experimental-test-module-mocks --import ./scripts/register-dom-tests.mjs components/auth/reset-password-ui.test.mjs
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, useEffect } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

const window = installDom();
let client;
mock.module(new URL('../../scripts/test-stubs/supabase-client.mjs', import.meta.url).href, {
  namedExports: { createClient: () => ({ auth: client }) },
});

const { NextIntlClientProvider } = await import('next-intl');
const { ResetPasswordApp } = await import('./ResetPasswordApp.jsx');
const auth = (await import('../../messages/en/auth.json', { with: { type: 'json' } })).default;

async function render(t, props = {}) {
  const calls = [];
  let user = { id: 'initial' };
  client = {
    async getUser() { calls.push('read'); return { data: { user }, error: null }; },
    async updateUser() { calls.push('update'); return { error: null }; },
    async signOut() { calls.push('signOut'); },
  };
  const view = await mount(createElement(NextIntlClientProvider, { locale: 'en', messages: { auth } },
    createElement(ResetPasswordApp, props)));
  t.after(() => view.unmount());
  const submit = async (nextUser) => {
    user = nextUser;
    const inputs = view.container.querySelectorAll('input[type=password]');
    assert.equal(inputs.length, 2);
    await flush(() => {
      for (const input of inputs) {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'test-only-value');
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      }
    });
    await flush(() => view.container.querySelector('.auth-submit').click());
  };
  return { calls, submit, container: view.container, title: () => view.container.querySelector('h1')?.textContent };
}

test('a spent recovery link never inspects an existing browser session', async (t) => {
  const { calls, title } = await render(t, { expired: true });
  assert.equal(title(), auth.reset.expiredTitle);
  assert.deepEqual(calls, []);
});

for (const [scenario, next] of [['signed out', null], ['switched account', { id: 'other' }]]) {
  test('reset cannot change a password after the browser ' + scenario, async (t) => {
    const { calls, submit, title } = await render(t);
    await submit(next);
    assert.deepEqual(calls, ['read', 'read']);
    assert.equal(title(), auth.reset.expiredTitle);
  });
}

test('a confirmed account can still finish recovery', async (t) => {
  const { calls, submit, title } = await render(t);
  await submit({ id: 'initial' });
  assert.deepEqual(calls, ['read', 'read', 'update', 'signOut']);
  assert.equal(title(), auth.reset.successTitle);
});

const appReturn = 'mcpemails-dev://password/return';
test('phone return restores sign-in only after a validated password update', async (t) => {
  const { container, calls, submit, title } = await render(t, { appReturn, expected: 'initial' });
  await submit({ id: 'initial' });
  assert.deepEqual(calls, ['read', 'read', 'update', 'signOut']);
  assert.equal(title(), auth.reset.successTitle);
  assert.equal(container.querySelector('a').getAttribute('href'), appReturn);
  assert.ok(container.textContent.includes(auth.mobileRecovery.finish));
});

test('a different session before mounting the phone reset cannot edit the replacement account', async (t) => {
  const { container, calls, title } = await render(t, { appReturn, expected: 'other' });
  assert.equal(title(), auth.reset.expiredTitle);
  assert.equal(container.querySelector('input'), null);
  assert.deepEqual(calls, ['read']);
});

test('phone recovery submits in the browser and never sends a mailbox or session to the app', async (t) => {
  const { ForgotPasswordApp } = await import('./ForgotPasswordApp.jsx');
  const calls = [];
  client = { async resetPasswordForEmail(email, options) { calls.push([email, options]); return { error: null }; } };
  const view = await mount(createElement(NextIntlClientProvider, { locale: 'en', messages: { auth } },
    createElement(ForgotPasswordApp, { appReturn })));
  t.after(() => view.unmount());
  const input = view.container.querySelector('#forgot-email');
  assert.deepEqual(calls, []);
  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'test@example.com');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await flush(() => view.container.querySelector('.auth-submit').click());
  assert.deepEqual(calls, [['test@example.com', { redirectTo: window.location.origin + '/auth/callback?next=/reset-password&mobile=1' }]]);
  assert.ok(view.container.textContent.includes(auth.mobileRecovery.sameBrowser));
  assert.equal(view.container.querySelector('.auth-footer a').getAttribute('href'), appReturn);
});

async function forgot(t, { hash = '', props = { appReturn }, answer = async () => ({ error: null }), wrap = page => page } = {}) {
  const { ForgotPasswordApp } = await import('./ForgotPasswordApp.jsx');
  const calls = [];
  client = { async resetPasswordForEmail(email) { calls.push(email); return answer(); } };
  window.location.hash = hash;
  const view = await mount(wrap(createElement(NextIntlClientProvider, { locale: 'en', messages: { auth } },
    createElement(ForgotPasswordApp, props))));
  t.after(() => { view.unmount(); window.location.hash = ''; });
  const field = () => view.container.querySelector('#forgot-email');
  return {
    calls, field, container: view.container,
    title: () => view.container.querySelector('h1')?.textContent,
    type: value => flush(() => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field(), value);
      field().dispatchEvent(new window.Event('input', { bubbles: true }));
    }),
    send: () => flush(() => view.container.querySelector('.auth-submit').click()),
    back: () => flush(() => view.container.querySelector('.auth-check-email button').click()),
  };
}

test('the address typed in the phone app is filled in, leaves the address bar and is not sent by itself', async (t) => {
  const page = await forgot(t, { hash: '#email=a%2Bb%40example.com' });
  assert.equal(page.field().value, 'a+b@example.com');
  assert.equal(window.location.href.includes('example.com'), false);
  assert.deepEqual(page.calls, []);
  await page.send();
  assert.deepEqual(page.calls, ['a+b@example.com']);
  assert.equal(page.title(), auth.shared.checkYourEmail);
});

test('Next forgets the address as well, before anything that loads later can read it', async (t) => {
  // Next's router wraps the page, takes over replaceState in its own effect and
  // writes the last URL it was told about back on its next change.
  const own = window.history.replaceState;
  const told = [];
  function Router({ children }) {
    useEffect(() => {
      window.history.replaceState = (state, unused, url) => { told.push(url); own.call(window.history, state, unused, url); };
      return () => { window.history.replaceState = own; };
    }, []);
    return children;
  }
  function Statistics() {
    useEffect(() => { setTimeout(() => told.push(window.location.href)); }, []);
    return null;
  }
  const page = await forgot(t, { hash: '#email=test%40example.com',
    wrap: children => createElement(Router, null, children, createElement(Statistics)) });
  await new Promise(resolve => setTimeout(resolve, 5));
  const clean = window.location.pathname + window.location.search;
  assert.deepEqual(told, [clean, window.location.origin + clean]);
  assert.equal(page.field().value, 'test@example.com');
});

test('only an address from the phone app is taken over', async (t) => {
  const odd = await forgot(t, { hash: '#email=not%20an%20address' });
  assert.equal(odd.field().value, '');
  assert.equal(window.location.hash, '');
  const website = await forgot(t, { hash: '#email=a%40example.com', props: {} });
  assert.equal(website.field().value, '');
});

test('asking again right away gives the same answer and leaves the first link alone, later it sends a new one', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const page = await forgot(t);
  await page.type('test@example.com');
  await page.send();
  const first = page.container.textContent;
  await page.back();
  assert.equal(page.field().value, 'test@example.com');
  await page.send();
  assert.deepEqual(page.calls, ['test@example.com']);
  assert.equal(page.container.textContent, first);
  await page.back();
  await page.type('other@example.com');
  await page.send();
  assert.deepEqual(page.calls, ['test@example.com', 'other@example.com']);
  t.mock.timers.tick(60_000);
  await page.back();
  await page.send();
  assert.deepEqual(page.calls, ['test@example.com', 'other@example.com', 'other@example.com']);
});

test('a request that comes too soon never says that there is an account', async (t) => {
  const page = await forgot(t, { answer: async () => ({ error: { status: 429, code: 'over_email_send_rate_limit',
    message: 'For security purposes, you can only request this after 41 seconds.' } }) });
  await page.type('test@example.com');
  await page.send();
  assert.equal(page.container.querySelector('[role=alert]').textContent, auth.forgot.errorWait);
  assert.equal(page.field().value, 'test@example.com');
  // Nothing was sent, so the next click asks again.
  await page.send();
  assert.equal(page.calls.length, 2);
});
