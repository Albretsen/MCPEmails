// ---------------------------------------------------------------------------
// The mailbox pages on /zh: Chinese names, Chinese mailboxes and AI apps first,
// a visible date. Renders the real routes.
//
// Run with: npm run test:chinese-mailbox-pages
//
// The guides of the Chinese AI apps arrive with other work, so the tests about
// them run twice: against the registry as it is, and against a stand-in that
// has a page for every app in LEAD_APP_GUIDES. The first may link any number of
// them, the second has to link all.
// ---------------------------------------------------------------------------

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { LEAD_APP_GUIDES, LEAD_MAILBOXES, leadAppGuides, leadFirst, leadPosts, leadSiblings, mailboxOrder } from '../../src/lib/connect/locale-leads.mjs';
import { LOCAL_NAMES, fillNames, providerDisplayName, withLocalNames, withoutGaps } from '../../src/lib/connect/display-name.mjs';
import { getProvider } from '../../src/lib/connect/providers.mjs';
import { relatedProviders } from '../../src/lib/connect/release.mjs';

const clientsUrl = new URL('../../src/lib/clients/clients.mjs', import.meta.url).href;
const registry = await import(clientsUrl);
let useStandIn = false;
const standIn = [
  ...registry.clientsForLocale('zh').filter((c) => !LEAD_APP_GUIDES.zh.includes(c.slug)),
  // Not in the order the page should show, with one the language has no lead for.
  ...[...LEAD_APP_GUIDES.zh].reverse().map((slug) => ({ slug, name: `App ${slug}`, category: 'assistant', locales: ['zh'] })),
];
mock.module(clientsUrl, {
  namedExports: {
    ...registry,
    clientsForLocale: (locale) => (useStandIn && locale === 'zh' ? standIn : registry.clientsForLocale(locale)),
  },
});

const { renderRoute } = await import('../../scripts/test-pages.mjs');
const { mount, flush, waitFor } = await import('../../scripts/test-dom.mjs');
const { providerPageClients } = await import('./ConnectProviderView.jsx');

const sitemap = Object.fromEntries((await import('../../app/sitemap.ts')).default()
  .map((entry) => [entry.url, new Date(entry.lastModified).toISOString().slice(0, 10)]));
const LEAD = LEAD_MAILBOXES.zh;
const DESIGNS = [false, true];
const cache = new Map();

async function mailboxPage(slug, { locale = 'zh', air = false, stand = false } = {}) {
  const key = JSON.stringify([slug, locale, air, stand]);
  if (!cache.has(key)) {
    useStandIn = stand;
    cache.set(key, await renderRoute('connect/[provider]', { locale, provider: slug }, { air }));
    useStandIn = false;
  }
  return cache.get(key);
}

const hrefs = (document, selector) => [...document.querySelectorAll(selector)].map((a) => a.getAttribute('href'));

/** Everything a reader, a screen reader or a search engine gets from a page, one element per entry. */
function everyText({ document, jsonLd, metadata }) {
  const attributes = [...document.querySelectorAll('[alt], [aria-label], [title]')]
    .flatMap((el) => ['alt', 'aria-label', 'title'].map((name) => el.getAttribute(name) ?? ''));
  const elements = [...document.querySelectorAll('a, button, h1, h2, h3, p, li, dt, dd, th, td, summary, label')]
    // A list of links reads as one word in textContent; each link is in the list by itself.
    .filter((el) => el.querySelectorAll('a').length < 2 || el.matches('p'))
    .map((el) => el.textContent);
  return [...elements, ...attributes, JSON.stringify(jsonLd), JSON.stringify(metadata)].join('\n|\n');
}

test('every lead mailbox has a Chinese name that ends in 邮箱', () => {
  assert.deepEqual(Object.keys(LOCAL_NAMES.zh).sort(), [...LEAD].sort());
  for (const slug of LEAD) {
    const name = providerDisplayName(getProvider(slug), 'zh');
    assert.match(name, /^\S+邮箱$/u, slug);
    assert.equal(providerDisplayName(getProvider(slug), 'en'), getProvider(slug).name);
  }
  assert.equal(providerDisplayName(getProvider('gmail'), 'zh'), 'Gmail');
});

