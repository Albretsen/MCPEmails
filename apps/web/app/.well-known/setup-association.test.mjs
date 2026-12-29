import assert from 'node:assert/strict';
import test from 'node:test';
import { GET as apple } from './apple-app-site-association/route.ts';
import { GET as android } from './assetlinks.json/route.ts';

const origin = 'https://mcp-emails-web-staging.vercel.app';
const endpoints = [
  [apple, '/.well-known/apple-app-site-association'],
  [android, '/.well-known/assetlinks.json'],
];
const paths = [
  'inbox', 'assistant', 'assistant/claude', 'assistant/chatgpt', 'assistant/muse',
].map(step => ({ '/': '/continue-setup/' + step }));

function staging(t) {
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = {
    APP_ENV: 'staging',
    NEXT_PUBLIC_APP_ENV: 'staging',
    NEXT_PUBLIC_SUPABASE_URL: 'https://wwsstwvvkjfqmuuasecu.supabase.co',
    NEXT_PUBLIC_APP_URL: 'https://staging.mcpemails.com',
    VERCEL_REGION: 'arn1',
    APPLE_TEAM_ID: 'TESTTEAM01',
    MOBILE_CERT_SHA256: 'ab23'.repeat(16),
  };
}

test('both verification requests bypass locale, authentication and session handling', async () => {
  const { config } = await import('../../proxy.ts');
  const matches = new RegExp('^' + config.matcher[0] + '$');
  for (const [, path] of endpoints) assert.equal(matches.test(path), false);
});

test('staging associates only the five setup paths with its separately signed apps', async t => {
  staging(t);
  for (const [get, path] of endpoints) {
    const result = get(new Request(origin + path, { headers: { host: new URL(origin).host } }));
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('content-type'), 'application/json');
    assert.equal(result.headers.get('location'), null);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.headers.get('set-cookie'), null);
    const body = await result.json();
    if (get === apple) {
      assert.deepEqual(body, {
        applinks: { details: [{ appIDs: ['TESTTEAM01.com.mcpemails.staging'], components: paths }] },
      });
    } else {
      const relation = 'delegate_permission/common.handle_all_urls';
      assert.deepEqual(body, [{
        relation: [relation],
        target: {
          namespace: 'android_app',
          package_name: 'com.mcpemails.mobile.dev',
          sha256_cert_fingerprints: [Array(16).fill('AB:23').join(':')],
        },
        relation_extensions: {
          [relation]: { dynamic_app_link_components: [...paths, { '/': '*', exclude: true }] },
        },
      }]);
    }
  }
});

function denied(response) {
  assert.equal(response.status, 404);
  assert.equal(response.body, null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
}

test('no associations on other origins, production, unverified staging or self-host', t => {
  staging(t);
  const managed = process.env;
  for (const [get, path] of endpoints) {
    process.env = managed;
    for (const other of ['https://mcpemails.com', 'https://staging.mcpemails.com',
      'http://mcp-emails-web-staging.vercel.app', origin + '.example.test']) {
      denied(get(new Request(other + path, { headers: { 'x-forwarded-host': new URL(origin).host } })));
    }
    denied(get(new Request(origin + path, { headers: { host: 'mcpemails.com' } })));
    for (const override of [
      { APP_ENV: 'production' }, { NEXT_PUBLIC_APP_ENV: '' }, { NEXT_PUBLIC_SUPABASE_URL: '' },
      { NEXT_PUBLIC_APP_URL: 'https://mcpemails.com' }, { VERCEL_REGION: '' },
      { EU_SELF_HOSTED: '1' }, { EU_DIRECT_STAGING: '1' },
    ]) {
      process.env = { ...managed, ...override };
      denied(get(new Request(origin + path)));
    }
  }
});

test('missing or malformed public signer identifiers fail closed independently', t => {
  staging(t);
  const managed = process.env;
  for (const [get, path] of endpoints) {
    const key = get === apple ? 'APPLE_TEAM_ID' : 'MOBILE_CERT_SHA256';
    for (const value of [undefined, '', managed[key].slice(1), managed[key] + '0',
      managed[key] + '\n', 'x'.repeat(managed[key].length)]) {
      process.env = { ...managed, [key]: value };
      denied(get(new Request(origin + path)));
      const [other, otherPath] = endpoints.find(([handler]) => handler !== get);
      assert.equal(other(new Request(origin + otherPath)).status, 200);
    }
  }
});
