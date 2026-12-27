// ---------------------------------------------------------------------------
// POST /api/oauth/register (RFC 7591 dynamic client registration), through the
// exported handler.
//
// Stubbed: the service-role Supabase client (records inserts), the rate
// limiter, and DNS (so an https redirect resolves to a fixed public address
// without leaving the process). The redirect validation and the impersonation
// flag run for real.
//
// Run: npm run test:oauth-register (from apps/web).
// Attacker hosts use reserved example domains only.
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (
    specifier: string,
    options: { namedExports?: Record<string, unknown>; defaultExport?: unknown },
  ) => void;
};

type Row = Record<string, unknown>;
const inserts: Record<string, Row[]> = {};
let failing: string | null = null;
let limited = false;
const limitChecks: unknown[][] = [];

/**
 * As lazy as supabase-js: a query is sent by whoever awaits it, not by building
 * it. With a stub that recorded on `insert()`, the audit log looked written for
 * as long as the route did `void service.from('auth_logs').insert(...)`, while
 * production had none.
 */
function fakeServiceClient() {
  return {
    from(table: string) {
      return {
        insert: (row: Row) => ({
          then(resolve: (result: unknown) => unknown, reject?: (reason: unknown) => unknown) {
            const error = failing === table ? { message: 'write refused' } : null;
            if (!error) (inserts[table] ??= []).push(row);
            return Promise.resolve({ data: null, error }).then(resolve, reject);
          },
        }),
      };
    },
  };
}

const PUBLIC_V4 = ['203.0.113.10'];
const dnsStub = {
  resolve4: async () => PUBLIC_V4,
  resolve6: async () => {
    throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' });
  },
};

nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: fakeServiceClient } });
nodeMock.module('@/lib/rate-limit', {
  namedExports: {
    checkRateLimit: async (...args: unknown[]) => {
      limitChecks.push(args);
      return limited;
    },
  },
});
nodeMock.module('node:dns/promises', { defaultExport: dnsStub, namedExports: dnsStub });

const { POST } = await import('./route.ts');

function register(body: unknown, headers: Record<string, string> = { 'x-forwarded-for': '198.51.100.7' }) {
  return POST(
    new Request('https://mcpemails.test/api/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }) as never,
  );
}

test.beforeEach(() => {
  failing = null;
  limited = false;
  limitChecks.length = 0;
  for (const k of Object.keys(inserts)) delete inserts[k];
});

for (const uri of [
  "javascript:fetch('/api/api-keys',{method:'POST'})//",
  'JaVaScRiPt:alert(1)',
  ' javascript:alert(1)',
  'vbscript:msgbox(1)',
  'data:text/html,<script>alert(1)</script>',
  'file:///etc/passwd',
  'blob:https://mcpemails.com/0b7c2a1e',
  'about:blank',
  'microsoft-edge:https://attacker.example/cb',
  'x-safari-https://attacker.example/cb',
  'googlechromes://attacker.example/cb',
  'intent://attacker.example/cb#Intent;scheme=https;end',
  'web+mcp:https://attacker.example/cb',
  'cursor://https://attacker.example/cb',
  'cursor:%68ttps://attacker.example/cb',
  'cursor:redirect?u=https://attacker.example/cb',
  'ms-word:ofe|u|https://attacker.example/doc.docx',
  'itms-services://?action=download-manifest&url=https://attacker.example/m.plist',
]) {
  test(`refuses redirect_uri ${JSON.stringify(uri)} and stores nothing`, async () => {
    const res = await register({ client_name: 'x', redirect_uris: ['https://app.example/cb', uri] });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'invalid_redirect_uri');
    assert.equal(inserts.oauth_clients, undefined, 'no client row written');
  });
}

