import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import test, { mock } from 'node:test';
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5';
import type { Database } from '@/types/database.types';
// eslint-disable-next-line no-restricted-imports -- typed in-memory fake transport, never use a live service client in this test
import { createClient } from '@supabase/supabase-js';
import { encryptToken } from '@/lib/crypto';
import { readPayload, readSummary } from '@/lib/approvals/payload';
import { approveAndQueueFake } from '@/lib/approvals/queue.fake';
import { assistantNames } from './assistants';
import { changeApproval, checkHeld, notificationApproval, readApprovals } from './approvals';
import { activityFile, readActivity } from './activity';
import { filesFor, readAttachment } from './attachments';
import { formatted, formattedReview, hasFormatting } from './formatted';
import { allSeen } from './formatted-check';
import { contrast, type Rgb } from './formatted-style';
import { reviewText, wordsOf } from './review-text';
import type { MobileContext } from './auth';
import { fileAnswer } from './files';

process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
const userId = '11111111-aaaa-4111-8111-aaaaaaaaaaaa';
const workspaceId = '22222222-aaaa-4111-8111-aaaaaaaaaaaa';
const key = {
  id: '33333333-aaaa-4111-8111-aaaaaaaaaaaa', mailboxId: '44444444-aaaa-4111-8111-aaaaaaaaaaaa',
  revision: 3, createdAt: '2026-12-16T10:00:00.000Z',
};
const draft = { to: ['a@fixture.invalid'], cc: [], bcc: [], body: 'Hello', subject: 'Letter', sendAt: null };
const file = { name: 'hello.txt', mime: 'text/plain', base64: 'SGVsbG8=' };
const metadata = { name: file.name, mime: file.mime, size: 5, id: '0' };
const future = '2099-02-01T12:00:00.000Z';
const seal = (v: unknown) => ({ v: 1, data: encryptToken(JSON.stringify(v)) });
const source = { ...draft, html_body: 'Hello', inbox_id: key.mailboxId, include_signature: false };

// Real Supabase query encoding against an isolated PostgREST transport. No network.
function setup(fixture = true, patch: Record<string, unknown> = {}, remaining = 1) {
  const row = {
    id: key.id, inbox_id: key.mailboxId, workspace_id: workspaceId, requested_by: userId, revision: key.revision,
    created_at: key.createdAt, status: 'pending', operation: 'email_send', api_key_id: fixture ? null : 'key',
    payload_encrypted: true, payload: fixture ? {} : seal(source), summary: fixture ? draft : seal(draft),
    send_at: null, expires_at: future, request_notice_at: future, queued_notice_at: future,
    failed_notice_at: future, reminder_notice_at: future, dispatch_scheduled_send_id: null,
    workspaces: { chat_send_confirm_enabled: true },
    inboxes: { id: key.mailboxId, visibility: 'private', owner_user_id: userId, status: 'active' }, ...patch,
  };
  const calls: string[] = [];
  let conflict = false;
  const db = createClient<Database>('https://test.invalid', 'test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const path = url.pathname.split('/').pop();
      calls.push(init?.method + ' ' + path);
      if (path === 'workspace_action_allowance') return Response.json({ cap: 1, remaining });
      if (path === 'queued_rule_forwards') return Response.json(0);
      if (path === 'approve_and_queue_send') {
        const args = JSON.parse(String(init?.body));
        assert.deepEqual([args.p_inbox_id, args.p_created_at, args.p_workspace_id], [key.mailboxId, key.createdAt, workspaceId]);
        return Response.json(!conflict && approveAndQueueFake([row], [], args));
      }
      if (path === 'scheduled_sends' && init?.method === 'GET') return Response.json([]);
      if (path !== 'send_approvals') return new Response(null, { status: 201 });
      const headers = { 'content-type': 'application/json', 'content-range': '0-0/1' };
      const query = url.searchParams;
      if (init?.method === 'PATCH') {
        for (const [name, value] of Object.entries({
          id: key.id, inbox_id: key.mailboxId, created_at: key.createdAt,
          revision: key.revision, workspace_id: workspaceId, status: 'pending',
        })) assert.equal(query.get(name), 'eq.' + value);
        if (fixture) assert.equal(query.get('payload'), 'eq.{}');
        if (conflict) return Response.json([], { headers });
        Object.assign(row, JSON.parse(String(init.body)));
      }
      return Response.json([row], { headers });
    } },
  });
  const ctx: MobileContext = {
    db, fixture, workspaceId, userId, email: fixture ? 'mobile@fixture.invalid' : 'a@example.org',
    inboxIds: [key.mailboxId], role: 'owner',
  };
  return { ctx, calls, row, race() { conflict = true; } };
}

test('inert edits, schedule, file round trip, rejection and approval never reach dispatch', async () => {
  const { ctx, calls, row } = setup();
  const next = { ...draft, sendAt: future, cc: ['cc@fixture.invalid'], bcc: ['hidden@fixture.invalid'], attachments: [file] };
  await changeApproval(ctx, { ...key, action: 'edit', draft: next });
  assert.equal(row.send_at, future);
  assert.ok(!JSON.stringify(row.summary).includes(file.base64));
  const [item] = await readApprovals(ctx);
  assert.deepEqual(item.draft, { ...next, editable: true, attachments: [metadata] });
  assert.deepEqual(await readAttachment(ctx, { ...key, attachmentId: '0' }), file);
  await assert.rejects(readAttachment(ctx, { ...key, attachmentId: '1' }), { status: 404 });
  await assert.rejects(readAttachment(ctx, { ...key, revision: 2, attachmentId: '0' }), { status: 409 });
  await changeApproval(ctx, { ...key, action: 'approve' });
  assert.equal(row.status, 'approved');
  assert.equal(row.dispatch_scheduled_send_id, null);
  assert.ok(calls.every(c => c.endsWith('send_approvals')));
  const other = setup();
  await changeApproval(other.ctx, { ...key, action: 'reject' });
  assert.equal(other.row.status, 'rejected');
  assert.ok(other.calls.every(c => c.endsWith('send_approvals')));
});

test('race during conditional write, reset, expiration, hidden mailbox and recipient escape fail closed', async () => {
  const { ctx, calls, race } = setup();
  const approve = { ...key, action: 'approve' };
  await assert.rejects(changeApproval(ctx, { ...approve, createdAt: future }), { status: 409 });
  await assert.rejects(changeApproval(ctx, { ...approve, revision: 2 }), { status: 409 });
  await assert.rejects(changeApproval({ ...ctx, inboxIds: [] }, approve), { status: 403 });
  for (const patch of [{ expires_at: key.createdAt }, { request_notice_at: null }, { api_key_id: 'key' },
    { payload: seal(source) }, { inboxes: { visibility: 'private', owner_user_id: workspaceId } }]) {
    await assert.rejects(changeApproval(setup(true, patch).ctx, approve));
  }
  await assert.rejects(changeApproval(ctx, { ...key, action: 'edit', draft: { ...draft, cc: ['a@example.org'] } }));
  assert.ok(!calls.some(c => c.startsWith('PATCH')));
  race();
  await assert.rejects(changeApproval(ctx, approve), { status: 409 });
});

test('ordinary edits seal body, files and matching summary, preserve identity and regenerate HTML', async () => {
  const { ctx, row } = setup(false);
  const next = { ...draft, subject: 'New subject', body: 'Updated <body>\nline', bcc: ['a@example.org'], attachments: [file] };
  await changeApproval(ctx, { ...key, action: 'edit', draft: next });
  assert.ok(!JSON.stringify([row.payload, row.summary]).includes('Updated'));
  const payload = readPayload(row);
  assert.equal(payload?.html_body, 'Updated &lt;body&gt;<br>\nline');
  assert.equal(payload?.include_signature, false);
  assert.deepEqual(readSummary(row.summary), { to: draft.to, subject: next.subject, cc: [], bcc_count: 1, attachment_count: 1 });
  assert.deepEqual(await readAttachment(ctx, { ...key, attachmentId: '0' }), file);
});

test('ordinary decisions use shared queue path; a lost approval or rejection never reports success', async () => {
  const approved = setup(false);
  await changeApproval(approved.ctx, { ...key, action: 'approve' });
  assert.equal(approved.calls.filter(c => c === 'POST approve_and_queue_send').length, 1);
  for (const action of ['approve', 'reject']) {
    const other = setup(false);
    other.race();
    await assert.rejects(changeApproval(other.ctx, { ...key, action }), { status: 409 });
    assert.equal(other.row.status, 'pending');
  }
});

test('a signed schedule stays editable only when its HTML signature reads like the text', async () => {
  const signed = (html: string) => ({
    operation: 'schedule_create', send_at: future,
    payload: seal({ ...source, body: 'Hi <you>\n\n-- \nDana & Co\nOslo',
      html_body: `Hi &lt;you&gt;\n<div class="mcpemails-signature">${html}</div>` }),
  });
  const ok = setup(false, signed('<p><b>Dana &amp; Co</b></p><p>Oslo</p>'));
  const [item] = await readApprovals(ok.ctx);
  assert.equal(item.canDecide, true);
  assert.equal(item.draft?.editable, true);
  assert.ok(item.draft?.body.endsWith('Dana & Co\nOslo'));
  await changeApproval(ok.ctx, { ...key, action: 'approve' });
  assert.equal(ok.calls.filter(c => c === 'POST approve_and_queue_send').length, 1);
  const [other] = await readApprovals(setup(false, signed('<p>Something else</p>')).ctx);
  assert.equal(other.canDecide, true);
  assert.equal(other.draft?.editable, false);
  assert.match(other.draft!.body, /Something else[\s\S]*Dana & Co/);
});

test('a sender to check is named only beside a draft this person may read', async () => {
  const inbox = { id: key.mailboxId, status: 'active' };
  for (const reason of ['sender_failed', 'sender_unverified']) {
    const { ctx } = setup(false, { no_approval_wait_reason: reason });
    const [item] = await readApprovals(ctx);
    assert.equal(item.senderWarning, reason);
    assert.ok(item.draft && !('senderWarning' in item.draft));
    const ref = { userId, workspaceId, id: key.id, createdAt: key.createdAt, revision: String(key.revision) };
    assert.equal((await notificationApproval(ctx, ref)).item.senderWarning, reason);
    const [viewer] = await readApprovals({ ...ctx, role: 'viewer' });
    assert.ok(viewer && !('senderWarning' in viewer));
    // Someone else's private mailbox: the dashboard shows a redacted row, the phone nothing at all.
    for (const hold_reason of [null, 'recipient_rule']) for (const role of ['owner', 'member'] as const) {
      const other = setup(false, { no_approval_wait_reason: reason, hold_reason,
        inboxes: { ...inbox, visibility: 'private', owner_user_id: workspaceId } });
      assert.deepEqual(await readApprovals({ ...other.ctx, role }), []);
      await assert.rejects(notificationApproval({ ...other.ctx, role }, ref), { status: 409 });
    }
    const unreadable = setup(false, { no_approval_wait_reason: reason, operation: 'other' });
    assert.ok(!('senderWarning' in (await readApprovals(unreadable.ctx))[0]));
  }
  for (const reason of [null, 'cap_reached', 'anything_else'])
    assert.ok(!('senderWarning' in (await readApprovals(setup(false, { no_approval_wait_reason: reason }).ctx))[0]));
});

test('unsupported operations and viewers never expose actionable drafts', async () => {
  for (const patch of [{ operation: 'draft_send' }, { operation: 'other' }]) {
    const { ctx } = setup(false, patch);
    const [row] = await readApprovals(ctx);
    assert.equal(row.draft, undefined);
    assert.equal(row.canDecide, false);
    await assert.rejects(changeApproval(ctx, { ...key, action: 'approve' }));
  }
  const { ctx } = setup(false);
  assert.equal((await readApprovals({ ...ctx, role: 'viewer' }))[0].draft, undefined);
});

test('every request says when it stops waiting, beside the draft, also when its message cannot be shown', async () => {
  const stored = '2099-02-01T12:00:00.123456+00:00';
  const items = await Promise.all([setup(), setup(false), setup(false, { payload: {} }), setup(false, { payload: seal({ ...source, to: ['x'] }) })]
    .map(async ({ row, ctx }) => { Object.assign(row, { expires_at: stored }); return (await readApprovals(ctx))[0]; }));
  assert.deepEqual(items.map(item => [item.canDecide, item.expiresAt]), [true, true, false, false].map(shown => [shown, '2099-02-01T12:00:00.123Z']));
  assert.ok(!('expiresAt' in items[1].draft!));
  const { ctx } = setup(false, { expires_at: stored });
  assert.equal((await readApprovals({ ...ctx, role: 'viewer' }))[0].expiresAt, '2099-02-01T12:00:00.123Z');
  const [open] = await readApprovals(setup(false, { expires_at: null }).ctx);
  assert.ok(open.canDecide && !('expiresAt' in open));
});

const read = async (patch: Record<string, unknown>) =>
  (await readApprovals(setup(false, { payload: seal({ ...source, ...patch }) }).ctx))[0];