for (const slug of LEAD) {
  test(`/zh/connect/${slug} uses the Chinese name everywhere, in both designs`, async () => {
    const name = LOCAL_NAMES.zh[slug];
    for (const air of DESIGNS) {
      const page = await mailboxPage(slug, { air });
      const text = everyText(page);
      for (const other of LEAD) assert.ok(!text.includes(getProvider(other).name), `${getProvider(other).name} (air ${air})`);
      assert.doesNotMatch(text, /QQ Mail|NetEase|邮箱\s*邮箱/, `air ${air}`);
      assert.equal(text.match(/.{0,8}邮箱 \p{Script=Han}.{0,8}/u)?.[0], undefined, `a gap after the name (air ${air})`);
      const { document } = page;
      assert.ok(document.querySelector('.hero-cta .btn-primary').textContent.endsWith(name), `button (air ${air})`);
      assert.ok(document.querySelector('h1').textContent.includes(name), `h1 (air ${air})`);
      const crumbs = page.jsonLd[0]['@graph'].find((node) => node['@type'] === 'BreadcrumbList').itemListElement;
      assert.ok(crumbs.at(-1).name.startsWith(name), `breadcrumb (air ${air})`);
    }
  });

  test(`/zh/connect/${slug} links the other Chinese mailboxes, then Outlook`, async () => {
    const { document } = await mailboxPage(slug);
    const others = LEAD.filter((s) => s !== slug);
    assert.deepEqual(
      hrefs(document, '.connect-related:not(.connect-lead-apps) a'),
      [...others, 'outlook'].map((s) => `/zh/connect/${s}`),
    );
    const labels = [...document.querySelectorAll('.connect-related:not(.connect-lead-apps) a')].map((a) => a.textContent.trim());
    others.forEach((s, i) => assert.ok(labels[i].includes(LOCAL_NAMES.zh[s]), labels[i]));
  });

  test(`/zh/connect/${slug} links the app guides that exist, and no other`, async () => {
    const now = await mailboxPage(slug);
    const existing = LEAD_APP_GUIDES.zh.filter((app) => registry.clientsForLocale('zh').some((c) => c.slug === app));
    assert.deepEqual(hrefs(now.document, '.connect-lead-apps a'), existing.map((app) => `/zh/docs/${app}`));

    for (const air of DESIGNS) {
      const { document } = await mailboxPage(slug, { air, stand: true });
      const all = LEAD_APP_GUIDES.zh.map((app) => `/zh/docs/${app}`);
      assert.deepEqual(hrefs(document, '.connect-lead-apps a'), all, `block (air ${air})`);
      assert.deepEqual(hrefs(document, '.connect-client-links a').slice(0, all.length), all, `line under the steps (air ${air})`);
    }
  });

  test(`/zh/connect/${slug} links Chinese posts, not the ChatGPT and Claude guides`, async () => {
    for (const air of DESIGNS) {
      const { document, jsonLd } = await mailboxPage(slug, { air });
      assert.deepEqual(hrefs(document, '.connect-lead-posts a'), leadPosts(slug, 'zh').map((post) => `/zh/blog/${post}`));
      for (const a of document.querySelectorAll('.connect-lead-posts a')) assert.match(a.textContent, /\p{Script=Han}/u);
      assert.equal(document.querySelector('#chatgpt'), null, `ChatGPT block (air ${air})`);
      assert.equal(document.querySelector('.connect-chatgpt-listed'), null, `ChatGPT line (air ${air})`);
      const faq = jsonLd[0]['@graph'].find((node) => node['@type'] === 'FAQPage').mainEntity;
      assert.ok(faq.length > 3 && faq.every((item) => !/chatgpt\.com/.test(item.acceptedAnswer.text)), 'FAQ');
    }
  });

  test(`/zh/connect/${slug} shows the date Baidu and the sitemap get`, async () => {
    for (const air of DESIGNS) {
      const { document, jsonLd } = await mailboxPage(slug, { air });
      const updated = document.querySelector('.page-updated time').getAttribute('datetime');
      assert.match(document.querySelector('.page-updated').textContent, /^更新于 \d{4}年\d{1,2}月\d{1,2}日$/);
      const baidu = jsonLd.find((node) => node.pubDate);
      assert.equal(baidu['@id'], `https://mcpemails.com/zh/connect/${slug}`);
      assert.equal(updated, sitemap[baidu['@id']], 'the page and the sitemap name different days');
      assert.match(baidu.pubDate, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
      assert.ok(baidu.upDate.startsWith(updated) && baidu.pubDate <= baidu.upDate, JSON.stringify(baidu));
    }
  });
}

test('the settings table names the servers of every kind of address the mailbox has', async () => {
  const rows = async (slug, locale = 'zh') => [...(await mailboxPage(slug, { locale })).document.querySelectorAll('.providers-conn-tbl tbody tr')]
    .map((row) => [...row.querySelectorAll('td')].map((td) => td.textContent).join(' '));
  assert.deepEqual(await rows('aliyun'), [
    '个人版 IMAP（收信） imap.aliyun.com 993 TLS（隐式）', '个人版 SMTP（发信） smtp.aliyun.com 465 TLS（隐式）',
    '企业版 IMAP（收信） imap.qiye.aliyun.com 993 TLS（隐式）', '企业版 SMTP（发信） smtp.qiye.aliyun.com 465 TLS（隐式）',
  ]);
  assert.deepEqual((await rows('sina')).map((row) => row.split(' ').at(-3)), [
    'imap.sina.com', 'smtp.sina.com', 'imap.sina.cn', 'smtp.sina.cn', 'imap.vip.sina.com', 'smtp.vip.sina.com',
  ]);
  assert.deepEqual(await rows('qq'), ['IMAP（收信） imap.qq.com 993 TLS（隐式）', 'SMTP（发信） smtp.qq.com 465 TLS（隐式）']);
  assert.deepEqual(await rows('aliyun', 'en'), ['IMAP (incoming) imap.aliyun.com 993 TLS (implicit)', 'SMTP (outgoing) smtp.aliyun.com 465 TLS (implicit)']);
});

test('the two Microsoft pages lead back to the Chinese mailboxes', async () => {
  for (const [slug, other] of [['outlook', 'office365'], ['office365', 'outlook']]) {
    const { document } = await mailboxPage(slug);
    assert.deepEqual(
      hrefs(document, '.connect-related a'),
      [other, 'qq', 'netease-163', 'netease-126', 'tencent-exmail', 'aliyun'].map((s) => `/zh/connect/${s}`),
    );
    assert.equal(document.querySelector('.connect-lead-apps'), null);
  }
});

test('other languages keep their mailbox pages as they were', async () => {
  for (const locale of ['en', 'fr']) {
    for (const air of DESIGNS) {
      const { document, jsonLd } = await mailboxPage('qq', { locale, air });
      assert.ok(document.querySelector('h1').textContent.includes('QQ Mail'), locale);
      for (const selector of ['.page-updated', '.connect-lead-posts', '.connect-lead-apps']) {
        assert.equal(document.querySelector(selector), null, `${locale} ${selector}`);
      }
      assert.equal(jsonLd.length, 1, locale);
      assert.ok(document.querySelector('#chatgpt'), `${locale} ChatGPT block`);
    }
  }
  const related = relatedProviders('qq', 6, new Date(), 'en').map((p) => p.slug);
  assert.ok(!related.slice(0, 2).includes('outlook'), related.join());
  assert.equal(leadSiblings('qq', 'en'), null);
  assert.equal(leadSiblings('gmail', 'zh'), null);
  assert.deepEqual(mailboxOrder('en'), []);
});

test('a heading of two phrases has a colon between them', async () => {
  const { document } = await mailboxPage('qq', { air: true });
  assert.match(document.querySelector('h1').textContent, /教程：/);
  const en = await mailboxPage('qq', { locale: 'en', air: true });
  assert.doesNotMatch(en.document.querySelector('h1').textContent, /：/);
});

test('the rule that keeps Chinese words whole at a line end names every kind of page title', async () => {
  const css = readFileSync(new URL('../../styles/marketing.css', import.meta.url), 'utf8');
  const [, titles] = css.match(/(:is\([^)]+\)):lang\(zh\) \{ word-break: keep-all;/);
  for (const [route, params] of [
    ['', {}], ['connect', {}], ['connect/[provider]', { provider: 'qq' }], ['docs/[client]', { client: 'cursor' }],
    ['blog', {}], ['blog/[slug]', { slug: 'qq-mail-ai-guide' }], ['for/[vertical]', { vertical: 'foreign-trade' }],
  ]) {
    for (const air of DESIGNS) {
      const { document } = await renderRoute(route, { locale: 'zh', ...params }, { air });
      assert.ok(document.querySelector('h1').matches(titles), `${route || 'home'} (air ${air}): ${document.querySelector('h1').className}`);
    }
  }
});

test('/zh/connect puts the Chinese mailboxes first, once, in a group of their own', async () => {
  for (const air of DESIGNS) {
    const { document, jsonLd, metadata } = await renderRoute('connect', { locale: 'zh' }, { air });
    const all = hrefs(document, '.connect-index a');
    assert.deepEqual(all.slice(0, LEAD.length), LEAD.map((slug) => `/zh/connect/${slug}`));
    assert.equal(new Set(all).size, all.length, 'a mailbox is listed twice');
    assert.equal(document.querySelector('.connect-index').closest('section').id, 'china');
    assert.equal(document.querySelectorAll('#china .connect-index a').length, LEAD.length);
    assert.equal(document.querySelector('.connect-silo-nav a').getAttribute('href'), '#china');
    if (air) {
      assert.deepEqual(
        hrefs(document, '.air-directory-popular a'),
        [...LEAD, 'outlook', 'imap'].map((slug) => `/zh/connect/${slug}`),
      );
    }
    const items = jsonLd[0]['@graph'][0].mainEntity.itemListElement.map((item) => item.name);
    assert.deepEqual(items.slice(0, LEAD.length), LEAD.map((slug) => LOCAL_NAMES.zh[slug]));
    assert.equal(items.length, all.length);
    const text = everyText({ document, jsonLd, metadata });
    for (const slug of LEAD) assert.ok(!text.includes(getProvider(slug).name), getProvider(slug).name);
  }
});

test('/connect in other languages has no Chinese group', async () => {
  const { document } = await renderRoute('connect', { locale: 'en' }, { air: true });
  assert.equal(document.querySelector('#china'), null);
  assert.deepEqual(hrefs(document, '.air-directory-popular a').slice(0, 2), ['/connect/gmail', '/connect/icloud']);
  assert.ok(hrefs(document, '.connect-index a').includes('/connect/qq'));
});

test('searching /zh/connect finds a mailbox by what people call it', async () => {
  const { default: ConnectDirectory } = await import('./ConnectDirectory.jsx');
  const { NextIntlClientProvider } = await import('next-intl');
  const { otherNames } = await import('../../src/lib/connect/display-name.mjs');
  const providers = LEAD.map((slug) => ({
    slug, name: LOCAL_NAMES.zh[slug], domain: getProvider(slug).domain, host: getProvider(slug).imap.host, terms: otherNames(slug, 'zh'),
  }));
  const view = await mount(createElement(NextIntlClientProvider, { locale: 'zh', messages: {}, timeZone: 'UTC' },
    createElement(ConnectDirectory, { groups: [{ id: 'lead', anchor: 'china', label: 'x', providers }], copy: {}, shortcuts: LEAD })));
  const input = view.container.querySelector('input');
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  const search = async (text) => {
    await flush(() => { setValue.call(input, text); input.dispatchEvent(new window.Event('input', { bubbles: true })); });
    return hrefs(view.container, '.connect-index a').map((href) => href.replace('/zh/connect/', ''));
  };
  for (const [text, expected] of [
    ['网易', ['netease-163', 'netease-126']],
    ['网易邮箱', ['netease-163', 'netease-126']],
    ['企业微信', ['tencent-exmail']],
    ['阿里云', ['aliyun']],
    ['foxmail', ['qq']],
    // Tencent's company mailbox answers on imap.exmail.qq.com.
    ['qq', ['qq', 'tencent-exmail']],
    ['新浪', ['sina']],
    ['someone@163.com', ['netease-163']],
  ]) assert.deepEqual(await search(text), expected, text);
  await view.unmount();
});

test('the settings lookup answers with the Chinese name', async () => {
  const { default: EmailSettingsLookup } = await import('./EmailSettingsLookup.jsx');
  const { readFileSync } = await import('node:fs');
  const { tool } = JSON.parse(readFileSync(new URL('../../src/lib/tools/email-settings-lookup/zh.json', import.meta.url), 'utf8'));
  const { PROVIDERS } = await import('../../src/lib/connect/providers.mjs');
  const view = await mount(createElement(EmailSettingsLookup, {
    t: { ...tool, examples: ['name@qq.com'] },
    registry: PROVIDERS.map((p) => ({ ...p, name: providerDisplayName(p, 'zh') })),
    locale: 'zh',
    appPasswordHref: '/zh/blog/app-passwords',
  }));
  window.fetch = async () => new Response(JSON.stringify({ Status: 0, Answer: [] }), { status: 200 });
  await flush(() => view.container.querySelector('.tool-example').click());
  await waitFor(() => view.container.querySelector('.tool-provider strong'), { message: 'a result' });
  const result = view.container.querySelector('.tool-result').textContent;
  assert.equal(view.container.querySelector('.tool-provider strong').textContent, 'QQ邮箱');
  assert.doesNotMatch(result, /QQ Mail|邮箱\s*邮箱|邮箱 \p{Script=Han}/u);
  await view.unmount();
});

test('shared sentences close the gap around a Chinese name and keep it around a Latin one', async () => {
  const { getTranslations, messagesFor } = await import('../../scripts/test-stubs/next-intl-server.mjs');
  const t = await getTranslations({ locale: 'zh', namespace: 'connect' });
  const zh = withLocalNames(t, 'zh');
  const values = (name) => ({ provider: name, count: 29, toolCount: 29, article: '', host: 'imap.qq.com', port: 993, date: '2026-12-27' });
  const keys = [];
  (function walk(node, path) {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'object') walk(value, [...path, key]);
      else if (value.includes('{provider}') && !/<\w+>/.test(value)) keys.push([...path, key].join('.'));
    }
  })(messagesFor('zh', 'connect'), []);
  assert.ok(keys.length > 5, keys.join());
  for (const key of keys) {
    for (const slug of LEAD) {
      const sentence = zh(key, values(LOCAL_NAMES.zh[slug]));
      assert.doesNotMatch(sentence, /邮箱 \p{Script=Han}|\p{Script=Han} \p{Script=Han}|邮箱\s*邮箱/u, `${key}: ${sentence}`);
    }
    assert.equal(zh(key, values('Gmail')), t(key, values('Gmail')), key);
  }
  assert.equal(withLocalNames(t, 'ja'), t);
  assert.equal(zh.has('cta.secondary'), true);
});

