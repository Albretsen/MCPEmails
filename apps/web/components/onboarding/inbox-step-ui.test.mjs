// ---------------------------------------------------------------------------
// The onboarding inbox step (WP-E, plan A3-A5): email-first detection, the
// provider checklist with tracked links, the trust panel and format warning,
// failure fallbacks with "Send this error to support" after the second
// failure, and the proof card.
//
// Run with: npm run test:onboarding-inbox-ui
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis.window;

const { default: OnboardingLocaleProvider } = await import('../i18n/OnboardingLocaleProvider.jsx');
const { InboxStep } = await import('./steps/InboxStep.jsx');
const { readConnectResume } = await import('../../src/lib/connect/resume.ts');

/** A fetch stub: `routes` maps a path prefix to (body, init) => { status, json }. Every call is recorded. */
function stubFetch(t, routes) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, body, method: init.method ?? 'GET' });
    const key = Object.keys(routes).find((prefix) => path.startsWith(prefix));
    const answer = key ? await routes[key](body, path) : { status: 204, json: null };
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      json: async () => answer.json,
    };
  };
  window.fetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; window.fetch = original; });
  return calls;
}

async function render(t, props = {}) {
  const view = await mount(createElement(OnboardingLocaleProvider, null, createElement(InboxStep, {
    step: 'inbox',
    status: { inboxes: { count: 0, sinceReset: 0, items: [] } },
    refreshStatus: async () => null,
    clientLabel: 'Claude',
    provider: null,
    userEmail: 'owner@example.org',
    goNext: () => {},
    ...props,
  })));
  t.after(() => view.unmount());
  return view;
}

async function typeInto(el, value) {
  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

/** Moves the clock on: the second click of a double click is not a second Connect. */
function clock(t) {
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  t.after(() => { Date.now = real; });
  return { later: () => { ahead += 1000; } };
}

const q = (view, sel) => view.container.querySelector(sel);
const text = (view) => view.container.textContent;

test('the signup address is a chip, never a prefill', async (t) => {
  stubFetch(t, {});
  const view = await render(t);
  assert.equal(q(view, '[data-testid="onb-email"]').value, '');
  const chip = q(view, '[data-testid="onb-use-signup"]');
  assert.ok(chip.textContent.includes('owner@example.org'));
  await flush(() => chip.click());
  assert.equal(q(view, '[data-testid="onb-email"]').value, 'owner@example.org');
});

test('left half way: the dashboard can offer the same mailbox, in the same workspace', async (t) => {
  stubFetch(t, {});
  window.localStorage.clear();
  const view = await render(t, { status: { workspaceId: 'ws-1', inboxes: { count: 0, sinceReset: 0, items: [] } } });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@icloud.com');
  const left = (workspace) => readConnectResume(window.localStorage, { account: 'owner@example.org', workspace })?.address ?? null;
  await waitFor(() => left('ws-1'), { message: 'the record' });
  assert.deepEqual([left('ws-1'), left('ws-2')], ['me@icloud.com', null]);
});

test('a Gmail address shows the 2-Step checklist up front, and link clicks are recorded', async (t) => {
  const calls = stubFetch(t, {});
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@gmail.com');
  await waitFor(() => q(view, '.onb-provider[data-kind="gmail"]'), { message: 'gmail panel' });
  assert.ok(text(view).includes('Turn on 2-Step Verification.'));
  assert.ok(q(view, '[data-testid="onb-gmail-missing"]').textContent.includes('No App passwords page?'));
  const twoStep = q(view, 'a[data-link="two_step"]');
  assert.ok(twoStep.getAttribute('href').includes('authuser=me%40gmail.com'));
  await flush(() => twoStep.click());
  const beacon = calls.find((c) => c.path === '/api/analytics/activation-event');
  assert.deepEqual(beacon?.body, { stage: 'app_password_link_clicked', provider: 'gmail', link: 'two_step' });
  // The trust panel sits at the password field: no SOC 2, no badges.
  const trust = q(view, '[data-testid="onb-trust"]').textContent;
  assert.ok(trust.includes('Stockholm'));
  assert.equal(/SOC/.test(trust), false);
});

test('Fastmail asks for an app password even without two-factor authentication', async (t) => {
  stubFetch(t, {});
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@fastmail.com');
  await waitFor(() => q(view, '.onb-provider[data-kind="fastmail"]'), { message: 'Fastmail panel' });
  assert.match(text(view), /use a Fastmail app password with Mail, Contacts & Calendars access/);
  assert.doesNotMatch(text(view), /password of the mailbox itself/);
  assert.ok(q(view, 'a[data-link="app_passwords"]'));
});

test('a normal password is held back once, with the fix, and Connect again sends it', async (t) => {
  const calls = stubFetch(t, {
    '/api/inboxes/app-password': () => ({ status: 422, json: { error_code: 'auth_failed', auth_reason: 'account_password_used', phase: 'authentication' } }),
  });
  const { later } = clock(t);
  const sent = () => calls.filter((c) => c.path === '/api/inboxes/app-password').length;
  const failure = () => q(view, '[data-testid="onb-failure"]');
  const connect = () => flush(() => q(view, '[data-testid="onb-connect"]').click());
  const view = await render(t, { userEmail: 'owner@gmail.com' });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@gmail.com');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field' });
  await typeInto(q(view, '[data-testid="onb-password"]'), 'Sommer2024!');
  assert.ok(q(view, '[data-testid="onb-format-warning"]').textContent.includes('normal password'));
  assert.equal(q(view, '[data-testid="onb-connect"]').disabled, false);

  await connect();
  assert.equal(sent(), 0, 'nothing goes to the mail provider');
  assert.equal(failure().getAttribute('data-held'), 'true');
  assert.equal(failure().getAttribute('data-message'), 'reason.account_password_used');
  assert.ok(failure().querySelector('a[href*="myaccount.google.com/apppasswords"]'), 'the page where one is made');
  assert.ok(failure().textContent.includes('press Connect again'));
  assert.equal(q(view, '[data-testid="onb-format-warning"]') === null, true, 'said once, not twice');
  assert.equal(q(view, '[data-testid="onb-password"]').value, 'Sommer2024!', 'still there to send');

  // Another normal password is held back too; an app password has nothing to say.
  await typeInto(q(view, '[data-testid="onb-password"]'), 'Sommer2025!');
  assert.equal(failure() === null, true, 'typing clears the old message');
  await connect();
  assert.equal(sent(), 0);
  await typeInto(q(view, '[data-testid="onb-password"]'), 'abcd efgh ijkl mnop');
  assert.equal(q(view, '[data-testid="onb-format-warning"]') === null, true);

  // A double click is one Connect, and so is an Enter key held down.
  await typeInto(q(view, '[data-testid="onb-password"]'), 'Sommer2026!');
  await connect();
  await connect();
  assert.equal(sent(), 0);
  assert.equal(failure().getAttribute('data-held'), 'true');

  // The message slides in under the pointer: that second click opens nothing.
  let click;
  const keep = (e) => { click = e; };
  window.addEventListener('click', keep, true);
  t.after(() => window.removeEventListener('click', keep, true));
  const link = failure().querySelector('a[href*="myaccount.google.com/apppasswords"]');
  await flush(() => link.click());
  assert.equal(click.defaultPrevented, true);
  await flush(() => q(view, '[data-testid="onb-different"]').click());
  assert.equal(failure() === null, false, 'nor starts over with another inbox');
  later();
  await flush(() => link.click());
  assert.equal(click.defaultPrevented, false);

  // Another address starts over, with the same password too.
  await flush(() => q(view, '[data-testid="onb-use-signup"]').click());
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field for the other address' });
  await typeInto(q(view, '[data-testid="onb-password"]'), 'Sommer2026!');
  later();
  await connect();
  assert.equal(sent(), 0);

  // The same one twice is the person saying they are sure.
  later();
  await connect();
  await waitFor(() => sent() === 1, { message: 'second Connect sends it' });
  await waitFor(() => failure() && !failure().getAttribute('data-held'), { message: "the provider's own refusal" });
});

