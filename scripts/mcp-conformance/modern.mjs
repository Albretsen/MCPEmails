// ---------------------------------------------------------------------------
// MODERN suite (2026-07-28): every rule in the contract, positive and negative.
// With --expect-modern=off it instead proves the flag is closed: server/discover
// answers "Method not found" and `_meta` requests get the legacy behaviour.
// ---------------------------------------------------------------------------

import {
  MODERN_VERSION,
  META_CLIENT_CAPS,
  META_SERVER_INFO,
  META_SUBSCRIPTION_ID,
  META_VERSION,
  NEW_CORS_HEADERS,
  SUPPORTED_VERSIONS,
  assert,
  assertEqual,
  assertError,
  modernMeta,
  send,
  sendModern,
  sentinel,
} from './lib.mjs';
import { pickInbox } from './legacy.mjs';

const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;
const OLD_BRIDGE_UA = 'mcpemails-stdio-bridge/1.0.4 node/24.0.0';
const NEW_BRIDGE_UA = 'mcpemails-stdio-bridge/1.1.0 node/24.0.0';
const PUBLIC_HOUR = ['public', 3_600_000];
const PRIVATE_5MIN = ['private', 300_000];

function noSession(res) {
  assertEqual(res.headers.get('mcp-session-id'), null, 'Mcp-Session-Id header');
}

/** The checks every modern result must pass. */
function modernResult(res, cache) {
  assertEqual(res.status, 200, `HTTP status (${res.text.slice(0, 300)})`);
  const result = res.json?.result;
  assert(result, `expected a result, got ${res.text.slice(0, 300)}`);
  assertEqual(result.resultType, 'complete', 'resultType');
  assertEqual(result._meta?.[META_SERVER_INFO]?.name, 'mcpemails', 'serverInfo name in _meta');
  assert(typeof result._meta[META_SERVER_INFO].version === 'string', 'serverInfo version');
  if (cache) assertEqual([result.cacheScope, result.ttlMs], cache, 'cacheScope and ttlMs');
  noSession(res);
  for (const message of res.events ?? []) {
    assert(message.method !== 'notifications/tools/list_changed', 'list_changed piggybacked on a modern response');
  }
  return result;
}

function isTodaysDiscoverRefusal(res) {
  assertEqual(res.status, 200, `HTTP status (${res.text.slice(0, 200)})`);
  assertEqual(res.json?.error?.code, -32601, `error code (${res.text.slice(0, 200)})`);
  assertEqual(res.json.error.message, 'Method not found: server/discover', 'message');
}

export async function runModernOff(config, reporter) {
  const check = (name, fn) => reporter.check(name, fn);
  reporter.section('MODERN flag closed (--expect-modern=off)');
  console.log('  note  before the deploy, staging answers server/discover (files extension on), so the two discover checks fail');

  await check('server/discover with modern _meta: 200 -32601, as today', async () => {
    isTodaysDiscoverRefusal(await sendModern(config, 'server/discover'));
  });
  await check('server/discover without _meta: 200 -32601', async () => {
    isTodaysDiscoverRefusal(await send(config, { method: 'server/discover' }));
  });
  await check('tools/list with modern _meta is answered the legacy way', async () => {
    const res = await sendModern(config, 'tools/list');
    assertEqual(res.status, 200, 'HTTP status');
    const result = res.json.result;
    assert(result.tools.length > 0, 'no tools');
    assert(!('resultType' in result) && !('ttlMs' in result) && !('cacheScope' in result), 'modern fields present');
  });
  await check('ping with modern _meta still works', async () => {
    const res = await sendModern(config, 'ping');
    assertEqual([res.status, res.json?.result], [200, {}], 'ping');
  });
  await check('modern _meta with wrong headers is ignored', async () => {
    const res = await sendModern(config, 'tools/list', {}, { headers: { 'mcp-method': 'ping' } });
    assertEqual(res.status, 200, 'HTTP status');
    assert(res.json.result?.tools, 'no tools');
  });
}

