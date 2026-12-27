// The length of every Chinese, Japanese and Korean meta description, on every
// page the sitemap lists.
//
// Run: npm run test:cjk-descriptions (from apps/web).
//
// 100 to 130 characters, decided 2026-12-26 for the Chinese search pages. Baidu
// and Bing show about the first 75, so those have to carry the message; the rest
// is for the engines and assistants that take more. The limit for all languages
// (160, in meta-lengths.test.mjs) was made for Latin letters: a good English
// description translated into Chinese comes out at 60 to 90 characters.
//
// This asks the real routes for their metadata, so it needs no list of page
// kinds: a new page is held to it on the day it joins the sitemap.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { metadataAt } from '../../../scripts/test-pages.mjs';
import sitemap from '../../../app/sitemap.ts';

const MIN = 100;
const MAX = 130;

/** What tells a text in the language from the English one a page shows until it is translated. */
const OWN_SCRIPT = {
  zh: /\p{Script=Han}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  ko: /\p{Script=Hangul}/u,
};

/**
 * Descriptions from before this test that still have to be rewritten, by
 * language and address. Only ever shorten it: a page that fits has to leave (the
 * test names it), and a new page never joins.
 *
 * The texts, at `meta.description` unless it says otherwise:
 *   /connect/<mailbox>             src/lib/connect/content/<language>/<mailbox>.json
 *   /docs/<AI app>                 src/lib/clients/content/<language>/<app>.json
 *   /docs/clients                  src/lib/clients/ui.mjs
 *   /blog/<post>                   src/lib/blog/translations/<post>/<language>.js, `description`
 *   /invoice-collection/<program>  app/[locale]/invoice-collection/[provider]/<program>.mjs
 *   /native-connectors-vs-mcp      src/lib/compare/native-connectors/<language>.json
 *   /tools/email-settings-lookup   src/lib/tools/email-settings-lookup/<language>.json
 *   /status, /help                 src/lib/{status/content,support/help-content}/<language>.json
 *   /changelog                     src/lib/changelog/copy.mjs
 *   /trust, /withdrawal, /dpa, /cancel, /developers, /docs/{read-only-access,api,connection-addresses}
 *                                  content.mjs next to the page in app/[locale]
 *   all others                     messages/<language>/<page>.json
 */