test('a page text loses the gap after a Chinese name and keeps every other space', () => {
  const copy = { h: '把 QQ邮箱 连接到 AI 应用', list: [{ p: 'QQ邮箱 和 Outlook 的 IMAP 设置' }], n: 3, none: null };
  assert.deepEqual(withoutGaps(copy, 'zh'), { h: '把 QQ邮箱连接到 AI 应用', list: [{ p: 'QQ邮箱和 Outlook 的 IMAP 设置' }], n: 3, none: null });
  assert.equal(withoutGaps(copy, 'en'), copy);
  assert.equal(withoutGaps(copy, 'ja'), copy);
});

test('fillNames leaves copy with only Latin values alone', () => {
  assert.equal(fillNames('连接 {provider} 的步骤', { provider: '腾讯企业邮箱' }), '连接腾讯企业邮箱的步骤');
  assert.equal(fillNames('连接 {provider} 的步骤', { provider: '163邮箱' }), '连接 163邮箱的步骤');
  assert.equal(fillNames('连接 {provider} 的步骤', { provider: 'Gmail' }), '连接 Gmail 的步骤');
  assert.equal(fillNames('アプリ パスワード {provider}', { provider: 'Gmail' }), 'アプリ パスワード Gmail');
  assert.equal(fillNames('{a} {missing}', { a: 'x' }), 'x {missing}');
  assert.equal(fillNames(undefined, {}), '');
});

