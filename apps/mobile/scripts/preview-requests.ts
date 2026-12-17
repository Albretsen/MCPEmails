/// <reference types="node" />
// Run with Node 24. Never imports an auth client or reads project credentials.
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { host, ids, isDecision, path, port, protocol, type PreviewDecision } from '../src/approval/transportProtocol.ts';

type Request = {
  created: number;
  outcome: 'pending' | PreviewDecision;
  receipts: Record<string, number>;
};
type Peer = { device: string; ready: boolean; alive: boolean };
const controlPath = join(tmpdir(), 'mcpemails-guest-' + process.getuid?.() + '.sock');

export async function startFixture(listenPort: number) {
  const rows = new Map<string, Request>();
  const peers = new Map<WebSocket, Peer>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128, perMessageDeflate: false });
  const server = createServer((_req, res) => res.writeHead(404).end());
  const snapshot = () => 'snapshot:' + ids.map(id => rows.get(id)?.outcome ?? '-').join(',');
  function broadcast() {
    const data = snapshot();
    for (const ws of peers.keys()) if (ws.readyState === 1) ws.send(data);
  }
  function status() {
    return {
      fixture: 'studio-demo',
      connected: [...peers.values()].filter(peer => peer.ready).map(peer => peer.device),
      requests: [...rows].map(([id, row]) => ({
        id, outcome: row.outcome, receivedMs: row.receipts,
      })),
    };
  }

  server.on('upgrade', (req, socket, head) => {
    const authority = host + ':' + req.socket.localPort;
    const device = req.url === path + '/ios' ? 'ios' : req.url === path + '/android' ? 'android' : null;
    if (req.socket.remoteAddress !== host || req.headers.host !== authority ||
        (req.headers.origin && req.headers.origin !== 'http://' + authority) ||
        req.headers['sec-websocket-protocol'] !== protocol || !device || peers.size >= 8) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => {
      const peer = { device, ready: false, alive: true };
      peers.set(ws, peer);
      ws.on('close', () => peers.delete(ws));
      ws.on('error', () => ws.terminate());
      ws.on('pong', () => { peer.alive = true; });
      ws.on('message', (raw, binary) => {
        if (binary) return ws.close(1003);
        const message = raw.toString();
        if (message === 'ready') { peer.ready = true; return; }
        const [action, id, value, extra] = message.split(':');
        if (extra !== undefined || !ids.includes(id)) return ws.close(1008);
        const row = rows.get(id);
        if (action === 'receipt' && value === undefined && row) {
          row.receipts[device] ??= Date.now() - row.created;
          return;
        }
        if (action !== 'decide' || !isDecision(value)) return ws.close(1008);
        const result = !row ? 'unavailable' : row.outcome === 'pending' ? 'won' : 'lost';
        if (row && result === 'won') row.outcome = value;
        ws.send(result + ':' + id + ':' + value);
        if (result === 'won') broadcast();
      });
      ws.send(snapshot());
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, host, resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No loopback listener.');
  const heartbeat = setInterval(() => {
    for (const [ws, peer] of peers) {
      if (!peer.alive) ws.terminate();
      else { peer.alive = false; ws.ping(); }
    }
  }, 15_000);

  return {
    port: address.port,
    status,
    emit(id = ids.find(candidate => !rows.has(candidate))) {
      if (!id || !ids.includes(id)) throw new Error('Use a fixed ID or restart the fixture.');
      if (!rows.has(id)) rows.set(id, { outcome: 'pending', created: Date.now(), receipts: {} });
      broadcast();
      return id;
    },
    disconnect() {
      for (const ws of peers.keys()) ws.terminate();
    },
    close() {
      clearInterval(heartbeat);
      for (const ws of peers.keys()) ws.terminate();
      wss.close();
      server.close();
    },
  };
}

// Only this user's Unix socket can create requests. The mobile listener has
// no HTTP controls, external binding, authentication data or delivery path.
async function run() {
  const [command, id, ...extra] = process.argv.slice(2);
  if (extra.length || (id && (command !== 'send' || !ids.includes(id))) ||
      !['start', 'send', 'status'].includes(command)) {
    throw new Error('Usage: node scripts/preview-requests.ts start | status | send [desktop-1 … desktop-8]');
  }
  if (command === 'start') {
    process.umask(0o077);
    const fixture = await startFixture(port);
    const control = createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/status') return res.end(JSON.stringify(fixture.status()));
      if (req.method !== 'POST' || !/^\/send(\/desktop-[1-8])?$/.test(req.url ?? '')) return res.writeHead(400).end();
      try {
        const sent = fixture.emit(req.url?.split('/')[2]);
        setTimeout(() => res.end(JSON.stringify({ sent, ...fixture.status() })), 500);
      } catch {
        res.writeHead(409).end('All sample IDs used. Restart the fixture.');
      }
    });
    control.once('error', error => { fixture.close(); throw error; });
    control.listen(controlPath, () => console.log('Sample approvals on 127.0.0.1:' + port));
    const stop = () => { control.close(); fixture.close(); };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    return;
  }
  const req = request({
    socketPath: controlPath, path: '/' + command + (id ? '/' + id : ''),
    method: command === 'send' ? 'POST' : 'GET',
  }, res => {
    res.pipe(process.stdout);
    res.on('end', () => console.log());
    if (res.statusCode !== 200) process.exitCode = 1;
  });
  req.on('error', () => { console.error('Start the local preview fixture first.'); process.exitCode = 1; });
  req.end();
}

if (import.meta.main) await run();
