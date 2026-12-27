// ---------------------------------------------------------------------------
// /connect/<provider>/<client>: the per-assistant guide pages.
//
// Run with: npm run test:connect-client-guides
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CLIENT_GUIDE_PROVIDERS,
  CLIENT_GUIDE_CLIENTS,
  CLIENT_GUIDE_LOCALES,
  clientGuideParams,
  clientGuideLinksFor,
  getClientGuide,
  hasClientGuide,
} from './client-guides.mjs';
import { LEAD_MAILBOXES } from './locale-leads.mjs';

const leaves = (value, path = '', out = []) => {
  if (Array.isArray(value)) value.forEach((v, i) => leaves(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) leaves(v, path ? `${path}.${k}` : k, out);
  } else out.push([path, value]);
  return out;
};
const copy = (locale) =>
  JSON.parse(readFileSync(new URL(`./client-guides/${locale}.json`, import.meta.url), 'utf8'));

test('Claude and ChatGPT in English and German, Gemini in English only', () => {
  const params = clientGuideParams(new Date('2026-12-01T00:00:00Z'));
  // claude + chatgpt in both locales for every provider, gemini in English for
  // yahoo, icloud and imap.
  assert.equal(params.length, CLIENT_GUIDE_PROVIDERS.length * 2 * CLIENT_GUIDE_LOCALES.length + 3);
  for (const provider of ['strato', 'gmx', 'ionos']) {
    for (const locale of CLIENT_GUIDE_LOCALES) {
      assert.ok(params.some((p) => p.locale === locale && p.provider === provider && p.client === 'chatgpt'), `${locale} ${provider}`);
    }
    assert.ok(!params.some((p) => p.provider === provider && p.client === 'gemini'), provider);
  }
  assert.ok(CLIENT_GUIDE_CLIENTS.includes('gemini'));
  assert.ok(params.some((p) => p.locale === 'de' && p.provider === 'yahoo' && p.client === 'chatgpt'));
  assert.ok(params.some((p) => p.locale === 'en' && p.provider === 'imap' && p.client === 'gemini'));
  assert.ok(!params.some((p) => p.locale === 'de' && p.client === 'gemini'));
});

test('no page for other providers, clients or locales', () => {
  assert.equal(hasClientGuide('gmail', 'claude', 'en'), false);
  assert.equal(hasClientGuide('yahoo', 'cursor', 'en'), false);
  assert.equal(hasClientGuide('yahoo', 'claude', 'nb'), false);
  assert.equal(hasClientGuide('yahoo', 'gemini', 'de'), false);
});

test('German mirrors the English key structure (Gemini is English only)', () => {
  const en = leaves(copy('en')).map(([p]) => p).filter((p) => !/(^|\.)gemini(\.|$)/.test(p)).sort();
  const de = leaves(copy('de')).map(([p]) => p).sort();
  assert.deepEqual(de, en);
});

test('copy rules: no em dashes, only b and code tags, no Claude directory claim', () => {
  for (const locale of CLIENT_GUIDE_LOCALES) {
    for (const [path, value] of leaves(copy(locale))) {
      if (typeof value !== 'string') continue;
      const where = `${locale} ${path}`;
      assert.ok(!value.includes('—'), `${where} has an em dash`);
      for (const tag of value.match(/<[^>]*>/g) ?? []) assert.match(tag, /^<\/?(b|code)>$/, where);
      assert.ok(!/Claude('s)? (connector |plugin )?directory/i.test(value), `${where} claims a Claude directory listing`);
      assert.ok(!/30 days|30 Tage/i.test(value), where);
    }
  }
});

test('every page: H1 matches the title, steps, an FAQ, links to parent and sibling', async () => {
  for (const { locale, provider, client } of clientGuideParams()) {
    const g = await getClientGuide(locale, provider, client);
    const where = `${locale} ${provider}/${client}`;
    assert.ok(g, where);
    assert.equal(g.h1.toLowerCase(), g.meta.title.toLowerCase(), where);
    assert.ok(g.meta.description.length <= 170, `${where} description is ${g.meta.description.length} chars`);
    assert.equal(g.steps.length, 5, where);
    assert.ok(g.faq.length >= 3, where);
    assert.ok(g.steps.every((s) => !s.h.includes('{') && !s.p.includes('{')), `${where} has an unfilled token`);
    assert.equal(g.parent.href, `/connect/${provider}`);
    assert.equal(g.sibling.href, `/connect/${provider}/${client === 'claude' ? 'chatgpt' : 'claude'}`);
    const answerRe = { claude: /custom connector|Custom Connector/, chatgpt: /Any Mailbox/, gemini: /custom connector/ }[client];
    assert.match(g.answer, answerRe, where);
  }
});

test('the provider page links both guides where they exist, nothing elsewhere', async () => {
  const links = await clientGuideLinksFor('icloud', 'de');
  assert.deepEqual(links.links.map((l) => l.href), ['/connect/icloud/claude', '/connect/icloud/chatgpt']);
  const en = await clientGuideLinksFor('icloud', 'en');
  assert.deepEqual(en.links.map((l) => l.href), ['/connect/icloud/claude', '/connect/icloud/chatgpt', '/connect/icloud/gemini']);
  assert.equal(await clientGuideLinksFor('icloud', 'fr'), null);
  assert.equal(await clientGuideLinksFor('gmail', 'en'), null);
});

/**
 * Chinese texts written for readers in mainland China, where ChatGPT and Claude
 * are not offered: their last step names the AI apps that are.
 */
const CHINESE_APPS_FIRST = [...LEAD_MAILBOXES.zh, 'outlook'];

test('every supported mailbox guide separates the ChatGPT listing from the Claude URL', async () => {
  const { readdirSync } = await import('node:fs');
  const root = new URL('./content/', import.meta.url);
  for (const locale of readdirSync(root)) {
    const dir = new URL(locale + '/', root);
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const { auth, setup } = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
      if (auth.method === 'none') continue;
      const step = setup.at(-1).p;
      if (locale === 'zh' && CHINESE_APPS_FIRST.includes(file.replace(/\.json$/, ''))) {
        for (const term of ['WorkBuddy', 'Kimi', 'https://mcpemails.com/api/mcp']) {
          assert.ok(step.includes(term), locale + '/' + file + ' missing ' + term);
        }
        continue;
      }
      for (const term of ['ChatGPT', 'Any Mailbox', 'Claude', 'https://mcpemails.com/api/mcp']) {
        assert.ok(step.includes(term), locale + '/' + file + ' missing ' + term);
      }
      assert.ok(step.indexOf('Any Mailbox') < step.indexOf('https://'), locale + '/' + file);
    }
  }
});
