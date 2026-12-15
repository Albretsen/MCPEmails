// Deliberately no OAuth, provider credentials, real mail or live requests.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GMAIL_AGENT_BODY, GMAIL_AGENT_PROMPTS, GMAIL_AGENT_SCOPES, GMAIL_AGENT_SUBJECT, type GmailAgentOperationOptions,
  type GmailMcpCall, readPlanKey, runGmailAgentOperation,
} from './index.ts';

const original = process.env.APP_ENV;
beforeEach(() => { process.env.APP_ENV = 'staging'; });
after(() => {
  if (original === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = original;
});

const context = { workspaceId: 'workspace', userId: 'user', inboxId: 'mailbox' };
const grant = {
  ...context, agentic: true as const, accessToken: 'fake-mailbox', scope: GMAIL_AGENT_SCOPES.join(' '),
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
  forms = false,
) {
  const events: string[] = [];
  const scans: string[] = [];
  const tools: GmailMcpCall[] = [];
  const requests: Record<string, unknown>[] = [];
  const options: GmailAgentOperationOptions = {
    operation: 'create', approved: true, context, location: 'europe-west4', template: 'test',
    async beforeWrite() { return true; },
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
        requests.push(body.params);
        if (!forms) assert.deepEqual(body.params._meta['io.modelcontextprotocol/clientCapabilities'], {});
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
  return { options, scans, events, tools, requests };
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
  for (const change of [{ template: '../other' }, { location: 'example.org/' }, { location: 'us-central1' }, { getWorkloadToken: async () => grant.accessToken }]) {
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

test('thread search and label listing screen only fixed inputs and actual counts', async () => {
  for (const operation of ['threads', 'labels'] as const) {
    const call = operation === 'threads'
      ? { name: 'search_threads', arguments: {
        query: 'subject:"MCPEVERIFY7B4589D1F32E4D809E11"', view: 'THREAD_VIEW_IDS_ONLY', pageSize: 50,
      } }
      : { name: 'list_labels', arguments: {} };
    const data = operation === 'threads'
      ? { threads: [{ id: 'private-thread', subject: 'private' }], resultCountEstimate: '42' }
      : { labels: [{ labelId: 'private-label', name: 'private', threadsTotal: 42 }] };
    const { options, events, tools, scans } = fixture(id => done(id, data));
    const injected = { ...options, operation, query: 'in:anywhere', arguments: { pageToken: 'private' } };
    const result = await runGmailAgentOperation(injected);
    assert.deepEqual(result, { ok: true, code: operation, count: 1 });
    assert.deepEqual(tools, [call]);
    assert.deepEqual(events, ['auth:' + call.name, 'in', 'in', call.name, 'out']);
    assert.deepEqual(scans, [GMAIL_AGENT_PROMPTS[operation], JSON.stringify(call), JSON.stringify(result)]);
  }
});

test('empty read results cannot trigger creation and blocked output cannot return counts', async () => {
  for (const operation of ['threads', 'labels', 'unread'] as const) {
    const { options, tools } = fixture(id => done(id, {}));
    assert.deepEqual(await runGmailAgentOperation({ ...options, operation }), { ok: true, code: operation, count: 0 });
    assert.equal(tools.length, 1);
    for (const index of [1, 2, 3]) {
      const blocked = fixture(id => done(id, {}), n => Response.json(n === index ? {} : { sanitizationResult: pass }));
      assert.deepEqual(await runGmailAgentOperation({ ...blocked.options, operation }), { ok: false, code: 'screening_failed' });
      assert.equal(blocked.tools.length, index === 3 ? 1 : 0);
    }
  }
});

test('malformed, partial and oversized read results never become counts', async () => {
  for (const [operation, data] of [
    ['threads', { nextPageToken: 'private' }],
    ['unread', { nextPageToken: {} }],
    ['unread', { threads: [], omittedContent: {} }],
    ['unread', { threads: Array(51).fill({ id: 'private' }) }],
    ['unread', { threads: [{ subject: 'private' }] }],
    ['unread', { drafts: [] }],
    ['threads', { threads: [], omittedContent: {} }],
    ['threads', { threads: Array(51).fill({ id: 'private' }) }],
    ['threads', { resultCountEstimate: 'private' }],
    ['threads', { threads: [{ labelId: 'private' }] }],
    ['labels', { labels: [{ id: 'private' }] }],
    ['labels', { labels: null }],
    ['labels', { drafts: [] }],
  ] as const) {
    const { options, tools, scans } = fixture(id => done(id, data));
    assert.deepEqual(await runGmailAgentOperation({ ...options, operation }), { ok: false, code: 'invalid_response' });
    assert.equal(tools.length, 1);
    assert.equal(scans.length, 2);
  }
});

const requestState = '{"elicitationId": "private", "requestBinding":"opaque"}';
const field = {
  type: 'string', title: 'Allow the read?',
  enum: ['ALLOW_ONCE', 'ALLOW_OWNER_ALWAYS', 'DENY_ONCE'],
  enumNames: ['Allow once', 'Always for this owner', 'Do not allow'],
};
const schema = { type: 'object', required: ['approval_choice'], properties: { approval_choice: field } };
const params = { mode: 'form', message: '**Read**\nGoogle confirmation', requestedSchema: schema };
const elicitationRequest = { method: 'elicitation/create', params };
const challenge = { resultType: 'input_required', requestState, inputRequests: { approval_choice: elicitationRequest } };
const respond = (result: unknown) => (id: string) => Response.json({ jsonrpc: '2.0', id, result });

test('opt-in single reads pause and screen only the displayed Google approval fields', async () => {
  for (const operation of ['threads', 'search', 'labels', 'unread'] as const) {
    const { options, scans, requests, tools } = fixture(respond(challenge), undefined, true);
    const result = await runGmailAgentOperation({ ...options, operation, elicitation: {} });
    assert.equal(requests.length, 1);
    assert.equal(readPlanKey(operation), JSON.stringify(tools));
    assert.deepEqual(requests[0], { ...tools[0], _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'MCPEmails', version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } },
    } });
    const display = {
      message: params.message, title: field.title,
      choices: field.enum.map((value, i) => ({ value, label: field.enumNames[i] })),
    };
    assert.deepEqual(result, { ok: false, code: 'input_required', requestState, form: { tool: tools[0].name, ...display } });
    assert.deepEqual(scans, [GMAIL_AGENT_PROMPTS[operation], JSON.stringify(tools[0]), JSON.stringify(display)]);
  }
});

test('a resumed read sends the identical plan and exact state with one decision, including denial', async () => {
  const initial = fixture(respond(challenge), undefined, true);
  await runGmailAgentOperation({ ...initial.options, operation: 'labels', elicitation: {} });
  for (const choice of field.enum) {
    const { options, requests, scans } = fixture(id => done(id, {}), undefined, true);
    const result = await runGmailAgentOperation({ ...options, operation: 'labels', elicitation: { resume: { requestState, choice } } });
    assert.deepEqual(requests, [{
      ...initial.requests[0], requestState,
      inputResponses: { approval_choice: { action: 'accept', content: { approval_choice: choice } } },
    }]);
    const denied = choice === 'DENY_ONCE';
    assert.deepEqual(result, denied ? { ok: false, code: 'denied' } : { ok: true, code: 'labels', count: 0 });
    assert.equal(scans.length, denied ? 2 : 3);
    assert(!scans.join('').includes('private'));
  }
});

test('disabled forms, nested approval, and draft preflight cannot prompt or retry', async () => {
  const resume = { requestState, choice: 'ALLOW_ONCE' };
  for (const operation of ['labels', 'create'] as const) {
    for (const elicitation of [undefined, operation === 'create' ? {} : { resume }]) {
      const { options, requests } = fixture(respond(challenge), undefined, !!elicitation && operation === 'labels');
      assert.deepEqual(await runGmailAgentOperation({ ...options, operation, elicitation }), { ok: false, code: 'approval_required' });
      assert.equal(requests.length, 1);
    }
  }
  const { options, requests } = fixture((id, name) => name === 'list_drafts' ? done(id, {}) : respond(challenge)(id), undefined, true);
  assert.deepEqual(await runGmailAgentOperation({ ...options, elicitation: { resume } }), { ok: false, code: 'approval_required' });
  assert.equal(requests.length, 2);
});

test('invalid continuations are refused before screening', async () => {
  for (const [operation, choice, state] of [
    ['create', 'ALLOW_ANY', requestState], ['threads', 'ALLOW_ALWAYS', requestState],
    ['search', 'ALLOW_ONCE', ''], ['labels', 'DENY_ONCE', 'x'.repeat(16385)],
  ] as const) {
    const { options, events } = fixture();
    const result = await runGmailAgentOperation({ ...options, operation, elicitation: { resume: { requestState: state, choice } } });
    assert.deepEqual(result, { ok: false, code: 'not_authorized' });
    assert.deepEqual(events, []);
  }
});

test('malformed challenges and blocked confirmation text are never exposed', async () => {
  const form = (changes: object) => ({ ...challenge, inputRequests: {
    approval_choice: { ...elicitationRequest, params: { ...params, ...changes } },
  } });
  const choices = (changes: object) => form({ requestedSchema: {
    ...schema, properties: { approval_choice: { ...field, ...changes } },
  } });
  for (const bad of [
    { ...challenge, requestState: '' }, { ...challenge, requestState: 'a'.repeat(16385) },
    { ...challenge, inputRequests: { ...challenge.inputRequests, extra: {} } },
    form({ message: 'unexpected echo ' + requestState }),
    { ...challenge, isError: true }, form({ mode: 'url' }), form({ message: 'a'.repeat(4097) }),
    form({ requestedSchema: { ...schema, required: [] } }), choices({ title: '\u202e' }),
    choices({ enumNames: ['Missing'] }), choices({ enumNames: ['Allow', 'Allow', 'Deny'] }),
    choices({ enum: ['ALLOW_ONCE', 'UNSUPPORTED', 'DENY_ONCE'] }),
    choices({ enum: ['ALLOW_ONCE', 'ALLOW_TOOL_ALWAYS', 'ALLOW_OWNER_ALWAYS'] }),
    choices({ enum: ['ALLOW_ONCE', 'ALLOW_ONCE', 'DENY_ONCE'] }),
  ]) {
    const { options, scans } = fixture(respond(bad), undefined, true);
    assert.deepEqual(await runGmailAgentOperation({ ...options, operation: 'labels', elicitation: {} }),
      { ok: false, code: 'approval_required' });
    assert.equal(scans.length, 2);
  }
  const { options } = fixture(respond(challenge), n => Response.json(n === 3 ? {} : { sanitizationResult: pass }), true);
  assert.deepEqual(await runGmailAgentOperation({ ...options, operation: 'search', elicitation: {} }),
    { ok: false, code: 'screening_failed' });
});

const accepted = { resume: { requestState, choice: 'ALLOW_ONCE' } };
const capabilities = 'io.modelcontextprotocol/clientCapabilities';

test('only create_draft can prompt in a create plan and an approval repeats the fresh preflight', async () => {
  const initial = fixture((id, name) => name === 'list_drafts' ? done(id, {}) : respond(challenge)(id), undefined, true);
  const resumed = fixture(undefined, undefined, true);
  for (const attempt of [initial, resumed]) {
    const result = await runGmailAgentOperation({
      ...attempt.options, elicitation: attempt === initial ? {} : accepted,
      async beforeWrite() { attempt.events.push('lock'); return true; },
    });
    if (attempt === initial) {
      assert(result.code === 'input_required');
      assert.equal(result.requestState, requestState);
      assert.equal(result.form.tool, 'create_draft');
      assert.equal(attempt.scans[5], JSON.stringify({ message: params.message, title: field.title, choices: result.form.choices }));
    } else {
      assert.deepEqual(result, { ok: true, code: 'created', count: 1 });
    }
    assert.deepEqual(attempt.events, [
      'auth:list_drafts', 'in', 'in', 'list_drafts', 'out',
      'auth:create_draft', 'in', 'in', 'lock', 'create_draft', 'out',
    ]);
    assert.equal(JSON.stringify(attempt.tools), readPlanKey('create'));
    assert(!attempt.scans.join('').includes('private'));
    const [check, create] = attempt.requests;
    assert.deepEqual((check._meta as Record<string, unknown>)[capabilities], {});
    assert.deepEqual((create._meta as Record<string, unknown>)[capabilities], { elicitation: { form: {} } });
    assert(!('requestState' in check || 'inputResponses' in check));
  }
  assert.deepEqual(resumed.requests, [initial.requests[0], {
    ...initial.requests[1], requestState, inputResponses: {
      approval_choice: { action: 'accept', content: { approval_choice: 'ALLOW_ONCE' } },
    },
  }]);
});

test('a new match, partial result or preflight challenge on approval cannot submit a continuation or lock', async () => {
  for (const [reply, expected] of [
    [(id: string) => done(id, { drafts: [{ id: 'private' }] }), { ok: true, code: 'already_exists', count: 1 }],
    [(id: string) => done(id, { nextPageToken: 'private' }), { ok: false, code: 'invalid_response' }],
    [respond(challenge), { ok: false, code: 'approval_required' }],
  ] as const) {
    const { options, requests } = fixture(reply);
    let locks = 0;
    const result = await runGmailAgentOperation({ ...options, elicitation: accepted, beforeWrite: async () => { locks++; return true; } });
    assert.deepEqual(result, expected);
    assert.equal(locks, 0);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].name, 'list_drafts');
    assert(!('requestState' in requests[0] || 'inputResponses' in requests[0]));
  }
});

