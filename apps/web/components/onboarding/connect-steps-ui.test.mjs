// ---------------------------------------------------------------------------
// The /onboarding steps after the inbox (WP-F): add to AI, prompt + live wait,
// It works.
//
// Run with: npm run test:onboarding-connect-ui
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis.window;

const { default: OnboardingLocaleProvider } = await import('../i18n/OnboardingLocaleProvider.jsx');
const { AddToAiStep } = await import('./steps/AddToAiStep.jsx');
const { FirstPromptStep } = await import('./steps/FirstPromptStep.jsx');
const { ItWorksStep } = await import('./steps/ItWorksStep.jsx');
const { CHIP_CLIENTS } = await import('../../src/lib/onboarding/clients.mjs');
const { usesApiKey } = await import('../../src/lib/onboarding/connect-steps.mjs');

const MCP = 'https://mcpemails.com/api/mcp';
const shows = (element, value) => element.textContent.split(value).length > 1;
const T0 = '2026-10-26T12:00:00.000Z';
const later = (s) => new Date(Date.parse(T0) + s * 1000).toISOString();

/** Record every fetch; answer from `routes` by URL. */
function stubFetch(t, routes = {}) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: String(url), body });
    const handler = routes[String(url)];
    const res = handler ? handler(body) : { status: 200, json: { ok: true } };
    return { ok: res.status < 400, status: res.status, json: async () => res.json };
  };
  t.after(() => { globalThis.fetch = original; });
  return calls;
}

function baseStatus(overrides = {}) {
  return {
    serverTime: T0,
    credential: { exists: false, sinceReset: false, latestAt: null, scopes: null },
    handshake: { at: null, client: null, clients: [] },
    firstCall: { at: null, tool: null },
    lastFailure: null,
    ...overrides,
  };
}

function props(overrides = {}) {
  return {
    step: 'add_to_ai',
    status: baseStatus(),
    refreshStatus: async () => null,
    setPolling: () => {},
    client: 'claude',
    clientLabel: 'Claude',
    provider: null,
    variant: { flow: 'new', convert: 'on' },
    mcpUrl: MCP,
    userEmail: 'me@example.org',
    goNext: () => {},
    goTo: () => {},
    finish: () => {},
    ...overrides,
  };
}

async function render(t, Component, p) {
  const view = await mount(createElement(OnboardingLocaleProvider, null, createElement(Component, p)));
  t.after(() => view.unmount());
  return {
    view,
    update: (next) => view.update(createElement(OnboardingLocaleProvider, null, createElement(Component, next))),
  };
}

test('Claude gets one Add to Claude button with the prefilled connector link and the Free note', async (t) => {
  stubFetch(t);
  const polls = [];
  const { view } = await render(t, AddToAiStep, props({ setPolling: (c) => polls.push(c) }));
  const link = view.container.querySelector('[data-testid="onb-install-link"]');
  assert.ok(link, 'install link');
  assert.ok(link.getAttribute('href').startsWith('https://claude.ai/customize/connectors?modal=add-custom-connector'));
  assert.equal(link.textContent, 'Add to Claude');
  assert.equal(link.getAttribute('target'), '_blank', 'Claude opens in a new tab, so the setup stays open');
  assert.ok(view.container.textContent.includes('Claude Free allows one custom connector'));
  assert.equal(typeof polls[0], 'function', 'polls with a cadence');
});

test('the step moves on by itself only for a grant newer than the step', async (t) => {
  stubFetch(t);
  let next = 0;
  const p = props({ goNext: () => { next += 1; }, status: baseStatus({ credential: { exists: true, sinceReset: true, latestAt: later(-60), scopes: null } }) });
  const { update } = await render(t, AddToAiStep, p);
  assert.equal(next, 0, 'an older grant does not skip the step');
  await update({ ...p, status: baseStatus({ serverTime: later(10), credential: { exists: true, sinceReset: true, latestAt: later(5), scopes: null } }) });
  assert.equal(next, 1);
});

