// ---------------------------------------------------------------------------
// The generic IMAP/SMTP form, connected with only one half.
//
// Run with: npm run test:connect-mode-ui
//
// A receive-only mailbox has no SMTP server to give, and a send-only one has no
// IMAP server. This renders the real ConnectModal and pins that:
//
//   - the form opens on "send and receive", with both host rows, and the
//     connection type is under Advanced settings, not on the form itself;
//   - choosing one half hides the other half's host, port and security fields;
//   - the request carries `mode` and only the half it names, even when the
//     hidden fields still hold what was typed before the switch;
//   - an empty host in the one visible half is refused naming that half alone;
//   - on Reconnect the type is shown but locked, with every server field: the
//     type is changed on the inbox itself (Advanced > Connection type), and
//     Reconnect only re-enters the password.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis.window;
// jsdom lays nothing out, so it has no scrollIntoView; the form calls it to
// bring a validation error into view.
window.HTMLElement.prototype.scrollIntoView ??= function scrollIntoView() {};
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { ConnectModal } = await import('./ConnectModal.jsx');
const { ToastProvider } = await import('./Toast.jsx');
const chrome = (await import('../../messages/en/dashboardChrome.json', { with: { type: 'json' } })).default;

/**
 * Mount the modal on the generic card, go to its credentials step and open
 * Advanced settings, which is where the connection type lives.
 * Returns the view and every request the modal sent to the connect route.
 */
async function openGenericForm(t) {
  const opened = await openCredentialsStep(t);
  const advanced = buttonNamed(opened.view, chrome.connect.advancedToggle);
  assert.ok(advanced, 'the credentials step should have the Advanced settings toggle');
  await flush(async () => { advanced.click(); });
  await waitFor(() => opened.view.container.querySelector('#cm-connection-mode'), { message: 'the connection type' });
  return opened;
}

async function openCredentialsStep(t, reconnect = null, card = null) {
  const requests = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url) === '/api/inboxes/imap') {
      requests.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ success: true, transport_adjusted: false }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const view = await mount(createElement(AppLocaleProvider, null, createElement(ToastProvider, null,
    createElement(ConnectModal, {
      reconnect,
      onClose: () => {},
      onConnect: () => {},
      preselect: reconnect ? null : { card: 'generic' },
      atInboxLimit: false,
      planName: 'Free',
      inboxCount: 0,
      maxInboxes: null,
      stripePrices: null,
      businessShaped: false,
      onAdminConsentLink: () => {},
    }))));
  t.after(async () => {
    await view.unmount();
    globalThis.fetch = previousFetch;
  });
  if (!reconnect) {
    if (card) {
      const chip = [...view.container.querySelectorAll('.provider-chip')].find(el => el.querySelector('.pn').textContent === card);
      assert.ok(chip);
      await flush(async () => { chip.click(); });
      assert.equal(chip.getAttribute('aria-checked'), 'true');
    }
    const next = buttonNamed(view, chrome.connect.enterCredentials);
    assert.ok(next, 'step 1 should offer the button that opens the credentials form');
    await flush(async () => { next.click(); });
  } else {
    // Reconnect opens on the password; the locked fields are under Server settings.
    await waitFor(() => view.container.querySelector('#cm-password'), { message: 'the reconnect password field' });
    const details = buttonNamed(view, chrome.connect.reconnectServerSettings);
    assert.ok(details, 'the reconnect view should have the Server settings toggle');
    await flush(async () => { details.click(); });
  }
  await waitFor(() => view.container.querySelector('#cm-email'), { message: 'the credentials form' });
  return { view, requests };
}

function buttonNamed(view, text) {
  return [...view.container.querySelectorAll('button')].find((b) => b.textContent.trim() === text) ?? null;
}

const q = (view, id) => view.container.querySelector(`#${id}`);