test('declining create submits just the bound negative decision, without a draft read or write lock', async () => {
  const { options, requests, events, scans } = fixture(undefined, undefined, true);
  const result = await runGmailAgentOperation({
    ...options, elicitation: { resume: { requestState, choice: 'DENY_ONCE' } },
    async beforeWrite() { events.push('lock'); return true; },
  });
  assert.deepEqual(result, { ok: false, code: 'denied' });
  assert.deepEqual(events, ['auth:create_draft', 'in', 'in', 'create_draft']);
  assert.deepEqual(requests[0].arguments, { subject: GMAIL_AGENT_SUBJECT, body: GMAIL_AGENT_BODY });
  assert.deepEqual(requests[0].inputResponses, { approval_choice: { action: 'accept', content: { approval_choice: 'DENY_ONCE' } } });
  assert.equal(requests[0].requestState, requestState);
  assert(!scans.join('').includes('private'));
});

test('missing, refused and failing locks prevent initial and resumed draft creation', async () => {
  for (const elicitation of [{}, accepted]) {
    for (const beforeWrite of [undefined, async () => false, async () => { throw new Error('private'); }]) {
      const { options, tools, scans } = fixture();
      const result = await runGmailAgentOperation({ ...options, elicitation, beforeWrite });
      assert.deepEqual(result, { ok: false, code: 'rate_limited' });
      assert.deepEqual(tools.map(tool => tool.name), ['list_drafts']);
      assert.equal(scans.length, 5);
    }
  }
});

