// Connecting, listing and removing mailboxes on the inbox host. The three
// providers' own callback handlers run for real as far as their first network
// call; past that, the outcomes they can name are read from their source.
//
// Run: npm run test:inbox-host-signin (from apps/web).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, mock, test } from 'node:test';
import * as realNext from 'next/server';
import { FakeSupabase } from '@/lib/billing/fake-supabase';

process.env.NEXT_PUBLIC_APP_URL = 'https://mcpemails.com';
process.env.ENCRYPTION_KEY = 'a'.repeat(64);
Object.assign(process.env, {
  OUTLOOK_CLIENT_ID: 'ms-client', OUTLOOK_CLIENT_SECRET: 'x', FASTMAIL_CLIENT_ID: 'fm-client',
  ZOHO_CLIENT_ID: 'zoho-client', ZOHO_CLIENT_SECRET: 'x', CLAUDE_DIRECTORY_ZOHO: 'verified',
});
delete process.env.APP_ENV;

const ORIGIN = 'https://inbox.mcpemails.com';
const CONSENT = '/authorize?client_id=c&redirect_uri=https%3A%2F%2Fapp.example%2Fcb&state=s';
const ME = { id: 'user-1', email: 'person@example.com' };
const SLUGS = ['outlook', 'fastmail', 'zoho'] as const;

let db: FakeSupabase;
let user: typeof ME | null;
let hidden: string[];
let jar: Map<string, string>;
let removed: string[];
let removalWorks: boolean;
let seatPricing: boolean;
let funnel: Array<Record<string, unknown>>;

const nodeMock = mock as unknown as { module: (name: string, options: { namedExports: Record<string, unknown> }) => void };
const { NextRequest, NextResponse } = realNext;
nodeMock.module('next/server', { namedExports: { NextRequest, NextResponse, after: () => undefined } });
nodeMock.module('next/headers', {
  namedExports: {
    cookies: async () => ({
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
      getAll: () => [], set: (name: string, value: string) => { jar.set(name, value); }, delete: (name: string) => { jar.delete(name); },
    }),
    headers: async () => new Headers(),
  },
});
// The person's own client: the same rows, without those row level security hides.
const personal = () => Object.assign(Object.create(db), {
  auth: { getUser: async () => ({ data: { user }, error: null }) },
  from: (table: string) => {
    if (table !== 'inboxes') return db.from(table);
    const view = new FakeSupabase();
    view.seed('inboxes', db.table('inboxes').filter((row) => !hidden.includes(row.id as string)));
    return view.from(table);
  },
});
nodeMock.module('@/lib/supabase/server', { namedExports: { createClient: async () => personal() } });
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => db } });
nodeMock.module('@/lib/analytics/product-funnel', {
  namedExports: { recordProductFunnelEvent: async (_: unknown, event: Record<string, unknown>) => { funnel.push(event); }, recordOAuthCallbackFailure: async () => undefined },
});
const seats = await import('@/lib/stripe/business-seats');
nodeMock.module('@/lib/stripe/business-seats', { namedExports: { ...seats, businessSeatPricingOn: async () => seatPricing } });
nodeMock.module('../../../app/api/inboxes/[id]/route.ts', {
  namedExports: {
    DELETE: async (_: Request, { params }: { params: Promise<{ id: string }> }) => {
      removed.push((await params).id);
      return Response.json({}, { status: removalWorks ? 200 : 500 });
    },
  },
});
const imap = await import('@/lib/email/imap');
nodeMock.module('@/lib/email/imap', { namedExports: { ...imap, openImapSession: async () => ({ logout: async () => undefined }) } });
// The Outlook callback also finishes these two. They load only inside Next.
const elsewhere = async () => assert.fail('another flow was reached');
nodeMock.module('../../../app/dashboard/contacts/store.js', { namedExports: { contactCallback: elsewhere } });
nodeMock.module('../../../app/dashboard/calendars/store.js', { namedExports: { calendarCallback: elsewhere } });
nodeMock.module('@/lib/inbox-host/signin', {
  namedExports: { currentUser: async () => user, signInUrl: (next: string) => `/signin?next=${encodeURIComponent(next)}` },
});