test('an app password goes straight through', async (t) => {
  const calls = stubFetch(t, { '/api/inboxes/app-password': () => ({ status: 422, json: { error_code: 'auth_failed', auth_reason: 'app_password_required', phase: 'authentication' } }) });
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@gmail.com');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field' });
  await typeInto(q(view, '[data-testid="onb-password"]'), 'abcd efgh ijkl mnop');
  await flush(() => q(view, '[data-testid="onb-connect"]').click());
  await waitFor(() => calls.some((c) => c.path === '/api/inboxes/app-password'), { message: 'sent on the first Connect' });
});

test('a slip of a common domain gets a one-tap correction', async (t) => {
  stubFetch(t, { '/api/onboarding/detect': () => ({ status: 200, json: { detection: { kind: 'imap', label: null, source: 'none', settings: null, customDomain: true } } }) });
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@gmail.con');
  assert.equal(q(view, '[data-testid="onb-use-suggestion"]') === null, true, 'not while still typing');
  await waitFor(() => q(view, '[data-testid="onb-use-suggestion"]'), { message: 'suggestion', timeout: 3000 });
  const chip = q(view, '[data-testid="onb-use-suggestion"]');
  assert.equal(chip.textContent, 'Did you mean me@gmail.com?');
  assert.equal(q(view, '[data-testid="onb-use-signup"]') === null, true, 'one suggestion at a time');
  await flush(() => chip.click());
  assert.equal(q(view, '[data-testid="onb-email"]').value, 'me@gmail.com');
  await waitFor(() => q(view, '.onb-provider[data-kind="gmail"]'), { message: 'Gmail panel' });
  assert.equal(q(view, '[data-testid="onb-use-suggestion"]') === null, true);
});

test('Naver links to its IMAP instructions before and after a refused login', async (t) => {
  const settings = { ...FOUND.settings, imapHost: 'imap.naver.com', smtpHost: 'smtp.naver.com' };
  stubFetch(t, {
    '/api/onboarding/detect': () => ({ status: 200, json: { detection: { ...FOUND, settings } } }),
    '/api/inboxes/imap': () => ({ status: 422, json: { error_code: 'auth_failed', auth_reason: 'app_password_required', phase: 'authentication' } }),
  });
  const view = await render(t);
  const help = 'a[href="https://help.naver.com/service/30029/contents/21344"]';
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@naver.com');
  await waitFor(() => q(view, '.onb-provider ' + help), { message: 'Naver setup guide' });
  await typeInto(q(view, '[data-testid="onb-password"]'), 'exampleapppassword');
  await flush(() => q(view, '[data-testid="onb-connect"]').click());
  await waitFor(() => q(view, '.onb-failure ' + help), { message: 'Naver recovery guide' });
  assert.match(q(view, '.onb-failure').textContent, /enable IMAP\/SMTP.*two-step verification.*app password/);
});

test('NAVER links each setup step to its official help article', async (t) => {
  stubFetch(t, {});
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@naver.com');
  await waitFor(() => q(view, '.onb-provider[data-kind="imap"]'), { message: 'NAVER panel' });
  for (const [id, article] of [['account_security', '19238'], ['imap_setting', '21344'], ['app_passwords', '8584']]) {
    const link = q(view, `.onb-provider a[data-link="${id}"]`);
    assert.equal(link.hostname, 'help.naver.com');
    assert.ok(link.pathname.endsWith('/' + article));
    assert.equal(link.target, '_blank');
  }
});

test("a provider that refuses the mailbox password shows its own steps, not the general advice", async (t) => {
  stubFetch(t, { '/api/inboxes/imap': () => ({ status: 422, json: { error_code: 'auth_failed', auth_reason: 'password_rejected', phase: 'authentication' } }) });
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@mail.ru');
  await waitFor(() => q(view, '.onb-provider[data-kind="imap"]'), { message: 'panel' });
  assert.match(text(view), /Your normal Mail\.ru password will not work/);
  assert.doesNotMatch(text(view), /password of the mailbox itself/);
  assert.ok(q(view, '.onb-provider a[data-link="app_passwords"]'));
  assert.equal(q(view, 'label[for="onb-mailbox-secret"]').textContent, 'App password');
  await typeInto(q(view, '[data-testid="onb-password"]'), 'Sommer2024!');
  await flush(() => q(view, '[data-testid="onb-connect"]').click());
  await waitFor(() => q(view, '[data-testid="onb-failure"]'), { message: 'refusal' });
  assert.ok(q(view, '[data-testid="onb-failure"]').textContent.includes('Mail.ru needs an app password here'));
});

test("the field is named after what the steps have them paste", async (t) => {
  stubFetch(t, {});
  const view = await render(t);
  const label = () => q(view, 'label[for="onb-mailbox-secret"]')?.textContent;
  for (const [address, name] of [['me@qq.com', 'Authorization code'], ['me@att.net', 'App password'], ['me@virginmedia.com', 'App password'], ['me@seznam.cz', 'Password']]) {
    await typeInto(q(view, '[data-testid="onb-email"]'), address);
    await waitFor(() => label() === name, { message: `${address}: ${name}` });
  }
});

