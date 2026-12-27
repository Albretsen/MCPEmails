// Run with: node --test --experimental-strip-types --experimental-test-module-mocks --import ./scripts/register-dom-tests.mjs components/marketing/docs-install-cta.test.mjs
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { docsPageInstallAction } from '../../src/lib/clients/install-links.mjs';
import { PRODUCTION_MCP_URL } from '../../src/lib/clients/mcp-url.mjs';

const events = [];
mock.module(new URL('../../src/i18n/navigation.ts', import.meta.url).href, {
  namedExports: { Link: (props) => createElement('a', props) },
});
mock.module(new URL('../../src/lib/analytics.mjs', import.meta.url).href, {
  namedExports: { trackProductEvent: (name, params) => events.push([name, params.client]) },
});
const { window } = new JSDOM('<body><main></main></body>', { url: 'https://mcpemails.com/docs/grok' });
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');
const { default: DocsInstallCta } = await import('./DocsInstallCta.jsx');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const labels = { ctaPrimary: 'Sign up', ctaSecondary: 'Docs', after: '{client} opens', command: 'Run', copy: 'Copy', copied: 'Copied' };

async function show(t, slug, { userAgent = MAC, locale = 'en' } = {}) {
  const copied = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: { userAgent, clipboard: { writeText: async (text) => { copied.push(text); } } },
  });
  events.length = 0;
  const main = document.querySelector('main');
  const root = createRoot(main);
  t.after(() => act(() => root.unmount()));
  const action = docsPageInstallAction(slug, { locale, mcpUrl: PRODUCTION_MCP_URL });
  await act(async () => root.render(createElement(DocsInstallCta, { action, clientName: slug, signupHref: '/signup', labels })));
  return { main, action, copied };
}

test('Grok: the button copies the URL and opens the connectors page, and each value has a copy button', async (t) => {
  const { main, action, copied } = await show(t, 'grok');
  const open = main.querySelector('[data-testid="docs-install-open"]');
  assert.equal(open.getAttribute('href'), 'https://grok.com/connectors');
  assert.equal(open.target, '_blank');
  open.addEventListener('click', (e) => e.preventDefault());
  await act(async () => open.click());
  assert.deepEqual(copied, [PRODUCTION_MCP_URL]);
  const buttons = [...main.querySelectorAll('.docs-install-copy .copy-btn')];
  for (const button of buttons) await act(async () => button.click());
  assert.deepEqual(copied.slice(1), action.copy.map((f) => f.value));
  assert.deepEqual(buttons.map((b) => b.getAttribute('aria-label')), ['Copied: Name', 'Copied: Server URL']);
  assert.ok(events.length === 3 && events.every(([name, client]) => name === 'install_link_clicked' && client === 'grok'));
});

test('a desktop app shows its values on a computer and one line on a phone', async (t) => {
  for (const slug of ['workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'cherry-studio', 'trae']) {
    await t.test(slug, async (t) => {
      const { main, action } = await show(t, slug);
      assert.equal(main.querySelectorAll('.docs-install-copy .copy-btn').length, action.copy.length);
    });
    await t.test(`${slug} on a phone`, async (t) => {
      const { main, action } = await show(t, slug, { userAgent: IPHONE });
      assert.deepEqual([...main.querySelectorAll('a')].map((a) => a.getAttribute('href')), ['/signup', '/docs']);
      assert.equal(main.querySelectorAll('button').length, 0);
      assert.ok(main.textContent.includes(action.phoneNote));
    });
  }
});

test('GitHub Copilot: three install links on a computer, one line on a phone', async (t) => {
  await t.test('computer', async (t) => {
    const { main, action } = await show(t, 'github-copilot');
    const links = [main.querySelector('[data-testid="docs-install-link"]'), ...main.querySelectorAll('.docs-install-after a')];
    assert.deepEqual(links.map((a) => [a.textContent, a.getAttribute('href')]), [action, ...action.more].map((l) => [l.label, l.href]));
    // Two are web pages; the VS Code one opens the app and must not leave an empty tab.
    assert.deepEqual(links.map((a) => a.target), ['_blank', '', '_blank']);
    assert.ok(main.textContent.includes('Install in VS Code · Install in Visual Studio'));
    assert.ok(main.textContent.includes(action.note));
    for (const a of links) {
      a.addEventListener('click', (e) => e.preventDefault());
      await act(async () => a.click());
    }
    assert.deepEqual(events.map(([, client]) => client), ['github-copilot', 'github-copilot', 'github-copilot']);
  });
  await t.test('phone', async (t) => {
    const { main, action } = await show(t, 'github-copilot', { userAgent: IPHONE });
    assert.deepEqual([...main.querySelectorAll('a')].map((a) => a.getAttribute('href')), ['/signup', '/docs']);
    assert.ok(main.textContent.includes(action.phoneNote));
  });
});

test('web links work on a phone too, with their own next step', async (t) => {
  for (const slug of ['kimi', 'gemini', 'chatgpt', 'claude', 'grok-bot']) {
    await t.test(slug, async (t) => {
      const { main, action } = await show(t, slug, { userAgent: IPHONE });
      assert.equal(main.querySelector('[data-testid="docs-install-link"]').getAttribute('href'), action.href);
      assert.ok(main.textContent.includes(action.after ?? `${slug} opens`));
      if (action.alt) assert.ok([...main.querySelectorAll('a')].some((a) => a.getAttribute('href') === action.alt.href));
    });
  }
});