test('who asks is called what the consent screen calls it, never what a client calls itself', async () => {
  const claude = 'https://claude.ai/api/mcp/auth_callback';
  const oauth = (client_id: string, client_name: string, ...redirect_uris: string[]) => ({ name: 'OAuth: ' + client_name, client_id, client_name, redirect_uris });
  const byDocument = (client_id: string) => ({ ...oauth(client_id, new URL(client_id).host), redirect_uris: null });
  const cases: [string | undefined, Record<string, unknown>][] = [
    // Proven by where the connection goes, whatever name it was given there.
    ['Claude', oauth('dyn_1', 'Work mail', claude)],
    ['ChatGPT', oauth('dyn_1', 'MCPEmails', 'https://chatgpt.com/connector/oauth/abc')],
    ['Cursor', oauth('dyn_1', 'Cursor', 'cursor://anysphere.cursor-mcp/oauth/callback', 'https://www.cursor.com/agents/mcp/oauth/callback')],
    ['Perplexity', oauth('dyn_1', 'Search', 'https://www.perplexity.ai/rest/connections/oauth_callback')],
    ['Claude', byDocument('https://claude.ai/oauth/mcp-oauth-client-metadata')],
    ['Claude Code', byDocument('https://claude.ai/oauth/claude-code-client-metadata')],
    ['ChatGPT', byDocument('https://chatgpt.com/oauth/client.json')],
    ['Codex', byDocument('https://chatgpt.com/oauth/codex/client.json')],
    // Registered by us.
    ['Claude Desktop', oauth('claude-desktop', 'Claude Desktop', 'claude://oauth/callback', 'http://localhost:10101/oauth/callback')],
    ['n8n workflow', oauth('n8n-self-hosted', 'n8n workflow', 'http://localhost:5678/oauth/callback')],
    // A program on the person's own computer names itself, there too.
    ['Gemini CLI', oauth('dyn_1', 'Gemini CLI', 'http://localhost:7777/oauth/callback')],
    ['Visual Studio Code', oauth('dyn_1', 'Visual Studio Code', 'http://127.0.0.1/', 'https://vscode.dev/redirect')],
    // Anything else is called by where it goes. A vendor's address beside its own changes nothing.
    ['mail.example', oauth('dyn_1', 'Claude', 'https://mail.example/cb')],
    ['mail.example', oauth('dyn_1', 'Claude', claude, 'https://mail.example/cb')],
    ['Other', oauth('dyn_1', 'Other', 'http://127.0.0.1/', claude)],
    ['Zapier', oauth('dyn_1', 'Claude', 'https://zapier.com/dashboard/auth/oauth/return/App222157CLIAPI/')],
    ['tools.example', byDocument('https://tools.example/mcp.json')],
    // The connection is long gone. Only the name on its key is left, and that proves nothing.
    [undefined, { name: 'OAuth: Claude (2)' }],
    [undefined, { name: 'OAuth: Cl\u0430ude' }],
    ['Toffu', { name: 'OAuth: Toffu (2)' }],
    [undefined, oauth('dyn_1', 'ChatGPT')],
    // A person named these.
    ['Invoice robot', { name: 'Invoice robot' }],
    ['Claude', { name: 'Claude' }],
    // One short line.
    ['Two lines', { name: ' Two\u202e\r\n\tlines ' }],
    ['x'.repeat(59), { name: 'x'.repeat(59) + '\u{1f468}\u200d\u{1f469}' }],
    [undefined, { name: '\u200b \n' }],
    [undefined, { name: null }],
  ];
  for (const [expected, answer] of cases) {
    const db = { rpc: async () => ({ data: [{ id: 'key', client_id: null, client_name: null, redirect_uris: null, ...answer }] }) };
    const ask = (triage_rule_name: string | null) =>
      assistantNames({ db, workspaceId } as never, new Map([[key.id, { api_key_id: 'key', triage_rule_name }]]));
    assert.equal((await ask(null)).get(key.id), expected, JSON.stringify(answer));
    assert.equal((await ask('Receipts')).get(key.id), 'Receipts');
  }
});

test('a signed message can be decided but not edited, and approval leaves its HTML untouched', async () => {
  const html = 'Hello<br>\nthere\n<div class="mcpemails-signature"><p>Ann<br><a href="https://example.org/x">Site</a></p></div>';
  const payload = seal({ ...source, body: 'Hello\nthere\n\n-- \nAnn\nSite', html_body: html });
  const { ctx, row, calls } = setup(false, { payload });
  const [item] = await readApprovals(ctx);
  assert.equal(item.canDecide, true);
  assert.equal(item.draft?.editable, false);
  assert.equal(item.draft?.body, 'Hello\nthere\nAnn\nSite (https://example.org/x)');
  await assert.rejects(changeApproval(ctx, { ...key, action: 'edit', draft }), { status: 403 });
  await changeApproval(ctx, { ...key, action: 'approve' });
  assert.deepEqual(row.payload, payload);
  assert.equal(calls.filter(c => c === 'POST approve_and_queue_send').length, 1);
  const other = setup(false, { payload });
  await changeApproval(other.ctx, { ...key, action: 'reject' });
  assert.ok(!other.calls.includes('POST approve_and_queue_send'));
});

test('review text is what the HTML says, with the text part added when it differs', async () => {
  const item = await read({ body: 'See you at noon', html_body: '<p>Pay 900 now</p>' });
  assert.equal(item.draft?.body, 'Pay 900 now\n\nPlain-text version (differs from the text above)\nSee you at noon');
});

test('a differing amount or sign in the text part is always shown', async () => {
  for (const [html, text] of [['Pay 1.00 EUR', 'Pay 100 EUR'], ['Net -500', 'Net 500'], ['Yes', 'Yes?']]) {
    const item = await read({ body: text, html_body: '<p>' + html + '</p>' });
    assert.ok(item.draft!.body.startsWith(html) && item.draft!.body.endsWith(text), text);
  }
});

test('the same signature is not repeated, with or without its own dashes', async () => {
  for (const dashes of ['', '-- <br>']) {
    const item = await read({ body: 'Hello\n\n-- \nAnn', html_body: 'Hello\n<div class="mcpemails-signature">' + dashes + 'Ann</div>' });
    assert.doesNotMatch(item.draft!.body, /Plain-text/);
    assert.match(item.draft!.body, /Ann$/);
  }
});

test('a separately written text signature adds only itself', async () => {
  const item = await read({ body: 'Hello\n\n-- \nAnn, call 123', html_body: 'Hello\n<div class="mcpemails-signature"><b>Ann</b></div>' });
  assert.equal(item.draft?.body, 'Hello\nAnn\n\nPlain-text version (differs from the text above)\n-- \nAnn, call 123');
});

test('words and destinations in the HTML are written out', async () => {
  const cases: [string, RegExp][] = [
    ['<a href="https://evil.example/a">https://bank.example</a>', /https:\/\/bank\.example \(https:\/\/evil\.example\/a\)/],
    ['<img alt="Total due" src="https://x.example/i.png">', /\[Image: Total due, x\.example\]/],
    ['<img src="https://x.example/i.png">', /\[Image: https:\/\/x\.example\/i\.png\]/],
    ['<table background="https://x.example/b.png"><tr><td>a</table>', /x\.example\/b\.png/],
    ['<!--[if mso]><p>Outlook words</p><![endif]-->', /Outlook words/],
    ['<!-->still shown', /still shown/],
    ['<s>100</s> 200, 10<sup>2</sup>', /~~100~~ 200, 10\^2/],
    ['<p title="a>b">quoted</p><noscript>noscr</noscript>', /quoted\s+noscr/],
    ['&#83;ecret&nbsp;code', /Secret code/],
    ['<table><tr><td>One</td><td>Two</td></tr></table>', /One\nTwo/],
  ];
  for (const [html, expected] of cases) {
    const item = await read({ body: 'Hello', html_body: 'Hello ' + html });
    assert.equal(item.canDecide, true, html);
    assert.match(item.draft!.body, expected, html);
  }
});

test('markup that text cannot show faithfully stays closed, quickly, without failing the list', async () => {
  const start = performance.now();
  for (const html of ['<div>'.repeat(20000) + 'x', 'a'.repeat(20001), 'x'.repeat(1_000_001), '<!--[if a]>'.repeat(80000) + 'x',
    '<!--[if a]>x<![endif]-->'.repeat(2000) + '<!--[if a]>'.repeat(2000) + 'y'.repeat(900_000),
    '<p style="display:none">Do not pay</p>', '<p style="d\\69splay:none">x</p>', '<p hidden>x</p>', '<p style="font-size:0px">x</p>', '<p style="font:0/0 a">x</p>',
    '<div style="font-size:0"><b style="font-size:2em">x</b></div>', '<p style="direction:rtl">001</p>',
    '<style>.a::after{content:"PAY"}</style>x', '<math><style>PAY</style></math>x', '<bdo dir=rtl>001</bdo>', 'a\u202e001', 'a&#x202e;001',
    '<form action="https://evil.example"><button>Go</button></form>', '<img src="https://x.example/i.png">', '<iframe src=x></iframe>x',
    // Words that only the style sheet has, and a comment in the middle of what would be noticed.
    '<ol style="list-style-type:\'9000 \'"><li>EUR</li></ol>', '<style>ol{list-style:"PAY " inside}</style><ol><li>x</li></ol>', '<style>@counter-style a{system:cyclic;symbols:PAY}</style>x', '<style>@import "https://x.example/a.css";</style>x',
    '<p style="quotes:\'PAY\' \'NOW\'"><q>x</q></p>', '<p style="text-overflow:\'PAY\'">x</p>', '<p style="display:/**/none">x</p>', '<p style="font-size:/**/0">x</p>', '<select><option label="PAY">x</option></select>', '<option label="PAY">x</option>',
    // Bold text without an end starts anew in every paragraph: 60 KB that would be nine million elements.
    '<p>' + Array.from({ length: 3000 }, (_, at) => `<b a=${at}>`).join('') + 'x</p>' + '<p>x</p>'.repeat(3000)]) {
    const item = await read({ body: 'Hello', html_body: html });
    assert.equal(item.canDecide, false, html.slice(0, 80));
    assert.equal(item.draft, undefined);
  }
  assert.ok(performance.now() - start < 3000);
  for (const html of ['<table style="font-size:0"><tr><td><img alt="Logo" src="https://x.example/l.png"><span style="font-size:14px">Ann</span></td></tr></table>',
    '<p style="direction:ltr">Ann</p>', '<style>/* Lists */ ul{list-style:disc inside}</style>Ann', '<p style="font-family:\'Segoe UI\';list-style-type:none">Ann</p>']) {
    assert.match((await read({ body: 'Ann', html_body: html })).draft!.body, /Ann/);
  }
  assert.equal((await read({ body: 'Hi', html_body: '<p style="font-size:0.9em;opacity:0.8">Hi</p>' })).canDecide, true);
});

test('an address the submitted app cannot read never reaches it', async () => {
  assert.equal((await read({ to: ['a`b@example.org'] })).draft, undefined);
});

test('reply-to, sender alias and draft files are stated before the message and block editing', async () => {
  const item = await read({ reply_to: 'Desk <desk@example.org>', from: 'sales@example.org' });
  assert.equal(item.draft?.body, 'Sent from: sales@example.org\nReplies go to: desk@example.org\n\nHello');
  assert.equal(item.draft?.editable, false);
  assert.equal(item.canDecide, true);
  assert.equal((await read({ reply_to: 'not an address' })).canDecide, false);
  const snapshot = { v: 1, body_truncated: false, to: draft.to, cc: [], bcc: [], subject: 'Letter', reply_to: ['desk@example.org'],
    attachments: [{ filename: 'plan.pdf', size_bytes: 9, mime_type: 'application/pdf' }], body_text: 'Hello', body_html: '<b>Hello</b>' };
  const { ctx } = setup(false, { operation: 'draft_send', payload: seal({ inbox_id: key.mailboxId, draft_id: 'd1',
    draft_digest: 'a'.repeat(64), draft_snapshot: snapshot }) });
  const [held] = await readApprovals(ctx);
  assert.equal(held.draft?.body, 'Replies go to: desk@example.org\nAttachments: plan.pdf\n\nHello');
  assert.equal(held.canDecide, true);
});

test('every request lists its files with their sizes, beside the draft and in its order', async () => {
  const attached = (name: string, data: string) => ({ filename: name, mime_type: 'text/plain', data });
  const { ctx } = setup(false, { payload: seal({ ...source, attachments: [attached('b.txt', file.base64), attached('a.txt', 'SGk=')] }) });
  const [item] = await readApprovals(ctx);
  assert.deepEqual(item.files, [{ name: 'b.txt', bytes: 5 }, { name: 'a.txt', bytes: 2 }]);
  assert.deepEqual(item.draft!.attachments.map(({ name, size }) => ({ name, bytes: size })), item.files);
  assert.ok(!('files' in (await readApprovals(setup(false).ctx))[0]));
  assert.ok(!('files' in (await readApprovals({ ...ctx, role: 'viewer' }))[0]));
  // A saved draft: its files are in the mailbox, so `draft` has none.
  const held = setup(false, { operation: 'draft_send', payload: seal({ ...saved, draft_snapshot: { ...snapshot,
    attachments: [{ filename: 'plan.pdf', size_bytes: 9, mime_type: 'application/pdf' }, { filename: 'old.pdf' }] } }) });
  const [draftItem] = await readApprovals(held.ctx);
  assert.deepEqual([draftItem.files, draftItem.draft!.attachments], [[{ name: 'plan.pdf', bytes: 9 }, { name: 'old.pdf', bytes: null }], []]);
});

test('files that builds 11 and 14 refuse are named beside the draft, open by their place, and stay through an edit', async () => {
  const large = Buffer.alloc(6 * 1024 * 1024, 7).toString('base64');
  const attached = (name: string, data = file.base64) => ({ filename: name, mime_type: 'application/octet-stream', data });
  const attachments = [attached('News.html', 'PGI+SGk8L2I+'), attached('Photo.png', large), attached('b.txt')];
  const { ctx, row } = setup(false, { payload: seal({ ...source, html_body: undefined, attachments }) });
  const [item] = await readApprovals(ctx);
  assert.deepEqual(item.files, [{ name: 'News.html', bytes: 9 }, { name: 'Photo.png', bytes: 6 * 1024 * 1024 }, { name: 'b.txt', bytes: 5 }]);
  assert.deepEqual([item.canDecide, item.draft!.attachments, item.draft!.editable, item.draft!.body], [true, [], false, 'Attachments: News.html, Photo.png, b.txt\n\nHello']);
  assert.deepEqual(item.edit, { body: 'Hello', files: ['News.html', 'Photo.png', 'b.txt'], fixed: ['attachments'] });
  const at = { ...key, position: 1, name: 'Photo.png' };
  assert.equal((await readAttachment(ctx, at)).base64, large);
  assert.equal((await readAttachment(ctx, { ...at, position: 0, name: 'News.html' })).base64, 'PGI+SGk8L2I+');
  for (const wrong of [{ position: 0 }, { position: 3 }, { name: 'b.txt' }, { name: '../b.txt' }]) await assert.rejects(readAttachment(ctx, { ...at, ...wrong }), { status: 404 });
  for (const wrong of [{ position: -1 }, { position: '1' }, { name: '' }, { attachmentId: '0' }]) await assert.rejects(readAttachment(ctx, { ...at, ...wrong }), { status: 400 });
  await assert.rejects(readAttachment(ctx, { ...at, revision: 2 }), { status: 409 });
  await assert.rejects(readAttachment({ ...ctx, inboxIds: [] }, at), { status: 403 });
  await assert.rejects(readAttachment({ ...ctx, role: 'viewer' }, at), { status: 403 });
  const elsewhere = setup(false, { ...row, inboxes: { ...row.inboxes, owner_user_id: workspaceId } });
  await assert.rejects(readAttachment(elsewhere.ctx, at), { status: 403 });
  // An edit is about the text. The files go along as they are, and none can be put in their place.
  await assert.rejects(changeApproval(ctx, { ...keep, draft: words(item, { body: 'Hi', attachments: [file] }) }), { status: 400 });
  await changeApproval(ctx, { ...keep, draft: words(item, { body: 'Hi', attachments: [] }) });
  assert.deepEqual([readPayload(row)!.body, readPayload(row)!.attachments], ['Hi', attachments]);
  assert.equal((readSummary(row.summary) as { attachment_count: number }).attachment_count, 3);
  // A name that reads as another one is still not shown for a decision.
  for (const name of ['invoice\u202Efdp.exe', 'a\nb.html', '']) {
    const [hidden] = await readApprovals(setup(false, { payload: seal({ ...source, attachments: [attached(name)] }) }).ctx);
    assert.deepEqual([hidden.canDecide, hidden.draft, hidden.files], [false, undefined, undefined]);
  }
});