test('the password fields do not read as a sign-in form for this site', async (t) => {
  stubFetch(t, {});
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@icloud.com');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field' });
  for (const el of [q(view, '[data-testid="onb-email"]'), q(view, '[data-testid="onb-password"]')]) {
    assert.equal(el.getAttribute('autocomplete'), 'off');
    assert.equal(/^(email|password|username)$/.test(el.getAttribute('name')), false);
  }
});

test('an unknown domain asks the server; nothing found shows the provider list', async (t) => {
  const calls = stubFetch(t, {
    '/api/onboarding/detect': () => ({ status: 200, json: { detection: { kind: 'imap', label: null, source: 'none', settings: null, customDomain: true } } }),
  });
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@small-shop.org');
  await waitFor(() => q(view, '[data-testid="onb-chooser"]'), { message: 'chooser' });
  assert.ok(calls.some((c) => c.path === '/api/onboarding/detect?domain=small-shop.org'));
  assert.ok(q(view, '[data-testid="onb-manual-servers"]'), 'manual servers for an unknown IMAP host');
  await flush(() => q(view, '[data-testid="onb-chooser"] [data-kind="microsoft365"]').click());
  assert.ok(q(view, '[data-testid="onb-admin-note"]'), 'Microsoft 365 shows admin approval up front');
  assert.ok(q(view, '[data-testid="onb-microsoft-connect"]'));
  assert.equal(q(view, '[data-testid="onb-password"]'), null, 'no password for Microsoft');
});

/** What the server finder answers for a domain whose provider nobody knows. */
const FOUND = {
  kind: 'imap', label: null, source: 'probe', customDomain: true,
  settings: {
    provider: 'autodetected', label: '', imapHost: 'mail.small-shop.org', imapPort: 993, imapSecurity: 'tls',
    smtpHost: 'mail.small-shop.org', smtpPort: 587, smtpSecurity: 'starttls', requiresAppPassword: false, appPasswordHelpUrl: null,
  },
};

test('mail that goes out through another found server: both are named before a password is typed', async (t) => {
  const settings = { ...FOUND.settings, smtpHost: 'smtp.small-shop.org' };
  stubFetch(t, { '/api/onboarding/detect': () => ({ status: 200, json: { detection: { ...FOUND, settings } } }) });
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@two-servers.org');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field' });
  assert.equal(text(view).includes('Servers: mail.small-shop.org, smtp.small-shop.org'), true);
});

test('a found server is named, used as it is, and changed under Change > Other (IMAP)', async (t) => {
  const calls = stubFetch(t, {
    '/api/onboarding/detect': () => ({ status: 200, json: { detection: FOUND } }),
    '/api/inboxes/imap': () => ({ status: 422, json: { error_code: 'auth_failed', phase: 'authentication' } }),
  });
  const view = await render(t);
  const sent = () => calls.filter((c) => c.path === '/api/inboxes/imap').map((c) => c.body);
  const connect = async () => {
    await typeInto(q(view, '[data-testid="onb-password"]'), 'mailbox-secret');
    await flush(() => q(view, '[data-testid="onb-connect"]').click());
    await waitFor(() => q(view, '[data-testid="onb-failure"]'), { message: 'refused' });
  };
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@found-server.org');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field' });
  const row = () => q(view, '[data-testid="onb-detected"]').textContent;
  assert.match(row(), /^mail\.small-shop\.org/);
  assert.equal(q(view, '[data-testid="onb-manual-servers"]') === null, true, 'nothing to fill in');
  assert.equal(text(view).split('mail.small-shop.org').length - 1, 1, 'named once');
  await connect();
  assert.deepEqual([sent()[0].imapHost, sent()[0].smtpHost, sent()[0].smtpPort, sent()[0].smtpSecurity], ['mail.small-shop.org', 'mail.small-shop.org', 587, 'starttls']);

  await flush(() => q(view, '[data-testid="onb-detected"] button').click());
  await flush(() => q(view, '[data-testid="onb-chooser"] [data-kind="imap"]').click());
  const imap = () => q(view, '#onb-imap-host');
  assert.equal(imap().value, 'mail.small-shop.org', 'open, with what we found');
  assert.equal(q(view, '#onb-smtp-port').value, '587');
  await typeInto(imap(), '');
  assert.equal(imap().value, '', 'an emptied field stays empty');
  await typeInto(q(view, '[data-testid="onb-password"]'), 'mailbox-secret');
  assert.equal(q(view, '[data-testid="onb-connect"]').disabled, true);
  await typeInto(imap(), 'S12.Host-Example.net');
  await connect();
  assert.deepEqual([sent()[1].imapHost, sent()[1].imapPort, sent()[1].smtpHost, sent()[1].smtpSecurity], ['s12.host-example.net', 993, 'mail.small-shop.org', 'starttls']);

  // Another address starts from what is found for it.
  await typeInto(q(view, '[data-testid="onb-email"]'), 'you@found-server.org');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field' });
  assert.match(row(), /^mail\.small-shop\.org/);
});

test('?provider= preselects a panel before an address is typed', async (t) => {
  stubFetch(t, {});
  const view = await render(t, { provider: 'yahoo' });
  assert.ok(q(view, '.onb-provider[data-kind="yahoo"]'));
});

test('Yahoo and AOL ask whether the option is there before showing a password field', async (t) => {
  for (const [kind, address] of [['yahoo', 'me@yahoo.com'], ['aol', 'me@aol.com']]) {
    const calls = stubFetch(t, { '/api/onboarding/yahoo-notify': () => ({ status: 200, json: { ok: true } }) });
    const view = await render(t);
    await typeInto(q(view, '[data-testid="onb-email"]'), address);
    await waitFor(() => q(view, '[data-testid="onb-yahoo-ask"]'), { message: `${kind} question` });
    assert.equal(q(view, '[data-testid="onb-password"]'), null, 'no password field before an answer');
    assert.equal(q(view, '[data-testid="onb-connect"]'), null);

    await flush(() => q(view, '[data-testid="onb-yahoo-no"]').click());
    assert.ok(q(view, '[data-testid="onb-yahoo-missing"]'));
    assert.equal(q(view, '[data-testid="onb-password"]'), null, 'nothing to paste without the option');
    await flush(() => q(view, '[data-testid="onb-yahoo-notify"]').click());
    await waitFor(() => !q(view, '[data-testid="onb-yahoo-notify"]'), { message: 'saved' });
    assert.deepEqual(calls.find((c) => c.path === '/api/onboarding/yahoo-notify').body, { provider: kind }, 'the mailbox address is not sent');

    await flush(() => q(view, '[data-testid="onb-yahoo-found"]').click());
    assert.ok(q(view, '[data-testid="onb-password"]'), 'found it: the form is back');
    assert.equal(q(view, '[data-testid="onb-email"]').value, address);
    await view.unmount();
  }
});