test('leadFirst moves only what it names, and only what is there', () => {
  const list = ['a', 'b', 'c', 'd'].map((slug) => ({ slug }));
  assert.deepEqual(leadFirst(list, ['d', 'x', 'b']).map((i) => i.slug), ['d', 'b', 'a', 'c']);
  assert.equal(leadFirst(list, []), list);
  assert.equal(leadFirst(list, undefined), list);
});

test('the app guides follow the registry, in the order of the list', () => {
  assert.deepEqual(leadAppGuides('zh', []), []);
  assert.deepEqual(leadAppGuides('en', standIn), []);
  assert.deepEqual(leadAppGuides('zh', standIn).map((g) => g.slug), LEAD_APP_GUIDES.zh);
  assert.deepEqual(
    leadAppGuides('zh', [{ slug: 'kimi', name: 'Kimi', shortName: 'K' }, { slug: 'zed', name: 'Zed' }]),
    [{ slug: 'kimi', name: 'K', href: '/docs/kimi' }],
  );
  const line = providerPageClients('zh', standIn).map((c) => c.slug);
  assert.deepEqual(line.slice(0, LEAD_APP_GUIDES.zh.length), LEAD_APP_GUIDES.zh);
  assert.equal(new Set(line).size, line.length);
  assert.deepEqual(line.slice(LEAD_APP_GUIDES.zh.length), ['claude', 'chatgpt', 'cursor', 'vscode']);
});