test('expiry while acquiring the write lock stops an approved draft', async t => {
  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const { options, tools } = fixture();
  const result = await runGmailAgentOperation({
    ...options, elicitation: accepted, authorize: async () => ({ ...grant, expiresAt: 12_000 }),
    async beforeWrite() { now = 12_000; return true; },
  });
  assert.deepEqual(result, { ok: false, code: 'not_authorized' });
  assert.deepEqual(tools.map(t => t.name), ['list_drafts']);
});

test('only the four narrow Gmail grants are requested, with identity scopes', () => {
  assert.deepEqual(GMAIL_AGENT_SCOPES, [
    'openid', 'email',
    'https://www.googleapis.com/auth/gmail.messages.readonly',
    'https://www.googleapis.com/auth/gmail.drafts.readonly',
    'https://www.googleapis.com/auth/gmail.drafts.create',
    'https://www.googleapis.com/auth/gmail.labels.readonly',
  ]);
  assert(Object.isFrozen(GMAIL_AGENT_SCOPES));
});

test('each read needs its exact scope and rejects supersets carrying unrelated permissions', async () => {
  for (const [operation, suffix, code] of [
    ['threads', 'messages.readonly', 'threads'],
    ['unread', 'messages.readonly', 'unread'],
    ['search', 'drafts.readonly', 'searched'],
    ['labels', 'labels.readonly', 'labels'],
  ] as const) {
    const { options, tools, scans } = fixture(id => done(id, {}));
    const required = 'https://www.googleapis.com/auth/gmail.' + suffix;
    for (const scope of [
      GMAIL_AGENT_SCOPES.filter(s => s !== required).join(' '),
      'openid email https://www.googleapis.com/auth/gmail.modify',
      required + ' https://www.googleapis.com/auth/gmail.modify',
      required + ' https://mail.google.com/',
      required + '.other',
    ]) {
      const result = await runGmailAgentOperation({ ...options, operation, authorize: async () => ({ ...grant, scope }) });
      assert.deepEqual(result, { ok: false, code: 'not_authorized' });
    }
    assert.equal(tools.length + scans.length, 0);
    const scope = 'openid https://www.googleapis.com/auth/userinfo.email ' + required;
    const result = await runGmailAgentOperation({ ...options, operation, authorize: async () => ({ ...grant, scope }) });
    assert.deepEqual(result, { ok: true, code, count: 0 });
    assert.equal(tools.length, 1);
  }
});

