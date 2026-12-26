// ---------------------------------------------------------------------------
// ConnectModal: the fix panel under a failed connect, "Test again", the
// activation events, the check that survives a closed modal, the Outlook
// notices and the "Now connect your AI app" screen.
//
// Run with: npm run test:connect-fix-ui
//
// The real modal with the real English messages; only `fetch` is replaced.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, useState } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis.window;
window.HTMLElement.prototype.scrollIntoView ??= function scrollIntoView() {};
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { ConnectModal, resetConnectCheckMemoryForTests } = await import('./ConnectModal.jsx');
const { ToastProvider } = await import('./Toast.jsx');
const chrome = (await import('../../messages/en/dashboardChrome.json', { with: { type: 'json' } })).default;
const fixCopy = chrome.connect.fix;

/**
 * Route `fetch`: `connect` answers the connect routes (a function of the
 * request body, or a promise for a slow check); everything else is recorded.
 */
function stubFetch(t, connect, onboardingClient = 'claude') {
  const requests = [];
  const events = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url);
    if (path.startsWith('/api/inboxes/')) {
      const body = JSON.parse(init.body);
      requests.push(body);
      const reply = await connect(body, requests.length);
      return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
    }
    if (path === '/api/analytics/activation-event') {
      events.push(JSON.parse(init.body));
      return { ok: true, status: 204, json: async () => ({}) };
    }
    if (path === '/api/onboarding') return { ok: true, status: 200, json: async () => ({ onboarding_client: onboardingClient }) };
    return { ok: true, status: 200, json: async () => ({}) };
  };
  t.after(() => { globalThis.fetch = previous; });
  return { requests, events };
}

async function render(t, extra = {}) {
  const props = {
    reconnect: null,
    onClose: () => {},
    onConnect: () => {},
    preselect: { card: 'generic' },
    atInboxLimit: false,
    planName: 'Free',
    inboxCount: 0,
    maxInboxes: null,
    stripePrices: null,
    businessShaped: false,
    onAdminConsentLink: () => {},
    ...extra,
  };
  const view = await mount(createElement(AppLocaleProvider, null, createElement(ToastProvider, null,
    createElement(ConnectModal, props))));
  let unmounted = false;
  const unmount = async () => {
    if (unmounted) return;
    unmounted = true;
    await view.unmount();
  };
  t.after(unmount);
  return { view, unmount };
}

const buttonNamed = (view, text) => [...view.container.querySelectorAll('button')].find((b) => b.textContent.trim() === text) ?? null;
const q = (view, selector) => view.container.querySelector(selector);