const { connectPage, disconnectApp, FAILURES, listMailboxes, providerButtons, removeMailbox } = await import('./mailboxes.ts');
const { callback, failureOf, start } = await import('./providers.ts');
const { isInboxState, newState, replacesStoredLogin } = await import('./provider-state.ts');
const { NEVER_ASKS } = await import('./content/shared.ts');
const { OTHER_MAILBOXES, OTHER_MAILBOXES_HREF } = await import('./content/other-mailboxes.ts');
const { routing } = await import('@/i18n/routing.ts');
const { safeReturnPath } = await import('@/lib/auth/safe-path.mjs');
const { encryptToken } = await import('@/lib/crypto');
const { bindMailbox } = await import('../../../../../supabase/functions/mcp-server/outlook-identity.ts');

const inbox = (id: string, over = {}) => ({
  id, workspace_id: 'ws-1', email_address: `${id}@example.com`, provider: 'outlook', status: 'active', last_error: null, visibility: 'private',
  owner_user_id: ME.id, imap_host: null, imap_password: null, oauth_refresh_token: 'token', deleted_at: null, parked_at: null,
  created_at: `2026-01-0${db.table('inboxes').length % 9 + 1}`, ...over,
});

beforeEach(() => {
  db = new FakeSupabase();
  user = ME; hidden = []; jar = new Map(); removed = []; removalWorks = true; seatPricing = false; funnel = [];
  db.seed('workspaces', [
    { id: 'ws-1', display_name: 'First', owner_id: ME.id, plan: 'free', deleted_at: null, created_at: '1' },
    { id: 'ws-2', display_name: 'Second', owner_id: 'someone', plan: 'pro', deleted_at: null, created_at: '2' },
    { id: 'ws-gone', display_name: 'Gone', owner_id: ME.id, plan: 'free', deleted_at: '2026-01-01', created_at: '3' },
    { id: 'ws-other', display_name: 'Not mine', owner_id: 'someone', plan: 'free', deleted_at: null, created_at: '4' },
  ]);
  db.seed('workspace_members', [
    { workspace_id: 'ws-1', user_id: ME.id, role: 'owner' }, { workspace_id: 'ws-2', user_id: ME.id, role: 'viewer' },
    { workspace_id: 'ws-gone', user_id: ME.id, role: 'owner' }, { workspace_id: 'ws-other', user_id: 'someone', role: 'owner' },
  ]);
});

const get = (path: string, headers: Record<string, string> = {}) => new NextRequest(ORIGIN + path, { headers });
const post = (path: string, fields: Record<string, string>) =>
  new NextRequest(ORIGIN + path, { method: 'POST', body: new URLSearchParams(fields) });
const goesTo = (response: Response) => response.headers.get('location')?.replace(ORIGIN, '');
async function text(response: Response): Promise<string> {
  const words = (await response.text()).replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
  // Two results name how another MCPEmails product connected the mailbox; no page asks for one.
  assert.doesNotMatch(words.replace(NEVER_ASKS, '').replaceAll('with an app password', ''), /password|app.specific|imap|smtp|dashboard|\u2014|soc ?2/i);
  return words;
}

test('only mailboxes signed in on a provider\'s own page are listed, and only those the person may see', async () => {
  db.seed('inboxes', [
    inbox('outlook'),
    inbox('fastmail', { provider: 'imap', imap_host: 'imap.fastmail.com' }),
    inbox('zoho', { provider: 'imap', imap_host: 'imappro.zoho.eu' }),
    inbox('expired', { status: 'error', last_error: 'x' }),
    inbox('stored-fastmail', { provider: 'imap', imap_host: 'imap.fastmail.com', imap_password: 'p', oauth_refresh_token: null }),
    inbox('stored-other', { provider: 'imap', imap_host: 'imap.example.com', imap_password: 'p', oauth_refresh_token: null }),
    inbox('gmail', { provider: 'gmail' }),
    inbox('parked', { parked_at: '2026-01-01' }), inbox('deleted', { deleted_at: '2026-01-01' }), inbox('pending', { status: 'pending' }),
    inbox('private-of-a-colleague'),
    inbox('second', { workspace_id: 'ws-2' }), inbox('gone', { workspace_id: 'ws-gone' }), inbox('elsewhere', { workspace_id: 'ws-other' }),
  ]);
  hidden = ['private-of-a-colleague'];
  const { workspaces } = await listMailboxes(ME.id);
  assert.deepEqual(workspaces.map(({ id, name, canConnect, mailboxes }) => ({ id, name, canConnect, mailboxes: mailboxes.map((m) => [m.id, m.provider, m.needsSignIn]) })), [
    { id: 'ws-1', name: 'First', canConnect: true, mailboxes: [['outlook', 'Microsoft', false], ['fastmail', 'Fastmail', false], ['zoho', 'Zoho', false], ['expired', 'Microsoft', true]] },
    { id: 'ws-2', name: 'Second', canConnect: false, mailboxes: [['second', 'Microsoft', false]] },
  ]);
  assert.deepEqual(await listMailboxes('stranger'), { workspaces: [] });
});