/** Sets a controlled <select>, the way React hears it. */
async function choose(select, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  await flush(async () => {
    setter.call(select, value);
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
}

/** Types into a controlled text input, bypassing React's value tracker. */
async function type(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await flush(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

async function submit(view) {
  const connect = buttonNamed(view, chrome.connect.connectInbox) ?? buttonNamed(view, chrome.connect.reconnectAction);
  assert.ok(connect, 'the credentials step should have its Connect button');
  await flush(async () => { connect.click(); });
}

test('the connection type is under Advanced settings, closed by default', async (t) => {
  const { view } = await openCredentialsStep(t);
  assert.equal(q(view, 'cm-connection-mode'), null, 'not on the form itself');
  assert.ok(q(view, 'cm-imap-host'), 'IMAP host shown');
  assert.ok(q(view, 'cm-smtp-host'), 'SMTP host shown');
});

test('the form opens on send and receive, with both host rows', async (t) => {
  const { view } = await openGenericForm(t);
  assert.equal(q(view, 'cm-connection-mode').value, 'both');
  assert.ok(q(view, 'cm-imap-host'), 'IMAP host shown');
  assert.ok(q(view, 'cm-smtp-host'), 'SMTP host shown');
});

test('send only hides IMAP and submits only the SMTP half', async (t) => {
  const { view, requests } = await openGenericForm(t);
  // Typed before the switch: must not reach the server.
  await type(q(view, 'cm-imap-host'), 'imap.example.com');
  await choose(q(view, 'cm-connection-mode'), 'smtp');
  assert.equal(q(view, 'cm-imap-host'), null, 'IMAP host hidden');
  assert.equal(q(view, 'cm-imap-port'), null, 'IMAP port hidden');
  assert.ok(q(view, 'cm-smtp-host'), 'SMTP host still shown');

  await type(q(view, 'cm-email'), 'noreply@example.com');
  await type(q(view, 'cm-smtp-host'), 'smtp.example.com');
  await type(q(view, 'cm-password'), 'a-long-enough-password');
  await submit(view);
  await waitFor(() => requests.length === 1, { message: 'the connect request' });

  const [body] = requests;
  assert.equal(body.mode, 'smtp');
  assert.equal(body.smtpHost, 'smtp.example.com');
  assert.ok(Number(body.smtpPort) > 0);
  assert.equal('imapHost' in body, false, 'no IMAP host is sent');
  assert.equal('imapPort' in body, false, 'no IMAP port is sent');
});

test('receive only hides SMTP and submits only the IMAP half', async (t) => {
  const { view, requests } = await openGenericForm(t);
  await choose(q(view, 'cm-connection-mode'), 'imap');
  assert.equal(q(view, 'cm-smtp-host'), null, 'SMTP host hidden');
  assert.ok(q(view, 'cm-imap-host'), 'IMAP host still shown');

  await type(q(view, 'cm-email'), 'archive@example.com');
  await type(q(view, 'cm-imap-host'), 'imap.example.com');
  await type(q(view, 'cm-password'), 'a-long-enough-password');
  await submit(view);
  await waitFor(() => requests.length === 1, { message: 'the connect request' });

  const [body] = requests;
  assert.equal(body.mode, 'imap');
  assert.equal(body.imapHost, 'imap.example.com');
  assert.equal('smtpHost' in body, false, 'no SMTP host is sent');
});

test('an empty host in a one-sided form names only that half', async (t) => {
  const { view, requests } = await openGenericForm(t);
  await choose(q(view, 'cm-connection-mode'), 'smtp');
  await type(q(view, 'cm-email'), 'noreply@example.com');
  await type(q(view, 'cm-password'), 'a-long-enough-password');
  await submit(view);
  await waitFor(
    () => view.container.textContent.includes(chrome.connect.errorSmtpHostRequired),
    { message: 'the SMTP-only host error' },
  );
  assert.equal(view.container.textContent.includes(chrome.connect.errorHostRequired), false);
  assert.equal(requests.length, 0, 'nothing was sent');
});

// ── Reconnect ──────────────────────────────────────────────────────────────

/** A stored generic inbox, shaped the way the dashboard page hands it over. */
function storedInbox(connectionMode) {
  const imap = connectionMode !== 'smtp';
  const smtp = connectionMode !== 'imap';
  return {
    id: 'inbox-1',
    address: 'box@example.com',
    provider: 'imap',
    service: 'generic',
    hasImap: true,
    connectionMode,
    imapHost: imap ? 'imap.example.com' : null,
    imapPort: imap ? 993 : null,
    smtpHost: smtp ? 'smtp.example.com' : null,
    smtpPort: smtp ? 465 : null,
    imapSecurity: 'tls',
    smtpSecurity: 'tls',
    username: null,
  };
}

async function openReconnect(t, connectionMode) {
  const opened = await openCredentialsStep(t, storedInbox(connectionMode));
  if (!q(opened.view, 'cm-connection-mode')) {
    const advanced = buttonNamed(opened.view, chrome.connect.advancedToggle);
    assert.ok(advanced, 'the reconnect form should have the Advanced settings toggle');
    await flush(async () => { advanced.click(); });
  }
  await waitFor(() => q(opened.view, 'cm-connection-mode'), { message: 'the connection type' });
  return opened;
}

test('reconnect: the connection type is locked and only the password is asked for', async (t) => {
  const { view, requests } = await openReconnect(t, 'imap');
  const select = q(view, 'cm-connection-mode');
  assert.equal(select.value, 'imap', 'opens on the stored type');
  assert.equal(select.disabled, true, 'the type is changed on the inbox page, not here');
  assert.equal(q(view, 'cm-email').readOnly, true, 'the address stays locked');
  assert.equal(q(view, 'cm-imap-host').readOnly, true, 'the IMAP host stays locked');
  assert.equal(q(view, 'cm-smtp-host') === null, true, 'a receive-only inbox shows no SMTP half');

  await type(q(view, 'cm-password'), 'a-long-enough-password');
  await submit(view);
  await waitFor(() => requests.length === 1, { message: 'the connect request' });
  const [body] = requests;
  assert.equal(body.mode, 'imap', 'the stored type is sent back unchanged');
  assert.equal(body.imapHost, 'imap.example.com');
  assert.equal('smtpHost' in body, false);
});

test('reconnect: a send-and-receive inbox keeps both halves locked', async (t) => {
  const { view } = await openReconnect(t, 'both');
  assert.equal(q(view, 'cm-connection-mode').disabled, true);
  assert.equal(q(view, 'cm-imap-host').readOnly, true);
  assert.equal(q(view, 'cm-smtp-host').readOnly, true);
  assert.equal(q(view, 'cm-smtp-port').disabled, true);
});

test('reconnect: its own short view, the inbox in a card and only the password on screen', async (t) => {
  const { view, requests } = await (async () => {
    const opened = { requests: [] };
    const previousFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url) === '/api/inboxes/imap') {
        opened.requests.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => ({ success: true, transport_adjusted: false }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };
    opened.view = await mount(createElement(AppLocaleProvider, null, createElement(ToastProvider, null,
      createElement(ConnectModal, {
        reconnect: storedInbox('both'),
        onClose: () => {},
        onConnect: () => {},
        preselect: null,
        atInboxLimit: false,
        planName: 'Free',
        inboxCount: 0,
        maxInboxes: null,
        stripePrices: null,
        businessShaped: false,
      }))));
    t.after(async () => { await opened.view.unmount(); globalThis.fetch = previousFetch; });
    return opened;
  })();
  await waitFor(() => q(view, 'cm-password'), { message: 'the reconnect password field' });
  const card = view.container.querySelector('[data-testid="cm-reconnect-card"]');
  assert.ok(card, 'the inbox is named in a card');
  assert.equal(card.textContent.includes('box@example.com'), true, 'the card shows the address');
  assert.equal(card.textContent.includes('imap.example.com · smtp.example.com'), true, 'the card shows both servers');
  assert.equal(q(view, 'cm-email'), null, 'the address field is folded away');
  assert.equal(q(view, 'cm-imap-host'), null, 'the server fields are folded away');
  assert.equal(buttonNamed(view, chrome.connect.advancedToggle), null, 'no Advanced toggle until Server settings is open');
  assert.equal(view.container.querySelector('.sub').textContent, chrome.connect.reconnectUpdatePassword, 'a healthy inbox: one line, no claim that it broke');
  const primary = buttonNamed(view, chrome.connect.reconnectAction);
  assert.ok(primary, 'the primary button says Reconnect');

  await type(q(view, 'cm-password'), 'a-long-enough-password');
  await flush(async () => { primary.click(); });
  await waitFor(() => requests.length === 1, { message: 'the connect request' });
  assert.equal(requests[0].email, 'box@example.com', 'the stored address is sent unchanged');
  assert.equal(requests[0].imapHost, 'imap.example.com');
  assert.equal(requests[0].smtpHost, 'smtp.example.com');
});

test('reconnect: a failing inbox says in one line why it needs reconnecting', async (t) => {
  const { view } = await openCredentialsStep(t, { ...storedInbox('both'), status: 'error', lastError: 'Authentication failed' });
  assert.equal(view.container.querySelector('.sub').textContent, chrome.connect.reconnectWhyPassword);
});

test('mailbox.org preselects both TLS servers and submits the primary address unchanged', async (t) => {
  const { view, requests } = await openCredentialsStep(t, null, 'mailbox.org');
  assert.equal(q(view, 'cm-imap-host').value, 'imap.mailbox.org');
  assert.equal(q(view, 'cm-smtp-host').value, 'smtp.mailbox.org');
  await type(q(view, 'cm-email'), 'primary@example.org');
  await type(q(view, 'cm-password'), 'a password with spaces');
  await submit(view);
  assert.equal(requests.length, 1);
  const [body] = requests;
  assert.equal(body.email, 'primary@example.org');
  assert.equal(body.appPassword, 'a password with spaces');
  assert.equal(body.imapHost, 'imap.mailbox.org');
  assert.equal(body.smtpHost, 'smtp.mailbox.org');
  assert.equal(body.imapPort, 993);
  assert.equal(body.smtpPort, 465);
  assert.equal(body.imapSecurity, 'tls');
  assert.equal(body.smtpSecurity, 'tls');
});

test('a paid connection waits for approval and cancel keeps the credentials form', async t => {
  window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  window.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  const { view } = await openGenericForm(t);
  await choose(q(view, 'cm-connection-mode'), 'imap');
  await type(q(view, 'cm-email'), 'archive@example.com');
  await type(q(view, 'cm-imap-host'), 'imap.example.com');
  await type(q(view, 'cm-password'), 'a-long-enough-password');
  const requests = [];
  globalThis.fetch = async (url, init) => {
    if (url !== '/api/inboxes/imap') return { ok: true, json: async () => ({}) };
    const token = init.headers['X-Mailbox-Consent'];
    requests.push(token);
    if (token) return { ok: true, status: 200, json: async () => ({ success: true }) };
    return { ok: false, status: 409, json: async () => ({
      error_code: 'mailbox_confirmation_required',
      quote: { copy: { pay: 'Connect and pay', cancel: 'Cancel' }, due: '$26.15', rate: '$28.80 per year', renewal: 'November 11, 2027', token: 'approved' },
    }) };
  };
  await submit(view);
  const dialog = view.container.querySelector('dialog');
  assert.match(dialog.textContent, /\$28.80 per year/);
  assert.match(dialog.textContent, /November 11, 2027/);
  await flush(async () => dialog.querySelector('button').click());
  assert.deepEqual(requests, [undefined]);
  assert.equal(view.container.querySelector('dialog'), null);
  await submit(view);
  await flush(async () => buttonNamed(view, 'Connect and pay $26.15').click());
  assert.deepEqual(requests, [undefined, undefined, 'approved']);
});

// ── Chinese mail ───────────────────────────────────────────────────────────

/** The text for a key, or the key next-intl shows until the text is there. */
const say = (key, values = {}) => {
  const text = key.split('.').reduce((node, part) => node?.[part], chrome);
  return typeof text === 'string'
    ? text.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '')
    : `dashboardChrome.${key}`;
};

async function mountModal(t, { preselect = null, locale = null, answers = {} } = {}) {
  // installDom() does not expose storage, and the locale provider reads the bare global.
  globalThis.localStorage ??= window.localStorage;
  window.localStorage.clear();
  if (locale) window.localStorage.setItem('mcpe-locale', locale);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const answer = answers[String(url)];
    return answer ? { ok: answer.status === 200, status: answer.status, json: async () => answer.json } : { ok: true, status: 200, json: async () => ({}) };
  };
  const view = await mount(createElement(AppLocaleProvider, null, createElement(ToastProvider, null,
    createElement(ConnectModal, {
      reconnect: null, onClose: () => {}, onConnect: () => {}, preselect, atInboxLimit: false, planName: 'Free', inboxCount: 0,
      maxInboxes: null, stripePrices: null, businessShaped: false, onAdminConsentLink: () => {},
    }))));
  t.after(async () => { await view.unmount(); globalThis.fetch = previousFetch; window.localStorage.clear(); });
  return view;
}

const cardNames = (view) => [...view.container.querySelectorAll('.provider-chip .pn')].map((n) => n.textContent);
const checkedName = (view) => view.container.querySelector('.provider-chip[aria-checked="true"] .pn')?.textContent;
const passwordLabel = (view) => view.container.querySelector('label[for="cm-password"]').textContent;
const guideOf = (view) => view.container.querySelector('[data-testid="cm-step-zero"]')?.getAttribute('data-guide') ?? null;

async function toForm(view) {
  await flush(async () => { buttonNamed(view, say('connect.enterCredentials')).click(); });
  await waitFor(() => q(view, 'cm-email'), { message: 'the credentials form' });
}
async function typeEmail(view, value) {
  await flush(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(q(view, 'cm-email'), value);
    q(view, 'cm-email').dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await flush(async () => { q(view, 'cm-email').dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })); });
}

