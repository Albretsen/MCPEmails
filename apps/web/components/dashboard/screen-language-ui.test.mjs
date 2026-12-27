// ---------------------------------------------------------------------------
// Dashboard screens where English was once written into the component: the
// Workflows page, the signature editor, the recent calls, the sidebar, the
// signed-in devices and the workspace name.
//
// Run with: npm run test:screen-language-ui
//
// The Chinese here is not the real translation (npm run test:i18n-de and
// test:app-locale check that every language has every text). It is the English
// catalog with each text marked, so a sentence that does not come from the
// catalog stands out: it is the one without the mark.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

const window = installDom();
window.HTMLElement.prototype.scrollIntoView ??= function scrollIntoView() {};

const { NextIntlClientProvider } = await import('next-intl');
const { ToastProvider } = await import('./Toast.jsx');
const { DashboardDataProvider } = await import('./data/dashboardData.jsx');
const { WorkflowsPage, OverviewPage, SecurityPage, SettingsPage, planDisplayName } = await import('./Pages.jsx');
const { SkeletonDashboardShell } = await import('./Skeletons.jsx');
const { default: SignatureRichEditor } = await import('./SignatureRichEditor.jsx');
const { CommandPalette } = await import('./CommandPalette.jsx');
const { Sidebar, Topbar } = await import('./Sidebar.jsx');
const { workflowRoutineCopy, WORKFLOW_ROUTINES } = await import('./workflow-routines-copy.mjs');

const english = {
  dashboard: (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default,
  dashboardChrome: (await import('../../messages/en/dashboardChrome.json', { with: { type: 'json' } })).default,
};

const MARK = '※';
/** Marks every run of text, so the words inside a <tag> carry the mark too. */
const mark = (node) => (typeof node === 'string'
  ? node.replace(/(^|>)([^<>]+)/g, `$1${MARK}$2`)
  : Object.fromEntries(Object.entries(node).map(([key, value]) => [key, mark(value)])));
const CATALOGS = { en: english, zh: mark(english) };

async function render(t, locale, element) {
  const view = await mount(createElement(NextIntlClientProvider, { locale, messages: CATALOGS[locale] },
    createElement(DashboardDataProvider, { workspaceId: 'ws-0001' }, createElement(ToastProvider, null, element))));
  t.after(() => view.unmount());
  return view.container;
}

/** Every text and label a person can meet inside `root`. */
function textsOf(root) {
  const texts = [];
  const walker = document.createTreeWalker(root, window.NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.nodeValue);
  for (const el of root.querySelectorAll('*')) {
    for (const name of ['title', 'aria-label', 'placeholder', 'alt']) {
      if (el.hasAttribute(name)) texts.push(el.getAttribute(name));
    }
  }
  return texts.map((text) => text.trim()).filter(Boolean);
}

/** What is on screen without the mark, apart from `known`: data, not words. */
const unmarked = (root, known = []) => textsOf(root).filter((text) => !text.startsWith(MARK) && !known.includes(text));

function stubFetch(t, answer) {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const { ok = true, status = 200, body = {} } = answer(String(url), init) ?? {};
    return { ok, status, json: async () => body };
  };
  t.after(() => { globalThis.fetch = previous; });
}

const run = (overrides) => ({
  id: `run-${overrides.operation}-${overrides.status}`, total: 200, processed: 40, succeeded: 40, failed: 0,
  cancelRequestedAt: null, createdAt: '2026-10-16T08:00:00.000Z', completedAt: null, errorCode: null, inbox: 'work@acme.com',
  ...overrides,
});
const RUNS = [
  run({ operation: 'move_batch', status: 'running' }),
  run({ operation: 'flag', status: 'cancelling', failed: 3 }),
  run({ operation: 'search_and_move', status: 'completed' }),
  run({ operation: 'move_batch', status: 'completed_with_errors' }),
  run({ operation: 'move_batch', status: 'cancelled_partial' }),
  run({ operation: 'move_batch', status: 'failed' }),
];

