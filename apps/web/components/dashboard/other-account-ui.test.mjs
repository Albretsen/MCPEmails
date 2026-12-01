// ---------------------------------------------------------------------------
// One person, one account (MCPE-16): OtherAccountBanner, ConnectedElsewhereNotice
// and the pure parts of Settings > Sign-in methods.
//
// Run with: npm run test:other-account-ui
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

installDom();

const { NextIntlClientProvider } = await import('next-intl');
const { OtherAccountBanner, ConnectedElsewhereNotice, otherAccountMessage } = await import('./OtherAccountBanner.jsx');
const { signInMethodRows, linkReturnStatus } = await import('./SignInMethods.jsx');
const en = (await import('../../messages/en/dashboardChrome.json', { with: { type: 'json' } })).default;
const nb = (await import('../../messages/nb/dashboardChrome.json', { with: { type: 'json' } })).default;

async function render(t, element, { locale = 'en', messages = en } = {}) {
  const view = await mount(createElement(NextIntlClientProvider, { locale, messages: { dashboardChrome: messages } }, element));
  await flush();
  t.after(() => view.unmount());
  return view;
}

const owned = { kind: 'owned', maskedEmail: 'a***@corp.com', mailboxes: 2, paid: true, held: 0 };

test('owned account: masked address, counts and both ways out', async (t) => {
  window.localStorage.clear();
  const view = await render(t, createElement(OtherAccountBanner, { notice: owned }));
  const text = view.container.textContent;
  assert.equal(text.includes('a***@corp.com'), true);
  assert.equal(text.includes('2 mailboxes'), true);
  assert.equal(text.includes('a paid plan'), true);
  assert.equal(view.container.querySelector('a')?.getAttribute('href') ?? '', '/dashboard/settings#sign-in-methods');
});

test('held sends are named first', () => {
  assert.equal(otherAccountMessage({ ...owned, held: 1 }).key, 'app.otherAccountHeldPaid');
  assert.equal(otherAccountMessage({ ...owned, paid: false, held: 2 }).key, 'app.otherAccountHeld');
  assert.equal(otherAccountMessage({ ...owned, paid: false }).key, 'app.otherAccountMailboxes');
  assert.equal(otherAccountMessage(null), null);
});

test('login_connected: no address of the other account is shown', async (t) => {
  window.localStorage.clear();
  const view = await render(t, createElement(OtherAccountBanner, { notice: { kind: 'login_connected' } }));
  assert.equal(view.container.textContent.includes(en.app.otherAccountLoginConnected), true);
  assert.equal(view.container.textContent.includes('@'), false);
});

test('no notice renders nothing', async (t) => {
  const view = await render(t, createElement(OtherAccountBanner, { notice: null }));
  assert.equal(view.container.textContent, '');
});

test('a dismissed notice stays hidden; dismissing writes it down', async (t) => {
  window.localStorage.clear();
  const view = await render(t, createElement(OtherAccountBanner, { notice: owned }));
  const close = [...view.container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === en.app.otherAccountDismiss);
  await flush(() => close.click());
  assert.equal(view.container.querySelector('[data-testid="other-account-banner"]'), null);
  const again = await render(t, createElement(OtherAccountBanner, { notice: owned }));
  assert.equal(again.container.textContent, '');
});

test('Norwegian copy renders from messages/nb', async (t) => {
  window.localStorage.clear();
  const view = await render(t, createElement(OtherAccountBanner, { notice: owned }), { locale: 'nb', messages: nb });
  assert.equal(view.container.textContent.includes('2 innbokser'), true);
});

test('ConnectedElsewhereNotice: names the one flagged mailbox, never the other account', async (t) => {
  window.localStorage.clear();
  const inboxes = [
    { id: 'i1', address: 'kari@corp.com', connectedElsewhere: true },
    { id: 'i2', address: 'other@corp.com' },
  ];
  const view = await render(t, createElement(ConnectedElsewhereNotice, { inboxes }));
  const text = view.container.textContent;
  assert.equal(text.includes('kari@corp.com is also connected in another MCPEmails account'), true);
  assert.equal(text.includes('other@corp.com'), false);
});

test('ConnectedElsewhereNotice: nothing when no mailbox is flagged', async (t) => {
  const view = await render(t, createElement(ConnectedElsewhereNotice, { inboxes: [{ id: 'i1', address: 'a@b.c' }] }));
  assert.equal(view.container.textContent, '');
});

test('signInMethodRows: linked providers, what is left to link, and the unlink rule', () => {
  const google = { provider: 'google', identity_data: { email: 'k@gmail.com' } };
  const email = { provider: 'email', identity_data: { email: 'k@corp.com' } };
  const one = signInMethodRows([google]);
  assert.deepEqual(one.linkable, ['github']);
  assert.equal(one.canUnlink, false);
  assert.equal(one.linked[0].email, 'k@gmail.com');
  const two = signInMethodRows([email, google]);
  assert.equal(two.canUnlink, true);
  assert.equal(two.linked.length, 1);
  assert.deepEqual(signInMethodRows(null).linkable, ['google', 'github']);
});

test('linkReturnStatus reads the return from a provider', () => {
  assert.deepEqual(linkReturnStatus('?linked=google'), { kind: 'linked', provider: 'google' });
  assert.deepEqual(linkReturnStatus('?link_error=elsewhere'), { kind: 'elsewhere' });
  assert.deepEqual(linkReturnStatus('?link_error=failed'), { kind: 'failed' });
  assert.equal(linkReturnStatus('?linked=evil'), null);
  assert.equal(linkReturnStatus(''), null);
});