test('Yahoo: a failed notify request says so and can be retried', async (t) => {
  let status = 500;
  stubFetch(t, { '/api/onboarding/yahoo-notify': () => ({ status, json: {} }) });
  const view = await render(t, { provider: 'yahoo' });
  await flush(() => q(view, '[data-testid="onb-yahoo-no"]').click());
  const before = q(view, '[data-testid="onb-yahoo-notify-status"]').textContent;
  await flush(() => q(view, '[data-testid="onb-yahoo-notify"]').click());
  await waitFor(() => q(view, '[data-testid="onb-yahoo-missing"] [role="alert"]'), { message: 'error shown' });
  assert.equal(q(view, '[data-testid="onb-yahoo-notify-status"]').textContent, before, 'no confirmation');
  status = 200;
  await flush(() => q(view, '[data-testid="onb-yahoo-notify"]').click());
  await waitFor(() => !q(view, '[data-testid="onb-yahoo-notify"]'), { message: 'saved on retry' });
  assert.equal(q(view, '[data-testid="onb-yahoo-missing"] [role="alert"]'), null);
});

test('Yahoo: another address, or another inbox, asks again', async (t) => {
  stubFetch(t, {});
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'a@yahoo.com');
  await waitFor(() => q(view, '[data-testid="onb-yahoo-no"]'));
  await flush(() => q(view, '[data-testid="onb-yahoo-no"]').click());
  await typeInto(q(view, '[data-testid="onb-email"]'), 'b@yahoo.com');
  await waitFor(() => q(view, '[data-testid="onb-yahoo-ask"]'), { message: 'asked again' });
  await flush(() => q(view, '[data-testid="onb-yahoo-no"]').click());
  await flush(() => q(view, '[data-testid="onb-yahoo-different"]').click());
  assert.equal(q(view, '[data-testid="onb-email"]').value, '');
  assert.equal(q(view, '[data-testid="onb-yahoo-missing"]'), null);
});

test('failures keep the address, show the fix, and offer a support email after the second', async (t) => {
  const calls = stubFetch(t, {
    '/api/inboxes/app-password': () => ({ status: 422, json: { error_code: 'auth_failed', auth_reason: 'account_password_used', phase: 'authentication' } }),
  });
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@gmail.com');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field' });
  // Twice: the first Connect holds a normal password back.
  const { later } = clock(t);
  const connectTwice = async () => {
    await flush(() => q(view, '[data-testid="onb-connect"]').click());
    later();
    await flush(() => q(view, '[data-testid="onb-connect"]').click());
  };
  const failed = () => q(view, '[data-testid="onb-failure"]:not([data-held])');
  await typeInto(q(view, '[data-testid="onb-password"]'), 'Sommer2024!');
  await connectTwice();
  await waitFor(failed, { message: 'first failure' });

  const sent = calls.find((c) => c.path === '/api/inboxes/app-password');
  assert.deepEqual(sent.body, { service: 'gmail', email: 'me@gmail.com', appPassword: 'Sommer2024!' });
  assert.equal(q(view, '[data-testid="onb-email"]').value, 'me@gmail.com', 'address kept');
  assert.equal(q(view, '[data-testid="onb-password"]').value, '', 'password cleared for the new one');
  assert.equal(q(view, '[data-testid="onb-failure"]').getAttribute('data-message'), 'reason.account_password_used');
  assert.ok(q(view, '[data-testid="onb-different"]'));
  assert.equal(q(view, '[data-testid="onb-support"]'), null, 'no support offer after one failure');

  await typeInto(q(view, '[data-testid="onb-password"]'), 'Sommer2025!');
  await connectTwice();
  await waitFor(() => q(view, '[data-testid="onb-support"]'), { message: 'support offer' });
  const mail = q(view, '[data-testid="onb-support-send"]').getAttribute('href');
  assert.ok(mail.startsWith('mailto:support@mcpemails.com?subject='), mail);
  const body = decodeURIComponent(mail.slice(mail.indexOf('&body=') + 6));
  assert.ok(body.includes('Error code: auth_failed') && body.includes('Auth reason: account_password_used') && body.includes('Failed attempts: 2'), body);
  assert.equal(mail.includes('Sommer'), false, 'never the password');
});

test('success ticks the checks and ends on the proof card', async (t) => {
  let next = 0;
  stubFetch(t, {
    '/api/inboxes/app-password': () => ({ status: 200, json: { success: true } }),
    '/api/onboarding/inbox-proof': () => ({ status: 200, json: { available: true, count: 1284, subjects: ['Invoice 42', '', 'Lunch?'] } }),
  });
  const view = await render(t, {
    refreshStatus: async () => ({ inboxes: { count: 1, sinceReset: 1, items: [{ id: '00000000-0000-0000-0000-000000000001', address: 'me@icloud.com' }] } }),
    goNext: () => { next += 1; },
  });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@icloud.com');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field' });
  await typeInto(q(view, '[data-testid="onb-password"]'), 'abcd-efgh-ijkl-mnop');
  await flush(() => q(view, '[data-testid="onb-connect"]').click());
  await waitFor(() => q(view, '[data-testid="onb-proof-card"]'), { message: 'proof card', timeout: 6000 });
  assert.ok(q(view, '[data-testid="onb-proof-count"]').textContent.includes('1,284'));
  const subjects = [...view.container.querySelectorAll('.onb-proof-subjects li')].map((li) => li.textContent);
  assert.deepEqual(subjects, ['Invoice 42', '(no subject)', 'Lunch?']);
  await flush(() => q(view, '[data-testid="onb-proof-continue"]').click());
  assert.equal(next, 1);
});

test('after a reset: "Use" is remembered, and "Connect another" has a way back (WP-Z m2, m3)', async (t) => {
  const calls = stubFetch(t, { '/api/onboarding': () => ({ status: 200, json: { ok: true } }) });
  let next = 0;
  const status = { inboxes: { count: 1, sinceReset: 0, items: [{ id: 'i1', address: 'old@example.org', provider: 'imap', status: 'active', createdAt: '2026-10-20T10:00:00Z' }] } };
  const view = await render(t, { status, goNext: () => { next += 1; } });
  assert.ok(q(view, '[data-testid="onb-reuse-inbox"]'));
  await flush(() => q(view, '[data-testid="onb-connect-another"]').click());
  assert.ok(q(view, '[data-testid="onb-inbox-connect"]'));
  const back = q(view, '[data-testid="onb-inbox-back"]');
  assert.equal(back.textContent, 'Back');
  await flush(() => back.click());
  await flush(() => q(view, '[data-testid="onb-reuse"]').click());
  assert.equal(next, 1);
  assert.equal(calls.some((c) => c.path === '/api/onboarding' && c.body?.action === 'inbox_reused'), true);
});

