// inboxes.relay_mode (MCPE-19): the per-mailbox connection route, in the
// connect check (detectWithRelay) and the IMAP session (openImapSession).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type * as net from 'net';
import { directOnlyRoute, isRelayMode, normalizeRelayMode, pinnedRoute } from './relay-mode.ts';
import { detectWithRelay, resetRelayFallbackCacheForTests } from './relay-fallback.ts';
import type { MailRelayConfig } from './mail-relay.ts';
import type { TransportCandidate } from './transport-autodetect.ts';
import { CONNECTION_ADDRESSES_PATH, RELAY_HOSTNAME, RELAY_IPV4, RELAY_IPV6 } from './outbound-addresses.ts';

const RELAY: MailRelayConfig = { host: '203.0.113.7', port: 3128, authorization: null };
type Result = { ok: boolean; code?: string; phase?: string };

test('normalizeRelayMode and isRelayMode accept exactly the three stored values', () => {
  assert.equal(normalizeRelayMode('direct'), 'direct');
  assert.equal(normalizeRelayMode('relay'), 'relay');
  assert.equal(normalizeRelayMode('auto'), 'auto');
  assert.equal(normalizeRelayMode(undefined), 'auto');
  assert.equal(normalizeRelayMode('Relay'), 'auto');
  assert.equal(isRelayMode('relay'), true);
  assert.equal(isRelayMode('Relay'), false);
  assert.equal(isRelayMode(null), false);
});

test('directOnlyRoute: the env list OR the mailbox route; pinnedRoute loses to the env list', () => {
  const env = { MAIL_DIRECT_ONLY_LOGINS: 'listed@example.no' };
  assert.equal(directOnlyRoute('someone@example.no', 'direct', env), true);
  assert.equal(directOnlyRoute('listed@example.no', 'auto', env), true);
  assert.equal(directOnlyRoute('listed@example.no', 'relay', env), true);
  assert.equal(directOnlyRoute('someone@example.no', 'auto', env), false);
  assert.equal(directOnlyRoute('someone@example.no', 'relay', env), false);
  assert.equal(pinnedRoute('someone@example.it', 'relay', env), true);
  assert.equal(pinnedRoute('listed@example.no', 'relay', env), false);
  assert.equal(pinnedRoute('someone@example.it', 'auto', env), false);
  assert.equal(pinnedRoute('someone@example.it', 'direct', env), false);
});

function recorder(result: Result) {
  const seen: string[] = [];
  const attempt = async (c: TransportCandidate, _t: number, tunnel?: () => Promise<net.Socket>) => {
    if (tunnel) await tunnel();
    seen.push(`${tunnel ? 'relay' : 'direct'}:${c.port}:${c.security}`);
    return result;
  };
  return { attempt, seen };
}

test("route 'direct': tried once, directly, on the typed port; never the relay", async () => {
  resetRelayFallbackCacheForTests();
  const { attempt, seen } = recorder({ ok: false, code: 'CONNECTION_TIMEOUT', phase: 'tcp' });
  const out = await detectWithRelay<Result>({
    protocol: 'imap', host: 'imap.example.net', requested: { port: 993, security: 'tls' },
    relay: RELAY, db: null, login: 'me@example.net', relayMode: 'direct', authReasonOf: () => null, attempt,
    openTunnel: async () => { throw new Error('relay must not be dialled'); },
  });
  assert.deepEqual(seen, ['direct:993:tls']);
  assert.equal(out.route, null);
});

test("route 'direct' on a relay-only host (orange.fr) is still dialled directly", async () => {
  resetRelayFallbackCacheForTests();
  const { attempt, seen } = recorder({ ok: true });
  await detectWithRelay<Result>({
    protocol: 'smtp', host: 'smtp.orange.fr', requested: { port: 465, security: 'tls' },
    relay: RELAY, db: null, login: 'me@orange.fr', relayMode: 'direct', authReasonOf: () => null, attempt,
  });
  assert.deepEqual(seen, ['direct:465:tls']);
});

test("route 'relay': checked only through the relay, on the transport it carries", async () => {
  resetRelayFallbackCacheForTests();
  const { attempt, seen } = recorder({ ok: true });
  const out = await detectWithRelay<Result>({
    protocol: 'smtp', host: 'smtp.example.it', requested: { port: 465, security: 'tls' },
    relay: RELAY, db: null, login: 'me@example.it', relayMode: 'relay', authReasonOf: () => null, attempt,
    openTunnel: async () => ({}) as net.Socket,
  });
  assert.deepEqual(seen, ['relay:587:starttls']);
  assert.equal(out.route, 'listed');
  assert.equal(out.detection.result.ok, true);
});

test("route 'relay' with the relay down: the failure is the answer, no direct dial", async () => {
  resetRelayFallbackCacheForTests();
  const seen: string[] = [];
  const out = await detectWithRelay<Result>({
    protocol: 'imap', host: 'imap.example.it', requested: { port: 993, security: 'tls' },
    relay: RELAY, db: null, login: 'me@example.it', relayMode: 'relay', authReasonOf: () => null,
    attempt: async (c, _t, tunnel) => {
      seen.push(`${tunnel ? 'relay' : 'direct'}:${c.port}`);
      if (!tunnel) return { ok: true };
      try {
        await tunnel();
        return { ok: true };
      } catch {
        return { ok: false, code: 'CONNECTION_TIMEOUT', phase: 'tcp' };
      }
    },
    openTunnel: async () => { throw new Error('relay down'); },
  });
  assert.ok(seen.every((s) => s.startsWith('relay:')), seen.join(','));
  assert.equal(out.detection.result.ok, false);
  assert.equal(out.route, 'listed');
});

test("route 'relay' with no relay configured: dialled as before (nothing to pin to)", async () => {
  resetRelayFallbackCacheForTests();
  const { attempt, seen } = recorder({ ok: true });
  await detectWithRelay<Result>({
    protocol: 'imap', host: 'imap.example.it', requested: { port: 993, security: 'tls' },
    relay: null, db: null, login: 'me@example.it', relayMode: 'relay', authReasonOf: () => null, attempt,
  });
  assert.deepEqual(seen, ['direct:993:tls']);
});

test('openImapSession honours the route (source wiring)', () => {
  const src = readFileSync(new URL('./imap.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('const directOnly = directOnlyRoute(login, config.relayMode);'));
  assert.ok(src.includes("const pinned = !directOnly && pinnedRoute(login, config.relayMode) ? mailRelayConfigFromEnv() : null;"));
  assert.ok(src.includes('const relayOnly = directOnly ? null : pinned ?? relayForMailHost(config.host);'), 'a pinned relay is relay-only: no direct fallback');
});

test('the address list is one place, and the edge function links the same page', () => {
  assert.deepEqual([...RELAY_IPV4], ['91.98.23.184']);
  assert.deepEqual([...RELAY_IPV6], []);
  assert.equal(RELAY_HOSTNAME, 'relay.mcpemails.com');
  const edge = readFileSync(new URL('../../../../../supabase/functions/mcp-server/connection-route.ts', import.meta.url), 'utf8');
  assert.ok(edge.includes(`export const CONNECTION_ADDRESSES_PATH = "${CONNECTION_ADDRESSES_PATH}";`));
});
