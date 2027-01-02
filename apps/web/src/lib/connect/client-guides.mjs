import { CHATGPT_DIRECTORY_LISTING_URL } from './chatgpt.mjs';
import { getProvider } from './providers.mjs';
import { isViewable } from './release.mjs';
import { getClient, seeAlsoClients } from '../clients/clients.mjs';
import { docsPageInstallAction } from '../clients/install-links.mjs';
import { clientUi, fill as fillUi } from '../clients/ui.mjs';

/**
 * Per-assistant guide pages under a provider page: /connect/<provider>/claude,
 * /connect/<provider>/chatgpt, /connect/<provider>/gemini,
 * /connect/<provider>/muse, /connect/<provider>/grok and
 * /connect/<provider>/copilot (English only).
 *
 * WHY. On 2026-11-24 Google AI Mode answered "connect Yahoo Mail to Claude or
 * ChatGPT" by quoting competitors' one-page-per-assistant guides, while
 * /connect/yahoo, which ranks near the top in classic search, covers every
 * MCP client on one page and was no longer cited. These pages answer exactly
 * one query each ("Connect Yahoo Mail to Claude"): a direct answer, numbered
 * steps for that assistant, and an FAQ marked up as FAQPage.
 *
 * CLIENT_PROVIDERS and GEMINI_PROVIDERS below are the common and local
 * guide lists. Provider pages and docs only link to published guides.
 *
 * WHERE THE COPY LIVES. src/lib/connect/client-guides/<locale>.json, loaded on
 * the server by the page. Not a next-intl namespace (that would ship it to
 * every marketing page).
 *
 * WHAT THE STEPS CLAIM. Claude: the custom connector flow, the same steps as
 * src/lib/clients/content/<locale>/claude.json (Customize, Connectors, + Add,
 * Add custom connector; Free allows one custom connector). ChatGPT: the Any
 * Mailbox listing in the ChatGPT plugin directory, the same steps as
 * src/lib/connect/chatgpt/<locale>.json. Never claim a Claude directory
 * listing: that submission is still in review.
 * Gemini: the custom app dialog at gemini.google.com, opened by the mcp_url
 * link (it fills in the URL; Google does not document it, so the manual path
 * stays in the same step). A phone's browser works: Google's Android and
 * iPhone help tabs give that route (support.google.com/gemini/answer/17209137).
 * Muse: a custom connector is made by asking Muse in chat, in the Muse app or
 * at muse.ai, never inside WhatsApp (faq.whatsapp.com/1135041965850388). Meta
 * AI is a separate product that cannot add one. Never claim a Muse listing:
 * that submission is in review too.
 * Grok: grok.com/connectors, New Connector, Custom, Name and Server URL, Add
 * MCP (docs.grok.com/grok/connectors). Grok Bot is a separate product on paid
 * plans; its steps are in the note.
 * Copilot: the personal Copilot app takes no custom server, so the steps are
 * GitHub Copilot's (VS Code and Copilot CLI), and the answer says so first.
 *
 * BUTTONS. The second button on a page comes from
 * src/lib/clients/install-links.mjs, the one place install links are built.
 * A guide shows it when that file has an https link for the assistant's /docs
 * slug, and shows no button until then. The values the steps say to paste
 * (Grok's name and URL, the message for Muse) come from the same file, each
 * with a copy button under the steps. Never build a link here.
 */

const TOP_PROVIDERS = Object.freeze(['yahoo', 'icloud', 'imap']);
const WITH_GERMAN_HOSTS = Object.freeze([...TOP_PROVIDERS, 'strato', 'gmx', 'ionos']);
const GEMINI_CORE = Object.freeze(['outlook', ...TOP_PROVIDERS]);
const GEMINI_PROVIDERS = Object.freeze({
  en: [...GEMINI_CORE, 'zoho', 'aol', 'gmx', 'web-de', 'fastmail'],
  de: [...GEMINI_CORE, 'gmx', 'web-de'],
  es: GEMINI_CORE,
  fr: GEMINI_CORE,
  pt: GEMINI_CORE,
  zh: ['outlook', 'imap'],
});
const CLIENT_PROVIDERS = Object.freeze({
  claude: WITH_GERMAN_HOSTS,
  chatgpt: WITH_GERMAN_HOSTS,
  muse: TOP_PROVIDERS,
  grok: TOP_PROVIDERS,
  copilot: TOP_PROVIDERS,
});

