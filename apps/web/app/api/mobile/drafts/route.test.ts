import assert from 'node:assert/strict';
import test, { beforeEach, mock } from 'node:test';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
const nodeMock = mock as unknown as { module: (name: string, options: { namedExports: Row }) => void };
class MobileError extends Error {
  readonly status: number;
  constructor(status: number) { super(); this.status = status; }
}
let ctx: Row, denied: number, limited: boolean, asked: Row[], answer: () => Response | Promise<Response>;
nodeMock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async () => {
  if (denied) throw new MobileError(denied);
  return ctx;
} } });
nodeMock.module('@/lib/mobile/deployment', { namedExports: { managedMobileReady: () => true } });
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => limited } });
nodeMock.module('../settings/handler', { namedExports: { readBody: (request: Request) => request.json() } });
nodeMock.module('@/lib/deploy/mail-edge', { namedExports: {
  mailEdgeHeaders: (key: string) => ({ Authorization: 'Bearer ' + key }),
  mailEdgeFetch: async (url: string, options: RequestInit) => {
    asked.push({ url, ...JSON.parse(options.body as string), auth: (options.headers as Row).Authorization });
    return answer();
  },
} });
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.example';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
const { POST } = await import('./route');

const call = async (body: Row) => {
  const response = await POST(new Request('https://mcpemails.com/api/mobile/drafts', { method: 'POST', body: JSON.stringify({ workspaceId: 'w', ...body }) }));
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  if (response.headers.get('content-type') !== 'application/octet-stream') return { status: response.status, body: await response.json() };
  assert.deepEqual(['content-disposition', 'x-content-type-options', 'vary'].map(name => response.headers.get(name)), ['attachment', 'nosniff', 'Authorization']);
  return { status: response.status, length: response.headers.get('content-length'), body: Buffer.from(await response.arrayBuffer()) };
};
const ref = { mailboxId: 'box', id: 'd1' };
const stored = { id: 'd1', inbox_id: 'box', mailbox: 'me@example.org', version: 'v1', written_at: '2026-12-20T12:00:00Z', from: 'me@example.org',
  reply_to: [], to: ['nora@example.org'], cc: [], bcc: ['eva@example.org'], subject: 'Plan', text: 'Hi', html: null, attachments: [{ name: 'a.pdf', size: 9 }],
  edit: { body: 'Hi', signature: null, quote: null }, can_edit: true, can_discard: true, can_send: true, held: false, unconfirmed: true, again: 'a'.repeat(32), earlier: true };

beforeEach(() => {
  ctx = { userId: 'u', workspaceId: 'w', fixture: false, language: 'en' };
  denied = 0; limited = false; asked = [];
  answer = () => Response.json({ status: 'ok', draft: stored });
  mock.method(console, 'error', () => {});
});

test('the person and the workspace come from the verified context, never from the request', async () => {
  const { status, body } = await call({ op: 'read', ...ref });
  assert.equal(status, 200);
  assert.deepEqual([body.user, body.workspaceId, body.status], [{ id: 'u' }, 'w', 'ok']);
  assert.deepEqual(asked, [{ url: 'https://db.example/functions/v1/client-api/mobile-drafts', auth: 'Bearer service',
    op: 'read', user_id: 'u', workspace_id: 'w', args: { inbox_id: 'box', draft_id: 'd1' } }]);
  assert.deepEqual([body.draft.mailboxId, body.draft.bcc, body.draft.text, body.draft.canSend, body.draft.unconfirmed, body.draft.again, body.draft.earlier], ['box', ['eva@example.org'], 'Hi', true, true, 'a'.repeat(32), true]);
});

test('nothing is asked for another workspace, the fixture, too many requests or an unknown field', async () => {
  assert.equal((await call({ op: 'list', workspaceId: 'other' })).status, 409);
  assert.equal((await call({ op: 'read', ...ref, user_id: 'x' })).status, 400);
  assert.equal((await call({ op: 'read', id: 'd1' })).status, 400);
  assert.equal((await call({ op: 'toString' })).status, 400);
  limited = true;
  assert.equal((await call({ op: 'list' })).status, 429);
  limited = false;
  ctx.fixture = true;
  assert.equal((await call({ op: 'list' })).status, 404);
  for (denied of [401, 403, 412]) assert.equal((await call({ op: 'list' })).status, denied);
  assert.equal(asked.length, 0);
});