test('LEGIT: Claude on claude.ai registers, no impersonation flag', async () => {
  const res = await register({
    client_name: 'Claude',
    client_uri: 'https://claude.ai',
    redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.match(body.client_id, /^dyn_[0-9a-f]{24}$/);
  assert.equal(body.client_name, 'Claude');
  assert.equal(inserts.oauth_clients.length, 1);
  assert.deepEqual(inserts.oauth_clients[0].redirect_uris, ['https://claude.ai/api/mcp/auth_callback']);
  const meta = inserts.auth_logs[0].metadata as Row;
  assert.equal(meta.name_imitates_vendor, undefined);
});

test('LEGIT: ChatGPT on chatgpt.com, Cursor on cursor://, VS Code on loopback all register', async () => {
  for (const [client_name, uri] of [
    ['ChatGPT', 'https://chatgpt.com/connector/oauth/abc_123'],
    ['Cursor', 'cursor://anysphere.cursor-mcp/oauth/callback'],
    ['Visual Studio Code', 'http://127.0.0.1:33418/'],
    ['Claude Code', 'http://localhost:54212/callback'],
    ['Windsurf', 'windsurf://codeium.windsurf/oauth'],
    ['Visual Studio Code - Insiders', 'vscode-insiders://vscode.github-authentication/did-authenticate'],
    ['Cline', 'vscode://saoudrizwan.claude-dev/mcp-auth/callback'],
    ['Raycast', 'raycast://oauth?package_name=Extension'],
    ['Warp', 'warp://mcp/oauth2callback'],
    ['Kiro', 'kiro://kiro.kiroAgent/authenticate-success'],
    ['Zed', 'zed://oauth/callback'],
  ]) {
    const res = await register({ client_name, redirect_uris: [uri] });
    assert.equal(res.status, 201, `${client_name} ${uri}`);
    const meta = inserts.auth_logs.at(-1)!.metadata as Row;
    assert.equal(meta.name_imitates_vendor, undefined, client_name);
  }
});

test('an impersonating name with a foreign web redirect is registered but flagged in the audit log', async () => {
  const res = await register({
    client_name: 'Claude',
    client_uri: 'anthropic.com',
    redirect_uris: ['https://claude-connect.example/cb'],
  });
  assert.equal(res.status, 201);
  const meta = inserts.auth_logs[0].metadata as Row;
  assert.equal(meta.name_imitates_vendor, 'Claude (Anthropic)');
});

test('plain http off loopback is still refused', async () => {
  const res = await register({ client_name: 'x', redirect_uris: ['http://app.example/cb'] });
  assert.equal(res.status, 400);
});

test('every registration is written to the audit log, with its address and client', async () => {
  const res = await register(
    { client_name: 'Doubao MCP Client', redirect_uris: ['http://127.0.0.1:51225/callback'] },
    { 'x-forwarded-for': '198.51.100.7, 203.0.113.9', 'user-agent': 'doubao-mcp-client/0.9.1' },
  );
  assert.equal(res.status, 201);
  const { client_id } = await res.json();
  assert.deepEqual(inserts.auth_logs, [{
    event_type: 'oauth_client_registered',
    metadata: { client_id, client_name: 'Doubao MCP Client', redirect_uris: ['http://127.0.0.1:51225/callback'] },
    ip_address: '198.51.100.7',
    user_agent: 'doubao-mcp-client/0.9.1',
  }]);
});

test('no address is written as none: the column does not take a word', async () => {
  await register({ client_name: 'x', redirect_uris: ['http://127.0.0.1:1/cb'] }, {});
  assert.equal(inserts.auth_logs[0].ip_address, null);
});

test('a log that cannot be written does not fail the registration', async () => {
  failing = 'auth_logs';
  const previous = console.error;
  const errors: unknown[][] = [];
  console.error = (...args: unknown[]) => { errors.push(args); };
  try {
    const res = await register({ client_name: 'x', redirect_uris: ['http://127.0.0.1:1/cb'] });
    assert.equal(res.status, 201);
    assert.equal(inserts.oauth_clients.length, 1);
    assert.deepEqual(errors, [['oauth_register_log_error', 'write refused']]);
  } finally {
    console.error = previous;
  }
});

// ---------------------------------------------------------------------------
// The hourly limit. Assistants that run on their own servers register every
// one of their users from the same few addresses.
// ---------------------------------------------------------------------------

const HOUR = 3_600_000;

for (const [client_name, uri] of [
  ['Claude', 'https://claude.ai/api/mcp/auth_callback'],
  ['Muse', 'https://agent.meta.ai/api/hatch/oauth/callback'],
  ['Grok', 'https://grok.com/connectors-oauth-exchange-code/'],
  ['Kimi', 'https://www.kimi.ai/mcp-oauth-callback'],
  ['Manus', 'https://manus.im/api/webhook/mcp/callback'],
  ['Composio', 'https://backend.composio.dev/api/v3/toolkits/auth/callback'],
]) {
  test(`${client_name}'s own servers count against the vendor limit`, async () => {
    const res = await register({ client_name, redirect_uris: [uri] });
    assert.equal(res.status, 201);
    assert.deepEqual(limitChecks, [['oauth:register:vendor:198.51.100.7', 300, HOUR]]);
  });
}

for (const [why, redirect_uris] of [
  ['an app on a computer', ['http://127.0.0.1:51225/callback']],
  ['a native app', ['cursor://anysphere.cursor-mcp/oauth/callback']],
  ['an unknown site', ['https://app.example/cb']],
  ["a vendor's callback next to another one", ['https://claude.ai/api/mcp/auth_callback', 'https://app.example/cb']],
  ["a vendor's name in another host", ['https://claude.ai.example/api/mcp/auth_callback']],
  ["a vendor's host without https", ['http://claude.ai/api/mcp/auth_callback']],
  ["another page on a vendor's shared host", ['https://agent.meta.ai/somewhere/else']],
] as [string, string[]][]) {
  test(`the ordinary limit holds for ${why}, whatever name it gives`, async () => {
    await register({ client_name: 'Claude', redirect_uris });
    assert.deepEqual(limitChecks, [['oauth:register:198.51.100.7', 30, HOUR]]);
  });
}

test('over the limit: 429 with Retry-After, and nothing is stored', async () => {
  limited = true;
  const previous = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args: unknown[]) => { warnings.push(args); };
  try {
    const res = await register({ client_name: 'Muse', redirect_uris: ['https://agent.meta.ai/api/hatch/oauth/callback'] });
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '3600');
    assert.equal((await res.json()).error, 'rate_limit_exceeded');
    assert.deepEqual(inserts, {});
    assert.deepEqual(warnings, [['oauth_register_rate_limited', { limit: 300, client_name: 'Muse' }]]);
  } finally {
    console.warn = previous;
  }
});

test('a request that names no redirect costs no count', async () => {
  assert.equal((await register({ client_name: 'x' })).status, 400);
  assert.deepEqual(limitChecks, []);
});