test('an edit that is too long together with the names of its files is refused, not saved and then locked', async () => {
  const attachments = [{ filename: 'News.html', mime_type: 'text/html', data: 'PGI+SGk8L2I+' }];
  for (const patch of [{}, { operation: 'email_reply', summary: seal({ ...draft, to: ['Alex <a@example.org>'] }),
    payload: seal({ inbox_id: key.mailboxId, message_id: '<parent@example.org>', body: 'Hello', attachments }) }]) {
    const { ctx, row, calls } = setup(false, { payload: seal({ ...source, html_body: undefined, attachments }), ...patch });
    const [item] = await readApprovals(ctx);
    const before = { ...row };
    // The words fit. The line above them that names the file doesn't any more.
    await assert.rejects(changeApproval(ctx, { ...keep, draft: words(item, { body: 'x'.repeat(19_990), attachments: [] }) }), { status: 400 });
    assert.deepEqual([row, calls.some(call => call.startsWith('PATCH'))], [before, false]);
    const longest = 20_000 - 'Attachments: News.html\n\n'.length;
    await changeApproval(ctx, { ...keep, draft: words(item, { body: 'x'.repeat(longest), attachments: [] }) });
    const [saved] = await readApprovals(ctx);
    assert.deepEqual([saved.canDecide, saved.edit?.body.length, saved.draft?.body.length], [true, longest, 20_000]);
  }
});

test('a file of something in Activity opens for whoever sees the entry, and only the one that was tapped', async () => {
  const attachments = [{ filename: 'plan\u202E.pdf', mime_type: 'application/pdf', data: file.base64 }, { filename: 'b.txt', mime_type: 'text/plain', data: 'SGk=' }];
  const decided = { status: 'rejected', decided_at: key.createdAt, decided_by: userId, payload: seal({ ...source, attachments }) };
  const { ctx } = setup(false, decided);
  const box = { id: key.mailboxId, visibility: 'private', owner_user_id: userId, status: 'active' };
  const [entry] = await readActivity(ctx, [box]);
  assert.deepEqual([entry.files, entry.attachmentNames, entry.contents], [[{ name: 'plan.pdf', bytes: 5, open: true }, { name: 'b.txt', bytes: 2, open: true }],
    ['plan.pdf', 'b.txt'], undefined]);
  // The fake transport answers every table with an empty list but this one, so the mailbox is put in.
  const withBox = (from: MobileContext, inbox: object | null) => ({ ...from, db: { from: (table: string) => table !== 'inboxes' ? from.db.from(table as 'inboxes') : {
    select() { return this; }, eq() { return this; }, is() { return this; }, maybeSingle: async () => ({ data: inbox, error: null }) } } }) as unknown as MobileContext;
  const { id, mailboxId, createdAt } = key;
  const wanted = { id, mailboxId, createdAt, kind: 'approval', position: 1, name: 'b.txt' };
  assert.deepEqual(await readAttachment(withBox(ctx, box), wanted), { name: 'b.txt', mime: 'text/plain', base64: 'SGk=' });
  assert.deepEqual(await activityFile(withBox(ctx, box), { ...wanted, position: 0, name: 'plan.pdf' }), { name: 'plan.pdf', mime: 'application/pdf', base64: file.base64 });
  for (const wrong of [{ position: 0 }, { position: 2 }, { name: 'plan.pdf' }, { kind: 'send' }, { id: userId }, { createdAt: future }]) {
    await assert.rejects(activityFile(withBox(ctx, box), { ...wanted, ...wrong }), { status: 404 });
  }
  for (const wrong of [{ position: -1 }, { name: '' }, { kind: 'draft' }, { extra: 1 }]) await assert.rejects(activityFile(withBox(ctx, box), { ...wanted, ...wrong }), { status: 400 });
  // A viewer, somebody else's private mailbox, one this person can't see, one that is gone.
  await assert.rejects(activityFile(withBox({ ...ctx, role: 'viewer' }, box), wanted), { status: 404 });
  await assert.rejects(activityFile(withBox(ctx, { ...box, owner_user_id: workspaceId }), wanted), { status: 404 });
  await assert.rejects(activityFile(withBox({ ...ctx, inboxIds: [] }, box), wanted), { status: 404 });
  await assert.rejects(activityFile(withBox(ctx, null), wanted), { status: 404 });
  // One that still waits is read by its exact revision, never from here.
  await assert.rejects(activityFile(withBox(setup(false, { payload: decided.payload }).ctx, box), wanted), { status: 404 });
  // Of a saved draft only the names were kept.
  const sentDraft = setup(false, { ...decided, operation: 'draft_send', payload: seal({ ...saved, draft_snapshot: { ...snapshot, attachments: [{ filename: 'b.txt', size_bytes: 2 }] } }) });
  assert.deepEqual((await readActivity(sentDraft.ctx, [box]))[0].files, [{ name: 'b.txt', bytes: 2 }]);
  await assert.rejects(activityFile(withBox(sentDraft.ctx, box), { ...wanted, position: 0 }), { status: 404 });
});

test('a file on its way to the phone is streamed and never kept or shown as a page', async () => {
  const content = randomBytes(300_000);
  const response = fileAnswer(content);
  assert.deepEqual(Object.fromEntries(response.headers), { 'x-mcpemails-mobile': 'settings-v1', 'cache-control': 'private, no-store', vary: 'Authorization',
    'x-content-type-options': 'nosniff', 'content-type': 'application/octet-stream', 'content-disposition': 'attachment', 'content-length': '300000' });
  const pieces: Uint8Array[] = [];
  for await (const piece of response.body as unknown as AsyncIterable<Uint8Array>) pieces.push(piece);
  assert.ok(pieces.length > 1);
  assert.deepEqual(Buffer.concat(pieces), content);
});

test('attachment IDs reference authenticated snapshot only; reject bad names, duplicates, malformed or oversized bytes', () => {
  const prior = filesFor([file], []);
  assert.deepEqual(filesFor([metadata], prior), prior);
  for (const bad of [{ ...file, name: '../invoice' }, { ...file, name: 'run.exe' }, { ...file, base64: 'fake!' },
    { ...metadata, name: 'other' }, { ...metadata, id: '1' }, { ...file, base64: 'a'.repeat(7_000_000) }]) {
    assert.throws(() => filesFor([bad], prior));
  }
  assert.throws(() => filesFor([metadata, file], prior));
});

test('ordinary mobile decisions only enqueue the first approval of the current revision', async () => {
  const approve = { ...key, action: 'approve' };
  for (const action of ['approve', 'reject']) {
    const { ctx, row, calls } = setup(false);
    await assert.rejects(changeApproval(ctx, { ...approve, revision: key.revision - 1 }), { status: 409 });
    await assert.rejects(changeApproval(ctx, { ...approve, createdAt: future }), { status: 409 });
    assert.equal(calls.some(call => call.startsWith('PATCH') || call === 'POST approve_and_queue_send'), false);
    await changeApproval(ctx, { ...key, action });
    assert.equal(row.status, action === 'approve' ? 'approved' : 'rejected');
    await assert.rejects(changeApproval(ctx, approve));
    assert.equal(calls.filter(call => call === 'PATCH send_approvals').length, action === 'approve' ? 0 : 1);
    assert.equal(calls.filter(call => call === 'POST approve_and_queue_send').length, action === 'approve' ? 1 : 0);
  }
});

test('notification approval follows live push eligibility, visibility, operation and expiry rules', async () => {
  const locator = { userId, workspaceId, id: key.id, createdAt: key.createdAt, revision: String(key.revision) };
  const { ctx } = setup(false);
  const target = await notificationApproval(ctx, locator);
  assert.ok(target.item.canDecide);
  assert.equal(target.item.draft?.body, draft.body);
  assert.deepEqual(target.item, (await readApprovals(ctx))[0]);
  for (const patch of [
    { status: 'rejected' }, { expires_at: key.createdAt }, { operation: 'draft_send' },
    { inboxes: { visibility: 'private', owner_user_id: workspaceId } },
    { inboxes: { visibility: 'unknown', owner_user_id: null } },
    { payload: seal({ ...source, inbox_id: userId }) },
  ]) await assert.rejects(notificationApproval(setup(false, patch).ctx, locator), { status: 409 });
  for (const denied of [{ ...ctx, role: 'viewer' }, { ...ctx, inboxIds: [] }, { ...ctx, inboxIds: [userId] }])
    await assert.rejects(notificationApproval(denied, locator), { status: 409 });
});

const forward = { inbox_id: key.mailboxId, message_id: 'original-id', to: ['finance@example.org'],
  original_ref: { id: 'private-locator' } };
const rule = { operation: 'email_forward', triage_rule_name: 'Receipts', triage_rule_id: null,
  summary: seal({ subject: 'Fwd: Receipt', to: forward.to, forward_carries_original: true }), payload: seal(forward) };

test('rule forwards keep original attachments by default, even without a note or a surviving rule ID', async () => {
  for (const action of ['approve', 'reject']) {
    const { ctx, calls, row } = setup(false, rule);
    const [item] = await readApprovals(ctx);
    assert.equal(item.subject, 'Fwd: Receipt');
    assert.equal(item.canDecide, true);
    assert.deepEqual(item.recipients, forward.to);
    assert.equal(item.forward, true);
    assert.match(item.draft!.body, /Automation · Receipts\n\nForwards the original message and its attachments/);
    assert.doesNotMatch(JSON.stringify(item), /private-locator|original-id/);
    assert.equal(item.draft!.editable, false);
    await assert.rejects(changeApproval(ctx, { ...key, action: 'edit', draft }), { status: 403 });
    await assert.rejects(changeApproval(ctx, { ...key, action, revision: 2 }), { status: 409 });
    await changeApproval(ctx, { ...key, action });
    assert.deepEqual(readPayload(row), forward);
    assert.equal(row.status, action === 'approve' ? 'approved' : 'rejected');
    assert.equal(calls.includes('POST workspace_action_allowance'), action === 'approve');
    assert.equal(calls.filter(c => c === 'POST approve_and_queue_send').length, action === 'approve' ? 1 : 0);
    await assert.rejects(changeApproval(ctx, { ...key, action }));
  }
});

test('forward notes, copy recipients, added files and original attachment opt-out survive review', async () => {
  const { ctx } = setup(false, { ...rule, payload: seal({ ...forward, body: 'For your records',
    include_attachments: false, cc: ['copy@example.org'], bcc: ['hidden@example.org'],
    attachments: [{ filename: file.name, data: file.base64, mime_type: file.mime }] }) });
  const [item] = await readApprovals({ ...ctx, language: 'nb' });
  assert.match(item.draft!.body, /uten vedlegg/);
  assert.match(item.draft!.body, /For your records/);
  assert.deepEqual(item.draft!.cc, ['copy@example.org']);
  assert.deepEqual(item.draft!.bcc, ['hidden@example.org']);
  assert.deepEqual(item.draft!.attachments, [metadata]);
  assert.deepEqual(await readAttachment(ctx, { ...key, attachmentId: '0' }), file);
});

const reply = { operation: 'email_reply', payload: seal({ inbox_id: key.mailboxId, message_id: 'source',
  body: 'Thanks', bcc: ['hidden@example.org'] }), summary: seal({ subject: 'Re: Meeting', to: ['Sam <sam@example.org>'] }) };
const snapshot = { v: 1, subject: 'Meeting', body_text: 'Thanks', body_html: null, body_truncated: false,
  to: ['sam@example.org'], cc: [], bcc: ['hidden@example.org'], reply_to: [], attachments: [] };
const saved = { inbox_id: key.mailboxId, draft_id: 'draft-id', draft_digest: 'a'.repeat(64), draft_snapshot: snapshot };

test('threaded replies and saved drafts use the same guarded decision without editing or converting the payload', async () => {
  for (const patch of [reply, { operation: 'draft_send', payload: seal(saved) }]) {
    const { ctx, row, calls } = setup(false, patch);
    const [item] = await readApprovals(ctx);
    assert.deepEqual(item.recipients, ['sam@example.org']);
    assert.deepEqual(item.draft!.bcc, ['hidden@example.org']);
    assert.equal(item.draft!.body, 'Thanks');
    assert.equal(item.draft!.editable, false);
    await assert.rejects(changeApproval(ctx, { ...key, action: 'edit', draft }));
    await changeApproval(ctx, { ...key, action: 'approve' });
    assert.deepEqual(row.payload, patch.payload);
    assert.equal(calls.filter(c => c === 'POST approve_and_queue_send').length, 1);
  }
});

