// ---------------------------------------------------------------------------
// The connect dialog's first screen (ConnectStart.jsx), through the real modal:
// from an address, a button, an unfinished mailbox or a connected one to the
// right next step, with what is already known filled in.
//
// Run with: npm run test:connect-start-ui
//
// Every lookup uses a domain of its own: detect-remote.ts keeps an answer for
// as long as the page lives, which here is the whole file.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis.window;
window.HTMLElement.prototype.scrollIntoView ??= function scrollIntoView() {};
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { ConnectModal, resetConnectCheckMemoryForTests } = await import('./ConnectModal.jsx');
const { ToastProvider } = await import('./Toast.jsx');
const { CONNECT_RESUME_KEY, rememberConnectResume } = await import('../../src/lib/connect/resume.ts');
const { connect } = (await import('../../messages/en/dashboardChrome.json', { with: { type: 'json' } })).default;

const ACCOUNT = 'ada@agency.example';
const say = (text, values = {}) => Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), text);
const titleFor = (provider) => say(connect.titleConnectProvider, { provider });

const FOUND = {
  kind: 'imap', label: 'IONOS', source: 'mx', customDomain: true,
  settings: {
    provider: 'ionos', label: 'IONOS', imapHost: 'imap.ionos.example', imapPort: 993, imapSecurity: 'tls',
    smtpHost: 'smtp.ionos.example', smtpPort: 465, smtpSecurity: 'tls', requiresAppPassword: false, appPasswordHelpUrl: null,
  },
};
const NOTHING = { kind: 'imap', label: null, source: 'none', settings: null, customDomain: true };

const CONNECTED = {
  id: 'ib-1', address: 'post@firm.example', provider: 'imap', service: 'generic', status: 'active', connectionMode: 'both',
  imapHost: 'mail.firm.example', imapPort: 993, imapSecurity: 'tls', smtpHost: 'send.firm.example', smtpPort: 587, smtpSecurity: 'starttls',
};

/** `detect` answers the domain lookup and `reply` the connect route. */
async function open(t, { detect = () => NOTHING, reply = () => ({ status: 200, body: { ok: true } }), ...props } = {}) {
  const asked = [];
  const sent = [];
  const events = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const { pathname, searchParams } = new URL(String(url), 'https://mcpemails.com');
    if (pathname === '/api/onboarding/detect') {
      const domain = searchParams.get('domain');
      asked.push(domain);
      const detection = await detect(domain);
      return { ok: detection !== null, status: detection === null ? 503 : 200, json: async () => ({ detection }) };
    }
    if (['/api/inboxes/imap', '/api/inboxes/app-password'].includes(pathname)) {
      sent.push(JSON.parse(init.body));
      const { status, body } = await reply(sent.at(-1));
      return { ok: status < 400, status, json: async () => body };
    }
    if (pathname === '/api/analytics/activation-event') events.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const view = await mount(createElement(AppLocaleProvider, null, createElement(ToastProvider, null, createElement(ConnectModal, {
    reconnect: null, onClose: () => {}, onConnect: () => {}, atInboxLimit: false, planName: 'Free', inboxCount: 0, maxInboxes: null,
    stripePrices: null, businessShaped: false, onAdminConsentLink: () => {}, account: ACCOUNT, inboxes: [], entryPoint: 'inboxes_page', ...props,
  }))));
  let gone = false;
  const close = async () => { if (!gone) { gone = true; await view.unmount(); } };
  t.after(async () => { await close(); globalThis.fetch = previous; });
  const steps = () => events.filter(e => e.stage.startsWith('connect_dialog_'));
  return { view, asked, sent, events, steps, close };
}

