// ---------------------------------------------------------------------------
// /connect/<provider>/<client>: the per-assistant guide pages.
//
// Run with: npm run test:connect-client-guides
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  CLIENT_GUIDE_CLIENTS,
  CLIENT_GUIDE_LOCALES,
  buildClientGuide,
  clientGuideParams,
  clientGuideLinksFor,
  geminiProviderLinks,
  getClientGuide,
  hasClientGuide,
} from './client-guides.mjs';
import { LEAD_MAILBOXES } from './locale-leads.mjs';
import { getClient } from '../clients/clients.mjs';
import { TITLE_MAX } from '../seo/title.mjs';

const leaves = (value, path = '', out = []) => {
  if (Array.isArray(value)) value.forEach((v, i) => leaves(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) leaves(v, path ? `${path}.${k}` : k, out);
  } else out.push([path, value]);
  return out;
};
const copy = (locale) =>
  JSON.parse(readFileSync(new URL(`./client-guides/${locale}.json`, import.meta.url), 'utf8'));

// The Copilot guides link /docs/copilot and llms.txt names the assistant from
// the client registry, so they are published by that registry entry.
const COPILOT_LIVE = Boolean(getClient('copilot')?.locales.includes('en'));
const TOP = ['yahoo', 'icloud', 'imap'];

test('which guides exist: assistants, providers and locales', () => {
  const params = clientGuideParams(new Date('2026-12-01T00:00:00Z'));
  const has = (locale, provider, client) =>
    params.some((p) => p.locale === locale && p.provider === provider && p.client === client);
  const expected = 6 * 2 * 2 + TOP.length * 2 * 2 + 29 + (COPILOT_LIVE ? TOP.length : 0);
  assert.equal(params.length, expected);
  for (const provider of ['strato', 'gmx', 'ionos']) {
    for (const locale of ['en', 'de']) assert.ok(has(locale, provider, 'chatgpt'), `${locale} ${provider}`);
    for (const client of ['muse', 'grok', 'copilot']) {
      assert.ok(!params.some((p) => p.provider === provider && p.client === client), `${provider} ${client}`);
    }
  }
  for (const provider of TOP) {
    for (const locale of ['en', 'de']) {
      assert.ok(has(locale, provider, 'gemini'), `${locale} ${provider} gemini`);
      assert.ok(has(locale, provider, 'muse'), `${locale} ${provider} muse`);
      assert.ok(has(locale, provider, 'grok'), `${locale} ${provider} grok`);
    }
    assert.equal(has('en', provider, 'copilot'), COPILOT_LIVE, provider);
  }
  assert.equal(params.filter((p) => p.provider === 'outlook').length, 6);
  assert.ok(!params.some((p) => p.locale === 'de' && p.client === 'copilot'));
  for (const client of ['gemini', 'muse', 'grok', 'copilot']) assert.ok(CLIENT_GUIDE_CLIENTS.includes(client));
});

test('no page for other providers, clients or locales', () => {
  assert.equal(hasClientGuide('gmail', 'claude', 'en'), false);
  assert.equal(hasClientGuide('yahoo', 'cursor', 'en'), false);
  assert.equal(hasClientGuide('yahoo', 'claude', 'nb'), false);
  assert.equal(hasClientGuide('icloud', 'gemini', 'zh'), false);
  assert.equal(hasClientGuide('strato', 'gemini', 'de'), false);
  assert.equal(hasClientGuide('yahoo', 'copilot', 'de'), false);
  assert.equal(hasClientGuide('outlook', 'claude', 'en'), false);
  assert.equal(hasClientGuide('outlook', 'grok', 'en'), false);
  assert.equal(hasClientGuide('strato', 'muse', 'de'), false);
});

test('a guide is published only when its assistant has a /docs page in that locale', async () => {
  assert.equal(hasClientGuide('yahoo', 'copilot', 'en'), COPILOT_LIVE);
  assert.equal((await getClientGuide('en', 'yahoo', 'copilot')) !== null, COPILOT_LIVE);
  // The copy is ready either way, so the pages appear with the registry entry.
  for (const provider of TOP) assert.ok(await buildClientGuide('en', provider, 'copilot'), provider);
});

