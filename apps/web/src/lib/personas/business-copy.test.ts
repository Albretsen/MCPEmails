import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { businessGuides } from './business.mjs';
import { fileURLToPath } from 'node:url';

import {
  BUSINESS_EXTRA_INBOX_MONTHLY_CENTS,
  BUSINESS_INCLUDED_INBOXES,
  FREE_ACTION_ALLOWANCE,
  FREE_ACTION_GRACE_DAYS,
  PLANS,
  PRO_INBOX_CAP,
} from '../stripe/plans.ts';

/**
 * The business-positioning copy, pinned.
 *
 * On 2026-09-20 the site stopped describing the buyer as one person with
 * mailboxes of their own, and started describing the buyer who actually pays:
 * one operator running several company mailboxes (info@, sales@, invoices@).
 * That change is copy in five languages across four surfaces, which is exactly
 * the kind of change that rots one string at a time:
 *
 *   - a translator leaves a value in English, or drops a key, and nothing
 *     notices because a missing key renders as an empty cell, not an error;
 *   - someone "tidies" the comparison table back to "Just you" for Pro, which
 *     is true about logins and tells every company it belongs on Business;
 *   - a well-meant edit names a provider or a certification we cannot support.
 *     There is no SOC 2 report, no data-residency choice and no Enterprise
 *     tier, and each of those has already been removed from this site once.
 *   - Microsoft 365 is oversold. Outlook / Microsoft 365 connects (live since
 *     2026-09-26), but a work tenant on Microsoft's default consent policy
 *     needs its IT admin to approve the app once first. Before the launch this
 *     copy was banned from naming Outlook at all; now it may, as long as it
 *     never calls Microsoft 365 "one click" and names the admin approval
 *     wherever it offers Microsoft 365 to a company.
 *
 * Everything here reads files from disk; nothing renders. The rendered checks
 * (status codes, canonical, hreflang, sitemap) are done against a built server
 * before release, not here.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, '../../..');
const LOCALES = ['en', 'es', 'fr', 'nb', 'zh', 'de'] as const;
type Locale = (typeof LOCALES)[number];
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function readText(rel: string): string {
  return readFileSync(path.join(webRoot, rel), 'utf8');
}

function readJson(rel: string): Json {
  return JSON.parse(readText(rel)) as Json;
}

const messages = (locale: Locale, ns: string) => readJson(`messages/${locale}/${ns}.json`);
const imap = (locale: Locale) => readJson(`src/lib/connect/content/${locale}/imap.json`);

/** Every string leaf as [dotted.path, value]. Arrays index as `items.0.q`. */
function leaves(node: Json, prefix = ''): [string, string][] {
  if (typeof node === 'string') return [[prefix, node]];
  if (Array.isArray(node)) {
    return node.flatMap((child, i) => leaves(child, prefix ? `${prefix}.${i}` : String(i)));
  }
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([k, child]) => leaves(child, prefix ? `${prefix}.${k}` : k));
  }
  return [];
}

function at(node: Json, dotted: string): Json | undefined {
  let cur: Json | undefined = node;
  for (const part of dotted.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = Array.isArray(cur) ? cur[Number(part)] : (cur as { [k: string]: Json })[part];
  }
  return cur;
}

function str(node: Json, dotted: string, label: string): string {
  const value = at(node, dotted);
  assert.equal(typeof value, 'string', `${label}: ${dotted} is missing or not a string`);
  return value as string;
}

// U+2014 em dash and U+2015 horizontal bar. The house rule is commas, periods,
// colons or parentheses instead, in every locale.
const EM_DASH = new RegExp('[' + String.fromCharCode(0x2014, 0x2015) + ']');

