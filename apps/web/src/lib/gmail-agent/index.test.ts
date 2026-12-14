// Deliberately no OAuth, provider credentials, real mail or live requests.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GMAIL_AGENT_BODY, GMAIL_AGENT_PROMPTS, GMAIL_AGENT_SUBJECT, type GmailAgentOperationOptions,
  type GmailMcpCall, runGmailAgentOperation,
} from './index.ts';

const original = process.env.APP_ENV;
beforeEach(() => { process.env.APP_ENV = 'staging'; });
after(() => {
  if (original === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = original;
});

const context = { workspaceId: 'workspace', userId: 'user', inboxId: 'mailbox' };
const grant = {
  ...context, agentic: true as const, accessToken: 'fake-mailbox', scope: 'openid https://www.googleapis.com/auth/gmail.modify',
};
const clean = { executionState: 'EXECUTION_SUCCESS', matchState: 'NO_MATCH_FOUND' };
const filters = {
  pi_and_jailbreak: { piAndJailbreakFilterResult: clean },
  malicious_uris: { maliciousUriFilterResult: clean },
};
const pass = { invocationResult: 'SUCCESS', filterMatchState: 'NO_MATCH_FOUND', filterResults: filters };
const armor = 'https://modelarmor.europe-west4.rep.googleapis.com/v1/projects/mcpemails-staging/locations/europe-west4/templates/test';
const google = 'https://gmailmcp.googleapis.com/mcp/v1';

function done(id: string, data: unknown): Response {
  return Response.json({ jsonrpc: '2.0', id, result: { resultType: 'complete', structuredContent: data } });
}

function fixture(
  reply: (id: string, name: GmailMcpCall['name']) => Response = (id, name) =>
    done(id, name === 'list_drafts' ? {} : { id: 'private-id', threadId: 'private-thread', viewUrl: 'private-url' }),
  scan: (index: number) => Response = () => Response.json({ sanitizationResult: pass }),
) {
  const events: string[] = [];
  const scans: string[] = [];
  const tools: GmailMcpCall[] = [];
  const options: GmailAgentOperationOptions = {
    operation: 'create', approved: true, context, location: 'europe-west4', template: 'test',
    async getWorkloadToken() { return 'fake-workload'; },
    async authorize(identity, call) {
      assert.deepEqual(identity, context);
      events.push('auth:' + call.name);
      return grant;
    },
    async fetch(url, init) {
      assert.equal(init.redirect, 'error');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.cache, 'no-store');
      assert.equal(init.method, 'POST');
      assert(init.signal);
      const headers = new Headers(init.headers);
      const body = JSON.parse(String(init.body));
      if (url === google) {
        assert.equal(headers.get('authorization'), 'Bearer fake-mailbox');
        assert.equal(headers.get('mcp-protocol-version'), '2026-07-28');
        assert.equal(headers.get('mcp-name'), body.params.name);
        assert.equal(headers.get('mcp-method'), 'tools/call');
        assert.equal(body.method, 'tools/call');
        assert.deepEqual(body.params._meta['io.modelcontextprotocol/clientCapabilities'], {});
        const { name, arguments: args } = body.params;
        events.push(name);
        tools.push({ name, arguments: args });
        return reply(body.id, name);
      }
      const response = url.endsWith(':sanitizeModelResponse');
      assert.equal(url, armor + (response ? ':sanitizeModelResponse' : ':sanitizeUserPrompt'));
      assert.equal(headers.get('authorization'), 'Bearer fake-workload');
      const text = body[response ? 'modelResponseData' : 'userPromptData'].text;
      events.push(response ? 'out' : 'in');
      scans.push(text);
      return scan(scans.length);
    },
  };
  return { options, scans, events, tools };
}

test('create only checks the unique marker then makes a recipient-free synthetic draft', async () => {
  const { options, events, scans, tools } = fixture();
  const result = await runGmailAgentOperation(options);
  assert.deepEqual(result, { ok: true, code: 'created', count: 1 });
  assert.deepEqual(events, [
    'auth:list_drafts', 'in', 'in', 'list_drafts', 'out',
    'auth:create_draft', 'in', 'in', 'create_draft', 'out',
  ]);
  assert.deepEqual(tools, [
    { name: 'list_drafts', arguments: {
      query: 'subject:"MCPEVERIFY7B4589D1F32E4D809E11"', view: 'DRAFT_VIEW_METADATA_ONLY', pageSize: 50,
    } },
    { name: 'create_draft', arguments: { subject: GMAIL_AGENT_SUBJECT, body: GMAIL_AGENT_BODY } },
  ]);
  assert.deepEqual(scans, [
    GMAIL_AGENT_PROMPTS.create, JSON.stringify(tools[0]), JSON.stringify({ ok: true, code: 'searched', count: 0 }),
    GMAIL_AGENT_PROMPTS.create, JSON.stringify(tools[1]), JSON.stringify(result),
  ]);
  assert(!scans.join('').includes('private'));
});

test('a match suppresses creation and unexpected mailbox fields cannot leave the adapter', async () => {
  for (const operation of ['create', 'search'] as const) {
    const { options, tools, scans } = fixture(id => done(id, { drafts: [{
      id: 'private-id', subject: 'private-subject', toRecipients: ['private@example.test'], plaintextBody: 'private-body',
    }] }));
    const result = await runGmailAgentOperation({ ...options, operation });
    assert.deepEqual(result, { ok: true, code: operation === 'create' ? 'already_exists' : 'searched', count: 1 });
    assert.equal(tools.length, 1);
    assert.deepEqual(scans, [GMAIL_AGENT_PROMPTS[operation], JSON.stringify(tools[0]), JSON.stringify(result)]);
    assert(!scans.join('').includes('private'));
  }
});

