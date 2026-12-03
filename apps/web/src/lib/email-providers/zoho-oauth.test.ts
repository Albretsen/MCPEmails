import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.ENCRYPTION_KEY ??= 'a'.repeat(64);

const {
  ZOHO_SCOPES,
  ZOHO_DATA_CENTERS,
  classifyZohoAuthError,
  isPersonalZohoAddress,
  selectZohoMailbox,
  zohoAuthorizeUrl,
  zohoDataCenterByLocation,
  zohoDataCenterForImapHost,
  zohoDefaultDataCenter,
  zohoStartDataCenter,
  zohoDataCenterFromCallback,
  zohoHostsFor,
  zohoOAuthConfigured,
} = await import('./zoho-oauth.ts');
const { exchangeZohoCode, fetchZohoMailbox, freshZohoAccessToken, ZohoAuthError } = await import('./zoho.ts');
const { encryptToken, decryptToken } = await import('@/lib/crypto');

// ─── Data center selection ────────────────────────────────────────────────────

test('the accounts-server on the callback picks the data center', () => {
  assert.equal(zohoDataCenterFromCallback('https://accounts.zoho.eu', 'eu')?.location, 'eu');
  assert.equal(zohoDataCenterFromCallback('https://accounts.zoho.in', null)?.mailApi, 'https://mail.zoho.in');
  assert.equal(zohoDataCenterFromCallback('https://accounts.zoho.com.au/', null)?.location, 'au');
  assert.equal(zohoDataCenterFromCallback('https://accounts.zohocloud.ca', null)?.imapHost, 'imap.zohocloud.ca');
  assert.equal(zohoDataCenterFromCallback('https://ACCOUNTS.ZOHO.JP', null)?.location, 'jp');
});

test('a forged accounts-server is refused, never dialled', () => {
  for (const forged of [
    'https://accounts.zoho.eu.evil.example',
    'https://evil.example/?https://accounts.zoho.com',
    'http://accounts.zoho.com',
    'https://accounts.zoho.com:8443',
    'https://user@accounts.zoho.com',
    'https://accounts.zoho.com/oauth',
    'javascript:alert(1)',
    'not a url',
  ]) {
    assert.equal(zohoDataCenterFromCallback(forged, 'us'), null, forged);
  }
});

test('without accounts-server, location is the fallback, and nothing at all means the US data center', () => {
  assert.equal(zohoDataCenterFromCallback(null, 'EU')?.accounts, 'https://accounts.zoho.eu');
  assert.equal(zohoDataCenterFromCallback(null, 'xx'), null);
  assert.equal(zohoDataCenterFromCallback(null, null)?.accounts, 'https://accounts.zoho.com');
});

test('every data center round-trips through its IMAP hosts', () => {
  assert.equal(ZOHO_DATA_CENTERS.length, 8);
  for (const dc of ZOHO_DATA_CENTERS) {
    assert.equal(zohoDataCenterForImapHost(dc.imapHost), dc);
    assert.equal(zohoDataCenterForImapHost(dc.imapProHost), dc);
  }
  assert.equal(zohoDataCenterForImapHost('imap.example.com'), null);
});

test('personal addresses get imap.zoho, custom domains get imappro', () => {
  const eu = ZOHO_DATA_CENTERS.find((d) => d.location === 'eu')!;
  assert.ok(isPersonalZohoAddress('someone@zohomail.eu'));
  assert.ok(isPersonalZohoAddress('someone@zoho.com'));
  assert.ok(!isPersonalZohoAddress('someone@example.com'));
  assert.deepEqual(zohoHostsFor(eu, 'someone@zohomail.eu'), { imapHost: 'imap.zoho.eu', smtpHost: 'smtp.zoho.eu' });
  assert.deepEqual(zohoHostsFor(eu, 'me@example.com'), { imapHost: 'imappro.zoho.eu', smtpHost: 'smtppro.zoho.eu' });
});

