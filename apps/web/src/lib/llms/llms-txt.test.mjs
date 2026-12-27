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
import { buildLlmsTxt, clientSection, worksWith } from './llms-txt.mjs';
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
