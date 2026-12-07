import test from 'node:test';
import assert from 'node:assert/strict';
import type * as net from 'net';
import { directOnlyLogin, directOnlyLogins } from './direct-only-logins.ts';
import { detectWithRelay, resetRelayFallbackCacheForTests } from './relay-fallback.ts';
import type { MailRelayConfig } from './mail-relay.ts';
import type { TransportCandidate } from './transport-autodetect.ts';

const RELAY: MailRelayConfig = { host: '203.0.113.7', port: 3128, authorization: null };
type Result = { ok: boolean; code?: string; phase?: string };

function withEnv<T>(value: string | undefined, fn: () => Promise<T> | T): Promise<T> | T {
  const before = process.env.MAIL_DIRECT_ONLY_LOGINS;
  if (value === undefined) delete process.env.MAIL_DIRECT_ONLY_LOGINS;
  else process.env.MAIL_DIRECT_ONLY_LOGINS = value;
  const restore = () => {
    if (before === undefined) delete process.env.MAIL_DIRECT_ONLY_LOGINS;
    else process.env.MAIL_DIRECT_ONLY_LOGINS = before;
  };
  try {
    const out = fn();
    if (out instanceof Promise) return out.finally(restore);
    restore();
    return out;
  } catch (e) {
    restore();
    throw e;
  }
}

test('parses commas and whitespace, lower-cases, trims, ignores empties', () => {
  const env = { MAIL_DIRECT_ONLY_LOGINS: ' A@Example.com,b@x.org\n c@y.net ,, ' };
  assert.deepEqual([...directOnlyLogins(env)].sort(), ['a@example.com', 'b@x.org', 'c@y.net']);
  assert.equal(directOnlyLogin('  A@EXAMPLE.com ', env), true);
  assert.equal(directOnlyLogin('d@z.io', env), false);
});

test('unset, empty and missing logins are never direct-only', () => {
  assert.equal(directOnlyLogin('a@b.c', {}), false);
  assert.equal(directOnlyLogin('', { MAIL_DIRECT_ONLY_LOGINS: 'a@b.c' }), false);
  assert.equal(directOnlyLogin(null, { MAIL_DIRECT_ONLY_LOGINS: 'a@b.c' }), false);
});

test('read on every call: an env change applies without restart', async () => {
  await withEnv('a@b.c', () => assert.equal(directOnlyLogin('a@b.c'), true));
  await withEnv('x@y.z', () => assert.equal(directOnlyLogin('a@b.c'), false));
});

function recorder(result: Result) {
  const seen: string[] = [];
  const attempt = async (c: TransportCandidate, _t: number, tunnel?: () => Promise<net.Socket>) => {
    seen.push(`${tunnel ? 'relay' : 'direct'}:${c.port}:${c.security}`);
    return result;
  };
  return { attempt, seen };
}

const calls: string[] = [];
const db = {
  rpc: async (fn: string) => { calls.push(fn); return { data: true, error: null }; },
  from: () => ({ select: () => ({ or: async () => ({ data: [], error: null }) }) }),
} as never;

test('direct-only login: failing host is tried once, directly, on the typed port only; no relay, no learning', async () => {
  resetRelayFallbackCacheForTests();
  calls.length = 0;
  const { attempt, seen } = recorder({ ok: false, code: 'CONNECTION_TIMEOUT', phase: 'tcp' });
  const out = await withEnv('Me@Example.com', () =>
    detectWithRelay<Result>({
      protocol: 'imap', host: 'imap.example.net', requested: { port: 993, security: 'tls' },
      relay: RELAY, db, login: 'me@example.com', authReasonOf: () => null, attempt,
      openTunnel: async () => { throw new Error('relay must not be dialled'); },
    })
  );
  assert.deepEqual(seen, ['direct:993:tls']);
  assert.equal(out.route, null);
  assert.equal(out.detection.result.ok, false);
  assert.equal(out.relayAlsoFailed, undefined);
  assert.deepEqual(calls, []);
});

test('direct-only login on a relay-only host (orange.fr) is dialled directly on the typed transport', async () => {
  resetRelayFallbackCacheForTests();
  const { attempt, seen } = recorder({ ok: true });
  const out = await withEnv('me@orange.fr', () =>
    detectWithRelay<Result>({
      protocol: 'smtp', host: 'smtp.orange.fr', requested: { port: 465, security: 'tls' },
      relay: RELAY, db: null, login: 'me@orange.fr', authReasonOf: () => null, attempt,
    })
  );
  assert.deepEqual(seen, ['direct:465:tls']);
  assert.equal(out.route, null);
});

test('a login not on the list still gets autodetect and the relay retry', async () => {
  resetRelayFallbackCacheForTests();
  const { attempt, seen } = recorder({ ok: false, code: 'CONNECTION_TIMEOUT', phase: 'tcp' });
  await withEnv('someone@else.com', () =>
    detectWithRelay<Result>({
      protocol: 'imap', host: 'imap.example.net', requested: { port: 993, security: 'tls' },
      relay: RELAY, db: null, login: 'me@example.com', authReasonOf: () => null, attempt,
      openTunnel: async () => ({}) as net.Socket,
    })
  );
  assert.ok(seen.length > 1);
  assert.ok(seen.some((s) => s.startsWith('relay:')));
});
