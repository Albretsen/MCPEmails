// npm run test:client-first
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement, cloneElement, Children } from 'react';
import { getClient, MCP_URL } from '../../src/lib/clients/clients.mjs';
import { getClientContent } from '../../src/lib/clients/content.mjs';

mock.module('next-intl/server', { namedExports: { getTranslations: async () => (key) => key } });
mock.module(new URL('../../src/i18n/navigation.ts', import.meta.url).href, {
  namedExports: { Link: (props) => createElement('a', props), usePathname: () => '/', useRouter: () => ({}) },
});
const { window } = new JSDOM('<body><main></main></body>', { url: 'https://mcpemails.com/docs/muse' });
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');
const { default: ClientSetupView } = await import('./ClientSetupView.jsx');
const { Nav, Footer } = await import('./Sections.jsx');
const client = getClient('muse');

for (const locale of client.locales) {
  test(`${locale}: Muse prompt and Muse Code command copy the same endpoint without credentials`, async (t) => {
    const content = await getClientContent(locale, client.slug);
    const view = await ClientSetupView({ locale, content, client });
    const main = document.querySelector('main');
    const root = createRoot(main);
    t.after(() => act(() => root.unmount()));
    const copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text) => copied.push(text) },
    });
    const body = Children.toArray(view.props.children).filter((child) => child.type !== Nav && child.type !== Footer);
    await act(async () => root.render(cloneElement(view, {}, ...body)));
    for (const section of ['how', 'fallback']) {
      const button = main.querySelector(`#${section} .copy-btn`);
      await act(async () => button.click());
      assert.equal(copied.at(-1), main.querySelector(`#${section} pre code`).textContent);
    }
    assert.ok(copied[0].includes(MCP_URL));
    assert.match(copied[0], /OAuth/);
    assert.doesNotMatch(copied[0], /\{url\}|mcpe_|Bearer/);
    assert.equal(copied[1], `muse mcp add mcpemails --url ${MCP_URL} --user`);
    assert.match(main.querySelector('#fallback').textContent, /muse mcp login mcpemails --scope read:email/);
    assert.ok(main.querySelector('a[href*="client=muse"]'));
  });
}