// ─── Authorization request ────────────────────────────────────────────────────

test('the authorize URL asks for offline access, forced consent and the IMAP + send + account scopes', () => {
  const url = new URL(zohoAuthorizeUrl({ clientId: 'cid', redirectUri: 'https://mcpemails.com/auth/zoho/callback', state: 's1' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.zoho.com/oauth/v2/auth');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('prompt'), 'consent');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('state'), 's1');
  assert.equal(url.searchParams.get('scope'), 'ZOHOMAIL.PROTOCOL.IMAP,ZohoMail.messages.CREATE,ZohoMail.accounts.READ,ZohoMail.messages.READ,ZohoMail.folders.READ');
  assert.deepEqual([...ZOHO_SCOPES].length, 5);
});

test('the authorize URL starts at the chosen data center accounts server', () => {
  const eu = zohoDataCenterByLocation('eu')!;
  const url = new URL(zohoAuthorizeUrl({ clientId: 'cid', redirectUri: 'https://mcpemails.com/auth/zoho/callback', state: 's1', dataCenter: eu }));
  assert.equal(url.origin + url.pathname, 'https://accounts.zoho.eu/oauth/v2/auth');
  assert.equal(url.searchParams.get('client_id'), 'cid');
  const ca = new URL(zohoAuthorizeUrl({ clientId: 'cid', redirectUri: 'r', state: 's', dataCenter: zohoDataCenterByLocation('ca')! }));
  assert.equal(ca.origin, 'https://accounts.zohocloud.ca');
  for (const dc of ZOHO_DATA_CENTERS) {
    assert.equal(new URL(zohoAuthorizeUrl({ clientId: 'c', redirectUri: 'r', state: 's', dataCenter: dc })).origin, dc.accounts);
  }
});

test('the default data center follows the country: Europe to eu, IN/AU/NZ/JP/CA/SA to their own, else us', () => {
  for (const c of ['NO', 'DE', 'FR', 'SE', 'IS', 'CH', 'GB', 'ie']) assert.equal(zohoDefaultDataCenter(c).location, 'eu', c);
  assert.equal(zohoDefaultDataCenter('IN').location, 'in');
  assert.equal(zohoDefaultDataCenter('AU').location, 'au');
  assert.equal(zohoDefaultDataCenter('NZ').location, 'au');
  assert.equal(zohoDefaultDataCenter('JP').location, 'jp');
  assert.equal(zohoDefaultDataCenter('CA').location, 'ca');
  assert.equal(zohoDefaultDataCenter('SA').location, 'sa');
  assert.equal(zohoDefaultDataCenter('US').location, 'us');
  assert.equal(zohoDefaultDataCenter('BR').location, 'us');
  assert.equal(zohoDefaultDataCenter(null).location, 'us');
  assert.equal(zohoDefaultDataCenter('').location, 'us');
});

test('a picked dc wins when it is on the allow-list; anything else falls back to the country default', () => {
  assert.equal(zohoStartDataCenter('uk', 'US').location, 'uk');
  assert.equal(zohoStartDataCenter('EU', null).location, 'eu');
  assert.equal(zohoStartDataCenter('jp', 'NO').location, 'jp');
  assert.equal(zohoStartDataCenter(null, 'NO').location, 'eu');
  assert.equal(zohoStartDataCenter('', 'IN').location, 'in');
  for (const forged of ['evil.example', 'https://accounts.zoho.eu', 'eu.evil', 'xx', '../eu']) {
    assert.equal(zohoStartDataCenter(forged, 'US').location, 'us', forged);
  }
});

test('the button is hidden until both credentials are set', () => {
  assert.equal(zohoOAuthConfigured({}), false);
  assert.equal(zohoOAuthConfigured({ ZOHO_CLIENT_ID: 'x' }), false);
  assert.equal(zohoOAuthConfigured({ ZOHO_CLIENT_ID: 'x', ZOHO_CLIENT_SECRET: '  ' }), false);
  assert.equal(zohoOAuthConfigured({ ZOHO_CLIENT_ID: 'x', ZOHO_CLIENT_SECRET: 'y' }), true);
});

test('access_denied is a cancel, anything else an error', () => {
  assert.equal(classifyZohoAuthError(null), null);
  assert.equal(classifyZohoAuthError('access_denied'), 'zoho_cancelled');
  assert.equal(classifyZohoAuthError('invalid_client'), 'oauth_error');
});

// ─── Account lookup ───────────────────────────────────────────────────────────

test('selectZohoMailbox takes the own Zoho account and reads the IMAP switch', () => {
  assert.deepEqual(
    selectZohoMailbox([
      { accountId: '1', type: 'IMAP_ACCOUNT', incomingUserName: 'x@gmail.com' },
      { accountId: 22, type: 'ZOHO_ACCOUNT', primaryEmailAddress: 'Me@Example.com', imapAccessEnabled: true },
    ]),
    { accountId: '22', email: 'me@example.com', imapAvailable: true },
  );
  assert.equal(selectZohoMailbox([{ accountId: '3', type: 'ZOHO_ACCOUNT', primaryEmailAddress: 'a@b.co', imapAccessEnabled: false }])?.imapAvailable, false);
  assert.equal(selectZohoMailbox([{ accountId: '3', type: 'ZOHO_ACCOUNT', primaryEmailAddress: 'a@b.co', imapBlocked: true }])?.imapAvailable, false);
  assert.equal(selectZohoMailbox([{ accountId: '3', primaryEmailAddress: 'not an address' }]), null);
  assert.equal(selectZohoMailbox([]), null);
});

// ─── Token exchange and refresh ───────────────────────────────────────────────

type Call = { url: string; init: RequestInit };
function fakeFetch(reply: (url: string) => Response, calls: Call[]): typeof fetch {
  return ((url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return Promise.resolve(reply(String(url)));
  }) as unknown as typeof fetch;
}

function withCredentials<T>(run: () => Promise<T>): Promise<T> {
  process.env.ZOHO_CLIENT_ID = 'cid';
  process.env.ZOHO_CLIENT_SECRET = 'secret';
  return run().finally(() => {
    delete process.env.ZOHO_CLIENT_ID;
    delete process.env.ZOHO_CLIENT_SECRET;
  });
}

test('the code is redeemed at the data center the callback named', async () => {
  const calls: Call[] = [];
  const eu = ZOHO_DATA_CENTERS.find((d) => d.location === 'eu')!;
  const tokens = await withCredentials(() =>
    exchangeZohoCode('code-1', 'https://mcpemails.com/auth/zoho/callback', eu, fakeFetch(() =>
      Response.json({ access_token: '1000.a', refresh_token: '1000.r', expires_in: 3600, api_domain: 'https://www.zohoapis.eu' }), calls)),
  );
  assert.equal(calls[0].url, 'https://accounts.zoho.eu/oauth/v2/token');
  const body = new URLSearchParams(String(calls[0].init.body));
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('code'), 'code-1');
  assert.equal(body.get('redirect_uri'), 'https://mcpemails.com/auth/zoho/callback');
  assert.equal(body.get('client_secret'), 'secret');
  assert.deepEqual(tokens, { accessToken: '1000.a', refreshToken: '1000.r', expiresIn: 3600, scope: null });
});

test("Zoho's HTTP 200 error body fails the exchange, and a missing refresh token is refused", async () => {
  const us = ZOHO_DATA_CENTERS[0];
  await withCredentials(async () => {
    await assert.rejects(
      exchangeZohoCode('c', 'r', us, fakeFetch(() => Response.json({ error: 'invalid_code' }), [])),
      ZohoAuthError,
    );
    await assert.rejects(
      exchangeZohoCode('c', 'r', us, fakeFetch(() => Response.json({ access_token: '1000.a', expires_in: 3600 }), [])),
      /no refresh_token/,
    );
  });
});

test('the mailbox lookup calls the data center mail API with the Zoho-oauthtoken header', async () => {
  const calls: Call[] = [];
  const jp = ZOHO_DATA_CENTERS.find((d) => d.location === 'jp')!;
  const mailbox = await fetchZohoMailbox('1000.a', jp, fakeFetch(() =>
    Response.json({ data: [{ accountId: '9', type: 'ZOHO_ACCOUNT', primaryEmailAddress: 'me@example.jp' }] }), calls));
  assert.equal(calls[0].url, 'https://mail.zoho.jp/api/accounts');
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Zoho-oauthtoken 1000.a');
  assert.equal(mailbox?.email, 'me@example.jp');
});

test('a Zoho account without a Zoho Mail mailbox reads as no mailbox, not a failure', async () => {
  const eu = zohoDataCenterByLocation('eu')!;
  // Zoho answers HTTP 500 for an account that never set up Zoho Mail.
  assert.equal(await fetchZohoMailbox('1000.a', eu, fakeFetch(() => Response.json({ status: { code: 500 } }, { status: 500 }), [])), null);
  assert.equal(await fetchZohoMailbox('1000.a', eu, fakeFetch(() => Response.json({ data: [] }), [])), null);
  assert.equal(await fetchZohoMailbox('1000.a', eu, fakeFetch(() => Response.json({ data: [{ accountId: '1', type: 'IMAP_ACCOUNT', incomingUserName: 'x@gmail.com' }] }), [])), null);
  await assert.rejects(fetchZohoMailbox('1000.a', eu, fakeFetch(() => new Response('', { status: 401 }), [])), ZohoAuthError);
  await assert.rejects(fetchZohoMailbox('1000.a', eu, fakeFetch(() => new Response('', { status: 503 }), [])), /HTTP 503/);
});

test('refresh: a token with time left is reused; an expiring one is refreshed at the row data center', async () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  const row = {
    id: 'i1',
    imap_host: 'imappro.zoho.in',
    oauth_access_token: encryptToken('1000.old'),
    oauth_refresh_token: encryptToken('1000.refresh'),
    oauth_token_expires_at: new Date(now + 30 * 60_000).toISOString(),
  };
  const calls: Call[] = [];
  const reply = fakeFetch(() => Response.json({ access_token: '1000.new', expires_in: 3600 }), calls);
  await withCredentials(async () => {
    const kept = await freshZohoAccessToken(row, reply, now);
    assert.equal(kept.accessToken, '1000.old');
    assert.equal(kept.patch, null);
    assert.equal(calls.length, 0);

    const expiring = { ...row, oauth_token_expires_at: new Date(now + 60_000).toISOString() };
    const fresh = await freshZohoAccessToken(expiring, reply, now);
    assert.equal(fresh.accessToken, '1000.new');
    assert.equal(calls[0].url, 'https://accounts.zoho.in/oauth/v2/token');
    const body = new URLSearchParams(String(calls[0].init.body));
    assert.equal(body.get('grant_type'), 'refresh_token');
    assert.equal(body.get('refresh_token'), '1000.refresh');
    assert.equal(decryptToken(fresh.patch!.oauth_access_token), '1000.new');
    assert.equal(fresh.patch!.oauth_token_expires_at, new Date(now + 3600_000).toISOString());
  });
});

test('refresh: a revoked grant is a ZohoAuthError (the check route marks the inbox)', async () => {
  const row = {
    id: 'i2',
    imap_host: 'imap.zoho.com',
    oauth_access_token: null,
    oauth_refresh_token: encryptToken('1000.refresh'),
    oauth_token_expires_at: null,
  };
  await withCredentials(async () => {
    await assert.rejects(
      freshZohoAccessToken(row, fakeFetch(() => Response.json({ error: 'invalid_code' }), [])),
      ZohoAuthError,
    );
  });
});