// Claims this product cannot support. Matched case-insensitively against the
// strings this change wrote, never against whole legacy files.
const BANNED_CLAIMS = /exchange online|soc\s*-?\s*2|data residency|enterprise|hipaa|iso\s*27001/i;
// The pricing page's Enterprise row (enterprise.*) is the one place the word is
// allowed: Asgeir decided on a talk-to-us row. Every other claim stays banned there.
const BANNED_CLAIMS_ENTERPRISE_ROW = /exchange online|soc\s*-?\s*2|data residency|hipaa|iso\s*27001|\bsso\b|saml|oidc/i;
const bannedFor = (file: string, key: string) =>
  file === 'pricing' && key.startsWith('enterprise.') ? BANNED_CLAIMS_ENTERPRISE_ROW : BANNED_CLAIMS;

// Microsoft 365 may be named, but never as instant: a company tenant usually
// needs its IT admin to approve the app once, so "one click" (in any of the
// five languages) in the same sentence as Outlook / Microsoft 365 is a false
// promise to exactly the buyer this page is for.
const MICROSOFT = /outlook|microsoft\s*365|office\s*365/i;
const ONE_CLICK = /one[\s-]?click|single click|instant(ly)?|un\s+(solo\s+)?clic|en un clic|ett\s+klikk|一键|一次点击/i;
// Where business copy offers Microsoft 365, the admin caveat travels with it.
const ADMIN_APPROVAL = /admin|administra|管理员/i;

function microsoftOverclaim(value: string): string | null {
  for (const sentence of value.split(/(?<=[.!?。！？])\s*/)) {
    if (MICROSOFT.test(sentence) && ONE_CLICK.test(sentence)) return sentence;
  }
  return null;
}

/** The strings this change wrote in files that also hold older copy. */
const CHANGED_PATHS: Record<'pricing' | 'home' | 'imap', string[]> = {
  pricing: [
    'meta.description',
    'hero.lead',
    'plans.personal.desc',
    'plans.solo.desc',
    'comparison.sections.usage.rows.members',
    'comparison.values.oneSeat',
    'comparison.values.tenMailboxes',
    'comparison.values.businessMailboxes',
    'comparison.values.unlimitedPeople',
    // 2026-10-19: the Enterprise row under the cards.
    'enterprise.title',
    'enterprise.body',
    'faq.items.5.a',
    // 2026-09-29: the operator question, inserted at 6, pushed "What if I
    // need a fourth inbox?" to 7.
    'faq.items.6.q',
    'faq.items.6.a',
    'faq.items.7.a',
    'cardsFootnote.business',
    'ctaBand.sub',
  ],
  home: [
    'hero.businessLine',
    'pricing.sub',
    'pricing.tiers.personal.desc',
    'pricing.tiers.solo.desc',
    'pricing.businessLink',
    'footer.linkBusiness',
  ],
  imap: [
    'meta.description',
    'hero.lead',
    'hero.answer',
    'persona.intro',
    'persona.label',
    'setup.0.p',
    'ctaBand.title',
  ],
};

/* ─── /for/business copy ────────────────────────────────────── */

test('forBusiness exists in all five locales with identical keys and no empty values', () => {
  const reference = leaves(messages('en', 'forBusiness')).map(([k]) => k).sort();
  assert.ok(reference.length > 60, `expected a full page of copy, found ${reference.length} strings`);
  for (const locale of LOCALES) {
    const entries = leaves(messages(locale, 'forBusiness'));
    assert.deepEqual(
      entries.map(([k]) => k).sort(),
      reference,
      `${locale}: forBusiness.json keys differ from en`,
    );
    for (const [key, value] of entries) {
      assert.ok(value.trim().length > 0, `${locale}: forBusiness ${key} is empty`);
    }
  }
});

