// node --import ./scripts/register-dom-tests.mjs --test 'app/[[]locale[]]/dpa/sign/signing.test.mjs'
import { resolveObjectURL } from 'node:buffer';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { PDFDocument } from 'pdf-lib';
import { installDom, mount, flush, waitFor } from '../../../../scripts/test-dom.mjs';
import { FULL_LOCALES, SCOPED_LOCALES } from '../../../../src/i18n/locale-policy.mjs';
import { DPA_VERSION, DPA_PDF_PATH } from '../content.mjs';
import { signingMode, signingPath, signingTemplate } from './config.mjs';
import { signingCopy } from './copy.mjs';

const approved = {
  APP_ENV: 'production', NEXT_PUBLIC_APP_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://mcpemails.com',
  DPA_SIGNING_APPROVED_VERSION: DPA_VERSION,
  DPA_SIGNING_APPROVED_ORIGIN: 'https://sign.example.org',
  DPA_SIGNING_TEMPLATE_URL: 'https://sign.example.org/d/public-template',
};

test('signing fails closed without a version-specific, production-only template on the approved origin', () => {
  assert.equal(signingPath('en', {}), null);
  assert.equal(signingMode(approved), 'live');
  assert.equal(signingTemplate(approved).href, approved.DPA_SIGNING_TEMPLATE_URL);
  for (const name of Object.keys(approved)) {
    assert.equal(signingMode({ ...approved, [name]: undefined }), 'off', name);
  }
  for (const url of [
    'http://sign.example.org/d/template', 'javascript:void(0)', 'https://sign.example.org.malicious.test/d/test',
    'https://sign.example.org/d/template?email=private', 'https://sign.example.org/d/template#token',
    'https://user:pass@sign.example.org/d/template', 'https://sign.example.org/', 'invalid',
  ]) assert.equal(signingMode({ ...approved, DPA_SIGNING_TEMPLATE_URL: url }), 'off');
  assert.equal(signingMode({ ...approved, DPA_SIGNING_APPROVED_VERSION: 'stale' }), 'off');
});

test('staging never links to the live template, even with production signing settings', () => {
  const staging = {
    ...approved, APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: 'https://staging.mcpemails.com',
  };
  assert.equal(signingMode(staging), 'preview');
  assert.equal(signingTemplate(staging), null);
  assert.equal(signingMode({ ...staging, NEXT_PUBLIC_APP_URL: approved.NEXT_PUBLIC_APP_URL }), 'off');
  for (const locale of [...FULL_LOCALES, ...SCOPED_LOCALES]) {
    assert.equal(signingPath(locale, staging), (locale === 'en' ? '' : '/' + locale) + '/dpa/sign');
    const copy = signingCopy(locale);
    assert.deepEqual(Object.keys(copy), Object.keys(signingCopy('en')));
    if (locale !== 'en') assert.notEqual(copy.warning, signingCopy('en').warning);
    assert.equal(copy.steps.length, 3);
  }
});

const window = installDom();
const { default: Preview } = await import('./Preview.jsx');

test('sample requires review, matching name and confirmation, fetches only the blank PDF and clears on reset', async t => {
  const original = readFileSync(new URL('../../../../public' + DPA_PDF_PATH, import.meta.url));
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    requests.push([path, options]);
    return new Response(original, { headers: { 'content-type': 'application/pdf' } });
  });
  const { container, unmount } = await mount(createElement(Preview, {
    copy: signingCopy('en'), version: DPA_VERSION, pdf: DPA_PDF_PATH,
  }));
  t.after(unmount);
  const button = () => container.querySelector('button[type=submit]');
  const click = (element) => flush(() => element.click());
  const fill = (i, value) => flush(() => {
    const input = container.querySelectorAll('input')[i];
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  for (const [i, value] of ['Example Ltd', '1 Sample Street', 'Alex Sample', '  '].entries()) await fill(i, value);
  await click(button());
  assert.equal(container.querySelectorAll('input').length, 4);
  await fill(3, 'Director');
  await click(button());
  assert.equal(container.querySelectorAll('dd').length, 4);
  await fill(0, 'Wrong name');
  assert.ok(button().disabled);
  await fill(0, 'Alex Sample');
  await click(button());
  assert.equal(requests.length, 0);
  await click(container.querySelector('input[type=checkbox]'));
  await click(container.querySelector('button[type=button]'));
  await click(button());
  assert.equal(container.querySelector('input[type=checkbox]').checked, false);
  assert.equal(container.querySelector('input').value, '');
  await fill(0, 'Alex Sample');
  await click(container.querySelector('input[type=checkbox]'));
  await click(button());
  await waitFor(() => Boolean(container.querySelector('a[download]')));
  assert.deepEqual(requests, [[DPA_PDF_PATH, { credentials: 'omit', redirect: 'error' }]]);
  const download = container.querySelector('a[download]');
  assert.match(download.download, /preview/);
  const generated = await PDFDocument.load(await resolveObjectURL(download.href).arrayBuffer());
  assert.match(generated.getTitle(), /Non-binding preview/);
  assert.equal(generated.getPageCount(), (await PDFDocument.load(original)).getPageCount() + 1);
  await click(container.querySelector('button'));
  assert.ok(Array.from(container.querySelectorAll('input')).every(i => i.value === ''));
});
