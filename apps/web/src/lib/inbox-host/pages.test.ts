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

test('links: internal ones are routes, and none goes to the main site', () => {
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
      else assert.match(href, /^https:\/\/(account\.live\.com\/|myapps\.microsoft\.com(\/|$)|claude\.ai\/customize\/connectors(\/yours)?$)/, `${path} links ${href}`);
    }
    // Written out as text, a main-site address is still a pointer to it.
    assert.equal(visible(document).match(/https?:\/\/(?!inbox\.)[a-z.-]*mcpemails\.com\S*/)?.[0], undefined, path);
  }
});

test('public pages are indexable, the error pages are not, robots.txt closes only the sign-in paths', async () => {
  for (const path of Object.keys(PAGES)) {
    const document = rendered.get(path)!;
    assert.ok(document.includes(`<link rel="canonical" href="${path}">`), path);
    assert.equal(document.includes('noindex'), false, path);
  }
  assert.equal(pages.notFound().status, 404);
  assert.equal(pages.failure('No.', 403).status, 403);
  assert.ok(rendered.get('404')!.includes('noindex') && rendered.get('404')!.includes('<a href="/">'));
  assert.equal(await pages.robots().text(),
    'User-agent: *\nDisallow: /authorize\nDisallow: /auth/\nDisallow: /oauth/\n');
});

test('what the pages say matches the sign-in, consent and send code', () => {
  const [home, docs, privacy] = ['/', '/docs', '/privacy'].map((path) => visible(rendered.get(path)!).replace(/\s+/g, ' '));
  // Sign-in is Google or a code, never a code alone.
  for (const text of [home, docs]) assert.match(text, /Google or with a code sent to your email address/);
  // Reading cannot be left out, and deleting is off until it is ticked.
  assert.match(docs, /Read mail is always part of a connection/);
  assert.match(docs, /Delete mail starts unticked/);
  // This endpoint never holds a send, so no page describes one.
  for (const [path, document] of rendered) {
    assert.equal(visible(document).match(/held (send|for approval|email)|is held|Slack/)?.[0], undefined, path);
    assert.equal(document.includes('id="held"') || document.includes('#held'), false, path);
  }
  assert.match(home, /An email sent through the connector is handed to your provider and is not stored\./);
  assert.match(docs, /An email sent through the connector is handed to your provider and is not stored by MCPEmails\./);
  assert.match(privacy, /is handed to your provider and is not stored by us\. The connector never keeps an email to send it later/);
  assert.match(docs, /turned on review of outgoing mail in MCPEmails cannot send through this connector/);
  assert.match(docs, /The same text sent to many recipients in a short time is refused/);
  assert.match(docs, /review bulk changes first refuses email_move_batch and email_delete_batch/);
  // Deleting: what each permission covers.
  for (const text of [home, docs]) {
    assert.ok(text.includes('No message is deleted unless you gave the delete permission and Claude calls a delete tool.'));
  }
  assert.match(docs, /Deleting a folder that holds mail also needs Delete mail/);
  // What is stored, with its real retention.
  assert.match(privacy, /For each email a send tool sends or refuses, a one-way digest/);
  assert.match(privacy, /Send-limit digests 2 days\./);
  assert.match(privacy, /idempotency key Used for 24 hours, erased within 3 days\./);
  assert.match(privacy, /hash of its latest access token\) Until the account is deleted/);
  assert.match(privacy, /the event itself one year\./);
  assert.match(privacy, /hold your email address and sign-in code, encrypted, until you enter the code\./);
  assert.match(privacy, /answered a conversation in a shared mailbox At least 7 days\./);
  assert.match(privacy, /Zoho Mail: signing in to the mailbox, reading, changing, moving and deleting messages and folders, sending/);
  assert.match(privacy, /erase everything at once, without the wait of 30 calendar days in the table above/);
  // An app's access is ended on /connect.
  for (const text of [docs, privacy]) assert.match(text, /Apps with access[^.]*\. Choose Disconnect next to an app/);
  // The retry key is on every changing tool except the folder tools.
  assert.ok(docs.includes('Every changing call except the folder tools can carry an idempotency key.'));
  for (const tool of INBOX_CATALOG.filter((entry) => !entry.annotations.readOnlyHint)) {
    assert.equal(Object.keys(tool.inputSchema.properties ?? {}).includes('idempotency_key'), !tool.name.startsWith('folder_'), tool.name);
  }
  // The size email_attachment returns is the catalog's, not the download ceiling.
  assert.match(INBOX_CATALOG.find((tool) => tool.name === 'email_attachment')!.description, /about 10 MB in Claude/);
  assert.equal(/<tr id="tool-email_attachment">[\s\S]*?<\/tr>/.exec(rendered.get('/docs')!)![0].includes('25 MB'), false);
  // Removing a mailbox is account-wide.
  for (const text of [docs, privacy]) assert.match(text, /removes the mailbox from your whole MCPEmails account/);
});

test('/terms is the whole agreement and points nowhere else', () => {
  const terms = visible(rendered.get('/terms')!).replace(/\s+/g, ' ');
  assert.equal(/full agreement|Terms of Service|summary/i.test(terms), false);
  for (const clause of ['USD 100', '12 months', 'suspend or close an account', 'at least 14 days before', 'Norwegian law governs',
    'courts of Bergen', "30 calendar days' written notice", 'whole agreement', 'Nothing on this site asks for a payment']) {
    assert.ok(terms.includes(clause), clause);
  }
  assert.equal(/\b30 days/.test(terms), false);
});