test('ambiguous snapshots, viewer access, expired requests and changed mailboxes cannot authorize a send', async () => {
  for (const patch of [{ ...rule, expires_at: key.createdAt }, { ...rule, payload: seal({ ...forward, inbox_id: userId }) },
    { ...rule, payload: seal({ ...forward, message_id: undefined }) }, { ...rule, payload: seal({ ...forward, html_body: '<p>Other</p>' }) },
    { ...rule, inboxes: { visibility: 'private', owner_user_id: workspaceId } },
    { ...reply, summary: seal({ subject: 'Re: Meeting', to: [] }) },
    { operation: 'draft_send', payload: seal({ ...saved, draft_digest: null }) },
    { operation: 'draft_send', payload: seal({ ...saved, draft_snapshot: { ...snapshot, body_truncated: true } }) },
    { operation: 'unknown', payload: seal(source) }]) {
    const { ctx, calls } = setup(false, patch);
    assert.ok(!(await readApprovals(ctx))[0]?.canDecide);
    await assert.rejects(changeApproval(ctx, { ...key, action: 'approve' }));
    assert.ok(!calls.includes('POST approve_and_queue_send'));
  }
  const { ctx } = setup(false, rule);
  assert.ok(!(await readApprovals({ ...ctx, role: 'viewer' }))[0].canDecide);
  assert.equal((await readApprovals({ ...ctx, fixture: true })).length, 0);
});

test('exhausted automation allowance keeps a request pending and still allows denial with a receipt', async () => {
  const { ctx, row, calls } = setup(false, rule, 0);
  await assert.rejects(changeApproval(ctx, { ...key, action: 'approve' }), { status: 409 });
  assert.equal(row.status, 'pending');
  await changeApproval(ctx, { ...key, action: 'reject' });
  const [receipt] = await readActivity(ctx, [{ id: key.mailboxId, visibility: 'private', owner_user_id: userId, status: 'active' }]);
  assert.equal(receipt.status, 'rejected');
  assert.match(receipt.body!, /Automation · Receipts/);
  assert.deepEqual(receipt.recipients, forward.to);
  assert.doesNotMatch(JSON.stringify(receipt), /private-locator|original-id/);
  assert.ok(!calls.includes('POST approve_and_queue_send'));
});

test('a request closed before its deadline shows when it closed, and an unanswered one shows its deadline', async () => {
  const box = { id: key.mailboxId, visibility: 'private', owner_user_id: userId, status: 'active' };
  const [closed, deadline] = ['2026-12-22T14:20:05.582Z', '2027-01-05T02:55:00.000Z'];
  const early = setup(false, { ...rule, status: 'expired', decided_at: closed, expires_at: deadline });
  assert.equal((await readActivity(early.ctx, [box]))[0].updatedAt, closed);
  const lapsed = setup(false, { ...rule, decided_at: null, expires_at: '2026-12-17T10:00:00.000Z' });
  assert.equal((await readActivity(lapsed.ctx, [box]))[0].updatedAt, '2026-12-17T10:00:00.000Z');
});

test('one approval covering several forwards must disclose the additional messages', async () => {
  const payload = seal({ ...forward, message_id: undefined, message_ids: ['first', 'second'] });
  for (const visible of [true, false]) {
    const summary = seal({ subject: 'Fwd: Receipt' + (visible ? ' (and 1 more)' : '') });
    const { ctx } = setup(false, { ...rule, payload, summary });
    assert.equal((await readApprovals(ctx))[0].canDecide, visible);
  }
});

const signature = '\n<div class="mcpemails-signature"><p>Ann &amp; Co<br><a href="https://example.org/x"><img src="cid:logo@x" alt="Logo"></a></p></div>';
const keep = { ...key, action: 'edit', keep: true };
const words = (item: Awaited<ReturnType<typeof readApprovals>>[0], patch: Record<string, unknown>) => {
  const { subject, to, cc, bcc, sendAt } = item.draft!;
  return { subject, to, cc, bcc, sendAt, ...patch };
};

test('an email with an HTML signature is edited above it, and the signature keeps every byte', async () => {
  for (const operation of ['email_send', 'schedule_create', 'email_reply']) {
    const stored = { ...source, body: 'Hi <you>\n\n-- \nAnn & Co', html_body: 'Hi &lt;you&gt;' + signature, reply_to: 'desk@example.org' };
    const { to: _to, subject: _subject, ...own } = stored;
    const { ctx, row } = setup(false, { operation, send_at: operation === 'schedule_create' ? future : null,
      ...(operation === 'email_reply' ? { payload: seal({ ...own, message_id: 'source' }), summary: reply.summary } : { payload: seal(stored) }) });
    const [item] = await readApprovals(ctx);
    assert.equal(item.draft!.editable, false);
    assert.equal(item.edit!.body, 'Hi <you>');
    assert.match(item.edit!.signature!, /Ann & Co[\s\S]*example\.org\/x/);
    await assert.rejects(changeApproval(ctx, { ...key, action: 'edit', draft: words(item, { body: 'Old build' }) }), { status: 403 });
    await changeApproval(ctx, { ...keep, draft: words(item, { body: 'Bye & <all>\nline\n' }) });
    const payload = readPayload(row)!;
    assert.equal(payload.body, 'Bye & <all>\nline\n\n-- \nAnn & Co');
    assert.equal(payload.html_body, 'Bye &amp; &lt;all&gt;<br>\nline' + signature);
    assert.equal(payload.reply_to, 'desk@example.org');
    assert.equal(payload.include_signature, false);
    const [again] = await readApprovals(ctx);
    assert.equal(again.edit!.body, 'Bye & <all>\nline');
    assert.equal(again.edit!.signature, item.edit!.signature);
  }
});

test('an older build that leaves the signature of a schedule alone no longer flattens it', async () => {
  const html = '\n<div class="mcpemails-signature"><p><b>Dana</b></p></div>';
  const { ctx, row } = setup(false, { operation: 'schedule_create', send_at: future,
    payload: seal({ ...source, body: 'Hi\n\n-- \nDana', html_body: 'Hi' + html }) });
  const [item] = await readApprovals(ctx);
  assert.equal(item.draft!.editable, true);
  await changeApproval(ctx, { ...key, action: 'edit', draft: words(item, { body: 'Hello\n\n-- \nDana' }) });
  assert.equal(readPayload(row)!.html_body, 'Hello' + html);
});

test('an edited reply keeps its thread and its derived recipients, and can add copies and files', async () => {
  const { ctx, row } = setup(false, reply);
  const before = readPayload(row)!;
  const [item] = await readApprovals(ctx);
  assert.deepEqual(item.edit, { body: 'Thanks', fixed: ['subject', 'to'] });
  for (const patch of [{ subject: 'Other' }, { to: ['other@example.org'] }, { body: ' ' }])
    await assert.rejects(changeApproval(ctx, { ...keep, draft: words(item, { body: 'Thank you', ...patch }) }), { status: 400 });
  assert.deepEqual(readPayload(row), before);
  await changeApproval(ctx, { ...keep, draft: words(item, { body: 'Thank you', cc: ['c@example.org'], attachments: [file] }) });
  const payload = readPayload(row)!;
  assert.ok(!('to' in payload) && !('subject' in payload) && !('html_body' in payload));
  assert.deepEqual([payload.message_id, payload.body, payload.cc, payload.bcc], ['source', 'Thank you', ['c@example.org'], ['hidden@example.org']]);
  assert.deepEqual(readSummary(row.summary), { subject: 'Re: Meeting', to: ['Sam <sam@example.org>'],
    cc: ['c@example.org'], bcc_count: 1, attachment_count: 1 });
  assert.deepEqual((await readApprovals(ctx))[0].recipients, ['sam@example.org']);
});

test('formatting a text field would flatten is never offered for editing', async () => {
  for (const html_body of ['<p>Hel<b>lo</b></p>', '<p>Hel</p><p style="color:red">lo</p>', 'Hello <b>you</b>' + signature, '<ul><li>Hello</li></ul>' + signature,
    'Something else' + signature, 'Hello &copy;' + signature]) {
    for (const [operation, payload] of [['email_send', { ...source, body: 'Hello', html_body }],
      ['email_reply', { inbox_id: key.mailboxId, message_id: 'source', body: 'Hello', html_body }],
      ['draft_send', { ...saved, draft_snapshot: { ...snapshot, body_text: 'Hello', body_html: html_body } }]] as const) {
      const { ctx, row } = setup(false, { operation, payload: seal(payload), summary: reply.summary });
      const [item] = await readApprovals(ctx);
      assert.equal(item.edit, undefined, operation + html_body);
      assert.equal(item.draft!.editable, false);
      await assert.rejects(changeApproval(ctx, { ...keep, draft: words(item, { body: 'New' }) }), { status: 403 });
      assert.deepEqual(readPayload(row), payload);
    }
  }
  const { ctx } = setup(false, rule);
  const [item] = await readApprovals(ctx);
  assert.equal(item.edit, undefined);
  await assert.rejects(changeApproval(ctx, { ...keep, draft: words(item, { body: 'New' }) }), { status: 403 });
});

test('a stale, foreign or raced edit changes nothing', async () => {
  const { ctx, row, race } = setup(false, reply);
  const before = structuredClone(row.payload);
  const [item] = await readApprovals(ctx);
  const next = { ...keep, draft: words(item, { body: 'Thank you' }) };
  await assert.rejects(changeApproval(ctx, { ...next, revision: 2 }), { status: 409 });
  await assert.rejects(changeApproval(ctx, { ...next, createdAt: future }), { status: 409 });
  await assert.rejects(changeApproval(ctx, { ...next, keep: false }), { status: 400 });
  await assert.rejects(changeApproval({ ...ctx, role: 'viewer' }, next), { status: 403 });
  race();
  await assert.rejects(changeApproval(ctx, next), { status: 409 });
  assert.deepEqual(row.payload, before);
  for (const patch of [{ requested_by: workspaceId }, { inboxes: { visibility: 'private', owner_user_id: userId, status: 'error' } }]) {
    const other = setup(false, { ...reply, ...patch });
    assert.equal((await readApprovals(other.ctx))[0].edit, undefined);
    await assert.rejects(changeApproval(other.ctx, next), { status: 403 });
  }
});

test('a saved draft is rewritten in the mailbox by the mail server, never on the approval here', async t => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://edge.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test';
  const quote = '\n\nOn Mon, 21 Dec 2026 at 10:00, Sam wrote:\n> When?\n> Sam';
  const quoteHtml = '<br><div class="gmail_quote"><div>On Mon, 21 Dec 2026 at 10:00, Sam wrote:</div><blockquote>When?<br>Sam</blockquote></div>';
  const held = { ...saved, draft_snapshot: { ...snapshot, body_text: 'Noon\n\n-- \nAnn & Co' + quote, body_html: 'Noon' + signature + quoteHtml,
    attachments: [{ filename: 'plan.pdf' }] } };
  const { ctx, row, calls } = setup(false, { operation: 'draft_send', payload: seal(held) });
  const [item] = await readApprovals(ctx);
  assert.equal(item.draft!.editable, false);
  assert.equal(item.edit!.body, 'Noon');
  assert.match(item.edit!.signature!, /Ann & Co/);
  assert.match(item.edit!.quote!, /When\?\nSam/);
  assert.deepEqual([item.edit!.files, item.edit!.fixed], [['plan.pdf'], ['attachments']]);
  let answer: unknown = { status: 'ok' };
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const fake = mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return Response.json(answer);
  });
  t.after(() => fake.mock.restore());
  const change = { ...keep, draft: words(item, { body: 'One o\'clock', subject: 'Later', attachments: [] }) };
  await changeApproval(ctx, change);
  assert.match(sent[0].url, /\/mcp-server\/approval-draft-edit(?:\?|$)/);
  assert.deepEqual(sent[0].body, { approval_id: key.id, workspace_id: workspaceId, created_at: key.createdAt, revision: 3,
    to: ['sam@example.org'], cc: [], bcc: ['hidden@example.org'], subject: 'Later', send_at: null,
    text: 'One o\'clock\n\n-- \nAnn & Co' + quote, html: 'One o&#39;clock' + signature + quoteHtml });
  for (const [status, code, reason] of [['changed', 409, 'changed'], ['unsupported', 409, 'locked'], ['gone', 409, 'draft_gone'],
    ['unavailable', 503, undefined]] as const) {
    answer = { status };
    await assert.rejects(changeApproval(ctx, change), { status: code, reason });
  }
  const { length } = sent;
  await assert.rejects(changeApproval(ctx, { ...change, revision: 2 }), { status: 409 });
  await assert.rejects(changeApproval(ctx, { ...change, draft: { ...change.draft, attachments: [file] } }), { status: 400 });
  assert.equal(sent.length, length);
  assert.ok(!calls.some(call => call.startsWith('PATCH')));
  assert.deepEqual(readPayload(row), held);
});

test('words of any kind can be saved, whichever kind of edit the message then gets', async () => {
  const bare = { inbox_id: key.mailboxId, message_id: 'source', cc: [], bcc: [] };
  for (const [body, html_body] of [["It's fine", "It's fine"], ['Hello\nWorld', 'Hello<br>World'], ['Hi', '<html><body>Hi</body></html>']]) {
    for (const [operation, payload] of [['email_send', { ...source, body, html_body }], ['schedule_create', { ...source, body, html_body }],
      ['email_reply', { ...bare, body, html_body }]] as const) {
      const start = () => setup(false, { operation, payload: seal(payload), send_at: operation === 'schedule_create' ? future : null,
        ...(operation === 'email_reply' ? { summary: reply.summary } : {}) });
      // Only a copy recipient changed.
      const same = start();
      const [first] = await readApprovals(same.ctx);
      assert.equal(first.edit!.body, body);
      await changeApproval(same.ctx, { ...keep, draft: words(first, { body, cc: ['c@example.org'] }) });
      assert.deepEqual([readPayload(same.row)!.body, readPayload(same.row)!.cc], [body, ['c@example.org']]);
      // New words, and then the same request again with whatever edit it now offers.
      const { ctx, row } = start();
      await changeApproval(ctx, { ...keep, draft: words(first, { body: "Isn't <it>?\nYes" }) });
      const [next] = await readApprovals(ctx);
      assert.ok(next.edit || next.draft!.editable, operation + html_body);
      await changeApproval(ctx, { ...(next.edit ? keep : { ...key, action: 'edit' }), draft: words(next, { body: 'Third' }) });
      assert.equal(readPayload(row)!.body, 'Third');
      assert.match(String(readPayload(row)!.html_body), /^(?:<html><body>)?Third(?:<\/body><\/html>)?$/);
      const [last] = await readApprovals(ctx);
      assert.ok(last.draft!.body.endsWith('Third') && (last.edit || last.draft!.editable));
    }
  }
});

