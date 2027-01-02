// ---------------------------------------------------------------------------
// Parts of a /docs/<client> page: one line per mailbox on the ChatGPT page, the
// related pages beside the steps of a product family, and Chinese headings that
// wrap between words. Also the values to copy and the same related pages on a
// mailbox guide (/connect/<provider>/<client>).
//
// Run with: npm run test:client-first
//
// Renders the real pages in every language and checks that each link leads to
// a page in the reader's language where one exists.
// ---------------------------------------------------------------------------

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createElement, cloneElement, Children } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CLIENTS, getClient, seeAlsoClients } from '../../src/lib/clients/clients.mjs';
import { getClientContent } from '../../src/lib/clients/content.mjs';
import { clientUi } from '../../src/lib/clients/ui.mjs';
import { providerLocales } from '../../src/lib/connect/providers.mjs';
import { clientGuideParams, getClientGuide } from '../../src/lib/connect/client-guides.mjs';

mock.module('next-intl/server', { namedExports: { getTranslations: async () => (key) => key } });
mock.module(new URL('../../src/i18n/navigation.ts', import.meta.url).href, {
  namedExports: { Link: (props) => createElement('a', props), usePathname: () => '/', useRouter: () => ({}) },
});
const { default: ClientSetupView, relatedForVisitor } = await import('./ClientSetupView.jsx');
const { default: ConnectClientGuideView } = await import('./ConnectClientGuideView.jsx');
const { wholeWords } = await import('./wholeWords.jsx');
const { Nav, Footer } = await import('./Sections.jsx');

const POST_LOCALES = ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja'];

async function page(slug, locale, props = {}) {
  const client = getClient(slug);
  const view = await ClientSetupView({
    locale, client, content: await getClientContent(locale, slug), postLocales: () => POST_LOCALES, ...props,
  });
  const body = Children.toArray(view.props.children).filter((child) => child.type !== Nav && child.type !== Footer);
  return new JSDOM(renderToStaticMarkup(cloneElement(view, {}, ...body))).window.document;
}
const sections = (doc) => [...doc.querySelectorAll('section')].map((s) => s.id);

test('/docs/chatgpt: one line per mailbox right after the steps, in both designs', async () => {
  for (const air of [false, true]) {
    const ids = sections(await page('chatgpt', 'en', { air }));
    assert.equal(ids[ids.indexOf('how') + 1], 'mailboxes', `air: ${air}`);
  }
  assert.ok(!sections(await page('claude', 'en')).includes('mailboxes'));
});

test('the mailbox links stay in the reader\'s language', async () => {
  for (const locale of getClient('chatgpt').locales) {
    const { mailboxes } = await getClientContent(locale, 'chatgpt');
    const links = [...(await page('chatgpt', locale)).querySelectorAll('#mailboxes li a')];
    assert.deepEqual(links.map((a) => a.textContent), mailboxes.items.map((m) => m.link), locale);
    const prefix = locale === 'en' ? '' : `/${locale}`;
    const provider = (slug) => {
      if (['en', 'de'].includes(locale)) return `${prefix}/connect/${slug}/chatgpt`;
      // No guide in this language: the ChatGPT section of the provider page.
      return providerLocales(slug).includes(locale) ? `${prefix}/connect/${slug}#chatgpt` : `/connect/${slug}/chatgpt`;
    };
    assert.deepEqual(links.map((a) => a.getAttribute('href')), [
      `${POST_LOCALES.includes(locale) ? prefix : ''}/blog/connect-chatgpt-to-outlook-com-hotmail`,
      provider('yahoo'), provider('icloud'), provider('imap'),
      `${prefix}/connect/gmail`,
      `${providerLocales('office365').includes(locale) ? prefix : ''}/connect/office365`,
      `${prefix}/connect`,
    ], locale);
  }
});

test('see-also: only pages in the reader\'s language, never repeated in the list below', async () => {
  for (const { slug, locales } of CLIENTS) {
    for (const locale of locales) {
      const names = seeAlsoClients(slug, locale).map((c) => c.slug);
      for (const other of names) assert.ok(other !== slug && getClient(other).locales.includes(locale), `${locale}/${slug}: ${other}`);
      for (const preferred of [null, ...names]) {
        const below = relatedForVisitor(slug, locale, preferred).map((c) => c.slug);
        assert.deepEqual(below.filter((s) => names.includes(s) || s === slug), [], `${locale}/${slug}`);
      }
    }
  }
  const doc = await page('copilot', 'fr');
  assert.equal(doc.querySelector('#how .docs-see-also h3').textContent, clientUi('fr').page.seeAlso);
  assert.deepEqual([...doc.querySelectorAll('.docs-see-also a')].map((a) => a.getAttribute('href')),
    ['/docs/copilot-studio', '/docs/github-copilot', '/docs/claude', '/docs/chatgpt']);
  // GitHub Copilot has a German page, Copilot Studio does not.
  assert.deepEqual([...(await page('copilot', 'de')).querySelectorAll('.docs-see-also a')].map((a) => a.getAttribute('href')),
    ['/docs/github-copilot', '/docs/claude', '/docs/chatgpt']);
  assert.equal((await page('zed', 'en')).querySelector('.docs-see-also'), null);
});

