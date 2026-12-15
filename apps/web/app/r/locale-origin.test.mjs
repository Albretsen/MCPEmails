import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server.js';
import proxy from '../../proxy.ts';

// Exercise real next-intl. An external rewrite re-enters the middleware at
// /en and its canonical redirect can send a browser back to the same URL.
for (const mode of ['direct', 'private', 'production']) {
  test(`anonymous locale rewrites stay local and canonical redirects stay public (${mode})`, async t => {
    const original = process.env;
    t.after(() => { process.env = original; });
    const production = mode === 'production';
    const host = production ? 'mcpemails.com' : mode === 'direct' ? 'staging.mcpemails.com' : 'eu-staging.mcpemails.com';
    const site = 'https://' + host;
    const listener = production ? site : 'https://localhost:3000';
    process.env = {
      NODE_ENV: 'production', APP_ENV: production ? 'production' : 'staging',
      NEXT_PUBLIC_APP_ENV: production ? 'production' : 'staging',
      NEXT_PUBLIC_APP_URL: site, NEXT_PUBLIC_SUPABASE_URL: site,
      SUPABASE_URL: 'http://backend:8080',
      EU_SELF_HOSTED: mode === 'private' ? '1' : '0',
      EU_DIRECT_STAGING: mode === 'direct' ? '1' : '0',
    };
    const get = path => proxy(new NextRequest(listener + path, { headers: {
      host, 'x-forwarded-host': host, 'x-forwarded-proto': 'https', 'x-forwarded-port': '443',
    } }));
    for (const path of ['/', '/pricing?from=home']) {
      const response = await get(path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('location'), null);
      const localized = path === '/' ? '/en' : '/en' + path;
      assert.equal(response.headers.get('x-middleware-rewrite'), listener + localized);
      const canonical = await get(localized);
      assert.equal(canonical.status, 308);
      assert.equal(canonical.headers.get('location'), site + path);
    }
  });
}
