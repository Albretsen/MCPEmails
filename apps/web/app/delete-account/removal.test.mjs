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

test('confirmation needs explicit consent, cancel clears it, and only the session address is submitted', async t => {
  const email = 'review@example.invalid';
  const { container, requests } = await render(t, email);
  const click = selector => flush(() => container.querySelector(selector).click());
  const submit = () => container.querySelector('.removal-delete');
  assert.equal(container.querySelector('bdi').textContent, email);
  await click('button');
  assert.equal(container.querySelector('input').type, 'checkbox');
  assert.ok(submit().disabled);
  await click('.removal-delete');
  await click('label');
  assert.ok(!submit().disabled);
  await click('.removal-cancel');
  await click('button');
  assert.equal(container.querySelector('input').checked, false);
  assert.ok(submit().disabled);
  assert.equal(requests.length, 0);
  await click('input');
  await click('.removal-delete');
  assert.deepEqual(requests, [['/api/user/delete-account', 'DELETE', { confirmEmail: email, locale: 'en' }]]);
  assert.match(container.textContent, /Refused for test/);
  await click('.removal-delete');
  assert.equal(requests.length, 2);
  assert.match(container.textContent, /account is closed/);
  assert.equal(container.textContent.includes(email), false);
  assert.equal(container.querySelectorAll('button').length, 0);
  assert.equal(container.querySelector('[role=status] a').getAttribute('href'), 'https://support.apple.com/102571');
});

test('retention details are available before confirming without opening the keyboard', async t => {
  const { container, requests } = await render(t, 'review@example.invalid');
  const details = container.querySelector('details');
  assert.equal(details.open, false);
  await flush(() => container.querySelector('summary').click());
  assert.equal(details.open, true);
  assert.match(details.textContent, /no automatic refund/);
  assert.equal(details.querySelector('a').getAttribute('href'), '/security#deletion');
  assert.equal(requests.length, 0);
});