async function type(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await flush(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

async function openGenericForm(view) {
  await flush(async () => { buttonNamed(view, chrome.connect.enterCredentials).click(); });
  await waitFor(() => q(view, '#cm-imap-host'), { message: 'the credentials form' });
}

async function fill(view, { email, imapHost, smtpHost, password }) {
  await type(q(view, '#cm-email'), email);
  await type(q(view, '#cm-imap-host'), imapHost);
  await type(q(view, '#cm-smtp-host'), smtpHost);
  await type(q(view, '#cm-password'), password);
}

async function submit(view) {
  await flush(async () => { buttonNamed(view, chrome.connect.connectInbox).click(); });
}

test.beforeEach(() => resetConnectCheckMemoryForTests());

test('AOL typed as Other: the AOL fix, password cleared, Test again re-sends what is typed', async (t) => {
  const { requests, events } = stubFetch(t, () => ({
    status: 422,
    body: { error: 'x', error_code: 'auth_failed', auth_reason: 'password_rejected', host: 'imap.aol.com', phase: 'authentication', via_relay: false, relay_failed: false },
  }));
  const { view } = await render(t);
  await openGenericForm(view);
  await fill(view, { email: 'someone@aol.com', imapHost: 'imap.aol.com', smtpHost: 'smtp.aol.com', password: 'MyNormalPassword1' });
  await submit(view);
  const panel = await waitFor(() => q(view, '.cm-fix'), { message: 'the fix panel' });
  assert.equal(panel.getAttribute('data-fix-row'), 'aol_password_rejected');
  assert.equal(panel.textContent.includes('AOL'), true);
  assert.equal(q(view, '#cm-password').value, '', 'only the password is cleared');
  assert.equal(q(view, '#cm-email').value, 'someone@aol.com');
  assert.equal(q(view, '#cm-imap-host').value, 'imap.aol.com');

  await waitFor(() => events.some((e) => e.stage === 'connect_fix_shown'), { message: 'connect_fix_shown' });
  const shown = events.find((e) => e.stage === 'connect_fix_shown');
  assert.equal(shown.provider, 'generic_imap');
  assert.equal(shown.auth_reason, 'password_rejected');
  assert.equal(shown.phase, 'authentication');
  assert.equal(events.filter((e) => e.stage === 'connect_fix_shown').length, 1);

  const link = q(view, '[data-fix-link="aol_app_passwords"]');
  assert.equal(link.getAttribute('href'), 'https://login.aol.com/myaccount/security/app-password');
  await flush(async () => { link.click(); });
  assert.equal(events.filter((e) => e.stage === 'connect_fix_link_clicked').length, 1);

  const again = q(view, '.cm-fix-test-again');
  assert.equal(again.disabled, true, 'nothing to test until the new password is in');
  await type(q(view, '#cm-password'), 'abcd efgh ijkl mnop');
  assert.equal(q(view, '.cm-fix-test-again').disabled, false);
  await flush(async () => { q(view, '.cm-fix-test-again').click(); });
  await waitFor(() => requests.length === 2, { message: 'the second check' });
  assert.equal(requests[1].email, 'someone@aol.com');
  assert.equal(requests[1].imapHost, 'imap.aol.com');
  assert.equal(requests[1].appPassword, 'abcdefghijklmnop', 'spaces stripped from a generated token');
});

test('Office 365 host on the generic form: the notice switches to Microsoft sign-in before anything is sent', async (t) => {
  // The fix row office365_use_outlook still answers a server refusal (see
  // connect-fix.test.ts); the form now stops the attempt before it is sent.
  stubFetch(t, () => ({ status: 200, body: { found: false } }));
  const { view } = await render(t);
  await openGenericForm(view);
  await fill(view, { email: 'me@firm.example', imapHost: 'outlook.office365.com', smtpHost: 'smtp.office365.com', password: 'Password1!' });
  const notice = await waitFor(() => q(view, '[data-testid="cm-microsoft365-notice"]'), { message: 'the Microsoft 365 notice' });
  await flush(async () => { notice.querySelector('button').click(); });
  // The consent explainer sits behind "More help" under the Outlook card.
  const moreHelp = await waitFor(() => q(view, '[data-testid="cm-more-help"] button'), { message: 'the Outlook card with More help' });
  await flush(async () => { moreHelp.click(); });
  await waitFor(() => q(view, '.cm-outlook-consent'), { message: 'the Outlook card with its consent explainer' });
  assert.equal(q(view, '.cm-outlook-consent').textContent.includes(fixCopy.outlookConsent.line1), true);
});

test('server never answered and the relay failed too: the plain sentence, and reading only is one click', async (t) => {
  const { requests } = stubFetch(t, (_body, n) => (n === 1
    ? { status: 422, body: { error: 'x', error_code: 'connection_timeout', host: 'smtp.firm.example', phase: 'smtp_tcp', via_relay: false, relay_failed: true, imap_ok: true } }
    : { status: 200, body: { ok: true } }));
  const { view } = await render(t);
  await openGenericForm(view);
  await fill(view, { email: 'me@firm.example', imapHost: 'imap.firm.example', smtpHost: 'smtp.firm.example', password: 'Password1!' });
  await submit(view);
  const panel = await waitFor(() => q(view, '.cm-fix'), { message: 'the fix panel' });
  assert.equal(panel.getAttribute('data-fix-row'), 'server_blocks_us');
  assert.equal(panel.textContent.includes(fixCopy.unreachable.blocked), true);
  assert.equal(panel.textContent.includes('smtp.firm.example'), true, 'names the host we tried');
  await flush(async () => { q(view, '.cm-fix-receive-only').click(); });
  await waitFor(() => requests.length === 2, { message: 'the read-only check' });
  assert.equal(requests[1].mode, 'imap');
  assert.equal('smtpHost' in requests[1], false);
});

test('closed mid-check and reopened: the progress line, then the answer, in the new modal', async (t) => {
  let answer;
  const pending = new Promise((resolve) => { answer = resolve; });
  stubFetch(t, () => pending);
  const first = await render(t);
  await openGenericForm(first.view);
  await fill(first.view, { email: 'me@gmx.net', imapHost: 'imap.gmx.net', smtpHost: 'mail.gmx.net', password: 'Password1!' });
  await submit(first.view);
  await waitFor(() => first.view.container.textContent.includes(fixCopy.progressLogin), { message: 'the progress line' });
  await first.unmount();

  const second = await render(t, { preselect: null });
  assert.equal(q(second.view, '#cm-email').value, 'me@gmx.net', 'the form is back');
  assert.equal(q(second.view, '#cm-password').value, '', 'never the password');
  assert.equal(second.view.container.textContent.includes(fixCopy.progressLogin), true, 'still checking');

  await flush(async () => {
    answer({ status: 422, body: { error: 'x', error_code: 'auth_failed', auth_reason: 'password_rejected', host: 'imap.gmx.net', phase: 'authentication' } });
  });
  const panel = await waitFor(() => q(second.view, '.cm-fix'), { message: 'the fix in the reopened modal' });
  assert.equal(panel.getAttribute('data-fix-row'), 'gmx_password_rejected');
});

test('a failure that landed while closed is shown on the next open', async (t) => {
  let answer;
  const pending = new Promise((resolve) => { answer = resolve; });
  stubFetch(t, () => pending);
  const first = await render(t);
  await openGenericForm(first.view);
  await fill(first.view, { email: 'me@web.de', imapHost: 'imap.web.de', smtpHost: 'smtp.web.de', password: 'Password1!' });
  await submit(first.view);
  await first.unmount();
  answer({ status: 422, body: { error: 'x', error_code: 'auth_failed', auth_reason: 'imap_disabled', host: 'imap.web.de', phase: 'authentication' } });
  await new Promise((resolve) => setTimeout(resolve, 20));

  const second = await render(t, { preselect: null });
  const panel = await waitFor(() => q(second.view, '.cm-fix'), { message: 'the kept failure' });
  assert.equal(panel.getAttribute('data-fix-row'), 'web_de_imap_disabled');
});

test('first inbox connected: "Now connect your AI app", and the guide opens with the client', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { ok: true } }));
  const connected = [];
  const opened = [];
  const { view } = await render(t, {
    showNextStepAfterConnect: true,
    onConnect: (row) => connected.push(row),
    onOpenClientGuide: (client) => opened.push(client),
  });
  await openGenericForm(view);
  await fill(view, { email: 'me@firm.example', imapHost: 'imap.firm.example', smtpHost: 'smtp.firm.example', password: 'Password1!' });
  await submit(view);
  await waitFor(() => view.container.textContent.includes(fixCopy.done.title), { message: 'the last screen' });
  assert.equal(connected.length, 1);
  assert.equal(connected[0].keepOpen, true);
  await waitFor(() => view.container.textContent.includes('Now connect Claude'), { message: 'the client from onboarding' });
  await flush(async () => { buttonNamed(view, fixCopy.done.openGuide).click(); });
  assert.deepEqual(opened, ['claude']);
});

