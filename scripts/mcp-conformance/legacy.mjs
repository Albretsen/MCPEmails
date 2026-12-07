// ---------------------------------------------------------------------------
// LEGACY suite: every handshake-era behaviour, recorded as normalised
// snapshots. The contract says legacy requests must be unchanged byte for byte,
// so the snapshot taken before a deploy is compared with one taken after.
// ---------------------------------------------------------------------------

import { LEGACY_VERSIONS, assert, assertEqual, record, send } from './lib.mjs';

const NO_MATCH = 'zz-conformance-no-such-subject';

/** The inbox the read-only calls use: staging-b@ holds the seeded corpus. */
export async function pickInbox(config) {
  const res = await send(config, { method: 'tools/call', params: { name: 'inbox_list', arguments: {} } });
  const block = res.json?.result?.content?.find((c) => c.type === 'text');
  assert(block, `inbox_list returned no content (HTTP ${res.status})`);
  const parsed = JSON.parse(block.text);
  const inboxes = parsed.inboxes ?? parsed;
  const inbox = inboxes.find((i) => /^staging-b@/.test(i.email_address ?? i.email ?? '')) ?? inboxes[0];
  assert(inbox, 'inbox_list returned no inbox');
  return inbox.inbox_id ?? inbox.id;
}

export async function runLegacy(config, reporter, cases) {
  const add = async (name, options, verify) => {
    await reporter.check(name, async () => {
      const res = await send(config, options);
      cases[`legacy/${name}`] = record(res, options.method);
      await verify?.(res);
    });
    return null;
  };
  const ok = (res) => {
    assertEqual(res.status, 200, 'HTTP status');
    assert(res.json?.result !== undefined, `expected a result, got ${res.text.slice(0, 200)}`);
  };
  const rpcError = (status, code) => (res) => {
    assertEqual([res.status, res.json?.error?.code], [status, code], 'HTTP status and error code');
  };

  const inboxId = await pickInbox(config);

  for (const version of LEGACY_VERSIONS) {
    reporter.section(`LEGACY ${version}`);
    let sessionId = null;
    const headers = () => ({
      // The version header only exists from 2025-06-18.
      ...(version >= '2025-06-18' ? { 'mcp-protocol-version': version } : {}),
      ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
    });
    const step = (name, options, verify) => add(`${version}/${name}`, { headers: headers(), ...options }, verify);

    await step(
      'initialize',
      {
        method: 'initialize',
        headers: {},
        params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'mcpemails-conformance', version: '1.0.0' } },
      },
      (res) => {
        ok(res);
        sessionId = res.headers.get('mcp-session-id');
        assert(typeof res.json.result.protocolVersion === 'string', 'no protocolVersion');
        assert(!('resultType' in res.json.result), 'legacy result carries resultType');
      },
    );
    await step('notifications/initialized', { method: 'notifications/initialized', notification: true }, (res) => {
      assertEqual([res.status, res.text], [202, ''], 'notification acknowledgement');
    });
    await step('ping', { method: 'ping' }, ok);

    let resourceUri = null;
    let promptName = null;
    await step('tools/list', { method: 'tools/list' }, (res) => {
      ok(res);
      assert(res.json.result.tools.length > 0, 'no tools');
      assert(!('ttlMs' in res.json.result), 'legacy tools/list carries ttlMs');
    });
    await step('resources/list', { method: 'resources/list' }, (res) => {
      ok(res);
      resourceUri = res.json.result.resources[0]?.uri ?? null;
    });
    await step('resources/templates/list', { method: 'resources/templates/list' }, ok);
    if (resourceUri) await step('resources/read', { method: 'resources/read', params: { uri: resourceUri } }, ok);
    await step(
      'resources/read unknown',
      { method: 'resources/read', params: { uri: 'ui://mcpemails/conformance-missing' } },
      rpcError(200, -32002),
    );
    await step('prompts/list', { method: 'prompts/list' }, (res) => {
      ok(res);
      promptName = res.json.result.prompts[0]?.name ?? null;
    });
    if (promptName) await step('prompts/get', { method: 'prompts/get', params: { name: promptName, arguments: {} } });
    await step('prompts/get unknown', { method: 'prompts/get', params: { name: 'conformance-missing' } }, (res) => {
      assert(res.json?.error, 'expected an error');
    });

    const call = (name, args) => ({ method: 'tools/call', params: { name, arguments: args } });
    const succeeded = (res) => {
      ok(res);
      assert(!res.json.result.isError, `tool error: ${res.json.result.content?.[0]?.text?.slice(0, 200)}`);
    };
    await step('tools/call inbox_list', call('inbox_list', {}), succeeded);
    await step('tools/call email_read list', call('email_read', { action: 'list', inbox_id: inboxId, limit: 3 }), succeeded);
    await step(
      'tools/call email_read search',
      call('email_read', { action: 'search', inbox_id: inboxId, subject: NO_MATCH, limit: 3 }),
      succeeded,
    );
    await step('tools/call folder_list', call('folder_list', { inbox_id: inboxId }), succeeded);
    await step('tools/call unknown tool', call('conformance_no_such_tool', {}));
    await step('unknown method', { method: 'conformance/no-such-method' }, rpcError(200, -32601));
  }

  reporter.section('LEGACY transport, headers, auth');
  await add('version header unsupported', { method: 'tools/list', headers: { 'mcp-protocol-version': '1900-01-01' } }, rpcError(400, -32600));
  await add('version header malformed', { method: 'tools/list', headers: { 'mcp-protocol-version': 'banana' } }, rpcError(400, -32600));
  await add('version header absent', { method: 'ping' }, ok);
  // No `_meta`, so still legacy even though the header names the new revision.
  await add('2026-07-28 header without _meta: tools/list', { method: 'tools/list', headers: { 'mcp-protocol-version': '2026-07-28' } }, ok);
  await add('2026-07-28 header without _meta: ping', { method: 'ping', headers: { 'mcp-protocol-version': '2026-07-28' } }, ok);
  await add(
    '2026-07-28 header without _meta: resources/read unknown',
    { method: 'resources/read', params: { uri: 'ui://mcpemails/conformance-missing' }, headers: { 'mcp-protocol-version': '2026-07-28' } },
    rpcError(200, -32002),
  );

  const status = (expected) => (res) => assertEqual(res.status, expected, 'HTTP status');
  const unknownKey = `mcpe_${'0'.repeat(64)}`;
  await add('no auth', { method: 'tools/list', key: null }, status(401));
  await add('no auth notification', { method: 'notifications/initialized', key: null, notification: true }, status(401));
  await add('unknown key', { method: 'tools/list', key: unknownKey }, status(401));
  await add('unknown key tools/call', { method: 'tools/call', params: { name: 'inbox_list', arguments: {} }, key: unknownKey }, status(401));
  await add('malformed key', { method: 'tools/list', key: 'not-a-key' }, status(401));
  if (config.narrowKey) {
    await add(
      'insufficient scope',
      { method: 'tools/call', params: { name: 'draft_list', arguments: { inbox_id: inboxId } }, key: config.narrowKey },
      status(403),
    );
    await add('narrow key tools/list', { method: 'tools/list', key: config.narrowKey }, ok);
  } else {
    reporter.skip('insufficient scope', 'no read-only key supplied');
  }
  await add('invalid JSON', { body: '{', method: 'ping' }, status(400));
  await add('invalid envelope', { body: '{"hello":1}', method: 'ping' });
  await add('GET', { httpMethod: 'GET' }, status(405));
  await add('DELETE', { httpMethod: 'DELETE' }, status(405));
  await add(
    'CORS preflight',
    {
      httpMethod: 'OPTIONS',
      key: null,
      headers: {
        origin: 'https://conformance.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization, content-type, mcp-protocol-version',
      },
    },
    (res) => {
      assertEqual(res.status, 204, 'HTTP status');
      assertEqual(res.headers.get('access-control-allow-origin'), '*', 'allow-origin');
    },
  );

  // Last on purpose: the OpenAI handshake changes which listing this key gets
  // until the next initialize.
  const handshake = (name) => ({
    method: 'initialize',
    params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name, version: '1.0.0' } },
  });
  await add('openai client initialize', handshake('openai-mcp'), ok);
  await add('openai client tools/list', { method: 'tools/list' }, ok);
  await add('after openai: default initialize', handshake('mcpemails-conformance'), ok);
  await add('after openai: default tools/list', { method: 'tools/list' }, ok);
}
