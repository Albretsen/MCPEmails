// npm run test:phone-companion. The launch mechanics have separate tests.
// Here, clicking the control simulates a completed leave-and-return cycle.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= window;
window.HTMLElement.prototype.scrollIntoView ??= function scrollIntoView() {};
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const { createElement: h } = await import('react');
const { supportsSetupAssistant, watchReturn } = await import('../phone/continue-setup.mjs');
let launch;
mock.module(new URL('../phone/continue-setup.mjs', import.meta.url).href, {
  namedExports: {
    supportsSetupAssistant, watchReturn,
    setupLink: async (_platform, props) => { launch = props; return '#app'; },
  },
});

const { default: AppLocaleProvider } = await import('../i18n/AppLocaleProvider.jsx');
const { default: OnboardingLocaleProvider } = await import('../i18n/OnboardingLocaleProvider.jsx');
const { SetupContinuation } = await import('./SetupContinuation.jsx');
const { rememberConnectResume } = await import('../../src/lib/connect/resume.ts');
const { DashboardApp } = await import('./App.jsx');
const { ClientGuideModal, MCP_CLIENTS } = await import('./Pages.jsx');
const { InboxStep } = await import('../onboarding/steps/InboxStep.jsx');
const { AddToAiStep } = await import('../onboarding/steps/AddToAiStep.jsx');
const { useOnboardingStatus } = await import('../onboarding/useOnboardingStatus.js');
const dashboard = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default;

const noop = () => {};
const workspaceId = 'ws-1';
const userId = 'user-1';
const mcpUrl = 'https://example.test/api/mcp';
const inbox = { id: 'box-1', address: 'me@example.org', provider: 'imap', calls: 0, service: 'generic', status: 'active' };
const status = {
  workspaceId, viewerId: userId, serverTime: '2026-10-26T12:00:00.000Z',
  inboxes: { items: [], count: 0, sinceReset: 0 },
  credential: { exists: false, sinceReset: false, latestAt: null },
  handshake: { at: null, client: null, clients: [] }, firstCall: { at: null, tool: null },
};
const newest = { id: inbox.id, createdAt: '2026-10-26T12:05:00.000Z' };
const connected = { ...status, newestActiveInbox: newest, inboxes: { items: [inbox], count: 1, sinceReset: 1 } };
const setup = { surface: 'setup', userId, workspaceId, canAddInbox: true, refresh: noop };
const option = '[data-continue-in-app]';
const field = '[data-testid="onb-email"]';
const click = node => flush(() => node.click());
async function returnFromApp(node) {
  const toggle = node.querySelector('[aria-expanded]');
  if (toggle.getAttribute('aria-expanded') === 'false') await click(toggle);
  const link = node.querySelector('a[target="_blank"]');
  assert.ok(link, 'the original web form stays in this tab');
  link.addEventListener('click', event => event.preventDefault(), { once: true });
  await flush(() => {
    link.click();
    window.dispatchEvent(new window.Event('pagehide'));
    window.dispatchEvent(new window.Event('pageshow'));
  });
}
async function type(input, text) {
  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
async function render(t, element) {
  const view = await mount(element);
  t.after(view.unmount);
  return {
    ...view, q: selector => view.container.querySelector(selector),
    count: () => view.container.querySelectorAll(option).length,
  };
}
const original = process.env.NEXT_PUBLIC_APP_ENV;
test.before(() => { process.env.NEXT_PUBLIC_APP_ENV = 'staging'; });
test.after(() => {
  if (original === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
  else process.env.NEXT_PUBLIC_APP_ENV = original;
});
let answer;
test.beforeEach(t => {
  window.localStorage.clear();
  t.mock.property(globalThis, 'navigator', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148', maxTouchPoints: 5,
  });
  answer = status;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url !== '/api/onboarding/status') return Response.json({});
    const result = await answer;
    if (options?.headers?.['x-mcpemails-inbox-return'] === '1') return Response.json(result);
    return Response.json({ ...result, newestActiveInbox: undefined });
  });
});

