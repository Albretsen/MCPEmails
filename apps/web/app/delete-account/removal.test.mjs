// Run from apps/web with node --test --import ./scripts/register-dom-tests.mjs app/delete-account/removal.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

installDom();
const { default: Provider } = await import('../../components/i18n/AppLocaleProvider.jsx');
const { default: AccountRemoval } = await import('./AccountRemoval.jsx');

async function render(t, email) {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push([url, init.method, JSON.parse(init.body)]);
    return { ok: requests.length > 1, json: async () => ({ error: 'Refused for test' }) };
  });
  const { container, unmount } = await mount(createElement(Provider, null, createElement(AccountRemoval, { email })));
  t.after(unmount);
  return { container, requests };
}

test('the public resource explains erasure and returns through sign-in without a destructive action', async t => {
  const { container, requests } = await render(t, null);
  assert.match(container.textContent, /30 days/);
  assert.equal(container.querySelectorAll('button').length, 0);
  assert.deepEqual(Array.from(container.querySelectorAll('a'), a => a.getAttribute('href')), [
    '/security#deletion', '/login?redirect=%2Fdelete-account',
  ]);
  assert.equal(requests.length, 0);
});

test('only the browser account can confirm, cancel clears the address, refusal stays on page', async t => {
  const email = 'review@example.invalid';
  const { container, requests } = await render(t, email);
  const click = selector => flush(() => container.querySelector(selector).click());
  const input = () => container.querySelector('input');
  const type = value => flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input(), value);
    input().dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await click('button');
  await type('different@example.invalid');
  assert.equal(container.querySelector('[role=dialog] button:last-child').disabled, true);
  await type(email);
  await click('[role=dialog] button:first-child');
  await click('button');
  assert.equal(input().value, '');
  assert.equal(requests.length, 0);
  await type(email);
  await click('[role=dialog] button:last-child');
  assert.deepEqual(requests, [['/api/user/delete-account', 'DELETE', { confirmEmail: email, locale: 'en' }]]);
  assert.match(container.textContent, /Refused for test/);
  await click('[role=dialog] button:last-child');
  assert.equal(requests.length, 2);
  assert.match(container.textContent, /account is closed/);
  assert.equal(container.textContent.includes(email), false);
  assert.equal(container.querySelectorAll('button').length, 0);
  assert.equal(container.querySelector('[role=status] a').getAttribute('href'), 'https://support.apple.com/102571');
});

test('keyboard resize reveals the confirmation field and allows scrolling away to the buttons', async t => {
  const original = { innerWidth: window.innerWidth, visualViewport: window.visualViewport };
  const viewport = Object.assign(new window.EventTarget(), { scale: 1, height: 667, offsetTop: 0 });
  Object.assign(window, { innerWidth: 375, visualViewport: viewport });
  t.after(() => Object.assign(window, original));
  const { container, requests } = await render(t, 'review@example.invalid');
  await flush(() => container.querySelector('button').click());
  const field = container.querySelector('input');
  field.focus();
  const reveal = t.mock.fn();
  field.scrollIntoView = reveal;
  viewport.height = 310;
  viewport.dispatchEvent(new window.Event('resize'));
  const style = document.documentElement.style;
  assert.equal(style.getPropertyValue('--mobile-height'), '310px');
  assert.equal(reveal.mock.callCount(), 1);
  viewport.offsetTop = 22;
  viewport.dispatchEvent(new window.Event('scroll'));
  assert.equal(style.getPropertyValue('--mobile-top'), '22px');
  assert.equal(reveal.mock.callCount(), 1);
  viewport.scale = 2;
  viewport.dispatchEvent(new window.Event('resize'));
  assert.equal(style.getPropertyValue('--mobile-height'), '');
  assert.equal(requests.length, 0);
});
