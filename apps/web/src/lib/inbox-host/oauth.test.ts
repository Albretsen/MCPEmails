// The inbox host's own OAuth server, through its exported handlers.
//
// Only I/O is stubbed: the Supabase client is the in-memory fake, the rate
// limiter and funnel analytics are switched off, DNS answers a fixed public
// address, and the client metadata document, the sign-in and the mailbox list
// (another module's queries) are given. Redirect, PKCE, CSRF, nonce, role and
// mailbox rules run for real, and so do the main server's token, revoke and
// userinfo routes in the tests that show neither side takes the other's
// credentials.
//
// Run: npm run test:inbox-host-oauth (from apps/web).
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

import { FakeSupabase } from '@/lib/billing/fake-supabase';
import * as realCimd from '@/lib/oauth/cimd';
import { computeS256Challenge, sha256hex } from '@/lib/oauth/crypto';
import { INBOX_SCOPES, INBOX_TOKEN_PATTERN } from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';
import type { MailboxWorkspace } from './mailboxes.ts';

process.env.NEXT_PUBLIC_APP_URL = 'https://mcpemails.com';
process.env.CSRF_SECRET = 'a'.repeat(64);

const ISSUER = 'https://inbox.mcpemails.com';
const RESOURCE = `${ISSUER}/mcp`;
const CLAUDE = 'https://claude.ai/api/mcp/auth_callback';
const CIMD = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const USER = { id: 'user-1', email: 'person@example.com' };
const VERIFIER = 'a-verifier-that-is-long-enough-for-pkce-0123456789abcdef';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown>; defaultExport?: unknown }) => void;
};

let db: FakeSupabase;
let user: typeof USER | null;
let workspaces: MailboxWorkspace[];
let limited: string | null;

const dns = {
  resolve4: async () => ['203.0.113.10'],
  resolve6: async () => { throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' }); },
};
nodeMock.module('node:dns/promises', { defaultExport: dns, namedExports: dns });
nodeMock.module('next/server', { namedExports: { NextRequest: Request } });
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => db } });
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async (key: string) => !!limited && key.startsWith(limited) } });
nodeMock.module('@/lib/analytics/product-funnel', { namedExports: { recordProductFunnelEvent: async () => undefined } });
nodeMock.module('@/lib/api-keys/unique-name', {
  namedExports: { getActiveApiKeyNames: async () => [], disambiguateApiKeyName: (_: string[], name: string) => name },
});
nodeMock.module('@/lib/oauth/cimd', {
  namedExports: {
    ...realCimd,
    resolveCimdClient: async (id: string) => ({
      ok: true,
      value: {
        client_id: id, client_name: 'claude.ai', client_byline: '', scopes_allowed: [...realCimd.CIMD_SCOPES],
        redirect_uris: [CLAUDE, 'http://localhost/callback'],
      },
    }),
  },
});
nodeMock.module('@/lib/inbox-host/signin', {
  namedExports: { currentUser: async () => user, signInUrl: (next: string) => `/signin?next=${encodeURIComponent(next)}` },
});
const { html } = await import('./html.ts');
nodeMock.module('@/lib/inbox-host/mailboxes', {
  namedExports: {
    listMailboxes: async () => ({ workspaces }),
    providerButtons: (next: string) => html`<a class="btn" href="/auth/outlook?next=${encodeURIComponent(next)}">Continue with Microsoft</a>`,
    otherMailboxes: (request: Request) => html`<p>Another provider? ${request.headers.get('accept-language') ?? 'none'}</p>`,
  },
});

type Handler = (request: never) => Promise<Response>;
const load = async (path: string) => (await import(path)) as Record<string, Handler>;
const { consentPage, decide } = await load('./authorize.ts');
const { formTarget } = await import('./authorize.ts');
const { credentialHash } = await import('./config.ts');
const { token } = await load('./token.ts');
const { register } = await load('./register.ts');
const { revoke } = await load('./revoke.ts');
const { listGrants } = await import('./grants.ts');
const { protectedResource, authorizationServer, preflight } = await import('./metadata.ts');
const main = {
  token: (await load('../../../app/api/oauth/token/route.ts')).POST,
  revoke: (await load('../../../app/api/oauth/revoke/route.ts')).POST,
  userinfo: (await load('../../../app/api/oauth/userinfo/route.ts')).GET,
};

const OUTLOOK = 'inbox-outlook', FASTMAIL = 'inbox-fastmail', STORED = 'inbox-stored-login', ELSEWHERE = 'inbox-elsewhere';
const box = (id: string, over = {}) => ({ id, address: `${id}@example.com`, provider: 'Microsoft' as const, needsSignIn: false, ...over });