function SetupInbox({ initialStatus = status, ...props }) {
  const live = useOnboardingStatus(initialStatus);
  return h(OnboardingLocaleProvider, null,
    h('output', null, live.status.workspaceId + '/' + live.status.inboxes.count),
    h(InboxStep, { ...live, step: 'inbox', goTo: noop, goNext: noop, ...props }));
}
const newInbox = (props, value = setup) => h(SetupContinuation.Provider, { value }, h(SetupInbox, props));

test('new setup leaves the web address field first and stops offering a switch after any typing', async t => {
  const { q, count } = await render(t, newInbox());
  assert.equal(count(), 1);
  assert.equal(q(option).dataset.continueInApp, 'inbox');
  assert.equal(q(option).closest('form') === null, true);
  assert.ok(q(field).compareDocumentPosition(q(option)) & Node.DOCUMENT_POSITION_FOLLOWING);
  await type(q(field), 'a');
  assert.equal(q(field).value, 'a');
  assert.equal(count(), 0);
  await type(q(field), '');
  assert.equal(count(), 0);
});

test('no handoff outside dashboard setup, on a second surface, at cap, or in a provider, chat or app task', async t => {
  const { count, update } = await render(t, newInbox({}, null));
  assert.equal(count(), 0);
  for (const value of [{ ...setup, surface: 'guide' }, { ...setup, canAddInbox: false }]) {
    await update(newInbox({}, value));
    assert.equal(count(), 0);
  }
  for (const props of [{ status: { ...status, workspaceId: 'ws-2' } }, { provider: 'gmail' }, { onProof: noop }, { returnTo: '/onboarding/mobile/inbox' }]) {
    await update(newInbox(props));
    assert.equal(count(), 0);
  }
});

test('a return only updates onboarding and advances with a newly active inbox in the same workspace', async t => {
  const steps = [];
  const { q } = await render(t, newInbox({ goTo: step => steps.push(step) }));
  for (answer of [status, { ...connected, workspaceId: 'ws-2' }, { ...connected, viewerId: 'other' },
    { ...status, inboxes: { items: [{ ...inbox, status: 'error' }], count: 1 } }]) {
    await returnFromApp(q(option));
    assert.equal(q('output').textContent, 'ws-1/0');
    assert.deepEqual(steps, []);
  }
  answer = connected;
  await returnFromApp(q(option));
  assert.equal(q('output').textContent, 'ws-1/1');
  assert.deepEqual(steps, ['add_to_ai']);
});

test('a failed initial inbox read followed by a cancelled handoff never treats old inboxes as new', async t => {
  const goTo = t.mock.fn();
  const { q, count } = await render(t, newInbox({ goTo }));
  for (const createdAt of ['2026-10-20T12:00:00.000Z', status.serverTime, undefined]) {
    answer = { ...connected, newestActiveInbox: { id: inbox.id, createdAt } };
    await returnFromApp(q(option));
    assert.equal(count(), 1);
    assert.equal(q('output').textContent, 'ws-1/0');
    assert.equal(goTo.mock.callCount(), 0);
  }
});

test('a truncated setup snapshot only resumes for a newly created active inbox, including the twelfth', async t => {
  const items = Array.from({ length: 10 }, (_, i) => ({ ...inbox, id: 'box-' + i }));
  const initialStatus = { ...status, inboxes: { items, count: 11, sinceReset: 11 } };
  const fresh = { ...status, inboxes: { items, count: 12, sinceReset: 12 } };
  const props = { initialStatus, secondInbox: true, goTo: t.mock.fn() };
  const { q } = await render(t, newInbox(props));
  for (answer of [
    fresh,
    { ...fresh, newestActiveInbox: { id: 'box-11', createdAt: '2026-10-26T11:55:00.000Z' } },
    { ...fresh, newestActiveInbox: { id: 'box-12', createdAt: 'malformed' } },
    { ...fresh, newestActiveInbox: newest },
  ]) {
    await returnFromApp(q(option));
    assert.equal(q('output').textContent, 'ws-1/11');
    assert.equal(props.goTo.mock.callCount(), 0);
  }
  answer = { ...fresh, newestActiveInbox: { ...newest, id: 'box-12' } };
  await returnFromApp(q(option));
  assert.equal(q('output').textContent, 'ws-1/12');
  assert.deepEqual(props.goTo.mock.calls.map(call => call.arguments), [['it_works']]);
});