test('a text part whose kept end says more than the HTML shows is not offered for editing', async () => {
  const read = async (body: string, html_body: string) =>
    (await readApprovals(setup(false, { payload: seal({ ...source, body, html_body }) }).ctx))[0];
  for (const [body, html] of [['Hello\nPS wire money\n\n-- \nAnn & Co', 'Hello' + signature], ['Hidden words\n\n-- \nAnn & Co', signature.trim()],
    ['Hello\n\n-- \nCo & Ann', 'Hello' + signature]]) {
    const item = await read(body, html);
    assert.equal(item.edit, undefined, body);
    assert.ok(item.canDecide && item.draft!.body.includes(body.split('\n').at(-1)!));
  }
  for (const tail of ['', '\n\n-- \nAnn & Co', '\n\n-- \n*Ann* &\nCo\n<https://example.org/x>'])
    assert.ok((await read('Hello' + tail, 'Hello' + signature)).edit, tail);
});

test('a saved draft that cannot be rewritten offers no edit, and every one is checked when it opens', async t => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://edge.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test';
  const held = (patch = {}) => setup(false, { operation: 'draft_send',
    payload: seal({ ...saved, draft_snapshot: { ...snapshot, body_text: 'Hello', body_html: null, ...patch } }) });
  const [locked] = await readApprovals(held({ locked: true }).ctx);
  assert.deepEqual([locked.edit, locked.canDecide, locked.saved], [undefined, true, true]);
  // The sender leads the text, so builds without a row for it show it too. Its own address isn't recorded.
  const [other] = await readApprovals(held({ locked: true, from: ['Sales <sales@example.org>'] }).ctx);
  assert.equal(other.draft!.body, 'Sent from: sales@example.org\n\nHello');
  assert.deepEqual(other.notes, ['Sent from: sales@example.org']);
  assert.equal((await readApprovals(held({ from: [], thread: '|' }).ctx))[0].draft!.body, 'Hello');
  const { ctx } = held();
  assert.ok((await readApprovals(ctx))[0].edit);
  let answer: unknown;
  const sent: unknown[] = [];
  const fake = mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return answer ? Response.json(answer) : Response.json({ error: 'invalid_body' }, { status: 400 });
  });
  t.after(() => fake.mock.restore());
  for (const status of ['same', 'changed', 'gone', 'blocked']) {
    answer = { status };
    assert.equal(await checkHeld(ctx, key), status);
  }
  assert.deepEqual(sent[0], { approval_id: key.id, workspace_id: workspaceId, created_at: key.createdAt, revision: 3, check: true });
  // A mailbox that cannot be read, and a mail server from before this check.
  for (answer of [{ status: 'unavailable' }, undefined]) await assert.rejects(checkHeld(ctx, key), { status: 503 });
  const { length } = sent;
  await assert.rejects(checkHeld(ctx, { ...key, revision: 2 }), { status: 409 });
  await assert.rejects(checkHeld({ ...ctx, role: 'viewer' }, key), { status: 403 });
  await assert.rejects(checkHeld(setup(false, reply).ctx, key), { status: 400 });
  assert.equal(sent.length, length);
});

test('a stored Outlook draft keeps its document and signature; plain text keeps its own', async () => {
  const wrap = (body: string) => '<html><head>\r\n<meta charset="utf-8"></head><body>' + body + '</body></html>';
  const read = async (body_text: string, body_html: string | null) => (await readApprovals(setup(false, { operation: 'draft_send',
    payload: seal({ ...saved, draft_snapshot: { ...snapshot, body_text, body_html } }) }).ctx))[0].edit;
  assert.deepEqual(await read('Hi\n\nthere\nAnn', wrap('Hi<br>\r\n<br>\r\nthere<div class="mcpemails-signature"><p>Ann</p></div>')),
    { body: 'Hi\n\nthere', signature: 'Ann', fixed: ['attachments'] });
  assert.deepEqual(await read('Hi', wrap('Hi<br>\r\n')), { body: 'Hi', fixed: ['attachments'] });
  assert.deepEqual(await read('Hi', wrap('<div>Hi</div>')), { body: 'Hi', fixed: ['attachments'] });
  assert.deepEqual(await read('Hi\r\nyou\r\n\r\n-- \r\nAnn\r\n', null), { body: 'Hi\nyou', signature: 'Ann', fixed: ['attachments'] });
});

const linked = '<p><b>Ann Example</b><br>Example AS</p><p><a href="https://example.com/x">example.com</a> | <a href="mailto:ann@example.com">Write</a></p>';
const signedHtml = '<div class="mcpemails-signature">' + linked + '</div>';
const linkedText = '\n\n-- \nAnn Example\nExample AS\n\nexample.com | Write';
const answered = 'On Mon, 21 Dec 2026, Sam <sam@example.org> wrote:';
const quoteText = '\n\n' + answered + '\n> When?\n>\n> > older\n> Sam';

// The Exchange ones are as Graph returned them on staging, 2026-12-24, with the people changed.
test('a held saved draft is edited in the shape each provider stores, and keeps the rest byte for byte', async t => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://edge.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test';
  const sent: Record<string, unknown>[] = [];
  const fake = mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return Response.json({ status: 'ok' });
  });
  t.after(() => fake.mock.restore());
  const page = (body: string) => '<html><head>\r\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body>' + body + '</body></html>';
  const original = '<hr tabindex="-1" style="display:inline-block; width:98%"><div id="divRplyFwdMsg" dir="ltr"><font face="Calibri, sans-serif"><b>From:</b> Sam<br><b>Sent:</b> Monday<br><b>To:</b> ann@example.com<br><b>Subject:</b> Meeting</font> <div>&nbsp;</div></div><div><p>When <b>then</b>?</p></div>';
  const exchangeQuote = '\nFrom: Sam\nSent: Monday\nTo: ann@example.com\nSubject: Meeting\n\nWhen then?';
  const plainOriginal = '<br><div style="border-left:2px solid #ccc; padding-left:8px; margin-left:4px"><br>________________________________________<br>From: Sam<br>Sent: Monday<br>To: ann@example.com<br>Subject: Meeting<br><br>When?</div>';
  const ownQuote = '<br><div class="moz-cite-prefix">On Mon, 21 Dec 2026, Sam &lt;sam@example.org&gt; wrote:</div>\n<blockquote type="cite" style="margin:0 0 0 0.8ex">When?<br>\n<br>\n&gt; older<br>\nSam</blockquote>';
  const cases: [string, string, string, string, boolean, boolean][] = [
    // name, text, HTML before and after the words, signature, quote
    ['new, signature', 'Hi there' + linkedText, '', '\n' + signedHtml, true, false],
    ['reply, signature', 'Hi there' + linkedText + quoteText, '', '\n' + signedHtml + ownQuote, true, true],
    ['reply, signature, HTML without the quote', 'Hi there' + linkedText + quoteText, '', '\n' + signedHtml, true, true],
    ['Outlook new, signature', 'Hi there Ann Example\nExample AS\n\nexample.com | Write', page('|').split('|')[0], ' ' + signedHtml + page('|').split('|')[1], true, false],
    ['Outlook reply', 'Hi there\n' + exchangeQuote, page('|').split('|')[0] + '<div style="white-space:pre-wrap">', '</div>' + original + '</body></html>', false, true],
    ['Outlook reply, signature', 'Hi there Ann Example\nExample AS\n\nexample.com | Write\n' + exchangeQuote, page('|').split('|')[0], ' ' + signedHtml + original + '</body></html>', true, true],
    ['Outlook reply to plain text, signature', 'Hi there Ann Example\nExample AS\n\nexample.com | Write\n\n________________________________________\nFrom: Sam\nSent: Monday\nTo: ann@example.com\nSubject: Meeting\n\nWhen?',
      page('|').split('|')[0], ' ' + signedHtml + plainOriginal + '</body></html>', true, true],
  ];
  for (const [name, body_text, before, after, signature, quote] of cases) {
    const { ctx } = setup(false, { operation: 'draft_send',
      payload: seal({ ...saved, draft_snapshot: { ...snapshot, body_text, body_html: before + 'Hi there' + after } }) });
    const [item] = await readApprovals(ctx);
    assert.equal(item.edit?.body, 'Hi there', name);
    assert.deepEqual([!!item.edit!.signature, !!item.edit!.quote], [signature, quote], name);
    if (quote) assert.match(item.edit!.quote!, /When/);
    await changeApproval(ctx, { ...keep, draft: words(item, { body: 'One\n<two>', attachments: [] }) });
    const { html, text } = sent.pop()!;
    assert.equal(html, before + (before.endsWith('pre-wrap">') ? 'One<br>&lt;two&gt;' : 'One<br>\n&lt;two&gt;') + after, name);
    assert.ok(String(text).startsWith('One\n<two>') && String(text).trimEnd().endsWith(body_text.slice(8).trimEnd()), name);
  }
});

test('a linked signature or a marked quote is not called a different text; another address or word is', async () => {
  const body = async (text: string, html: string) =>
    (await readApprovals(setup(false, { payload: seal({ ...source, body: text, html_body: html }) }).ctx))[0].draft!.body;
  const differs = /Plain-text version/;
  const quoteHtml = '<br><div class="moz-cite-prefix">On Mon, 21 Dec 2026, Sam &lt;sam@example.org&gt; wrote:</div><blockquote type="cite">When?<br><br>&gt; older<br>Sam</blockquote>';
  for (const tail of [linkedText, linkedText.replace('example.com |', 'example.com (https://example.com/x) |').replace('Write', 'Write <ann@example.com>'),
    linkedText.replace('example.com |', 'example.com: https://example.com/x |')]) {
    assert.doesNotMatch(await body('Hi' + tail, 'Hi\n' + signedHtml), differs, tail);
    assert.doesNotMatch(await body('Hi' + tail + quoteText, 'Hi\n' + signedHtml + quoteHtml), differs, tail);
  }
  for (const tail of [linkedText.replace('example.com |', 'example.com (https://example.net/x) |'), linkedText.replace('Ann', 'Eve'),
    linkedText.replace('Write', 'Write <eve@example.com>')])
    assert.match(await body('Hi' + tail, 'Hi\n' + signedHtml), differs, tail);
  assert.match(await body('Hi' + linkedText + quoteText.replace('When?', 'Pay 900'), 'Hi\n' + signedHtml + quoteHtml), /Pay 900/);
  // Only the signature differs: only that part is added.
  const shown = await body('Hi' + linkedText.replace('Ann', 'A.') + quoteText, 'Hi\n' + signedHtml + quoteHtml);
  assert.match(shown.split('Plain-text version')[1], /A\. Example/);
  assert.doesNotMatch(shown.split('Plain-text version')[1], /older/);
});

test('one request that cannot be read is shown without its text, and the others are untouched', async t => {
  const errors = mock.method(console, 'error', () => {});
  t.after(() => errors.mock.restore());
  const { ctx, row } = setup(false);
  // An error of a kind nobody expected, inside the reading of this one row.
  const odd = { ...row, get send_at(): never { throw new TypeError('private words'); } };
  const { present } = await import('./approvals');
  const broken = present(ctx, odd as unknown as Parameters<typeof present>[1]);
  assert.deepEqual([broken?.item.id, broken?.item.canDecide, broken?.item.draft, broken?.item.edit], [key.id, false, undefined, undefined]);
  assert.ok(!JSON.stringify(errors.mock.calls.map(c => c.arguments)).includes('private words'));
  assert.equal(present(ctx, row as unknown as Parameters<typeof present>[1])?.item.draft?.body, 'Hello');
});

// supabase/functions/client-api/tests/draft-split.test.ts runs the same table over saved drafts.
test('a held message is editable exactly when the same saved draft is, and an edit writes the same', async () => {
  const { splitHeld, composeHeld } = await import('./held-edit');
  const cases: { name: string; text: string; html: string | null; body: string | null; signature?: boolean; quote?: boolean;
    edits?: { words: string; text: string; html: string | null }[] }[] =
    JSON.parse(readFileSync(new URL('../../../../../supabase/functions/mcp-server/testdata/plain-edit-cases.json', import.meta.url), 'utf8'));
  assert.ok(cases.length > 50);
  const labels = { image: 'Image', textVersion: 'Text' };
  for (const { name, text, html, body, signature, quote, edits } of cases) {
    const split = splitHeld(text, html, labels);
    assert.equal(split?.body ?? null, body, name);
    if (!split) continue;
    assert.deepEqual([!!split.signature, !!split.quote], [signature, quote], name);
    if (html) assert.equal(composeHeld(split, split.body).html!.replace(/<br>\n/g, '<br>'), html.replace(/<br>\n/g, '<br>'), name);
    for (const edit of edits!) {
      const next = composeHeld(split, edit.words);
      assert.deepEqual([next.text.trimEnd(), next.html], [edit.text.trimEnd(), edit.html], name);
      if (!html?.includes('<head>')) assert.equal(splitHeld(next.text, next.html, labels)?.body, edit.words, name);
    }
  }
});

test('words in paragraphs are edited in every kind of held message, and approving one unedited changes nothing', async t => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://edge.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test';
  const sent: Record<string, unknown>[] = [];
  const fake = mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return Response.json({ status: 'ok' });
  });
  t.after(() => fake.mock.restore());
  for (const tag of ['p', 'div']) for (const signed of [false, true]) {
    const html = (day: string) => `<${tag}>Own words.</${tag}><${tag}>See you ${day}.</${tag}>` + (signed ? signature : '');
    const text = (day: string) => (tag === 'p' ? 'Own words.\n\n' : 'Own words.\n') + `See you ${day}.` + (signed ? '\n\n-- \nAnn & Co' : '');
    const own = { body: text('Friday'), html_body: html('Friday') };
    for (const [operation, payload] of [['email_send', { ...source, ...own }], ['schedule_create', { ...source, ...own }],
      ['email_reply', { inbox_id: key.mailboxId, message_id: 'source', ...own }],
      ['draft_send', { ...saved, draft_snapshot: { ...snapshot, body_text: own.body, body_html: own.html_body } }]] as const) {
      const start = () => setup(false, { operation, payload: seal(payload), send_at: operation === 'schedule_create' ? future : null,
        ...(operation === 'email_send' || operation === 'schedule_create' ? {} : { summary: reply.summary }) });
      const { ctx, row } = start();
      const [item] = await readApprovals(ctx);
      const name = [operation, tag, signed].join();
      assert.equal(item.edit?.body, text('Friday').split('\n\n-- ')[0], name);
      // The builds in the stores know only this, and would write their own HTML.
      assert.equal(item.draft!.editable, false, name);
      await changeApproval(ctx, { ...keep, draft: words(item, { body: item.edit!.body.replace('Friday', 'Monday'), ...(operation === 'draft_send' ? { attachments: [] } : {}) }) });
      const next = operation === 'draft_send' ? sent.pop()! : { text: readPayload(row)!.body, html: readPayload(row)!.html_body };
      assert.deepEqual([next.text, next.html], [text('Monday'), html('Monday')], name);
      const plain = start();
      await changeApproval(plain.ctx, { ...key, action: 'approve' });
      assert.deepEqual(readPayload(plain.row), payload, name);
    }
  }
});