test('Chinese cards: under "More help" in English, and one picked there joins the grid', async (t) => {
  const view = await mountModal(t);
  assert.ok(!cardNames(view).includes(say('connect.card.qq')));
  await flush(async () => { buttonNamed(view, chrome.connect.moreHelp).click(); });
  const buttons = [...view.container.querySelectorAll('[data-testid="cm-china-cards"] button')];
  assert.deepEqual(buttons.map((b) => b.textContent), ['qq', 'netease', 'company'].map((k) => say(`connect.card.${k}`)));
  await flush(async () => { buttons[1].click(); });
  assert.equal(checkedName(view), say('connect.card.netease'));
  await toForm(view);
  assert.equal(guideOf(view), 'netease');
  assert.equal(passwordLabel(view), say('connect.authCodeLabel'));
  await typeEmail(view, 'me@126.com');
  assert.equal(q(view, 'cm-imap-host').value, 'imap.126.com');
});

test('Chinese cards: first in the grid in Chinese', async (t) => {
  const view = await mountModal(t, { locale: 'zh' });
  await waitFor(() => view.container.querySelectorAll('.provider-chip')[2]?.nextElementSibling?.querySelector('.pn')?.textContent === 'IMAP / SMTP',
    { message: 'three cards before IMAP / SMTP' });
  assert.equal(checkedName(view), 'IMAP / SMTP');
});

