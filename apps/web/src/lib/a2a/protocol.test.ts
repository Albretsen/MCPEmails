// Real Next route handlers and A2A wire responses. Stub only the deployment
// check and business operation so the suite never needs a mailbox credential.
import assert from 'node:assert/strict';
import test, { beforeEach, mock } from 'node:test';
import type { AgentOperation, AgentOutcome, AgentReceipt } from './protocol.ts';

const moduleMock = mock as unknown as {
  module(specifier: string, options: { namedExports: Record<string, unknown> }): void;
};

const token = 'a2a_' + 'a'.repeat(64);
const text = 'Proposed reply.\r\nThank you!';
const time = '2026-12-27T10:00:00.000Z';
const task = (state: AgentReceipt['state']): AgentOutcome => ({ ok: true, task: { id: 'job', updatedAt: time, state } });
const requests: AgentOperation[] = [];
let enabled = true;
let outcome: AgentOutcome;
moduleMock.module('./gate.ts', { namedExports: { a2aEnabled: () => enabled } });
moduleMock.module('./service.ts', { namedExports: {
  runAgentOperation: async (credential: string, op: AgentOperation) => {
    if (credential !== token) return { ok: false, error: 'unauthorized' };
    requests.push(op);
    return outcome;
  },
} });

const card = await import('../../../app/.well-known/agent-card.json/route.ts');
const api = await import('../../../app/api/a2a/route.ts');
const rpc = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: 'req', method, params });
const message = { role: 'ROLE_USER', messageId: 'proposal', parts: [{ text }] };
const send = rpc('SendMessage', { message });

function post(payload: unknown, extras: Record<string, string> = {}, query = '') {
  const headers = new Headers({
    Authorization: 'Bearer ' + token,
    'A2A-Version': '1.0',
    'Content-Type': 'application/json; charset=utf-8',
    ...extras,
  });
  if (extras['A2A-Version'] === '') headers.delete('A2A-Version');
  return api.POST(new Request('https://example.com/api/a2a' + query, {
    method: 'POST', headers,
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  }));
}

beforeEach(() => {
  enabled = true;
  requests.length = 0;
  outcome = task('completed');
});

test('No protocol or discovery when disabled. Only POST can invoke the operation', async () => {
  enabled = false;
  assert.equal((await post(send)).status, 404);
  assert.equal(card.GET(new Request('https://example.com/')).status, 404);
  assert.equal(card.OPTIONS().status, 404);
  for (const method of ['GET', 'PUT', 'HEAD', 'DELETE', 'PATCH', 'OPTIONS']) assert.equal(method in api, false);
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal(method in card, false);
  assert.equal(requests.length, 0);
});

test('Card advertises one authenticated skill and a fixed issuer, independent of Host and credentials', async () => {
  const original = process.env.NEXT_PUBLIC_APP_URL;
  try {
    process.env.NEXT_PUBLIC_APP_URL = 'https://staging.mcpemails.com';
    const response = card.GET(new Request('https://example.com/', { headers: {
      'X-Forwarded-Host': 'example.com', Authorization: 'Bearer ' + token,
    } }));
    const doc = await response.json();
    assert.deepEqual(doc.supportedInterfaces, [
      { url: 'https://staging.mcpemails.com/api/a2a', protocolBinding: 'JSONRPC', protocolVersion: '1.0' },
    ]);
    assert.equal(doc.skills.length, 1);
    assert.equal(doc.securitySchemes.handoff.httpAuthSecurityScheme.scheme, 'Bearer');
    assert.deepEqual(doc.securityRequirements, [{ schemes: { handoff: { list: [] } } }]);
    assert.equal(JSON.stringify(doc).includes(token), false);
    assert.equal(card.OPTIONS().status, 204);
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = original;
  }
});

test('Requests use bearer auth only. Credentials cannot come from cookies or URLs', async () => {
  for (const Authorization of ['', 'Basic ' + token, 'Bearer ' + 'a2a_' + 'f'.repeat(64)]) {
    const response = await post(send, { Authorization, Cookie: 'token=' + token }, '?token=' + token);
    assert.equal(response.status, 401);
    assert.match(response.headers.get('www-authenticate') ?? '', /Bearer/);
    assert.equal((await response.text()).includes(token), false);
  }
  assert.equal(requests.length, 0);
});