test('forBusiness carries every key the page renders', () => {
  // BusinessView reads copy by key with no fallback, so a key it names and the
  // JSON lacks is a render crash in production, not a blank. The key lists are
  // read out of the component so the two cannot drift apart silently.
  const view = readText('components/marketing/BusinessView.jsx');
  const lists: Record<string, string> = {
    PAIN_KEYS: 'pains.items',
    DOES_KEYS: 'does.items',
    SAFETY_KEYS: 'safety.items',
    PLAN_KEYS: 'pricing.items',
  };
  const copy = messages('en', 'forBusiness');
  for (const [constant, base] of Object.entries(lists)) {
    const match = view.match(new RegExp(`const ${constant} = \\[([^\\]]+)\\]`));
    assert.ok(match, `BusinessView no longer declares ${constant}`);
    const keys = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    assert.ok(keys.length > 0, `${constant} is empty`);
    for (const key of keys) {
      str(copy, `${base}.${key}.h`, 'en forBusiness');
      str(copy, `${base}.${key}.p`, 'en forBusiness');
    }
  }
  for (const key of [
    'meta.title', 'meta.description', 'hero.titleLine1', 'hero.titleLine2', 'hero.lead',
    'safety.link', 'providers.ctaImap', 'providers.ctaGmail', 'providers.ctaIonos',
    'providers.ctaMatrix', 'providers.ctaMicrosoft', 'pricing.note', 'pricing.cta', 'faq.items.0.q', 'faq.items.0.a',
    'ctaBand.title', 'ctaBand.ctaPrimary', 'ctaBand.ctaSecondary',
  ]) {
    str(copy, key, 'en forBusiness');
  }
});

test('the forBusiness translations are translations, not English copies', () => {
  // A handful of one-word labels are genuinely the same word in two languages.
  // Anything longer that matches English is an untranslated string.
  const SAME_WORD_ALLOWED = new Set(['Routine', 'Control']);
  const english = new Map(leaves(messages('en', 'forBusiness')));
  for (const locale of LOCALES.filter((l) => l !== 'en')) {
    let identical = 0;
    for (const [key, value] of leaves(messages(locale, 'forBusiness'))) {
      if (value !== english.get(key)) continue;
      identical += 1;
      assert.ok(
        SAME_WORD_ALLOWED.has(value),
        `${locale}: forBusiness ${key} is still English ("${value.slice(0, 60)}")`,
      );
    }
    assert.ok(identical <= 2, `${locale}: ${identical} strings are identical to English`);
  }
});

test('the forBusiness prices and the Free allowance come from the plan catalogue', () => {
  // The page quotes three prices and the Free allowance in prose, in five
  // languages. plans.ts is the source; a reprice must fail here, not ship a
  // page that contradicts checkout.
  const dollars = (id: 'personal' | 'solo' | 'pro') => String(PLANS[id].monthlyPriceCents / 100);
  assert.equal(PLANS.personal.limits.maxInboxes, 3, 'the page says Personal covers up to three');
  assert.equal(PLANS.solo.limits.maxInboxes, PRO_INBOX_CAP, `the page says Pro covers up to ${PRO_INBOX_CAP}`);
  assert.equal(PLANS.solo.limits.maxMembers, 1, 'the page says Pro is one login');
  for (const locale of LOCALES) {
    const copy = messages(locale, 'forBusiness');
    const personal = str(copy, 'pricing.items.personal.h', locale);
    const pro = str(copy, 'pricing.items.pro.h', locale);
    const team = str(copy, 'pricing.note', locale);
    const free = str(copy, 'pricing.items.free.p', locale);
    assert.match(personal, new RegExp(`(^|\\D)${dollars('personal')}(\\D|$)`), `${locale}: Personal price`);
    assert.match(pro, new RegExp(`(^|\\D)${dollars('solo')}(\\D|$)`), `${locale}: Pro price`);
    assert.match(team, new RegExp(`(^|\\D)${dollars('pro')}(\\D|$)`), `${locale}: Business price`);
    assert.match(team, new RegExp(`(^|\\D)${BUSINESS_EXTRA_INBOX_MONTHLY_CENTS / 100}(\\D|$)`), `${locale}: Business per-mailbox price`);
    assert.match(pro, new RegExp(`(^|\\D|[^\\d])${PRO_INBOX_CAP}|\\b(ten|ti|diez|dix|zehn)\\b|十`, 'i'), `${locale}: Pro's mailbox cap`);
    assert.ok(free.includes(String(FREE_ACTION_ALLOWANCE)), `${locale}: Free allowance in "${free}"`);
    assert.ok(free.includes(String(FREE_ACTION_GRACE_DAYS)), `${locale}: Free grace days in "${free}"`);
  }
});