test('a /connect page for a Chinese service opens its card, and the servers follow the address', async (t) => {
  const { resolveConnectIntent, connectPreselectFor } = await import('../../src/lib/connect/intent.mjs');
  for (const [slug, card, guide, label] of [
    ['qq', 'connect.card.qq', 'qq', 'connect.authCodeLabel'],
    ['netease-163', 'connect.card.netease', 'netease', 'connect.authCodeLabel'],
    ['netease-126', 'connect.card.netease', 'netease', 'connect.authCodeLabel'],
    ['tencent-exmail', 'connect.card.company', 'tencent_exmail', 'connect.passwordOrCodeLabel'],
    ['sina', null, 'sina', 'connect.authCodeLabel'],
    ['aliyun', null, 'aliyun_personal', 'connect.passwordOrCodeLabel'],
  ]) {
    const preselect = connectPreselectFor(resolveConnectIntent(slug));
    assert.ok(preselect?.form, slug);
    const view = await mountModal(t, { preselect });
    assert.equal(checkedName(view), card ? say(card) : 'IMAP / SMTP', slug);
    await toForm(view);
    assert.equal(guideOf(view), guide, slug);
    assert.equal(passwordLabel(view), say(label), slug);
    if (slug === 'netease-163') {
      assert.equal(q(view, 'cm-imap-host').value, 'imap.163.com');
      await typeEmail(view, 'me@yeah.net');
      assert.equal(q(view, 'cm-imap-host').value, 'imap.yeah.net');
    }
    await view.unmount();
  }
});