test('Workflows: nothing on the page is English on its own, runs in every state included', async (t) => {
  stubFetch(t, (url) => (url.startsWith('/api/workflows/runs') ? { body: { runs: RUNS } } : {}));
  const page = await render(t, 'zh', createElement(WorkflowsPage, { mcpUrl: 'https://mcpemails.com/api/mcp', userRole: 'viewer' }));
  await waitFor(() => page.textContent.includes('work@acme.com'), { message: 'the runs' });

  const routines = Object.values(workflowRoutineCopy('zh')).flatMap(({ title, prompt }) => [title, prompt]);
  const started = new Date(RUNS[0].createdAt).toLocaleString('zh');
  assert.deepEqual(unmarked(page, [...routines, 'work@acme.com', started]), []);

  const rows = [...page.querySelectorAll('tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent));
  const { operation, status } = CATALOGS.zh.dashboard.workflows.bulkRuns;
  assert.deepEqual(rows.map((cells) => cells[0]), RUNS.map((r) => operation[r.operation]));
  assert.deepEqual(rows.map((cells) => cells[3]), RUNS.map((r) => status[r.status]));
});

test('Workflows: English reads as before, and a run we have no word for shows its own name', async (t) => {
  stubFetch(t, (url) => (url.startsWith('/api/workflows/runs')
    ? { body: { runs: [RUNS[1], run({ operation: 'purge_spam', status: 'on_hold' })] } } : {}));
  const page = await render(t, 'en', createElement(WorkflowsPage, { mcpUrl: 'https://mcpemails.com/api/mcp', userRole: 'owner' }));
  await waitFor(() => page.textContent.includes('work@acme.com'), { message: 'the runs' });
  const rows = [...page.querySelectorAll('tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent));
  assert.equal(rows[0][0], 'Flag');
  assert.equal(rows[0][2], '40 / 200 processed · 40 changed · 3 failed');
  assert.equal(rows[0][3], 'Cancelling');
  assert.equal(rows[0][5], 'Stopping…');
  assert.deepEqual([rows[1][0], rows[1][2], rows[1][3]], ['Purge spam', '40 / 200 processed · 40 changed', 'On hold']);
  assert.match(page.textContent, /Use them your way\. Copy a routine into your agent today\. .* directly from https:\/\/mcpemails\.com\/api\/mcp\./);
});

test('Workflows: the button copies the prompt that is on screen', async (t) => {
  stubFetch(t, () => ({ body: { runs: [] } }));
  const copied = [];
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { copied.push(text); } } });
  const page = await render(t, 'en', createElement(WorkflowsPage, { mcpUrl: 'https://mcpemails.com/api/mcp', userRole: 'owner' }));
  const cards = [...page.querySelectorAll('.workflow-card')];
  assert.equal(cards.length, WORKFLOW_ROUTINES.length);
  for (const card of cards) await flush(() => card.querySelector('button').click());
  assert.deepEqual(copied, cards.map((card) => card.querySelector('.workflow-prompt').textContent));
  assert.deepEqual(copied, WORKFLOW_ROUTINES.map(({ id }) => workflowRoutineCopy('en')[id].prompt));
  assert.ok(document.body.textContent.includes('Workflow prompt copied.'));
});

const EDITOR = CATALOGS.zh.dashboard.inboxes.detail.signature;

async function editor(t, locale = 'zh') {
  const box = await render(t, locale, createElement(SignatureRichEditor, { inboxId: 'ib1', initialHtml: '', initialText: '' }));
  await waitFor(() => box.querySelector('.sig-toolbar'), { message: 'the toolbar' });
  return box;
}

test('signature editor: every button of the toolbar has its label from the catalog', async (t) => {
  const box = await editor(t);
  const toolbar = box.querySelector('.sig-toolbar');
  assert.equal(toolbar.getAttribute('aria-label'), EDITOR.toolbar.label);
  const glyphs = ['B', 'I', 'U', 'H', '•', '1.', '⇤', '⇥⇤', '⇥', '🔗', 'A', '🖼'];
  assert.deepEqual(unmarked(toolbar, glyphs), []);
  const { label: _toolbar, ...buttons } = EDITOR.toolbar;
  const titles = [...toolbar.querySelectorAll('[title]')].map((el) => el.getAttribute('title'));
  assert.deepEqual(titles.toSorted(), Object.values(buttons).toSorted(), 'one label per button, none left over');
});

test('signature editor: a refused link or picture is explained in the language on screen', async (t) => {
  const box = await editor(t);
  const button = (label) => box.querySelector(`[title="${label}"]`);
  const complaint = () => box.querySelector('.sig-editor-error')?.textContent;

  const asked = [];
  window.prompt = (question) => { asked.push(question); return 'ftp://example.com'; };
  await flush(() => button(EDITOR.toolbar.link).click());
  assert.deepEqual(asked, [EDITOR.linkPrompt]);
  assert.equal(complaint(), EDITOR.linkInvalid);

  const input = box.querySelector('input[type="file"]');
  const pick = async (file) => {
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await flush(() => input.dispatchEvent(new window.Event('change', { bubbles: true })));
  };
  await pick({ type: 'text/plain', size: 10 });
  assert.equal(complaint(), EDITOR.imageType);
  await pick({ type: 'image/png', size: 5 * 1024 * 1024 });
  assert.equal(complaint(), EDITOR.imageTooLarge);

  const picture = new window.File(['x'], 'logo.png', { type: 'image/png' });
  globalThis.FormData = window.FormData;
  stubFetch(t, () => ({ ok: false, status: 500 }));
  await pick(picture);
  await waitFor(() => complaint() === EDITOR.imageFailed, { message: 'the failed upload' });
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await pick(picture);
  await waitFor(() => complaint() === EDITOR.imageFailedRetry, { message: 'the broken connection' });
});

test('recent calls: the age is written here, in the language on screen, from the moment the server sends', async (t) => {
  const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const activity = [
    { id: 'a1', tool: 'email_read', account: 'work@acme.com', createdAt: ago(0), ok: true },
    { id: 'a2', tool: 'email_read', account: null, createdAt: ago(5), ok: true },
    { id: 'a3', tool: 'draft', account: null, createdAt: ago(3 * 60), ok: false },
    { id: 'a4', tool: 'draft', account: null, createdAt: ago(25 * 60), ok: true },
    { id: 'a5', tool: 'draft', account: null, createdAt: ago(3 * 24 * 60), ok: true },
  ];
  stubFetch(t, () => ({}));
  for (const [locale, expected] of [
    ['en', ['just now', '5m ago', '3h ago', 'yesterday', '3d ago']],
    ['zh', ['※just now', '※5m ago', '※3h ago', '※yesterday', '※3d ago']],
  ]) {
    const page = await render(t, locale, createElement(OverviewPage, {
      inboxes: [{ id: 'ib1', address: 'work@acme.com', provider: 'imap', status: 'active' }],
      apiKeys: [], activity, stats: { callsToday: 2, callsThisMonth: 9 }, usageData: { dailyCounts: [] },
      planLimits: { maxInboxes: 5, historyDays: 30, maxMembers: 3 }, mcpUrl: 'https://mcpemails.com/api/mcp', userRole: 'owner',
    }));
    assert.deepEqual([...page.querySelectorAll('.act-row .time')].map((el) => el.textContent), expected, locale);
  }
});

test('the navigation has a translated name, and Workflows has one name in the menu, above the page and in search', async (t) => {
  stubFetch(t, () => ({}));
  const bar = await render(t, 'zh', createElement(Sidebar, {
    route: 'overview', setRoute() {}, counts: {}, isOpen: false, onClose() {},
    user: { displayName: 'Ada', email: 'ada@acme.com', initials: 'A', id: 'u-0001' },
    workspace: { id: 'ws-0001', slug: 'acme', plan: 'free', displayName: 'Acme', isOwner: true },
  }));
  assert.equal(bar.querySelector('#dashboard-sidebar').getAttribute('aria-label'), CATALOGS.zh.dashboardChrome.sidebar.navigationLabel);

  const { navWorkflows } = CATALOGS.zh.dashboardChrome.sidebar;
  const top = await render(t, 'zh', createElement(Topbar, { route: 'workflows', workspace: { displayName: 'Acme' } }));
  assert.equal(top.querySelector('.crumbs .here').textContent, navWorkflows);

  const opened = [];
  const palette = await render(t, 'zh', createElement(CommandPalette, { open: true, onClose() {}, setRoute: (id) => opened.push(id) }));
  assert.deepEqual(unmarked(palette, ['esc', '↑', '↓', '↵']), []);
  const entry = [...palette.querySelectorAll('.cmdk-item')].find((el) => el.textContent.includes(navWorkflows));
  await flush(() => entry.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })));
  assert.deepEqual(opened, ['workflows']);
});

