// ---------------------------------------------------------------------------
// /signup and /login where Google's sign-in page does not load (mainland
// China): the email form first, then the other ways in, Google last. Everywhere
// else nothing moves.
//
// Run with: npm run test:signin-order-ui
// ---------------------------------------------------------------------------

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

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
const { NextIntlClientProvider } = await import('next-intl');
const { SignupApp } = await import('./SignupApp.jsx');
const { LoginApp } = await import('./LoginApp.jsx');
const catalog = async (locale) => (await import(`../../messages/${locale}/auth.json`, { with: { type: 'json' } })).default;
const en = await catalog('en');
const zh = await catalog('zh');

window._virtualConsole?.removeAllListeners?.('jsdomError');

async function render(t, Component, props, { locale = 'en', auth = en, microsoft = false } = {}) {
  const previous = process.env.NEXT_PUBLIC_MICROSOFT_SIGN_IN_ENABLED;
  if (microsoft) process.env.NEXT_PUBLIC_MICROSOFT_SIGN_IN_ENABLED = 'true';
  else delete process.env.NEXT_PUBLIC_MICROSOFT_SIGN_IN_ENABLED;
  const view = await mount(
    createElement(NextIntlClientProvider, { locale, messages: { auth } }, createElement(Component, props)),
  );
  t.after(async () => {
    await view.unmount();
    if (previous === undefined) delete process.env.NEXT_PUBLIC_MICROSOFT_SIGN_IN_ENABLED;
    else process.env.NEXT_PUBLIC_MICROSOFT_SIGN_IN_ENABLED = previous;
  });
  return view.container;
}

/** What a person meets on the card, top to bottom. */
function order(container, auth = en) {
  const seen = [];
  for (const el of container.querySelectorAll('.auth-card form, .auth-card .auth-social-btn, .auth-card .auth-footer, .auth-card span')) {
    if (el.matches('form')) seen.push('form');
    else if (el.matches('.auth-footer')) seen.push('footer');
    else if (el.matches('.auth-social-btn')) {
      seen.push({
        [auth.shared.continueWithGoogle]: 'google',
        [auth.shared.signInWithMicrosoft]: 'microsoft',
        [auth.shared.continueWithGitHub]: 'github',
      }[el.textContent.trim()]);
    } else if (el.textContent === auth.shared.or) seen.push('or');
  }
  return seen;
}

for (const [name, Component] of [['signup', SignupApp], ['login', LoginApp]]) {
  test(`${name}: Google leads by default`, async (t) => {
    assert.deepEqual(order(await render(t, Component, {})), ['google', 'github', 'or', 'form', 'footer']);
    assert.deepEqual(order(await render(t, Component, {}, { microsoft: true })),
      ['google', 'microsoft', 'github', 'or', 'form', 'footer']);
  });

  test(`${name}: with emailFirst the form leads and Google is last, still there`, async (t) => {
    assert.deepEqual(order(await render(t, Component, { emailFirst: true })), ['form', 'or', 'github', 'google', 'footer']);
    assert.deepEqual(order(await render(t, Component, { emailFirst: true }, { microsoft: true })),
      ['form', 'or', 'microsoft', 'github', 'google', 'footer']);
  });
}

test('login: the magic-link form leads too', async (t) => {
  const container = await render(t, LoginApp, { emailFirst: true });
  const toggle = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === en.login.switchToMagicLink);
  await flush(() => toggle.click());
  assert.ok(container.querySelector('#login-email-ml'), 'the magic-link form is on screen');
  assert.deepEqual(order(container), ['form', 'or', 'github', 'google', 'footer']);
});

test('a Chinese form links to the Chinese home page and legal texts, an English one to the English', async (t) => {
  const hrefs = (container) => [...container.querySelectorAll('.auth-back, .auth-legal a')].map((a) => a.getAttribute('href'));
  assert.deepEqual(hrefs(await render(t, SignupApp, {}, { locale: 'zh', auth: zh })), ['/zh', '/zh/terms', '/zh/privacy']);
  assert.deepEqual(hrefs(await render(t, SignupApp, {})), ['/', '/terms', '/privacy']);
  assert.deepEqual(hrefs(await render(t, LoginApp, {}, { locale: 'zh', auth: zh })), ['/zh']);
  // The phone app opens the legal texts in its own reader and has its own language.
  const phone = await render(t, SignupApp, { redirectTo: '/onboarding/mobile/return' }, { locale: 'zh', auth: zh });
  assert.deepEqual(hrefs(phone).slice(1), ['/terms?view=reader', '/privacy?view=reader']);
});

test('signup distinguishes the account password from a mailbox code only on matching domains', async (t) => {
  const container = await render(t, SignupApp, { emailFirst: true }, { locale: 'zh', auth: zh });
  const input = container.querySelector('#signup-email');
  const password = container.querySelector('#signup-password');
  for (const [address, code] of [
    ['12345678@QQ.COM', true], ['me@foxmail.com', true], ['me@vip.qq.com', true],
    ['me@163.com', true], ['me@126.com', true], ['me@yeah.net', true], ['me@vip.sina.com', true],
    ['me@189.cn', false], ['me@qq.com.example', false], ['me@exmail.qq.com', false], ['', false],
  ]) {
    await flush(() => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, address);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    assert.equal(container.querySelector('#signup-code-hint')?.textContent, code ? zh.signup.mailboxCodeHint : undefined, address);
    assert.equal(password.getAttribute('aria-describedby'), code ? 'signup-code-hint' : null);
  }
});