export async function runModern(config, reporter, { db } = {}) {
  const check = (name, fn) => reporter.check(name, fn);
  const inboxId = await pickInbox(config);
  const call = (name, args) => ({ name, arguments: args });
  const m = (method, params, options) => sendModern(config, method, params, options);

  reporter.section('MODERN server/discover');
  let instructions = null;
  await check('discover: shape, versions, capabilities, caching', async () => {
    const res = await m('server/discover');
    const result = modernResult(res, ['private', 3_600_000]);
    assertEqual([...result.supportedVersions].sort(), [...SUPPORTED_VERSIONS].sort(), 'supportedVersions');
    assertEqual(result.capabilities?.tools?.listChanged, false, 'tools.listChanged');
    assert(result.capabilities.prompts, 'no prompts capability');
    assert(result.capabilities.resources, 'no resources capability');
    assert(typeof result.instructions === 'string' && result.instructions.length > 0, 'no instructions');
    instructions = result.instructions;
    assert(!('serverInfo' in result), 'serverInfo must sit in _meta, not at the top level');
    const extensions = Object.keys(result.capabilities.extensions ?? {});
    return `${res.ms} ms; extensions: ${extensions.join(', ') || 'none'}`;
  });
  await check('discover: fast (under 3 s)', async () => {
    const times = [];
    for (let i = 0; i < 3; i++) times.push((await m('server/discover')).ms);
    assert(Math.min(...times) < 3000, `slowest of the fast path: ${times.join(', ')} ms`);
    return `${times.join(', ')} ms`;
  });
  await check('discover: OpenAI client gets its own instructions', async () => {
    const result = modernResult(await m('server/discover', {}, { clientName: 'openai-mcp' }));
    assert(result.instructions !== instructions, 'same instructions as a generic client');
  });

  reporter.section('MODERN lists, reads and calls');
  let defaultTools = null;
  await check('tools/list: private 300000, deterministic order', async () => {
    const first = modernResult(await m('tools/list'), PRIVATE_5MIN);
    const second = modernResult(await m('tools/list'), PRIVATE_5MIN);
    assert(first.tools.length > 0, 'no tools');
    defaultTools = first.tools.map((t) => t.name);
    assertEqual(second.tools.map((t) => t.name), defaultTools, 'tool order');
  });
  await check('tools/list: listing follows this request clientInfo only', async () => {
    const openai = modernResult(await m('tools/list', {}, { clientName: 'openai-mcp' })).tools.map((t) => t.name);
    assert(JSON.stringify(openai) !== JSON.stringify(defaultTools), 'OpenAI client got the default listing');
    const again = modernResult(await m('tools/list')).tools.map((t) => t.name);
    assertEqual(again, defaultTools, 'default client after an OpenAI request');
  });

  let promptName = null;
  await check('prompts/list: private 300000', async () => {
    promptName = modernResult(await m('prompts/list'), PRIVATE_5MIN).prompts[0]?.name ?? null;
  });
  await check('prompts/get', async () => {
    assert(promptName, 'no prompt to get');
    modernResult(await m('prompts/get', { name: promptName, arguments: {} }));
  });
  let resourceUri = null;
  await check('resources/list: private 300000', async () => {
    // The listing varies by caller. Only the versioned UI resource is public.
    const listing = modernResult(await m('resources/list'));
    resourceUri = listing.resources.find(r => r.uri.startsWith('ui://mcpemails/review-card.'))?.uri ?? null;
    assertEqual([listing.cacheScope, listing.ttlMs], PRIVATE_5MIN, 'cacheScope and ttlMs');
  });
  await check('resources/templates/list: public 3600000', async () => {
    modernResult(await m('resources/templates/list'), PUBLIC_HOUR);
  });
  await check('resources/read: public 3600000', async () => {
    assert(resourceUri, 'no resource to read');
    modernResult(await m('resources/read', { uri: resourceUri }), PUBLIC_HOUR);
  });
  await check('resources/read unknown: -32602', async () => {
    const res = await m('resources/read', { uri: 'ui://mcpemails/conformance-missing' });
    assertEqual(res.json?.error?.code, -32602, `error code (${res.text.slice(0, 200)})`);
  });

  const calls = [
    ['inbox_list', {}],
    ['email_read', { action: 'list', inbox_id: inboxId, limit: 3 }],
    ['email_read', { action: 'search', inbox_id: inboxId, subject: 'zz-conformance-no-such-subject', limit: 3 }],
    ['folder_list', { inbox_id: inboxId }],
  ];
  for (const [name, args] of calls) {
    await check(`tools/call ${name}${args.action ? ` ${args.action}` : ''}`, async () => {
      const result = modernResult(await m('tools/call', call(name, args)));
      assert(!result.isError, `tool error: ${result.content?.[0]?.text?.slice(0, 200)}`);
    });
  }

  reporter.section('MODERN _meta validation (-32602, HTTP 400)');
  const badMeta = [
    ['clientCapabilities missing', { [META_VERSION]: MODERN_VERSION }],
    ['clientCapabilities a string', { [META_VERSION]: MODERN_VERSION, [META_CLIENT_CAPS]: 'none' }],
    ['clientCapabilities an array', { [META_VERSION]: MODERN_VERSION, [META_CLIENT_CAPS]: [] }],
    ['clientCapabilities null', { [META_VERSION]: MODERN_VERSION, [META_CLIENT_CAPS]: null }],
  ];
  for (const [name, meta] of badMeta) {
    await check(name, async () => assertError(await m('tools/list', {}, { meta }), 400, -32602));
  }
  await check('clientInfo is optional', async () => {
    modernResult(await m('tools/list', {}, { meta: { [META_VERSION]: MODERN_VERSION, [META_CLIENT_CAPS]: {} } }));
  });

  reporter.section('MODERN request headers (-32020, HTTP 400)');
  const mismatch = (name, method, params, headers) =>
    check(name, async () => assertError(await m(method, params, { headers }), 400, HEADER_MISMATCH));
  await mismatch('MCP-Protocol-Version missing', 'tools/list', {}, { 'mcp-protocol-version': null });
  await mismatch('MCP-Protocol-Version differs from _meta', 'tools/list', {}, { 'mcp-protocol-version': '2025-11-25' });
  await mismatch('Mcp-Method missing', 'tools/list', {}, { 'mcp-method': null });
  await mismatch('Mcp-Method wrong', 'tools/list', {}, { 'mcp-method': 'prompts/list' });
  await mismatch('Mcp-Method value is case-sensitive', 'tools/list', {}, { 'mcp-method': 'Tools/List' });
  const named = [
    ['tools/call', call('inbox_list', {}), 'inbox_list'],
    ['resources/read', { uri: resourceUri ?? 'ui://mcpemails/x' }, resourceUri ?? 'ui://mcpemails/x'],
    ['prompts/get', { name: promptName ?? 'x', arguments: {} }, promptName ?? 'x'],
  ];
  for (const [method, params, value] of named) {
    await mismatch(`${method}: Mcp-Name missing`, method, params, { 'mcp-name': null });
    await mismatch(`${method}: Mcp-Name wrong`, method, params, { 'mcp-name': 'something-else' });
    await mismatch(`${method}: Mcp-Name wrong case`, method, params, { 'mcp-name': value.toUpperCase() });
    await check(`${method}: Mcp-Name base64 sentinel accepted`, async () => {
      modernResult(await m(method, params, { headers: { 'mcp-name': sentinel(value) } }));
    });
    await mismatch(`${method}: base64 of another value`, method, params, { 'mcp-name': sentinel('something-else') });
  }
  await mismatch('invalid base64 inside the sentinel', 'tools/call', call('inbox_list', {}), { 'mcp-name': '=?base64?!!!?=' });
  await mismatch('sentinel markers are case-sensitive', 'tools/call', call('inbox_list', {}), {
    'mcp-name': sentinel('inbox_list').replace('=?base64?', '=?BASE64?'),
  });
  await check('non-ASCII uri sent base64 is not a header mismatch', async () => {
    const res = await m('resources/read', { uri: 'ui://mcpemails/ünknown-ø' });
    assertEqual(res.json?.error?.code, -32602, `error code (${res.text.slice(0, 200)})`);
  });

  reporter.section('MODERN protocol version (-32022, HTTP 400)');
  for (const version of ['1900-01-01', '2025-11-25', '2027-03-30']) {
    await check(`_meta version ${version}`, async () => {
      const res = await m('tools/list', {}, { version });
      assertError(res, 400, UNSUPPORTED_VERSION);
      assertEqual([...(res.json.error.data?.supported ?? [])].sort(), [...SUPPORTED_VERSIONS].sort(), 'data.supported');
      assertEqual(res.json.error.data.requested, version, 'data.requested');
    });
  }

  reporter.section('MODERN removed methods (HTTP 404, -32601)');
  for (const method of ['initialize', 'ping', 'conformance/no-such-method']) {
    await check(method, async () => assertError(await m(method), 404, -32601));
  }

  reporter.section('MODERN subscriptions/listen');
  for (const [label, id] of [['numeric id', 7001], ['string id', 'sub-conformance']]) {
    await check(`acknowledge, complete, close (${label})`, async () => {
      const res = await m(
        'subscriptions/listen',
        { notifications: { toolsListChanged: true, resourceSubscriptions: ['ui://mcpemails/x'] } },
        { id, timeoutMs: 15_000 },
      );
      assertEqual(res.status, 200, `HTTP status (${res.text.slice(0, 300)})`);
      assert(res.contentType.includes('text/event-stream'), `content type ${res.contentType}`);
      // X-Accel-Buffering is not asserted here: the Supabase gateway removes it,
      // even on a direct call (checked on staging 2026-12-07). The server sets
      // it, which web-ingress.test.ts covers.
      noSession(res);
      assertEqual(res.events.length, 2, 'number of SSE messages');
      const [ack, done] = res.events;
      assertEqual(ack.method, 'notifications/subscriptions/acknowledged', 'first message');
      assert(ack.id === undefined, 'the acknowledgement must be a notification');
      assertEqual(ack.params?.notifications, {}, 'accepted filter');
      assertEqual(ack.params?._meta?.[META_SUBSCRIPTION_ID], id, 'ack subscriptionId');
      assertEqual(done.id, id, 'completion id');
      assertEqual(done.result?.resultType, 'complete', 'resultType');
      assertEqual(done.result?._meta?.[META_SUBSCRIPTION_ID], id, 'result subscriptionId');
      assertEqual(done.result?._meta?.[META_SERVER_INFO]?.name, 'mcpemails', 'serverInfo');
    });
  }

  reporter.section('MODERN sessions, notifications, auth, CORS');
  await check('Mcp-Session-Id and Last-Event-ID are ignored and not echoed', async () => {
    modernResult(await m('tools/list', {}, { headers: { 'mcp-session-id': 's1.forged.id', 'last-event-id': '42' } }));
  });
  await check('notification: 202, no body', async () => {
    const res = await m('notifications/cancelled', { requestId: 1 }, { notification: true });
    assertEqual([res.status, res.text], [202, ''], 'acknowledgement');
  });
  const sameAsLegacy = async (name, method, params, options, expectedStatus) => {
    await check(name, async () => {
      const modern = await m(method, params, options);
      const legacy = await send(config, { method, params, ...options, id: modern.id });
      assertEqual(modern.status, expectedStatus, 'HTTP status');
      assertEqual(modern.status, legacy.status, 'status matches legacy');
      assertEqual(modern.text, legacy.text, 'body matches legacy');
      assertEqual(modern.headers.get('www-authenticate'), legacy.headers.get('www-authenticate'), 'challenge matches legacy');
    });
  };
  await sameAsLegacy('no auth: 401 as today', 'tools/list', {}, { key: null }, 401);
  await sameAsLegacy('unknown key: 401 as today', 'tools/list', {}, { key: `mcpe_${'0'.repeat(64)}` }, 401);
  if (config.narrowKey) {
    await sameAsLegacy(
      'insufficient scope: 403 as today',
      'tools/call',
      call('draft_list', { inbox_id: inboxId }),
      { key: config.narrowKey },
      403,
    );
  } else reporter.skip('insufficient scope: 403', 'no read-only key supplied');
  reporter.skip('rate limit: 429 shape', 'would need hundreds of requests; covered by unit tests, not here');
  await check('GET and DELETE answer 405', async () => {
    for (const httpMethod of ['GET', 'DELETE']) {
      assertEqual((await send(config, { httpMethod })).status, 405, httpMethod);
    }
  });
  await check('CORS preflight allows the new request headers', async () => {
    const res = await send(config, { httpMethod: 'OPTIONS', key: null, headers: { origin: 'https://conformance.example' } });
    const allowed = (res.headers.get('access-control-allow-headers') ?? '').toLowerCase().split(',').map((s) => s.trim());
    const missing = NEW_CORS_HEADERS.filter((h) => !allowed.includes(h));
    assertEqual(missing, [], 'missing allow-headers');
  });

  reporter.section('MODERN flag gating');
  await check('stdio bridge below 1.1.0 is never modern', async () => {
    const res = await m('server/discover', {}, { headers: { 'user-agent': OLD_BRIDGE_UA, 'mcp-method': null } });
    isTodaysDiscoverRefusal(res);
  });
  await check('stdio bridge 1.1.0 may be modern', async () => {
    modernResult(await m('server/discover', {}, { headers: { 'user-agent': NEW_BRIDGE_UA } }));
  });
  if (config.gatedUserAgent) {
    await check(`client outside the MCP_MODERN list (${config.gatedUserAgent}) is refused`, async () => {
      isTodaysDiscoverRefusal(await m('server/discover', {}, { headers: { 'user-agent': config.gatedUserAgent } }));
    });
  }
  await check('legacy initialize still works for a modern-enabled caller', async () => {
    const res = await send(config, {
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'mcpemails-conformance', version: '1' } },
    });
    assertEqual(res.status, 200, 'HTTP status');
    assert(res.json.result?.protocolVersion, 'no protocolVersion');
    assert(!('resultType' in res.json.result), 'legacy result carries resultType');
  });

  reporter.section('MODERN client statistics');
  if (db && config.keyId) {
    for (const method of ['server/discover', 'tools/list']) {
      await check(`${method} records clientInfo in mcp_client_capabilities`, async () => {
        const name = `conformance-stats-${method.replace('/', '-')}`;
        modernResult(await m(method, {}, { meta: modernMeta(config, { clientName: name }) }));
        let rows = [];
        for (let attempt = 0; attempt < 5; attempt++) {
          rows = await db(
            `mcp_client_capabilities?api_key_id=eq.${config.keyId}&client_name=eq.${name}&select=client_name,protocol_version`,
          );
          if (rows.length) break;
          await new Promise((r) => setTimeout(r, 1000));
        }
        assert(rows.length > 0, 'no row for this client name');
        assertEqual(rows[0].protocol_version, MODERN_VERSION, 'protocol_version');
      });
    }
  } else reporter.skip('mcp_client_capabilities rows', 'needs a key created by keys.mjs and the staging env file');
}
