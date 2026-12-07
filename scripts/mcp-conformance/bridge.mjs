// ---------------------------------------------------------------------------
// The stdio bridge (packages/mcpemails) as a subprocess.
//   1. against a local capture server: exactly which headers it sends
//   2. against staging: legacy and modern messages end to end
// A bridge below 1.1.0 is expected to stay legacy (the server refuses it
// server/discover), so both versions of the bridge can be tested.
// ---------------------------------------------------------------------------

import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';

import {
  MODERN_VERSION,
  META_SERVER_INFO,
  assert,
  assertEqual,
  assertReadOnlyCall,
  encodeHeaderValue,
  modernMeta,
} from './lib.mjs';

const atLeast110 = (version) => {
  const [major, minor] = version.split('.').map(Number);
  return major > 1 || (major === 1 && minor >= 1);
};

function startBridge(path, url, key) {
  const child = spawn(process.execPath, [path, '--url', url], {
    env: { PATH: process.env.PATH, MCPEMAILS_API_KEY: key },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const waiting = new Map();
  let buffer = '';
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const message = JSON.parse(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      waiting.get(message.id)?.(message);
    }
  });
  let nextId = 1;
  return {
    request(method, params) {
      if (method === 'tools/call') assertReadOnlyCall(params);
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no reply to ${method} in 30 s ${stderr.slice(-300)}`)), 30_000);
        waiting.set(id, (message) => {
          clearTimeout(timer);
          resolve(message);
        });
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`);
      });
    },
    notify(method, params) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) })}\n`);
    },
    close() {
      child.stdin.end();
      setTimeout(() => child.kill(), 2000).unref();
    },
  };
}

/** A fake endpoint that remembers request headers and answers a JSON-RPC body. */
async function captureServer() {
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const message = JSON.parse(body);
      seen.push({ headers: req.headers, message });
      if (message.id === undefined) return res.writeHead(202).end();
      if (message.method === 'conformance/reject') {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32020, message: 'passed through', data: { x: 1 } } }));
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      const result = message.method === 'initialize' ? { protocolVersion: '2025-06-18' } : {};
      res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { seen, url: `http://127.0.0.1:${server.address().port}/api/mcp`, close: () => server.close() };
}

const mcpHeaders = (headers) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => name.startsWith('mcp-')));