for (const change of ['edit', 'account switch', 'newer launch']) {
  test('a late status response after ' + change + ' cannot replace shared status or discard a web form', async t => {
    const props = { goTo: t.mock.fn() };
    const { q, update } = await render(t, newInbox(props));
    const request = Promise.withResolvers();
    answer = request.promise;
    await returnFromApp(q(option));
    if (change === 'edit') await type(q(field), 'ada');
    if (change === 'account switch') await update(newInbox(props, { ...setup, userId: 'other' }));
    if (change === 'newer launch') {
      answer = status;
      await returnFromApp(q(option));
    }
    await flush(() => request.resolve(connected));
    assert.equal(q('output').textContent, 'ws-1/0');
    assert.equal(q(field).value, change === 'edit' ? 'ada' : '');
    assert.equal(props.goTo.mock.callCount(), 0);
  });
}

test('existing users get the correct assistant in the active inbox guide, never for parked inboxes', async t => {
  const refresh = t.mock.fn();
  const guide = (box, client = 'muse') => h(SetupContinuation.Provider, { value: { ...setup, surface: 'guide', refresh } },
    h(AppLocaleProvider, null, h(ClientGuideModal, {
      client: MCP_CLIENTS.find(c => c.k === client), mcpUrl, inbox: box, onClose: noop, onGoToKeys: noop,
    })));
  const { q, count, update } = await render(t, guide(inbox));
  assert.equal(count(), 1);
  assert.equal(launch.assistant, 'muse');
  const firstAction = () => q('[data-install-action] :is(button, a)')?.tagName;
  assert.equal(firstAction(), 'A', 'web action is first, before the prompt to copy');
  await returnFromApp(q(option));
  assert.equal(refresh.mock.callCount(), 1);
  await update(guide(inbox, 'chatgpt'));
  assert.equal(count(), 0, 'a new custom ChatGPT connection needs desktop web');
  await update(guide({ ...inbox, parked: true }));
  assert.equal(count(), 0);
  assert.equal(firstAction(), 'BUTTON', 'preserves original order without an app option');
  await update(guide(inbox));
  const link = q('[data-install-action] a');
  link.addEventListener('click', event => event.preventDefault());
  await click(link);
  assert.equal(count(), 0);
  assert.equal(firstAction(), 'A', 'no layout shift after choosing web');
});

