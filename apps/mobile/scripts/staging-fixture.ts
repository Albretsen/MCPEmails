// Node 24, Mac loopback only. Run from apps/mobile with
// node --experimental-strip-types scripts/staging-fixture.ts
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { loginFixture, type FixtureScope, type FixtureSession } from './fixture-auth.ts';

import { handleFixtureRequest } from './fixture-data.ts';

export const fixturePort = 55473;
const loopback = '127.0.0.1';
const allowed = new Set(['GET /settings', 'PATCH /settings/policy', 'PATCH /settings/notifications', 'PATCH /settings/approval',
  'PATCH /settings/approvals']);
type Handler = (args: FixtureScope & {
  path: string; method: string; body: unknown; isCurrent: () => boolean;
}) => Promise<{ status: number; body: unknown }>;

function local(request: IncomingMessage) {
  const headers = request.headers;
  return request.socket.remoteAddress === loopback && request.socket.localAddress === loopback &&
    headers.host === loopback + ':' + request.socket.localPort && headers['x-mcpemails-fixture'] === 'v1' &&
    !Object.keys(headers).some(key => /^(?:origin$|referer$|cookie$|sec-fetch-|forwarded$|x-forwarded-|proxy-|upgrade$|transfer-encoding$)/.test(key)) &&
    ['host', 'authorization', 'content-type', 'x-mcpemails-fixture'].every(key => (request.headersDistinct[key]?.length ?? 0) <= 1);
}

function reply(response: ServerResponse, status: number, body: unknown = {}) {
  if (response.destroyed || response.headersSent) return;
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'X-MCPEmails-Fixture': 'v1',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  response.end(text);
}

export function fixtureServer(handle: Handler, login: () => Promise<FixtureSession> = loginFixture) {
  const sessions = new Map<string, FixtureSession>();
  const attempts: number[] = [];
  function destroy(capability: string) {
    const session = sessions.get(capability);
    sessions.delete(capability);
    if (session) void session.revoke().catch(() => {});
  }
  const cleanup = setInterval(() => {
    for (const [capability, session] of sessions) {
      if (Date.now() >= session.expiresAt) destroy(capability);
    }
  }, 15000);
  cleanup.unref();
  const server = createServer({ requestTimeout: 10000, headersTimeout: 5000, maxHeaderSize: 4096 }, async (request, response) => {
    try {
      if (!local(request)) return reply(response, 403);
      const { method = '', url: path = '' } = request;
      const route = method + ' ' + path;
      if (route === 'GET /health') return reply(response, 200, { ready: true });
      if (!allowed.has(route) && route !== 'POST /session' && route !== 'DELETE /session') return reply(response, 404);
      const length = Number(request.headers['content-length'] ?? 0);
      if (!Number.isSafeInteger(length) || length > (route === 'PATCH /settings/approval' ? 128 * 1024 : 16384)) return reply(response, 413);
      let body: unknown;
      if (method === 'PATCH' || method === 'POST') {
        if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '') || !length) {
          return reply(response, 415);
        }
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk);
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(response, 400); }
        if (!body || Array.isArray(body) || typeof body !== 'object') return reply(response, 400);
      } else if (length) return reply(response, 400);

      if (route === 'POST /session') {
        if (request.headers.authorization !== undefined || Object.keys(body as object).length) return reply(response, 400);
        const now = Date.now();
        while (attempts.length && attempts[0] < now - 60000) attempts.shift();
        if (attempts.length >= 10 || sessions.size >= 16) return reply(response, 429);
        attempts.push(now);
        const session = await login();
        const capability = randomBytes(32).toString('base64url');
        sessions.set(capability, session);
        if (response.destroyed) return destroy(capability);
        return reply(response, 200, { capability, userId: session.scope.userId, expiresAt: session.expiresAt });
      }

      const capability = /^Bearer ([a-zA-Z0-9_-]{43})$/.exec(request.headers.authorization ?? '')?.[1];
      const session = capability && sessions.get(capability);
      if (!session) return reply(response, 401);
      if (method === 'DELETE') {
        destroy(capability);
        return reply(response, 200);
      }
      const isCurrent = () => sessions.get(capability) === session && Date.now() < session.expiresAt && !response.destroyed;
      if (Date.now() >= session.expiresAt || !await session.current()) {
        destroy(capability);
        return reply(response, 401);
      }
      if (!isCurrent()) return reply(response, 401);
      const result = await handle({ ...session.scope, method, path, body, isCurrent });
      if (!isCurrent()) return reply(response, 401);
      if (result.status < 200 || result.status >= 300) return reply(response, result.status >= 400 ? result.status : 502);
      return reply(response, result.status, result.body);
    } catch {
      return reply(response, 503);
    }
  });
  server.on('close', () => {
    clearInterval(cleanup);
    for (const key of sessions.keys()) destroy(key);
  });
  return server;
}

if (import.meta.main) {
  const server = fixtureServer(handleFixtureRequest);
  server.on('error', () => { process.exitCode = 1; server.close(); });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => server.close());
  server.listen(fixturePort, loopback);
}
