// ---------------------------------------------------------------------------
// Web surfaces that arrive with the new web deploy: Server Card, AI Catalog and
// the OAuth `iss` metadata flag. All of these FAIL before that deploy.
// ---------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

import { MODERN_VERSION, SUPPORTED_VERSIONS, assert, assertEqual } from './lib.mjs';

const serverJson = JSON.parse(readFileSync(new URL('../../server.json', import.meta.url), 'utf8'));

export async function runWeb(config, reporter, { cardModern }) {
  const origin = new URL(config.url).origin;
  const cardUrl = `${origin}/api/mcp/server-card`;
  reporter.section('WEB (new surfaces: these are EXPECTED TO FAIL before the web deploy)');

  const getJson = async (url, init) => {
    const response = await fetch(url, { redirect: 'manual', ...init });
    const text = await response.text();
    assertEqual(response.status, 200, `${url} status`);
    return { response, body: JSON.parse(text) };
  };

  const discoveryDocument = async (url, mediaType) => {
    const { response, body } = await getJson(url);
    assertEqual(response.headers.get('content-type')?.split(';')[0], mediaType, 'media type');
    assertEqual(response.headers.get('access-control-allow-origin'), '*', 'CORS');
    const cache = response.headers.get('cache-control') ?? '';
    assert(/public/.test(cache) && /max-age=3600/.test(cache), `cache-control: ${cache}`);
    assertEqual(response.headers.get('set-cookie')?.includes('sb-') ?? false, false, 'sets a session cookie');
    const etag = response.headers.get('etag');
    assert(etag, 'no ETag');
    const notModified = await fetch(url, { headers: { 'if-none-match': etag } });
    assertEqual(notModified.status, 304, 'If-None-Match');
    const preflight = await fetch(url, {
      method: 'OPTIONS',
      headers: { origin: 'https://conformance.example', 'access-control-request-method': 'GET' },
    });
    assert([200, 204].includes(preflight.status), `OPTIONS status ${preflight.status}`);
    assertEqual(preflight.headers.get('access-control-allow-origin'), '*', 'preflight CORS');
    return body;
  };

  await reporter.check('server card: headers, ETag, OPTIONS, body', async () => {
    const card = await discoveryDocument(cardUrl, 'application/mcp-server-card+json');
    assertEqual(card.name, serverJson.name, 'name');
    assertEqual(card.title, serverJson.title, 'title');
    assertEqual(card.version, serverJson.version, 'version');
    assertEqual(card.description, serverJson.description, 'description');
    assert(!('tools' in card), 'the card must not list tools');
    const remote = card.remotes?.[0];
    assertEqual([remote?.type, remote?.url], ['streamable-http', `${origin}/api/mcp`], 'remote');
    const expected = SUPPORTED_VERSIONS.filter((v) => cardModern || v !== MODERN_VERSION);
    assertEqual([...(remote.supportedProtocolVersions ?? [])].sort(), [...expected].sort(), 'supportedProtocolVersions');
  });

  await reporter.check('ai-catalog: headers, ETag, OPTIONS, entry', async () => {
    const catalog = await discoveryDocument(`${origin}/.well-known/ai-catalog.json`, 'application/ai-catalog+json');
    const entries = catalog.entries ?? [];
    const entry = entries.find((e) => e.identifier === 'urn:air:mcpemails.com:mcp:emails');
    assert(entry, `no entry for the server: ${JSON.stringify(catalog).slice(0, 300)}`);
    assertEqual([entry.type, entry.url], ['application/mcp-server-card+json', cardUrl], 'entry type and url');
  });

  for (const path of ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration']) {
    await reporter.check(`${path}: authorization_response_iss_parameter_supported`, async () => {
      const { body } = await getJson(`${origin}${path}`);
      assertEqual(body.issuer, origin, 'issuer');
      assertEqual(body.authorization_response_iss_parameter_supported, true, 'flag');
    });
  }
  reporter.skip('iss on the approve and deny redirects', 'needs a signed-in browser consent; check by hand');
}