test('Gemini docs and provider pages point to the right local guides', async () => {
  const core = ['outlook', ...TOP];
  const matrix = {
    en: [...core, 'zoho', 'aol', 'gmx', 'web-de', 'fastmail'],
    de: [...core, 'gmx', 'web-de'],
    es: core, pt: core, fr: core, zh: ['outlook', 'imap'],
  };
  for (const [locale, providers] of Object.entries(matrix)) {
    const links = await geminiProviderLinks(locale);
    assert.deepEqual(links.map((l) => l.href), providers.map((p) => `/connect/${p}/gemini`));
    for (const provider of providers) {
      const parent = await clientGuideLinksFor(provider, locale);
      const g = await getClientGuide(locale, provider, 'gemini');
      assert.ok(parent.links.some((l) => l.client === 'gemini' && l.label === g.h1));
      assert.equal(g.client, 'gemini');
    }
  }
  assert.deepEqual(await geminiProviderLinks('nb'), []);
});

test('German mirrors the shared English key structure', () => {
  const keys = (locale) => leaves(copy(locale)).map(([p]) => p)
    .filter((p) => !/(^|\.)(copilot|zoho|aol|fastmail)(\.|$)|^pages\.outlook\.gemini\.faq/.test(p)).sort();
  assert.deepEqual(keys('de'), keys('en'));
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

const ANSWER_RE = {
  claude: /custom connector|Custom Connector/,
  chatgpt: /Any Mailbox/,
  gemini: /custom connector|eigenen Connector|conector personalizado|connecteur personnalisé|自定义连接器/,
  muse: /custom connector|eigenen Connector/,
  grok: /grok\.com\/connectors/,
  copilot: /GitHub Copilot/,
};
const SIBLING_OF = { claude: 'chatgpt', chatgpt: 'claude', gemini: 'claude', muse: 'claude', grok: 'chatgpt', copilot: 'chatgpt' };
// Pages added or rewritten 2026-12-26 also keep the search snippet rules: a
// title that fits and a description of 110 to 160 characters.
const NEW_CLIENTS = ['gemini', 'muse', 'grok', 'copilot'];

function checkGuide(g, { locale, provider, client }) {
  const where = `${locale} ${provider}/${client}`;
  assert.ok(g, where);
  assert.equal(g.h1.toLowerCase(), g.meta.title.toLowerCase(), where);
  assert.ok(g.meta.description.length <= 170, `${where} description is ${g.meta.description.length} chars`);
  if (NEW_CLIENTS.includes(client) || provider === 'outlook') {
    assert.ok(g.meta.title.length <= TITLE_MAX, `${where} title is ${g.meta.title.length} chars`);
    assert.ok(g.meta.description.length >= 110 && g.meta.description.length <= 160,
      `${where} description is ${g.meta.description.length} chars`);
  }
  assert.equal(g.steps.length, 5, where);
  assert.ok(g.faq.length >= 3, where);
  assert.ok(g.steps.every((s) => !s.h.includes('{') && !s.p.includes('{')), `${where} has an unfilled token`);
  assert.ok(!`${g.eyebrow} ${g.stepsTitle} ${g.note ?? ''}`.includes('{'), `${where} has an unfilled token`);
  assert.equal(g.parent.href, `/connect/${provider}`);
  if (hasClientGuide(provider, SIBLING_OF[client], locale)) {
    assert.equal(g.sibling.href, `/connect/${provider}/${SIBLING_OF[client]}`, where);
  } else if (g.sibling.href.startsWith('/blog/')) {
    assert.equal(locale, 'en', where);
    assert.ok(existsSync(new URL(`../blog/posts/${g.sibling.href.slice(6)}.js`, import.meta.url)), where);
  } else {
    const [, , slug, target] = g.sibling.href.split('/');
    assert.ok(hasClientGuide(slug, target, locale), where);
  }
  assert.ok(g.sibling.label, where);
  assert.equal(g.clientDocs.href, `/docs/${client}`, where);
  assert.match(g.answer, ANSWER_RE[client], where);
  // A second button is an https link from install-links.mjs or absent.
  if (g.listing) assert.match(g.listing.href, /^https:\/\//, where);
}

test('every page: H1 matches the title, steps, an FAQ, links to parent and sibling', async () => {
  for (const params of clientGuideParams()) {
    checkGuide(await getClientGuide(params.locale, params.provider, params.client), params);
  }
  // The Copilot copy is checked even while its pages wait for /docs/copilot.
  for (const provider of TOP) {
    checkGuide(await buildClientGuide('en', provider, 'copilot'), { locale: 'en', provider, client: 'copilot' });
  }
});

test('what each assistant cannot do is said in the answer', async () => {
  for (const provider of TOP) {
    for (const locale of ['en', 'de']) {
      const muse = await getClientGuide(locale, provider, 'muse');
      assert.match(muse.answer, /Meta AI/, `${locale} ${provider} muse`);
      assert.match(muse.answer, /WhatsApp|Gmail/, `${locale} ${provider} muse`);
    }
    const copilot = await buildClientGuide('en', provider, 'copilot');
    assert.match(copilot.answer, /personal Microsoft Copilot app cannot/, provider);
  }
});

test('Gemini guides: the link that fills in the URL, a phone browser, never "US only"', async () => {
  for (const locale of CLIENT_GUIDE_LOCALES) {
    const gemini = copy(locale).clients.gemini;
    assert.equal(gemini.steps[0].p.split('https://gemini.google.com/customize/connectors?mcp_url=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp').length, 2, locale);
    assert.match(gemini.steps[0].p, /phone|móvil|téléphone|celular|手机/i, locale);
    assert.match(gemini.steps[0].p, /\+ Custom/, `${locale}: the manual path stays next to the link`);
    assert.match(gemini.steps[0].p, /Settings.*Connected Apps.*Custom apps/, locale);
    assert.match(gemini.note, /18/, locale);
    assert.match(gemini.note, /US|USA|Estados Unidos|États-Unis|美国/, locale);
    assert.match(gemini.note, /History|Verlauf|historial|historique|histórico|历史记录/, locale);
    for (const [path, value] of leaves(copy(locale))) {
      if (typeof value !== 'string' || !/gemini/i.test(path)) continue;
      const where = `${locale} ${path}`;
      assert.ok(!/US only|only in the US|English only|only in English|on a computer, open|only be added in the web app/i.test(value), where);
      assert.ok(!/nur in den USA|nur auf Englisch|nur Englisch|nicht in Ihrem Land|not available in your country/i.test(value), where);
      assert.ok(!/Gemini Spark/.test(value), where);
    }
  }
});

test('the provider page links its guides where they exist, nothing elsewhere', async () => {
  const links = await clientGuideLinksFor('icloud', 'de');
  assert.deepEqual(links.links.map((l) => l.href), [
    '/connect/icloud/claude', '/connect/icloud/chatgpt', '/connect/icloud/gemini', '/connect/icloud/muse',
    '/connect/icloud/grok',
  ]);
  const en = await clientGuideLinksFor('icloud', 'en');
  assert.deepEqual(en.links.map((l) => l.href), [
    '/connect/icloud/claude', '/connect/icloud/chatgpt', '/connect/icloud/gemini', '/connect/icloud/muse',
    '/connect/icloud/grok', ...(COPILOT_LIVE ? ['/connect/icloud/copilot'] : []),
  ]);
  const strato = await clientGuideLinksFor('strato', 'de');
  assert.deepEqual(strato.links.map((l) => l.href), ['/connect/strato/claude', '/connect/strato/chatgpt']);
  assert.equal(await clientGuideLinksFor('icloud', 'zh'), null);
  assert.equal(await clientGuideLinksFor('gmail', 'en'), null);
  assert.deepEqual((await clientGuideLinksFor('outlook', 'en')).links.map((l) => l.href), ['/connect/outlook/gemini']);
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