test('Muse gets a copyable connector prompt for the configured host and a web link, without creating a key', async (t) => {
  const calls = stubFetch(t);
  const mcpUrl = 'https://staging.example.org/api/mcp';
  const { view } = await render(t, AddToAiStep, props({ client: 'muse', clientLabel: 'Muse', mcpUrl }));
  const prompt = view.container.querySelector('[data-testid="onb-muse-prompt"] pre').textContent;
  assert.ok(prompt.includes(mcpUrl) && prompt.includes('OAuth') && prompt.includes('Streamable HTTP'));
  const link = view.container.querySelector('a[href^="https://muse.ai/?"][target="_blank"]');
  assert.equal(new URL(link.href).searchParams.get('prompt'), prompt);
  assert.equal(calls.length, 0);
});

test('ChatGPT gets the plugin directory steps and the custom-server fallback; a command client gets the command', async (t) => {
  stubFetch(t);
  const { view, update } = await render(t, AddToAiStep, props({ client: 'chatgpt', clientLabel: 'ChatGPT' }));
  const steps = view.container.querySelector('[data-testid="onb-chatgpt-steps"]').textContent;
  assert.ok(steps.includes('Plugins') && steps.includes('Any Mailbox') && steps.includes('Install plugin'));
  assert.ok(!steps.includes('Add custom MCP server'), 'the directory is the main path');
  assert.ok(view.container.textContent.includes('Add custom MCP server'), 'the custom MCP server stays as the fallback');
  await update(props({ client: 'claude_code', clientLabel: 'Claude Code' }));
  assert.ok(view.container.querySelector('[data-testid="onb-command"]').textContent.includes(`claude mcp add --transport http mcpemails ${MCP}`));
});

test('OpenClaw shows and copies both commands from one multi-line box; Hermes has one command', async (t) => {
  stubFetch(t);
  const copied = [];
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { copied.push(text); } } });
  t.after(() => { delete globalThis.navigator.clipboard; });
  const { view, update } = await render(t, AddToAiStep, props({ client: 'openclaw', clientLabel: 'OpenClaw' }));
  const box = () => view.container.querySelector('[data-testid="onb-command"]');
  const openclaw = `openclaw mcp add mcpemails --url ${MCP} --transport streamable-http --auth oauth\nopenclaw mcp login mcpemails`;
  assert.equal(box().querySelector('pre')?.textContent, openclaw);
  await flush(() => box().querySelector('button').click());
  await update(props({ client: 'hermes', clientLabel: 'Hermes Agent' }));
  const hermes = `hermes mcp add mcpemails --url ${MCP} --auth oauth`;
  assert.equal(box().querySelector('code')?.textContent, hermes);
  await flush(() => box().querySelector('button').click());
  assert.deepEqual(copied, [openclaw, hermes]);
});

test('ChatGPT gets the listing button, with the steps as help below it', async (t) => {
  stubFetch(t);
  const { view } = await render(t, AddToAiStep, props({ client: 'chatgpt', clientLabel: 'ChatGPT', mcpUrl: 'https://mcpemails.com/api/mcp' }));
  const link = view.container.querySelector('[data-testid="onb-install-link"]');
  assert.match(link.getAttribute('href'), /^https:\/\/chatgpt\.com\/plugins\/plugin_.*install/);
  assert.ok(view.container.querySelector('details [data-testid="onb-chatgpt-steps"]'));
  assert.equal(view.container.querySelector('[data-testid="onb-guide"]').getAttribute('href'), '/docs/chatgpt');
});

test('an app without an install link: values to copy, and one button that copies the URL and opens it', async (t) => {
  const calls = stubFetch(t);
  const copied = [];
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { copied.push(text); } } });
  t.after(() => { delete globalThis.navigator.clipboard; });
  const { view } = await render(t, AddToAiStep, props({ client: 'grok', clientLabel: 'Grok' }));
  assert.ok(view.container.querySelector('[data-testid="onb-grok-name"]').textContent.includes('MCPEmails'));
  assert.ok(shows(view.container.querySelector('[data-testid="onb-grok-url"]'), MCP));
  const open = view.container.querySelector('[data-testid="onb-copy-open"]');
  assert.equal(open.getAttribute('href'), 'https://grok.com/connectors');
  open.addEventListener('click', (e) => e.preventDefault());
  await flush(() => open.click());
  assert.deepEqual(copied, [MCP]);
  await waitFor(() => calls.some((c) => c.body?.stage === 'install_link_clicked' && c.body.client === 'grok'), { message: 'the click is recorded' });
});