test('initial and resumed creation require draft read for preflight and draft create for writing', async () => {
  const read = 'https://www.googleapis.com/auth/gmail.drafts.readonly';
  const create = 'https://www.googleapis.com/auth/gmail.drafts.create';
  for (const elicitation of [{}, accepted]) {
    for (const suffix of [create, read, read + ' ' + create]) {
      const { options, tools, events } = fixture(undefined, undefined, true);
      const result = await runGmailAgentOperation({
        ...options, elicitation,
        authorize: async () => ({ ...grant, scope: 'openid email ' + suffix }),
        async beforeWrite() { events.push('lock'); return true; },
      });
      if (suffix === create || suffix === read) {
        assert.deepEqual(result, { ok: false, code: 'not_authorized' });
        assert.deepEqual(tools.map(tool => tool.name), suffix === read ? ['list_drafts'] : []);
        assert(!events.includes('lock'));
      } else {
        assert.deepEqual(result, { ok: true, code: 'created', count: 1 });
        assert.deepEqual(tools.map(tool => tool.name), ['list_drafts', 'create_draft']);
      }
    }
  }
});

test('unread counts only the first page without disclosing mailbox content, IDs, estimates or pagination', async () => {
  const call = { name: 'search_threads', arguments: {
    query: 'in:inbox is:unread', view: 'THREAD_VIEW_IDS_ONLY', pageSize: 50,
  } };
  assert.equal(readPlanKey('unread'), JSON.stringify([call]));
  assert.notEqual(readPlanKey('unread'), readPlanKey('threads'));
  for (const count of [0, 3, 50]) {
    const threads = Array.from({ length: count }, (_, i) => ({
      id: 'private-thread-' + i, messages: [{ sender: 'private@example.test', snippet: 'private snippet' }],
    }));
    const { options, events, tools, scans } = fixture(id => done(id, {
      threads, nextPageToken: 'private-page', resultCountEstimate: '500',
    }));
    const attempt = { ...options, operation: 'unread' as const, query: 'in:anywhere', arguments: { pageToken: 'private' } };
    const result = await runGmailAgentOperation(attempt);
    assert.deepEqual(result, { ok: true, code: 'unread', count });
    assert.deepEqual(tools, [call]);
    assert.deepEqual(events, ['auth:search_threads', 'in', 'in', 'search_threads', 'out']);
    assert.deepEqual(scans, [GMAIL_AGENT_PROMPTS.unread, JSON.stringify(call), JSON.stringify(result)]);
  }
});

test('unread approval repeats only the fixed query and rejects another challenge', async () => {
  const initial = fixture(respond(challenge), undefined, true);
  const prompt = await runGmailAgentOperation({ ...initial.options, operation: 'unread', elicitation: {} });
  assert.equal(prompt.code, 'input_required');
  for (const nested of [false, true]) {
    const { options, requests, scans } = fixture(id => nested ? respond(challenge)(id)
      : done(id, { threads: [{ id: 'private-id' }], nextPageToken: 'private-next' }), undefined, true);
    const result = await runGmailAgentOperation({ ...options, operation: 'unread', elicitation: accepted });
    assert.deepEqual(result, nested ? { ok: false, code: 'approval_required' } : { ok: true, code: 'unread', count: 1 });
    assert.deepEqual(requests, [{
      ...initial.requests[0], requestState,
      inputResponses: { approval_choice: { action: 'accept', content: { approval_choice: 'ALLOW_ONCE' } } },
    }]);
    assert(!scans.join('').includes('private'));
  }
});