/* ─── Copy rules, every surface this change touched ─────────── */

test('no em dash in any locale, on any surface this change touched', () => {
  for (const locale of LOCALES) {
    const surfaces: [string, Json][] = [
      ['forBusiness.json', messages(locale, 'forBusiness')],
      ['pricing.json', messages(locale, 'pricing')],
      ['home.json', messages(locale, 'home')],
      ['imap.json', imap(locale)],
    ];
    for (const [name, json] of surfaces) {
      for (const [key, value] of leaves(json)) {
        assert.ok(!EM_DASH.test(value), `${locale}/${name} ${key} contains an em dash`);
      }
    }
  }
});

test('none of the new copy makes a claim the product cannot support', () => {
  for (const locale of LOCALES) {
    for (const [key, value] of leaves(messages(locale, 'forBusiness'))) {
      assert.ok(!BANNED_CLAIMS.test(value), `${locale}: forBusiness ${key} claims "${value.match(BANNED_CLAIMS)?.[0]}"`);
      const overclaim = microsoftOverclaim(value);
      assert.equal(overclaim, null, `${locale}: forBusiness ${key} promises Microsoft 365 in one click: "${overclaim}"`);
    }
    const files = { pricing: messages(locale, 'pricing'), home: messages(locale, 'home'), imap: imap(locale) };
    for (const [file, paths] of Object.entries(CHANGED_PATHS) as [keyof typeof files, string[]][]) {
      for (const key of paths) {
        const value = str(files[file], key, `${locale} ${file}`);
        assert.ok(value.trim().length > 0, `${locale}: ${file} ${key} is empty`);
        const banned = bannedFor(file, key);
        assert.ok(!banned.test(value), `${locale}: ${file} ${key} claims "${value.match(banned)?.[0]}"`);
        const overclaim = microsoftOverclaim(value);
        assert.equal(overclaim, null, `${locale}: ${file} ${key} promises Microsoft 365 in one click: "${overclaim}"`);
      }
    }
  }
  for (const locale of LOCALES) {
    for (const [key, value] of leaves(at(messages(locale, 'home'), 'examples.items') ?? [])) {
      assert.ok(!BANNED_CLAIMS.test(value), `${locale}: the homepage prompt grid ${key} names a banned claim`);
    }
  }
});

test('forBusiness offers Microsoft 365 only with the admin-approval caveat', () => {
  // The prose that tells a company Microsoft 365 connects must say, in the same
  // string, that an IT admin may have to approve it once. Exempt: the button
  // labels, which sit under the paragraph that carries the caveat, and the
  // meta description, which is a search snippet with no room for it.
  for (const locale of LOCALES) {
    const copy = messages(locale, 'forBusiness');
    const sub = str(copy, 'providers.sub', `${locale} forBusiness`);
    assert.ok(MICROSOFT.test(sub), `${locale}: forBusiness providers.sub no longer mentions Microsoft 365 / Outlook`);
    for (const [key, value] of leaves(copy)) {
      if (!MICROSOFT.test(value) || key === 'meta.description' || key.startsWith('providers.cta')) continue;
      assert.ok(ADMIN_APPROVAL.test(value), `${locale}: forBusiness ${key} names Microsoft 365 without the admin approval`);
    }
  }
  // The guard itself still bites, in more than one language.
  for (const claim of [
    'Microsoft 365 connects in one click.',
    'Outlook: one-click setup for your whole team.',
    'Conecta Microsoft 365 con un solo clic.',
    'Koble til Outlook med ett klikk.',
    'Microsoft 365 一键连接。',
  ]) {
    assert.notEqual(microsoftOverclaim(claim), null, `the Microsoft guard missed "${claim}"`);
  }
  assert.equal(microsoftOverclaim('Gmail in one click. Outlook signs in with Microsoft.'), null);
});

