// node --import ./scripts/register-dom-tests.mjs --test 'app/[[]locale[]]/dpa/sign/signing.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../../../scripts/test-dom.mjs';
import { FULL_LOCALES, SCOPED_LOCALES } from '../../../../src/i18n/locale-policy.mjs';
import { DPA_VERSION } from '../content.mjs';
import { signingCopy } from './copy.mjs';

test('every locale explains acceptance, countersigning and staging', () => {
  for (const locale of [...FULL_LOCALES, ...SCOPED_LOCALES]) {
    const copy = signingCopy(locale);
    assert.deepEqual(Object.keys(copy), Object.keys(signingCopy('en')));
    if (locale !== 'en') {
      for (const key of ['warning', 'intent', 'retention', 'countersign']) {
        assert.notEqual(copy[key], signingCopy('en')[key]);
      }
    }
    assert.match(copy.countersign, /Albretsen AS/);
    assert.equal(copy.steps.length, 3);
  }
});

const window = installDom();
const { default: Signing } = await import('./Signing.jsx');
const account = { email: 'test@example.invalid', version: DPA_VERSION, digest: 'digest', challenge: 'one-time', agreement: null };
const agreement = { id: 'record', createdAt: '2026-12-27T00:00:00.000Z' };
const copy = signingCopy('en');
const company = { company: 'Example Ltd', address: '1 Example St', name: 'Alex Sample', role: 'Director' };

async function setup(t, results, mode = 'preview') {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    requests.push([path, options]);
    const result = results.shift();
    return typeof result === 'number' ? new Response(null, { status: result }) : Response.json(result);
  });
  const { container, unmount } = await mount(createElement(Signing, {
    copy, version: DPA_VERSION, mode, path: '/fr/dpa/sign', locale: 'fr',
  }));
  t.after(unmount);
  await waitFor(() => !container.textContent.includes(copy.wait));
  const query = selector => container.querySelector(selector);
  const click = (selector) => flush(() => query(selector).click());
  const fill = (i, value) => flush(() => {
    const input = container.querySelectorAll('input')[i];
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  const submit = () => click('button[type=submit]');
  async function review() {
    for (const [i, value] of Object.values(company).entries()) await fill(i, value);
    await submit();
    await fill(0, company.name);
    await click('#authorized');
    await click('#accept');
  }
  return { container, requests, query, click, fill, submit, review };
}

test('sign-in preserves locale and does not collect details before verification', async t => {
  const { query, requests } = await setup(t, [401]);
  assert.equal(query('a').getAttribute('href'), '/login?redirect=%2Ffr%2Fdpa%2Fsign&lang=fr');
  assert.equal(Boolean(query('input')), false);
  assert.equal(requests.length, 1);
});

for (const [code, message] of [[403, copy.verify], [503, copy.error], [{ ...account, version: 'other' }, copy.stale]]) {
  test('an unavailable, unverified or changed document blocks signing: ' + message, async t => {
    const { query } = await setup(t, [code]);
    assert.equal(query('[role=alert]').textContent, message);
    assert.equal(Boolean(query('input')), false);
  });
}

test('matching name, authority, explicit intent and current server challenge are required', async t => {
  const { container, query, fill, click, requests, submit, review } = await setup(t, [account, { agreement }]);
  assert.ok(container.textContent.includes(copy.warning));
  await fill(0, '  ');
  await submit();
  assert.equal(container.querySelectorAll('input').length, 4);
  await review();
  assert.equal(container.querySelectorAll('dd').length, 4);
  assert.ok(container.textContent.includes(copy.intent));
  await fill(0, 'Other signer');
  assert.ok(query('button[type=submit]').disabled);
  await click('button[type=button]');
  await submit();
  assert.equal(query('#authorized').checked, false);
  assert.equal(query('#accept').checked, false);
  assert.equal(query('input').value, '');
  await fill(0, company.name);
  await submit();
  await click('#authorized');
  await submit();
  assert.equal(requests.length, 1);
  await click('#accept');
  await submit();
  await waitFor(() => Boolean(query('a[download]')));
  assert.equal(requests.length, 2);
  assert.equal(requests[1][0], '/api/dpa/sign');
  assert.equal(requests[1][1].method, 'POST');
  assert.deepEqual(JSON.parse(requests[1][1].body), {
    ...company, signedName: company.name, version: DPA_VERSION, challenge: account.challenge,
    digest: account.digest, authorized: true, accept: true,
  });
  assert.equal(query('a[download]').textContent, copy.download);
  assert.equal(query('a[download]').getAttribute('href'), '/api/dpa/sign?download=1');
});

test('returning verified customer can download the existing record without resubmitting', async t => {
  const { container, query, requests } = await setup(t, [{ ...account, agreement }], 'live');
  assert.ok(!container.textContent.includes(copy.warning));
  assert.equal(query('a[download]').textContent, copy.signed);
  assert.equal(Boolean(query('form')), false);
  assert.equal(requests.length, 1);
});

for (const existing of [agreement, null]) {
  test('409 rechecks the current version once without retrying POST: ' + Boolean(existing), async t => {
    const { query, requests, review, submit } = await setup(t, [account, 409, { ...account, agreement: existing }]);
    await review();
    await submit();
    await waitFor(() => Boolean(query('a')));
    assert.deepEqual(requests.map(([, options]) => options.method ?? 'GET'), ['GET', 'POST', 'GET']);
    if (existing) assert.equal(query('a[download]').textContent, copy.download);
    else assert.equal(query('[role=alert]').textContent, copy.stale);
  });
}

test('a rate limit leaves the details available for review', async t => {
  const { query, review, submit } = await setup(t, [account, 429]);
  await review();
  await submit();
  assert.equal(query('[role=alert]').textContent, copy.limit);
  assert.equal(query('input').value, company.name);
});
