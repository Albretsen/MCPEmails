// Cloud storage connect config (MCPE-33) and the dashboard card's copy.
// Run: npm run test:cloud-storage
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOUD_STATE_PREFIX,
  cloudAuthorizeUrl,
  cloudOAuthClient,
  cloudProviderFromSlug,
  cloudRedirectUri,
  cloudSettingsUrl,
  isCloudStorageState,
  microsoftTenant,
} from './config.ts';
import {
  CLOUD_STORAGE_COPY,
  CLOUD_STORAGE_LOCALES,
  cloudReturnStatus,
  cloudStorageCopy,
} from '../../../components/dashboard/cloud-storage-copy.mjs';

test('a mailbox state never looks like a cloud storage state', () => {
  // Mailbox flows use randomBytes(32).toString('base64url'): no '.' anywhere.
  for (let i = 0; i < 200; i++) {
    const mailbox = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    assert.equal(isCloudStorageState(mailbox), false);
  }
  assert.equal(isCloudStorageState(`${CLOUD_STATE_PREFIX}abc`), true);
  assert.equal(isCloudStorageState('ac.abc'), false);
  assert.equal(isCloudStorageState(null), false);
});

test('Google asks for drive.file only (plus openid email), offline, with forced consent', () => {
  const url = new URL(cloudAuthorizeUrl('google_drive', { clientId: 'cid', redirectUri: 'https://x.test/auth/gmail/callback', state: 'cs.s' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('scope'), 'openid email https://www.googleapis.com/auth/drive.file');
  assert.doesNotMatch(url.searchParams.get('scope') ?? '', /gmail|drive(?!\.file)\b|drive\.readonly/);
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.match(url.searchParams.get('prompt') ?? '', /consent/);
  assert.equal(url.searchParams.get('state'), 'cs.s');
});

test('Microsoft asks for Files.ReadWrite, User.Read and offline_access, never mail', () => {
  const url = new URL(cloudAuthorizeUrl('onedrive', { clientId: 'cid', redirectUri: 'https://x.test/auth/outlook/callback', state: 'cs.s' }));
  assert.equal(url.searchParams.get('scope'), 'Files.ReadWrite User.Read offline_access');
  assert.doesNotMatch(url.searchParams.get('scope') ?? '', /Mail/);
  assert.equal(url.searchParams.get('prompt'), 'select_account');
});

test('OneDrive uses the common authority, never the mailbox tenant', () => {
  const saved = { cs: process.env.CLOUD_STORAGE_MICROSOFT_TENANT, outlook: process.env.OUTLOOK_TENANT_ID };
  try {
    delete process.env.CLOUD_STORAGE_MICROSOFT_TENANT;
    process.env.OUTLOOK_TENANT_ID = '11111111-2222-3333-4444-555555555555';
    assert.equal(microsoftTenant(), 'common');
    const url = new URL(cloudAuthorizeUrl('onedrive', { clientId: 'cid', redirectUri: 'https://x.test/auth/outlook/callback', state: 'cs.s' }));
    assert.equal(url.pathname, '/common/oauth2/v2.0/authorize');
    assert.equal(microsoftTenant('organizations'), 'organizations');
  } finally {
    if (saved.cs === undefined) delete process.env.CLOUD_STORAGE_MICROSOFT_TENANT;
    else process.env.CLOUD_STORAGE_MICROSOFT_TENANT = saved.cs;
    if (saved.outlook === undefined) delete process.env.OUTLOOK_TENANT_ID;
    else process.env.OUTLOOK_TENANT_ID = saved.outlook;
  }
});

test('redirects reuse the registered mail callback URIs', () => {
  assert.equal(cloudRedirectUri('google_drive', 'https://s.test'), 'https://s.test/auth/gmail/callback');
  assert.equal(cloudRedirectUri('onedrive', 'https://s.test'), 'https://s.test/auth/outlook/callback');
  assert.equal(
    cloudSettingsUrl('https://s.test', { connected: 'onedrive' }),
    'https://s.test/dashboard/settings?cloud_connected=onedrive#cloud-storage',
  );
});

test('a dedicated client wins over the mail client; none configured is null', () => {
  const env = { GMAIL_CLIENT_ID: 'g', GMAIL_CLIENT_SECRET: 'gs', OUTLOOK_CLIENT_ID: 'o', OUTLOOK_CLIENT_SECRET: 'os' };
  assert.deepEqual(cloudOAuthClient('google_drive', env), { clientId: 'g', clientSecret: 'gs' });
  assert.deepEqual(
    cloudOAuthClient('google_drive', { ...env, CLOUD_STORAGE_GOOGLE_CLIENT_ID: 'd', CLOUD_STORAGE_GOOGLE_CLIENT_SECRET: 'ds' }),
    { clientId: 'd', clientSecret: 'ds' },
  );
  assert.deepEqual(cloudOAuthClient('onedrive', env), { clientId: 'o', clientSecret: 'os' });
  assert.equal(cloudOAuthClient('onedrive', {}), null);
});

test('provider slugs', () => {
  assert.equal(cloudProviderFromSlug('google-drive'), 'google_drive');
  assert.equal(cloudProviderFromSlug('google_drive'), 'google_drive');
  assert.equal(cloudProviderFromSlug('onedrive'), 'onedrive');
  assert.equal(cloudProviderFromSlug('dropbox'), null);
  assert.equal(cloudProviderFromSlug('constructor'), null);
});

test('every locale carries exactly the English keys, without em dashes or angle brackets', () => {
  const keys = Object.keys(CLOUD_STORAGE_COPY.en).sort();
  assert.deepEqual(Object.keys(CLOUD_STORAGE_COPY).sort(), [...CLOUD_STORAGE_LOCALES].sort());
  for (const locale of CLOUD_STORAGE_LOCALES) {
    const copy = CLOUD_STORAGE_COPY[locale as keyof typeof CLOUD_STORAGE_COPY] as Record<string, string>;
    assert.deepEqual(Object.keys(copy).sort(), keys, locale);
    for (const [key, value] of Object.entries(copy)) {
      assert.ok(value.trim(), `${locale}.${key}`);
      assert.doesNotMatch(value, /—|[<>]|[‘’“”]/, `${locale}.${key}`);
      for (const ph of (CLOUD_STORAGE_COPY.en as Record<string, string>)[key].match(/\{[a-z]+\}/g) ?? []) {
        assert.ok(value.includes(ph), `${locale}.${key} keeps ${ph}`);
      }
    }
  }
  assert.equal(cloudStorageCopy('nb-NO'), CLOUD_STORAGE_COPY.nb);
  assert.equal(cloudStorageCopy('ja'), CLOUD_STORAGE_COPY.en);
});

test('the return from the connect flow is read from the settings URL', () => {
  assert.deepEqual(cloudReturnStatus('?cloud_connected=google_drive'), { kind: 'connected', provider: 'google_drive' });
  assert.deepEqual(cloudReturnStatus('?cloud_error=cancelled'), { kind: 'error', key: 'errorCancelled' });
  assert.deepEqual(cloudReturnStatus('?cloud_error=scope_missing'), { kind: 'error', key: 'errorScope' });
  assert.deepEqual(cloudReturnStatus('?cloud_error=whatever'), { kind: 'error', key: 'errorGeneric' });
  assert.equal(cloudReturnStatus('?cloud_connected=dropbox'), null);
  assert.equal(cloudReturnStatus('?cloud_connected=constructor'), null);
  assert.equal(
    cloudSettingsUrl('https://s.test', { error: 'scope_missing', setup: 'google_drive' }),
    'https://s.test/dashboard/settings?cloud_setup=google_drive&cloud_error=scope_missing#cloud-storage',
  );
  assert.equal(cloudReturnStatus(''), null);
});

import { claimCallback, rememberSuccess } from './callback-state.ts';

test('concurrent cloud returns redeem once and only the exact successful callback can resume', async () => {
  const prior = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = 'a'.repeat(64);
  try {
    const attempt = { provider: 'onedrive', state: 'cs.' + 'x'.repeat(43),
      workspace_id: 'space', user_id: 'user', redirect_uri: 'https://example.test/auth/outlook/callback' };
    const expires_at = new Date(Date.now() + 600_000).toISOString();
    const rows: Record<string, string>[] = [{ ...attempt, expires_at }];
    const db = { from() {
      let remove = false;
      let fields: Record<string, string> = {};
      let after = '';
      return {
        delete() { remove = true; return this; },
        select() { return this; },
        insert(row: Record<string, string>) { rows.push(row); },
        match(input: Record<string, string>) { fields = input; return this; },
        gt(_key: string, date: string) { after = date; return this; },
        maybeSingle() {
          const row = rows.find(r => r.expires_at > after && Object.entries(fields).every(([k,v]) => r[k] === v));
          if (row && remove) rows.splice(rows.indexOf(row), 1);
          return { data: row ?? null };
        },
      };
    } } as unknown as Parameters<typeof claimCallback>[0];
    const [first, second] = await Promise.all([1,2].map(async () => {
      const result = await claimCallback(db, attempt, 'secret-code');
      if (result?.expires) await rememberSuccess(db, attempt, 'secret-code', result.expires);
      return result;
    }));
    assert.deepEqual(first, { expires: expires_at });
    assert.deepEqual(second, { replay: true });
    assert.equal(rows.length, 1);
    assert.ok(!rows[0].state.includes('secret-code') && !rows[0].state.startsWith('cs.'));
    assert.ok(Date.parse(rows[0].expires_at) <= Date.now() + 120_000);
    assert.equal(await claimCallback(db, attempt, null), null);
    assert.equal(await claimCallback(db, { ...attempt, state: rows[0].state }, 'secret-code'), null);
    await Promise.all([{ user_id: 'other' }, { workspace_id: 'other' }, { provider: 'google_drive' },
      { redirect_uri: 'https://elsewhere.invalid' }, {}].map(async diff => {
      assert.equal(await claimCallback(db, { ...attempt, ...diff }, Object.keys(diff).length ? 'secret-code' : 'different'), null);
    }));
    rows[0].expires_at = new Date(0).toISOString();
    assert.equal(await claimCallback(db, attempt, 'secret-code'), null);
  } finally {
    if (prior === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = prior;
  }
});