test('the password field asks for what the steps above it say', async (t) => {
  for (const [email, label, hint] of [
    ['me@163.com', 'connect.authCodeLabel', 'connect.authCodeHint'],
    ['me@189.cn', 'connect.passwordOrCodeLabel', 'connect.passwordOrCodeHint'],
    ['me@gmx.net', 'connect.passwordLabel', 'connect.passwordHint'],
    ['me@gmail.com', 'connect.appPasswordLabel', null],
  ]) {
    const view = await mountModal(t, { preselect: { card: 'generic' } });
    await toForm(view);
    await typeEmail(view, email);
    assert.equal(passwordLabel(view), say(label), email);
    if (hint) assert.equal(q(view, 'cm-password-hint').textContent, say(hint, { provider: 'NetEase Mail' }), email);
    // "needs an app password" would contradict "Authorization code".
    if (email === 'me@163.com') assert.equal(q(view, 'cm-email-credential'), null);
    await view.unmount();
  }
});

test('a refused authorization code is called that in the error', async (t) => {
  const view = await mountModal(t, {
    preselect: { card: 'generic' },
    answers: { '/api/inboxes/imap': { status: 422, json: { error_code: 'auth_failed', auth_reason: 'app_password_required', phase: 'authentication' } } },
  });
  await toForm(view);
  await typeEmail(view, 'me@163.com');
  await flush(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(q(view, 'cm-password'), 'synthetic-value');
    q(view, 'cm-password').dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await flush(async () => { q(view, 'cm-password').closest('form').requestSubmit(); });
  await waitFor(() => view.container.querySelector('.cm-fix'), { message: 'the fix block' });
  assert.equal(view.container.querySelector('.cm-fix').getAttribute('data-fix-row'), 'guide_netease');
  assert.ok(view.container.textContent.includes(say('connect.errorAuthCode', { provider: 'NetEase Mail' })));
});

test('Microsoft 365 run by 21Vianet: a notice, and no Microsoft button', async (t) => {
  const view = await mountModal(t, {
    preselect: { card: 'generic' },
    answers: { '/api/inboxes/autodiscover': { status: 200, json: { found: false, hint: { kind: 'microsoft365_china' } } } },
  });
  await toForm(view);
  await typeEmail(view, 'me@gongsi.no');
  const notice = await waitFor(() => view.container.querySelector('[data-testid="cm-microsoft365-china-notice"]'), { message: 'the 21Vianet notice' });
  assert.ok(view.container.textContent.includes(say('connect.microsoft365ChinaNotice')));
  assert.equal(view.container.querySelector('[data-testid="cm-microsoft365-china-notice"] button'), null, String(Boolean(notice)));
  assert.equal(view.container.querySelector('[data-testid="cm-microsoft365-notice"]'), null);
});
