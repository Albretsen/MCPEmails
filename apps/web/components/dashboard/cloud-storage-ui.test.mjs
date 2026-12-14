import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, StrictMode } from 'react';
import { installDom, mount } from '../../scripts/test-dom.mjs';

installDom();
const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { ToastProvider } = await import('./Toast.jsx');
const { CloudStorageSection } = await import('./CloudStorageSection.jsx');

async function render(t, search, connections = [], available = {}) {
  window.history.replaceState({}, '', '/dashboard/settings?' + search);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method ?? 'GET']);
    return { ok: true, json: async () => ({ connections, available }) };
  });
  const view = await mount(createElement(StrictMode, null,
    createElement(AppLocaleProvider, null, createElement(ToastProvider, null, createElement(CloudStorageSection)))));
  t.after(view.unmount);
  for (const call of calls) assert.deepEqual(call, ['/api/cloud-storage', 'GET']);
  return view.container;
}

test('provider hint survives a missing hash and leaves consent to an explicit click', async (t) => {
  const view = await render(t, 'cloud_setup=onedrive', [], { google_drive: false });
  const link = view.querySelector('a');
  assert.equal(link.textContent, 'Connect OneDrive');
  assert.equal(link.pathname, '/auth/cloud-storage/onedrive');
  assert.match(view.textContent, /Unavailable/);
  assert.equal(view.querySelector('blockquote'), null);
});

test('verified Google connection offers a manual handoff without replaying anything', async (t) => {
  const view = await render(t, 'cloud_connected=google_drive&keep=yes', [{ provider: 'google_drive', status: 'active' }]);
  assert.match(view.querySelector('blockquote').textContent, /Google Drive once/);
  assert.equal(window.location.search, '?keep=yes');
});

test('callback query alone cannot claim success', async (t) => {
  const view = await render(t, 'cloud_connected=onedrive');
  assert.equal(view.querySelector('blockquote'), null);
});

test('missing consent highlights the right reconnect button', async (t) => {
  const view = await render(t, 'cloud_setup=google_drive&cloud_error=scope_missing', [{ provider: 'google_drive', status: 'error' }]);
  assert.match(view.querySelector('[role=alert]').textContent, /Allow access/);
  assert.equal(view.querySelector('a').pathname, '/auth/cloud-storage/google-drive');
  assert.equal(view.querySelector('a').textContent, 'Reconnect Google Drive');
  assert.equal(view.querySelector('blockquote'), null);
});