test('every app renders a setup step without a key being made for the OAuth ones', async (t) => {
  const calls = stubFetch(t, { '/api/api-keys': () => ({ status: 201, json: { rawKey: 'mcpe_test_123' } }) });
  const { view, update } = await render(t, AddToAiStep, props());
  for (const client of CHIP_CLIENTS) {
    if (usesApiKey(client)) continue;
    await update(props({ client, clientLabel: client }));
    assert.ok(client === 'copilot' || shows(view.container, MCP) || view.container.querySelector('[data-testid="onb-install-link"]'), client);
  }
  assert.equal(calls.filter((c) => c.url === '/api/api-keys').length, 0);
});

test('Other app: URL, transport and JSON, with an API key only when asked for', async (t) => {
  const calls = stubFetch(t, { '/api/api-keys': () => ({ status: 201, json: { rawKey: 'mcpe_test_456' } }) });
  let next = 0;
  const p = props({ client: 'other', clientLabel: 'your AI app', goNext: () => { next += 1; } });
  const { view, update } = await render(t, AddToAiStep, p);
  assert.ok(shows(view.container.querySelector('[data-testid="onb-other-url"]'), MCP));
  assert.ok(view.container.textContent.includes('Streamable HTTP'));
  assert.equal(JSON.parse(view.container.querySelector('[data-testid="onb-other-json"] pre').textContent).mcpServers.mcpemails.url, MCP);
  assert.equal(calls.filter((c) => c.url === '/api/api-keys').length, 0);
  await flush(() => view.container.querySelector('[data-testid="onb-use-key"]').click());
  await waitFor(() => view.container.querySelector('[data-testid="onb-key-ready"]'), { message: 'key shown' });
  const config = JSON.parse(view.container.querySelector('[data-testid="onb-key-value"] pre').textContent);
  assert.equal(config.mcpServers.mcpemails.headers.Authorization, 'Bearer mcpe_test_456');
  // That key is not a connection: the step waits for the app itself.
  await update({ ...p, status: baseStatus({ serverTime: later(10), credential: { exists: true, sinceReset: true, latestAt: later(5), scopes: null } }) });
  assert.equal(next, 0);
});

test('Qwen takes a key inside the JSON it imports', async (t) => {
  stubFetch(t, { '/api/api-keys': () => ({ status: 201, json: { rawKey: 'mcpe_test_789' } }) });
  const { view } = await render(t, AddToAiStep, props({ client: 'qwen', clientLabel: 'Qwen' }));
  await waitFor(() => view.container.querySelector('[data-testid="onb-key-ready"]'), { message: 'key shown' });
  const text = view.container.querySelector('[data-testid="onb-key-value"] pre').textContent;
  assert.equal(JSON.parse(text).mcpServers.mcpemails.headers.Authorization, 'Bearer mcpe_test_789');
  assert.ok(!view.container.textContent.includes('mcpe_YOUR_API_KEY'));
});

