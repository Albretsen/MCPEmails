import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { LEGACY_TLS_HOSTS, signLegacyTlsTarget, verifyLegacyTlsRequest } from './legacy-tls-bridge.ts';

const SECRET = 'unit-secret';
const EXP = 1_800_000_000;
const NOW_MS = (EXP - 30) * 1000;
/** Also asserted by supabase/functions/mcp-server/legacy-tls-bridge.test.ts. */
const VECTOR = '1c25947601a50434318f158b1698e787424ec1128b6bf9cab08017b07dbdb120';

function params(overrides: Record<string, string> = {}): URLSearchParams {
  const base = { host: 'exchange.ionos.com', port: '993', protocol: 'imap', mode: 'tls', exp: String(EXP) };
  const merged = { ...base, ...overrides };
  const sig =
    overrides.sig ??
    signLegacyTlsTarget(
      {
        host: merged.host,
        port: Number(merged.port),
        protocol: merged.protocol as 'imap',
        mode: merged.mode as 'tls',
      },
      Number(merged.exp),
      SECRET
    );
  return new URLSearchParams({ ...merged, sig });
}

test('signature matches the vector the edge side signs', () => {
  assert.equal(
    signLegacyTlsTarget({ host: 'exchange.ionos.com', port: 993, protocol: 'imap', mode: 'tls' }, EXP, SECRET),
    VECTOR
  );
});

test('a fresh, signed request for a listed host passes', () => {
  const v = verifyLegacyTlsRequest(params(), SECRET, NOW_MS);
  assert.equal(v.ok, true);
});

test('refuses without a configured secret', () => {
  const v = verifyLegacyTlsRequest(params(), undefined, NOW_MS);
  assert.equal(v.ok ? 0 : v.status, 503);
});

test('refuses a bad or tampered signature', () => {
  const v1 = verifyLegacyTlsRequest(params({ sig: 'x'.repeat(64) }), SECRET, NOW_MS);
  assert.equal(v1.ok ? 0 : v1.status, 401);
  const signed = params();
  signed.set('port', '143');
  const v2 = verifyLegacyTlsRequest(signed, SECRET, NOW_MS);
  assert.equal(v2.ok ? 0 : v2.status, 401);
});

test('refuses an expired or far-future token', () => {
  const v1 = verifyLegacyTlsRequest(params(), SECRET, (EXP + 1) * 1000);
  assert.equal(v1.ok ? 0 : v1.status, 401);
  const v2 = verifyLegacyTlsRequest(params(), SECRET, (EXP - 600) * 1000);
  assert.equal(v2.ok ? 0 : v2.status, 401);
});

test('refuses a correctly signed host that is not listed', () => {
  const v = verifyLegacyTlsRequest(params({ host: 'imap.gmail.com' }), SECRET, NOW_MS);
  assert.equal(v.ok ? 0 : v.status, 403);
  const eu = verifyLegacyTlsRequest(params({ host: 'exchange2019.livemail.co.uk' }), SECRET, NOW_MS);
  assert.equal(eu.ok ? 0 : eu.status, 403);
});

test('refuses unknown protocol and mode values', () => {
  assert.equal(verifyLegacyTlsRequest(params({ protocol: 'http' }), SECRET, NOW_MS).ok, false);
  assert.equal(verifyLegacyTlsRequest(params({ mode: 'plain' }), SECRET, NOW_MS).ok, false);
});

test('host list matches the edge copy exactly', () => {
  const edge = readFileSync(
    fileURLToPath(
      new URL('../../../../../supabase/functions/mcp-server/legacy-tls-bridge.ts', import.meta.url)
    ),
    'utf8'
  );
  const block = edge.match(/LEGACY_TLS_HOSTS: readonly string\[\] = \[([\s\S]*?)\];/);
  assert.ok(block, 'edge list not found');
  const edgeHosts = [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...edgeHosts].sort(), [...LEGACY_TLS_HOSTS].sort());
});

for (const host of ['mobile.charter.net', 'mail.twc.com']) {
  test(`${host} bridge accepts only the verified IMAP endpoint`, () => {
    assert.ok(verifyLegacyTlsRequest(params({ host }), SECRET, NOW_MS).ok);
    const tampered = params();
    tampered.set('host', host);
    assert.equal(verifyLegacyTlsRequest(tampered, SECRET, NOW_MS).ok, false);
    const invalid: Record<string, string>[] = [{ port: '143' }, { mode: 'starttls' }, { protocol: 'smtp' }, { host: 'x.' + host }];
    for (const override of invalid) {
      assert.equal(verifyLegacyTlsRequest(params({ host, ...override }), SECRET, NOW_MS).ok, false);
    }
  });
}