test('a first inbox has no Back link; a second one goes back to It works', async (t) => {
  stubFetch(t, {});
  const first = await render(t);
  assert.equal(q(first, '[data-testid="onb-inbox-back"]') === null, true);
  let went = '';
  const second = await render(t, { secondInbox: true, goTo: (id) => { went = id; } });
  await flush(() => q(second, '[data-testid="onb-inbox-back"]').click());
  assert.equal(went, 'it_works');
});

test('onProof fires once the inbox connects (a chat link skips straight to "Go back")', async (t) => {
  let proofs = 0;
  stubFetch(t, {
    '/api/inboxes/app-password': () => ({ status: 200, json: { success: true } }),
    '/api/onboarding/inbox-proof': () => ({ status: 200, json: { available: true, count: 3, subjects: ['Hi'] } }),
  });
  const view = await render(t, {
    refreshStatus: async () => ({ inboxes: { count: 1, sinceReset: 1, items: [{ id: '00000000-0000-0000-0000-000000000001', address: 'me@icloud.com' }] } }),
    onProof: () => { proofs += 1; },
  });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@icloud.com');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'password field' });
  await typeInto(q(view, '[data-testid="onb-password"]'), 'abcd-efgh-ijkl-mnop');
  assert.equal(proofs, 0);
  await flush(() => q(view, '[data-testid="onb-connect"]').click());
  await waitFor(() => proofs === 1, { message: 'onProof', timeout: 6000 });
  assert.equal(proofs, 1);
});

const { MobileSetup } = await import('../../app/onboarding/mobile/[task]/MobileSetup.jsx');
async function mobileSetup(t, props) {
  const view = await mount(createElement(OnboardingLocaleProvider, null, createElement(MobileSetup, { scheme: 'mcpemails-dev', server: 'https://staging.mcpemails.com/api/mcp', ...props })));
  t.after(() => view.unmount());
  return view;
}

test('the paired inbox page opens the web form directly and Safari has a single exit instruction', async t => {
  const calls = stubFetch(t, {
    '/api/onboarding/detect': () => ({ status: 200, json: { detection: {
      kind: 'imap', label: null, source: 'none', settings: null, customDomain: true,
    } } }),
  });
  const view = await mobileSetup(t, { task: 'inbox', safari: true });
  assert.ok(text(view).includes('Close this window to return to MCPEmails.'));
  assert.notEqual(document.activeElement, q(view, '[data-testid="onb-email"]'));
  assert.equal(q(view, 'a[href^="mcpemails-dev:"]'), null);
  assert.equal(q(view, '[data-testid="onb-use-signup"]'), null);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'demo@example.invalid');
  await waitFor(() => q(view, '[data-testid="onb-manual-servers"]'));
  assert.ok(calls.some(call => call.path === '/api/onboarding/detect?domain=example.invalid'));
  assert.equal(calls.some(call => call.path.startsWith('/api/inboxes')), false);
});

test('the paired assistant page leaves both new and existing Claude setup under user control', async t => {
  const calls = stubFetch(t, {});
  const scroll = window.scrollTo;
  window.scrollTo = () => {};
  t.after(() => { window.scrollTo = scroll; });
  const view = await mobileSetup(t, { task: 'assistant' });
  assert.equal(q(view, 'a[href*="claude.ai"]'), null);
  await flush(() => q(view, '[data-testid="choose-claude"]').click());
  const install = q(view, '[data-testid="add-claude"]');
  const add = new URL(install.href);
  assert.equal(add.origin + add.pathname, 'https://claude.ai/customize/connectors');
  assert.equal(add.hash, '#no_universal_links');
  assert.deepEqual([...add.searchParams], [
    ['modal', 'add-custom-connector'],
    ['connectorName', 'MCPEmails'],
    ['connectorUrl', 'https://staging.mcpemails.com/api/mcp'],
  ]);
  assert.equal(q(view, '.setup-manual .onb-copy-value').textContent, 'https://staging.mcpemails.com/api/mcp');
  assert.equal(install.target, '');
  assert.equal(q(view, '[data-testid="existing-claude"]').href, 'https://claude.ai/customize/connectors');
  assert.equal(q(view, '.setup-manual').open, false);
  await flush(() => q(view, '.setup-back').click());
  await flush(() => q(view, '[data-testid="choose-codex"]').click());
  assert.match(text(view), /codex mcp add .*https:\/\/staging\.mcpemails\.com\/api\/mcp/);
  assert.deepEqual(calls, []);
});

test('production assistant setup uses only the production MCP server', async t => {
  const scroll = window.scrollTo;
  window.scrollTo = () => {};
  t.after(() => { window.scrollTo = scroll; });
  const server = 'https://mcpemails.com/api/mcp';
  const view = await mobileSetup(t, { task: 'assistant', server, scheme: 'mcpemails' });
  await flush(() => q(view, '[data-testid="choose-claude"]').click());
  assert.equal(new URL(q(view, '[data-testid="add-claude"]').href).searchParams.get('connectorUrl'), server);
  assert.doesNotMatch(text(view), /staging\.mcpemails/);
  await flush(() => q(view, '.setup-back').click());
  await flush(() => q(view, '[data-testid="choose-codex"]').click());
  assert.equal(q(view, '.onb-copy-value').textContent, 'codex mcp add mcpemails --url ' + server);
});

test('paired Safari shows a return hint beside the action only after choosing an assistant', async t => {
  const scroll = window.scrollTo;
  window.scrollTo = () => {};
  t.after(() => { window.scrollTo = scroll; });
  const view = await mobileSetup(t, { task: 'assistant', safari: true });
  assert.equal(q(view, '.setup-hint'), null);
  await flush(() => q(view, '[data-testid="choose-claude"]').click());
  const hint = q(view, '[data-testid="add-claude"] + .setup-hint');
  assert.match(hint.textContent, /return to MCPEmails and check the connection/);
  assert.equal(hint.nextElementSibling, q(view, '.setup-existing'));
  assert.equal(q(view, 'a[href^="mcpemails-dev:"]'), null);
  for (const id of ['add-claude', 'existing-claude']) {
    const link = q(view, '[data-testid="' + id + '"]');
    assert.equal(link.target, '');
    assert.equal(link.hash, '#no_universal_links');
  }
  await flush(() => q(view, '.setup-back').click());
  await flush(() => q(view, '[data-testid="choose-codex"]').click());
  assert.match(text(view), /Close this window to return to MCPEmails/);
  assert.doesNotMatch(text(view), /closes automatically/);
  await flush(() => q(view, '.setup-back').click());
  await flush(() => q(view, '[data-testid="choose-chatgpt"]').click());
  assert.match(q(view, '.btn-primary + .setup-hint').textContent, /return to MCPEmails and check the connection/);
});