test('the changed strings are translated in every non-English locale', () => {
  const english = { pricing: messages('en', 'pricing'), home: messages('en', 'home'), imap: imap('en') };
  for (const locale of LOCALES.filter((l) => l !== 'en')) {
    const files = { pricing: messages(locale, 'pricing'), home: messages(locale, 'home'), imap: imap(locale) };
    for (const [file, paths] of Object.entries(CHANGED_PATHS) as [keyof typeof files, string[]][]) {
      for (const key of paths) {
        assert.notEqual(
          str(files[file], key, `${locale} ${file}`),
          str(english[file], key, `en ${file}`),
          `${locale}: ${file} ${key} is still English`,
        );
      }
    }
  }
});

test('next-intl strings carry no quoted ICU escapes', () => {
  // An apostrophe directly before "<" or "{" is an ICU escape. It renders
  // literally in production, so the rule is to reword, never to escape. Only
  // the strings that pass through next-intl matter; forBusiness and imap are
  // read as plain JSON.
  for (const locale of LOCALES) {
    const files = { pricing: messages(locale, 'pricing'), home: messages(locale, 'home') };
    for (const file of ['pricing', 'home'] as const) {
      for (const key of CHANGED_PATHS[file]) {
        const value = str(files[file], key, `${locale} ${file}`);
        assert.ok(!/'[<{]|[>}]'/.test(value), `${locale}: ${file} ${key} has an ICU quote escape`);
      }
    }
    const link = str(files.home, 'pricing.businessLink', locale);
    assert.match(link, /<business>[^<]+<\/business>/, `${locale}: businessLink lost its <business> tag`);
  }
});

/* ─── Plan descriptions and the comparison table ────────────── */

test('Personal and Pro are described as company plans, identically everywhere', () => {
  for (const locale of LOCALES) {
    const pricing = messages(locale, 'pricing');
    const home = messages(locale, 'home');
    for (const [tier, homeTier] of [['personal', 'personal'], ['solo', 'solo']] as const) {
      assert.equal(
        str(pricing, `plans.${tier}.desc`, locale),
        str(home, `pricing.tiers.${homeTier}.desc`, locale),
        `${locale}: the ${tier} description differs between /pricing and the home page`,
      );
    }
  }
  // The JSON-LD Offer descriptions come from plans.ts, in English.
  const pricing = messages('en', 'pricing');
  assert.equal(str(pricing, 'plans.personal.desc', 'en'), PLANS.personal.description);
  assert.equal(str(pricing, 'plans.solo.desc', 'en'), PLANS.solo.description);
  assert.match(PLANS.personal.description, /business/i);
  assert.match(PLANS.solo.description, /business/i);
});

test('the consumer framing does not come back on the English pricing surfaces', () => {
  // "Every mailbox you own" is the phrase that did the damage: a company does
  // not own sales@, it operates it. "Side business" and "one more" describe a
  // life, not a company.
  const STALE = /you own|side business|and one more|still one person/i;
  const surfaces: [string, Json][] = [
    ['pricing.json', messages('en', 'pricing')],
    ['home.json', messages('en', 'home')],
    ['docs.json cta', at(messages('en', 'docs'), 'cta') ?? null],
    ['forFounders.json faq', at(messages('en', 'forFounders'), 'faq') ?? null],
  ];
  for (const [name, json] of surfaces) {
    for (const [key, value] of leaves(json)) {
      assert.ok(!STALE.test(value), `en/${name} ${key} still says "${value.match(STALE)?.[0]}"`);
    }
  }
  assert.ok(!STALE.test(PLANS.personal.description) && !STALE.test(PLANS.solo.description));
});

