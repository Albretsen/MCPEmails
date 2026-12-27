// ---------------------------------------------------------------------------
// GET /api/mcp/server-card and GET /.well-known/ai-catalog.json.
//
// The routes, their headers and conditional requests, the card against the
// Server Card schema's limits and server.json, and that nothing in front of the
// card swallows it (proxy matcher, the /api/mcp rewrite, the /api catch-all).
//
// Run: npm run test:server-card
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test, { mock } from 'node:test';
import { createRequire } from 'node:module';

import * as card from '../../../app/api/mcp/server-card/route.ts';
import * as catalog from '../../../app/.well-known/ai-catalog.json/route.ts';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown>; defaultExport?: unknown }) => void;
};
nodeMock.module('next-intl/middleware', { defaultExport: () => () => new Response(null) });
nodeMock.module('@/lib/supabase/middleware', {
  namedExports: { updateSession: async () => new Response(null), signedInDashboardRedirect: async () => null },
});
const { config } = await import('../../../proxy.ts');

const root = (file: string) => new URL(`../../../../../${file}`, import.meta.url);
const serverJson = JSON.parse(readFileSync(root('server.json'), 'utf8'));
const STAGING = 'https://staging.example.test';
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

async function withEnv<T>(values: Record<string, string | undefined>, run: () => Promise<T>): Promise<T> {
  const previous = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]));
  const apply = (next: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(next)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  apply(values);
  try {
    return await run();
  } finally {
    apply(previous);
  }
}

const unset = { NEXT_PUBLIC_APP_URL: undefined, MCP_CARD_MODERN: undefined };
const get = (route: typeof card, headers: Record<string, string> = {}) =>
  route.GET(new Request('https://mcpemails.com/x', { headers }));

test('the card is built from server.json', async () => {
  await withEnv(unset, async () => {
    assert.deepEqual(await get(card).json(), {
      $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: serverJson.name,
      title: serverJson.title,
      version: serverJson.version,
      description: serverJson.description,
      websiteUrl: serverJson.websiteUrl,
      repository: serverJson.repository,
      icons: serverJson.icons,
      remotes: [{ type: 'streamable-http', url: 'https://mcpemails.com/api/mcp', supportedProtocolVersions: LEGACY }],
    });
  });
  // The schema's limits, which a server.json edit could break.
  assert.match(serverJson.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  assert.ok(serverJson.description.length >= 1 && serverJson.description.length <= 100);
  assert.ok(serverJson.title.length <= 100);
});

test('URLs follow the deployment, and the catalog points at that deployment\'s card', async () => {
  await withEnv({ ...unset, NEXT_PUBLIC_APP_URL: STAGING }, async () => {
    const body = await get(card).text();
    const parsed = JSON.parse(body);
    assert.equal(parsed.remotes[0].url, `${STAGING}/api/mcp`);
    assert.equal(parsed.websiteUrl, STAGING);
    for (const icon of parsed.icons) assert.ok(icon.src.startsWith(`${STAGING}/connector-icon-`));
    assert.doesNotMatch(body, /https:\/\/mcpemails\.com/);
    assert.deepEqual(await get(catalog).json(), {
      specVersion: '1.0',
      entries: [{
        identifier: 'urn:air:mcpemails.com:mcp:emails',
        type: 'application/mcp-server-card+json',
        url: `${STAGING}/api/mcp/server-card`,
      }],
    });
  });
});

test('2026-07-28 is listed only with MCP_CARD_MODERN=1', async () => {
  for (const [flag, expected] of [
    [undefined, LEGACY], ['0', LEGACY], ['true', LEGACY], ['1', ['2026-07-28', ...LEGACY]],
  ] as const) {
    await withEnv({ ...unset, MCP_CARD_MODERN: flag }, async () => {
      const parsed = (await get(card).json()) as { remotes: Array<{ supportedProtocolVersions: string[] }> };
      assert.deepEqual(parsed.remotes[0].supportedProtocolVersions, [...expected], String(flag));
    });
  }
});

for (const [name, route, mediaType] of [
  ['server-card', card, 'application/mcp-server-card+json'],
  ['ai-catalog', catalog, 'application/ai-catalog+json'],
] as const) {
  test(`${name}: media type, CORS, caching and ETag`, async () => {
    const res = get(route);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), mediaType);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('access-control-expose-headers'), 'ETag');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=3600');
    assert.match(res.headers.get('etag') ?? '', /^"[A-Za-z0-9_-]+"$/);
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(get(route).headers.get('etag'), res.headers.get('etag'));
  });

  test(`${name}: If-None-Match answers 304 with no body, and only for the current tag`, async () => {
    const etag = get(route).headers.get('etag')!;
    for (const value of [etag, `W/${etag}`, `"old", ${etag}`, '*']) {
      const res = get(route, { 'if-none-match': value });
      assert.equal(res.status, 304, value);
      assert.equal(res.headers.get('etag'), etag);
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      assert.equal(await res.text(), '');
    }
    assert.equal(get(route, { 'if-none-match': '"old"' }).status, 200);
  });

  test(`${name}: preflight`, async () => {
    const res = route.OPTIONS();
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('access-control-allow-methods'), 'GET, OPTIONS');
    assert.equal(res.headers.get('access-control-allow-headers'), 'Content-Type, If-None-Match');
  });
}

test('the ETag changes when the document changes', async () => {
  const tag = (appUrl: string) => withEnv({ ...unset, NEXT_PUBLIC_APP_URL: appUrl }, async () => get(card).headers.get('etag'));
  assert.notEqual(await tag(STAGING), await tag('https://mcpemails.com'));
});

test('public MCP discovery routes skip session handling and the MCP rewrite', async () => {
  // proxy.ts: no session refresh, no visitor cookie.
  const matcher = new RegExp(`^${config.matcher[0]}$`);
  for (const path of ['/api/mcp', '/api/mcp/server-card', '/api/mcp/server-card/', '/.well-known/ai-catalog.json']) {
    assert.equal(matcher.test(path), false, path);
  }
  for (const name of ['oauth-protected-resource', 'oauth-authorization-server']) {
    const path = '/api/mcp/.well-known/' + name;
    assert.equal(matcher.test(path), false);
    assert.equal(matcher.test(path + '/'), false);
    assert.equal(matcher.test(path + '/other'), true);
  }
  assert.equal(matcher.test('/api/oauth/authorize'), true);
  assert.equal(matcher.test('/api/mcp/server-cards'), true);
  // next.config.js: the rewrite to the MCP server is the exact path only.
  const previousCI = process.env.CI;
  try {
    process.env.CI = '1';
    const nextConfig = createRequire(import.meta.url)('../../../next.config.js');
    const { beforeFiles } = await nextConfig.rewrites();
    assert.deepEqual(beforeFiles.map((rule: { source: string }) => rule.source), ['/api/mcp']);
    assert.match(beforeFiles[0].destination, /^https:\/\//);
  } finally {
    if (previousCI === undefined) delete process.env.CI;
    else process.env.CI = previousCI;
  }
  // A static route beats app/api/[[...unmatched]].
  assert.ok(existsSync(new URL('../../../app/api/mcp/server-card/route.ts', import.meta.url)));
});

test('a server.json change alone rebuilds the web app', () => {
  const script = readFileSync(new URL('../../../scripts/vercel-ignore.sh', import.meta.url), 'utf8');
  assert.match(script, /git diff --quiet .*\.\.\/\.\.\/server\.json/);
});