export const CLIENT_GUIDE_PROVIDERS = Object.freeze([...new Set([
  ...WITH_GERMAN_HOSTS, ...Object.values(GEMINI_PROVIDERS).flat(),
])]);
export const CLIENT_GUIDE_CLIENTS = Object.freeze(['claude', 'chatgpt', 'gemini', 'muse', 'grok', 'copilot']);
export const CLIENT_GUIDE_LOCALES = Object.freeze(Object.keys(GEMINI_PROVIDERS));
/**
 * The guide each page links as its sibling assistant. Where that guide does
 * not exist (Outlook has a Gemini guide only), the page links the `related`
 * entry in its own copy.
 */
const SIBLING = Object.freeze({
  claude: 'chatgpt',
  chatgpt: 'claude',
  gemini: 'claude',
  muse: 'claude',
  grok: 'chatgpt',
  copilot: 'chatgpt',
});
/** Assistants whose second button and values to paste come from install-links.mjs (ChatGPT's button is its listing). */
const INSTALL_BUTTON_CLIENTS = Object.freeze(['gemini', 'muse', 'grok', 'copilot']);
/** Keep lastmod accurate for the guides that did not change. */
export const clientGuideUpdated = (client) => client === 'gemini' ? '2027-01-02' : '2026-12-27';

export function clientGuidePath(providerSlug, client) {
  return `/connect/${providerSlug}/${client}`;
}

/**
 * True when /<locale>/connect/<provider>/<client> exists and may render.
 *
 * The assistant must also have its /docs/<client> page in that locale: every
 * guide links it, and llms.txt takes the assistant's name from the same
 * registry (src/lib/clients/clients.mjs). So the Copilot guides appear with
 * the `copilot` registry entry and not before.
 */
export function hasClientGuide(providerSlug, client, locale, now = new Date()) {
  if (!CLIENT_GUIDE_PROVIDERS.includes(providerSlug)) return false;
  if (!CLIENT_GUIDE_CLIENTS.includes(client)) return false;
  if (!CLIENT_GUIDE_LOCALES.includes(locale)) return false;
  if (client === 'gemini') {
    if (!GEMINI_PROVIDERS[locale].includes(providerSlug)) return false;
  } else {
    if (locale !== 'en' && (locale !== 'de' || client === 'copilot')) return false;
    if (!CLIENT_PROVIDERS[client].includes(providerSlug)) return false;
  }
  if (!getClient(client)?.locales.includes(locale)) return false;
  const provider = getProvider(providerSlug);
  if (!provider || !isViewable(provider, now)) return false;
  return provider.locales.includes(locale);
}

/** The locales one guide page exists in (hreflang, sitemap, footer). */
export function clientGuideLocales(providerSlug, client, now = new Date()) {
  return CLIENT_GUIDE_LOCALES.filter((l) => hasClientGuide(providerSlug, client, l, now));
}

/** Every { locale, provider, client } to generate. */
export function clientGuideParams(now = new Date()) {
  const out = [];
  for (const provider of CLIENT_GUIDE_PROVIDERS) {
    for (const client of CLIENT_GUIDE_CLIENTS) {
      for (const locale of clientGuideLocales(provider, client, now)) {
        out.push({ locale, provider, client });
      }
    }
  }
  return out;
}

async function loadCopy(locale) {
  const mod = await import(`./client-guides/${locale}.json`);
  return mod.default;
}

/**
 * The second button in the page's hero, or null. ChatGPT links the Any Mailbox
 * listing. The others take the link install-links.mjs has for the assistant's
 * /docs page, and only an https link: a copy-and-open action or a terminal
 * command is not a button this page can render.
 */