test('Pro still reads as one seat, truthfully', () => {
  // The repositioning must not overclaim: Pro is one login. The FAQ answer that
  // compares the tiers has to keep saying so, and Business stays the plan for
  // more people or more mailboxes.
  assert.equal(PLANS.solo.limits.maxMembers, 1);
  const answer = str(messages('en', 'pricing'), 'faq.items.5.a', 'en');
  assert.match(answer, /Pro is still one seat/);
  assert.match(answer, /Business is for more mailboxes or more people/);
  assert.ok(answer.includes(`up to ${PRO_INBOX_CAP} connected mailboxes`), 'the comparison answer states the Pro cap');
});

test('"Just you" is gone from the comparison table, in every locale', () => {
  const OLD_VALUES = ['Just you', 'Solo tú', 'Vous seul', 'Bare deg', '仅你自己'];
  for (const locale of LOCALES) {
    const pricing = messages(locale, 'pricing');
    assert.equal(at(pricing, 'comparison.values.ownerOnly'), undefined, `${locale}: values.ownerOnly is back`);
    str(pricing, 'comparison.values.oneSeat', locale);
    str(pricing, 'comparison.values.tenMailboxes', locale);
    str(pricing, 'comparison.values.businessMailboxes', locale);
    str(pricing, 'comparison.values.unlimitedPeople', locale);
    for (const [key, value] of leaves(pricing)) {
      for (const old of OLD_VALUES) {
        assert.ok(!value.includes(old), `${locale}: pricing ${key} still says "${old}"`);
      }
    }
  }
  assert.equal(str(messages('en', 'pricing'), 'comparison.values.oneSeat', 'en'), '1 person');
  assert.equal(str(messages('en', 'pricing'), 'comparison.sections.usage.rows.members', 'en'), 'People who can sign in');
  assert.equal(str(messages('en', 'pricing'), 'comparison.values.tenMailboxes', 'en'), `Up to ${PRO_INBOX_CAP} mailboxes`);
  assert.ok(
    str(messages('en', 'pricing'), 'comparison.values.businessMailboxes', 'en').startsWith(`${BUSINESS_INCLUDED_INBOXES} included`),
    'the Business inbox cell states the included mailboxes',
  );
});

test('the comparison table wires Pro to the seat count and the company-mailbox value', () => {
  const client = readText('components/marketing/PricingClient.jsx');
  assert.ok(!client.includes('values.ownerOnly'), 'PricingClient still references values.ownerOnly');
  const row = (key: string) => {
    const match = client.match(new RegExp(`\\{ key: '${key}',[^}]*\\}`));
    assert.ok(match, `PricingClient has no '${key}' row`);
    return match[0];
  };
  assert.match(row('members'), /solo: 'values\.oneSeat'/);
  assert.match(row('members'), /pro: 'values\.unlimitedPeople'/);
  assert.match(row('inboxes'), /solo: 'values\.tenMailboxes'/);
  assert.match(row('inboxes'), /pro: 'values\.businessMailboxes'/);

  // A missing message key renders an empty cell instead of failing the build,
  // so every values.* key the table names has to exist in every locale.
  const referenced = new Set([...client.matchAll(/'values\.([A-Za-z0-9]+)'/g)].map((m) => m[1]));
  assert.ok(referenced.size >= 10, 'expected the table to reference its value keys');
  for (const locale of LOCALES) {
    for (const key of referenced) {
      str(messages(locale, 'pricing'), `comparison.values.${key}`, locale);
    }
  }
});

/* ─── The homepage prompt grid ──────────────────────────────── */