test('a read never creates, including when Google uses SSE text blocks with zero matches', async () => {
  const { options, tools } = fixture(id => {
    const result = { resultType: 'complete', content: [{ type: 'text', text: '{"drafts":[]}' }] };
    return new Response(':ping\r\n\r\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id, result }) + '\r\n\r\n', {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    });
  });
  assert.deepEqual(await runGmailAgentOperation({ ...options, operation: 'search' }), { ok: true, code: 'searched', count: 0 });
  assert.deepEqual(tools.map(t => t.name), ['list_drafts']);
});

test('blocked, incomplete, unknown and malformed responses never authorize a write', async () => {
  for (const data of [
    { omittedContent: {} }, { nextPageToken: 'private', drafts: [] }, { drafts: [null] },
    { drafts: [{}] }, { threads: [] }, { drafts: null }, { drafts: {}, private: 'private' },
  ]) {
    const { options, scans, tools } = fixture(id => done(id, data));
    assert.deepEqual(await runGmailAgentOperation(options), { ok: false, code: 'invalid_response' });
    assert.equal(tools.length, 1);
    assert(!scans.join('').includes('private'));
  }
});

test('provider challenges fail closed without replay or disclosure', async () => {
  for (const rpc of [
    { error: { code: -32021, message: 'private' } },
    { result: { resultType: 'input_required', requestState: 'private', inputRequests: {} } },
  ]) {
    const { options, scans, tools } = fixture(id => Response.json({ jsonrpc: '2.0', id, ...rpc }));
    assert.deepEqual(await runGmailAgentOperation(options), { ok: false, code: 'approval_required' });
    assert.equal(tools.length, 1);
    assert(!scans.join('').includes('private'));
  }
});

test('requires explicit approval, staging environment, allowed operation, matching account and scopes', async () => {
  const { options, events } = fixture();
  for (const patch of [
    { approved: false }, { operation: 'send_message' as 'create' },
    ...[{ userId: 'other' }, { workspaceId: 'other' }, { inboxId: 'other' }, { agentic: false as true },
      { scope: grant.scope + '.restricted' }, { accessToken: '' }].map(change => ({
        authorize: async () => ({ ...grant, ...change }),
      })),
  ]) {
    assert.deepEqual(await runGmailAgentOperation({ ...options, ...patch }), { ok: false, code: 'not_authorized' });
  }
  process.env.APP_ENV = 'production';
  assert.deepEqual(await runGmailAgentOperation(options), { ok: false, code: 'not_authorized' });
  assert.deepEqual(events, []);
});

test('rotating or revoking authorization between the read and write stops creation', async () => {
  const { options, tools } = fixture();
  const result = await runGmailAgentOperation({
    ...options, authorize: async (_, call) => call.name === 'list_drafts' ? grant : { ...grant, accessToken: 'other' },
  });
  assert.deepEqual(result, { ok: false, code: 'not_authorized' });
  assert.equal(tools.length, 1);
});

test('positive, missing or failed Armor filters stop each phase, including post-write', async () => {
  for (const rejected of [{ ...pass, filterMatchState: 'MATCH_FOUND' }, { ...pass, filterResults: {} },
    { ...pass, invocationResult: 'FAILURE' }]) {
    for (const stop of [1, 2, 3, 4, 5, 6]) {
      const { options, tools } = fixture(undefined, n => Response.json({ sanitizationResult: stop === n ? rejected : pass }));
      assert.deepEqual(await runGmailAgentOperation(options),
        { ok: false, code: stop === 6 ? 'write_unconfirmed' : 'screening_failed' });
      assert.equal(tools.length, stop < 3 ? 0 : stop < 6 ? 1 : 2);
    }
  }
});

test('malformed Armor destinations or reused mailbox credentials never dispatch requests', async () => {
  const { options, scans, tools } = fixture();
  for (const change of [{ template: '../other' }, { location: 'example.org/' }, { getWorkloadToken: async () => grant.accessToken }]) {
    assert.deepEqual(await runGmailAgentOperation({ ...options, ...change }), { ok: false, code: 'screening_failed' });
  }
  assert.deepEqual([tools, scans], [[], []]);
});

test('ambiguous write failure does not retry or return sensitive details', async () => {
  const { options, tools } = fixture((id, name) => {
    if (name === 'list_drafts') return done(id, { drafts: [] });
    throw new Error('private');
  });
  assert.deepEqual(await runGmailAgentOperation(options), { ok: false, code: 'write_unconfirmed' });
  assert.equal(tools.length, 2);
});

test('a grant expiring during screening cannot reach Gmail', async t => {
  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const { options, tools, scans } = fixture(undefined, n => {
    if (n === 2) now = 12_000;
    return Response.json({ sanitizationResult: pass });
  });
  const result = await runGmailAgentOperation({ ...options, authorize: async () => ({ ...grant, expiresAt: 12_000 }) });
  assert.deepEqual(result, { ok: false, code: 'not_authorized' });
  assert.equal(scans.length, 2);
  assert.equal(tools.length, 0);
});

test('an Armor denial logs only a fixed stage and numeric HTTP status', async t => {
  const messages: unknown[][] = [];
  t.mock.method(console, 'warn', (...args: unknown[]) => { messages.push(args); });
  const { options, tools } = fixture(undefined, () => new Response('private-details', { status: 403 }));
  assert.deepEqual(await runGmailAgentOperation(options), { ok: false, code: 'screening_failed' });
  assert.deepEqual(messages, [['[gmail-agent] Model Armor HTTP status', 403]]);
  assert.equal(tools.length, 0);
});