test('a send without an answer is uncertain and is asked for once', async () => {
  const send = { op: 'send', ...ref, version: 'v1' };
  for (const broken of [() => { throw new TypeError('reset'); }, () => new Response('<html>', { status: 502 }), () => Response.json({}, { status: 503 })]) {
    asked = [];
    answer = broken;
    const { status, body } = await call(send);
    assert.deepEqual([status, body.status, asked.length], [200, 'uncertain', 1]);
    assert.equal((await call({ op: 'read', ...ref })).status, 503);
  }
  // Refused at the door: certainly not sent.
  answer = () => Response.json({}, { status: 429 });
  assert.equal((await call(send)).status, 429);
  answer = () => Response.json({ status: 'refused', reason: 'frozen' });
  assert.deepEqual((await call(send)).body, { user: { id: 'u' }, workspaceId: 'w', status: 'refused', reason: 'frozen' });
});

test('a file comes through as it is, only for the version on screen, and says why when it does not', async () => {
  const file = { op: 'file', ...ref, version: 'v1', position: 1, name: 'plan.pdf' };
  const bytes = Buffer.from([0, 255, 128, 10]);
  const type = { 'Content-Type': 'application/octet-stream' };
  answer = () => new Response(bytes, { headers: { ...type, 'Content-Length': '4' } });
  assert.deepEqual(await call(file), { status: 200, length: '4', body: bytes });
  assert.deepEqual(asked, [{ url: 'https://db.example/functions/v1/client-api/mobile-drafts', auth: 'Bearer service', op: 'file', user_id: 'u',
    workspace_id: 'w', args: { inbox_id: 'box', draft_id: 'd1', version: 'v1', position: 1, name: 'plan.pdf' } }]);
  // The length of what was compressed on the way is another one.
  answer = () => new Response(bytes, { headers: { ...type, 'Content-Length': '2', 'Content-Encoding': 'gzip' } });
  assert.equal((await call(file)).length, null);
  for (const status of ['changed', 'gone', 'too_large', 'unavailable']) {
    answer = () => Response.json({ status });
    assert.deepEqual((await call(file)).body, { user: { id: 'u' }, workspaceId: 'w', status });
  }
  // An older mail service refuses the operation.
  answer = () => Response.json({}, { status: 400 });
  assert.equal((await call(file)).status, 400);
  answer = () => new Response(bytes, { headers: type, status: 502 });
  assert.equal((await call(file)).status, 503);
  // Bytes are the answer to this question alone.
  answer = () => new Response(bytes, { headers: type });
  assert.equal((await call({ op: 'read', ...ref })).status, 503);
  asked = [];
  for (const wrong of [{ version: undefined }, { position: undefined }, { name: undefined }, { path: '/etc' }]) assert.equal((await call({ ...file, ...wrong })).status, 400);
  assert.equal((await call({ ...file, workspaceId: 'other' })).status, 409);
  limited = true;
  assert.equal((await call(file)).status, 429);
  assert.equal(asked.length, 0);
});

test('losing the workspace never answers 403, which would sign the phone out', async () => {
  answer = () => Response.json({}, { status: 403 });
  assert.equal((await call({ op: 'list' })).status, 409);
});

test('the text is what the recipient reads, and a message text cannot show cannot be sent', async () => {
  answer = () => Response.json({ status: 'ok', draft: { ...stored, text: 'Pay 100', html: '<p>Pay <a href="https://example.org/x">1000</a></p>' } });
  const rich = (await call({ op: 'read', ...ref })).body.draft;
  assert.match(rich.text, /1000 \(https:\/\/example\.org\/x\)/);
  assert.match(rich.text, /Pay 100$/);
  answer = () => Response.json({ status: 'ok', draft: { ...stored, html: '<p style="display:none">secret</p>Hi' } });
  const closed = (await call({ op: 'read', ...ref })).body.draft;
  assert.deepEqual([closed.text, closed.canSend, closed.edit, closed.canDiscard], [null, false, null, true]);
  answer = () => Response.json({ status: 'ok', draft: { ...stored, text: null, html: null } });
  assert.equal((await call({ op: 'read', ...ref })).body.draft.canSend, false);
});