test('Air: Show me how after connecting opens a picker even when the Overview guide is hidden', async (t) => {
  const { DashboardApp } = await import('./App.jsx');
  const { default: dashboard } = await import('../../messages/en/dashboard.json', { with: { type: 'json' } });
  stubFetch(t, () => ({ status: 200, body: { ok: true } }), null);
  const view = await mount(createElement(AppLocaleProvider, null, createElement(DashboardApp, {
    airDashboard: true, initialRoute: 'overview',
    user: { id: 'u-0001', displayName: 'Ada', email: 'me@firm.example', initials: 'A' },
    workspace: { id: 'ws-0001', slug: 'acme', plan: 'free', displayName: 'Acme', isOwner: true },
    activeWorkspaceId: 'ws-0001', userRole: 'owner', mcpUrl: 'https://eu-staging.mcpemails.com/api/mcp',
    planLimits: { maxInboxes: 1, historyDays: 7 }, overviewStats: { callsThisMonth: 5 },
    inboxes: [], members: [], apiKeys: [], activityFeed: [], usageData: {}, auditLog: [], pendingInvites: [],
  })));
  t.after(() => view.unmount());
  await flush(async () => buttonNamed(view, dashboard.overview.connectInbox).click());
  const generic = [...view.container.querySelectorAll('.provider-chip')].find(el => el.textContent.includes('IMAP / SMTP'));
  await flush(async () => generic.click());
  await openGenericForm(view);
  await fill(view, { email: 'me@firm.example', imapHost: 'imap.firm.example', smtpHost: 'smtp.firm.example', password: 'Password1!' });
  await submit({ container: q(view, '[role="dialog"]') });
  await waitFor(() => buttonNamed(view, fixCopy.done.openGuide), { message: 'the post-connect action' });
  await flush(async () => buttonNamed(view, fixCopy.done.openGuide).click());
  assert.equal(q(view, '[data-guide-step2]'), null);
  await flush(async () => q(view, '[role="dialog"] [data-client-tile="claude"]').click());
  assert.equal(view.container.querySelectorAll('[role="dialog"]').length, 1);
  assert.ok(q(view, '[data-install-action="claude"] a'));
  await flush(async () => buttonNamed(view, dashboard.clients.done).click());
  assert.equal(q(view, '[role="dialog"]'), null);
});