test('phone ChatGPT distinguishes installed staging plugin, desktop creation and production listing', async t => {
  const view = await mobileSetup(t, { task:'assistant', initialClient:'chatgpt_existing', safari:true });
  assert.match(text(view), /MCPEmails STAGING/);
  assert.match(text(view), /Change connection.*Choose Connect if prompted/);
  assert.match(text(view), /This account is already connected.*Choose Cancel/);
  assert.match(text(view), /existing MCPEmails connection.*Return only the number.*Do not read any messages/);
  assert.match(text(view), /first switch accounts in the MCPEmails app and restart setup/);
  assert.doesNotMatch(text(view), /Choose another account/);
  assert.doesNotMatch(text(view), /Add custom MCP server/);
  assert.equal(q(view,'.btn-primary').href, 'https://chatgpt.com/plugins');
  await flush(() => q(view,'.assistant-choices button').click());
  assert.equal(q(view, '[data-testid="chatgpt-linked"]'), null);
  assert.match(text(view), /may open the ChatGPT app/);
  assert.match(text(view), /Add custom MCP server.*MCPEmails STAGING/);
  assert.match(text(view), /on a computer/);
  assert.ok(text(view).indexOf('https://staging.mcpemails.com/api/mcp') < text(view).indexOf('Open ChatGPT Plugins'));
  assert.doesNotMatch(text(view), /closes automatically/);
  const prod = await mobileSetup(t, { task:'assistant', initialClient:'chatgpt', server:'https://mcpemails.com/api/mcp', scheme:'mcpemails' });
  assert.match(text(prod), /Any Mailbox/);
  assert.match(q(prod,'.btn-primary').href, /^https:\/\/chatgpt.com\/plugins\/plugin_/);
  assert.doesNotMatch(text(prod), /STAGING|staging\.mcpemails|custom plugin/);
});

test('localized duplicate guidance keeps the recovery actions and a non-sensitive prompt', async () => {
  const { assistantCopy } = await import('../../app/onboarding/mobile/[task]/assistant-copy.mjs');
  const prompts = new Set();
  for (const locale of ['en', 'nb', 'es', 'fr', 'de']) {
    const copy = assistantCopy(locale);
    assert.match(copy.switch, /Change connection.*Connect/);
    assert.match(copy.cancel, /Cancel.*ChatGPT/);
    assert.ok(copy.linked.length);
    assert.match(copy.change, /MCPEmails/);
    assert.match(copy.count, /MCPEmails/);
    assert.doesNotMatch(copy.count, /@|https:|Bearer/);
    prompts.add(copy.count);
  }
  assert.equal(prompts.size, 5);
});

test('all mobile assistant guides render from the picker with isolated links and no remote actions', async t => {
  const calls = stubFetch(t, {});
  const scroll = window.scrollTo;
  window.scrollTo = () => {};
  t.after(() => { window.scrollTo = scroll; });
  const view = await mobileSetup(t, { task:'assistant', initialClient:'constructor', safari:true });
  const ids = Array.from(view.container.querySelectorAll('[data-testid^="choose-"]'), item => item.dataset.testid);
  assert.equal(ids.length,34);
  for (const id of ids) {
    await flush(() => q(view, '[data-testid="' + id + '"]').click());
    assert.match(q(view,'h1').textContent,/^Connect /);
    assert.doesNotMatch(text(view), /https:\/\/mcpemails.com\/api\/mcp/);
    const expected = {
      'choose-muse': /custom MCPEmails connector.*If supported.*Do not read mail/,
      'choose-windsurf': /Devin Local 3\.6.*mcp_config.json/,
      'choose-chatgpt': /on a computer/,
      'choose-claude': /duplicate URL/,
      'choose-cursor': /cursor.com\/install-mcp/,
      'choose-vscode': /insiders.vscode.dev\/redirect/,
      'choose-gemini': /Gemini opens its form/,
      'choose-gemini_cli': /mcp auth mcpemails/,
      'choose-grok': /New Connector/,
      'choose-workbuddy': /Paste the message.*mcpServers/s,
      'choose-openclaw': /openclaw mcp add mcpemails --url \S+ --transport streamable-http --auth oauth\nopenclaw mcp login mcpemails/,
      'choose-hermes': /hermes mcp add mcpemails --url \S+ --auth oauth/,
      'choose-github_copilot': /type HTTP/,
      'choose-codex': /codex mcp login mcpemails/,
      'choose-claude_code': /claude mcp add --transport http/,
      'choose-jetbrains': /only if your client supports private request headers/,
      'choose-cline': /only if your client supports private request headers/,
      'choose-curl': /inbox_list/,
      'choose-zed': /context_servers/,
      'choose-raycast': /Install MCP Server/,
      'choose-warp': /Open MCP Servers/,
      'choose-other': /Streamable HTTP and OAuth/,
    };
    assert.match(text(view), expected[id] ?? /mcp/i, id);
    if (id === 'choose-openclaw') assert.ok(q(view, '[data-testid="setup-copy"] pre'), 'both commands in a multi-line box');
    assert.doesNotMatch(text(view), /serverUrl|codeium\/windsurf/);
    assert.doesNotMatch(text(view), /closes automatically/);
    await flush(() => q(view,'.setup-back').click());
  }
  assert.deepEqual(calls, []);
});

