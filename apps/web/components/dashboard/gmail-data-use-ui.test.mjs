// Google's Workspace API policy: the product itself must say which Gmail data
// it accesses, what for and who receives it, right before Google's consent
// screen. Run with: npm run test:gmail-data-use-ui
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis.window;
window.HTMLElement.prototype.scrollIntoView ??= function scrollIntoView() {};
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { ConnectModal } = await import('./ConnectModal.jsx');
const { ToastProvider } = await import('./Toast.jsx');
const { connect } = (await import('../../messages/en/dashboardChrome.json', { with: { type: 'json' } })).default;

test('the Gmail data-use notice sits directly before Connect with Google', async (t) => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const view = await mount(createElement(AppLocaleProvider, null, createElement(ToastProvider, null,
    createElement(ConnectModal, {
      reconnect: null, onClose: () => {}, onConnect: () => {}, preselect: { card: 'gmail' },
      gmailOauthAllowed: true, atInboxLimit: false, planName: 'Pro', inboxCount: 0, maxInboxes: null,
      stripePrices: null, businessShaped: false, onAdminConsentLink: () => {},
    }))));
  t.after(async () => { await view.unmount(); globalThis.fetch = previousFetch; });
  const button = (text) => [...view.container.querySelectorAll('button')].find(b => b.textContent.trim() === text);
  if (!button(connect.gmailOauthToggle)) await flush(async () => { button(connect.enterCredentials).click(); });
  await waitFor(() => button(connect.gmailOauthToggle), { message: 'the Google sign-in toggle' });
  await flush(async () => { button(connect.gmailOauthToggle).click(); });

  const notice = view.container.querySelector('[data-testid="cm-gmail-data-use"]');
  assert.ok(notice);
  assert.ok(notice.textContent.includes(connect.gmailOauthDataBody));
  assert.equal(notice.querySelector('a').getAttribute('href'), '/privacy');
  assert.equal(notice.nextElementSibling, button(connect.connectWithGoogle));
});