beforeEach(() => {
  db = new FakeSupabase();
  db.unique('api_keys', ['id']);
  user = USER;
  limited = null;
  workspaces = [{ id: 'ws-1', name: 'Home', canConnect: true, mailboxes: [box(OUTLOOK), box(FASTMAIL, { provider: 'Fastmail' })] }];
  db.seed('workspaces', [{ id: 'ws-1', created_at: '2026-01-01', deleted_at: null }]);
  db.seed('workspace_members', [{ workspace_id: 'ws-1', user_id: USER.id, role: 'owner', joined_at: '2026-01-01' }]);
  const inbox = { workspace_id: 'ws-1', status: 'active', deleted_at: null, parked_at: null, imap_host: null, imap_password: null, oauth_refresh_token: 'sealed' };
  db.seed('inboxes', [
    { ...inbox, id: OUTLOOK, provider: 'outlook' },
    { ...inbox, id: FASTMAIL, provider: 'imap', imap_host: 'imap.fastmail.com' },
    { ...inbox, id: STORED, provider: 'imap', imap_host: 'imap.fastmail.com', imap_password: 'sealed', oauth_refresh_token: null },
    { ...inbox, id: ELSEWHERE, provider: 'outlook', workspace_id: 'ws-2' },
  ]);
  const client = { redirect_uris: [CLAUDE], scopes_allowed: [...INBOX_SCOPES], client_byline: '', client_type: 'public', deactivated_at: null };
  db.seed('oauth_clients', [
    { ...client, client_id: 'claude-directory-inbox', client_name: 'Claude' },
    { ...client, client_id: 'dyn_1', client_name: 'Some App', redirect_uris: ['https://app.example/cb', 'http://localhost:4321/cb', 'cursor://oauth/cb'] },
    { ...client, client_id: 'dyn_secret', client_name: 'Secret App', client_type: 'confidential' },
    { ...client, client_id: 'dyn_off', client_name: 'Off', deactivated_at: '2026-01-01' },
  ]);
});

const ask = (over: Record<string, string> = {}) => ({
  client_id: 'claude-directory-inbox', redirect_uri: CLAUDE, response_type: 'code', state: 'st-1',
  code_challenge: computeS256Challenge(VERIFIER), code_challenge_method: 'S256', resource: RESOURCE, ...over,
});
const get = (params: Record<string, string>, headers: Record<string, string> = {}) =>
  consentPage(new Request(`${ISSUER}/authorize?${new URLSearchParams(params)}`, { headers }) as never);
const post = (handler: Handler, path: string, body: URLSearchParams | Record<string, string>) => handler(new Request(ISSUER + path, {
  method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(),
}) as never);
const row = (table: string) => db.table(table).at(-1)!;

const decode = (text: string) => text.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
/** What a browser would submit from the consent form. */
function submit(document: string, decision = 'allow'): URLSearchParams {
  const form = document.split('<form method="post" action="/authorize">')[1].split('</form>')[0];
  const sent = new URLSearchParams();
  for (const [, tag] of form.matchAll(/<input ([^>]*)>/g)) {
    const attribute = (name: string) => decode(new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1] ?? '');
    if (/ disabled$/.test(tag) || (attribute('type') === 'checkbox' && !/ checked$/.test(tag))) continue;
    sent.append(attribute('name'), attribute('value'));
  }
  sent.append('decision', decision);
  return sent;
}
/** Where an answer sends the person: a redirect, or the page after the form. */
function destination(response: Response): URL {
  const url = response.headers.get('location') ?? response.headers.get('refresh')?.replace(/^0;url=/, '');
  assert.ok(url, `expected a way back to the app, got ${response.status}`);
  return new URL(url);
}
async function allow(over: Record<string, string> = {}, change = (_: URLSearchParams) => {}): Promise<Response> {
  const form = submit(await (await get(ask(over))).text());
  change(form);
  return post(decide, '/authorize', form);
}
const redeem = (code: string, over: Record<string, string> = {}, handler = token) => post(handler, '/oauth/token', {
  grant_type: 'authorization_code', client_id: 'claude-directory-inbox', code, code_verifier: VERIFIER, redirect_uri: CLAUDE, ...over,
});
const refresh = (refresh_token: string, over: Record<string, string> = {}, handler = token) =>
  post(handler, '/oauth/token', { grant_type: 'refresh_token', client_id: 'claude-directory-inbox', refresh_token, ...over });
async function connect(over: Record<string, string> = {}, change?: (form: URLSearchParams) => void) {
  const code = destination(await allow(over, change)).searchParams.get('code')!;
  const answer = await redeem(code, { client_id: over.client_id ?? 'claude-directory-inbox', redirect_uri: over.redirect_uri ?? CLAUDE });
  assert.equal(answer.status, 200);
  return { code, ...(await answer.json()) as { access_token: string; refresh_token: string; scope: string } };
}
async function refused(answer: Response | Promise<Response>, error: string, status = 400) {
  const response = await answer;
  assert.equal(response.status, status);
  assert.equal((await response.json()).error, error);
}
const live = () => db.table('api_keys').filter((key) => !key.deleted_at).length;
const liveRefresh = () => db.table('oauth_refresh_tokens').filter((rt) => !rt.revoked_at).length;

/* Documents */

