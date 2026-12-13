#!/usr/bin/env node
/**
 * Offline conformance tests for the stdio bridge.
 *
 * These run the real binary as a subprocess against a throwaway HTTP server on
 * localhost, so they exercise the parts that only break in a live process:
 * newline framing, out-of-order concurrent responses, notification silence, and
 * the guarantee that a request whose HTTP call fails still gets an answer.
 *
 * They deliberately do not touch mcpemails.com. Live verification against
 * production is a separate, manual step that needs a real API key.
 */

'use strict';

const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const BIN = path.join(__dirname, '..', 'bin', 'mcpemails.js');
const FAKE_KEY = `mcpe_${'a'.repeat(64)}`;
const VERSION = require('../package.json').version;

const failures = [];

/** Start a stub MCP endpoint. `handler(message)` returns the JSON-RPC reply, or
 *  null to answer with an empty 202 the way a notification is acknowledged.
 *  `status` picks the HTTP status of a reply. */
function startStub(handler, { status = 200 } = {}) {
  return new Promise((resolve) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', async () => {
        const message = JSON.parse(body);
        seen.push({ message, headers: req.headers, authorization: req.headers.authorization });
        const reply = await handler(message);
        if (reply === null) {
          res.writeHead(202).end();
          return;
        }
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(reply));
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, seen, url: `http://127.0.0.1:${port}/` });
    });
  });
}

/** Feed `lines` to the bridge on stdin and collect the messages it emits.
 *  With `inOrder`, each line is written only after the previous one has been
 *  answered, as a real client does after initialize. */
function runBridge(url, lines, { env = {}, args = [], inOrder = false } = {}) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [BIN, '--url', url, ...args],
      { env: { ...process.env, MCPEMAILS_API_KEY: FAKE_KEY, ...env }, stdio: 'pipe' }
    );

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (code) => {
      const messages = stdout
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line));
      resolve({ code, messages, stdout, stderr });
    });

    if (!inOrder) {
      for (const line of lines) child.stdin.write(`${line}\n`);
      child.stdin.end();
      return;
    }
    let sent = 0;
    const sendNext = () => {
      if (sent === lines.length) {
        child.stdin.end();
        return;
      }
      child.stdin.write(`${lines[sent]}\n`);
      sent += 1;
    };
    child.stdout.on('data', () => {
      if (stdout.split('\n').length - 1 === sent) sendNext();
    });
    sendNext();
  });
}

// Added by Node's fetch itself, not by the bridge.
const FETCH_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'accept-encoding',
  'accept-language',
  'sec-fetch-mode',
]);

/** Every header the bridge chose to send, as the server received them. */
function bridgeHeaders(headers) {
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !FETCH_HEADERS.has(name)));
}

const BASE_HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
  authorization: `Bearer ${FAKE_KEY}`,
  'user-agent': `mcpemails-stdio-bridge/${VERSION} node/${process.versions.node}`,
};

const MODERN_VERSION = '2026-07-28';

