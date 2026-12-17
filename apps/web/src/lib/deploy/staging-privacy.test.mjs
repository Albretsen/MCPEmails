import assert from 'node:assert/strict';
import test from 'node:test';
import { LOCALES, stagingLookupNotice } from '../tools/email-settings-lookup.mjs';
import { buildContentSecurityPolicy } from '../csp.ts';
import { autodiscoverMailSettings } from '../email-providers/autodiscover.ts';
import { logAutofillLookup } from '../email-providers/autofill-log.ts';

const project = 'wwsstwvvkjfqmuuasecu.supabase.co';
function environment(t, values) {
  const before = process.env;
  process.env = { NODE_ENV: 'production', ...values };
  t.after(() => { process.env = before; });
}

test('either staging flag limits private page connections to the staging project', async t => {
  environment(t, { NEXT_PUBLIC_SUPABASE_URL: 'https://' + project + '/' });
  for (const flag of ['APP_ENV', 'NEXT_PUBLIC_APP_ENV']) {
    process.env[flag] = 'staging';
    for (const path of ['/dashboard/inboxes', '/login', '/auth/gmail/callback', '/authorize', '/approvals/preview', '/upload/token']) {
      const csp = await buildContentSecurityPolicy('proof', path);
      assert.match(csp, /script-src 'self' 'nonce-proof' 'sha256-[^']+';/);
      assert.ok(csp.includes("connect-src 'self' https://" + project + ' wss://' + project + ';'));
      assert.ok(csp.includes("img-src 'self' data: blob: https://" + project + ';'));
      assert.match(csp, /font-src 'self'; frame-src 'none';/);
      assert.deepEqual(csp.match(/(?:https|wss):[^ ;]+/g), ['https://' + project, 'https://' + project, 'wss://' + project]);
    }
    for (const locale of LOCALES) {
      assert.ok(stagingLookupNotice(locale));
      const lookup = await buildContentSecurityPolicy('proof', '/' + locale + '/tools/email-settings-lookup');
      assert.doesNotMatch(lookup, /cloudflare-dns|thunderbird/);
    }
    delete process.env[flag];
  }
});

test('isolated and unrecognized staging backends get no cross-origin CSP permissions', async t => {
  environment(t, { APP_ENV: 'staging' });
  for (const url of ['https://unapproved.supabase.co', 'https://' + project + '.example.org', 'https://eu-staging.mcpemails.com']) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    assert.doesNotMatch(await buildContentSecurityPolicy('proof', '/dashboard'), /https:|wss:/);
  }
  process.env.EU_SELF_HOSTED = '1';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://' + project;
  assert.doesNotMatch(await buildContentSecurityPolicy('proof', '/tools/email-settings-lookup'), /https:|wss:/);
});

test('production keeps the existing script, payment, profile and realtime origins', async t => {
  environment(t, { APP_ENV: 'production' });
  assert.equal(stagingLookupNotice('en'), null);
  const lookup = await buildContentSecurityPolicy('proof', '/tools/email-settings-lookup');
  assert.match(lookup, /https:\/\/cloudflare-dns.com https:\/\/autoconfig.thunderbird.net/);
  const csp = await buildContentSecurityPolicy('proof', '/dashboard');
  for (const origin of ['https://js.stripe.com', 'https://api.stripe.com', 'https://va.vercel-scripts.com',
    'https://eu.i.posthog.com', 'https://avatars.githubusercontent.com', 'https://lh3.googleusercontent.com',
    'https://fonts.gstatic.com', 'wss://*.supabase.co']) assert.ok(csp.includes(origin));
});

test('staging keeps MX discovery without disclosing typed domains or storing lookup history', async t => {
  environment(t, { APP_ENV: 'staging' });
  const disclosed = [];
  const deps = {
    resolveSrv: async () => [],
    resolveMx: async () => [{ priority: 10, exchange: 'mx.unknown-provider.org' }],
    fetchIspdb: async url => { disclosed.push(url); return null; },
  };
  const domain = 'unlisted-example.net';
  assert.equal(await autodiscoverMailSettings(domain, deps), null);
  const gmail = await autodiscoverMailSettings(domain, {
    ...deps, resolveMx: async () => [{ priority: 10, exchange: 'aspmx.l.google.com' }],
  });
  assert.equal(gmail?.imapHost, 'imap.gmail.com');
  await logAutofillLookup(() => { disclosed.push('insert'); }, 'user', { surface: 'onboarding', domain });
  assert.deepEqual(disclosed, []);
  process.env.APP_ENV = 'production';
  await autodiscoverMailSettings(domain, deps);
  assert.deepEqual(disclosed, ['https://autoconfig.thunderbird.net/v1.1/' + domain,
    'https://autoconfig.thunderbird.net/v1.1/unknown-provider.org']);
});

test('stale staging beacons are discarded before request or session inspection', async t => {
  environment(t, { APP_ENV: 'staging' });
  t.mock.module('next/server', { namedExports: { NextRequest: Request, NextResponse: Response } });
  t.mock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => assert.fail('database access') } });
  const { POST } = await import('../../../app/api/analytics/client-event/route.ts');
  let reads = 0;
  const request = { text: async () => { reads++; return ''; } };
  assert.equal((await POST(request)).status, 204);
  assert.equal(reads, 0);
  process.env.APP_ENV = 'production';
  assert.equal((await POST(request)).status, 204);
  assert.equal(reads, 1);
});

test('staging never publishes the optional site feed, even with a configured key', async t => {
  environment(t, { APP_ENV: 'staging', DISPATCH_SECRET: 'probe', ALBRETSEN_FEED_KEY: 'configured' });
  t.mock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => assert.fail('database access') } });
  const { POST } = await import('../../../app/api/internal/site-feed/dispatch/route.ts');
  for (const job of ['figure', 'events']) {
    const url = 'https://staging.mcpemails.com/api/internal/site-feed/dispatch?job=' + job;
    assert.equal((await POST(new Request(url))).status, 403);
    const result = await POST(new Request(url, { headers: { 'X-Dispatch-Secret': 'probe' } }));
    assert.deepEqual(await result.json(), { job, skipped: 'staging' });
  }
});

test('the German browser project uses its own HTTPS and WebSocket origin only', async t => {
  const origin = 'https://staging.mcpemails.com';
  environment(t, { APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', EU_DIRECT_STAGING: '1',
    NEXT_PUBLIC_SUPABASE_URL: origin, NEXT_PUBLIC_APP_URL: origin });
  const csp = await buildContentSecurityPolicy('proof', '/dashboard');
  assert.match(csp, /connect-src 'self' wss:\/\/staging\.mcpemails\.com;/);
  assert.doesNotMatch(csp, /supabase\.co|https:\/\//);
});

test('managed staging enables external domain lookup only on the public lookup page', async t => {
  environment(t, { APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging',
    NEXT_PUBLIC_APP_URL: 'https://staging.mcpemails.com', NEXT_PUBLIC_SUPABASE_URL: 'https://' + project });
  assert.equal(stagingLookupNotice('en'), null);
  assert.match(await buildContentSecurityPolicy('proof', '/tools/email-settings-lookup'), /cloudflare-dns.*thunderbird/);
  assert.doesNotMatch(await buildContentSecurityPolicy('proof', '/dashboard'), /cloudflare-dns|thunderbird/);
});
