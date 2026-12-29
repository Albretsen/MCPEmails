import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { installDom, mount, waitFor, flush } from '../../scripts/test-dom.mjs';
import { setupLink, setupSchemeLink, watchReturn } from './continue-setup.mjs';

const win = installDom();
const { createElement: h } = await import('react');
const { NextIntlClientProvider } = await import('next-intl');
const { StoresProvider } = await import('../marketing/StoreLinks.jsx');
const { ContinueInApp } = await import('./ContinueInApp.jsx');
const who = { userId: 'test-user', workspaceId: 'office', step: 'inbox' };

test('staging app links are platform and task specific, without identity or reusable authorization', async () => {
  for (const [os, scheme] of [['ios', 'com.mcpemails.staging'], ['android', 'mcpemails-dev']]) {
    for (const path of ['inbox', 'assistant', 'assistant/claude', 'assistant/chatgpt', 'assistant/muse']) {
      const [step, assistant] = path.split('/');
      const params = { ...who, step, assistant };
      const first = await setupLink(os, params);
      const url = new URL(first);
      assert.equal(url.origin, 'https://mcp-emails-web-staging.vercel.app');
      assert.equal(url.pathname, '/continue-setup/' + path);
      assert.equal(url.search, '');
      assert.match(url.hash, /^#nonce=[a-f0-9]{32}&account=[a-f0-9]{64}$/);
      assert.equal(setupSchemeLink(os, first), scheme + '://setup/' + path + '?' + url.hash.slice(1));
      const fields = new URLSearchParams(url.hash.slice(1));
      assert.notEqual(first, await setupLink(os, params));
      const value = 'mcpemails:setup:v1:' + fields.get('nonce') + ':test-user:office';
      assert.equal(fields.get('account'), createHash('sha256').update(value).digest('hex'));
    }
  }
  for (const invalid of [{workspaceId:null}, {userId:null}, {step:'authorize'}, {assistant:'claude'},
    {step:'assistant',assistant:'../settings'}, {step:'assistant',assistant:'gemini'}]) {
    assert.equal(await setupLink('ios', { ...who, ...invalid }), null);
  }
  assert.equal(await setupLink('desktop', who), null);
});

test('only a real background and return checks setup state, once, with cancellation on unmount', () => {
  let calls = 0;
  const begin = () => watchReturn(() => { calls++; });
  const fire = name => win.dispatchEvent(new win.Event(name));
  begin();
  fire('focus'); fire('pageshow');
  assert.equal(calls, 0);
  fire('pagehide'); fire('pageshow'); fire('pageshow');
  assert.equal(calls, 1);
  const cancel = begin();
  fire('pagehide'); cancel(); fire('pageshow');
  assert.equal(calls, 1);
});

test('web is primary, app action is optional on staging phones only and never submits a form', async t => {
  const original = process.env.NEXT_PUBLIC_APP_ENV;
  t.after(() => { if (original == null) delete process.env.NEXT_PUBLIC_APP_ENV; else process.env.NEXT_PUBLIC_APP_ENV = original; });
  t.mock.property(globalThis, 'navigator', { userAgent: 'iPhone', maxTouchPoints: 1 });
  const form = (reach, props = who) => h(NextIntlClientProvider, { locale:'nb', messages:{}, timeZone:'UTC' },
    h(StoresProvider, { value: reach }, h('form', null, h('button', null, 'Fortsett'), h(ContinueInApp, props))));
  process.env.NEXT_PUBLIC_APP_ENV = 'production';
  const view = await mount(form(true));
  t.after(view.unmount);
  const option = () => view.container.querySelector('[data-continue-in-app]');
  assert.ok(!option());
  process.env.NEXT_PUBLIC_APP_ENV = 'staging';
  await view.update(form(false));
  assert.ok(!option());
  await view.update(form(true));
  await waitFor(option);
  assert.equal(option().querySelector('button').type, 'button');
  assert.match(option().textContent, /Bruker du appen allerede/);
  assert.equal(option().querySelectorAll('button').length, 1);
  const before = win.location.href;
  await flush(() => option().querySelector('button').click());
  assert.equal(win.location.href, before);
  assert.match(option().textContent, /Åpne testversjonen/);
  const link = option().querySelector('a');
  assert.equal(link.target, '_blank');
  assert.equal(link.rel, 'noopener noreferrer');
  assert.equal(link.getAttribute('referrerpolicy'), 'no-referrer');
  assert.equal(link.protocol, 'https:');
  assert.ok(link.classList.contains('ph-no-capture'));
  await flush(() => option().querySelector('button').click());
  assert.equal(option().querySelectorAll('button').length, 1);
  assert.equal(view.container.querySelector('button').textContent, 'Fortsett');
  assert.ok(!view.container.innerHTML.includes('test-user'));
  await view.update(form(true, {...who, workspaceId:null}));
  assert.ok(!option());
});