test('a draft with formatting says so, and shows it for the version on screen only', async () => {
  const rich = { ...stored, text: 'Pay 1000 on Friday', html: '<p>Pay <b>1000</b> on <a href="https://example.org/x">Friday</a></p><img src="https://example.org/p.png"><script>x()</script>' };
  answer = () => Response.json({ status: 'ok', draft: rich });
  assert.equal((await call({ op: 'read', ...ref })).body.draft.formatted, true);
  const look = { op: 'look', ...ref, version: 'v1' };
  const { status, body } = await call(look);
  assert.deepEqual([status, body.workspaceId, Object.keys(body).sort()], [200, 'w', ['formatted', 'user', 'workspaceId']]);
  // The mailbox is read like for the draft itself, with the same checks there.
  assert.deepEqual([asked[1].op, asked[1].args], ['read', { inbox_id: 'box', draft_id: 'd1' }]);
  assert.match(body.formatted.html, /^<p>Pay <b>1000<\/b> on <a href="link:0">Friday<\/a><\/p><span class="picture">/);
  assert.deepEqual(body.formatted.links, [{ text: 'Friday', href: 'https://example.org/x' }]);
  for (const row of [{ ...rich, html: null }, { ...rich, text: null, html: null }, { ...rich, html: '<p style="display:none">secret</p><b>Hi</b>' }, stored]) {
    answer = () => Response.json({ status: 'ok', draft: row });
    assert.equal((await call(look)).body.formatted, null);
  }
  // Not there any more is something else than can't be shown.
  for (const [found, status] of [[{ status: 'ok', draft: { ...rich, version: 'v2' } }, 'changed'], [{ status: 'gone' }, 'gone'], [{ status: 'failed', reason: 'reconnect' }, 'failed']] as const) {
    answer = () => Response.json(found);
    const missed = (await call(look)).body;
    assert.deepEqual([missed.status, 'formatted' in missed, 'draft' in missed], [status, false, false]);
  }
  answer = () => Response.json({}, { status: 503 });
  assert.equal((await call(look)).status, 503);
  assert.equal((await call({ op: 'look', ...ref })).status, 400);
  // Only paragraphs, and a text that can't be shown at all.
  for (const html of ['<p>Pay 1000 on Friday</p>', '<p style="display:none">secret</p><b>Hi</b>']) {
    answer = () => Response.json({ status: 'ok', draft: { ...rich, html } });
    assert.ok(!('formatted' in (await call({ op: 'read', ...ref })).body.draft), html);
  }
});

test('the first page is read ahead in one request, in the same shape as a read', async () => {
  const one = (await call({ op: 'read', ...ref })).body.draft;
  answer = () => Response.json({ drafts: [stored, { ...stored, id: 'd2', html: '<p style="display:none">secret</p>Hi' }] });
  const { body } = await call({ op: 'open', items: [{ ...ref, version: 'x' }, { mailboxId: 'box', id: 'd2' }] });
  assert.deepEqual(asked[1].args, { items: [{ inbox_id: 'box', draft_id: 'd1' }, { inbox_id: 'box', draft_id: 'd2' }] });
  assert.deepEqual(body.drafts[0], one);
  assert.deepEqual([body.drafts[1].text, body.drafts[1].canSend], [null, false]);
  assert.equal((await call({ op: 'open' })).status, 400);
  assert.equal((await call({ op: 'open', items: ['d1'] })).status, 400);
});

test('the list names a mailbox that failed, and a discard reports each draft', async () => {
  answer = () => Response.json({ drafts: [{ id: 'd1', inbox_id: 'box', mailbox: 'me@example.org', written_at: 't', subject: 's', to: ['a'], preview: 'p' }],
    failed: [{ inbox_id: 'b2', mailbox: 'x@example.org', reason: 'reconnect' }], cursor: 't|1' });
  const { body } = await call({ op: 'list', q: 'plan', cursor: null });
  assert.deepEqual(asked[0].args, { q: 'plan' });
  assert.deepEqual([body.drafts[0].unconfirmed, body.drafts[0].mailboxId, body.failed[0].mailboxId, body.cursor], [null, 'box', 'b2', 't|1']);
  answer = () => Response.json({ results: [{ inbox_id: 'box', draft_id: 'd1', status: 'failed', reason: 'reconnect' }] });
  assert.deepEqual((await call({ op: 'discard', items: [{ ...ref, version: 'v1' }, { ...ref, writtenAt: 't' }] })).body.results, [{ ...ref, status: 'failed', reason: 'reconnect' }]);
  assert.deepEqual(asked[1].args, { items: [{ inbox_id: 'box', draft_id: 'd1', version: 'v1' }, { inbox_id: 'box', draft_id: 'd1', written_at: 't' }] });
});