test('assistant setup preserves the web action and restricts continuation to matching mobile guides', async t => {
  const panel = (client, current = connected) => h(SetupContinuation.Provider, { value: setup },
    h(OnboardingLocaleProvider, null, h(AddToAiStep, {
      step: 'add_to_ai', status: current, setPolling: noop, goNext: noop, client, clientLabel: client, mcpUrl,
    })));
  const { q, count, update } = await render(t, panel('claude', status));
  assert.equal(count(), 0);
  await update(panel('gemini'));
  assert.equal(count(), 0);
  await update(panel('chatgpt'));
  assert.equal(count(), 0, 'custom plugin creation is desktop-first');
  for (const client of ['muse', 'claude']) {
    await update(panel(client));
    assert.equal(count(), 1);
    assert.equal(launch.assistant, client);
    assert.equal(q(option).dataset.continueInApp, 'assistant');
    assert.ok(q('[data-testid="onb-install-link"]').compareDocumentPosition(q(option)) & Node.DOCUMENT_POSITION_FOLLOWING);
    assert.ok(q(option).compareDocumentPosition(q('details')) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
  const link = q('[data-testid="onb-install-link"]');
  assert.ok(link.href.startsWith('https://claude.ai/'));
  link.addEventListener('click', event => event.preventDefault());
  await click(link);
  assert.equal(count(), 0);
});

async function dashboardConnect(t, initial = {}) {
  const dashboardView = (props = {}) => h(AppLocaleProvider, null, h(DashboardApp, {
    initialRoute: 'inboxes', user: { id: userId, displayName: 'Ada', email: 'ada@example.test', initials: 'A' },
    workspace: { id: workspaceId, slug: 'example', plan: 'pro', displayName: 'Example', isOwner: true },
    activeWorkspaceId: workspaceId, mcpUrl, userRole: 'owner', storesAvailable: true,
    planLimits: { maxInboxes: 10, historyDays: 90 }, stripePrices: {}, overviewStats: {}, activityFeed: [],
    inboxesReadAt: status.serverTime, inboxes: [inbox], apiKeys: [], usageData: {}, auditLog: [], members: [], pendingInvites: [], ...props,
  }));
  const { q, count, update, container } = await render(t, dashboardView(initial));
  const open = [...container.querySelectorAll('button')].find(b => b.textContent.trim() === dashboard.inboxes.connectInbox);
  await click(open);
  return { q, count, update: props => update(dashboardView(props)) };
}

test('a resumed form does not offer the app, including after the user dismisses the resume hint', async t => {
  rememberConnectResume(window.localStorage, { account: 'ada@example.test', workspace: workspaceId },
    { address: 'me@icloud.com', kind: 'icloud', reason: 'password' });
  const { q, count } = await dashboardConnect(t);
  assert.equal(count(), 0);
  await click(q('.connect-forget'));
  assert.equal(count(), 0);
});

test('dashboard ignores an old owned inbox after an empty initial read', async t => {
  const { q, count } = await dashboardConnect(t, { inboxes: [] });
  answer = { ...connected, newestActiveInbox: { id: inbox.id, createdAt: '2026-10-25T12:00:00.000Z' } };
  await returnFromApp(q(option));
  assert.equal(count(), 1);
  assert.ok(q('#cm-start-email'));
});

test('dashboard only closes after a new active inbox is confirmed', async t => {
  const { q, count } = await dashboardConnect(t);
  answer = connected;
  await returnFromApp(q(option));
  assert.equal(count(), 1);
  answer = { ...connected, newestActiveInbox: { ...newest, id: 'new' }, inboxes: { items: [inbox, { ...inbox, id: 'new' }], count: 2 } };
  await returnFromApp(q(option));
  assert.equal(count(), 0);
  assert.equal(q('#cm-start-email') === null, true);
});

test('dashboard confirms an eleventh inbox outside the display list, never on a count or account change alone', async t => {
  const items = Array.from({ length: 10 }, (_, i) => ({ ...inbox, id: 'box-' + i, address: i + '@example.org' }));
  const { q, count } = await dashboardConnect(t, { inboxes: items, planLimits: { maxInboxes: 20 } });
  const fresh = { ...status, inboxes: { items, count: 11 }, newestActiveInbox: { ...newest, id: 'box-11' } };
  for (answer of [
    { ...fresh, viewerId: 'other' },
    { ...fresh, newestActiveInbox: undefined },
    { ...fresh, newestActiveInbox: newest },
  ]) {
    await returnFromApp(q(option));
    assert.equal(count(), 1);
  }
  answer = fresh;
  await returnFromApp(q(option));
  assert.equal(count(), 0);
  assert.equal(q('#cm-start-email') === null, true);
});

test('dashboard connect binds the active account and workspace, limits roles and leaves web setup primary', async t => {
  const { q, count, update } = await dashboardConnect(t);
  assert.equal(count(), 1);
  assert.equal(launch.userId, userId);
  assert.equal(launch.workspaceId, workspaceId);
  for (const props of [{ userRole: 'member' }, { taskView: true }, { repairId: inbox.id },
    { storesAvailable: false }, { activeWorkspaceId: 'other' }]) {
    await update(props);
    assert.equal(count(), 0);
  }
  await update({ userRole: 'admin' });
  assert.equal(count(), 1);
  await type(q('#cm-start-email'), 'a');
  assert.equal(q('#cm-start-email').value, 'a');
  await type(q('#cm-start-email'), '');
  assert.equal(count(), 0);
});
