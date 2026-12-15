// The Supabase fetch deadline. Run: npm run test:supabase-fetch-timeout
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { sessionOptions } from './session-options.ts';
import { mailEdgeFetch } from '../deploy/mail-edge.ts';
import { createClient } from '@supabase/supabase-js';

import { SUPABASE_FETCH_TIMEOUT_MS, createTimeoutFetch, supabaseFetch } from './fetch-timeout.ts';

/** A server that accepts connections and never answers, like the database on 2026-12-09. */
async function hungServer(): Promise<{ url: string; close: () => void }> {
  const server: Server = createServer(() => {});
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function okServer(): Promise<{ url: string; close: () => void }> {
  const server: Server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('[{"id":1}]');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}

test('the deadline is 20 s: about twice the slowest real call', () => {
  assert.equal(SUPABASE_FETCH_TIMEOUT_MS, 20_000);
});

test('a hung server is cut off at the deadline', async () => {
  const s = await hungServer();
  try {
    const started = Date.now();
    await assert.rejects(
      createTimeoutFetch(200)(`${s.url}/rest/v1/x`),
      (err: Error) => err.name === 'AbortError' && /timed out after 200 ms/.test(err.message),
    );
    const took = Date.now() - started;
    assert.ok(took >= 180 && took < 2_000, `took ${took} ms`);
  } finally {
    s.close();
  }
});

test('a fast answer passes through untouched', async () => {
  const s = await okServer();
  try {
    const res = await createTimeoutFetch(1_000)(`${s.url}/rest/v1/x`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), [{ id: 1 }]);
  } finally {
    s.close();
  }
});

test("the caller's own abort still wins when it fires first", async () => {
  const s = await hungServer();
  try {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    const started = Date.now();
    await assert.rejects(createTimeoutFetch(5_000)(`${s.url}/x`, { signal: controller.signal }), (err: Error) => err.name === 'AbortError');
    assert.ok(Date.now() - started < 2_000);
  } finally {
    s.close();
  }
});

test('a supabase-js client on a hung database returns an error instead of hanging', async () => {
  const s = await hungServer();
  try {
    const client = createClient(s.url, 'service-role-key', {
      global: { fetch: createTimeoutFetch(300) },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const started = Date.now();
    const { data, error } = await client.from('workspaces').select('id').limit(1);
    const took = Date.now() - started;
    assert.equal(data, null);
    assert.ok(error, 'expected an error');
    assert.match(error.message, /timed out after 300 ms/);
    // One attempt, no postgrest-js retries (they would add 1 + 2 + 4 s).
    assert.ok(took < 1_500, `took ${took} ms`);

    const auth = await client.auth.getUser('some-jwt');
    assert.ok(auth.error, 'auth calls get the deadline too');
    assert.ok(Date.now() - started < 3_000, `took ${Date.now() - started} ms in all`);
  } finally {
    s.close();
  }
});

test('a fast network failure is not dressed up as a timeout, so it is still retried', async () => {
  // Port 1 refuses at once on loopback.
  await assert.rejects(createTimeoutFetch(5_000)('http://127.0.0.1:1/x'), (err: Error) => err.name !== 'AbortError');
});

test('supabaseFetch is the deadline fetch', async () => {
  const s = await okServer();
  try {
    assert.equal((await supabaseFetch(`${s.url}/x`)).status, 200);
  } finally {
    s.close();
  }
});

test('every server-side Supabase client is built with supabaseFetch', () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  // client.ts is the browser client: a hung call there costs no function time.
  const expected: Record<string, number> = { 'service.ts': 1, 'server.ts': 1, 'middleware.ts': 2 };
  for (const [file, clients] of Object.entries(expected)) {
    const src = readFileSync(path.join(dir, file), 'utf8');
    const built = (src.match(/\b(createClient|createServerClient)<Database>\(/g) ?? []).length;
    const wired = (src.match(/global: \{ fetch: supabaseFetch \}/g) ?? []).length;
    assert.equal(built, clients, `${file}: expected ${clients} client(s), found ${built}`);
    assert.equal(wired, clients, `${file}: ${built} client(s) but ${wired} with global.fetch = supabaseFetch`);
  }
});

test('isolated server transport preserves the public cookie origin and calls only the private gateway', async t => {
  const previous = process.env;
  const origin = 'https://localhost:18443';
  process.env = { ...previous, EU_SELF_HOSTED: '1', APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: origin,
    NEXT_PUBLIC_SUPABASE_URL: origin };
  delete process.env.VERCEL;
  t.after(() => { process.env = previous; });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    calls.push(String(input));
    assert.equal(init.redirect, 'error');
    return new Response(null);
  });
  await supabaseFetch(origin + '/auth/v1/user');
  await supabaseFetch(origin + '/rest/v1/users?select=id');
  await assert.rejects(supabaseFetch('https://example.com/auth/v1/user'));
  await assert.rejects(supabaseFetch(origin + '/api/mcp'));
  assert.deepEqual(calls, ['http://gateway/auth/v1/user', 'http://gateway/rest/v1/users?select=id']);
});

test('direct staging separates session cookies and keeps SDK and mail calls on the private network', async t => {
  const previous = process.env;
  const origin = 'https://staging.mcpemails.com';
  process.env = { NODE_ENV: previous.NODE_ENV, EU_DIRECT_STAGING: '1', APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging',
    NEXT_PUBLIC_APP_URL: origin, NEXT_PUBLIC_SUPABASE_URL: origin, SUPABASE_URL: 'http://backend:8080' };
  t.after(() => { process.env = previous; });
  assert.deepEqual(sessionOptions(), { cookieOptions: { name: 'sb-eustaging-auth-token' } });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    calls.push(String(input));
    assert.equal(init.redirect, 'error');
    return new Response(null);
  });
  await supabaseFetch(origin + '/auth/v1/user');
  await supabaseFetch(origin + '/rest/v1/users?select=id');
  await mailEdgeFetch(origin + '/functions/v1/mcp-server/triage-preview', { method: 'POST' });
  for (const url of [origin + '/api/mcp', origin + '/rest/v1/../../api/mcp', 'https://other.invalid/auth/v1/user',
    'https://wwsstwvvkjfqmuuasecu.supabase.co/rest/v1/users']) await assert.rejects(supabaseFetch(url));
  process.env.SUPABASE_URL = 'https://other.invalid';
  await assert.rejects(supabaseFetch(origin + '/auth/v1/user'));
  assert.deepEqual(calls, ['http://backend:8080/auth/v1/user', 'http://backend:8080/rest/v1/users?select=id',
    'http://backend:8080/functions/v1/mcp-server/triage-preview']);
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://wwsstwvvkjfqmuuasecu.supabase.co';
  assert.deepEqual(sessionOptions(), {});
});