export async function runBridge(config, reporter, { bridgePath, expectModern }) {
  const version = execFileSync(process.execPath, [bridgePath, '--version'], { encoding: 'utf8' }).trim();
  const modernBridge = atLeast110(version);
  reporter.section(`STDIO BRIDGE ${version} (${bridgePath})`);
  if (!modernBridge) console.log('  note  below 1.1.0: header and modern end-to-end checks expect legacy behaviour');

  const meta = modernMeta(config);

  const capture = await captureServer();
  const local = startBridge(bridgePath, capture.url, `mcpe_${'0'.repeat(64)}`);
  try {
    const last = () => capture.seen[capture.seen.length - 1];
    await reporter.check('legacy message headers unchanged', async () => {
      await local.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } });
      assertEqual(mcpHeaders(last().headers), {}, 'initialize');
      await local.request('tools/list');
      assertEqual(mcpHeaders(last().headers), { 'mcp-protocol-version': '2025-06-18' }, 'after initialize');
      assert(last().headers['user-agent'].startsWith(`mcpemails-stdio-bridge/${version} `), last().headers['user-agent']);
    });
    if (modernBridge) {
      const cases = [
        ['tools/call', { name: 'inbox_list', arguments: {} }, 'inbox_list'],
        ['resources/read', { uri: 'ui://mcpemails/plain' }, 'ui://mcpemails/plain'],
        ['prompts/get', { name: ' padded ' }, ' padded '],
        ['prompts/get', { name: 'ünknown-ø' }, 'ünknown-ø'],
        ['prompts/get', { name: '=?base64?literal?=' }, '=?base64?literal?='],
        ['resources/read', { uri: 'line1\nline2' }, 'line1\nline2'],
        ['tools/list', {}, null],
      ];
      for (const [method, params, name] of cases) {
        await reporter.check(`modern headers: ${method} ${name === null ? '' : JSON.stringify(name)}`, async () => {
          await local.request(method, { ...params, _meta: meta });
          assertEqual(
            mcpHeaders(last().headers),
            {
              'mcp-protocol-version': MODERN_VERSION,
              'mcp-method': method,
              ...(name === null ? {} : { 'mcp-name': encodeHeaderValue(name) }),
            },
            'headers',
          );
          assertEqual(last().message.params, { ...params, _meta: meta }, 'body forwarded unchanged');
        });
      }
    }
    await reporter.check('HTTP 400 JSON-RPC body is passed through unchanged', async () => {
      const reply = await local.request('conformance/reject');
      assertEqual(reply.error, { code: -32020, message: 'passed through', data: { x: 1 } }, 'error');
    });
  } finally {
    local.close();
    capture.close();
  }

  const live = startBridge(bridgePath, config.url, config.key);
  try {
    const modernLive = modernBridge && expectModern;
    await reporter.check(`staging: server/discover ${modernLive ? 'succeeds' : 'is refused -32601'}`, async () => {
      const reply = await live.request('server/discover', { _meta: meta });
      if (modernLive) {
        assertEqual(reply.result?.resultType, 'complete', `resultType (${JSON.stringify(reply.error)})`);
        assert(reply.result.supportedVersions.includes(MODERN_VERSION), 'supportedVersions');
      } else assertEqual(reply.error?.code, -32601, JSON.stringify(reply).slice(0, 200));
    });
    if (modernLive) {
      await reporter.check('staging modern: tools/list and tools/call', async () => {
        const list = await live.request('tools/list', { _meta: meta });
        assert(list.result?.tools?.length, JSON.stringify(list.error));
        assertEqual(list.result.resultType, 'complete', 'resultType');
        const call = await live.request('tools/call', { name: 'inbox_list', arguments: {}, _meta: meta });
        assert(call.result && !call.result.isError, JSON.stringify(call.error ?? call.result).slice(0, 200));
        assertEqual(call.result._meta?.[META_SERVER_INFO]?.name, 'mcpemails', 'serverInfo');
      });
      await reporter.check('staging modern: resources/read, prompts/get (Mcp-Name)', async () => {
        const resources = await live.request('resources/list', { _meta: meta });
        const read = await live.request('resources/read', { uri: resources.result.resources[0].uri, _meta: meta });
        assert(read.result?.contents, JSON.stringify(read.error));
        const prompts = await live.request('prompts/list', { _meta: meta });
        const got = await live.request('prompts/get', { name: prompts.result.prompts[0].name, arguments: {}, _meta: meta });
        assert(got.result?.messages, JSON.stringify(got.error));
        const missing = await live.request('resources/read', { uri: 'ui://mcpemails/ünknown', _meta: meta });
        assertEqual(missing.error?.code, -32602, 'non-ASCII uri');
      });
      await reporter.check('staging modern: -32022 and 404 -32601 arrive at the client', async () => {
        const old = await live.request('tools/list', { _meta: modernMeta(config, { version: '1900-01-01' }) });
        assertEqual(old.error?.code, -32022, JSON.stringify(old.error));
        const unknown = await live.request('conformance/no-such-method', { _meta: meta });
        assertEqual(unknown.error?.code, -32601, JSON.stringify(unknown.error));
      });
    } else {
      await reporter.check('staging: _meta request is answered the legacy way', async () => {
        const list = await live.request('tools/list', { _meta: meta });
        assert(list.result?.tools?.length, JSON.stringify(list.error));
        assert(!('resultType' in list.result), 'modern fields present');
      });
    }
    await reporter.check('staging legacy: initialize, tools/list, tools/call, ping', async () => {
      const init = await live.request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'mcpemails-conformance', version: '1' },
      });
      assert(init.result?.protocolVersion, JSON.stringify(init.error));
      live.notify('notifications/initialized');
      const tools = await live.request('tools/list');
      assert(tools.result?.tools?.length, `no tools: ${String(JSON.stringify(tools.error ?? tools.result ?? tools)).slice(0, 300)}`);
      const call = await live.request('tools/call', { name: 'inbox_list', arguments: {} });
      assert(call.result && !call.result.isError, JSON.stringify(call.error ?? call.result).slice(0, 200));
      assertEqual((await live.request('ping')).result, {}, 'ping');
    });
  } finally {
    live.close();
  }
}