test('signed-in devices: a device without a name and every notice follow the language, a real name stays', async (t) => {
  const { security } = CATALOGS.zh.dashboard;
  const session = (id, browser, os) => ({ id, browser, os, ip: null, isCurrent: id === 's0', createdAt: null, lastActiveAt: null });
  const sessions = [
    session('s0', 'Chrome', 'macOS'), session('s1', 'Unknown client', 'Unknown OS'),
    session('s2', 'API client', 'Unknown OS'), session('s3', 'Browser', 'Windows'),
  ];
  let answer;
  stubFetch(t, (url, init) => (init?.method === 'DELETE' ? answer : { body: url === '/api/security/sessions' ? { sessions } : {} }));
  const page = await render(t, 'zh', createElement(SecurityPage, { auditLog: { entries: [], total: 0 }, userRole: 'viewer' }));
  const rows = () => [...page.querySelectorAll('tbody tr')].filter((row) => row.textContent.includes('–'));
  await waitFor(() => rows().length === 4, { message: 'the devices' });

  const { unknownClient, unknownOs, apiClient, browser } = security.deviceLabel;
  assert.deepEqual(rows().map((row) => row.cells[0].textContent),
    ['ChromemacOS', unknownClient + unknownOs, apiClient + unknownOs, `${browser}Windows`]);
  assert.deepEqual(unmarked(page, ['Chrome', 'macOS', 'Windows', '–']), []);

  const signOut = (row) => flush(() => rows()[row].querySelector('button').click());
  const said = (text) => waitFor(() => document.body.textContent.includes(text), { message: text });
  assert.equal(rows()[1].querySelector('button').textContent, security.revoke);
  answer = { ok: false, status: 500 };
  await signOut(1);
  await said(security.errRevoke);
  assert.equal(rows().length, 4);
  answer = {};
  await signOut(1);
  await said(security.revoked);
  assert.equal(rows().length, 3);
});