test('mobile provider chooser preserves the address and clears credentials for each changed destination', async t => {
  stubFetch(t, {});
  const view = await render(t, { returnTo: '/onboarding/mobile/inbox' });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@fastmail.com');
  await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: 'fastmail panel' });
  for (const target of ['zoho', 'yandex', 'mailbox.org', 'icloud', 'yahoo', 'gmx', 'aol', 'web_de', 'gmail', 'imap', 'fastmail', 'outlook', 'microsoft365']) {
    const password = q(view, '[data-testid="onb-password"]');
    if (password) await typeInto(password, 'synthetic');
    await flush(() => q(view, '.onb-detected button').click());
    await flush(() => q(view, '[data-testid="onb-chooser"] [data-kind="' + target + '"]').click());
    assert.equal(q(view, '[data-testid="onb-email"]').value, 'me@fastmail.com');
    assert.equal(q(view, '[data-testid="onb-password"]')?.value ?? '', '');
    if (target === 'mailbox.org') assert.ok([...view.container.querySelectorAll('.onb-note')].some(note => note.textContent === 'Servers: imap.mailbox.org'));
  }
  assert.ok(q(view, '.shared-choice input'));
  assert.ok(q(view, '[data-testid="onb-admin-note"]'));
  await flush(() => q(view, '.shared-choice input').click());
  assert.ok(text(view).includes('shared address'));
  await typeInto(q(view, '[data-testid="onb-email"]'), 'shared@');
  assert.equal(q(view, '[data-testid="onb-microsoft-connect"]').disabled, true);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'shared@example.com');
  assert.equal(q(view, '.shared-choice input').checked, true);
  assert.equal(q(view, '[data-testid="onb-microsoft-connect"]').disabled, false);
});

test('a shared Microsoft mailbox regenerates the admin approval link for delegated permissions', async t => {
  const path = '/auth/outlook/admin-consent/link';
  const calls = stubFetch(t, { [path]: (_, url) => ({ status: 200, json: { url: 'https://example.invalid/' + (url.includes('shared=1') ? 'shared' : 'work') } }) });
  const view = await render(t, { returnTo: '/onboarding/mobile/inbox' });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'test@outlook.com');
  await waitFor(() => q(view, '.onb-detected button'), { message: 'outlook panel' });
  await flush(() => q(view, '.onb-detected button').click());
  await flush(() => q(view, '[data-kind="microsoft365"]').click());
  for (const mode of ['work', 'shared']) {
    await flush(() => q(view, '[data-testid="onb-admin-note"] button').click());
    assert.equal(q(view, '.onb-admin-url').value, 'https://example.invalid/' + mode);
    await flush(() => q(view, '.shared-choice input').click());
    assert.equal(q(view, '.onb-admin-url'), null);
  }
  assert.deepEqual(calls.filter(c => c.path.startsWith(path)).map(c => c.path), [path, path + '?shared=1']);
});

test('an ended session sends app visitors back to the app and web visitors to sign in', async (t) => {
  const { FailurePanel } = await import('./steps/inbox/ConnectOutcome.jsx');
  const failure = { message: 'sessionExpired', links: [] };
  for (const mobile of [true, false]) {
    const view = await mount(createElement(OnboardingLocaleProvider, null, createElement(FailurePanel, {
      failure, failures: 1, kind: 'imap', mobile, onReadOnly() {}, onDifferentInbox() {},
    })));
    t.after(() => view.unmount());
    assert.equal(!!q(view, 'a[href^="/login"]'), !mobile);
    assert.equal(text(view).includes('Go back to the MCPEmails app'), mobile);
  }
});

// ── Chinese mail ───────────────────────────────────────────────────────────

const chooserKinds = (view) => [...view.container.querySelectorAll('[data-testid="onb-chooser"] [data-kind]')].map((b) => b.dataset.kind);
const secretLabel = (view) => q(view, 'label[for="onb-mailbox-secret"]')?.textContent;

test('china: the choices come last in English, and first and at once in Chinese', async (t) => {
  stubFetch(t, { '/api/onboarding/detect': () => ({ status: 200, json: { detection: { kind: 'imap', label: null, source: 'none', settings: null, customDomain: true } } }) });
  const english = await render(t);
  assert.equal(q(english, '[data-testid="onb-chooser"]'), null);
  await typeInto(q(english, '[data-testid="onb-email"]'), 'me@gongsi.no');
  await waitFor(() => q(english, '[data-testid="onb-chooser"]'), { message: 'the provider list' });
  assert.deepEqual(chooserKinds(english).slice(-3), ['qq', 'netease', 'company']);
  await english.unmount();

  // installDom() does not expose storage, and the locale provider reads the bare global.
  globalThis.localStorage ??= window.localStorage;
  window.localStorage.setItem('mcpe-locale', 'zh');
  t.after(() => window.localStorage.removeItem('mcpe-locale'));
  const chinese = await render(t);
  await waitFor(() => q(chinese, '[data-testid="onb-chooser"]'), { message: 'the provider list, before an address' });
  assert.deepEqual(chooserKinds(chinese).slice(0, 4), ['qq', 'netease', 'company', 'gmail']);
  // Picked before an address: its steps, and typing does not take them away.
  await flush(() => q(chinese, '[data-kind="netease"]').click());
  assert.equal(secretLabel(chinese), '授权码');
  await typeInto(q(chinese, '[data-testid="onb-email"]'), 'me@126.com');
  assert.ok(q(chinese, '[data-testid="onb-password"]'));
  await waitFor(() => new Set(text(chinese).match(/[a-z0-9.-]+/g)).has('imap.126.com'), { message: 'the servers of 126.com' });
  assert.ok(text(chinese).includes('网易'));
});

test('china: a /connect page preselects its form, and a company address never gets a free service', async (t) => {
  stubFetch(t, { '/api/onboarding/detect': () => ({ status: 200, json: { detection: { kind: 'imap', label: null, source: 'none', settings: null, customDomain: true } } }) });
  for (const slug of ['qq', 'netease-163', 'netease-126', 'sina']) {
    const view = await render(t, { provider: slug });
    assert.equal(secretLabel(view), 'Authorization code', slug);
    assert.equal(q(view, '[data-testid="onb-manual-servers"]'), null, slug);
    await view.unmount();
  }
  for (const slug of ['tencent-exmail', 'aliyun']) {
    const view = await render(t, { provider: slug });
    assert.ok(q(view, '[data-testid="onb-password"]'), slug);
    await view.unmount();
  }
  const view = await render(t, { provider: 'netease-163' });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@gongsi-ett.no');
  await waitFor(() => q(view, '[data-testid="onb-manual-servers"]'), { message: 'the server form' });
  assert.equal(q(view, '#onb-imap-host').value, '');
});

test('china: Microsoft 365 run by 21Vianet gets a notice instead of a sign-in', async (t) => {
  stubFetch(t, { '/api/onboarding/detect': () => ({ status: 200, json: { detection: { kind: 'microsoft365_china', label: 'Microsoft 365 (21Vianet)', source: 'mx', settings: null, customDomain: true } } }) });
  const view = await render(t);
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@gongsi-to.no');
  await waitFor(() => q(view, '.onb-provider[data-kind="microsoft365_china"]'), { message: 'the 21Vianet panel' });
  assert.equal(q(view, '[data-testid="onb-microsoft-connect"]'), null);
  assert.equal(q(view, '[data-testid="onb-password"]'), null);
});