test('the homepage prompt grid keeps at least two company-mailbox prompts', () => {
  // Prompts and outcomes live in home.examples.items; the tool chips are
  // EXAMPLE_TOOLS in Sections.jsx, one entry per card.
  const source = readText('components/marketing/Sections.jsx');
  const grid = source.match(/const EXAMPLE_TOOLS = \[[\s\S]*?\n\];/);
  assert.ok(grid, 'Sections.jsx no longer declares EXAMPLE_TOOLS');
  const cards = [...grid[0].matchAll(/\[([^\[\]]*)\]/g)];
  assert.equal(cards.length, 6, 'the grid is laid out for six cards');
  for (const locale of LOCALES) {
    const items = at(messages(locale, 'home'), 'examples.items');
    assert.ok(Array.isArray(items) && items.length === 6, `${locale}: home.examples.items needs six cards`);
    const prompts = items.map((item, i) => str(item, 'prompt', `${locale} examples.items.${i}`));
    const departmental = prompts.filter((p) => /\b(sales|info|invoices|support|billing|accounts)@/.test(p));
    assert.ok(departmental.length >= 2, `${locale}: only ${departmental.length} prompt(s) name a company role address`);
  }
  // Tool chips must be real tool names.
  const REAL_TOOLS = new Set([
    'inbox_list', 'email_read', 'email_organize', 'email_delete', 'email_compose',
    'email_search_and_move', 'folder', 'folder_list', 'draft', 'draft_list',
    'schedule', 'schedule_list', 'contact_search', 'automation', 'automation_read',
  ]);
  for (const card of cards) {
    for (const tool of card[1].matchAll(/"([^"]+)"/g)) {
      assert.ok(REAL_TOOLS.has(tool[1]), `the grid shows a tool that does not exist: ${tool[1]}`);
    }
  }
});

/* ─── /connect/imap ─────────────────────────────────────────── */

test('/connect/imap leads with the company-mailbox operator and links to /for/business', () => {
  for (const locale of LOCALES) {
    const content = imap(locale);
    assert.equal(str(content, 'persona.href', locale), '/for/business');
    str(content, 'persona.intro', locale);
    str(content, 'persona.label', locale);
  }
  const en = imap('en');
  assert.match(str(en, 'hero.lead', 'en'), /^Connect every mailbox your company runs/);
  // The SEO targets survive the rewrite.
  const pitch = ['meta.title', 'meta.description', 'hero.titleLine1', 'hero.titleLine2', 'hero.lead', 'hero.answer']
    .map((key) => str(en, key, 'en'))
    .join(' ');
  for (const term of ['IMAP', 'SMTP', 'MCP', 'AI agent']) {
    assert.ok(pitch.includes(term), `/connect/imap lost the target term "${term}"`);
  }
  // Free is one inbox. The page must keep saying so, and must not promise more.
  assert.equal(PLANS.free.limits.maxInboxes, 1);
  assert.match(str(en, 'setup.0.p', 'en'), /free plan connects one inbox/i);
  assert.match(str(en, 'hero.meta0', 'en'), /^1 inbox free/);
});

/* ─── Registration ──────────────────────────────────────────── */

test('/for/business is routed, in the sitemap, linked, and kept out of the global bundle', () => {
  // A marketing path missing from MARKETING_PATHS never reaches its own route:
  // it falls through to the Supabase branch of the proxy and 404s.
  assert.match(readText('proxy.ts'), /'\/for\/business',/);
  assert.match(readText('app/sitemap.ts'), /path: '\/for\/business'/);
  const sections = readText('components/marketing/Sections.jsx');
  assert.ok(sections.includes('href="/for/business"'), 'the home page / footer no longer links to /for/business');
  assert.ok(readText('public/llms.txt').includes('https://mcpemails.com/for/business'));

  // Everything in MARKETING_NAMESPACES is serialised into the HTML of every
  // marketing page. This page loads its own copy on the server instead.
  const request = readText('src/i18n/request.ts');
  const namespaces = request.match(/MARKETING_NAMESPACES = \[([^\]]+)\]/);
  assert.ok(namespaces, 'request.ts no longer declares MARKETING_NAMESPACES');
  assert.ok(!namespaces[1].includes('forBusiness'), 'forBusiness must not be a global next-intl namespace');
  assert.doesNotMatch(
    readText('components/marketing/BusinessView.jsx'),
    /^\s*['"]use client['"]/,
    'BusinessView must stay a server component, or its copy has to become a global namespace',
  );
});