test('workspace name: an empty, a too long, a refused and a saved name are each answered in the language on screen', async (t) => {
  const { workspace: words } = CATALOGS.zh.dashboard.settings;
  let answer = { ok: false, status: 500 };
  const sent = [];
  stubFetch(t, (url, init) => {
    if (init?.method !== 'PATCH') return {};
    sent.push(JSON.parse(init.body).displayName);
    return answer;
  });
  const page = await render(t, 'zh', createElement(SettingsPage, {
    user: { displayName: 'Ada', email: 'ada@acme.com' }, userRole: 'owner', stripePrices: {},
    workspace: { id: 'ws-0001', slug: 'acme', plan: 'free', displayName: 'Acme', isOwner: true },
  }));
  const field = page.querySelector('#settings-workspace-name');
  const save = [...field.closest('.card').querySelectorAll('button')].at(-1);
  const saveAs = async (name, notice) => {
    await flush(() => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, name);
      field.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await flush(() => save.click());
    await waitFor(() => document.body.textContent.includes(notice), { message: notice });
  };
  await saveAs('  ', words.errEmpty);
  await saveAs('x'.repeat(61), words.errTooLong);
  assert.deepEqual(sent, []);
  await saveAs('Acme AS', words.errSaveFailed);
  answer = {};
  await saveAs('Acme AS', words.updated);
  assert.deepEqual(sent, ['Acme AS', 'Acme AS']);
});

test('a plan given free of charge says so in the language on screen', async (t) => {
  stubFetch(t, () => ({}));
  const workspace = { id: 'ws-0001', slug: 'acme', plan: 'pro', displayName: 'Acme', isOwner: true, compedScale: true };
  const settings = createElement(SettingsPage, { user: { displayName: 'Ada', email: 'ada@acme.com' }, userRole: 'owner', stripePrices: {}, workspace });
  const plan = `${planDisplayName('pro')} (comped)`;
  assert.ok((await render(t, 'en', settings)).textContent.includes(`${plan} plan`));
  assert.ok((await render(t, 'zh', settings)).textContent.includes(`${MARK}${MARK}${plan} plan`), 'both the plan and its note come from the catalog');
});

test('the loading screen has the name it is given, so a screen reader does not hear English', async (t) => {
  const shell = await render(t, 'zh', createElement(SkeletonDashboardShell, { label: CATALOGS.zh.dashboardChrome.app.loading }));
  assert.deepEqual(unmarked(shell), []);
  assert.ok(textsOf(shell).includes(CATALOGS.zh.dashboardChrome.app.loading));
});