test('a mailbox guide: the values its steps say to paste have copy buttons, the products its note names have links', async () => {
  const expected = {
    grok: { rows: 2, links: ['/docs/grok-bot', '/docs/cursor'] },
    muse: { rows: 1, links: [] },
    gemini: { rows: 1, links: ['/docs/gemini-cli', '/docs/antigravity'] },
    copilot: { rows: 0, links: ['/docs/copilot-studio', '/docs/github-copilot'] },
    claude: { rows: 0, links: ['/docs/claude-code', '/docs/cowork'] },
  };
  for (const { locale, provider, client } of clientGuideParams()) {
    if (provider !== 'yahoo' || !expected[client]) continue;
    const guide = await getClientGuide(locale, provider, client);
    const steps = guide.steps.map((s) => s.p).join(' ');
    for (const { value } of guide.copy ?? []) assert.ok(steps.includes(value), `${locale}/${client}: the steps say "${value}"`);
    const view = ConnectClientGuideView({ locale, providerSlug: provider, guide, locales: [locale] });
    const body = Children.toArray(view.props.children).filter((child) => child.type !== Nav && child.type !== Footer);
    const doc = new JSDOM(renderToStaticMarkup(cloneElement(view, {}, ...body))).window.document;
    assert.equal(doc.querySelectorAll('#how .docs-install-copy .copy-btn').length, expected[client].rows, `${locale}/${client}`);
    // After the page of the mailbox and the same mailbox with another assistant.
    assert.deepEqual([...doc.querySelectorAll('#related a')].slice(2).map((a) => a.getAttribute('href')), expected[client].links, `${locale}/${client}`);
  }
});

test('Chinese headings wrap between words, never inside one', async () => {
  const cut = (text) => renderToStaticMarkup(wholeWords(text, 'zh')).replace(/<\/?span[^>]*>/g, '').replaceAll('<wbr/>', '|');
  for (const text of [
    '把邮箱|接入 WorkBuddy',
    '用一个|自定义|连接器',
    '让 Antigravity 的|智能体|用上|你现有的|邮箱',
    '示例：把客服|邮件|变成 GitHub issue',
    '让千问用上|你现有的|邮箱',
    '配置 Copilot CLI 时|容易|出错的|地方',
    '直接|调用邮箱 MCP 服务器',
    '一条|命令，支持 QQ邮箱、163 邮箱|和 Outlook',
    '应用、CLI 和编辑器里|都能用',
    'WorkBuddy 出错了|怎么办？',
  ]) assert.equal(cut(text.replaceAll('|', '')), text);
  assert.equal(cut('把邮箱接入任意 AI 应用和 MCP 客户端'), '把邮箱|接入|任意 AI\u00a0应用|和 MCP 客户端');
  assert.equal(wholeWords('把邮箱接入 WorkBuddy', 'ja'), '把邮箱接入 WorkBuddy');

  for (const locale of ['zh', 'en', 'ja']) {
    const doc = await page('chatgpt', locale);
    assert.equal([...doc.querySelectorAll('h1, h2')].every((h) => h.querySelector('.whole-words')), locale === 'zh', locale);
    assert.equal(doc.querySelector('#mailboxes h2').textContent, (await getClientContent(locale, 'chatgpt')).mailboxes.title);
  }
  const css = readFileSync(new URL('../../styles/marketing.css', import.meta.url), 'utf8');
  assert.match(css, /\.whole-words \{ word-break: keep-all; overflow-wrap: anywhere; \}/);
});

test('Gemini setup links every published mailbox in the selected language in both layouts', async () => {
  for (const locale of getClient('gemini').locales) {
    const paths = clientGuideParams()
      .filter((g) => g.client === 'gemini' && g.locale === locale)
      .map((g) => `/connect/${g.provider}/gemini`).sort();
    for (const air of [false, true]) {
      const doc = await page('gemini', locale, { air });
      const links = [...doc.querySelectorAll('#mailboxes a')];
      assert.deepEqual(links.map((a) => a.getAttribute('href')).sort(), paths, locale);
      assert.ok(links.every((a) => a.textContent.trim()), locale);
      assert.equal(doc.querySelectorAll('#gemini-email-guides a').length, locale === 'en' ? 6 : 0);
      assert.match(doc.querySelector('#how').textContent, /Personal Intelligence/);
      assert.match(doc.querySelector('#how').textContent, /\+ Custom/);
    }
  }
});