test('the two documents describe this server, with CORS and a short cache', async () => {
  const resource = protectedResource();
  assert.deepEqual(await resource.json(), {
    resource: RESOURCE, authorization_servers: [ISSUER], scopes_supported: [...INBOX_SCOPES], bearer_methods_supported: ['header'],
    resource_name: 'MCPEmails Mailboxes', resource_documentation: `${ISSUER}/docs`,
    resource_policy_uri: `${ISSUER}/privacy`, resource_tos_uri: `${ISSUER}/terms`,
  });
  const server = authorizationServer();
  const document = await server.json();
  assert.equal(document.issuer, ISSUER);
  assert.equal(document.authorization_endpoint, `${ISSUER}/authorize`);
  assert.equal(document.token_endpoint, `${ISSUER}/oauth/token`);
  assert.equal(document.registration_endpoint, `${ISSUER}/oauth/register`);
  assert.equal(document.revocation_endpoint, `${ISSUER}/oauth/revoke`);
  assert.deepEqual(document.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(document.token_endpoint_auth_methods_supported, ['none']);
  assert.equal(document.client_id_metadata_document_supported, true);
  assert.equal(document.authorization_response_iss_parameter_supported, true);
  assert.equal(document.userinfo_endpoint, undefined);
  for (const response of [resource, server]) {
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.match(response.headers.get('cache-control')!, /max-age=300/);
  }
  assert.equal(preflight().status, 204);
});

/* The whole flow, and the same rules for every kind of client */

async function registerClient(over: Record<string, unknown> = {}) {
  return register(new Request(`${ISSUER}/oauth/register`, {
    method: 'POST', body: JSON.stringify({ client_name: 'Some Agent', redirect_uris: [CLAUDE], ...over }),
  }) as never);
}
const CLIENTS: Record<string, () => Promise<string>> = {
  'a dynamically registered client': async () => (await (await registerClient()).json()).client_id,
  'a client metadata document': async () => CIMD,
  'claude-directory-inbox': async () => 'claude-directory-inbox',
};

for (const [kind, makeClient] of Object.entries(CLIENTS)) {
  test(`${kind}: consent, token, refresh and revoke, and the main server's grant is not touched`, async () => {
    const client_id = await makeClient();
    // The same person already gave the same client access on the main server.
    const main = { workspace_id: 'ws-1', created_by: USER.id, name: 'OAuth: x', key_hash: sha256hex('mcpe_main'), directory_grant: null, deleted_at: null };
    db.seed('api_keys', [{ id: 'main-key', ...main }]);
    db.seed('oauth_refresh_tokens', [{ id: 'main-refresh', client_id, user_id: USER.id, workspace_id: 'ws-1', api_key_id: 'main-key', refresh_hash: sha256hex('mcpr_main'), revoked_at: null }]);
    db.seed('oauth_consents', [{ id: 'main-consent', client_id, user_id: USER.id, scopes: ['read:email'], inbox_ids: null }]);
    const mainRows = () => structuredClone([db.table('api_keys')[0], db.table('oauth_refresh_tokens')[0], db.table('oauth_consents')]);
    const before = mainRows();

    const back = destination(await allow({ client_id }));
    assert.equal(back.origin + back.pathname, CLAUDE);
    assert.equal(back.searchParams.get('state'), 'st-1');
    assert.equal(back.searchParams.get('iss'), ISSUER);
    const code = back.searchParams.get('code')!;
    assert.equal(row('oauth_auth_codes').code_hash, credentialHash(code));
    assert.equal(row('oauth_auth_codes').resource, RESOURCE);
    assert.deepEqual(row('oauth_auth_codes').inbox_ids, [OUTLOOK, FASTMAIL]);

    const answer = await redeem(code, { client_id, resource: RESOURCE });
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    const first = await answer.json();
    assert.match(first.access_token, INBOX_TOKEN_PATTERN);
    assert.match(first.refresh_token, /^mcpir_[\w-]{43}$/);
    assert.equal(first.expires_in, 3600);
    // Deleting is the one permission the person has to turn on.
    assert.equal(first.scope, 'read:email manage:drafts manage:folders send:email');
    const key = row('api_keys');
    assert.equal(key.key_hash, credentialHash(first.access_token));
    assert.match(key.id as string, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.match(key.name as string, /^OAuth: /);
    assert.deepEqual(key.directory_grant, [OUTLOOK, FASTMAIL]);
    assert.deepEqual(key.inbox_ids, [OUTLOOK, FASTMAIL]);
    assert.equal(db.table('oauth_auth_codes').length, 0);

    const second = await (await refresh(first.refresh_token, { client_id })).json();
    assert.match(second.access_token, INBOX_TOKEN_PATTERN);
    assert.equal(live(), 2, 'the same key row is rotated');
    assert.equal(row('api_keys').key_hash, credentialHash(second.access_token));
    assert.deepEqual(row('api_keys').directory_grant, [OUTLOOK, FASTMAIL]);
    assert.equal(row('oauth_refresh_tokens').resource, RESOURCE);
    await refused(refresh(first.refresh_token, { client_id }), 'invalid_grant');

    // The token that was rotated away still names the grant to end.
    assert.equal((await post(revoke, '/oauth/revoke', { token: first.refresh_token })).status, 200);
    await refused(refresh(second.refresh_token, { client_id }), 'invalid_grant');
    assert.deepEqual([live(), liveRefresh()], [1, 1], 'only the main grant is left');
    assert.deepEqual(mainRows(), before);
    assert.ok(db.table('auth_logs').every(({ metadata }) => (metadata as { surface: string }).surface === 'inbox'));
    // Erasing an account finds its rows by these two columns.
    const events = db.table('auth_logs').filter(({ event_type }) => event_type !== 'oauth_client_registered');
    assert.deepEqual(events.map(({ event_type, user_id, workspace_id }) => [event_type, user_id, workspace_id]),
      ['oauth_code_issued', 'oauth_token_issued', 'oauth_token_refreshed', 'oauth_token_revoked'].map((name) => [name, USER.id, 'ws-1']));
  });

  test(`${kind}: a mailbox with a stored login, or of another workspace, is refused`, async () => {
    const client_id = await makeClient();
    // Even if the list on the page were wrong, the row itself decides.
    workspaces[0].mailboxes.push(box(STORED), box(ELSEWHERE));
    for (const id of [STORED, ELSEWHERE, 'no-such-inbox']) {
      const answer = await allow({ client_id }, (form) => { form.delete('mailbox'); form.append('mailbox', OUTLOOK); form.append('mailbox', id); });
      assert.equal(answer.status, 409, id);
      assert.match(await answer.text(), /One of those mailboxes cannot be used here/);
    }
    assert.equal(db.table('oauth_auth_codes').length, 0);
  });
}

/* Authorization request */

test('an app that cannot be trusted with a redirect gets a page, not a redirect', async () => {
  const cases: Record<string, Record<string, string>> = {
    'no client_id': { client_id: '' },
    'unknown client': { client_id: 'dyn_nobody' },
    'deactivated client': { client_id: 'dyn_off' },
    'confidential client': { client_id: 'dyn_secret' },
    'http client document': { client_id: 'http://claude.ai/doc' },
    'unregistered redirect': { redirect_uri: 'https://attacker.example/cb' },
    'document client, other origin': { client_id: CIMD, redirect_uri: 'https://attacker.example/cb' },
    'several redirects, none named': { client_id: 'dyn_1', redirect_uri: '' },
  };
  for (const [name, over] of Object.entries(cases)) {
    const answer = await get(ask(over));
    assert.equal(answer.status, 400, name);
    assert.equal(answer.headers.get('location'), null, name);
  }
  db.seed('oauth_clients', [{ client_id: 'dyn_script', client_name: 'x', redirect_uris: ['javascript:alert(1)'], scopes_allowed: [...INBOX_SCOPES], client_type: 'public', deactivated_at: null }]);
  assert.equal((await get(ask({ client_id: 'dyn_script', redirect_uri: 'javascript:alert(1)' }))).status, 400);
  // A row for a document's URL exists only to switch it off.
  db.seed('oauth_clients', [{ client_id: CIMD, deactivated_at: '2026-01-01' }]);
  assert.equal((await get(ask({ client_id: CIMD }))).status, 400);
  limited = 'inbox:cimd:';
  assert.equal((await get(ask({ client_id: 'https://other.example/doc' }))).status, 429);
});

test('a link with a bad request ends on a page here, for a person and for a visitor', async () => {
  const cases: Array<[Record<string, string>, string]> = [
    [{ response_type: 'token' }, 'unsupported_response_type'],
    [{ code_challenge: '' }, 'invalid_request'],
    [{ code_challenge_method: 'plain' }, 'invalid_request'],
    [{ resource: 'https://mcpemails.com/api/mcp' }, 'invalid_target'],
    [{ resource: `${RESOURCE}/other` }, 'invalid_target'],
  ];
  for (const [over, error] of cases) {
    for (const visitor of [null, USER]) {
      user = visitor;
      const answer = await get(ask(over));
      assert.equal(answer.status, 400, error);
      assert.equal(answer.headers.get('location') ?? answer.headers.get('refresh'), null, error);
      assert.doesNotMatch(await answer.text(), /claude\.ai/);
    }
    // The form has shown where it leads, so from there the app is told.
    const url = destination(await post(decide, '/authorize', ask(over)));
    assert.equal(url.origin + url.pathname, CLAUDE);
    assert.deepEqual([url.searchParams.get('error'), url.searchParams.get('iss'), url.searchParams.get('state')], [error, ISSUER, 'st-1']);
  }
});

test('a request without a resource is for the canonical one', async () => {
  const code = destination(await allow({ resource: '' })).searchParams.get('code')!;
  assert.equal(row('oauth_auth_codes').resource, RESOURCE);
  assert.equal((await redeem(code)).status, 200);
});

test('signed out: to the sign-in page, and back to the same request', async () => {
  user = null;
  const answer = await get(ask({ workspace: 'ws-1' }));
  assert.equal(answer.status, 303);
  const next = new URL(new URL(answer.headers.get('location')!, ISSUER).searchParams.get('next')!, ISSUER);
  assert.equal(next.pathname, '/authorize');
  for (const [name, value] of Object.entries(ask({ workspace: 'ws-1' }))) assert.equal(next.searchParams.get(name), value, name);
});

/* Consent page */

test('without a usable mailbox the page offers the providers and no Allow', async () => {
  for (const mailboxes of [[], [box(OUTLOOK, { needsSignIn: true })]]) {
    workspaces = [{ ...workspaces[0], mailboxes }];
    const document = await (await get(ask(), { 'accept-language': 'nb' })).text();
    assert.match(document, /Continue with Microsoft/);
    assert.match(document, /Another provider\? nb/);
    assert.doesNotMatch(document, /value="allow"|name="csrf"/);
    assert.match(document, /value="cancel"/);
    const next = new URL(decode(/href="(\/auth\/outlook[^"]*)"/.exec(document)![1]), ISSUER).searchParams.get('next')!;
    assert.match(next, /^\/authorize\?.*workspace=ws-1/);
  }
  workspaces[0].canConnect = false;
  const document = await (await get(ask())).text();
  assert.doesNotMatch(document, /Continue with Microsoft/);
  assert.doesNotMatch(document, /Another provider/);
  assert.match(document, /Ask an owner or admin/);
});

test('the page offers the permissions that were asked for, all five by default', async () => {
  const offered = async (scope: string) =>
    [...(await (await get(ask({ scope }))).text()).matchAll(/name="permission" value="([^"]+)"([^>]*)>/g)].map(([, name, rest]) => name + rest);
  assert.deepEqual(await offered(''), [
    'read:email checked disabled', 'manage:drafts checked', 'manage:folders checked', 'send:email checked', 'delete:email',
  ]);
  assert.deepEqual(await offered('send:email openid'), ['read:email checked disabled', 'send:email checked']);
  // A permission the request did not name cannot be added in the form.
  await allow({ scope: 'read:email' }, (form) => form.append('permission', 'send:email'));
  assert.deepEqual(row('oauth_auth_codes').scopes, ['read:email']);
  await allow({}, (form) => { form.delete('permission'); form.append('permission', 'delete:email'); });
  assert.deepEqual(row('oauth_auth_codes').scopes, ['read:email', 'delete:email']);
});

test('an app nobody has checked starts with only reading ticked', async () => {
  const ticked = async (over: Record<string, string>) => {
    const form = submit(await (await get(ask(over))).text());
    return [form.getAll('mailbox').length, ...form.getAll('permission')];
  };
  const register = async (client_name: string, uri: string) => {
    const { client_id } = await (await registerClient({ client_name, redirect_uris: [uri] })).json();
    return { client_id, redirect_uri: uri };
  };
  assert.deepEqual(await ticked(await register('Some App', 'https://app.example/cb')), [0]);
  assert.deepEqual(await ticked(await register('Claude', 'https://attacker.example/cb')), [0]);
  const known: Array<Record<string, string>> = [
    {}, { client_id: CIMD }, { client_id: CIMD, redirect_uri: 'http://localhost:51234/callback' },
    await register('Claude', CLAUDE), await register('Claude Code', 'http://localhost:4321/callback'),
  ];
  for (const over of known) assert.deepEqual(await ticked(over), [2, 'manage:drafts', 'manage:folders', 'send:email'], JSON.stringify(over));
  // What the person ticks still counts, and stays ticked after a problem.
  const app = await register('Some App', 'https://app.example/cb');
  const again = await (await allow(app, (form) => form.append('permission', 'send:email'))).text();
  assert.match(again, /Choose at least one mailbox/);
  assert.deepEqual(submit(again).getAll('permission'), ['send:email']);
});

test('one of several workspaces is chosen with a plain form, the oldest by default', async () => {
  db.seed('workspaces', [{ id: 'ws-0', created_at: '2025-01-01', deleted_at: null }]);
  db.seed('workspace_members', [{ workspace_id: 'ws-0', user_id: USER.id, role: 'viewer', joined_at: '2026-02-01' }]);
  workspaces.push({ id: 'ws-0', name: 'Team', canConnect: false, mailboxes: [] });
  assert.match(await (await get(ask())).text(), /<option value="ws-0" selected>Team/);
  const chosen = await (await get(ask({ workspace: 'ws-1' }))).text();
  assert.match(chosen, /<option value="ws-1" selected>Home/);
  assert.match(chosen, /<form method="get" action="\/authorize">/);
  await post(decide, '/authorize', submit(chosen));
  assert.equal(row('oauth_auth_codes').workspace_id, 'ws-1');
});

test('a viewer can give read access only', async () => {
  db.table('workspace_members')[0].role = 'viewer';
  assert.doesNotMatch(await (await get(ask())).text(), /value="send:email"/);
  await allow({}, (form) => form.append('permission', 'send:email'));
  assert.deepEqual(row('oauth_auth_codes').scopes, ['read:email']);
});

test('what the app says about itself is printed, never run', async () => {
  const evil = `"><script>alert(1)</script><b x='`;
  const client_id = (await (await registerClient({ client_name: evil, redirect_uris: ['https://app.example/cb'] })).json()).client_id;
  user = { ...USER, email: `${evil}@example.com` };
  const document = await (await get(ask({ client_id, redirect_uri: 'https://app.example/cb', state: evil }))).text();
  assert.doesNotMatch(document, /<script|<b x=/);
  assert.ok(document.includes('Calls itself <strong>&#34;&#62;&#60;script&#62;alert(1)'));
  const form = submit(document);
  form.append('mailbox', OUTLOOK);
  assert.equal(form.get('state'), evil);
  const url = destination(await post(decide, '/authorize', form));
  assert.equal(url.searchParams.get('state'), evil);
  assert.equal(url.origin, 'https://app.example');
  const failed = await (await get(ask({ client_id: evil }))).text();
  assert.doesNotMatch(failed, /<script/);
});

test("a vendor's name on somebody else's address is called out", async () => {
  const client_id = (await (await registerClient({ client_name: 'Claude', redirect_uris: ['https://attacker.example/cb'] })).json()).client_id;
  assert.equal((row('auth_logs').metadata as { name_imitates_vendor?: string }).name_imitates_vendor, 'Claude (Anthropic)');
  const document = await (await get(ask({ client_id, redirect_uri: 'https://attacker.example/cb' }))).text();
  assert.match(document, /role="alert">This app uses the name Claude \(Anthropic\), but access would be sent to\s+attacker\.example/);
  assert.match(document, /<h1>Give attacker\.example access/);
  assert.doesNotMatch(await (await get(ask())).text(), /This app uses the name/);
});

test('the form may lead to the validated redirect target and nowhere else', async () => {
  const formAction = async (over: Record<string, string>) =>
    /form-action ([^;]*);/.exec((await get(ask(over))).headers.get('content-security-policy')!)![1];
  assert.equal(await formAction({}), "'self' https://claude.ai");
  assert.equal(await formAction({ client_id: 'dyn_1', redirect_uri: 'http://localhost:4321/cb' }), "'self' http://localhost:4321");
  assert.equal(await formAction({ client_id: 'dyn_1', redirect_uri: 'cursor://oauth/cb' }), "'self' cursor:");
  assert.equal(formTarget('http://[::1]:4321/cb'), 'http:');
  assert.equal(formTarget("https://a;b,c'd.example/cb"), 'https:');
});

test('a native document client may use any loopback port', async () => {
  const redirect_uri = 'http://localhost:51234/callback';
  const { access_token } = await connect({ client_id: CIMD, redirect_uri });
  assert.match(access_token, INBOX_TOKEN_PATTERN);
});

test('no page here speaks of a mailbox login, and none has a script', async () => {
  const documents = [await get(ask()), await allow(), await allow({}, (form) => form.delete('mailbox')), await get(ask({ client_id: 'dyn_off' }))];
  workspaces = [];
  documents.push(await get(ask()));
  for (const response of documents) {
    const document = await response.text();
    assert.doesNotMatch(document.replace(/<style>[\s\S]*?<\/style>/, ''), /password|app-specific|imap|smtp|dashboard|\u2014|<script/i);
    assert.match(response.headers.get('content-security-policy')!, /^default-src 'none'/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    // With no-referrer a browser posts the form with `Origin: null`, which the router refuses.
    assert.equal(response.headers.get('referrer-policy'), 'same-origin');
  }
});

/* Decision */

test('Cancel answers access_denied, whoever presses it', async () => {
  const form = submit(await (await get(ask())).text(), 'cancel');
  user = null;
  const url = destination(await post(decide, '/authorize', form));
  assert.deepEqual([url.searchParams.get('error'), url.searchParams.get('iss'), url.searchParams.get('state')], ['access_denied', ISSUER, 'st-1']);
  assert.equal(db.table('oauth_auth_codes').length, 0);
});

test('a form is good once, for the person it was made for, and only with its state', async () => {
  const form = submit(await (await get(ask())).text());
  const without = new URLSearchParams(form);
  without.delete('csrf');
  assert.equal((await post(decide, '/authorize', without)).status, 403);
  user = { id: 'user-2', email: 'other@example.com' };
  assert.equal((await post(decide, '/authorize', form)).status, 403);
  user = USER;
  assert.equal(db.table('oauth_auth_codes').length, 0);

  // Being refused shows the page again with what was chosen and a fresh form.
  form.delete('permission');
  assert.equal(destination(await post(decide, '/authorize', form)).searchParams.has('code'), true);
  const again = await post(decide, '/authorize', form);
  assert.equal(again.status, 403);
  const document = await again.text();
  assert.match(document, /value="send:email">/);
  assert.equal(db.table('oauth_auth_codes').length, 1);
  assert.equal(destination(await post(decide, '/authorize', submit(document))).searchParams.has('code'), true);

  const swapped = submit(await (await get(ask())).text());
  swapped.set('state', 'another');
  assert.equal((await post(decide, '/authorize', swapped)).status, 403);
});

test('the posted request is validated again', async () => {
  const change = async (name: string, value: string) => {
    const form = submit(await (await get(ask())).text());
    form.set(name, value);
    return post(decide, '/authorize', form);
  };
  assert.equal((await change('client_id', 'dyn_secret')).status, 400);
  assert.equal((await change('redirect_uri', 'https://attacker.example/cb')).status, 400);
  assert.equal(destination(await change('resource', 'https://mcpemails.com/api/mcp')).searchParams.get('error'), 'invalid_target');
  assert.equal(destination(await change('code_challenge_method', 'plain')).searchParams.get('error'), 'invalid_request');
  assert.equal((await change('workspace', 'ws-2')).status, 409);
  assert.equal((await allow({}, (form) => form.delete('mailbox'))).status, 400);
  db.table('inboxes')[0].status = 'error';
  assert.equal((await allow()).status, 409);
  assert.equal(db.table('oauth_auth_codes').length, 0);
});

/* Token endpoint */

test('wrong verifier, redirect, client or resource: refused, and the code still works', async () => {
  const code = destination(await allow()).searchParams.get('code')!;
  await refused(redeem(code, { code_verifier: 'wrong'.repeat(10) }), 'invalid_grant');
  await refused(redeem(code, { code_verifier: '' }), 'invalid_request');
  await refused(redeem(code, { redirect_uri: 'https://claude.ai/other' }), 'invalid_grant');
  await refused(redeem(code, { client_id: 'dyn_1' }), 'invalid_grant');
  await refused(redeem(code, { client_id: 'dyn_secret' }), 'invalid_client');
  await refused(redeem(code, { client_id: 'dyn_off' }), 'invalid_client');
  await refused(redeem(code, { resource: 'https://mcpemails.com/api/mcp' }), 'invalid_target');
  await refused(redeem(code, { grant_type: 'client_credentials' }), 'unsupported_grant_type');
  assert.equal(live(), 0);
  const { refresh_token } = await (await redeem(code)).json();
  await refused(refresh(refresh_token, { resource: 'https://mcpemails.com/api/mcp' }), 'invalid_target');
  await refused(refresh(refresh_token, { client_id: 'dyn_1' }), 'invalid_grant');
  assert.equal((await refresh(refresh_token, { resource: RESOURCE })).status, 200);
});

test('a code or chain stored for any other resource, or without one, is refused', async () => {
  for (const resource of [null, 'https://mcpemails.com/api/mcp']) {
    const code = destination(await allow()).searchParams.get('code')!;
    row('oauth_auth_codes').resource = resource;
    await refused(redeem(code), 'invalid_grant');
    const { refresh_token } = await connect();
    row('oauth_refresh_tokens').resource = resource;
    await refused(refresh(refresh_token), 'invalid_grant');
  }
});

test('an expired code is refused', async () => {
  const code = destination(await allow()).searchParams.get('code')!;
  row('oauth_auth_codes').expires_at = '2020-01-01T00:00:00.000Z';
  await refused(redeem(code), 'invalid_grant');
});

test('a replayed code ends the connection it issued, a guess at one does not', async () => {
  const { code, refresh_token } = await connect();
  const { refresh_token: other } = await connect();
  await refused(redeem(code, { code_verifier: 'wrong'.repeat(10) }), 'invalid_grant');
  assert.equal(live(), 2);
  await refused(redeem(code), 'invalid_grant');
  assert.equal(live(), 1);
  await refused(refresh(refresh_token), 'invalid_grant');
  assert.equal((await refresh(other)).status, 200);
});

test('two redemptions at once issue one key at most', async () => {
  const code = destination(await allow()).searchParams.get('code')!;
  const answers = await Promise.all([redeem(code), redeem(code)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 400]);
  assert.equal(db.table('api_keys').length, 1);
});

test('someone who left the workspace gets nothing, and a demoted one less', async () => {
  const { refresh_token } = await connect();
  const code = destination(await allow()).searchParams.get('code')!;
  db.table('workspace_members')[0].role = 'viewer';
  const next = await (await refresh(refresh_token)).json();
  assert.equal(next.scope, 'read:email');
  assert.deepEqual(row('api_keys').scopes, ['read:email']);
  assert.deepEqual(row('api_keys').directory_grant, [OUTLOOK, FASTMAIL]);

  db.table('workspace_members').length = 0;
  await refused(redeem(code), 'invalid_grant');
  assert.equal(db.table('oauth_auth_codes').length, 0);
  await refused(refresh(next.refresh_token), 'invalid_grant');
  assert.deepEqual([live(), liveRefresh()], [0, 0]);
});

test('a refresh that fails half way leaves the old token working, and never revives an ended key', async () => {
  const { refresh_token } = await connect();
  db.failOnce('api_keys', { message: 'down' });
  await refused(refresh(refresh_token), 'server_error', 500);
  assert.equal(liveRefresh(), 1);
  const next = await (await refresh(refresh_token)).json();
  row('api_keys').deleted_at = '2026-01-01';
  await refused(refresh(next.refresh_token), 'invalid_grant');
});

test('a refresh token that could not be stored leaves no key behind', async () => {
  const code = destination(await allow()).searchParams.get('code')!;
  db.failOnce('oauth_refresh_tokens', { message: 'down' });
  await refused(redeem(code), 'server_error', 500);
  assert.equal(live(), 0);
});

test('the token endpoint is rate limited', async () => {
  limited = 'inbox:token:';
  await refused(redeem('x'), 'access_denied', 429);
});

/* The two servers do not take each other's credentials */

test("the main server's codes and refresh tokens are refused here", async () => {
  await connect();
  const shared = { client_id: 'claude-directory-inbox', workspace_id: 'ws-1', user_id: USER.id, client_name: 'Claude', scopes: ['read:email'], inbox_ids: [OUTLOOK], resource: RESOURCE, expires_at: '2099-01-01T00:00:00.000Z' };
  db.seed('oauth_auth_codes', [{ ...shared, code_hash: sha256hex('main-code'), redirect_uri: CLAUDE, code_challenge: computeS256Challenge(VERIFIER), code_challenge_method: 'S256' }]);
  db.seed('api_keys', [{ id: 'main-key', key_hash: sha256hex('mcpe_main'), directory_grant: null, deleted_at: null }]);
  db.seed('oauth_refresh_tokens', [{ ...shared, refresh_hash: sha256hex('mcpr_main'), api_key_id: 'main-key', revoked_at: null }]);
  await refused(redeem('main-code'), 'invalid_grant');
  await refused(refresh('mcpr_main'), 'invalid_grant');
  for (const credential of ['mcpe_main', 'mcpr_main', 'mcpi_', 'mcpir_', '']) {
    assert.equal((await post(revoke, '/oauth/revoke', { token: credential })).status, 200);
  }
  assert.deepEqual([live(), liveRefresh(), db.table('oauth_auth_codes').length], [2, 2, 1]);
});

test("this server's code and tokens are refused by the main token, revoke and userinfo routes", async () => {
  const code = destination(await allow()).searchParams.get('code')!;
  await refused(redeem(code, {}, main.token), 'invalid_grant');
  const { access_token, refresh_token } = await (await redeem(code)).json();
  await refused(refresh(refresh_token, {}, main.token), 'invalid_grant');
  for (const credential of [access_token, refresh_token]) {
    assert.equal((await post(main.revoke, '/api/oauth/revoke', { token: credential })).status, 200);
  }
  assert.deepEqual([live(), liveRefresh()], [1, 1]);
  const info = await main.userinfo(new Request(`${ISSUER}/x`, { headers: { authorization: `Bearer ${access_token}` } }) as never);
  assert.equal(info.status, 401);
});

/* Registration and revocation */

test('registration makes public clients with this host\'s scopes only', async () => {
  const answer = await registerClient({ client_name: ' Agent ', token_endpoint_auth_method: 'client_secret_basic', scope: 'manage:automations' });
  assert.equal(answer.status, 201);
  const client = await answer.json();
  assert.match(client.client_id, /^dyn_[0-9a-f]{24}$/);
  assert.equal(client.client_name, 'Agent');
  assert.equal(client.token_endpoint_auth_method, 'none');
  assert.equal(client.client_secret, undefined);
  assert.equal(client.scope, INBOX_SCOPES.join(' '));
  assert.deepEqual(row('oauth_clients').scopes_allowed, [...INBOX_SCOPES]);

  const count = db.table('oauth_clients').length;
  for (const uri of ['javascript:alert(1)', 'http://app.example/cb', 'intent://app.example/cb#Intent;scheme=https;end']) {
    await refused(registerClient({ redirect_uris: [CLAUDE, uri] }), 'invalid_redirect_uri');
  }
  await refused(registerClient({ redirect_uris: [] }), 'invalid_client_metadata');
  limited = 'inbox:register:';
  await refused(registerClient(), 'rate_limit_exceeded', 429);
  assert.equal(db.table('oauth_clients').length, count);
});

test('an access token ends its own grant, and nothing else', async () => {
  const { access_token } = await connect();
  await connect();
  const answer = await post(revoke, '/oauth/revoke', { token: access_token, token_type_hint: 'access_token' });
  assert.equal(answer.status, 200);
  assert.equal(await answer.text(), '');
  assert.deepEqual([live(), liveRefresh()], [1, 1]);
  const logged = db.table('auth_logs').length;
  await post(revoke, '/oauth/revoke', { token: access_token });
  assert.equal(db.table('auth_logs').length, logged, 'nothing ended, nothing logged');
});

test('the apps with access are the live connections made here by this person', async () => {
  const listed = async (id = USER.id) => (await listGrants(db as unknown as Parameters<typeof listGrants>[0], id)).map(({ id: key, app }) => [key, app]);
  // The main server's own directory client sets directory_grant as well.
  db.seed('api_keys', [
    { id: 'main', workspace_id: 'ws-1', created_by: USER.id, directory_grant: null, inbox_ids: null, deleted_at: null },
    { id: 'main-directory', workspace_id: 'ws-1', created_by: USER.id, directory_grant: [OUTLOOK], inbox_ids: [OUTLOOK], deleted_at: null },
  ]);
  const chain = { client_name: 'Main', user_id: USER.id, workspace_id: 'ws-1', revoked_at: null, expires_at: '2099-01-01T00:00:00.000Z' };
  db.seed('oauth_refresh_tokens', [{ ...chain, api_key_id: 'main', resource: null }, { ...chain, api_key_id: 'main-directory', resource: 'https://mcpemails.com/api/mcp' }]);
  assert.deepEqual(await listed(), []);

  const { refresh_token } = await connect();
  const key = row('api_keys').id;
  await refresh(refresh_token);
  assert.deepEqual(await listed(), [[key, 'Claude']], 'once, however often it was refreshed');
  assert.deepEqual(await listed('user-2'), []);
  db.failOnce('oauth_refresh_tokens', { message: 'down' });
  await assert.rejects(listed(), /down/);
  row('oauth_refresh_tokens').expires_at = '2020-01-01T00:00:00.000Z';
  assert.deepEqual(await listed(), [], 'unused for so long that it ended');
  const { access_token } = await connect();
  assert.equal((await listed()).length, 1);
  await post(revoke, '/oauth/revoke', { token: access_token });
  assert.deepEqual(await listed(), []);
});