test('ChatGPT guide shows Yahoo generation steps before leaving, with no secret field until confirmed', async (t) => {
  const calls = stubFetch(t, {});
  const view = await render(t, { passwordGuide: true, returnTo: '/authorize?client_id=x' });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@yahoo.com');
  await waitFor(() => q(view, '[data-testid="onb-yahoo-ask"]'));
  assert.match(text(view), /Generate password/);
  assert.match(text(view), /Never share.*ChatGPT/);
  assert.equal(Boolean(q(view, '[data-testid="onb-password"]')), false);
  const link = q(view, '[data-link="app_passwords"]');
  assert.equal(link.rel, 'noopener noreferrer');
  await flush(() => link.click());
  assert.deepEqual(calls.find(c => c.path === '/api/analytics/activation-event')?.body,
    { stage: 'app_password_link_clicked', provider: 'yahoo', link: 'app_passwords' });
  await flush(() => q(view, '[data-testid="onb-yahoo-no"]').click());
  assert.ok(q(view, '[data-testid="onb-yahoo-missing"]'));
  assert.equal(Boolean(q(view, '[data-testid="onb-password"]')), false);
  await flush(() => q(view, '[data-testid="onb-yahoo-found"]').click());
  assert.ok(q(view, '[data-testid="onb-password"]'));
  assert.equal(calls.some(c => c.path.includes('yahoo-notify') || c.path.includes('/api/inboxes')), false);
});

test('ChatGPT guide leaves control, other providers and mailbox changes alone', async (t) => {
  stubFetch(t, {});
  const control = await render(t, { provider: 'yahoo' });
  assert.doesNotMatch(text(control), /Generate password|Never share.*ChatGPT/);
  const view = await render(t, { passwordGuide: true, returnTo: '/authorize?client_id=x' });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@gmail.com');
  await waitFor(() => q(view, '[data-link="two_step"]'));
  assert.match(text(view), /Never share.*ChatGPT/);
  const field = q(view, '[data-testid="onb-password"]');
  assert.equal(field.type, 'password');
  await typeInto(field, 'example123');
  assert.ok(q(view, '[data-testid="onb-format-warning"]'));
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@icloud.com');
  await waitFor(() => q(view, '.onb-provider[data-kind="icloud"]'));
  assert.doesNotMatch(text(view), /Never share.*ChatGPT/);
  assert.equal(q(view, '[data-testid="onb-password"]').value, '');
});

test('confirming the Yahoo guide only reveals the field and only Connect sends the app password', async (t) => {
  const endpoint = '/api/inboxes/app-password';
  const calls = stubFetch(t, { [endpoint]: () => ({ status: 200, json: { ok: true } }) });
  const view = await render(t, { passwordGuide: true, returnTo: '/authorize?client_id=x' });
  await typeInto(q(view, '[data-testid="onb-email"]'), 'me@yahoo.com');
  await waitFor(() => q(view, '[data-testid="onb-yahoo-yes"]'));
  await flush(() => q(view, '[data-testid="onb-yahoo-yes"]').click());
  await typeInto(q(view, '[data-testid="onb-password"]'), 'abcd efgh ijkl mnop');
  assert.equal(calls.some(c => c.path === endpoint), false);
  await flush(() => q(view, '[data-testid="onb-connect"]').click());
  await waitFor(() => q(view, '[data-testid="onb-inbox-proof"]'));
  assert.deepEqual(calls.filter(c => c.path === endpoint).map(c => c.body),
    [{ email: 'me@yahoo.com', service: 'yahoo', appPassword: 'abcdefghijklmnop' }]);
  assert.doesNotMatch(JSON.stringify(calls.filter(c => c.path !== endpoint)), /abcd|me@yahoo/);
});

test('the ChatGPT guide asks again when the Yahoo address changes after confirmation', async (t) => {
  const calls = stubFetch(t, {});
  const view = await render(t, { passwordGuide: true, returnTo: '/authorize?client_id=x' });
  const email = q(view, '[data-testid="onb-email"]');
  await typeInto(email, 'first@yahoo.com');
  await waitFor(() => q(view, '[data-testid="onb-yahoo-yes"]'));
  await flush(() => q(view, '[data-testid="onb-yahoo-yes"]').click());
  await typeInto(q(view, '[data-testid="onb-password"]'), 'abcd efgh ijkl mnop');
  await typeInto(email, 'second@yahoo.com');
  await waitFor(() => q(view, '.onb-provider[data-kind="yahoo"]'));
  assert.ok(q(view, '[data-testid="onb-yahoo-ask"]'));
  assert.equal(Boolean(q(view, '[data-testid="onb-password"]')), false);
  assert.equal(calls.some(c => c.path.startsWith('/api/inboxes/')), false);
});

test('the signup address selects the right Chinese servers and accepts a grouped authorization code', async (t) => {
  const calls = stubFetch(t, {
    '/api/inboxes/imap': () => ({ status: 422, json: { error_code: 'auth_failed', phase: 'authentication' } }),
  });
  for (const [address, server] of [
    ['12345678@qq.com', 'qq.com'], ['me@foxmail.com', 'qq.com'], ['me@vip.qq.com', 'qq.com'],
    ['me@163.com', '163.com'], ['me@126.com', '126.com'], ['me@yeah.net', 'yeah.net'],
    ['me@vip.sina.com', 'vip.sina.com'], ['me@139.com', '139.com'], ['me@189.cn', '189.cn'],
  ]) {
    const view = await render(t, { userEmail: address });
    await flush(() => q(view, '[data-testid="onb-use-signup"]').click());
    await waitFor(() => q(view, '[data-testid="onb-password"]'), { message: address });
    const code = server !== '189.cn';
    if (code) assert.equal(secretLabel(view), 'Authorization code', address);
    const pasted = 'AbCd efgh\u3000ijkl\u200bmnop';
    await typeInto(q(view, '[data-testid="onb-password"]'), pasted);
    await flush(() => q(view, '[data-testid="onb-connect"]').click());
    const sent = calls.filter(c => c.path === '/api/inboxes/imap' && c.body.email === address);
    assert.equal(sent.length, 1, address);
    const { imapHost, smtpHost, appPassword } = sent[0].body;
    assert.deepEqual([imapHost, smtpHost, appPassword], ['imap.' + server, 'smtp.' + server, code ? 'AbCdefghijklmnop' : pasted]);
    await view.unmount();
  }
  assert.equal(calls.some(c => c.path.startsWith('/api/onboarding/detect')), false);
});