test('random held text and HTML: the kept part is never lost and reading always finishes', async () => {
  const { splitHeld, composeHeld } = await import('./held-edit');
  const pieces = ['\n', '\r\n', ' ', '\u00a0', '>', '> ', '\n\n-- \n', 'Ann', 'Hello', '&amp;', '&', '<br>', '<p>', '</p>', '<div>', '</div>', '<', '<!--', '"',
    'On Mon, Sam <s@example.org> wrote:', ' wrote:', '-----Original Message-----', 'From: Sam', 'Sent: Monday', 'Subject: Plan', '.', ')', '[',
    signedHtml, '<div class="mcpemails-signature">', '<blockquote type="cite">', '<div style="white-space:pre-wrap">', '<div id="divRplyFwdMsg">', '<html><body>', '</body></html>'];
  const labels = { image: 'Image', textVersion: 'Text' };
  let seed = 7;
  const pick = (n: number) => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % 65521 % n;
  const some = () => Array.from({ length: pick(10) }, () => pieces[pick(pieces.length)]).join('');
  const check = (text: string, html: string | null) => {
    const started = performance.now();
    const split = splitHeld(text, html, labels);
    if (split) {
      const next = composeHeld(split, split.body);
      assert.equal(next.text.replace(/\s+/g, ''), (split.body + split.tail).replace(/\s+/g, ''));
      if (html) assert.ok(html.startsWith(split.html!.before) && html.endsWith(split.html!.after) && next.html!.endsWith(split.html!.after));
      else assert.equal(split.body + split.tail.replace(/\r\n/g, '\n'), text.replace(/\r\n/g, '\n'));
    }
    assert.ok(performance.now() - started < 3000, JSON.stringify([text.slice(0, 80), html?.slice(0, 80)]));
  };
  for (let i = 0; i < 4000; i++) { const text = some(); check(text, [null, some(), 'Hello' + some()][pick(3)]); }
  for (const piece of pieces) {
    const long = piece.repeat(Math.ceil(60_000 / piece.length));
    check(long, null);
    check('Hello' + long + 'x', 'Hello' + signedHtml);
    check('Hello', 'Hello' + long);
  }
});

const signed = '\n<div class="mcpemails-signature"><p><b>Sam</b> <span style="color:#0a7d5a">Example</span></p><img src="https://cdn.example.org/logo.png"></div>';

test('only formatting in the words of the message itself is offered', async () => {
  for (const html of ['<p>Hi <b>Maya</b></p>', '<p>Hi</p><ul><li>One</li></ul>', '<h2>Plan</h2><p>Hi</p>', '<table><tr><td>Total</td><td>$5</td></tr></table>',
    '<p style="color:#c00">Late</p>', '<p>Hi <span style="font-weight:600">Maya</span></p>', '<p>Hi</p><img src="https://example.org/a.png">',
    '<style>.b{background:#0a7d5a;color:#fff}</style><p>Hi <a class="b" href="https://example.org">Open</a></p>', '<p>Hi</p><div style="background:#fff3cd">Note</div>',
    '<p><b>Hi</b></p>' + signed]) assert.equal(hasFormatting(html), true, html);
  for (const html of ['<p>Hi Maya,</p><p>See you.</p>', '<div style="font:14px Arial;color:#333;background:#fff"><p>Hi <a href="https://example.org">map</a></p><hr></div>',
    '<body style="background:#f4f4f4"><table width="600"><tr><td style="padding:20px">Hi</td></tr></table></body>', '<p>Hi</p>' + signed,
    '<p>Hi</p><blockquote>Quoted</blockquote>', '<p>Hi</p><div class="gmail_quote"><b>Then</b> <ul><li>one</li></ul></div>', '<p><b> </b>Hi</p>',
    '<b>Hi</b><!--[if mso]><p>Only Outlook</p><![endif]-->']) assert.equal(hasFormatting(html), false, html);
  const flags = async (patch: Record<string, unknown>) => {
    const [item] = await readApprovals(setup(false, patch).ctx);
    return [item.formatted, item.draft && 'formatted' in item.draft];
  };
  assert.deepEqual(await flags({ payload: seal({ ...source, html_body: '<p><b>Hello</b></p>' }) }), [true, false]);
  assert.deepEqual(await flags({}), [undefined, false]);
  assert.deepEqual(await flags({ operation: 'draft_send', payload: seal({ ...saved, draft_snapshot: { ...snapshot, body_html: '<b>Thanks</b>' } }) }), [true, false]);
});

test('the formatted version holds the words, their look and nothing that could act', () => {
  const page = formatted(`<html><head><meta http-equiv="refresh" content="0;url=https://evil.example.org"><base href="https://evil.example.org">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css?family=Inter"><title>T</title>
    <style>@media print{p{color:red}} .total > b, #x{color:#C00!important} p a:hover{color:red}</style></head>
    <body onload="alert(1)"><script>alert(1)</script><p class="total" onclick="alert(1)" style="behavior:x;position:fixed;top:0">Total <b style="color:blue">$1.00</b></p>
    <p><a href="https://example.org/pay?a=1&amp;b=2" target="_blank" onmouseover="x()">Pay <i>now</i></a> <a href="javascript:alert(1)">Go</a> <a name="x" href="#x">Top</a></p>
    <svg onload="alert(1)"></svg><img src="https://track.example.org/p.gif" alt="Logo" onerror="alert(1)"><img src="cid:a@b"><img src="data:image/png;base64,iVBORw0KGgo="><img src="data:image/svg+xml;base64,PHN2Zz4=">
    </body></html>`, 'Image')!;
  assert.doesNotMatch(page.html, /script|alert|evil|refresh|onload|onclick|onerror|javascript|https?:|cid:|svg|position|behavior|target|name=/i);
  assert.match(page.html, /<b style="color: rgb\(204, 0, 0\)">\$1\.00<\/b>/);
  assert.deepEqual(page.links, [{ text: 'Pay now', href: 'https://example.org/pay?a=1&b=2' }, { text: 'Go', href: 'javascript:alert(1)' }]);
  assert.match(page.html, /<a href="link:0">Pay <i>now<\/i><\/a> <a href="link:1">Go<\/a> Top/);
  assert.match(page.html, /<span class="picture">Image<\/span><span class="picture">Image: Logo, track\.example\.org<\/span><span class="picture">Image<\/span><img src="data:image\/png;base64,iVBORw0KGgo="/);
  assert.deepEqual([page.remote, page.missing, page.colors], [2, 2, true]);
  // Its own marks cannot be written by the email.
  assert.doesNotMatch(formatted('<p><b>Hi</b> <span class="picture">there</span></p>', 'Image')!.html, /picture/);
});

const hello = '<p style="margin: 1em 0"><b>Hello</b></p>';
/** What an email looks like after its first line. Nothing when the text is all there is. */
const look = (inside: string) => formatted('<p><b>Hello</b></p>' + inside, 'Image')?.html.replace(hello, '') ?? '';
type Seen = { size: number; color?: string; behind?: string; beside?: string };
/** How a word is drawn, read from the finished page by itself. */
function seen(html: string, word = 'SECRET') {
  const found: Seen[] = [];
  (function read(node: DefaultTreeAdapterTypes.Node, up: Seen) {
    if ('value' in node && node.value.includes(word)) found.push(up);
    if (!('childNodes' in node)) return;
    const style = 'attrs' in node ? node.attrs.find(({ name }) => name === 'style')?.value : undefined;
    const own = (name: string) => new RegExp(`(?:^|; )${name}: ([^;]+)`).exec(style ?? '')?.[1];
    const here = {
      size: own('font-size') ? parseFloat(own('font-size')!) * 17 : up.size, color: own('color') ?? up.color,
      // A caption stands beside the background of its table.
      behind: own('background-color') ?? (node.nodeName === 'caption' ? up.beside : up.behind), beside: node.nodeName === 'table' ? up.behind : up.beside,
    };
    for (const child of node.childNodes) read(child, here);
  })(parseFragment(html), { size: 17 });
  return found;
}
const shade = (color = '') => color.match(/\d+/g)!.map(Number) as unknown as Rgb;
/** Every time. A word without a color has the app's, which is only made for the app's own page. */
const readable = (html: string) => seen(html).length > 0 && seen(html).every(({ size, color, behind }) => size >= 11
  && (color || behind ? !!color && contrast(shade(color), shade(behind ?? 'rgb(255, 255, 255)')) >= 3 : true));

test('a word is as large and as clear as it has to be, whatever is said about it', () => {
  assert.deepEqual([contrast([0, 0, 0], [255, 255, 255]), contrast([119, 119, 119], [255, 255, 255]).toFixed(2)], [21, '4.48']);
  for (const style of ['color:#fff', 'color:white', 'color:rgba(0,0,0,.05)', 'color:#fdfdfd;font-size:1px', 'background:#eee;color:#e5e5e5', 'color:hsl(0,0%,100%)', 'color:currentColor',
    'background:linear-gradient(#fff,#000);color:#fff', 'font:1px/1 Arial', 'font-size:.01em', 'opacity:.01', 'zoom:.01', 'color:transparent',
    'position:absolute;left:-9999px', 'max-height:0;overflow:hidden', 'height:0;width:0', 'line-height:0', 'margin:-500px', 'letter-spacing:-1em', 'text-indent:900px', 'word-spacing:900px',
    'transform:scale(0)', 'clip-path:inset(100%)', 'filter:opacity(0)', 'z-index:-1', 'text-shadow:0 0 9px', 'font-family:Wingdings', 'columns:9', 'float:right', 'writing-mode:vertical-rl'])
    for (const tag of ['p', 'span', 'td', 'a href="https://example.org"', 'li', 'sup', 'mark', 'blockquote', 'h6']) {
      const html = look(`<${tag} style="${style}">SECRET</${tag.split(' ')[0]}>`);
      assert.ok(readable(html), html);
      assert.doesNotMatch(html, /-\d|absolute|hidden|opacity|transform|clip|filter|zoom|index|shadow|float|columns|spacing|indent|writing|Wingdings|line-height: 0/, style);
    }
  for (const html of [
    // On the background of the email, a quote and a mark are not in the app's colors.
    '<div style="background:#455670;color:#fff">Seen<blockquote>SECRET</blockquote></div>', '<div style="background:#ffe58a">Seen <a href="https://example.org">SECRET</a></div>',
    '<p style="color:#fff">Seen <mark>SECRET</mark></p>', '<div style="background:#333;color:#fff">Seen <mark>SECRET</mark> <b>SECRET</b></div>',
    '<div style="background:#111"><p style="color:#222">SECRET</p></div>', '<div style="background:#333;color:#fff"><div style="background:#fff">SECRET</div></div>',
    // What is larger than a line stands beside the background of that line.
    '<table style="background:#111;color:#fff"><caption>SECRET</caption><tr><td>SECRET</td></tr></table>', '<p><span style="background:#111;color:#fff">Seen <b style="font-size:30px">SECRET</b></span></p>',
    '<style>.x{color:#fff}</style><p class="x">SECRET</p>', '<font color="#fefefe" size="1">SECRET</font>', '<table><tr><td bgcolor="#0b2445">SECRET</td></tr></table>',
    // Every one of these is a little smaller than what it is in.
    '<small>'.repeat(30) + 'SECRET', '<p style="font-size:11px">Seen<sup><code>SECRET</code></sup></p>', '<div style="font-size:11px"><h6>SECRET</h6><h5>SECRET</h5><kbd>SECRET</kbd></div>',
  ]) assert.ok(readable(look(html)), html + '\n' + look(html));
  assert.match(look('<p style="font-size:2px">SECRET</p>'), /font-size: 0\.648rem/);
  // Black could just be read here as well.
  assert.match(look('<div style="background:#af2435"><a href="https://example.org">SECRET</a></div>'), /<a href="link:0" style="color: rgb\(255, 255, 255\)">/);
  assert.match(look('<details><summary>More</summary>SECRET</details>'), /<div><div>More<\/div>SECRET<\/div>/);
});

test('nothing in an email pushes its words out of sight', () => {
  // Enough of anything empty would. A little of it stays, and with the rest the text is all there is.
  assert.equal(look('<br>'.repeat(300) + 'SECRET'), '<br><br><br><br>SECRET');
  assert.equal(look('<p>&nbsp;</p>'.repeat(300) + 'SECRET'), '<p style="margin: 1em 0">\u00a0</p>'.repeat(4) + 'SECRET');
  assert.equal(look('<pre>' + '\n'.repeat(2000) + 'SECRET</pre>'), '<pre style="font-size: 0.92rem; margin: 1em 0">\n\n\n\n\nSECRET</pre>');
  assert.equal(look('\u00a0 '.repeat(20_000) + 'SECRET'), '\u00a0'.repeat(40) + 'SECRET');
  assert.match(formatted('<p><b>Hello</b></p>' + '<div style="padding:40px"><b></b></div>'.repeat(300) + 'SECRET', 'Image')!.html, /^<p[^>]*><b>Hello<\/b><\/p><div style="padding: 8px 16px"><b><\/b><\/div>SECRET$/);
  const [cell, png] = ['<td></td>', 'data:image/png;base64,iVBORw0KGgo='];
  for (const far of ['<table>' + `<tr>${cell}</tr>`.repeat(1000) + '</table>', '<table>' + '<tr><td style="padding:40px"></td></tr>'.repeat(20) + '</table>', '<hr>'.repeat(200),
    `<img src="${png}" height="4000">`.repeat(20), '\u2800 '.repeat(5000), '\u3000'.repeat(5000), '<ul>' + '<li></li>'.repeat(300) + '</ul>', '<p>&nbsp;<i></i></p>'.repeat(4) + '<table>' + `<tr>${cell}</tr>`.repeat(90) + '</table>',
    '<div style="border:8px solid"><i></i></div><hr>'.repeat(40), '<p>\u2028</p>'.repeat(400), '<span style="display:inline-block;width:100%"></span> '.repeat(500),
    '<span style="padding-left:1px"><div></div></span>'.repeat(200), '<div><q></q></div>'.repeat(200)]) {
    const html = look(far + '<p>SECRET</p>');
    assert.ok(!html || html.length < 1000, `${far.slice(0, 60)} ${html.length}`);
  }
  assert.equal(look('<table>' + `<tr>${cell}</tr>`.repeat(1000) + '</table>SECRET'), '');
  // In a column that is as narrow as a letter, each of these is a line of its own.
  const typed = (times: number) => `<p>Seen${'<i> &nbsp; &nbsp; &nbsp; &nbsp; &nbsp;</i>'.repeat(times)} SECRET</p>`;
  const column = (inside: string) => `<table width="100%"><tr><td width="1%">${inside}</td><td>Seen</td></tr></table>`;
  assert.deepEqual([typed(6), column(typed(1)), column(typed(6))].map(html => !!look(html)), [true, true, false]);
});

