// What reaches the inbox host, what never leaves it, and that mcpemails.com
// is routed exactly as before. The rules in next.config.js are run through
// Next's own matchers, not through a copy of them.
//
// Run: npm run test:inbox-host-signin (from apps/web).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CLOUD_STATE_PREFIX } from '@/lib/cloud-storage/config';
import { ADMIN_CONSENT_STATE_PREFIX } from '@/lib/email-providers/outlook-oauth';
import { outlookState } from '@/lib/email-providers/outlook-shared';
import { INBOX_STATE_PREFIX, inboxOrigin } from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';
import { redirectTo, returnPath } from './flow.ts';
import { isInboxState, newState } from './provider-state.ts';

const require = createRequire(import.meta.url);
const { getPathMatch } = require('next/dist/shared/lib/router/utils/path-match');
const { matchHas, prepareDestination } = require('next/dist/shared/lib/router/utils/prepare-destination');

process.env.ENCRYPTION_KEY ??= 'a'.repeat(64);
const WEB = fileURLToPath(new URL('../../..', import.meta.url));
const SUPABASE = 'https://project.supabase.example';
const MAIN = 'https://mcpemails.com';
const INBOX = 'https://inbox.mcpemails.com';

interface Rule { source: string; destination: string; has?: unknown[]; missing?: unknown[]; permanent?: boolean }

