// ---------------------------------------------------------------------------
// /llms.txt: the generated parts stay tied to their sources.
//
// Run with: npm run test:llms-txt
//
// On 2026-10-29 the static llms.txt linked none of the client setup pages, the
// Claude and ChatGPT guides, the comparison or the settings lookup. This pins
// every public client page, none of the held ones, the pages added then, and
// the tool counts from public-facts.
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLlmsTxt, chineseSections, clientSection, worksWith } from './llms-txt.mjs';
import { ZH_SECTION } from './zh-section.mjs';
import { ALL_CLIENTS, CLIENTS, HELD_CLIENTS, getClient, seeAlsoClients, MCP_URL } from '../clients/clients.mjs';
import { MODEL_VISIBLE_TOOL_COUNT, APP_ONLY_TOOL_COUNT } from '../public-facts.mjs';

import { clientParams } from '../clients/content.mjs';
import { clientGuideParams, clientGuidePath } from '../connect/client-guides.mjs';
import { guideMarkdown, guidePath } from './guide.mjs';

const text = buildLlmsTxt();

test('lists every public client page under "Use it from your AI app"', () => {
  const section = text.slice(text.indexOf('## Use it from your AI app'), text.indexOf('## Connect a provider'));
  assert.ok(section.length > 0);
  for (const c of CLIENTS) {
    assert.ok(section.includes(`(https://mcpemails.com/docs/${c.slug})`), `missing /docs/${c.slug}`);
  }
  assert.ok(section.includes('(https://mcpemails.com/docs/clients)'));
});

test('"Works with" names every public client and nothing else', () => {
  const line = text.split('\n').find((l) => l.startsWith('- Works with: '));
  assert.ok(line);
  const names = line.replace('- Works with: ', '').split(', ');
  for (const c of CLIENTS) {
    // The personal Microsoft Copilot takes no custom server; Copilot Studio does.
    assert.equal(names.includes(c.name), !['curl', 'copilot'].includes(c.slug), `Works with: ${c.name}`);
  }
  assert.ok(!/\bMake\b/.test(line), 'Make has no client page');
  assert.equal(worksWith([{ slug: 'curl', name: 'curl' }, { slug: 'x', name: 'X' }]), 'X');
});

test('a held client is left out', () => {
  const held = ALL_CLIENTS[0];
  const section = clientSection(ALL_CLIENTS.filter((c) => c.slug !== held.slug));
  assert.ok(!section.includes(`/docs/${held.slug})`));
  for (const slug of HELD_CLIENTS) assert.ok(!text.includes(`/docs/${slug})`), `held client ${slug} listed`);
});

test('links the pages the 2026-10-29 audit found missing', () => {
  for (const path of [
    '/blog/connect-claude-to-email',
    '/blog/connect-chatgpt-to-email',
    '/blog/can-claude-read-my-email',
    '/best-email-mcp-servers',
    '/tools/email-settings-lookup',
  ]) {
    assert.ok(text.includes(`(https://mcpemails.com${path})`), `missing ${path}`);
  }
});

test('tool counts come from public-facts', () => {
  assert.ok(text.includes(`Tools (${MODEL_VISIBLE_TOOL_COUNT}, `));
  assert.ok(text.includes(`also lists ${APP_ONLY_TOOL_COUNT} app-only tools`));
});

test('public/llms.txt is the generated file (run `npm run gen:llms`)', () => {
  const committed = readFileSync(new URL('../../../public/llms.txt', import.meta.url), 'utf8');
  assert.equal(committed, text);
});

test('no em dashes, no template leftovers', () => {
  assert.ok(!text.includes('—'));
  assert.ok(!text.includes('${'));
});

test('links public references and every English setup guide', () => {
  for (const path of ['/pricing', '/help', '/security', '/docs/api', '/docs/read-only-access',
    '/docs/providers/data', '/data/imap-providers.json', '/sitemap.xml']) {
    assert.ok(text.includes(`(https://mcpemails.com${path})`), path);
  }
  for (const { provider, client, locale } of clientGuideParams()) {
    if (locale === 'en') assert.ok(text.includes(clientGuidePath(provider, client)));
  }
  assert.ok(text.includes('[Yahoo Mail with GitHub Copilot]') && !text.includes('with Microsoft Copilot]'));
  for (const client of CLIENTS) {
    assert.ok(text.includes(`(https://mcpemails.com${guidePath('en', client.slug)})`));
  }
});