test('first inbox on Free: the parent reaching the cap does not swap "Now connect your AI app" for the upgrade panel', async (t) => {
  // App.jsx appends the new inbox in onConnect, so a Free workspace (cap 1)
  // is at its cap the moment its first inbox connects, while this modal is
  // still open on the next-step screen. Reproduced on staging 2026-11-17.
  stubFetch(t, () => ({ status: 200, body: { ok: true } }));
  function Parent() {
    const [count, setCount] = useState(0);
    return createElement(ConnectModal, {
      reconnect: null,
      onClose: () => {},
      onConnect: () => setCount((n) => n + 1),
      preselect: { card: 'generic' },
      atInboxLimit: count >= 1,
      planName: 'Free',
      inboxCount: count,
      maxInboxes: 1,
      stripePrices: null,
      businessShaped: false,
      onAdminConsentLink: () => {},
      showNextStepAfterConnect: true,
    });
  }
  const view = await mount(createElement(AppLocaleProvider, null, createElement(ToastProvider, null, createElement(Parent))));
  t.after(() => view.unmount());
  await openGenericForm(view);
  await fill(view, { email: 'me@firm.example', imapHost: 'imap.firm.example', smtpHost: 'smtp.firm.example', password: 'Password1!' });
  await submit(view);
  await waitFor(() => view.container.textContent.includes(fixCopy.done.title), { message: 'the next-step screen' });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(q(view, '#cm-title')?.textContent, fixCopy.done.title);
  assert.equal(view.container.textContent.includes(chrome.connect.titleLimitReached), false);
});

test('not a first inbox: success closes as before', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { ok: true } }));
  const connected = [];
  const { view } = await render(t, { showNextStepAfterConnect: false, onConnect: (row) => connected.push(row) });
  await openGenericForm(view);
  await fill(view, { email: 'me@firm.example', imapHost: 'imap.firm.example', smtpHost: 'smtp.firm.example', password: 'Password1!' });
  await submit(view);
  await waitFor(() => connected.length === 1, { message: 'onConnect' });
  assert.equal(connected[0].keepOpen, false);
  assert.equal(view.container.textContent.includes(fixCopy.done.title), false);
});

