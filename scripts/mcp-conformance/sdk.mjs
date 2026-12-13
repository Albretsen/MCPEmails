// ---------------------------------------------------------------------------
// Real SDK clients: connect, list tools, call one read-only tool.
//   v1: @modelcontextprotocol/sdk 1.x (handshake only)
//   v2: @modelcontextprotocol/client 2.x, versionNegotiation legacy and auto
// The two handshake clients are snapshotted; "auto" is asserted against
// --expect-modern, because it is the one that is meant to change.
// ---------------------------------------------------------------------------

import { MODERN_VERSION, assert, assertEqual, toolResultShape } from './lib.mjs';

const SETUP_HINT = 'Run: npm install --prefix scripts/mcp-conformance --no-workspaces --no-package-lock';

async function load() {
  try {
    return {
      v1: {
        Client: (await import('@modelcontextprotocol/sdk/client/index.js')).Client,
        Transport: (await import('@modelcontextprotocol/sdk/client/streamableHttp.js')).StreamableHTTPClientTransport,
      },
      v2: await import('@modelcontextprotocol/client'),
    };
  } catch (error) {
    throw new Error(`SDK packages are not installed (${error.code ?? error.message}). ${SETUP_HINT}`);
  }
}

/** Records "method status" for every HTTP exchange the SDK makes. */
function recordingFetch(trace) {
  return async (input, init) => {
    const response = await fetch(input, init);
    let method = init?.method ?? 'GET';
    try {
      method = JSON.parse(init.body).method;
    } catch {
      // GET or DELETE
    }
    trace.push(`${method} ${response.status}`);
    return response;
  };
}

export async function runSdk(config, reporter, cases, { expectModern }) {
  reporter.section('SDK clients');
  const { v1, v2 } = await load();

  const connect = async ({ Client, Transport, options }) => {
    const trace = [];
    const client = new Client({ name: 'mcpemails-conformance', version: '1.0.0' }, options);
    const transport = new Transport(new URL(config.url), {
      fetch: recordingFetch(trace),
      requestInit: { headers: { Authorization: `Bearer ${config.key}`, 'User-Agent': config.userAgent } },
    });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      assert(tools.length > 0, 'no tools');
      const result = await client.callTool({ name: 'inbox_list', arguments: {} });
      assert(!result.isError, `tool error: ${result.content?.[0]?.text?.slice(0, 200)}`);
      return {
        negotiated: client.getNegotiatedProtocolVersion?.() ?? transport.protocolVersion,
        serverName: client.getServerVersion()?.name,
        tools: tools.map((t) => t.name),
        call: toolResultShape(result),
        trace,
      };
    } catch (error) {
      throw new Error(`${error.message} [${trace.join(', ')}]`);
    } finally {
      await client.close().catch(() => {});
    }
  };

  const snapshot = (id, { trace, call, ...stable }) => {
    // Compare only what the client saw: the SDK adds _meta of its own to results.
    cases[`sdk/${id}`] = { ...stable, call };
  };

  await reporter.check('v1 SDK client', async () => {
    const seen = await connect(v1);
    snapshot('v1', seen);
    assert(seen.negotiated < MODERN_VERSION, `negotiated ${seen.negotiated}`);
    return `negotiated ${seen.negotiated}, ${seen.tools.length} tools`;
  });
  await reporter.check('v2 client, legacy negotiation', async () => {
    const seen = await connect({ Client: v2.Client, Transport: v2.StreamableHTTPClientTransport, options: { versionNegotiation: { mode: 'legacy' } } });
    snapshot('v2-legacy', seen);
    assert(seen.negotiated < MODERN_VERSION, `negotiated ${seen.negotiated}`);
    assert(!seen.trace.some((t) => t.startsWith('server/discover')), 'legacy mode probed server/discover');
    return `negotiated ${seen.negotiated}, ${seen.tools.length} tools`;
  });
  await reporter.check(`v2 client, auto negotiation (expect ${expectModern ? 'modern' : 'fallback'})`, async () => {
    const seen = await connect({ Client: v2.Client, Transport: v2.StreamableHTTPClientTransport, options: { versionNegotiation: { mode: 'auto' } } });
    if (expectModern) {
      assertEqual(seen.negotiated, MODERN_VERSION, `negotiated version [${seen.trace.join(', ')}]`);
      assert(!seen.trace.some((t) => t.startsWith('initialize')), `sent initialize [${seen.trace.join(', ')}]`);
    } else {
      assert(seen.negotiated < MODERN_VERSION, `negotiated ${seen.negotiated} [${seen.trace.join(', ')}]`);
    }
    return `negotiated ${seen.negotiated}; ${seen.trace.join(', ')}`;
  });
}