async function rules(appUrl?: string): Promise<{ redirects: Rule[]; rewrites: Rule[]; headers: Array<Rule & { headers: unknown[] }> }> {
  const names = ['CI', 'NEXT_PUBLIC_APP_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'MCP_EDGE_URL', 'MCP_EU_ROUTING'];
  const before = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  Object.assign(process.env, { CI: '1', NEXT_PUBLIC_SUPABASE_URL: SUPABASE, ...(appUrl && { NEXT_PUBLIC_APP_URL: appUrl }) });
  try {
    const path = `${WEB}next.config.js`;
    delete require.cache[require.resolve(path)];
    const config = require(path);
    return { redirects: await config.redirects(), rewrites: (await config.rewrites()).beforeFiles, headers: await config.headers() };
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/** The first rule that takes the request, as the address it leads to. */
function follow(list: Rule[], address: string, headers: Record<string, string> = {}): string | null {
  const url = new URL(address);
  const query = Object.fromEntries(url.searchParams);
  for (const rule of list) {
    const params = getPathMatch(rule.source, { strict: true, removeUnnamedParams: true })(url.pathname);
    if (!params) continue;
    const extra = matchHas({ headers: { host: url.host, ...headers } }, query, rule.has, rule.missing);
    if (!extra) continue;
    const { parsedDestination: to } = prepareDestination({
      appendParamsToQuery: false, destination: rule.destination, params: { ...params, ...extra }, query,
    });
    return `${to.hostname ? `${to.protocol}//${to.hostname}${to.port ? `:${to.port}` : ''}` : ''}${to.pathname}${to.search ?? ''}`;
  }
  return null;
}

const production = await rules(MAIN);

test('the config names the same inbox origin as inbox-surface.ts, for every deployment', async () => {
  for (const appUrl of [MAIN, `${MAIN}/`, 'https://staging.mcpemails.com', 'http://localhost:3000', 'https://preview.example.com', undefined]) {
    const { redirects, rewrites } = await rules(appUrl);
    const origin = inboxOrigin(appUrl);
    const back = redirects.filter(({ source }) => source.startsWith('/auth/'));
    assert.deepEqual(back.map(({ destination }) => destination), [`${origin}/auth/:provider/callback`, `${origin}/auth/callback`]);
    assert.equal(follow(rewrites, `${origin}/docs`), '/inbox-host/docs', String(appUrl));
  }
});

test('/mcp on the inbox host goes to its own function, pinned like the main endpoint', () => {
  assert.equal(follow(production.rewrites, `${INBOX}/mcp`),
    `${SUPABASE}/functions/v1/mcp-inbox/web?forceFunctionRegion=eu-central-1`);
  // A caller that picks its own region is not proxied. The site answers 404.
  assert.equal(follow(production.rewrites, `${INBOX}/mcp`, { 'x-region': 'us-east-1' }), '/inbox-host/mcp');
  assert.equal(follow(production.rewrites, `${INBOX}/mcp?forceFunctionRegion=us-east-1`), '/inbox-host/mcp');
  assert.equal(follow(production.rewrites, `${MAIN}/mcp`), null);
  const caching = production.headers.find(({ source }) => source === '/mcp')!;
  assert.deepEqual(caching.headers, [{ key: 'x-vercel-enable-rewrite-caching', value: '0' }]);
  assert.ok(matchHas({ headers: { host: 'inbox.mcpemails.com' } }, {}, caching.has));
  assert.ok(!matchHas({ headers: { host: 'mcpemails.com' } }, {}, caching.has));
});

const MAIN_PATHS = ['/home', '/docs', '/docs/claude-desktop', '/nb/docs/claude-desktop', '/clients', '/zh/clients', '/dashboard', '/dashboard/inboxes',
  '/login', '/signup', '/authorize', '/api/mcp', '/api/oauth/token', '/api/anything', '/en/docs', '/_next/x', '/llms.txt',
  '/sitemap.xml', '/robots.txt', '/.well-known/oauth-authorization-server', '/auth/error', '/inbox-host', '/favicon.svg/x', '/x/favicon.svg'];

test('no main-site address answers on the inbox host', () => {
  assert.equal(follow(production.rewrites, `${INBOX}/`), '/inbox-host');
  for (const path of MAIN_PATHS) {
    assert.equal(follow(production.redirects, INBOX + path), null, path);
    assert.equal(follow(production.rewrites, INBOX + path), `/inbox-host${path}`, path);
  }
  for (const icon of ['/favicon.svg', '/favicon.ico', '/apple-touch-icon.png', '/icon.png']) {
    assert.equal(follow(production.rewrites, INBOX + icon), null, icon);
  }
});

test('mcpemails.com, www and previews are routed as before', () => {
  for (const host of [MAIN, 'https://www.mcpemails.com', 'https://preview.example.com', 'https://inboxXmcpemails.com']) {
    for (const path of ['/', '/mcp', ...MAIN_PATHS]) {
      const rewritten = path === '/api/mcp' ? /functions\/v1\/mcp-server\/web/ : null;
      const to = follow(production.rewrites, host + path);
      if (rewritten) assert.match(to!, rewritten);
      else assert.equal(to, null, host + path);
    }
    assert.equal(follow(production.redirects, `${host}/home`), '/');
    assert.equal(follow(production.redirects, `${host}/docs/claude-desktop`), '/docs/claude');
    assert.equal(follow(production.redirects, `${host}/nb/docs/claude-desktop`), '/nb/docs/claude');
    assert.equal(follow(production.redirects, `${host}/clients`), '/docs/clients');
    for (const locale of ['nb', 'es', 'fr', 'de', 'zh', 'pt', 'ja', 'it', 'ko']) {
      assert.equal(follow(production.redirects, `${host}/${locale}/clients`), `/${locale}/docs/clients`);
    }
    assert.equal(follow(production.redirects, `${host}/login`), null);
  }
});

test('a sign-in started on the inbox host is passed on to it, once', () => {
  for (const state of [newState(false), newState(true)]) {
    for (const provider of ['outlook', 'fastmail', 'zoho']) {
      const path = `/auth/${provider}/callback?code=c&state=${state}`;
      assert.equal(follow(production.redirects, MAIN + path)?.split('?')[0], `${INBOX}/auth/${provider}/callback`);
      assert.equal(follow(production.redirects, INBOX + path), null);
    }
    assert.equal(follow(production.redirects, `${MAIN}/auth/gmail/callback?state=${state}`), null);
  }
  assert.equal(follow(production.redirects, `${MAIN}/auth/callback?inbox=1&code=c`)?.split('?')[0], `${INBOX}/auth/callback`);
  assert.equal(follow(production.redirects, `${INBOX}/auth/callback?inbox=1&code=c`), null);
  assert.equal(follow(production.redirects, `${MAIN}/auth/callback?code=c&next=/dashboard`), null);
  assert.ok(production.redirects.filter(({ source }) => source.startsWith('/auth/')).every(({ permanent }) => permanent === false));
});

test('no state the main product makes is passed on', () => {
  const nonce = `${INBOX_STATE_PREFIX}${'a'.repeat(37)}`; // 43 characters, as a mailbox nonce that happens to start like ours
  const states = [nonce, outlookState(nonce), outlookState(nonce, 'shared@example.com'), `task_${nonce}`, `contacts.${nonce}`,
    `calendar.${nonce}`, `${CLOUD_STATE_PREFIX}${nonce}`, `${ADMIN_CONSENT_STATE_PREFIX}${nonce}`,
    `${INBOX_STATE_PREFIX}${'a'.repeat(63)}`, `${INBOX_STATE_PREFIX}${'A'.repeat(64)}`, `x${newState(false)}`, `${newState(false)}x`];
  for (const state of states) {
    assert.equal(isInboxState(state), false, state);
    assert.equal(follow(production.redirects, `${MAIN}/auth/outlook/callback?state=${encodeURIComponent(state)}`), null, state);
  }
  assert.ok(isInboxState(newState(false)) && isInboxState(newState(true)));
  assert.notEqual(newState(false), newState(false));
});

test('a sign-in returns only to this host: the consent page or the mailboxes', () => {
  const consent = '/authorize?client_id=x&state=y';
  assert.equal(returnPath(consent), consent);
  assert.equal(returnPath('/connect'), '/connect');
  for (const bad of [null, '', '/', '/docs', '/signout', '/connect/remove', '//evil.example/authorize?x', 'https://evil.example/authorize?x=1',
    '/\\evil.example', '/authorize/../dashboard?x', 'javascript:alert(1)', `/authorize?${'x'.repeat(4000)}`]) {
    assert.equal(returnPath(bad), '/connect', String(bad));
  }
  process.env.NEXT_PUBLIC_APP_URL = MAIN;
  assert.equal(redirectTo(returnPath('/authorize?x\r\nSet-Cookie: a=b')).headers.get('location'), `${INBOX}/authorize?xSet-Cookie:%20a=b`);
});

test('the proxy leaves the inbox host alone: no locale, no session refresh, no policy, no cookie', async () => {
  const nodeMock = mock as unknown as { module: (name: string, options: Record<string, unknown>) => void };
  const ran: string[] = [];
  nodeMock.module('next-intl/middleware', { defaultExport: () => () => { ran.push('intl'); return new Response(null); } });
  nodeMock.module('@/lib/supabase/middleware', {
    namedExports: {
      updateSession: async () => { ran.push('session'); return new Response(null); },
      signedInDashboardRedirect: async () => null,
    },
  });
  process.env.NEXT_PUBLIC_APP_URL = MAIN;
  const { default: proxy } = await import('../../../proxy.ts');
  const visit = async (host: string, path: string) => {
    ran.length = 0;
    const url = new URL(path, `https://${host}`);
    const request = { method: 'GET', url: url.href, nextUrl: url, headers: new Headers({ host }), cookies: { get: () => undefined, getAll: () => [] } };
    const response = await proxy(request as unknown as Parameters<typeof proxy>[0]) as Response;
    return { ran: ran.join(), sent: [...response.headers.keys()], touched: request.headers.has('content-security-policy') };
  };
  for (const path of ['/', '/docs', '/pricing', '/dashboard', '/login', '/connect']) {
    assert.deepEqual(await visit('inbox.mcpemails.com', path), { ran: '', sent: ['x-middleware-next'], touched: false }, path);
  }
  assert.equal((await visit('mcpemails.com', '/pricing')).ran, 'intl');
  assert.equal((await visit('mcpemails.com', '/dashboard')).ran, 'session');
  assert.equal((await visit('www.mcpemails.com', '/pricing')).ran, 'intl');
});

test('a change to an edge file this host is built from rebuilds the site', () => {
  const script = readFileSync(`${WEB}scripts/vercel-ignore.sh`, 'utf8');
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src/lib/inbox-host', 'app/inbox-host'], { cwd: WEB, encoding: 'utf8' })
    .split('\n').filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'));
  assert.ok(files.length > 10 && readdirSync(`${WEB}src/lib/inbox-host`).includes('signin.ts'));
  const used = new Set(files.flatMap((file) =>
    [...readFileSync(WEB + file, 'utf8').matchAll(/supabase\/functions\/mcp-server\/([\w/-]+\.ts)'/g)].map((match) => match[1])));
  assert.ok(used.has('inbox-surface.ts'));
  for (const file of used) {
    assert.ok(script.includes(`mcp-server/${file}`), file);
    const own = [...readFileSync(`${WEB}../../supabase/functions/mcp-server/${file}`, 'utf8').matchAll(/^import (?!type)[^;]*from "\.\/([\w-]+\.ts)"/gm)];
    for (const [, next] of own) assert.ok(script.includes(`mcp-server/${next}`), `${file} needs ${next}`);
  }
});