test('connected under the certificate\'s name: the saved host reaches the parent; otherwise none', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { success: true, host_adjusted: true, imap_host: 's28.kylos.example', smtp_host: 's28.kylos.example' } }));
  const connected = [];
  const { view } = await render(t, { showNextStepAfterConnect: false, onConnect: (row) => connected.push(row) });
  await openGenericForm(view);
  await fill(view, { email: 'me@firm.example', imapHost: 'mail.firm.example', smtpHost: 'mail.firm.example', password: 'Password1!' });
  await submit(view);
  await waitFor(() => connected.length === 1, { message: 'onConnect' });
  assert.equal(connected[0].savedHost, 's28.kylos.example');
});

test('a plain success carries no saved host', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { success: true, host_adjusted: false, imap_host: 'imap.firm.example', smtp_host: 'smtp.firm.example' } }));
  const connected = [];
  const { view } = await render(t, { showNextStepAfterConnect: false, onConnect: (row) => connected.push(row) });
  await openGenericForm(view);
  await fill(view, { email: 'me@firm.example', imapHost: 'imap.firm.example', smtpHost: 'smtp.firm.example', password: 'Password1!' });
  await submit(view);
  await waitFor(() => connected.length === 1, { message: 'onConnect' });
  assert.equal(connected[0].savedHost, null);
});

test('back from Microsoft with outlook_cancelled: a clear panel on the Outlook card', async (t) => {
  stubFetch(t, () => ({ status: 200, body: {} }));
  const { view } = await render(t, { preselect: null, returnNotice: 'outlook_cancelled' });
  const panel = await waitFor(() => q(view, '.cm-outlook-cancelled'), { message: 'the cancelled panel' });
  assert.equal(panel.textContent.includes(fixCopy.outlookCancelled.title), true);
  assert.equal(q(view, '.cm-outlook-try-again') === null, false);
});

test('outlook_cancelled: a work account is told what to send IT, and the button opens the approval link', async (t) => {
  stubFetch(t, () => ({ status: 200, body: {} }));
  let opened = 0;
  const { view } = await render(t, { preselect: null, returnNotice: 'outlook_cancelled', onAdminConsentLink: () => { opened += 1; } });
  const followUp = await waitFor(() => q(view, '[data-testid="cm-outlook-admin-followup"]'), { message: 'the admin follow-up' });
  assert.equal(followUp.textContent.includes(fixCopy.outlookCancelled.adminBody), true);
  await flush(async () => { q(view, '.cm-outlook-admin-link').click(); });
  assert.equal(opened, 1);
});

// ── Before anything is sent: step zero and the Microsoft 365 notice ─────────

test('step zero: an AOL address shows the app password step and one link to AOL', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { found: false } }));
  const { view } = await render(t);
  await openGenericForm(view);
  assert.equal(q(view, '[data-testid="cm-step-zero"]'), null);
  await type(q(view, '#cm-email'), 'me@aol.com');
  const block = await waitFor(() => q(view, '[data-testid="cm-step-zero"]'), { message: 'step zero' });
  assert.equal(block.getAttribute('data-guide'), 'aol');
  assert.equal(block.textContent.includes(chrome.connect.step0.title), true);
  assert.equal(q(view, '[data-testid="cm-step-zero-link"]').getAttribute('href'), 'https://login.aol.com/myaccount/security/app-password');
  // The old "Open the app password page" button would repeat the same link.
  const repeated = [...view.container.querySelectorAll('a')].filter((a) => a.getAttribute('href') === 'https://login.aol.com/myaccount/security/app-password');
  assert.equal(repeated.length, 1);
});

