// ---------------------------------------------------------------------------
// /signup and /login after a click on Google or GitHub whose page never opens:
// the form comes back, with one line about it.
//
// Run with: node --test --experimental-strip-types --experimental-test-module-mocks
//   --import ./scripts/register-dom-tests.mjs components/auth/social-stalled-ui.test.mjs
// ---------------------------------------------------------------------------

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount } from '../../scripts/test-dom.mjs';

const window = installDom();

mock.module(new URL('../../scripts/test-stubs/supabase-client.mjs', import.meta.url).href, {
  namedExports: {
    createClient: () => ({
      auth: {
        signUp: async () => ({ data: { user: null, session: null }, error: null }),
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    }),
  },
});
const { act } = await import('react');
const { NextIntlClientProvider } = await import('next-intl');
const { SignupApp } = await import('./SignupApp.jsx');
const { LoginApp } = await import('./LoginApp.jsx');
const { LEAVE_MS } = await import('./useSocialSignIn.js');
const messages = structuredClone((await import('../../messages/en/auth.json', { with: { type: 'json' } })).default);
// The final wording is not this test's business, only that it is shown.
messages.shared.socialStalled = 'NOTE {provider}';

// jsdom cannot navigate; it says so on the virtual console.
window._virtualConsole?.removeAllListeners?.('jsdomError');

const stopped = mock.method(window, 'stop', () => {});
let navigation = 'navigate';
window.performance.getEntriesByType = () => [{ type: navigation }];

async function render(t, Component) {
  const view = await mount(createElement(
    NextIntlClientProvider, { locale: 'en', messages: { auth: messages } }, createElement(Component, {}),
  ));
  t.after(() => view.unmount());
  const { container } = view;
  return {
    container,
    button: (label) => [...container.querySelectorAll('.auth-social-btn')].find((b) => b.textContent.trim() === label),
    social: () => [...container.querySelectorAll('.auth-social-btn')],
    submit: () => container.querySelector('.auth-submit'),
    note: () => container.querySelector('.auth-social-note').textContent,
  };
}

const show = (persisted) => act(async () => {
  window.dispatchEvent(Object.assign(new window.Event('pageshow'), { persisted }));
});

for (const [name, Component] of [['signup', SignupApp], ['login', LoginApp]]) {
  test(`${name}: the form is usable again after ${LEAVE_MS} ms on the same page`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const page = await render(t, Component);
    assert.equal(page.note(), '');
    await act(async () => page.button(messages.shared.continueWithGoogle).click());
    assert.ok(page.social().every((b) => b.disabled) && page.submit().disabled);
    await act(async () => t.mock.timers.tick(LEAVE_MS - 1));
    assert.ok(page.submit().disabled, 'a slow connection gets the whole wait');
    await act(async () => t.mock.timers.tick(1));
    assert.ok(page.social().every((b) => !b.disabled) && !page.submit().disabled);
    assert.equal(page.note(), 'NOTE Google');
  });

  test(`${name}: coming back to a page the browser kept frees the form at once`, async (t) => {
    const page = await render(t, Component);
    await act(async () => page.button(messages.shared.continueWithGitHub).click());
    await show(false); // The page's own first pageshow, when the click came before it.
    assert.ok(page.submit().disabled);
    await show(true);
    assert.ok(!page.submit().disabled);
    assert.equal(page.note(), 'NOTE GitHub');
  });
}

test('going to a field after the wait ends the attempt, once', async (t) => {
  const page = await render(t, SignupApp);
  await act(async () => page.button(messages.shared.continueWithGoogle).click());
  await show(true);
  stopped.mock.resetCalls();
  const email = page.container.querySelector('input[type="email"]');
  for (let i = 0; i < 2; i += 1) {
    await act(async () => email.dispatchEvent(new window.Event('focusin', { bubbles: true })));
  }
  assert.equal(stopped.mock.callCount(), 1);
});

test('a page built again on the way back shows the line, a fresh visit does not', async (t) => {
  t.after(() => { navigation = 'navigate'; });
  window.sessionStorage.setItem('mcpe-social-sign-in', 'google');
  navigation = 'back_forward';
  assert.equal((await render(t, LoginApp)).note(), 'NOTE Google');
  assert.equal(window.sessionStorage.getItem('mcpe-social-sign-in'), null);

  window.sessionStorage.setItem('mcpe-social-sign-in', 'google');
  navigation = 'navigate';
  assert.equal((await render(t, LoginApp)).note(), '');
});