function modernRequest(id, method, params = {}) {
  return {
    jsonrpc: '2.0',
    id,
    method,
    params: {
      ...params,
      _meta: {
        'io.modelcontextprotocol/protocolVersion': MODERN_VERSION,
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    },
  };
}

/** Send one message through the bridge and return what the stub received. */
async function sendOne(message) {
  const stub = await startStub((m) => ({ jsonrpc: '2.0', id: m.id, result: {} }));
  await runBridge(stub.url, [JSON.stringify(message)]);
  stub.server.close();
  assert.strictEqual(stub.seen.length, 1);
  return stub.seen[0];
}

async function test(name, fn) {
  try {
    await fn();
    process.stdout.write(`ok - ${name}\n`);
  } catch (error) {
    failures.push(name);
    process.stdout.write(`not ok - ${name}\n    ${error.message}\n`);
  }
}

async function main() {
  await test('forwards a request verbatim and returns the reply', async () => {
    const stub = await startStub((message) => ({
      jsonrpc: '2.0',
      id: message.id,
      result: { echoed: message.params },
    }));
    const { messages } = await runBridge(stub.url, [
      '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"cursor":"x"}}',
    ]);
    stub.server.close();

    assert.deepStrictEqual(messages, [
      { jsonrpc: '2.0', id: 1, result: { echoed: { cursor: 'x' } } },
    ]);
    assert.deepStrictEqual(stub.seen[0].message, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: { cursor: 'x' },
    });
  });

  await test('sends the key as a bearer token and nothing else', async () => {
    const stub = await startStub((message) => ({ jsonrpc: '2.0', id: message.id, result: {} }));
    const { stdout, stderr } = await runBridge(
      stub.url,
      ['{"jsonrpc":"2.0","id":1,"method":"ping"}'],
      { args: ['--verbose'] }
    );
    stub.server.close();

    assert.strictEqual(stub.seen[0].authorization, `Bearer ${FAKE_KEY}`);
    assert.ok(!stdout.includes(FAKE_KEY), 'key must never reach stdout');
    assert.ok(!stderr.includes(FAKE_KEY), 'key must never reach stderr');
  });

  await test('answers concurrent requests without serialising them', async () => {
    // The slow request is sent first. If the bridge processed messages one at a
    // time, the fast reply could not overtake it.
    const stub = await startStub(async (message) => {
      if (message.id === 'slow') await new Promise((r) => setTimeout(r, 250));
      return { jsonrpc: '2.0', id: message.id, result: {} };
    });
    const { messages } = await runBridge(stub.url, [
      '{"jsonrpc":"2.0","id":"slow","method":"tools/call"}',
      '{"jsonrpc":"2.0","id":"fast","method":"ping"}',
    ]);
    stub.server.close();

    assert.deepStrictEqual(
      messages.map((m) => m.id),
      ['fast', 'slow']
    );
  });

  await test('stays silent for a notification the server does not answer', async () => {
    const stub = await startStub(() => null);
    const { messages, code } = await runBridge(stub.url, [
      '{"jsonrpc":"2.0","method":"notifications/initialized"}',
    ]);
    stub.server.close();

    assert.deepStrictEqual(messages, []);
    assert.strictEqual(code, 0);
  });

  await test('answers a request whose transport fails instead of hanging', async () => {
    // Port 1 on loopback refuses connections, so fetch rejects.
    const { messages } = await runBridge('http://127.0.0.1:1/', [
      '{"jsonrpc":"2.0","id":7,"method":"tools/list"}',
    ]);

    assert.strictEqual(messages.length, 1);
    assert.strictEqual(messages[0].id, 7);
    assert.strictEqual(messages[0].error.code, -32603);
  });

  await test('sends legacy messages with the same headers as before', async () => {
    const stub = await startStub((message) => ({
      jsonrpc: '2.0',
      id: message.id,
      result: message.method === 'initialize' ? { protocolVersion: '2025-06-18' } : {},
    }));
    await runBridge(
      stub.url,
      [
        '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}',
        '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"email_read"}}',
        '{"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":"ui://x","_meta":{"progressToken":1}}}',
      ],
      { inOrder: true }
    );
    stub.server.close();

    const negotiated = { ...BASE_HEADERS, 'mcp-protocol-version': '2025-06-18' };
    assert.deepStrictEqual(
      stub.seen.map((request) => bridgeHeaders(request.headers)),
      [BASE_HEADERS, negotiated, negotiated]
    );
  });

  await test('reports a version of 1.1.0 or later in its User-Agent', async () => {
    // The server never treats an older bridge as modern.
    const [major, minor] = VERSION.split('.').map(Number);
    assert.ok(major > 1 || (major === 1 && minor >= 1), VERSION);
  });

  await test('copies the three headers from a modern message', async () => {
    for (const [method, params, name] of [
      ['tools/call', { name: 'email_read', arguments: {} }, 'email_read'],
      ['prompts/get', { name: 'triage' }, 'triage'],
      ['resources/read', { uri: 'ui://mcpemails/card.html' }, 'ui://mcpemails/card.html'],
    ]) {
      const message = modernRequest(1, method, params);
      const seen = await sendOne(message);
      assert.deepStrictEqual(bridgeHeaders(seen.headers), {
        ...BASE_HEADERS,
        'mcp-protocol-version': MODERN_VERSION,
        'mcp-method': method,
        'mcp-name': name,
      });
      assert.deepStrictEqual(seen.message, message);
    }
  });

  await test('sends no Mcp-Name for a modern method without a target', async () => {
    for (const method of ['server/discover', 'tools/list']) {
      const seen = await sendOne(modernRequest(1, method, { name: 'ignored' }));
      assert.deepStrictEqual(bridgeHeaders(seen.headers), {
        ...BASE_HEADERS,
        'mcp-protocol-version': MODERN_VERSION,
        'mcp-method': method,
      });
    }
  });

  await test('base64 encodes a name that is not header safe', async () => {
    // The first four expected values are the specification's own examples.
    for (const [name, header] of [
      ['Hello, 世界', '=?base64?SGVsbG8sIOS4lueVjA==?='],
      [' padded ', '=?base64?IHBhZGRlZCA=?='],
      ['line1\nline2', '=?base64?bGluZTEKbGluZTI=?='],
      ['=?base64?literal?=', '=?base64?PT9iYXNlNjQ/bGl0ZXJhbD89?='],
      ['trailing\t', `=?base64?${Buffer.from('trailing\t').toString('base64')}?=`],
      ['two words', 'two words'],
    ]) {
      const seen = await sendOne(modernRequest(1, 'tools/call', { name }));
      assert.strictEqual(seen.headers['mcp-name'], header, JSON.stringify(name));
    }
  });

  await test('base64 encodes a non-ASCII resource URI and leaves the body alone', async () => {
    const uri = 'file:///vedlegg/blåbær-📎.pdf';
    const message = modernRequest(1, 'resources/read', { uri });
    const seen = await sendOne(message);
    const match = /^=\?base64\?([A-Za-z0-9+/=]+)\?=$/.exec(seen.headers['mcp-name']);
    assert.ok(match, seen.headers['mcp-name']);
    assert.strictEqual(Buffer.from(match[1], 'base64').toString('utf8'), uri);
    assert.deepStrictEqual(seen.message, message);
  });

  await test('does not carry modern headers over to the next message', async () => {
    const stub = await startStub((message) => ({ jsonrpc: '2.0', id: message.id, result: {} }));
    await runBridge(
      stub.url,
      [
        JSON.stringify(modernRequest(1, 'tools/call', { name: 'email_read' })),
        '{"jsonrpc":"2.0","id":2,"method":"ping"}',
      ],
      { inOrder: true }
    );
    stub.server.close();

    assert.deepStrictEqual(bridgeHeaders(stub.seen[1].headers), BASE_HEADERS);
  });

  await test('passes a JSON-RPC error body on HTTP 400 and 404 through unchanged', async () => {
    for (const [status, error] of [
      [400, { code: -32022, message: 'Unsupported', data: { supported: ['2025-11-25'] } }],
      [400, { code: -32020, message: 'Header mismatch' }],
      [404, { code: -32601, message: 'Method not found: initialize' }],
    ]) {
      const body = { jsonrpc: '2.0', id: 9, error };
      const stub = await startStub(() => body, { status });
      const { messages } = await runBridge(stub.url, [
        JSON.stringify(modernRequest(9, 'server/discover')),
      ]);
      stub.server.close();

      assert.deepStrictEqual(messages, [body], `HTTP ${status}`);
    }
  });

  await test('rejects a malformed key without contacting the server', async () => {
    const { code, stderr } = await runBridge('http://127.0.0.1:1/', [], {
      env: { MCPEMAILS_API_KEY: 'mcpe_short' },
    });
    assert.strictEqual(code, 2);
    assert.ok(stderr.includes('not in the expected format'));
    assert.ok(!stderr.includes('mcpe_short'), 'must not echo the supplied secret');
  });

  await test('exits with usage when no key is configured', async () => {
    const { code, stderr } = await runBridge('http://127.0.0.1:1/', [], {
      env: { MCPEMAILS_API_KEY: '', MCPEMAILS_KEY: '' },
    });
    assert.strictEqual(code, 2);
    assert.ok(stderr.includes('No API key'));
  });

  await test('ignores a non-JSON line rather than crashing', async () => {
    const stub = await startStub((message) => ({ jsonrpc: '2.0', id: message.id, result: {} }));
    const { messages, code, stderr } = await runBridge(stub.url, [
      'this is not json',
      '{"jsonrpc":"2.0","id":1,"method":"ping"}',
    ]);
    stub.server.close();

    assert.strictEqual(code, 0);
    assert.strictEqual(messages.length, 1);
    assert.ok(stderr.includes('not valid JSON'));
    assert.ok(!stderr.includes('this is not json'), 'must not echo client input');
  });

  if (failures.length > 0) {
    process.stdout.write(`\n${failures.length} failing: ${failures.join(', ')}\n`);
    process.exit(1);
  }
  process.stdout.write('\nall tests passed\n');
}

void main();