test('step zero: the Gmail card says 2-step verification first', async (t) => {
  stubFetch(t, () => ({ status: 200, body: {} }));
  const { view } = await render(t, { preselect: { card: 'gmail' } });
  await flush(async () => { buttonNamed(view, chrome.connect.enterCredentials).click(); });
  const block = await waitFor(() => q(view, '[data-testid="cm-step-zero"]'), { message: 'step zero on the Gmail card' });
  assert.equal(block.getAttribute('data-guide'), 'gmail');
  assert.equal(block.querySelectorAll('li').length, 2);
  assert.equal(block.querySelector('li').textContent, chrome.connect.step0.twoStep.replace('{provider}', 'Google'));
});

test('a Microsoft 365 host typed into the form: the notice shows and nothing is sent', async (t) => {
  const { requests } = stubFetch(t, () => ({ status: 200, body: { found: false } }));
  const { view } = await render(t);
  await openGenericForm(view);
  await fill(view, { email: 'me@firm.example', imapHost: 'outlook.office365.com', smtpHost: 'smtp.office365.com', password: 'Password1!' });
  await waitFor(() => q(view, '[data-testid="cm-microsoft365-notice"]'), { message: 'the Microsoft 365 notice' });
  await submit(view);
  await waitFor(() => view.container.textContent.includes(chrome.connect.errorMicrosoft365HostShort), { message: 'the refusal' });
  assert.equal(requests.filter((body) => 'imapHost' in body).length, 0);
});

test('a custom domain whose MX is Microsoft 365: the notice offers Microsoft sign-in', async (t) => {
  stubFetch(t, (body) => (body.domain === 'firm.example'
    ? { status: 200, body: { found: false, hint: { kind: 'microsoft365' } } }
    : { status: 200, body: { found: false } }));
  const { view } = await render(t);
  await openGenericForm(view);
  await type(q(view, '#cm-email'), 'me@firm.example');
  const notice = await waitFor(() => q(view, '[data-testid="cm-microsoft365-notice"]'), { message: 'the MX notice' });
  assert.equal(notice.textContent.includes(chrome.connect.microsoft365Notice), true);
  // A different domain drops it.
  await type(q(view, '#cm-email'), 'me@other.example');
  await waitFor(() => q(view, '[data-testid="cm-microsoft365-notice"]') === null, { message: 'the notice to go' });
});

test('a domain behind a security gateway: one line saying to ask IT', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { found: false, hint: { kind: 'gateway', id: 'proofpoint', label: 'Proofpoint' } } }));
  const { view } = await render(t);
  await openGenericForm(view);
  await type(q(view, '#cm-email'), 'me@bigcorp.example');
  const line = await waitFor(() => q(view, '[data-testid="cm-mx-hint"]'), { message: 'the gateway line' });
  assert.equal(line.textContent, chrome.connect.mxHint.gateway.replace('{provider}', 'Proofpoint'));
});

// ── The servers belong to the address they were found for ──────────────────

const hosts = (view) => ['#cm-imap-host', '#cm-imap-port', '#cm-smtp-host'].map((id) => q(view, id).value);
const lookUp = (t) => stubFetch(t, ({ domain }) => ({
  status: 200,
  body: domain === 'none.example' ? { found: false } : {
    found: true,
    settings: { label: null, source: 'srv', imapHost: `imap.${domain}`, imapPort: 143, imapSecurity: 'starttls', smtpHost: `smtp.${domain}`, smtpPort: 587, smtpSecurity: 'starttls' },
  },
}));

test('servers found for a half-typed domain are replaced by those of the finished one', async (t) => {
  lookUp(t);
  const { view } = await render(t);
  await openGenericForm(view);
  await type(q(view, '#cm-email'), 'me@half.example');
  await waitFor(() => q(view, '#cm-imap-host').value === 'imap.half.example', { message: 'the first servers' });
  await type(q(view, '#cm-email'), 'me@whole.example');
  await waitFor(() => q(view, '#cm-imap-host').value === 'imap.whole.example', { message: "the finished domain's servers" });
  assert.deepEqual(hosts(view), ['imap.whole.example', '143', 'smtp.whole.example']);
  // A provider we know by its domain replaces them as well.
  await type(q(view, '#cm-email'), 'me@aol.com');
  await waitFor(() => q(view, '#cm-imap-host').value === 'imap.aol.com', { message: "AOL's servers" });
});