test('buttons are shown for the configured providers only', () => {
  const buttons = () => [...providerButtons(CONSENT).value.matchAll(/href="([^"]+)">([^<]+)</g)].map((m) => m.slice(1));
  assert.deepEqual(buttons().map(([, label]) => label), ['Continue with Microsoft', 'Continue with Fastmail', 'Continue with Zoho']);
  assert.equal(buttons()[0][0], `/auth/outlook?next=${encodeURIComponent(CONSENT)}`);
  assert.match(providerButtons('https://evil.example/').value, /next=%2Fconnect"/);
  const saved = { ...process.env };
  try {
    delete process.env.FASTMAIL_CLIENT_ID;
    delete process.env.CLAUDE_DIRECTORY_ZOHO;
    assert.deepEqual(buttons().map(([, label]) => label), ['Continue with Microsoft']);
    delete process.env.OUTLOOK_CLIENT_ID;
    assert.match(providerButtons('/connect').value, /No mailbox provider can be reached/);
  } finally { Object.assign(process.env, saved); }
});

test('the way to connect a mailbox at another provider is said once, to someone who may connect one', async () => {
  const count = async () => (await (await connectPage(get('/connect'))).text()).split('href="https://mcpemails.com/').length - 1;
  const { origin: site, pathname, searchParams } = new URL(OTHER_MAILBOXES_HREF);
  assert.deepEqual([site + pathname, searchParams.get('redirect')], ['https://mcpemails.com/login', '/onboarding?step=inbox']);
  assert.equal(safeReturnPath(searchParams.get('redirect')), '/onboarding?step=inbox');
  assert.equal(await count(), 1);
  const all = (role: string) => { for (const row of db.table('workspace_members')) row.role = role; };
  all('owner');
  assert.equal(await count(), 1);
  all('viewer');
  assert.equal(await count(), 0);
});

test('that line is in the language of the browser, and in English for any other language', async () => {
  const line = async (header?: string) => {
    const document = await (await connectPage(get('/connect', header ? { 'accept-language': header } : {}))).text();
    return /<p class="soft" lang="([^"]+)">([^<]+)<a href="([^"]+)">([^<]+)<\/a>([^<]*)<\/p>/.exec(document)?.slice(1).map((part) => part.replaceAll('&#39;', "'"));
  };
  assert.deepEqual(Object.keys(OTHER_MAILBOXES).sort(), [...routing.locales].sort());
  for (const [locale, { before, link, after }] of Object.entries(OTHER_MAILBOXES)) {
    assert.deepEqual(await line(`${locale}, en;q=0.5`), [locale === 'pt' ? 'pt-BR' : locale, before, OTHER_MAILBOXES_HREF, link, after]);
    const whole = before + link + after;
    assert.equal(link.split('mcpemails.com').length, 2, `${locale}: the link says where it goes`);
    assert.ok(after.includes('Claude'), locale);
    // A provider with a button of its own is not sent away from it.
    assert.doesNotMatch(whole, /Microsoft|Outlook|Fastmail|Zoho|IMAP|connector|\u2014/i, locale);
    assert.doesNotMatch(whole, /[<>]|\s{2}/, locale);
  }
  const english = await line();
  assert.equal(english?.[0], 'en');
  for (const header of ['sv-SE, sv;q=0.9', '*', '"><script>']) assert.deepEqual(await line(header), english, header);
  assert.equal((await line('nn-NO'))?.[0], 'nb');
});

test('the mailbox page names the account, escapes what it prints and asks for nothing', async () => {
  db.seed('inboxes', [inbox('a', { email_address: '<b>"x"@example.com' }), inbox('b', { status: 'error' })]);
  const response = await connectPage(get(`/connect?next=${encodeURIComponent(CONSENT)}`));
  const page = await response.clone().text();
  assert.doesNotMatch(page, /<b>|<script|<input type="(?!hidden)/i);
  assert.match(page, /href="\/auth\/outlook\?next=[^"]+&#38;mailbox=b"/);
  const words = await text(response);
  assert.match(words, /Signed in as person@example.com/);
  assert.match(words, /Needs a new sign-in/);
  assert.match(words, /Go back to approve the app/);
  assert.ok(words.includes(NEVER_ASKS));
  assert.match(words, /Your role in this workspace does not let you connect a mailbox/);
  user = null;
  assert.equal(goesTo(await connectPage(get('/connect?connected=1'))), '/signin?next=%2Fconnect');
});

test('every result has its own words, and an unknown code cannot put text on the page', async () => {
  for (const code of Object.keys(FAILURES)) {
    const words = await text(await connectPage(get(`/connect?failed=${code}&provider=zoho`)));
    assert.ok(words.includes(FAILURES[code]), code);
    assert.equal(words.includes('Switch it to Zoho sign-in'), code === 'inbox_exists_other_login', code);
  }
  assert.match(FAILURES.inbox_limit_reached, /already has the number of mailboxes it includes\. A free account includes one mailbox, and paid plans include more\..*One has to be removed/);
  assert.match(FAILURES.inbox_limit_reached, /Every mailbox on the account counts/);
  // Only this one is known to be an app password. The other can be a sign-in at a different provider.
  assert.match(FAILURES.inbox_exists_other_login, /with an app password, in another MCPEmails product/);
  assert.match(FAILURES.inbox_exists_other_provider, /through a different provider or another MCPEmails product/);
  for (const code of ['inbox_limit_reached', 'inbox_exists_other_provider', 'inbox_exists_other_login']) {
    assert.doesNotMatch(FAILURES[code], /in another way|\d/, code);
  }
  assert.match(await text(await connectPage(get('/connect?failed=inbox_limit_reached'))), /support@mcpemails\.com/);
  for (const code of ['constructor', '__proto__', 'Your account is blocked']) {
    assert.ok((await text(await connectPage(get(`/connect?failed=${encodeURIComponent(code)}&provider=constructor`)))).includes(FAILURES.other));
  }
  assert.match(await text(await connectPage(get('/connect?connected=1'))), /The mailbox is connected/);
});

test('removing asks first, then uses the main product\'s removal, for listed mailboxes only', async () => {
  db.seed('inboxes', [inbox('mine'), inbox('stored', { provider: 'imap', imap_password: 'p' }), inbox('second', { workspace_id: 'ws-2', owner_user_id: 'someone' })]);
  const first = await removeMailbox(post('/connect/remove', { id: 'mine' }));
  assert.match(await text(first), /Remove mine@example\.com\?.*from your whole MCPEmails account.*scheduled to be sent from it are cancelled/);
  assert.deepEqual(removed, []);
  assert.equal(goesTo(await removeMailbox(post('/connect/remove', { id: 'mine', confirm: 'yes' }))), '/connect?removed=1');
  for (const id of ['stored', 'second', 'nothing', '']) {
    assert.equal((await removeMailbox(post('/connect/remove', { id, confirm: 'yes' }))).status, 404, id);
  }
  assert.deepEqual(removed, ['mine']);
  removalWorks = false;
  const failed = await removeMailbox(post('/connect/remove', { id: 'mine', confirm: 'yes' }));
  assert.equal(failed.status, 500);
  assert.match(await text(failed), /It was not removed/);
  user = null;
  assert.equal(goesTo(await removeMailbox(post('/connect/remove', { id: 'mine', confirm: 'yes' }))), '/signin?next=%2Fconnect');
});

/** A connection made here, as the token endpoint stores it. */
function grant(id: string, app: string, inbox_ids: string[], over = {}) {
  const shared = { workspace_id: 'ws-1', ...over };
  db.seed('api_keys', [{ id, created_by: ME.id, inbox_ids, directory_grant: inbox_ids, last_used_at: null, deleted_at: null, created_at: id, ...shared }]);
  db.seed('oauth_refresh_tokens', [{ id: `r-${id}`, api_key_id: id, client_name: app, user_id: ME.id, resource: `${ORIGIN}/mcp`, revoked_at: null, expires_at: '2099-01-01', ...shared }]);
}
const ended = () => db.table('api_keys').filter(({ deleted_at }) => deleted_at).map(({ id }) => id);

test('the page lists the apps with access, what they can use and when they last did', async () => {
  assert.match(await text(await connectPage(get('/connect'))), /Apps with access No app has access/);
  db.seed('inboxes', [inbox('one'), inbox('two')]);
  grant('k1', '<b>Claude', ['one', 'two']);
  grant('k2', 'Codex', ['gone']);
  grant('k3', 'Main', ['one'], { resource: 'https://mcpemails.com/api/mcp' });
  db.table('api_keys')[0].last_used_at = '2026-12-24T23:30:00Z';
  const response = await connectPage(get('/connect'));
  const page = await response.clone().text();
  assert.deepEqual([...page.matchAll(/action="\/connect\/disconnect"><input type="hidden" name="id" value="(\w+)"/g)].map(([, id]) => id), ['k1', 'k2']);
  assert.doesNotMatch(page, /<b>/);
  const words = await text(response);
  assert.match(words, /&#60;b&#62;Claude one@example\.com, two@example\.com Last used 24 December 2026 Disconnect/);
  assert.match(words, /Codex No mailbox it can use now Not used yet Disconnect/);
  db.failOnce('oauth_refresh_tokens', { message: 'down' });
  assert.match(await text(await connectPage(get('/connect'))), /one@example\.com.*The list could not be read/);
});

test('disconnecting ends that whole connection, and only one of the person\'s own', async () => {
  grant('mine', 'Claude', ['one']);
  grant('other', 'Codex', ['one']);
  grant('main', 'Main', ['one'], { resource: 'https://mcpemails.com/api/mcp' });
  grant('theirs', 'Claude', ['one'], { user_id: 'someone', created_by: 'someone' });
  const press = (id: string) => disconnectApp(post('/connect/disconnect', { id }));
  for (const id of ['theirs', 'main', 'nothing', '']) assert.equal(goesTo(await press(id)), '/connect', id);
  assert.deepEqual(ended(), []);
  assert.equal(goesTo(await press('mine')), '/connect?disconnected=1');
  assert.match(await text(await connectPage(get('/connect?disconnected=1'))), /The app is disconnected\./);
  assert.deepEqual(ended(), ['mine']);
  assert.deepEqual(db.table('oauth_refresh_tokens').filter(({ revoked_at }) => revoked_at).map(({ id }) => id), ['r-mine']);
  const [event, ...more] = db.table('auth_logs');
  assert.deepEqual([more.length, event.event_type, event.user_id, event.workspace_id], [0, 'oauth_token_revoked', ME.id, 'ws-1']);

  db.failOnce('oauth_refresh_tokens', { message: 'down' });
  const failed = await press('other');
  assert.equal(failed.status, 500);
  assert.match(await text(failed), /The app was not disconnected/);
  user = null;
  assert.equal(goesTo(await press('other')), '/signin?next=%2Fconnect');
  assert.deepEqual(ended(), ['mine']);
});

test('start sends the person to the provider with the registered address and a state of ours', async () => {
  const hosts = { outlook: 'login.microsoftonline.com', fastmail: 'api.fastmail.com', zoho: 'accounts.zoho' };
  for (const slug of SLUGS) {
    const url = new URL((await start(get(`/auth/${slug}?next=${encodeURIComponent(CONSENT)}`))).headers.get('location')!);
    assert.ok(url.host.startsWith(hosts[slug]), url.host);
    const state = url.searchParams.get('state')!;
    assert.ok(isInboxState(state));
    const registered = `https://mcpemails.com/auth/${slug}/callback`;
    assert.equal(url.searchParams.get('redirect_uri'), registered);
    const row = db.table('oauth_states').at(-1)!;
    assert.deepEqual([row.state, row.provider, row.user_id, row.workspace_id, row.redirect_uri], [state, slug, ME.id, 'ws-1', registered]);
    assert.equal(jar.get('inbox_connect_return'), CONSENT);
    assert.deepEqual([funnel.at(-1)!.outcome, funnel.at(-1)!.category], ['started', slug]);
  }
});

test('Microsoft is asked for mail and identity, never contacts, calendar or files', async () => {
  const url = new URL((await start(get('/auth/outlook'))).headers.get('location')!);
  assert.deepEqual(url.searchParams.get('scope')!.split(' ').map((scope) => scope.split('/').at(-1)).sort(),
    ['Mail.ReadWrite', 'Mail.Send', 'email', 'offline_access', 'openid', 'profile']);
  assert.equal(url.searchParams.has('login_hint'), false);
});

test('start refuses before the provider is involved', async () => {
  const refused = async (path: string) => { const to = goesTo(await start(get(path)))!; assert.equal(db.table('oauth_states').length, 0, path); return to; };
  user = null;
  assert.equal(await refused('/auth/zoho?next=/connect'), '/signin?next=%2Fconnect');
  user = ME;
  assert.equal(await refused('/auth/outlook?mailbox=not-listed'), '/connect?failed=insufficient_role&provider=outlook');
  assert.equal(await refused(`/auth/outlook?workspace=ws-2&next=${encodeURIComponent(CONSENT)}`),
    `/connect?failed=insufficient_role&provider=outlook&${new URLSearchParams({ next: CONSENT })}`);
  const zoho = process.env.CLAUDE_DIRECTORY_ZOHO;
  delete process.env.CLAUDE_DIRECTORY_ZOHO;
  assert.equal(await refused('/auth/zoho'), '/connect?failed=unavailable&provider=zoho');
  process.env.CLAUDE_DIRECTORY_ZOHO = zoho;

  // A member's first mailbox in a workspace billed per person.
  seatPricing = true;
  db.table('workspace_members')[1].role = 'admin';
  assert.equal(await refused('/auth/zoho?workspace=ws-2'), '/connect?failed=changes_bill&provider=zoho');
  db.seed('inboxes', [inbox('second', { workspace_id: 'ws-2' })]);
  assert.equal((await start(get('/auth/zoho?workspace=ws-2'))).status, 303);
  assert.equal(db.table('oauth_states').length, 1);
});

test('start never swaps a workspace it does not know for another one', async () => {
  for (const path of ['/auth/zoho?workspace=ws-other', `/auth/zoho?next=${encodeURIComponent(`${CONSENT}&workspace=ws-other`)}`]) {
    assert.match(goesTo(await start(get(path)))!, /^\/connect\?failed=insufficient_role/);
  }
  assert.equal(db.table('oauth_states').length, 0);
});

test('a link on another site cannot begin a connect', async () => {
  assert.equal(goesTo(await start(get('/auth/zoho?switch=1&next=/docs', { 'sec-fetch-site': 'cross-site' }))), '/connect');
  assert.equal(db.table('oauth_states').length + jar.size, 0);
  for (const from of ['same-origin', 'none']) await start(get('/auth/zoho', { 'sec-fetch-site': from }));
  assert.equal(db.table('oauth_states').length, 2);
});

test('signing in again names the mailbox; a shared Microsoft mailbox is left alone', async () => {
  db.seed('inboxes', [
    inbox('mine', { oauth_refresh_token: encryptToken('refresh') }),
    inbox('shared', { oauth_refresh_token: encryptToken(bindMailbox('refresh', { target: 'shared@example.com', principal: 'p' })) }),
    inbox('unreadable', { oauth_refresh_token: 'not encrypted' }),
  ]);
  const url = new URL((await start(get('/auth/outlook?mailbox=mine'))).headers.get('location')!);
  assert.equal(url.searchParams.get('login_hint'), 'mine@example.com');
  assert.equal(url.searchParams.get('prompt'), 'consent');
  for (const id of ['shared', 'unreadable']) {
    assert.equal(goesTo(await start(get(`/auth/outlook?mailbox=${id}`))), '/connect?failed=outlook_shared_access&provider=outlook');
  }
  assert.equal(db.table('oauth_states').length, 1);
});

const EVERY_CODE = SLUGS.map((slug) => {
  const source = readFileSync(new URL(`../../../app/auth/${slug}/callback/route.ts`, import.meta.url), 'utf8');
  const named = [...source.matchAll(/redirectWithError\((?:'([\w]+)'|([A-Z][A-Z_]+))|fail\('\w+', '\w+', (?:'(\w+)'|([A-Z][A-Z_]+))|\?error=(\w+)`|\? ([A-Z_]+) : '(\w+)'/g)]
    .flatMap((match) => match.slice(1).filter(Boolean));
  return { slug, source, named: new Set(named) };
});
/** The constants those calls use. A new one fails the test until it is added. */
const CONSTANTS: Record<string, string> = {
  INSUFFICIENT_ROLE_REDIRECT_CODE: (await import('@/lib/workspace/roles')).INSUFFICIENT_ROLE_REDIRECT_CODE,
  INBOX_EXISTS_OTHER_PROVIDER: (await import('@/lib/inboxes/provider-conflict')).INBOX_EXISTS_OTHER_PROVIDER,
  INBOX_EXISTS_OTHER_LOGIN: (await import('./provider-state.ts')).INBOX_EXISTS_OTHER_LOGIN,
  INBOX_OWNED_BY_OTHER_CODE: (await import('@/lib/inboxes/visibility')).INBOX_OWNED_BY_OTHER_CODE,
  PRIVATE_INBOX_LIMIT_CODE: (await import('@/lib/inboxes/visibility')).PRIVATE_INBOX_LIMIT_CODE,
  ZOHO_IMAP_UNAVAILABLE: 'zoho_imap_disabled', FASTMAIL_IMAP_REFUSED: 'fastmail_imap_refused',
};

test('every failure the three callbacks can name has a message here', () => {
  for (const { slug, source, named } of EVERY_CODE) {
    assert.ok(named.size >= 12, `${slug}: ${[...named]}`);
    for (const name of named) {
      const code = /^[A-Z]/.test(name) ? CONSTANTS[name] : name;
      assert.ok(code, `${slug}: ${name} is not in CONSTANTS`);
      assert.ok(Object.hasOwn(FAILURES, code), `${slug}: ${code}`);
      assert.equal(failureOf(`https://mcpemails.com/dashboard/inboxes?error=${code}`, slug), code);
    }
    for (const constant of ['ZOHO_IMAP_UNAVAILABLE', 'FASTMAIL_IMAP_REFUSED']) {
      const declared = new RegExp(`const ${constant} = '(\\w+)'`).exec(source)?.[1];
      if (declared) assert.equal(declared, CONSTANTS[constant]);
    }
  }
});

test('only a finished connect counts as one', () => {
  assert.equal(failureOf('https://mcpemails.com/dashboard/connect?connected=zoho', 'zoho'), null);
  for (const [location, slug] of [
    [null, 'zoho'], ['', 'zoho'], ['https://mcpemails.com/dashboard/connect?connected=outlook', 'zoho'],
    ['https://mcpemails.com/connect/outlook/result?status=ok', 'outlook'], ['https://mcpemails.com/dashboard/inboxes?confirm=mailbox', 'outlook'],
    ['https://mcpemails.com/dashboard?connected=zoho&error=other', 'zoho'], ['https://mcpemails.com/dashboard?error=new_code', 'zoho'], ['mcpemails://browser/complete', 'outlook'],
  ] as const) assert.equal(failureOf(location, slug), 'other', String(location));
});

test('the real callbacks end on this host for every early outcome', async () => {
  const outcome = async (slug: string, query: Record<string, string>, next?: string) => {
    if (next) jar.set('inbox_connect_return', next);
    const response = await callback(get(`/auth/${slug}/callback?${new URLSearchParams(query)}`));
    assert.equal(response.status, 303);
    assert.ok(response.headers.get('location')!.startsWith(`${ORIGIN}/`));
    assert.equal(jar.size, 0, 'the return path is used once');
    return goesTo(response)!;
  };
  for (const slug of SLUGS) {
    const state = newState(false);
    const row = { state, provider: slug, user_id: ME.id, workspace_id: 'ws-1', redirect_uri: `https://mcpemails.com/auth/${slug}/callback`, expires_at: '2999-01-01' };
    const says = async (code: string, query: Record<string, string>) => assert.equal((await outcome(slug, query)).replace(/&workspace=ws-\d$/, ''), `/connect?failed=${code}&provider=${slug}`, code);

    assert.equal(await outcome(slug, { error: 'access_denied', state }, CONSENT),
      `/connect?failed=${slug === 'outlook' ? 'outlook_cancelled' : 'cancelled'}&provider=${slug}&${new URLSearchParams({ next: CONSENT })}`);
    await says('oauth_error', { error: 'server_error', state });
    await says('invalid_callback', { state });
    await says('invalid_state', { state, code: 'c' });
    user = null;
    await says('session_expired', { state, code: 'c' });
    user = ME;
    db.seed('oauth_states', [{ ...row, user_id: 'someone' }]);
    await says('session_mismatch', { state, code: 'c' });
    db.table('oauth_states').length = 0;
    db.seed('oauth_states', [{ ...row, redirect_uri: 'https://other.example/' }]);
    await says('redirect_uri_mismatch', { state, code: 'c' });
    db.table('oauth_states').length = 0;
    db.seed('oauth_states', [{ ...row, workspace_id: 'ws-2' }]);
    await says('insufficient_role', { state, code: 'c' });
    // Other flows share these handlers. None of their states gets that far.
    for (const foreign of ['ac.x', 'contacts.x', 'calendar.x', 'cs.x', 'shared.x', 'task_x', 'x'.repeat(43), '']) {
      await says('invalid_state', { state: foreign, code: 'c', admin_consent: 'True', tenant: 't' });
    }
  }
});

for (const workspace of ['ws-1', 'ws-2']) test(`a whole Fastmail connect in ${workspace} leaves a working stored login alone until the person switches it`, async (t) => {
  db.table('workspace_members')[1].role = 'admin';
  const email = 'person@example.com';
  t.mock.method(globalThis, 'fetch', async (url: string) => Response.json(String(url).includes('session')
    ? { username: email } : { access_token: 'access', refresh_token: 'refresh', expires_in: 3600, token_type: 'bearer' }));
  db.seed('inboxes', [inbox('stored', { workspace_id: workspace, email_address: email, provider: 'imap', imap_host: 'imap.fastmail.com', imap_password: 'cipher', oauth_refresh_token: null })]);
  const connect = async (path: string) => {
    const provider = new URL((await start(get(path))).headers.get('location')!);
    return goesTo(await callback(get(`/auth/fastmail/callback?code=c&state=${provider.searchParams.get('state')}`)));
  };
  const refused = await connect(`/auth/fastmail?workspace=${workspace}`);
  assert.equal(refused, `/connect?failed=inbox_exists_other_login&provider=fastmail&workspace=${workspace}`);
  assert.equal(db.table('inboxes')[0].imap_password, 'cipher');
  const link = /href="([^"]+)">Switch it to Fastmail/.exec(await (await connectPage(get(refused!))).text())![1];
  assert.equal(await connect(link.replaceAll('&#38;', '&')), '/connect?connected=1');
  const [row, ...rest] = db.table('inboxes');
  assert.deepEqual([rest.length, row.id, row.workspace_id, row.imap_password, row.status], [0, 'stored', workspace, null, 'active']);
  assert.equal(db.table('oauth_states').length, 0, 'each state is used once');
  assert.equal((await listMailboxes(ME.id)).workspaces.find(({ id }) => id === workspace)!.mailboxes[0].provider, 'Fastmail');
});

test('a connect that works goes on to the app that asked, or to the mailboxes', async () => {
  let seen: Request | undefined;
  nodeMock.module('../../../app/auth/zoho/callback/route.ts', {
    namedExports: { GET: async (request: Request) => { seen = request; return Response.redirect('https://mcpemails.com/dashboard/connect?connected=zoho'); } },
  });
  const fresh = await import(`./providers.ts?${Date.now()}`) as typeof import('./providers.ts');
  const back = (extra = '') => fresh.callback(new NextRequest(`${ORIGIN}/auth/zoho/callback?code=c&location=eu&state=${newState(false)}${extra}`, { headers: { cookie: 'mcpe_outlook_ac=1' } }));
  jar.set('inbox_connect_return', CONSENT);
  assert.equal(goesTo(await back('&tenant=t&admin_consent=True')), CONSENT);
  assert.deepEqual([...new URL(seen!.url).searchParams.keys()], ['code', 'location', 'state']);
  assert.equal(seen!.headers.get('cookie'), null);
  assert.equal(goesTo(await back()), '/connect?connected=1');
});

test('a stored login that works is replaced only when the person asked for it', async () => {
  const at = 'person@example.com';
  db.seed('inboxes', [inbox('stored', { email_address: at, provider: 'imap', imap_password: 'p', oauth_refresh_token: null })]);
  const asks = (state: string, email = at, workspace = 'ws-1') =>
    replacesStoredLogin(db as unknown as Parameters<typeof replacesStoredLogin>[0], state, workspace, email);
  assert.equal(await asks(newState(false)), true);
  assert.equal(await asks(newState(true)), false);
  assert.equal(await asks('a'.repeat(43)), false, 'the main product keeps its behaviour');
  assert.equal(await asks(newState(false), 'new@example.com'), false);
  assert.equal(await asks(newState(false), at, 'ws-2'), false);
  db.failOnce('inboxes', { message: 'down' });
  assert.equal(await asks(newState(false), 'new@example.com'), true, 'a failed lookup stops');
  db.table('inboxes')[0].deleted_at = '2026-01-01';
  assert.equal(await asks(newState(false)), false);
  // Asked before anything is saved.
  for (const { slug, source } of EVERY_CODE) {
    if (slug === 'outlook') assert.match(source, /INBOX_EXISTS_OTHER_PROVIDER/);
    else assert.ok(source.indexOf('await replacesStoredLogin(') > 0 && source.indexOf('await replacesStoredLogin(') < source.indexOf(".from('inboxes').upsert("), slug);
  }
});