const q = (view, selector) => view.container.querySelector(selector);
/** Never compare a node itself: printing one on a failure hangs the runner. */
const has = (view, selector) => q(view, selector) !== null;
const value = (view, id) => q(view, `#${id}`)?.value ?? null;
const titleOf = (view) => q(view, '#cm-title').textContent;
const lineOf = (view) => q(view, '#cm-start-line').textContent;
const button = (view, text, inside = '') => [...view.container.querySelectorAll(`${inside} button`)].find(b => b.textContent.trim() === text) ?? null;
const click = (node) => flush(async () => { node.click(); });
const pause = (ms) => flush(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });

async function type(view, id, text) {
  const input = q(view, `#${id}`);
  await flush(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
/** Continue, on the form the field `id` is in. */
const goOn = (view, id = 'cm-start-email') => click(q(view, `#${id}`).form.querySelector('button[type="submit"]'));

const matchMedia = window.matchMedia;
/** For this test: a device with a mouse, or one without. */
const hasMouse = (yes) => { window.matchMedia = (query) => ({ ...matchMedia(query), matches: yes && query === '(pointer: fine)' }); };

test.beforeEach(() => { resetConnectCheckMemoryForTests(); window.localStorage.clear(); window.matchMedia = matchMedia; });

test('a known address goes to its provider without asking anybody', async (t) => {
  const { view, asked, steps } = await open(t);
  assert.equal(titleOf(view), connect.titleConnectInbox);
  await type(view, 'cm-start-email', 'me@gmail.com');
  await goOn(view);
  assert.equal(titleOf(view), titleFor('Gmail'));
  assert.equal(value(view, 'cm-email'), 'me@gmail.com');
  assert.deepEqual(asked, []);
  assert.deepEqual(steps().map(({ stage, provider, entry_point, way }) => [stage, provider ?? null, entry_point ?? way]), [
    ['connect_dialog_opened', null, 'inboxes_page'], ['connect_dialog_started', 'gmail', 'address'],
  ]);
});

test('an own domain: looked up once, and only the password is left to fill in', async (t) => {
  const { view, asked, steps } = await open(t, { detect: () => FOUND });
  await type(view, 'cm-start-email', 'me@found.example');
  await goOn(view);
  await waitFor(() => q(view, '#cm-imap-host'), { message: 'the form' });
  assert.deepEqual(['cm-email', 'cm-imap-host', 'cm-smtp-host', 'cm-password'].map(id => value(view, id)),
    ['me@found.example', 'imap.ionos.example', 'smtp.ionos.example', '']);
  assert.equal(titleOf(view), titleFor('IONOS'));
  assert.equal(q(view, '#cm-email-detected').textContent, say(connect.hostDetectedProviderNote, { provider: 'IONOS' }));
  assert.deepEqual(asked, ['found.example']);
  assert.equal(steps().at(-1).provider, 'generic_imap');
});

test('nothing found, or no answer at all: the same form, to fill in by hand', async (t) => {
  for (const [domain, answer] of [['nothing.example', NOTHING], ['down.example', null]]) {
    const { view, close } = await open(t, { detect: () => answer });
    await type(view, 'cm-start-email', `me@${domain}`);
    await goOn(view);
    await waitFor(() => q(view, '#cm-imap-host'), { message: `the form for ${domain}` });
    assert.deepEqual([value(view, 'cm-email'), value(view, 'cm-imap-host')], [`me@${domain}`, '']);
    await close();
  }
});

test('half an address: one line under the field, and nobody is asked', async (t) => {
  const { view, asked, steps } = await open(t);
  await type(view, 'cm-start-email', 'me@firm');
  await goOn(view);
  assert.equal(lineOf(view), connect.errorEmailRequired);
  assert.equal(q(view, '#cm-start-email').getAttribute('aria-invalid'), 'true');
  await type(view, 'cm-start-email', 'me@firm.');
  assert.equal(lineOf(view), connect.start.ownDomain, 'and it goes with the next key');
  assert.deepEqual([asked.length, steps().length], [0, 1]);
});

test('a slip in the domain: asked about once, and then taken at their word', async (t) => {
  const question = say(connect.start.didYouMean, { address: 'me@gmail.com' });
  const first = await open(t);
  await type(first.view, 'cm-start-email', 'me@gmial.com');
  await goOn(first.view);
  assert.equal(lineOf(first.view), question);
  await click(button(first.view, question));
  assert.deepEqual([titleOf(first.view), value(first.view, 'cm-email')], [titleFor('Gmail'), 'me@gmail.com']);
  await first.close();

  const second = await open(t);
  await type(second.view, 'cm-start-email', 'me@gmial.com');
  await goOn(second.view);
  await goOn(second.view);
  await waitFor(() => q(second.view, '#cm-imap-host'), { message: 'the form' });
  assert.equal(value(second.view, 'cm-email'), 'me@gmial.com');
});

test('Proton: said right there, and the next key takes it away', async (t) => {
  const { view, steps } = await open(t);
  await type(view, 'cm-start-email', 'me@proton.me');
  await goOn(view);
  assert.ok(q(view, '.connect-notice').textContent.includes(connect.start.protonTitle));
  assert.equal(steps().length, 1, 'nothing was started');
  await type(view, 'cm-start-email', 'me@proton.m');
  assert.equal(has(view, '.connect-notice'), false);
});

test('an answer that comes after the address has changed is dropped', async (t) => {
  let answer;
  const { view } = await open(t, { detect: () => new Promise(resolve => { answer = resolve; }) });
  await type(view, 'cm-start-email', 'me@slow.example');
  await goOn(view);
  assert.equal(lineOf(view), connect.start.lookingUp);
  await type(view, 'cm-start-email', 'me@gmail.com');
  await flush(async () => { answer(FOUND); });
  await pause(20);
  assert.equal(value(view, 'cm-start-email'), 'me@gmail.com', 'still on the first screen');
  await goOn(view);
  assert.equal(titleOf(view), titleFor('Gmail'));
});

test('a button opens its step, and brings the address when it can be one of theirs', async (t) => {
  for (const [typed, brought] of [['', ''], ['me@tile.example', 'me@tile.example'], ['me@yahoo.com', '']]) {
    const { view, steps, close } = await open(t);
    if (typed) await type(view, 'cm-start-email', typed);
    await click(q(view, '.connect-tile'));
    assert.deepEqual([titleOf(view), value(view, 'cm-email')], [titleFor('Gmail'), brought], typed);
    assert.equal(steps().at(-1).way, 'tile');
    await close();
  }
});

test('Outlook has nothing to type: what Microsoft asks for, and its button', async (t) => {
  const { view, steps } = await open(t);
  await type(view, 'cm-start-email', 'me@hotmail.com');
  await goOn(view);
  assert.equal(has(view, '[data-testid="cm-outlook-step"]'), true);
  assert.equal(has(view, '#cm-password'), false);
  assert.ok(button(view, connect.connectWithMicrosoft));
  assert.equal(steps().at(-1).provider, 'outlook');
});

test('the unfinished mailbox comes first, with why it stopped', async (t) => {
  rememberConnectResume(window.localStorage, ACCOUNT, { address: 'me@icloud.com', kind: 'icloud', reason: 'password' });
  const { view, steps } = await open(t);
  const box = q(view, '.connect-box').textContent;
  assert.ok(box.includes(connect.start.resumeTitle) && box.includes('me@icloud.com'));
  assert.ok(box.includes(say(connect.start.resumeAppPassword, { provider: 'iCloud Mail' })), box);
  await click(button(view, connect.start.continue, '.connect-box'));
  assert.deepEqual([titleOf(view), value(view, 'cm-email')], [titleFor('iCloud Mail'), 'me@icloud.com']);
  assert.equal(steps().at(-1).way, 'resume');
});

test('an unfinished one on an own domain: who runs it now decides, then who it was last time', async (t) => {
  const zoho = { imapHost: 'imappro.zoho.eu', imapPort: 993, imapSecurity: 'tls', smtpHost: 'smtppro.zoho.eu', smtpPort: 465, smtpSecurity: 'tls' };
  for (const [domain, answer, title, region] of [
    ['left-eu.example', { kind: 'zoho', label: 'Zoho Mail', source: 'mx', customDomain: true, settings: zoho }, 'Zoho Mail', 'eu'],
    ['left-moved.example', FOUND, 'IONOS', null],
    ['left-unknown.example', NOTHING, 'Zoho Mail', 'com'],
    ['left-down.example', null, 'Zoho Mail', 'com'],
  ]) {
    rememberConnectResume(window.localStorage, ACCOUNT, { address: `me@${domain}`, kind: 'zoho', reason: 'password' });
    const { view, close } = await open(t, { detect: () => answer });
    await click(button(view, connect.start.continue, '.connect-box'));
    await waitFor(() => q(view, '#cm-email'), { message: `the form for ${domain}` });
    assert.deepEqual([titleOf(view), value(view, 'cm-email'), value(view, 'cm-zoho-region')], [titleFor(title), `me@${domain}`, region]);
    await close();
  }
});

test('a pressed button that goes away, or waits, leaves focus in the dialog', async (t) => {
  let answer;
  const { view } = await open(t, { detect: () => new Promise(resolve => { answer = resolve; }), account: 'me@slow-focus.example' });
  const at = () => document.activeElement?.getAttribute('role') ?? document.activeElement?.id ?? '';
  const own = button(view, say(connect.start.useOwn, { address: 'me@slow-focus.example' }));
  own.focus();
  await click(own);
  assert.equal(at(), 'dialog', 'the link that is gone');
  await flush(async () => { answer({ kind: 'proton', label: 'Proton Mail', source: 'mx', settings: null, customDomain: true }); });
  assert.ok(q(view, '.connect-live').textContent.includes(connect.start.protonBody));
  assert.equal(at(), 'dialog');
  await type(view, 'cm-start-email', 'me@slow-focus-two.example');
  const go = button(view, connect.start.continue);
  go.focus();
  await click(go);
  assert.deepEqual([go.disabled, at()], [true, 'dialog'], 'the button that is switched off');
});

test('another account on the same computer sees nothing of it', async (t) => {
  rememberConnectResume(window.localStorage, 'somebody@else.example', { address: 'me@icloud.com', kind: 'icloud' });
  const { view } = await open(t);
  assert.equal(has(view, '.connect-box'), false);
  assert.equal(window.localStorage.getItem(CONNECT_RESUME_KEY), null);
});

test('a mailbox that got connected some other way is not unfinished', async (t) => {
  rememberConnectResume(window.localStorage, ACCOUNT, { address: 'post@firm.example', kind: 'imap' });
  const { view } = await open(t, { inboxes: [CONNECTED], inboxCount: 1 });
  assert.equal(view.container.textContent.includes(connect.start.resumeTitle), false);
  assert.equal(window.localStorage.getItem(CONNECT_RESUME_KEY), null);
});

test('another address on a connected domain: the name before the @, then the password', async (t) => {
  const { view, asked, steps } = await open(t, { inboxes: [CONNECTED], inboxCount: 1 });
  assert.equal(titleOf(view), connect.start.titleMore);
  assert.equal(q(view, '#cm-start-domain').textContent, '@firm.example');
  await goOn(view, 'cm-start-local');
  assert.equal(q(view, '#cm-start-same-hint').textContent, connect.errorEmailRequired);
  await type(view, 'cm-start-local', 'invoices');
  await goOn(view, 'cm-start-local');
  assert.deepEqual(['cm-email', 'cm-imap-host', 'cm-imap-port', 'cm-smtp-host', 'cm-smtp-port', 'cm-password'].map(id => value(view, id)),
    ['invoices@firm.example', 'mail.firm.example', '993', 'send.firm.example', '587', '']);
  assert.equal(q(view, '#cm-email-detected').textContent, say(connect.start.sameHint, { address: 'post@firm.example' }));
  assert.deepEqual(asked, []);
  assert.equal(steps().at(-1).way, 'same_domain');
});

test('a host where every mailbox has its own login name: said, and the field is in sight', async (t) => {
  const { view } = await open(t, { inboxes: [{ ...CONNECTED, username: 'firm1' }], inboxCount: 1 });
  const hint = say(connect.start.sameHintLogin, { address: 'post@firm.example' });
  assert.equal(q(view, '#cm-start-same-hint').textContent, hint);
  await type(view, 'cm-start-local', 'invoices');
  await goOn(view, 'cm-start-local');
  assert.equal(q(view, '#cm-email-detected').textContent, hint);
  assert.equal(value(view, 'cm-username'), '');
});

test('the whole address in that field is the whole address', async (t) => {
  const { view, steps } = await open(t, { inboxes: [CONNECTED], inboxCount: 1 });
  await type(view, 'cm-start-local', 'me@gmail.com');
  await goOn(view, 'cm-start-local');
  assert.deepEqual([titleOf(view), value(view, 'cm-email')], [titleFor('Gmail'), 'me@gmail.com']);
  assert.equal(steps().at(-1).way, 'address');
});

test('the account\'s own address is one click away, unless it is a Gmail one', async (t) => {
  const { view, steps, close } = await open(t, { detect: () => FOUND });
  await click(button(view, say(connect.start.useOwn, { address: ACCOUNT })));
  await waitFor(() => q(view, '#cm-imap-host'), { message: 'the form' });
  assert.equal(value(view, 'cm-email'), ACCOUNT);
  assert.equal(steps().at(-1).way, 'signup_address');
  await close();
  const gmail = await open(t, { account: 'ada@gmail.com' });
  assert.equal(gmail.view.container.textContent.includes('ada@gmail.com'), false);
});

test('Back keeps both screens as they were left; another address starts clean', async (t) => {
  const { view, steps } = await open(t);
  await type(view, 'cm-start-email', 'me@icloud.com');
  await goOn(view);
  await type(view, 'cm-password', 'abcd-efgh-ijkl-mnop');
  await click(button(view, connect.back));
  assert.equal(value(view, 'cm-start-email'), 'me@icloud.com');
  await goOn(view);
  assert.equal(value(view, 'cm-password'), 'abcd-efgh-ijkl-mnop');
  assert.equal(steps().length, 2, 'the same mailbox is not a second start');
  await click(button(view, connect.back));
  await type(view, 'cm-start-email', 'you@icloud.com');
  await goOn(view);
  assert.deepEqual([value(view, 'cm-email'), value(view, 'cm-password')], ['you@icloud.com', '']);
  assert.equal(steps().length, 3);
});

test('left half way: the address is kept in this browser, never the password', async (t) => {
  const first = await open(t, { reply: () => ({ status: 422, body: { error_code: 'auth_failed', auth_reason: 'app_password_required', phase: 'authentication' } }) });
  await type(first.view, 'cm-start-email', 'me@yahoo.com');
  await goOn(first.view);
  await type(first.view, 'cm-password', 'My-secret-1');
  await waitFor(() => window.localStorage.getItem(CONNECT_RESUME_KEY), { message: 'the record' });
  assert.equal(JSON.parse(window.localStorage.getItem(CONNECT_RESUME_KEY)).address, 'me@yahoo.com');
  await type(first.view, 'cm-password', 'abcdefghijklmnop');
  await click(button(first.view, connect.connectInbox));
  await waitFor(() => q(first.view, '.cm-fix'), { message: 'the refusal' });
  await first.close();
  const everything = JSON.stringify({ ...window.localStorage });
  assert.equal(/My-secret-1|abcdefghijklmnop/.test(everything), false, everything);
  resetConnectCheckMemoryForTests();

  const second = await open(t, { showNextStepAfterConnect: true });
  assert.ok(q(second.view, '.connect-box').textContent.includes(say(connect.start.resumeAppPassword, { provider: 'Yahoo Mail' })));
  await click(button(second.view, connect.start.continue, '.connect-box'));
  await type(second.view, 'cm-password', 'abcdefghijklmnop');
  await click(button(second.view, connect.connectInbox));
  await waitFor(() => titleOf(second.view) === connect.fix.done.title, { message: 'the last screen' });
  await pause(600);
  assert.equal(window.localStorage.getItem(CONNECT_RESUME_KEY), null, 'connected, so there is nothing left to finish');
});

test('asked for a different mailbox: not offered the one they just left', async (t) => {
  const { view } = await open(t, { preselect: { card: 'yahoo' } });
  await type(view, 'cm-email', 'me@yahoo.com');
  await pause(600);
  assert.ok(window.localStorage.getItem(CONNECT_RESUME_KEY));
  await click(q(view, '[data-testid="cm-yahoo-missing"] button'));
  await click(q(view, '.cm-yahoo-different'));
  assert.equal(value(view, 'cm-start-email'), '');
  assert.equal(has(view, '.connect-box'), false);
});

test('a provider with its own sign-in: that button first, and the cursor nowhere', async (t) => {
  hasMouse(true);
  for (const [address, signIn, allowed] of [['me@zoho.com', connect.connectWithZoho, 'zohoOauthAllowed'], ['me@fastmail.com', connect.connectWithFastmail, 'fastmailOauthAllowed']]) {
    for (const on of [true, false]) {
      const { view, close } = await open(t, { [allowed]: on });
      await type(view, 'cm-start-email', address);
      await goOn(view);
      assert.equal(button(view, signIn)?.className.includes('btn-primary') ?? null, on || null, `${address} ${on}`);
      assert.equal(button(view, connect.connectInbox).className.includes('btn-primary'), !on, `${address} ${on}`);
      assert.equal(document.activeElement?.id ?? '', on ? '' : 'cm-password', `${address} ${on}`);
      await close();
    }
  }
});

test('an address typed on step two can change the form, never the cursor', async (t) => {
  hasMouse(true);
  const { view } = await open(t);
  await click(q(view, '.connect-tile:nth-child(3)'));
  assert.equal(titleOf(view), titleFor('Yahoo Mail'));
  assert.equal(document.activeElement?.id, 'cm-email');
  await type(view, 'cm-email', 'me@aol.com');
  await pause(20);
  assert.deepEqual([titleOf(view), value(view, 'cm-imap-host'), document.activeElement?.id], [titleFor('AOL Mail'), 'imap.aol.com', 'cm-email']);
});

test('focus: the address first; on a phone no keyboard over what there is to read', async (t) => {
  for (const [mouse, expected] of [[true, 'cm-start-email'], [false, '']]) {
    hasMouse(mouse);
    const focused = () => document.activeElement?.id ?? '';
    const { view, close } = await open(t);
    assert.equal(focused(), expected, `mouse: ${mouse}`);
    await type(view, 'cm-start-email', 'me@icloud.com');
    await goOn(view);
    assert.equal(focused(), mouse ? 'cm-password' : '', `with an address, mouse: ${mouse}`);
    await click(button(view, connect.back));
    await type(view, 'cm-start-email', '');
    await click(q(view, '.connect-tile'));
    assert.equal(focused(), 'cm-email', `without one, mouse: ${mouse}`);
    await close();
  }
});

test('at the plan limit there is no first screen, and nothing is counted', async (t) => {
  const { view, steps } = await open(t, { atInboxLimit: true, maxInboxes: 1, inboxCount: 1, inboxes: [CONNECTED] });
  assert.equal(has(view, '#cm-start-email'), false);
  assert.deepEqual(steps(), []);
});