test('nothing found for the finished domain: the earlier servers are cleared', async (t) => {
  lookUp(t);
  const { view } = await render(t);
  await openGenericForm(view);
  await type(q(view, '#cm-email'), 'me@half.example');
  await waitFor(() => q(view, '#cm-imap-host').value === 'imap.half.example', { message: 'the first servers' });
  await type(q(view, '#cm-email'), 'me@none.example');
  await waitFor(() => q(view, '#cm-imap-host').value === '', { message: 'an empty form' });
  assert.deepEqual(hosts(view), ['', '993', '']);
});

test('servers the user typed stay, before a lookup and after one', async (t) => {
  const { requests } = lookUp(t);
  const { view } = await render(t);
  await openGenericForm(view);
  await type(q(view, '#cm-imap-host'), 'mail.mine.example');
  await type(q(view, '#cm-email'), 'me@half.example');
  await waitFor(() => requests.length === 1, { message: 'the lookup' });
  await flush();
  assert.equal(q(view, '#cm-imap-host').value, 'mail.mine.example');

  await type(q(view, '#cm-imap-host'), '');
  await type(q(view, '#cm-email'), 'me@whole.example');
  await waitFor(() => q(view, '#cm-imap-host').value === 'imap.whole.example', { message: 'the found servers' });
  await type(q(view, '#cm-imap-host'), 'mail.mine.example');
  await type(q(view, '#cm-email'), 'me@none.example');
  await waitFor(() => requests.length === 3, { message: 'the last lookup' });
  await flush();
  assert.equal(q(view, '#cm-imap-host').value, 'mail.mine.example');
});

test('one server changed by hand: the other one still goes with the address it was found for', async (t) => {
  const { requests } = lookUp(t);
  const { view } = await render(t);
  await openGenericForm(view);
  await type(q(view, '#cm-email'), 'me@half.example');
  await waitFor(() => q(view, '#cm-imap-host').value === 'imap.half.example', { message: 'the first servers' });
  await type(q(view, '#cm-smtp-host'), 'smtp.mine.example');
  await type(q(view, '#cm-email'), 'me@whole.example');
  await waitFor(() => requests.length === 2, { message: 'the second lookup' });
  await flush();
  assert.deepEqual(hosts(view), ['', '993', 'smtp.mine.example']);
  assert.equal(q(view, '#cm-smtp-port').value, '587', 'the port beside the typed server is left alone');
});

test('Yahoo password rejection: choosing another mailbox starts clean without a retry', async (t) => {
  const { requests, events } = stubFetch(t, () => ({
    status: 422,
    body: { error_code: 'auth_failed', auth_reason: 'account_password_used', phase: 'authentication' },
  }));
  const { view } = await render(t, { preselect: { card: 'yahoo' } });
  await flush(async () => { buttonNamed(view, chrome.connect.enterCredentials).click(); });
  await type(q(view, '#cm-email'), 'box@yahoo.com');
  await type(q(view, '#cm-password'), 'abcdefghijklmnop');
  await submit(view);
  const change = await waitFor(() => buttonNamed(view, fixCopy.differentInbox));
  await type(q(view, '#cm-password'), 'replacement');
  await flush(async () => { change.click(); });
  assert.ok(q(view, '[role="radiogroup"]'));
  await openGenericForm(view);
  for (const field of ['email', 'password', 'imap-host', 'smtp-host']) {
    assert.equal(q(view, '#cm-' + field).value, '');
  }
  assert.equal(q(view, '.cm-fix'), null);
  assert.equal(requests.length, 1);
  assert.equal(events.some(e => e.stage === 'connect_fix_link_clicked'), false);
});

