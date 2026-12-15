// Run after deploying web and all six functions. No mailbox content, tokens,
// URLs containing keys, or full provider errors are printed, even on failure.
// The cross-region probes have no Authorization header, query key or body.
import { DEFAULT_STAGING_ENV, readEnvFile, STAGING_SUPABASE_REF } from './staging-lib.mjs';
import { DEFAULT_URL, DEFAULT_USER_AGENT, parseSse, assertReadOnlyCall } from './mcp-conformance/lib.mjs';

const eu = 'eu-central-1';
const us = 'us-east-1';
const functions = {
  'mcp-server': 405,
  'client-api': 404,
  'attachment-extract': 405,
  'outlook-token-refresh': 405,
  'system-notify': 401,
  'synthetic-monitor': 401,
};

function check(ok, reason) {
  if (!ok) throw new Error(reason);
}

async function request(label, url, options = {}, expectWebRejection = false) {
  const response = await fetch(url, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(45_000),
  }).catch(() => { throw new Error(label + ' network failure or redirect'); });
  const region = response.headers.get('x-sb-edge-region');
  console.log(label, response.status, region ?? 'missing region');
  if (expectWebRejection) {
    check(response.status === 404 && !region && !response.headers.has('sb-project-ref'), label + ' reached upstream');
  } else {
    check(response.headers.get('sb-project-ref') === STAGING_SUPABASE_REF, label + ' missing or incorrect project');
  }
  return { response, region };
}

async function expectDenied(response) {
  const data = await response.json().catch(() => null);
  check(response.status === 503 && data?.error === 'eu_region_unavailable', 'Expected region guard refusal');
}

async function probe(name, status) {
  const url = `https://${STAGING_SUPABASE_REF}.supabase.co/functions/v1/${name}`;
  const normal = await request(name + ' EU', url, { headers: { 'x-region': eu } });
  check(normal.region === eu && normal.response.status === status, name + ' expected EU handler');
  const blocked = await request(name + ' US', url, { headers: { 'x-region': us } });
  check(blocked.region === us, name + ' non-EU probe did not reach test region');
  await expectDenied(blocked.response);
}

async function rpc(key, name, params, listingClient) {
  const method = params ? 'tools/call' : 'tools/list';
  if (params) assertReadOnlyCall(params);
  // The modern protocol chooses the listing from this request. Do not
  // initialize a new session or change the seed key's stored client.
  const version = '2026-07-28';
  const listing = listingClient && {
    _meta: {
      'io.modelcontextprotocol/protocolVersion': version,
      'io.modelcontextprotocol/clientInfo': { name: listingClient, version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': {
        extensions: { 'io.modelcontextprotocol/files': { upload: {}, download: {} } },
      },
    },
  };
  const { response, region } = await request(name, DEFAULT_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'user-agent': DEFAULT_USER_AGENT,
      ...(listing ? { 'mcp-protocol-version': version, 'mcp-method': method } : {}),
      authorization: 'Bearer ' + key,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: listing || params }),
  });
  check(response.ok && region === eu, name + ' expected success in Frankfurt');
  const body = await response.text();
  try {
    const rpc = response.headers.get('content-type')?.includes('text/event-stream')
      ? parseSse(body).find(event => event.id === 1)
      : JSON.parse(body);
    if (rpc.result.isError) throw new Error();
    if (method === 'tools/list') return rpc.result.tools;
    return JSON.parse(rpc.result.content.find(block => block.type === 'text').text);
  } catch {
    throw new Error(name + ' invalid or failed tool result');
  }
}

function call(key, name, args = {}) {
  return rpc(key, name, { name, arguments: args });
}

async function checkRestrictions(key) {
  for (const [method, path] of [['GET', 'test'], ['POST', 'dispatch']]) {
    const url = `https://${STAGING_SUPABASE_REF}.supabase.co/functions/v1/client-api/push/${path}`;
    const { response, region } = await request('Unavailable push ' + path, url, {
      method, headers: { 'x-region': eu },
    });
    check(region === eu && response.status === 404, 'Push endpoint unexpectedly available');
  }
  checkListing(await rpc(key, 'Restricted tools/list'));
  for (const [client, expected] of [['mcpemails-conformance', 'email_compose'], ['openai-mcp', 'email_send']]) {
    const tools = await rpc(key, 'Restricted tools/list ' + client, undefined, client);
    checkListing(tools);
    check(tools.some(tool => tool.name === expected), 'Expected ' + expected + ' in ' + client + ' listing');
  }
}

function checkListing(tools) {
  check(Array.isArray(tools) && tools.some(tool => tool.name === 'inbox_list'), 'Missing standard mailbox tools');
  check(!tools.some(tool => ['email_save_to_cloud', 'draft_upload_link'].includes(tool.name)), 'Export tool advertised');
  for (const tool of tools) {
    const input = JSON.stringify(tool.inputSchema ?? {});
    check(!input.includes('"upload_id"') && !input.includes('"upload_link"') && !input.includes('"x-mcp-file"'), 'Upload input available');
    check(!Object.hasOwn(tool.inputSchema?.properties ?? {}, 'files') &&
      !Object.hasOwn(tool._meta ?? {}, 'openai/fileParams'), 'External shared file input available');
  }
}

async function verify() {
  const checks = await Promise.allSettled(Object.entries(functions).map(([name, status]) => probe(name, status)));
  for (const result of checks) {
    if (result.status === 'rejected') throw result.reason;
  }
  const web = await request('Web OPTIONS', DEFAULT_URL, { method: 'OPTIONS' });
  check(web.region === eu && web.response.ok, 'Web must select Frankfurt before any authenticated check');
  for (const [label, url, headers] of [
    ['Web header override', DEFAULT_URL, { 'x-region': us }],
    ['Web query override', DEFAULT_URL + '?forceFunctionRegion=' + us, {}],
  ]) {
    await request(label, url, { headers }, true);
  }
  const env = readEnvFile(DEFAULT_STAGING_ENV);
  check(env.SUPABASE_PROJECT_REF === STAGING_SUPABASE_REF && env.STAGING_API_KEY_PRO, 'Missing staging seed configuration');
  await checkRestrictions(env.STAGING_API_KEY_PRO);
  const { inboxes } = await call(env.STAGING_API_KEY_PRO, 'inbox_list');
  const inbox = inboxes?.find(item => item.email_address === 'staging-b@mcpemails.com');
  check(inbox?.inbox_id, 'Missing synthetic inbox');
  const { folders } = await call(env.STAGING_API_KEY_PRO, 'folder_list', { inbox_id: inbox.inbox_id });
  check(folders?.length > 0, 'No folders on synthetic inbox');
  console.log('EU staging checks passed. No messages read or sent.');
}

verify().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