const TO_REWRITE = {
  zh: {
    '/': [
      'about', 'blog', 'cancel', 'changelog', 'docs', 'dpa', 'help', 'native-connectors-vs-mcp', 'pricing',
      'privacy', 'security', 'self-hosting', 'status', 'terms', 'trust', 'withdrawal',
    ],
    '/blog': [
      '7-things-ai-agent-can-do-with-inbox-access', 'ai-email-for-agencies-and-client-work',
      'automated-email-triage-rules', 'best-ways-to-let-claude-manage-your-inbox', 'claude-imap-connector',
      'connect-business-email-custom-domain-to-ai-agent', 'connect-claude-to-email',
      'connect-email-to-ai-agent-under-2-minutes', 'connect-icloud-fastmail-imap-to-claude',
      'email-for-ai-agents-cursor-cline-vscode', 'email-signatures-for-claude',
      'give-your-ai-agent-an-inbox', 'hosted-vs-self-hosted-gmail-mcp-server',
      'how-to-give-your-ai-agent-email-access', 'multiple-email-accounts-in-claude-and-chatgpt',
      'oauth-vs-api-keys-ai-email-access', 'why-email-never-stored-matters',
    ],
    '/connect': [
      'aol', 'axigen', 'bluehost', 'cox', 'cpanel', 'domeneshop', 'dreamhost', 'earthlink', 'free-fr',
      'freenet', 'gandi', 'gmx', 'godaddy', 'hey', 'hostgator', 'hushmail', 'icewarp', 'icloud', 'iinet',
      'imap', 'ionos', 'krystal', 'mail-ru', 'mailbox-org', 'mailfence', 'mdaemon', 'migadu',
      'o2-pl', 'one-com', 'onet', 'online-no', 'open-xchange', 'optus', 'orange-fr',
      'plesk', 'poste-io', 'posteo', 'purelymail', 'rackspace', 'riseup', 'sapo', 'scalahosting',
      'seznam', 'siteground', 'smartermail', 'startmail', 'strato', 'terra',
      'tsohost', 'tutanota', 'uol', 'verizon', 'web-de', 'wp-pl', 'yahoo', 'yandex', 'zimbra', 'zoho',
    ],
    '/docs': [
      'api', 'chatgpt', 'clients', 'cline', 'connection-addresses', 'cursor', 'raycast', 'read-only-access',
      'vscode',
    ],
    '/for': ['business', 'founders'],
    '/invoice-collection': ['kingdee'],
    '/tools': ['email-settings-lookup'],
  },
  ja: {
    '/': [
      '', 'about', 'blog', 'cancel', 'changelog', 'connect', 'developers', 'docs', 'dpa', 'help',
      'native-connectors-vs-mcp', 'pricing', 'privacy', 'self-hosting', 'status', 'terms', 'withdrawal',
    ],
    '/blog': [
      'best-ways-to-let-claude-manage-your-inbox', 'can-claude-read-my-email',
      'claude-custom-connectors-explained', 'connect-chatgpt-to-outlook-com-hotmail',
      'connect-claude-to-outlook-com-hotmail', 'connect-yahoo-mail-to-chatgpt-and-claude',
      'email-signatures-for-claude', 'extract-email-attachments-for-ai',
      'is-it-safe-to-give-ai-agent-email-access', 'manage-multiple-email-accounts-with-ai',
      'prevent-duplicate-ai-agent-email-sends', 'what-is-an-app-password',
    ],
    '/connect': [
      'cpanel', 'eonet', 'icloud', 'yahoo-japan',
    ],
    '/docs': [
      'chatgpt', 'clients', 'kiro', 'le-chat', 'muse', 'openclaw', 'providers', 'read-only-access',
    ],
    '/invoice-collection': ['freee'],
    '/tools': ['email-settings-lookup'],
  },
  ko: {
    '/': [
      'about', 'blog', 'cancel', 'changelog', 'connect', 'dpa', 'help', 'native-connectors-vs-mcp',
      'pricing', 'privacy', 'security', 'self-hosting', 'status', 'terms', 'withdrawal',
    ],
    '/blog': ['claude-imap-connector'],
    '/docs': ['chatgpt', 'cowork'],
    '/for': ['business', 'founders'],
    '/invoice-collection': ['ecount'],
    '/tools': ['email-settings-lookup'],
  },
};

// A page with a release date is held to this before it comes out, not on the day.
mock.timers.enable({ apis: ['Date'], now: Date.UTC(2100, 0) });
const addresses = sitemap().map(({ url }) => new URL(url).pathname);

for (const [locale, groups] of Object.entries(TO_REWRITE)) {
  test(`${locale}: every description is ${MIN} to ${MAX} characters long`, async () => {
    const waiting = new Set(
      Object.entries(groups).flatMap(([parent, names]) => names.map((name) => `${parent === '/' ? '' : parent}/${name}`)),
    );
    const wrong = [];
    const fits = [];
    let measured = 0;
    for (const address of addresses) {
      if (address !== `/${locale}` && !address.startsWith(`/${locale}/`)) continue;
      const page = address.slice(locale.length + 1) || '/';
      const { description } = await metadataAt(locale, page);
      assert.ok(description, `${page} has no description`);
      if (!OWN_SCRIPT[locale].test(description)) continue;
      measured += 1;
      const length = [...description].length;
      const fit = length >= MIN && length <= MAX;
      if (waiting.delete(page)) {
        if (fit) fits.push(page);
      } else if (!fit) {
        wrong.push(`${page} (${length}): ${description}`);
      }
    }
    assert.ok(measured > 30, `only ${measured} pages measured`);
    assert.deepEqual(wrong, [], `not ${MIN} to ${MAX} characters:\n${wrong.join('\n')}`);
    assert.deepEqual(fits, [], `these fit now, take them out of TO_REWRITE.${locale}`);
    assert.deepEqual([...waiting], [], `these are no longer pages, take them out of TO_REWRITE.${locale}`);
  });
}