test('Yahoo without an app password option: one email request, or another mailbox', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { ok: true } }));
  const { view } = await render(t, { preselect: { card: 'yahoo' } });
  await flush(async () => { buttonNamed(view, chrome.connect.enterCredentials).click(); });
  assert.equal(q(view, '.cm-yahoo-notify'), null, 'folded until asked for');
  await flush(async () => { q(view, '[data-testid="cm-yahoo-missing"] button').click(); });
  await flush(async () => { q(view, '.cm-yahoo-notify').click(); });
  await waitFor(() => !q(view, '.cm-yahoo-notify'), { message: 'request saved' });
  await flush(async () => { q(view, '.cm-yahoo-different').click(); });
  assert.ok(q(view, '[role="radiogroup"]'));
});

test('an AOL address on the generic form gets the same way out', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { ok: true } }));
  const { view } = await render(t);
  await openGenericForm(view);
  await type(q(view, '#cm-email'), 'me@example.com');
  assert.equal(q(view, '[data-testid="cm-yahoo-missing"]'), null);
  await type(q(view, '#cm-email'), 'me@aol.com');
  await waitFor(() => q(view, '[data-testid="cm-yahoo-missing"]'), { message: 'AOL help' });
});

test('a Yahoo reconnect never offers another mailbox', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { ok: true } }));
  const { view } = await render(t, { reconnect: {
    id: 'inbox-1', address: 'box@yahoo.com', provider: 'imap', service: 'yahoo',
    connectionMode: 'both', imapHost: 'imap.mail.yahoo.com', smtpHost: 'smtp.mail.yahoo.com',
    imapPort: 993, smtpPort: 465,
  } });
  await flush(async () => { q(view, '[data-testid="cm-yahoo-missing"] button').click(); });
  assert.ok(q(view, '.cm-yahoo-notify'));
  assert.equal(q(view, '.cm-yahoo-different'), null);
});

test('a rejected reconnect stays bound to its mailbox', async (t) => {
  stubFetch(t, () => ({
    status: 422,
    body: { error_code: 'auth_failed', auth_reason: 'password_rejected', phase: 'authentication' },
  }));
  const { view } = await render(t, { reconnect: {
    id: 'inbox-1', address: 'box@example.com', provider: 'imap', service: 'generic',
    connectionMode: 'both', imapHost: 'imap.example.com', smtpHost: 'smtp.example.com',
    imapPort: 993, smtpPort: 465,
  } });
  await type(q(view, '#cm-password'), 'mailbox-secret');
  await flush(async () => { q(view, '#cm-password').form.requestSubmit(); });
  await waitFor(() => q(view, '.cm-fix-test-again'));
  assert.equal(buttonNamed(view, fixCopy.differentInbox), null);
});

test('switching after a custom server rejection discards the preset and connects only the new inbox', async (t) => {
  const { requests } = stubFetch(t, body => body.email === 'me@old.example' ? {
    status: 422,
    body: { error_code: 'auth_failed', auth_reason: 'password_rejected', phase: 'authentication' },
  } : { status: 200, body: { ok: true } });
  const connected = [];
  const { view } = await render(t, {
    preselect: { card: 'generic', form: { imapHost: 'imap.old.example', smtpHost: 'smtp.old.example' } },
    onConnect: row => connected.push(row),
  });
  await openGenericForm(view);
  await type(q(view, '#cm-email'), 'me@old.example');
  await type(q(view, '#cm-password'), 'old-secret');
  await submit(view);
  const change = await waitFor(() => buttonNamed(view, fixCopy.differentInbox));
  await flush(async () => { change.click(); });
  await openGenericForm(view);
  assert.equal(q(view, '#cm-imap-host').value, '');
  assert.equal(q(view, '#cm-smtp-host').value, '');
  await fill(view, { email: 'me@new.example', imapHost: 'imap.new.example', smtpHost: 'smtp.new.example', password: 'new-secret' });
  await submit(view);
  await waitFor(() => connected.length === 1);
  // The same fetch stub also sees domain-only autodiscovery requests.
  const checks = requests.filter(body => 'appPassword' in body);
  assert.equal(checks.length, 2);
  assert.equal(checks[1].email, 'me@new.example');
  assert.equal(checks[1].appPassword, 'new-secret');
  assert.equal(JSON.stringify(checks[1]).includes('old.example'), false);
});