test('mainland China with no known app: the list of apps is open and swaps the app', async (t) => {
  stubFetch(t);
  const picked = [];
  const p = props({ client: 'other', clientLabel: 'your AI app', country: 'CN', onClientChange: (id) => picked.push(id) });
  const { view, update } = await render(t, AddToAiStep, p);
  const ids = [...view.container.querySelectorAll('[data-testid="onb-app-list"] [data-client]')].map((b) => b.getAttribute('data-client'));
  assert.deepEqual(ids, ['kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'trae']);
  await flush(() => view.container.querySelector('[data-client="kimi"]').click());
  assert.deepEqual(picked, ['kimi']);
  await update({ ...p, country: 'NO' });
  assert.equal(view.container.querySelector('[data-testid="onb-app-list"]'), null);
});

test('on a phone: a browser app keeps its button, a desktop app gets the email', async (t) => {
  stubFetch(t);
  const ua = Object.getOwnPropertyDescriptor(globalThis.navigator, 'userAgent');
  Object.defineProperty(globalThis.navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1' });
  t.after(() => { if (ua) Object.defineProperty(globalThis.navigator, 'userAgent', ua); else delete globalThis.navigator.userAgent; });
  const { view, update } = await render(t, AddToAiStep, props());
  assert.match(view.container.querySelector('[data-testid="onb-install-link"]').getAttribute('href'), /^https:\/\/claude\.ai\/customize\/connectors.*#no_universal_links$/);
  assert.ok(shows(view.container.querySelector('[data-testid="onb-phone-claude"]'), 'https://claude.ai/customize/connectors'));
  await update(props({ client: 'workbuddy', clientLabel: 'WorkBuddy' }));
  assert.ok(view.container.textContent.includes('Email me this link'));
  assert.equal(view.container.querySelector('[data-testid="onb-workbuddy-json"]'), null);
  await update(props({ client: 'gemini', clientLabel: 'Gemini' }));
  assert.ok(view.container.querySelector('[data-testid="onb-install-link"]'));
});

test('staging uses the configured endpoint for ChatGPT, Cursor and Claude fallbacks', async (t) => {
  stubFetch(t);
  const mcpUrl = 'https://eu-staging.mcpemails.com/api/mcp';
  const setup = client => props({ client, clientLabel: client, mcpUrl });
  const { view, update } = await render(t, AddToAiStep, setup('chatgpt'));
  assert.ok(view.container.querySelector('a[href="https://chatgpt.com/plugins"]'));
  assert.ok(view.container.textContent.includes('Add custom MCP server'));
  assert.ok(!view.container.textContent.includes('Any Mailbox'));
  assert.ok(view.container.textContent.includes(mcpUrl));
  await update(setup('cursor'));
  const config = view.container.querySelector('[data-testid="onb-config"] pre').textContent;
  assert.equal(JSON.parse(config).mcpServers.mcpemails.url, mcpUrl);
  await update(setup('claude'));
  assert.ok(view.container.textContent.includes('Add → Custom → Web'));
  assert.ok(view.container.querySelector('details[open] [data-testid="onb-url"]').textContent.includes(mcpUrl));
});

test('an API-key client gets a Standard key created and shown once in the header', async (t) => {
  const calls = stubFetch(t, {
    '/api/api-keys': () => ({ status: 201, json: { rawKey: 'mcpe_test_123' } }),
  });
  const { view } = await render(t, AddToAiStep, props({ client: 'cline', clientLabel: 'Cline' }));
  await waitFor(() => view.container.querySelector('[data-testid="onb-key-ready"]'), { message: 'key shown' });
  const created = calls.filter((c) => c.url === '/api/api-keys');
  assert.equal(created.length, 1);
  assert.deepEqual(created[0].body.scopes.sort(), ['manage:contacts', 'manage:drafts', 'read:email', 'search:email', 'send:email']);
  assert.ok(view.container.querySelector('[data-testid="onb-key-value"]').textContent.includes('Authorization: Bearer mcpe_test_123'));
});

test('the prompt step: Reply radar, Open Claude with the prompt typed in, the ladder, and timed help', async (t) => {
  const calls = stubFetch(t);
  const moves = [];
  const p = props({ step: 'first_prompt', goTo: (s) => moves.push(s) });
  const { view, update } = await render(t, FirstPromptStep, p);
  assert.ok(view.container.querySelector('[data-testid="onb-prompt"]').textContent.startsWith('Using MCPEmails, look at my inbox'));
  const open = new URL(view.container.querySelector('[data-testid="onb-open-client"]').getAttribute('href'));
  assert.equal(open.origin + open.pathname, 'https://claude.ai/new');
  assert.equal(open.searchParams.get('q'), view.container.querySelector('[data-testid="onb-prompt"] pre').textContent);
  assert.equal(view.container.querySelector('[data-testid="onb-ladder"]').getAttribute('data-rung'), '0');

  await update({ ...p, status: baseStatus({ handshake: { at: later(2), client: 'claude', clients: [] } }) });
  assert.deepEqual(moves, ['wait']);
  assert.equal(view.container.querySelector('[data-testid="onb-ladder"]').getAttribute('data-rung'), '2');
  await waitFor(() => calls.some((c) => c.body?.event === 'handshake_seen'), { message: 'handshake event' });

  await update({ ...p, status: baseStatus({ handshake: { at: later(2), client: 'claude', clients: [] }, firstCall: { at: later(9), tool: 'email_read' } }) });
  assert.deepEqual(moves, ['wait', 'it_works']);
});

test('a failed request from the AI app is not shown: it usually retries by itself', async (t) => {
  stubFetch(t);
  const p = props({ step: 'wait', goTo: () => {} });
  const { view } = await render(t, FirstPromptStep, {
    ...p,
    status: baseStatus({ handshake: { at: later(2), client: 'claude', clients: [] }, lastFailure: { at: later(3), code: 'invalid_params' } }),
  });
  assert.ok(view.container.querySelector('[data-testid="onb-ladder"]'));
  assert.equal(view.container.textContent.includes('did not work'), false);
  assert.equal(view.container.textContent.includes('could not read'), false);
});

test('the no-call help says to switch MCPEmails on in this chat', async (t) => {
  stubFetch(t);
  // A handshake 2 minutes before "now" on the server clock, and a wait that
  // started then too: the 60 s timer is long past.
  const realNow = Date.now;
  const start = realNow();
  t.after(() => { Date.now = realNow; });
  const p = props({ step: 'wait', status: baseStatus({ serverTime: new Date(start).toISOString(), handshake: { at: new Date(start).toISOString(), client: 'claude', clients: [] } }) });
  const { view } = await render(t, FirstPromptStep, p);
  Date.now = () => start + 120_000;
  await waitFor(() => view.container.querySelector('[data-testid="onb-help-no_call"]'), { timeout: 7000, message: 'no-call help' });
  assert.ok(view.container.querySelector('[data-testid="onb-help-no_call"]').textContent.includes('+ > Connectors'));
});

test('It works names the app that made the call, even when the chip says another', async (t) => {
  stubFetch(t, {});
  const { view } = await render(t, ItWorksStep, props({
    step: 'it_works',
    status: baseStatus({ firstCall: { at: T0, tool: 'email_search', client: 'chatgpt' } }),
  }));
  assert.equal(view.container.querySelector('[data-testid="onb-success"]').textContent, 'ChatGPT just searched your inbox.');
});

test('It works names the tool, offers nothing more to paste, then Done', async (t) => {
  const calls = stubFetch(t);
  let finished = 0;
  const { view } = await render(t, ItWorksStep, props({
    step: 'it_works',
    status: baseStatus({ firstCall: { at: T0, tool: 'email_read' } }),
    finish: () => { finished += 1; },
  }));
  assert.equal(view.container.querySelector('[data-testid="onb-success"]').textContent, 'Claude just read your inbox.');
  assert.equal(view.container.querySelectorAll('[data-testid="onb-draft-prompt"], [data-testid="onb-morning-prompt"], [data-testid="onb-optin"]').length, 0);
  await flush(() => view.container.querySelector('[data-testid="onb-finish"]').click());
  assert.equal(finished, 1);
  assert.equal(calls.some((c) => c.body?.action === 'morning_brief'), false);
});

// ── Flow B on It works (WP-H) ────────────────────────────────────────────────

const FLOW_B = {
  plan: 'free',
  createdAt: T0,
  firstCallAt: T0,
  summaryDismissedAt: null,
  graceNoteSeenAt: null,
  graceEndsAt: later(3 * 86400),
  inGrace: true,
  freeCap: 150,
  triedSecondInbox: false,
  inboxCaps: { free: 1, personal: 3, solo: 10 },
  prices: {
    personal: { monthlyCents: 900, yearlyCents: 8640 },
    solo: { monthlyCents: 1500, yearlyCents: 14400 },
  },
};

function itWorks(overrides = {}) {
  return props({
    step: 'it_works',
    status: baseStatus({ firstCall: { at: T0, tool: 'email_read' }, inboxes: { count: 1, sinceReset: 1, items: [{ id: 'i1', address: 'me@gmail.com' }] } }),
    userEmail: 'me@gmail.com',
    flowB: FLOW_B,
    ...overrides,
  });
}

test('B1: at the Free inbox cap the second-inbox card opens the dashboard upgrade panel', async (t) => {
  const calls = stubFetch(t);
  const finishedWith = [];
  let started = 0;
  const { view } = await render(t, ItWorksStep, itWorks({ finish: (href) => { finishedWith.push(href); }, startSecondInbox: () => { started += 1; } }));
  const card = await waitFor(() => view.container.querySelector('[data-testid="onb-second-inbox"]'), { message: 'card (lazy)' });
  assert.equal(card.getAttribute('data-at-cap'), 'true');
  assert.ok(card.textContent.includes('Most people connect a second inbox'));
  await flush(() => view.container.querySelector('[data-testid="onb-second-inbox-open"]').click());
  assert.deepEqual(finishedWith, ['/dashboard/inboxes?connect=second_inbox']);
  assert.equal(started, 0);
  const events = calls.filter((c) => c.body?.action === 'flow_b').map((c) => c.body.event);
  assert.ok(events.includes('second_inbox_prompt_clicked'));
});

test('B1: below the cap the card reopens the inbox step', async (t) => {
  stubFetch(t);
  let started = 0;
  const { view } = await render(t, ItWorksStep, itWorks({
    flowB: { ...FLOW_B, inboxCaps: { ...FLOW_B.inboxCaps, free: 3 } },
    startSecondInbox: () => { started += 1; },
  }));
  const open = await waitFor(() => view.container.querySelector('[data-testid="onb-second-inbox-open"]'), { message: 'card (lazy)' });
  await flush(() => open.click());
  assert.equal(started, 1);
});

test('B1: a workspace with two inboxes gets no second-inbox card', async (t) => {
  stubFetch(t);
  const two = itWorks();
  two.status.inboxes = { count: 2, sinceReset: 1, items: [{ id: 'i1', address: 'me@gmail.com' }, { id: 'i2', address: 'me@work.example' }] };
  const { view } = await render(t, ItWorksStep, two);
  await waitFor(() => view.container.querySelector('[data-plan-summary="onboarding"]'), { message: 'Flow B loaded (lazy)' });
  assert.equal(view.container.querySelectorAll('[data-testid="onb-second-inbox"]').length, 0);
});

test('B2: plan summary, monthly first, annual beside it, Continue on Free hides it', async (t) => {
  const calls = stubFetch(t);
  const { view } = await render(t, ItWorksStep, itWorks());
  const card = await waitFor(() => view.container.querySelector('[data-plan-summary="onboarding"]'), { message: 'card shown (lazy)' });
  assert.ok(card.textContent.includes('Unlimited until'));
  assert.ok(card.textContent.includes('Charged today. Cancel any time. 14-day refund.'));
  assert.equal(card.getAttribute('data-plan-summary-recommended'), 'none', 'a consumer who never tried a second inbox gets no badge');
  const personal = card.querySelector('[data-plan-summary-plan="personal"]');
  assert.equal(personal.getAttribute('data-plan-summary-interval'), 'month');
  assert.ok(personal.getAttribute('href').includes('plan=personal&interval=month'));
  assert.ok(card.textContent.includes('$9/mo'));
  await flush(() => card.querySelector('[data-testid="plan-summary-interval-year"]').click());
  const annual = view.container.querySelector('[data-plan-summary-plan="personal"]');
  assert.ok(annual.getAttribute('href').includes('interval=year'));
  assert.ok(view.container.querySelector('[data-plan-summary="onboarding"]').textContent.includes('$86.40/yr'));
  await flush(() => view.container.querySelector('[data-testid="plan-summary-free"]').click());
  assert.equal(view.container.querySelectorAll('[data-plan-summary="onboarding"]').length, 0);
  const clicked = calls.find((c) => c.body?.event === 'plan_summary_clicked');
  assert.equal(clicked.body.plan, 'free');
});

test('B2: a work domain is recommended Pro; nothing Flow B shows with convert off', async (t) => {
  stubFetch(t);
  const work = itWorks({ userEmail: 'ops@acme-widgets.example' });
  work.status.inboxes.items = [{ id: 'i1', address: 'ops@acme-widgets.example' }];
  const { view } = await render(t, ItWorksStep, work);
  const workCard = await waitFor(() => view.container.querySelector('[data-plan-summary="onboarding"]'), { message: 'card shown (lazy)' });
  assert.equal(workCard.getAttribute('data-plan-summary-recommended'), 'solo');
  const off = await render(t, ItWorksStep, itWorks({ variant: { flow: 'new', convert: 'off' } }));
  assert.equal(off.view.container.querySelectorAll('[data-plan-summary], [data-testid="onb-second-inbox"]').length, 0);
});