test('localized Markdown preserves public steps, answers and pasteable config', () => {
  for (const { locale, client: slug } of clientParams()) {
    const client = getClient(slug);
    const file = new URL(`../clients/content/${locale}/${slug}.json`, import.meta.url);
    const content = JSON.parse(readFileSync(file, 'utf8'));
    const canonical = `https://mcpemails.com${locale === 'en' ? '' : '/' + locale}/docs/${slug}`;
    const md = guideMarkdown(locale, client, content, canonical);
    assert.ok(md.startsWith(`# [${content.meta.title}](${canonical})`));
    for (const { h } of content.setup) assert.ok(md.includes(h));
    for (const { q } of content.faq ?? []) assert.ok(md.includes(q));
    if (content.prompt) assert.ok(md.includes(content.prompt.text.replaceAll('{url}', MCP_URL)));
    if (client.fallbackCommand) assert.ok(md.includes(client.fallbackCommand(MCP_URL)));
    if (client.config) assert.ok(md.includes(client.config(MCP_URL)));
    const { mailboxes, comparison, answerSection } = content;
    for (const { name, link } of mailboxes?.items ?? []) {
      assert.match(md.split('\n').find((l) => l.startsWith(`- **${name}**: `)), /\]\(https:\/\/mcpemails\.com\/[^)]+\)$/, link);
    }
    for (const { label } of comparison?.rows ?? []) assert.ok(md.includes(`\n| ${label} | `), label);
    if (answerSection) assert.ok(md.includes(`## ${answerSection.title}`));
    for (const { slug: other } of seeAlsoClients(slug, locale)) {
      const link = `](https://mcpemails.com${locale === 'en' ? '' : '/' + locale}/docs/${other})`;
      assert.ok(md.split(link).length > 1, `${locale}/${slug}: ${other}`);
    }
    assert.doesNotMatch(md, /<\/?(?:b|code)>|\{client\}|_sources|undefined/);
  }
});

test('the Chinese sections lead with the Chinese mailboxes and list the Chinese posts', () => {
  const chinese = chineseSections();
  assert.ok(text.includes(chinese));
  const links = [...chinese.matchAll(/^- \[(.+?)\]\((https:\/\/mcpemails\.com\/zh[^)]*)\)(?:: (.+？))?$/gm)]
    .map(([, label, url, note]) => ({ label, url, note }));
  assert.equal(links.length, chinese.match(/^- \[/gm).length, 'a link line has another shape');
  const mailboxes = links.filter(({ url }) => url.includes('/zh/connect/'));
  assert.deepEqual(mailboxes.map(({ label }) => label), [
    '连接 QQ邮箱', '连接 163邮箱', '连接 126邮箱', '连接腾讯企业邮箱', '连接阿里邮箱', '连接新浪邮箱', '连接 Outlook',
  ]);
  assert.deepEqual(links.filter(({ note }) => !note).map(({ url }) => url.replace('https://mcpemails.com', '')), ['/zh', '/zh/connect']);
  assert.doesNotMatch(chinese, /邮箱 \p{Script=Han}/u, 'a gap after a mailbox name');
  const posts = links.filter(({ url }) => url.includes('/zh/blog/'));
  assert.equal(posts.length, 5);
  assert.equal(new Set(links.map(({ url }) => url)).size, links.length, 'no page is listed twice');
});

test('a Chinese app guide joins on the day the registry has it', () => {
  const kimi = { slug: 'kimi', name: 'Kimi', locales: ['zh'] };
  assert.ok(chineseSections([kimi]).includes('- [Kimi 连接邮箱](https://mcpemails.com/zh/docs/kimi): 怎么在 Kimi 中把 MCPEmails 添加为插件并登录？\n'));
  const trae = { slug: 'trae', name: 'TRAE', locales: ['zh'] };
  assert.ok(chineseSections([trae]).includes('(https://mcpemails.com/zh/docs/trae): 怎么在 TRAE 中添加 MCPEmails 并登录？\n'));
  assert.ok(!chineseSections([kimi]).includes('/zh/docs/workbuddy'));
  assert.ok(!chineseSections([]).includes('/zh/docs/kimi'));
});

test('the Chinese text keeps to the style guide', () => {
  const lines = [ZH_SECTION.title, ZH_SECTION.summary, ...ZH_SECTION.facts, ZH_SECTION.linksTitle, ZH_SECTION.appGuide,
    ZH_SECTION.appNote, ...Object.values(ZH_SECTION.notes), ...ZH_SECTION.links.map(([label]) => label)];
  for (const line of lines) {
    assert.doesNotMatch(line, /[您—–]|QQ Mail|NetEase/, line);
    assert.doesNotMatch(line, /\p{Script=Han}[,;:?!()]|[，。；：、] /u, `half-width punctuation or a stray space: ${line}`);
    assert.doesNotMatch(line, /\p{Script=Han}[a-zA-Z]|[a-zA-Z](?!邮箱)\p{Script=Han}/u, `no space between Chinese and Latin: ${line}`);
  }
  for (const fact of ZH_SECTION.facts) assert.match(fact, /。$|mcp$/, fact);
});

test('the OpenClaw guide gives both commands, add and sign in, in one code block', () => {
  const both = [
    `openclaw mcp add mcpemails --url ${MCP_URL} --transport streamable-http --auth oauth`,
    'openclaw mcp login mcpemails',
  ].join('\n');
  const client = getClient('openclaw');
  for (const locale of client.locales) {
    const content = JSON.parse(readFileSync(new URL(`../clients/content/${locale}/openclaw.json`, import.meta.url), 'utf8'));
    const md = guideMarkdown(locale, client, content, 'https://mcpemails.com/docs/openclaw');
    assert.ok(md.includes(['```', both, '```'].join('\n')), locale);
  }
});