test('the homepage hero and the pricing cards point a company at /for/business, in every locale', () => {
  const sections = readText('components/marketing/Sections.jsx');
  assert.match(sections, /t\.rich\('hero\.businessLine'[\s\S]{0,120}href="\/for\/business"/);
  const pricing = readText('components/marketing/PricingClient.jsx');
  assert.match(pricing, /t\.rich\('cardsFootnote\.business'[\s\S]{0,120}href="\/for\/business"/);
  for (const locale of LOCALES) {
    for (const [file, key] of [['home', 'hero.businessLine'], ['pricing', 'cardsFootnote.business']] as const) {
      const value = str(messages(locale, file), key, `${locale} ${file}`);
      // Exactly one link, with its text inside it.
      assert.match(value, /^[^<]*<business>[^<]+<\/business>[^<]*$/, `${locale}: ${file} ${key} must carry one <business> link`);
    }
  }
});

test('the operator FAQ answer names Pro for one person and Business for a second login or more than 10 mailboxes', () => {
  for (const locale of LOCALES) {
    const answer = str(messages(locale, 'pricing'), 'faq.items.6.a', `${locale} pricing`);
    assert.ok(answer.includes('Pro'), `${locale}: the operator answer must name Pro`);
    assert.ok(answer.includes('Business'), `${locale}: the operator answer must say when Business applies`);
    assert.ok(!/\bTeam\b/.test(answer), `${locale}: the operator answer still names the retired Team plan`);
    assert.ok(answer.includes(String(PRO_INBOX_CAP)), `${locale}: the operator answer must state the ${PRO_INBOX_CAP}-mailbox line`);
    // It names Microsoft 365, so it carries the admin-approval caveat.
    assert.ok(ADMIN_APPROVAL.test(answer), `${locale}: the operator answer names Microsoft 365 without the admin approval`);
  }
});

test('business guide labels and both hero variants are localized for the launch locales', () => {
  const enLabels = Object.keys(businessGuides.en).filter(key => key !== 'customDomain');
  for (const locale of ['nb', 'es', 'fr'] as const) {
    const guides = businessGuides[locale];
    assert.deepEqual(Object.keys(guides).sort(), [...enLabels].sort());
    for (const key of Object.keys(guides) as Array<keyof typeof guides>) {
      assert.ok(guides[key].trim());
      assert.notEqual(guides[key], businessGuides.en[key]);
    }
    const base = messages(locale, 'forBusiness');
    const seats = readJson(`src/lib/billing/business-seat-copy/${locale}.json`);
    for (const field of ['titleLine1', 'titleLine2']) {
      assert.equal(str(seats, `forBusiness.hero.${field}`, locale), str(base, `hero.${field}`, locale));
    }
    assert.match(str(base, 'hero.titleLine2', locale), /ChatGPT.*Claude/);
  }
});

test('the English business page serves solo and team buyers under both pricing models', () => {
  const base = messages('en', 'forBusiness');
  const seats = readJson('src/lib/billing/business-seat-copy/en.json');
  assert.match(str(base, 'meta.title', 'business'), /small business/i);
  for (const hero of [at(base, 'hero'), at(seats, 'forBusiness.hero')]) {
    assert.ok(hero);
    const heading = ['titleLine1', 'titleLine2'].map((key) => str(hero, key, 'hero')).join(' ');
    assert.match(heading, /business email/i);
    assert.match(heading, /ChatGPT/);
    assert.match(heading, /Claude/);
  }
  const view = readText('components/marketing/BusinessView.jsx');
  for (const path of ['for/teams', 'for/agencies', 'for/customer-support', 'for/accountants',
    'for/real-estate', 'for/ecommerce', 'connect/google-workspace', 'connect/custom-domain']) {
    assert.ok(view.includes(`href="/${path}"`), `missing /${path}`);
  }
  assert.match(view, /providerLocales\('google-workspace'\).includes\(locale\)/);
  assert.match(readText('app/lab/air-final/Launch.tsx'), /href="\/for\/business"/);
});
