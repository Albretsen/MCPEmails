import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { INBOX_CATALOG } from '../../../../../supabase/functions/mcp-server/inbox-catalog.ts';
import { INBOX_SCOPES, INBOX_TOOLS } from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';
import { NEVER_ASKS } from './content/shared.ts';
import { toolKind, toolsOfKind } from './content/tools.ts';
import * as pages from './pages.ts';

const PAGES = {
  '/': pages.home, '/docs': pages.docs, '/privacy': pages.privacy, '/terms': pages.terms, '/support': pages.support,
} as const;
/** The pages that may carry the one sentence about a mailbox password. */
const MAY_SAY_IT = new Set(['/', '/docs', '/privacy']);
const BANNED = /password|app.specific|imap|smtp|dashboard|\u2014|soc ?2|gmail|icloud|yahoo/i;
const MAIN_SITE_ALLOWED = new Set(['https://mcpemails.com/privacy', 'https://mcpemails.com/terms']);

// router.ts imports the whole host; the route table is read from its source.
const ROUTES = new Set(
  [...readFileSync(new URL('./router.ts', import.meta.url), 'utf8').matchAll(/^\s*'GET (\/[^']*)':/gm)].map((m) => m[1]),
);

const rendered = new Map<string, string>();
for (const [path, handler] of Object.entries(PAGES)) rendered.set(path, await handler().text());
rendered.set('404', await pages.notFound().text());
rendered.set('failure', await pages.failure('This page was opened from somewhere else.', 403).text());

const visible = (document: string) => document.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ')
  .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));

test('the route table was read', () => {
  for (const path of Object.keys(PAGES)) assert.ok(ROUTES.has(path), path);
  assert.ok(ROUTES.has('/connect'));
});

test('every tool the endpoint serves is on /docs, with its description and kind', () => {
  const docs = rendered.get('/docs')!;
  assert.deepEqual(INBOX_CATALOG.map((tool) => tool.name).sort(), [...INBOX_TOOLS].sort());
  for (const tool of INBOX_CATALOG) {
    assert.ok(docs.includes(`<tr id="tool-${tool.name}">`), tool.name);
    assert.ok(visible(docs).includes(tool.description), `${tool.name} description`);
  }
  for (const scope of INBOX_SCOPES) assert.ok(docs.includes(`<code>${scope}</code>`), scope);
});

test('a tool is called read-only exactly when its annotation says so, and every send is a send', () => {
  for (const tool of INBOX_CATALOG) {
    assert.equal(toolKind(tool) === 'reads', tool.annotations.readOnlyHint, tool.name);
    assert.equal(toolKind(tool) === 'sends', tool.annotations.openWorldHint, tool.name);
    if (toolKind(tool) !== 'reads' && toolKind(tool) !== 'changes') assert.ok(tool.annotations.destructiveHint, tool.name);
  }
  assert.deepEqual(toolsOfKind('deletes').map((tool) => tool.name).sort(),
    INBOX_TOOLS.filter((name) => name.includes('delete')).sort());
});

test('banned words appear only in the one allowed sentence', () => {
  for (const [path, document] of rendered) {
    const text = MAY_SAY_IT.has(path) ? visible(document).split(NEVER_ASKS).join(' ') : visible(document);
    assert.equal(text.match(BANNED)?.[0], undefined, `${path}: ${text.match(BANNED)?.[0]}`);
    assert.equal(/<script|<form|<input/i.test(document), false, `${path} markup`);
  }
  for (const path of MAY_SAY_IT) assert.ok(visible(rendered.get(path)!).includes(NEVER_ASKS), path);
});

test('links: internal ones are routes, main-site ones are the two allowed', () => {
  for (const [path, document] of rendered) {
    for (const [, href] of document.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (href.startsWith('mailto:')) assert.match(href, /^mailto:(support|privacy|security)@mcpemails\.com$/);
      else if (href.startsWith('/')) {
        const [target, anchor] = href.split('#');
        assert.ok(ROUTES.has(target) || target === '/favicon.svg', `${path} links ${href}`);
        if (anchor && PAGES[target as keyof typeof PAGES]) {
          assert.ok(rendered.get(target)!.includes(`id="${anchor}"`), `${path} links ${href}`);
        }
      } else if (href.startsWith('#')) assert.ok(document.includes(`id="${href.slice(1)}"`), `${path} links ${href}`);
      else if (/^https?:\/\/([^/]*\.)?mcpemails\.com/.test(href)) assert.ok(MAIN_SITE_ALLOWED.has(href), `${path} links ${href}`);
      else assert.match(href, /^https:\/\/(account\.live\.com|myapps\.microsoft\.com)(\/|$)/, `${path} links ${href}`);
    }
    // Written out as text, a main-site address is still a pointer to it.
    for (const [address] of visible(document).matchAll(/https?:\/\/(?!inbox\.)[a-z.-]*mcpemails\.com\S*/g)) {
      assert.ok(MAIN_SITE_ALLOWED.has(address.replace(/[.,]$/, '')), `${path} names ${address}`);
    }
  }
});

test('public pages are indexable, the error pages are not, robots.txt allows only the five', async () => {
  for (const path of Object.keys(PAGES)) {
    const document = rendered.get(path)!;
    assert.ok(document.includes(`<link rel="canonical" href="${path}">`), path);
    assert.equal(document.includes('noindex'), false, path);
  }
  assert.equal(pages.notFound().status, 404);
  assert.equal(pages.failure('No.', 403).status, 403);
  assert.ok(rendered.get('404')!.includes('noindex') && rendered.get('404')!.includes('<a href="/">'));
  assert.equal(await pages.robots().text(),
    'User-agent: *\nAllow: /$\nAllow: /docs$\nAllow: /privacy$\nAllow: /terms$\nAllow: /support$\nDisallow: /\n');
});

test('what the pages say matches the sign-in, consent and send code', () => {
  const [home, docs, privacy] = ['/', '/docs', '/privacy'].map((path) => visible(rendered.get(path)!).replace(/\s+/g, ' '));
  // Sign-in is Google or a code, never a code alone.
  for (const text of [home, docs]) assert.match(text, /Google or with a code sent to your email address/);
  // Reading cannot be left out, and deleting is off until it is ticked.
  assert.match(docs, /Read mail is always part of a connection/);
  assert.match(docs, /Delete mail starts unticked/);
  // Wherever sent mail is called not stored, the held send is named with it.
  for (const text of [home, docs, privacy]) assert.match(text, /held/);
  assert.ok(rendered.get('/privacy')!.includes('id="held"') && rendered.get('/docs')!.includes('id="held"'));
  for (const period of ['24 hours', '14 days', '7 days', '90 days', '4,000 characters']) assert.ok(privacy.includes(period), period);
  // The size email_attachment returns is the catalog's, not the download ceiling.
  assert.match(INBOX_CATALOG.find((tool) => tool.name === 'email_attachment')!.description, /about 10 MB in Claude/);
  assert.equal(/<tr id="tool-email_attachment">[\s\S]*?<\/tr>/.exec(rendered.get('/docs')!)![0].includes('25 MB'), false);
  // Removing a mailbox is account-wide.
  for (const text of [docs, privacy]) assert.match(text, /removes the mailbox from your whole MCPEmails account/);
});
