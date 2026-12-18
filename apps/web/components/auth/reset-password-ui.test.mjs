// node --test --experimental-strip-types --experimental-test-module-mocks --import ./scripts/register-dom-tests.mjs components/auth/reset-password-ui.test.mjs
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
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
  return { calls, submit, title: () => view.container.querySelector('h1')?.textContent };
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