test('Only supported versions, bounded JSON requests, IDs and plain text are accepted', async () => {
  for (const version of ['', '0.3', '1.1']) {
    assert.equal((await (await post(send, { 'A2A-Version': version })).json()).error.code, -32009);
  }
  assert.equal((await post(send, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post('x'.repeat(65537))).status, 413);
  assert.equal((await (await post('{')).json()).error.code, -32700);
  for (const invalid of [null, [send], { ...send, id: undefined }, { ...send, id: {} }]) {
    assert.equal((await (await post(invalid)).json()).error.code, -32600);
  }
  for (const parts of [[], [{ text: ' ' }], [{ text: 'x'.repeat(8001) }], [{ text: 'a\0b' }],
    [{ text, url: 'https://example.com' }], [{ text, mediaType: 'text/html' }], [{ data: {} }], [{ text }, { text }]]) {
    assert.ok((await (await post(rpc('SendMessage', { message: { ...message, parts } }))).json()).error);
  }
  for (const params of [{ message, to: 'someone' }, { message: { ...message, inbox: 'other' } },
    { message: { ...message, role: 'ROLE_AGENT' } }, { message, configuration: { historyLength: -1 } },
    { message, configuration: { taskPushNotificationConfig: {} } }, { message, tenant: 'other' }]) {
    assert.ok((await (await post(rpc('SendMessage', params))).json()).error);
  }
  assert.equal(requests.length, 0);
});

test('SendMessage strips metadata and emits a verified draft receipt without the submitted text', async () => {
  const response = await post(rpc('SendMessage', {
    message, metadata: { inbox: 'other' }, configuration: { historyLength: 0, acceptedOutputModes: ['text/plain'] },
  }), { 'A2A-Version': '1.0.1' });
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  assert.deepEqual(requests, [{ kind: 'send', text, messageId: message.messageId, taskId: undefined, contextId: undefined, returnImmediately: undefined }]);
  const body = await response.json();
  assert.equal(body.id, 'req');
  assert.equal(body.result.task.status.state, 'TASK_STATE_COMPLETED');
  assert.equal(body.result.task.status.message.parts[0].text, 'Draft saved. Nothing sent.');
  assert.equal(body.result.task.artifacts.length, 1);
  assert.equal(body.result.task.history, undefined);
  assert.doesNotMatch(JSON.stringify(body), /Proposed reply|other/);
});

test('Immediate response, unknown write outcome and cancellation are distinct', async () => {
  outcome = task('working');
  assert.equal((await (await post(send)).json()).error.code, -32010);
  requests.length = 0;
  const response = await post(rpc('SendMessage', { message, configuration: { returnImmediately: true } }),
    { 'A2A-Version': '' }, '?A2A-Version=1.0');
  assert.equal((await response.json()).result.task.status.state, 'TASK_STATE_WORKING');
  assert.equal(requests[0].kind === 'send' && requests[0].returnImmediately, true);
  outcome = task('uncertain');
  const got = await (await post(rpc('GetTask', { id: 'job' }))).json();
  assert.equal(got.result.status.state, 'TASK_STATE_FAILED');
  assert.match(got.result.status.message.parts[0].text, /uncertain/);
  outcome = task('canceled');
  assert.equal((await (await post(rpc('CancelTask', { id: 'job' }))).json()).result.status.state, 'TASK_STATE_CANCELED');
  assert.deepEqual(requests.slice(1), [{ kind: 'get', id: 'job' }, { kind: 'cancel', id: 'job' }]);
});

test('ListTasks filters the one authorized task and hides unused permissions', async () => {
  const list = async (params: unknown) => (await (await post(rpc('ListTasks', params))).json()).result;
  outcome = task('ready');
  assert.deepEqual(await list({}), { tasks: [], pageSize: 50, totalSize: 0, nextPageToken: '' });
  outcome = task('completed');
  assert.equal((await list({ contextId: 'different' })).totalSize, 0);
  assert.equal((await list({ status: 'TASK_STATE_FAILED' })).totalSize, 0);
  assert.equal((await list({ statusTimestampAfter: '2026-12-27T10:01:00Z' })).totalSize, 0);
  assert.equal((await list({ statusTimestampAfter: time })).tasks[0].artifacts, undefined);
  assert.equal((await list({ includeArtifacts: true })).tasks[0].artifacts.length, 1);
  for (const params of [{ pageSize: 0 }, { pageSize: 101 }, { pageToken: 'x' }, { status: 'COMPLETED' }]) {
    assert.equal((await (await post(rpc('ListTasks', params))).json()).error.code, -32602);
  }
});

test('A2A v1.0 error codes, inactive capabilities and failed operations never claim success', async () => {
  for (const [method, code] of Object.entries({ SendStreamingMessage: -32004, SubscribeToTask: -32004,
    CreateTaskPushNotificationConfig: -32003, GetExtendedAgentCard: -32007, SendEmail: -32601 })) {
    assert.equal((await (await post(rpc(method))).json()).error.code, code);
  }
  assert.equal(requests.length, 0);
  for (const [error, code] of [['not_found', -32001], ['not_cancelable', -32002], ['conflict', -32010],
    ['rate_limited', -32029], ['unavailable', -32603]] as const) {
    outcome = { ok: false, error };
    const body = await (await post(send)).json();
    assert.equal(body.error.code, code);
    assert.equal(body.result, undefined);
  }
});