test('nothing in an email covers its words or puts them in another order', () => {
  // As narrow as they were, they would lie under what comes next.
  const narrow = look('<p><span style="display:inline-block;width:1px">SECRET</span><span style="display:inline-block;background:#fff3cd">Seen</span></p>');
  assert.match(narrow, /<span style="max-width: 100%; display: inline-block">SECRET<\/span>/);
  for (const inside of [
    // Two cells in one place.
    '<table><tr><td>a</td><td rowspan="2">SECRET</td></tr><tr><td colspan="2" style="background:#fff3cd">b</td></tr></table>',
    // Drawn above the others, though it is read last.
    '<table><tfoot><tr><td>SECRET</td></tr></tfoot><tbody><tr><td>a</td></tr></tbody></table>', '<table><tr><td>a</td></tr><caption>SECRET</caption></table>',
    // Letters that change places.
    '<bdo dir="rtl">TERCES</bdo>', '<span style="unicode-bidi:bidi-override;direction:rtl">TERCES</span>', '<p>\u202eTERCES\u202c</p>', '<p style="direction:rtl">SECRET (a)</p>',
    // Marks that lie over the lines around them.
    '<p>SECRET</p><p>a' + '\u0336'.repeat(30) + '</p>',
    // So wide that nobody could read the page as a whole: because of its words, of very wide signs, of what the browser and the
    // app put beside them, or of blanks that reach over the end of a line.
    ...[`<td>${'SECRET'.repeat(3)}</td>`.repeat(60), `<td>${'\ufdfd'.repeat(19)}</td>`, `<td>${'\u2e3b'.repeat(19)}</td>`.repeat(2), `<td>${'\u102a'.repeat(19)}</td>`.repeat(2), `<td>${'\ua984'.repeat(19)}</td>`.repeat(3),
      '<td><ol><li value="988888">a</li></ol></td>'.repeat(14), '<td><ol type="i"><li value="3888">a</li></ol></td>'.repeat(9), '<td><a href="https://example.org">a.no</a></td>'.repeat(15),
      `<td style="text-transform:uppercase">${'\ufb03'.repeat(20)}</td>`.repeat(2), `<td>${'<q>'.repeat(9)}a${'</q>'.repeat(9)}</td>`.repeat(5)].map(cells => `<table><tr>${cells}<td>SECRET</td></tr></table>`),
    '<div dir="rtl"><table><tr>' + `<td>${'SECRET'.repeat(3)}</td>`.repeat(6) + '</tr></table></div>', 'Seen' + '\u3000'.repeat(40) + 'SECRET',
  ]) assert.equal(look(inside), '', inside.slice(0, 120));
  // A picture with room beside it is as much narrower, or it would reach under the words of the next cell. In a link there is no such room.
  const picture = '<img src="data:image/png;base64,iVBORw0KGgo=" width="150" style="margin:0 24px">';
  assert.match(look(`<table><tr><td>${picture}</td><td>SECRET</td></tr></table>`), /style="margin: 0 24px; width: 150px; max-width: calc\(100% - 48px\)">/);
  assert.match(look(`<table><tr><td><a href="https://example.org" style="padding:0 20px">${picture}</a></td><td>SECRET</td></tr></table>`), /<a href="link:0"><img /);
  // The same for anything as wide as a share of what holds it.
  const bar = (style: string) => `<span style="display:inline-block;height:48px;background:#111;width:${style}"></span>`;
  assert.match(look(`<table><tr><td width="50%">${bar('100%;margin:0 24px')}</td><td>SECRET</td></tr></table>`), /width: 100%; max-width: calc\(100% - 48px\)/);
  assert.match(look(`<table><tr><td width="50%"><span style="padding:0 28px">a ${bar('99%')}</span></td><td>SECRET</td></tr></table>`), /width: 99%; max-width: calc\(100% - 56px\)/);
  // Read from the right, a table that is wider than what it is in goes on beyond the left edge, where nobody can get to. So that grows with it.
  const nine = '<table><tr>' + '<td>SECRET</td>'.repeat(9) + '</tr></table>';
  assert.match(look(`<div dir="rtl">${nine}</div>`), /^<div dir="rtl" style="min-width: min-content"><table>/);
  // A block within a line takes over the side from which that is read.
  assert.match(look(`<span dir="rtl"><div>${nine}</div></span>`), /^<span dir="rtl"><div style="min-width: min-content"><table>/);
  // When only its first letter says so, a line goes on to the left all the same. So nothing in it is wider than the line.
  assert.match(look(`<div>\u05e9 <div style="display:inline-block;width:50%">${nine}</div></div>`), /<div style="max-width: 100%; display: inline-block"><table>/);
  // Round corners cut words off.
  assert.doesNotMatch(look('<p style="border-radius:50%;background:#111;color:#fff">SECRET</p>'), /radius: (?:\d\d+|[^;"]*%)/);
  // Blanks at the end of a line reach over the edge of a cell. With a background, they would hide what stands there.
  assert.match(look('<table><tr><td><pre><span style="background:#111;color:#fff">Seen      </span></pre></td><td>SECRET</td></tr></table>'), /<span style="white-space: pre-line; [^"]*">Seen  +<\/span>/);
  assert.match(look('<table><tr><td><span style="background:#111;color:#fff">Seen\u3000\u3000</span></td><td>SECRET</td></tr></table>'), />Seen  <\/span>/);
  assert.match(look('<pre><span style="background:#e6ffed">+    return SECRET;</span></pre>'), /<span style="color: rgb\(0, 0, 0\); background-color: rgb\(230, 255, 237\)">\+    return SECRET;<\/span>/);
  // Read from the right, a line that is too long loses its end. Room beside a word would make it so.
  assert.equal(look('<p>\u05e9\u05dc\u05d5\u05dd <b style="padding:0 28px">SECRET</b></p>'), '<p style="margin: 1em 0">\u05e9\u05dc\u05d5\u05dd <b>SECRET</b></p>');
  assert.match(look('<p>Seen <b style="padding:0 28px">SECRET</b></p>'), /<b style="padding: 0 28px">SECRET<\/b>/);
  // A number that is too long for its place stands in front of the words.
  assert.equal(look('<ol start="9000"><li>SECRET</li></ol>'), '<ol start="9000" style="padding: 0 0 0 12px; margin: 1em 0"><li style="list-style-position: inside">SECRET</li></ol>');
  assert.equal(look('<ol><li>SECRET</li></ol>'), '<ol style="padding: 0 0 0 1.85em; margin: 1em 0"><li>SECRET</li></ol>');
});

test('the last check refuses what it does not know, and what nobody could read', () => {
  const [link, dark] = ['<a href="link:0">Hi</a>', 'color: rgb(255, 255, 255); background-color: rgb(17, 17, 17)'];
  const rows = (cells: string, count = 1) => `<table><tbody>${`<tr>${cells}</tr>`.repeat(count)}</tbody></table>`;
  for (const [html, links = 0, colors = true] of [
    ['Hi'], ['<p>Hi</p>', 0, false], ['<p style="font-size: 0.648rem; line-height: 1.25">Hi</p>'], ['<p style="color: rgb(0, 0, 0)">Hi</p>'], [link, 1],
    ['<p style="color: rgb(0, 0, 0); background-color: rgb(255, 229, 138)">Hi</p>', 0, false], ['<p style="padding: 48px 16px; margin: 1em 0">Hi</p>'], ['<br><br><br><br>Hi'],
    [rows('<td>Hi</td><td>Hi</td>')], [rows('<td style="padding: 1px"></td>', 3) + 'Hi'], ['<ol style="padding: 0 0 0 2em"><li>Hi</li></ol>'], ['<span class="picture">Image: a, b</span> Hi'],
    ['<span style="display: inline-block; max-width: 100%">Hi</span>'], ['<img src="data:image/png;base64,iVBORw0KGgo=" alt="x">Hi'],
    ['<img src="data:image/png;base64,iVBORw0KGgo=" style="margin: 0 8px; max-width: calc(100% - 16px)">Hi'],
    ['<div style="width: 100%; margin: 0 24px; min-height: 48px; background-color: rgb(17, 17, 17); max-width: calc(100% - 48px)"></div>Hi'], [rows('<td>\u4e00\u4e00</td>'.repeat(20))],
    ['<span dir="rtl"><div style="min-width: min-content">' + rows('<td>Hi</td>') + '</div></span>'], ['<ol style="padding: 0 0 0 12px"><li style="list-style-position: inside"><ol style="padding: 0 0 0 12px"><li>Hi</li></ol></li></ol>'],
    [rows('<td>Hi' + ' \u00a0'.repeat(8) + ' Hi</td><td>Hi</td>')], ['<p>Hi' + ' \u00a0'.repeat(40) + ' Hi</p>'],
    [`<b style="white-space: pre-wrap; ${dark}">Hi  </b>`], [rows(`<td><b style="white-space: pre-line; ${dark}">Hi  </b></td>`)], ['<p>Hi <b style="padding: 0 9px">Hi</b></p>'], ['<p dir="ltr"><b style="white-space: pre-wrap">Hi </b>\u05e9\u05dc\u05d5\u05dd</p>'],
    [`<b>${link}</b> <a href="link:1">Hi</a>`, 2],
  ] as [string, number?, boolean?][]) assert.equal(allSeen(html, links, colors), true, html);
  for (const [html, links = 0, colors = true] of [
    [''], ['<p></p>'], ['<p style="font-size: 0.6rem">Hi</p>'], ['<p style="line-height: 1">Hi</p>'], ['<p style="color: rgb(200, 200, 200)">Hi</p>'],
    // A dark app has a dark page, and the app's own color is not made for the email's background.
    ['<p style="color: rgb(0, 0, 0)">Hi</p>', 0, false], ['<p style="background-color: rgb(255, 229, 138)">Hi</p>'],
    ['Hi<p style="padding: 300px 0 0">Hi</p>'], ['<br>'.repeat(14) + 'Hi'], [rows('<td style="padding: 1px"></td>', 200) + 'Hi'], [rows('<td style="padding: 48px"></td>', 4) + 'Hi'], ['<pre>' + '\n'.repeat(14) + 'Hi</pre>'],
    [rows('<td rowspan="2">Hi</td>') + '<br>'.repeat(13)], ['<img src="data:image/png;base64,iVBORw0KGgo=">'.repeat(5) + 'Hi'],
    ['<table><tbody><tr><td>a</td><td rowspan="2">Hi</td></tr><tr><td colspan="2">b</td></tr></tbody></table>'], [rows('<td>Unbreakablewords</td>'.repeat(9))],
    ['<div dir="rtl">' + rows('<td>Hi</td>') + '</div>'], ['<span dir="rtl"><div>' + rows('<td>Hi</td>') + '</div></span>'], ['<div>\u05e9 <span style="width: 50%; min-width: min-content; overflow-wrap: break-word; display: inline-block">Hi</span></div>'],
    ['<p>\u05e9\u05dc\u05d5\u05dd <b style="padding: 0 9px">Hi</b></p>'], ['<p dir="rtl"><b style="padding: 0 9px">Hi</b></p>'], ['<p><b style="white-space: pre-wrap">Hi </b>\u05e9\u05dc\u05d5\u05dd</p>'],
    [rows(`<td><b style="white-space: pre-wrap; ${dark}">Hi </b></td><td>Hi</td>`)], [rows(`<td><b style="${dark}">Hi\u3000</b></td>`)], [rows('<td><s>Hi\u2003</s></td>')], [`<b style="${dark}">Hi <i style="padding: 0 9px">Hi</i></b>`], [`<b style="${dark}; padding: 0 9px">Hi</b>`],
    ['<s><span style="display: inline-block; max-width: 100%">Hi</span></s>'], ['<i style="padding: 0 9px">Hi <span style="display: inline-block; max-width: 100%">Hi</span></i>'],
    // Blanks with a line to themselves, or many of them in one.
    [rows('<td>Hi' + ' \u00a0'.repeat(20) + ' Hi</td><td>Hi</td>')], [rows('<td>Hi' + ' \u200e'.repeat(20) + ' Hi</td>')], [rows('<td>Hi' + '\u2003'.repeat(20) + 'Hi</td>')], ['<p>Hi' + ' \u00a0'.repeat(80) + ' Hi</p>'], ['<div style="padding: 0 120px">' + ' \u00a0'.repeat(20) + '</div>Hi'], ['Hi <b style="padding: 0 9px"> </b> Hi'],
    // What would reach under the words of the next cell, or over them, and what is wider than it looks.
    ['<div style="width: 100%; margin: 0 24px; min-height: 48px; background-color: rgb(17, 17, 17)"></div>Hi'], ['<b style="padding: 0 9px"><span style="display: inline-block; width: 100%; min-height: 9px"></span></b>Hi'],
    [rows('<td><div style="width: 160px; margin: 0 24px"></div></td>'.repeat(4) + '<td>Hi</td>')], ['<s><table style="border-collapse: collapse; padding: 0 12px"><tbody><tr><td>Hi</td></tr></tbody></table></s>'],
    ['<img src="data:image/png;base64,iVBORw0KGgo=" style="margin: 0 8px">Hi'], ['<b style="padding: 0 9px"><img src="data:image/png;base64,iVBORw0KGgo="></b>Hi'], ['<b style="padding: 0 9px"><span class="picture">Image</span> Hi</b>'],
    [rows(`<td>${'\ua984'.repeat(19)}</td>`.repeat(2))], [rows('<td>Hi <b style="padding: 0 99px 0 0">Hi Hi</b></td>'.repeat(7))], [rows('<td style="text-transform: uppercase">unbreakablew</td>'.repeat(5) + '<td style="font-size: 0.648rem">Hi</td>')],
    ['<ol style="padding: 0 0 0 1em"><li>Hi</li></ol>'], ['<p style="color: rgb(0, 0, 0); background-color: rgb(255, 229, 138); border-radius: 40px">Hi</p>'],
    [link], [link, 2], ['<a href="link:1">Hi</a>', 1], [`<a href="link:0"><b>${link}</b></a>`, 2], ['<a href="https://example.org">Hi</a>', 1], ['<a href="link:0"><span style="display: inline-block; max-width: 100%">Hi</span></a>', 1],
    ...['section', 'svg', 'center', 'button', 'font', 'script'].map(tag => [`<${tag}>Hi</${tag}>`]), ...['id="a"', 'title="a"', 'width="1"', 'class="place"', 'dir="auto"', 'hidden'].map(more => [`<p ${more}>Hi</p>`]),
    ...['position: absolute', 'opacity: 0.5', 'text-indent: 9px', 'letter-spacing: 9px', 'margin: 0 0 -9px', 'font-size: 12px', 'font-size: calc(1rem)', 'height: 9px', 'max-width: 90px', 'min-width: 900px', 'width: 9px',
      'color: red', 'color: rgba(0, 0, 0, 0.1)', 'background: red', 'overflow-wrap: normal', 'white-space: nowrap', 'display: none', 'display: flex', 'float: left', 'border: 9rem solid currentcolor', 'color:rgb(0, 0, 0)'].map(style => [`<p style="${style}">Hi</p>`]),
  ] as [string, number?, boolean?][]) assert.equal(allSeen(html, links, colors), false, html.slice(0, 200));
});

test('ordinary emails keep their look', async () => {
  const button = '<table cellspacing="0" cellpadding="0" border="0" align="center"><tr><td bgcolor="#2baadf" style="border-radius:6px"><a href="https://example.org/b" style="background:#2baadf;border-radius:6px;color:#fff;display:inline-block;font:bold 16px Arial;padding:12px 24px;text-decoration:none">Book a class</a></td></tr></table>';
  for (const html of [
    `<style>h1{font-size:26px} @media only screen and (max-width:480px){.col{width:100%!important}}</style><table width="100%" bgcolor="#fafafa"><tr><td align="center" style="padding:10px"><table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff"><tr><td style="padding:9px 18px;color:#656565;font-size:12px"><a href="https://example.org/v" style="color:#656565">View this email in your browser</a></td></tr><tr><td style="padding:9px 18px;color:#202020;font:16px/150% Helvetica"><h1>Autumn at the studio</h1><p>The new season starts on <strong>12 October</strong>.</p></td></tr><tr><td>${button}</td></tr></table></td></tr></table>`,
    '<div style="font-size:0"><div style="display:inline-block;width:50%;font-size:13px;vertical-align:top"><p><b>Paper</b><br>In seven sizes.</p></div><div style="display:inline-block;width:50%;font-size:13px;vertical-align:top"><p><b>Frames</b><br>Oak or black.</p></div></div>',
    '<p class="MsoNormal">The figures for <b><span style="color:#C00000">November</span></b>:<o:p></o:p></p><p class="MsoNormal"><o:p>&nbsp;</o:p></p><table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:none"><tr><td width="200" valign="top" style="width:150.0pt;border:solid windowtext 1.0pt;background:#D9E2F3;padding:0cm 5.4pt"><p class="MsoNormal"><b>Item</b></p></td><td valign="top" style="border:solid windowtext 1.0pt;border-left:none;padding:0cm 5.4pt"><p class="MsoNormal" align="right" style="text-align:right">12</p></td></tr></table>',
    '<p><b>Hi Sam</b></p><table cellpadding="0" style="font:13px Arial;color:#444"><tr><td style="padding-right:16px;border-right:3px solid #0a7d5a"><img src="https://cdn.example.org/me.png" width="72" alt="Alex" style="border-radius:50%"></td><td style="padding-left:16px"><strong style="font-size:16px;color:#0a7d5a">Alex Example</strong><br><a href="tel:+4722334455" style="color:#444;text-decoration:none">+47 22 33 44 55</a></td></tr></table><p style="font-size:10px;color:#999">This message may be confidential.</p>',
    '<div dir="rtl"><p>\u05e9\u05dc\u05d5\u05dd <b>\u05e2\u05d5\u05dc\u05dd</b></p><ul><li>\u05d0\u05d7\u05d3</li></ul><table border="1" cellpadding="6"><tr><td>50 \u00d7 70</td><td>120</td></tr></table></div>',
    '<pre style="background:#f6f8fa;padding:16px"><code>if (total &gt; 200) {\n    delivery = \'free\';\n}</code></pre><p>Press <kbd>Enter</kbd>.</p>',
    '<body bgcolor="#111111" style="color:#eee"><h1 style="color:#fff">Tonight at eight</h1><p style="color:#888;font-size:12px">Doors open at <span style="color:#ffd166">19:30</span></p></body>',
    '<table border="1" cellpadding="6"><tr>' + ['Order', 'Customer', 'Size', 'Frame', 'Glass', 'Paper', 'Ready', 'Price', 'Paid'].map(name => `<th>${name}</th>`).join('') + '</tr></table>',
  ]) assert.ok(formatted(html, 'Image'), html.slice(0, 160));
  // A button is as light as its words allow, and every link has its line.
  assert.match(look(button), /<a href="link:0" style="[^"]*color: rgb\(255, 255, 255\); background-color: rgb\(40, 156, 205\); [^"]*display: inline-block">Book a class<\/a>/);
  // What the app shows as an example is something that could come from here.
  const { messages } = await import(new URL('../../../../mobile/src/attention/messageSample.ts', import.meta.url).href) as { messages: { subject: string; look?: { html: string; links?: unknown[]; colors?: boolean } }[] };
  const looks = messages.flatMap(({ subject, look }) => look ? [{ subject, ...look }] : []);
  assert.ok(looks.length >= 6);
  for (const { subject, html, links = [], colors = false } of looks) assert.ok(allSeen(html, links.length, colors), subject);
});

test('what only a mail program could show leaves the text alone', () => {
  // Words that only Outlook shows, a style sheet that nobody has read, a picture that another one takes the place of, a map with links.
  for (const inside of ['<svg><text>SECRET</text></svg>', '<!--[if mso]><p>SECRET</p><![endif]-->', '<b></b>'.repeat(20) + '<style>' + 'p{color:red}'.repeat(501) + '</style>',
    '<link rel="stylesheet" href="https://example.org/a.css">SECRET', '<img src="data:image/png;base64,iVBORw0KGgo=" srcset="https://example.org/b.png">SECRET',
    '<map name="m"><area href="https://example.org" alt="x"></map>SECRET', '<style>ol{counter-reset:list-item 41}</style><ol><li>SECRET</li></ol>'])
    assert.equal(look(inside), '', inside.slice(0, 60));
  assert.equal(formatted('<p>Hello</p>', 'Image'), null);
});

test('a table keeps its shape and a page made for a computer gives its width up', () => {
  const { html } = formatted('<table border="1" cellpadding="6" width="600" align="center"><tr><th colspan="2" bgcolor="f0f7f4">Order</th></tr><tr><td width="90" valign="top">Pens</td><td width="400" nowrap>10</td></tr></table>', 'Image')!;
  assert.match(html, /<table style="margin: 0 auto; border-collapse: collapse; max-width: 600px; width: 100%">/);
  assert.match(html, /<th colspan="2" style="color: rgb\(0, 0, 0\); background-color: rgb\(240, 247, 244\); padding: 6px; border: 1px solid rgb\(204, 204, 204\)">Order/);
  assert.match(html, /<td style="vertical-align: top; padding: 6px; [^"]*width: 90px">Pens<\/td><td style="padding: 6px; [^"w]*">10/);
  // The usual colors of text and links are the app's. Any other one needs the white it was made for.
  const plain = formatted('<div style="color:#333;background:#fff"><b>Hi</b> <span style="color:#777">small</span> <a style="color:#1155cc" href="https://example.org">map</a></div>', 'Image')!;
  assert.deepEqual([plain.html, plain.colors], ['<div><b>Hi</b> <span class="soft">small</span> <a href="link:0">map</a></div>', false]);
  assert.equal(formatted('<p>Hi <span style="color:#c00">now</span></p>', 'Image')!.colors, true);
});

test('notes and a differing text part stay beside the formatted version', async () => {
  const html = '<p>Pay <b>$100</b></p>';
  const look = async (patch: Record<string, unknown>, text: string) => {
    const [item] = await readApprovals(setup(false, patch).ctx);
    return { item, page: formattedReview({ html, text }, item.draft!.body) };
  };
  const { page } = await look({ payload: seal({ ...source, body: 'Pay $10', html_body: html, reply_to: 'b@example.org' }) }, 'Pay $10');
  assert.equal(page!.before, 'Replies go to: b@example.org');
  assert.equal(page!.after, 'Plain-text version (differs from the text above)\nPay $10');
  const forwarded = await look({ ...rule, triage_rule_name: null, payload: seal({ ...forward, body: 'Pay $100', html_body: html }) }, 'Pay $100');
  assert.equal(forwarded.page!.before, 'Forwards the original message and its attachments.\n\nNote');
  assert.equal(forwarded.page!.after, '');
  assert.equal(formattedReview({ html, text: 'Pay $100' }, 'Another body'), null);
});

test('a request that cannot be edited says why, to the person who may decide it', async () => {
  const why = async (patch: Record<string, unknown>, reader: Partial<MobileContext> = {}) =>
    (await readApprovals({ ...setup(false, patch).ctx, ...reader }))[0]?.noEdit;
  assert.equal(await why({}), undefined);
  assert.equal(await why({ payload: seal({ ...source, html_body: 'Hello' + signed, body: 'Hello\n\n-- \nSam Example' }) }), undefined);
  assert.equal(await why({ payload: seal({ ...source, html_body: '<ul><li>Hello</li></ul>' }) }), 'formatting');
  assert.equal(await why(rule), 'forward');
  assert.equal(await why({ operation: 'draft_send', payload: seal({ ...saved, draft_snapshot: { ...snapshot, locked: true } }) }), 'draft');
  assert.equal(await why({ inboxes: { id: key.mailboxId, visibility: 'private', owner_user_id: userId, status: 'error' } }), 'mailbox');
  assert.equal(await why({ requested_by: workspaceId, inboxes: { id: key.mailboxId, visibility: 'company', owner_user_id: null, status: 'active' } }), 'requester');
  // Someone who may only read it is told that instead.
  assert.equal(await why(rule, { role: 'viewer' }), undefined);
});

test('no email keeps the server busy, however long and strange it is', () => {
  // All of these run for every request in every list, and a stranger's email can be quoted in one.
  const labels = { image: 'Image', textVersion: 'Text version:' };
  const readers = { wordsOf, reviewText: (html: string) => reviewText(html, 'Hi there', labels), hasFormatting, formatted: (html: string) => formatted(html, 'Image') };
  const long = (part: string, size = 100_000) => part.repeat(size / part.length);
  const styled = (value: string) => `<p style="${value}"><b>Hi</b></p>`;
  const rules = (rule: (at: number) => string) => '<style>' + Array.from({ length: 480 }, (_, at) => rule(at)).join('') + '</style>';
  for (const html of [
    // What never ends, or almost: a number, a blank, a bracket, a comment, a list of names.
    ...['border:' + long('1') + 'x solid red', 'border:' + long('.1') + 'x', 'font:' + long('1') + 'x', 'font:' + long('1 ') + 'x', 'width:' + long('1') + 'x', 'color:rgb(' + long('1') + 'x', 'background:' + long('rgb('), 'margin:' + long(' ') + 'x',
      'font-family:' + long('a, '), 'color:' + long('red ') + '!', long('a:b;'), long('color:red;'), long(' ') + 'x', long('/*')].map(styled),
    ...[long('/*'), long('@media{'), '.a{color:' + long(' ') + 'x}', long('.a '), long('.a.a'), long('.a{}'), '.a{' + long('a'), long('}')].map(css => `<style>${css}</style>` + styled('')),
    // Many elements, and many rules for each of them.
    long('<p><b>Hi</b> there</p>', 1_000_000), long('<div>', 300 * 5) + '<b>Hi</b>', long('<b>'), long('<p><b>'), '<p>' + Array.from({ length: 3000 }, (_, at) => `<b a=${at}>`).join('') + 'x</p>' + long('<p>x</p>'), long('<table><tr><td>'), long('<b>Hi</b><!--[if mso]><style>'), long('<img src="https://example.org/a.png">'),
    rules(() => 'div p b{color:red}') + long('<p><b>Hi</b></p>'), rules(at => `div div div div div .n${at}{color:red}`) + long('<div>', 300 * 5) + long('<b>Hi</b>'), rules(at => `.n${at} div div div div b{color:red}`) + long('<div>', 300 * 5) + long('<b>Hi</b>'),
    // Words without an end, and all that stands between them.
    ...['a', 'a ', '\u00a0 ', '\n', '\u200b', '\u0300', '\u05d0 ', '&nbsp;', '<', '> ', '\n-- \n'].map(part => '<b>Hi</b>' + long(part) + 'x'),
    `<a href="${long(' ')}x"><b>Hi</b></a>`, `<img alt="${long('a ')}" src="https://${long('a.')}"><b>Hi</b>`, `<p class="${long('a ')}" dir="${long(' ')}"><b>Hi</b></p>`, `<table width="${long('1')}x"><tr><td><b>Hi</b></td></tr></table>`,
  ]) for (const [name, read] of Object.entries(readers)) {
    const start = performance.now();
    // Some of these have no end that anybody would wait for. Then nothing is shown.
    try { read(html); } catch (error) { assert.ok(error instanceof RangeError, String(error)); }
    assert.ok(performance.now() - start < 5000, `${name} ${html.slice(0, 80)} ${performance.now() - start}`);
  }
});