function listingFor(client, action, shared) {
  if (client === 'chatgpt') {
    return CHATGPT_DIRECTORY_LISTING_URL
      ? { href: CHATGPT_DIRECTORY_LISTING_URL, label: shared.listingLabel } : null;
  }
  if (action?.kind !== 'link' || !/^https:\/\//.test(action.href ?? '')) return null;
  return { href: action.href, label: shared.listingLabel ?? action.label };
}

/**
 * One guide page built from the copy, without asking whether the page is
 * published. Null when the copy has no such page. getClientGuide() is the
 * gate; the tests use this to check copy for a page that is still held back.
 */
export async function buildClientGuide(locale, providerSlug, client) {
  if (!CLIENT_GUIDE_LOCALES.includes(locale)) return null;
  const copy = await loadCopy(locale);
  const page = copy.pages?.[providerSlug]?.[client];
  const prov = copy.providers?.[providerSlug];
  const shared = copy.clients?.[client];
  if (!page || !prov || !shared) return null;
  const fill = (s) => String(s).replaceAll('{provider}', prov.name).replaceAll('{short}', prov.short ?? prov.name);
  const sibling = SIBLING[client];
  const siblingPage = copy.pages[providerSlug][sibling];
  const action = INSTALL_BUTTON_CLIENTS.includes(client) ? docsPageInstallAction(client, { locale }) : null;
  return {
    client,
    meta: page.meta,
    listing: listingFor(client, action, shared),
    h1: page.h1,
    answer: page.answer,
    eyebrow: fill(shared.eyebrow),
    stepsTitle: fill(shared.stepsTitle),
    steps: [...prov.prep, ...shared.steps].map((s) => ({ h: fill(s.h), p: fill(s.p) })),
    copy: action?.copy ?? null,
    note: shared.note ? fill(shared.note) : null,
    faq: page.faq,
    ui: copy.ui,
    providerName: prov.name,
    providerShort: prov.short ?? prov.name,
    parent: { href: `/connect/${providerSlug}`, label: fill(copy.ui.parentLink) },
    sibling: siblingPage && hasClientGuide(providerSlug, sibling, locale)
      ? { href: clientGuidePath(providerSlug, sibling), label: siblingPage.h1 }
      : { href: page.related.href, label: page.related.label },
    clientDocs: { href: `/docs/${client}`, label: shared.docsLink },
    // The assistant's other products (GitHub Copilot, Grok Bot), which the note
    // names. Not Claude or ChatGPT: they have a guide for this mailbox.
    seeAlso: seeAlsoClients(client, locale)
      .filter((c) => !CLIENT_GUIDE_CLIENTS.includes(c.slug))
      .map((c) => ({ href: `/docs/${c.slug}`, label: fillUi(clientUi(locale).page.related.link, { client: c.name }) })),
  };
}

/**
 * Everything one guide page renders, or null when the page does not exist.
 * `steps` is the provider's own preparation steps followed by the assistant's
 * steps, with {provider} filled in. The FAQ is the page's own entries.
 */
export async function getClientGuide(locale, providerSlug, client) {
  if (!hasClientGuide(providerSlug, client, locale)) return null;
  return buildClientGuide(locale, providerSlug, client);
}

/**
 * The guide links a provider page shows, or null where the provider or the
 * locale has none. Labels are the guide pages' own H1s, so the anchor is the
 * query the page targets.
 */
export async function clientGuideLinksFor(providerSlug, locale) {
  const clients = CLIENT_GUIDE_CLIENTS.filter((c) => hasClientGuide(providerSlug, c, locale));
  if (clients.length === 0) return null;
  const copy = await loadCopy(locale);
  return {
    intro: copy.ui.providerPageIntro,
    links: clients.map((c) => ({
      client: c,
      href: clientGuidePath(providerSlug, c),
      label: copy.pages[providerSlug][c].h1,
    })),
  };
}

/** Links on /docs/gemini use the same locale and release gates as the pages. */
export async function geminiProviderLinks(locale) {
  if (!CLIENT_GUIDE_LOCALES.includes(locale)) return [];
  const copy = await loadCopy(locale);
  return GEMINI_PROVIDERS[locale]
    .filter((slug) => hasClientGuide(slug, 'gemini', locale))
    .map((slug) => ({
      href: clientGuidePath(slug, 'gemini'),
      label: copy.providers[slug].short ?? copy.providers[slug].name,
    }));
}
