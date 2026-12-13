/**
 * The socket half of the legacy TLS bridge: pipe one WebSocket to one mail
 * host, holding the TLS session with Node's OpenSSL. Used by
 * app/api/internal/legacy-tls/route.ts after the request passed
 * verifyLegacyTlsRequest and the mail host guard. Kept apart from the route so
 * it can be exercised with a plain `ws` server outside the Vercel runtime.
 *
 * Frames:
 *   binary, both ways   protocol bytes
 *   text, to the edge   "open" once the mail host is reached (after the
 *                       handshake on implicit TLS), "tls-ok" after STARTTLS,
 *                       "error:<code>" just before a close on failure
 *   text, from the edge "starttls" after the protocol's own STARTTLS reply
 */

import net from 'node:net';
import tls from 'node:tls';

import type { WebSocket, RawData } from 'ws';

import type { LegacyTlsTarget } from './legacy-tls-bridge.ts';

const CONNECT_TIMEOUT_MS = 15_000;
/** Inbound frames from the edge are chunked to 256 KiB; leave headroom. */
export const LEGACY_TLS_MAX_PAYLOAD_BYTES = 1024 * 1024;

function toBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data as ArrayBuffer);
}

function errorCode(err: unknown): string {
  const e = err as { code?: string; message?: string };
  return (e?.code ?? e?.message ?? 'unknown').toString().slice(0, 120);
}

export function pipeLegacyTls(ws: WebSocket, target: LegacyTlsTarget, address: string): Promise<void> {
  return new Promise<void>((resolve) => {
    let finished = false;
    let ready = false;
    let upgraded = false;
    const pending: Buffer[] = [];
    let upstream: net.Socket;

    const finish = (code = 1000, reason = '') => {
      if (finished) return;
      finished = true;
      try {
        upstream?.destroy();
      } catch {
        /* already gone */
      }
      try {
        ws.close(code, reason);
      } catch {
        /* already closing */
      }
      resolve();
    };

    const fail = (err: unknown) => {
      const code = errorCode(err);
      console.warn('[legacy-tls] upstream failed', { host: target.host, port: target.port, code });
      try {
        ws.send(`error:${code}`);
      } catch {
        /* closing anyway */
      }
      finish(1011, 'upstream failed');
    };

    const wire = (socket: net.Socket) => {
      socket.on('data', (chunk: Buffer) => {
        if (!finished) ws.send(chunk, { binary: true });
      });
      socket.on('error', fail);
      socket.on('close', () => finish(1000, 'upstream closed'));
    };

    const markReady = (message: string) => {
      ready = true;
      ws.send(message);
      for (const buf of pending.splice(0)) upstream.write(buf);
    };

    const tlsOptions = { servername: target.host, minVersion: 'TLSv1.2' as const };

    if (target.mode === 'tls') {
      upstream = tls.connect({ ...tlsOptions, host: address, port: target.port }, () => markReady('open'));
    } else {
      upstream = net.connect({ host: address, port: target.port }, () => markReady('open'));
    }
    upstream.setTimeout(CONNECT_TIMEOUT_MS, () => fail(new Error('connect_timeout')));
    upstream.once('ready', () => upstream.setTimeout(0));
    if (target.mode === 'tls') upstream.once('secureConnect', () => upstream.setTimeout(0));
    wire(upstream);

    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (finished) return;
      if (!isBinary) {
        const command = toBuffer(data).toString('utf8');
        if (command !== 'starttls' || target.mode !== 'starttls' || upgraded || !ready) {
          finish(1008, 'unexpected control frame');
          return;
        }
        upgraded = true;
        ready = false;
        const plain = upstream;
        plain.removeAllListeners('data');
        plain.removeAllListeners('error');
        plain.removeAllListeners('close');
        plain.setTimeout(0);
        const secure = tls.connect({ ...tlsOptions, socket: plain }, () => markReady('tls-ok'));
        upstream = secure;
        wire(secure);
        return;
      }
      const buf = toBuffer(data);
      if (!ready) pending.push(buf);
      else upstream.write(buf);
    });
    ws.on('close', () => finish());
    ws.on('error', () => finish());
  });
}

