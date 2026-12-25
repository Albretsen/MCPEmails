import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hosted, NotAsked, WorkspaceUnavailable } from '../src/auth/accountTransport.ts';
import { parseListing, parseOpened, parseSending, type Listed, type Opened } from '../src/drafts/contract.ts';
import { sampleRequest } from '../src/drafts/sample.ts';
import { createDrafts, fresh, keyOf, type Request } from '../src/drafts/store.ts';
import { byDay, discardResult, discardWarning, limits, rowStatus, saveProblem, sendMessage, sendProblem, stillUnsure, unsure } from '../src/drafts/words.ts';
import { previewTarget } from '../src/onboarding/entry.ts';

type Body = { op: string; id?: string; version?: string; cursor?: string; q?: string; sendAnyway?: boolean; again?: string; workspaceId: string; items?: { id: string; mailboxId: string; version?: string; writtenAt?: string }[] };
const row = (n: number, more: Partial<Listed> = {}): Listed => ({ id: 'd' + n, mailboxId: 'box', mailbox: 'sam@example.com',
  writtenAt: new Date(Date.UTC(2026, 11, 24, 12) - n * 60000).toISOString(), subject: 'S' + n, to: ['maya@example.com'], preview: 'Hi', unconfirmed: false, ...more });
const opened = (more: Partial<Opened> = {}): Opened => ({ id: 'd1', mailboxId: 'box', mailbox: 'sam@example.com', version: 'v1', writtenAt: null, from: 'sam@example.com',
  replyTo: [], to: ['maya@example.com'], cc: [], bcc: [], subject: 'S1', text: 'Hi', attachments: [], edit: { body: 'Hi', signature: null, quote: null },
  canEdit: true, canDiscard: true, canSend: true, held: false, unconfirmed: false, again: null, earlier: false, ...more });
function setup(answer: (body: Body, call: number) => unknown, now?: () => number, more: Parameters<typeof createDrafts>[3] = {}) {
  const asked: Body[] = [];
  const request: Request = async (path, options) => {
    assert.equal(path, '/drafts');
    const body = options!.body as Body;
    asked.push(body);
    const value = await answer(body, asked.length);
    return value instanceof Object ? { workspaceId: 'w', ...value } : value;
  };
  return { asked, store: createDrafts(request, 'w', now, { pauses: [], ...more }) };
}
const page = (drafts: Listed[], cursor: string | null = null, failed: object[] = []) => ({ drafts, cursor, failed });
const failure = (status: number) => Object.assign(new Error('x'), { status });

test('pages join without repeating a draft, and a failed mailbox is named beside the others', async () => {
  const { store, asked } = setup(body => body.cursor ? page([row(2), row(3)])
    : page([row(1), row(2)], 'next', [{ mailboxId: 'b2', mailbox: 'old@example.com', reason: 'something new' }]));
  await store.refresh();
  assert.deepEqual(store.get().failed, [{ mailboxId: 'b2', mailbox: 'old@example.com', reason: 'unavailable' }]);
  await Promise.all([store.more(), store.more()]);
  assert.deepEqual(store.get().drafts!.map(d => d.id), ['d1', 'd2', 'd3']);
  assert.equal(store.get().cursor, null);
  assert.equal(asked.length, 2);
  assert(asked.every(body => body.workspaceId === 'w'));
});

test('an answer for another workspace is never shown', async () => {
  const { store } = setup(() => ({ ...page([row(1)]), workspaceId: 'other' }));
  await store.refresh();
  assert.equal(store.get().drafts, undefined);
  assert.equal(store.get().stale, true);
});

test('coming back soon asks nothing, later it reads again and keeps the older pages', async () => {
  let time = 0;
  const { store, asked } = setup(body => body.cursor ? page([row(3)]) : page([row(1), row(2)], 'next'), () => time);
  await store.refresh();
  await store.more();
  store.visit();
  assert.equal(asked.length, 2);
  time = fresh + 1;
  store.visit();
  await store.refresh();
  assert.equal(asked.length, 3);
  assert.deepEqual(store.get().drafts!.map(d => d.id), ['d1', 'd2', 'd3']);
});

test('a list read from before a draft left cannot bring it back', async () => {
  let release = () => {};
  const { store, asked } = setup((body, call) => {
    if (body.op === 'send') return { status: 'sent' };
    if (call === 2) return new Promise(done => { release = () => done(page([row(1), row(2)])); });
    return page(call === 1 ? [row(1), row(2)] : [row(2)]);
  });
  await store.refresh();
  const again = store.refresh();
  assert.deepEqual(await store.send(opened()), { status: 'sent' });
  release();
  await again;
  assert.deepEqual(store.get().drafts!.map(d => d.id), ['d2']);
  assert.equal(asked.filter(body => body.op === 'list').length, 3);
});

test('a double tap sends once, and only the version on screen', async () => {
  const { store, asked } = setup(() => ({ status: 'sent' }));
  const [a, b] = await Promise.all([store.send(opened()), store.send(opened())]);
  assert.deepEqual([a, b], [{ status: 'sent' }, { status: 'sent' }]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].version, 'v1');
  assert.equal(asked[0].sendAnyway, undefined);
});

test('a lost answer is uncertain, is not asked again and is remembered', async () => {
  for (const error of [new Error('Network'), failure(502), failure(408)]) {
    const { store, asked } = setup(() => { throw error; });
    assert.deepEqual(await store.send(opened()), { status: 'uncertain' });
    assert.equal(asked.length, 1);
    assert.equal(store.doubt(opened()), 'open');
  }
  // Only a phone that got no answer at all, before it asked, is told to check its connection.
  for (const [error, code, says] of [[new NotAsked('x', true), 'offline', /Check your connection/], [new NotAsked('x'), 'our_side', /our side/],
    [failure(400), 'our_side', /our side/], [failure(409), 'access', /access/], [new WorkspaceUnavailable('w'), 'access', /access/],
    [failure(429), 'too_fast', /Wait a minute/]] as const) {
    const { store } = setup(() => { throw error; });
    const result = await store.send(opened());
    assert.deepEqual(result, { status: 'refused', reason: 'unavailable', detail: { code } });
    assert.match(sendProblem(result)!, says);
    assert.equal(store.doubt(opened()), undefined);
  }
  // An answer nobody understands must not read as "not sent".
  assert.deepEqual(parseSending({ status: 'later' }), { status: 'uncertain' });
  assert.deepEqual(parseSending({ status: 'refused', reason: 'new' }), { status: 'uncertain' });
});

test('discarding goes in small groups and never claims what was not confirmed', async () => {
  let calls = 0;
  const all = Array.from({ length: 60 }, (_, i) => row(i));
  const { store } = setup(body => {
    if (body.op === 'list') return page(all.slice(25));
    assert(body.items!.length <= 25);
    if (++calls === 2) throw new Error('Timed out');
    return { results: body.items!.map(item => ({ ...item, status: 'discarded' })) };
  });
  const results = await store.discard(all);
  assert.equal(calls, 2);
  assert.equal(results.filter(r => r.status === 'discarded').length, 25);
  assert.equal(results.filter(r => r.status === 'failed').length, 35);
  assert.deepEqual(discardResult(results), { ok: false, message: '25 discarded, 35 couldn’t be discarded.' });
  assert.equal(discardResult([{ id: 'a', mailboxId: 'b', status: 'sent' }]).ok, false);
});

test('the server says that an earlier send is unconfirmed, also to an app that was restarted', async () => {
  const { store } = setup(() => ({ status: 'ok', draft: opened({ unconfirmed: true }) }));
  assert.equal(store.doubt(opened()), undefined);
  await store.read({ mailboxId: 'box', id: 'd1' });
  assert.equal(store.doubt(opened()), 'open');
});

test('a lost answer is settled by reading the draft, never by sending again', async () => {
  for (const [reading, expected] of [[{ status: 'sent' }, 'sent'], [{ status: 'held' }, 'held'], [{ status: 'gone' }, 'gone'],
    [{ status: 'ok', draft: opened({ unconfirmed: true, again: 'a' }) }, 'uncertain'], [new Error('Offline'), 'uncertain']] as const) {
    const { store, asked } = setup(body => {
      if (body.op === 'send' || reading instanceof Error) throw new Error('Network');
      return reading;
    }, undefined, { pauses: [0, 0] });
    assert.equal((await store.send(opened())).status, expected);
    assert.equal(asked.filter(body => body.op === 'send').length, 1);
  }
});

test('a failed or uncertain send stays until dismissed, names the draft and marks its row; a sent one shows once', async () => {
  let answer: object = { status: 'refused', reason: 'frozen' };
  const { store } = setup(body => body.op === 'list' ? page([row(1), row(2)]) : body.op === 'read' ? { status: 'ok', draft: opened({ version: 'v2' }) } : answer);
  await store.refresh();
  await store.send(opened());
  assert.deepEqual(store.get().notices.map(n => [n.subject, n.keep]), [['S1', true]]);
  assert.equal(store.get().sends.get('box\nd1')?.result?.status, 'refused');
  answer = { status: 'sent' };
  await store.send(opened({ id: 'd2', subject: 'S2' }));
  assert.deepEqual(store.get().notices.map(n => [n.subject, n.message, n.keep]), [['S2', 'Email sent', false],
    ['S1', 'Not sent. Sending is stopped for this workspace. Contact support to turn it on again.', true]]);
  await store.send(opened({ id: 'd3', subject: 'S3' }));
  assert.deepEqual(store.get().notices.map(n => n.subject), ['S3', 'S1']);
  store.get().notices.forEach(n => store.dismiss(n.id));
  assert.deepEqual(store.get().notices, []);
  // The row is an ordinary one again once the draft is another version.
  await store.read({ mailboxId: 'box', id: 'd1' });
  assert.equal(store.get().sends.size, 0);
});

test('a page that shows the draft says itself how the send ended', async () => {
  const { store } = setup(() => ({ status: 'refused', reason: 'limit' }));
  const leave = store.watch(opened());
  await store.send(opened());
  assert.deepEqual(store.get().notices, []);
  leave();
  await store.send(opened());
  assert.equal(store.get().notices.length, 1);
});

test('while a send runs the draft can’t be discarded, and another page can wait for it', async () => {
  let finish = () => {};
  const { store, asked } = setup(body => body.op === 'send' ? new Promise(done => { finish = () => done({ status: 'uncertain' }); }) : { results: [] });
  const send = store.send(opened());
  await Promise.resolve();
  assert(store.running(opened()));
  assert.deepEqual((await store.discard([opened()])).map(r => r.status), ['failed']);
  assert.equal(asked.filter(body => body.op === 'discard').length, 0);
  finish();
  await send;
  assert.equal(store.running(opened()), undefined);
});

test('a confirmed second send names the unconfirmed one, and an edited draft keeps the doubt about the old text', async () => {
  let held = opened({ unconfirmed: true, again: 'a1' });
  const { store, asked } = setup(body => {
    if (body.op === 'read') return { status: 'ok', draft: held };
    if (body.op === 'save') return { status: 'saved', draft: held = opened({ version: 'v2' }) };
    return { status: 'uncertain' };
  });
  await store.read(held);
  await store.send(held, { again: 'a1', anyway: true });
  assert.deepEqual([asked.at(-1)!.again, asked.at(-1)!.sendAnyway], ['a1', true]);
  const saved = await store.save(held, typed);
  assert(saved.status === 'saved');
  await store.read(held);
  assert.equal(store.doubt(held), 'earlier');
});

test('the server says that an earlier version may have been sent, also to another phone', async () => {
  const { store } = setup(() => ({ status: 'ok', draft: opened({ earlier: true }) }));
  const found = await store.read(row(1));
  assert(found.status === 'ok');
  assert.equal(store.doubt(found.draft), 'earlier');
  assert.equal(store.again(found.draft), undefined);
  // This version's own doubt is the stronger warning.
  assert.equal(store.doubt(opened({ earlier: true, unconfirmed: true })), 'open');
  // A server from before this field.
  const { earlier: _, ...old } = opened();
  assert.equal(parseOpened(old).earlier, false);
});

test('a confirmation is used up by an unclear answer only, and what certainly happened is said first', async () => {
  let answer: object = { status: 'refused', reason: 'frozen' };
  const { store, asked } = setup(body => body.op === 'read' ? { status: 'ok', draft: opened({ unconfirmed: true, again: 'a1' }) } : answer);
  const read = async () => {
    const found = await store.read(row(1));
    assert(found.status === 'ok');
    return found.draft;
  };
  const draft = await read();
  for (answer of [{ status: 'refused', reason: 'frozen' }, { status: 'collision', by: null, at: null }]) {
    const result = await store.send(draft, { again: store.again(draft) });
    assert.equal(asked.at(-1)!.again, 'a1');
    assert.equal(store.again(draft), 'a1');
    assert.equal(sendMessage(result, { open: true, checked: false, again: true }), sendProblem(result));
    // Asked to look again: then it is about the first send.
    assert.equal(sendMessage(result, { open: true, checked: true, again: true }), stillUnsure(true));
  }
  answer = { status: 'uncertain' };
  const unclear = await store.send(draft, { again: store.again(draft), anyway: true });
  assert.equal(store.again(draft), undefined);
  assert.equal(sendMessage(unclear, { open: true, checked: false, again: false }), unsure());
  // Only the server knows whether that one arrived. What it gives now can be used.
  assert.equal(store.again(await read()), 'a1');
  assert.equal(sendMessage(undefined, { open: false, checked: false, again: false }), null);
});

test('a send without an answer when the app locks is settled by the next store', async () => {
  const kept = { sends: new Map(), doubts: new Map(), notices: [] };
  const first = setup(() => new Promise(() => {}), undefined, { kept });
  void first.store.send(opened());
  await Promise.resolve();
  first.store.stop();
  await new Promise(done => setTimeout(done, 5));
  const next = setup(() => ({ status: 'sent' }), undefined, { kept, pauses: [0] });
  next.store.start();
  await next.store.running(opened());
  assert.deepEqual(next.asked.map(body => body.op), ['read']);
  assert.deepEqual(next.store.get().notices.map(n => [n.subject, n.message]), [['S1', 'Email sent']]);
  assert.equal(kept.sends.size, 0);
});

test('a discard names what was on screen, and a draft that changed stays', async () => {
  const { store, asked } = setup(body => body.op === 'list' ? page([row(1), row(2)])
    : { results: body.items!.map(({ id, mailboxId }) => ({ id, mailboxId, status: id === 'd1' ? 'changed' : 'discarded' })) });
  await store.refresh();
  const one = await store.discard([opened()]);
  assert.deepEqual(asked.find(body => body.op === 'discard')!.items, [{ id: 'd1', mailboxId: 'box', version: 'v1' }]);
  assert.deepEqual(discardResult(one), { ok: false, message: 'Not discarded. This draft changed in your mailbox.' });
  const both = await store.discard([row(1), row(2)]);
  assert.deepEqual(asked.filter(body => body.op === 'discard')[1].items!.map(item => item.writtenAt), [row(1).writtenAt, row(2).writtenAt]);
  assert.deepEqual(discardResult(both), { ok: false, message: '1 discarded, 1 couldn’t be discarded.' });
  assert(store.get().drafts!.some(d => d.id === 'd1'));
});

test('a saved draft shows its new text, and follows a new id', async () => {
  const { store } = setup(body => body.op === 'list' ? page([row(1)])
    : { status: 'saved', draft: opened({ id: 'd9', subject: 'New', edit: { body: 'Bye\nnow', signature: 'Sam', quote: null } }) });
  await store.refresh();
  await store.save(opened(), { to: ['maya@example.com'], cc: [], bcc: [], subject: 'New', body: 'Bye\nnow' });
  assert.deepEqual(store.get().drafts!.map(d => [keyOf(d), d.subject, d.preview]), [['box\nd9', 'New', 'Bye now']]);
});

const typed = { to: ['maya@example.com'], cc: [], bcc: [], subject: 'Mine', body: 'My words' };
const after = (reply: object | Error, reading: object | Error) => setup(body => {
  const answer = body.op === 'list' ? page([row(1), row(2)]) : body.op === 'save' ? reply : reading;
  if (answer instanceof Error) throw answer;
  return answer;
});

test('text typed for a draft that changed can be saved to the new version, once it was asked for again', async () => {
  let held = opened({ version: 'v2', subject: 'Theirs', to: ['Maya <Maya@example.com>'] });
  const { store, asked } = setup(body => {
    if (body.op === 'read') return { status: 'ok', draft: held };
    if (body.version !== held.version) return { status: 'changed' };
    held = { ...held, version: 'v3', subject: 'Mine' };
    return { status: 'saved', draft: held };
  });
  const first = await store.edit(opened(), typed);
  assert(first.status === 'changed' && first.latest?.status === 'ok');
  assert.equal(asked.filter(body => body.op === 'save').length, 1);
  assert.deepEqual(await store.edit(first.latest.draft, typed), { status: 'saved', draft: held });
});

test('text is not saved to a version with other kept parts', async () => {
  const edit = { body: 'Hi', signature: null, quote: null };
  for (const now of [{ edit: { ...edit, quote: '> Before' } }, { edit: { ...edit, signature: 'Sam' } }, { edit: { ...edit, body: null } }, { edit: null },
    { attachments: [{ name: 'a.pdf', size: 1 }] }, { from: 'other@example.com' }, { canEdit: false }]) {
    const { store } = after({ status: 'changed' }, { status: 'ok', draft: opened({ version: 'v2', ...now }) });
    const result = await store.edit(opened(), typed);
    assert(result.status === 'replaced' && result.latest?.status === 'ok');
  }
});

test('a draft that was sent, queued or deleted behind the editor is named, and leaves the list', async () => {
  for (const status of ['sent', 'held', 'gone']) {
    for (const [reply, reading] of [[{ status }, new Error('not asked')], [{ status: 'changed' }, { status }], [failure(502), { status }]]) {
      const { store } = after(reply, reading);
      await store.refresh();
      assert.deepEqual(await store.edit(opened(), typed), { status, latest: { status } });
      assert.deepEqual(store.get().drafts!.map(d => d.id), ['d2']);
    }
  }
});

test('a save whose answer was lost is settled by what the mailbox holds', async () => {
  const mine = opened({ id: 'd9', version: 'v2', to: ['Maya <Maya@example.com>'], subject: 'Mine', edit: { body: 'My words', signature: null, quote: null } });
  const landed = after(new Error('Network'), { status: 'ok', draft: mine });
  await landed.store.refresh();
  assert.deepEqual(await landed.store.edit(opened(), typed), { status: 'saved', draft: mine });
  assert.equal(landed.store.get().drafts![0].id, 'd9');
  // Nothing was written, or nobody can tell: the same version can be tried again.
  for (const reading of [{ status: 'ok', draft: opened() }, new Error('Network')])
    assert.deepEqual(await after(new Error('Network'), reading).store.edit(opened(), typed), { status: 'unavailable' });
  assert.deepEqual(await after({ status: 'failed', reason: 'reconnect' }, { status: 'failed', reason: 'reconnect' }).store.edit(opened(), typed), { status: 'reconnect' });
  for (const status of ['unsupported', 'recipients', 'refused'])
    assert.deepEqual(await after({ status }, new Error('not asked')).store.edit(opened(), typed), { status });
});

test('a search starts a new list and drops the answer to the previous one', async () => {
  const { store } = setup(async body => {
    if (body.q === 'slow') await new Promise(done => setTimeout(done, 20));
    return page([row(1, { subject: body.q ?? 'all' })]);
  });
  store.search('slow');
  store.search('fast');
  await new Promise(done => setTimeout(done, 40));
  assert.equal(store.get().drafts![0].subject, 'fast');
});

test('stopping ends what is running and shows nothing after', async () => {
  const { store } = setup(() => new Promise(() => {}));
  const reading = store.refresh();
  store.stop();
  await reading;
  assert.equal(store.get().drafts, undefined);
});

test('a draft that cannot be shown as text cannot be sent, whatever the server says', () => {
  const { text: _, ...rest } = opened();
  const draft = parseOpened({ ...rest, text: null, canSend: true });
  assert.equal(draft.canSend, false);
  assert.match(limits(draft)!, /mail app/);
  assert.match(limits(opened({ edit: { body: null, signature: null, quote: null } }))!, /formatting/);
  assert.equal(limits(opened()), null);
  assert.throws(() => parseListing({ drafts: [{}], failed: [] }));
});

test('every cause of a refused send has its own words, and one from a newer server falls back on its reason', () => {
  const known = ['role', 'mailbox', 'receive_only', 'reconnect', 'recipients', 'frozen', 'paused', 'limit', 'domain', 'provider', 'unavailable'];
  const says = (reason: string, detail?: unknown) => {
    const result = parseSending({ status: 'refused', reason, detail });
    assert.equal(result.status, 'refused');
    return sendProblem(result)!;
  };
  const texts = [...known.map(reason => says(reason)), ...([['recipients', 'recipient_refused'], ['recipients', 'recipient_not_allowed'],
    ['provider', 'sender_refused'], ['provider', 'too_large'], ['provider', 'content_refused'], ['provider', 'account_blocked'], ['provider', 'mailbox_full'],
    ['provider', 'connection_refused'], ['unavailable', 'server_unreachable'], ['unavailable', 'server_busy']] as const)
    .map(([reason, code]) => says(reason, { code, address: 'maya@example.com' }))];
  assert.equal(new Set(texts).size, texts.length);
  for (const text of texts) assert.doesNotMatch(text, /your connection/i);
  for (const code of ['recipient_refused', 'recipient_not_allowed']) assert.match(says('recipients', { code, address: 'maya@example.com' }), /maya@example\.com/);
  assert.match(says('recipients', { code: 'recipient_refused' }), /one of the recipients/);
  assert.match(says('provider', { code: 'provider_refused', said: 'Relay denied' }), /\n\nYour email provider said: “Relay denied”$/);
  assert.equal(says('limit', { code: 'something_new', said: 'x', next: 'dance' }), says('limit'));
  assert.equal(says('limit', 'nonsense'), says('limit'));
});

test('every outcome has words, and days are newest first', () => {
  for (const status of ['uncertain', 'changed', 'gone'] as const) assert(sendProblem({ status }));
  const problems = (['changed', 'replaced', 'gone', 'sent', 'held', 'unsupported', 'recipients', 'refused', 'reconnect', 'unavailable'] as const).map(saveProblem);
  assert(problems.every(([title, message]) => title && message));
  assert.equal(new Set(problems.map(String)).size, problems.length);
  for (const why of ['sent', 'held', 'gone'] as const) assert.match(saveProblem(why)[1], /still here/);
  assert.equal(sendProblem({ status: 'collision', by: 'Sam', at: null }), 'Not sent. Sam already answered this email.');
  const days = byDay([row(1), row(60 * 48), row(2)]);
  assert.deepEqual(days.map(day => day.data.length), [2, 1]);
});

test('a refused draft request keeps the account signed in and says what failed', async () => {
  let status = 409;
  let lost = 0;
  let offline = false;
  const transport: typeof fetch = async (url, init) => {
    const asked = new Headers(init?.headers).has('authorization');
    if (asked) assert.equal(new URL(String(url)).pathname, '/api/mobile/drafts');
    else if (offline) throw new Error('Offline');
    const reply = Response.json({ user: { id: 'person' }, workspaceId: 'w', status: 'sent' }, {
      status: asked ? status : 401, headers: { 'x-mcpemails-mobile': 'settings-v1' } });
    Object.defineProperty(reply, 'url', { value: String(url) });
    return reply;
  };
  const run = (use = transport, method: 'GET' | 'POST' = 'POST') =>
    hosted<{ status: string }>(use, 'person', 'test', () => true, '/drafts', { method, body: {} }, () => { lost++; });
  for (status of [409, 403, 404]) await assert.rejects(run(), { status });
  status = 200;
  assert.equal((await run()).status, 'sent');
  // Known not to have left the phone, so a send is known not to have happened.
  await assert.rejects(run(transport, 'GET'), NotAsked);
  offline = true;
  await assert.rejects(run((...args) => transport(...args)), { offline: true });
  assert.equal(lost, 0);
  status = 401;
  offline = false;
  await assert.rejects(run());
  assert.equal(lost, 1);
});

test('preview links reach every sample state in development only', () => {
  const root = 'com.mcpemails.staging://preview/drafts';
  assert.equal(previewTarget(root, true), 'drafts/drafts');
  for (const name of ['clear', 'loading', 'error']) assert.equal(previewTarget(root + '/' + name, true), 'drafts/' + name);
  assert.equal(previewTarget(root, false), null);
  assert.equal(previewTarget(root + '/other', true), null);
});

test('the samples answer like the server, through the real store', async () => {
  const store = createDrafts(sampleRequest('sample', 'drafts', 0), 'sample', undefined, { pauses: [] });
  await store.refresh();
  assert.equal(store.get().drafts!.length, 30);
  await store.more();
  assert.equal(store.get().cursor, null);
  const expected: Record<string, string> = { 'Invoice question': 'sent', 'Changes before it’s sent': 'changed', 'Send can’t be confirmed': 'uncertain',
    'Needs someone’s approval': 'held', 'Someone else answered': 'collision', 'Sending is stopped': 'refused' };
  for (const [subject, status] of Object.entries(expected)) {
    const found = await store.read(store.get().drafts!.find(d => d.subject === subject)!);
    assert(found.status === 'ok');
    assert.equal((await store.send(found.draft)).status, status);
  }
  const find = async (subject: string) => {
    const found = await store.read(store.get().drafts!.find(d => d.subject === subject)!);
    assert(found.status === 'ok');
    return found.draft;
  };
  const doubted = await find('Send can’t be confirmed');
  assert(doubted.unconfirmed && doubted.again);
  assert.equal((await store.send(doubted)).status, 'uncertain');
  assert.equal((await store.send(doubted, { again: doubted.again })).status, 'sent');
  assert.equal((await find('Still on its way')).again, null);
  // A save on top of another version is refused, as on the server.
  const old = await find('Follow-up 1');
  assert.equal((await store.save(old, typed)).status, 'saved');
  assert.equal((await store.save(old, typed)).status, 'changed');
  assert.equal((await store.send(old)).status, 'changed');
  assert.equal((await store.discard([old]))[0].status, 'changed');
  store.stop();
});

test('the samples are left out of a release', () => {
  for (const file of ['src/drafts/Provider.tsx', 'App.tsx', 'src/onboarding/entry.ts', 'src/settings/Dashboard.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /^import (?!type)[^;]*(?:drafts\/(?:sample|Preview)|heldSample|HeldPreview)/m);
  }
});

test('selecting during a search keeps the search, and takes only its matches', async () => {
  const source = readFileSync('src/drafts/Drafts.tsx', 'utf8');
  // Without a refresh control the scroll view is another one: everything in it starts over.
  assert.match(source, /refreshControl=\{<RefreshControl /);
  assert.doesNotMatch(source, /refreshControl=\{active/);
  assert.match(source, /useKept\('drafts-search', state\.query\)/);
  const { store, asked } = setup(body => page(body.q ? [row(2)] : [row(1), row(2)]));
  await store.refresh();
  store.search('S2');
  await new Promise(done => setTimeout(done, 5));
  // What a search field that starts over asks for: the same again.
  store.search(store.get().query);
  assert.equal(asked.length, 2);
  assert.deepEqual(store.get().drafts!.map(d => d.id), ['d2']);
});

test('a send refused because the draft changed reads the list again', async () => {
  let subject = 'S1';
  const { store } = setup(body => {
    if (body.op === 'list') return page([row(1, { subject })]);
    subject = 'New';
    return { status: 'changed' };
  });
  await store.refresh();
  await store.send(opened());
  await new Promise(done => setTimeout(done, 5));
  assert.equal(store.get().drafts![0].subject, 'New');
});

test('a draft with an unconfirmed send is known before it is discarded', async () => {
  const { store } = setup(() => ({ status: 'ok', draft: opened({ unconfirmed: true }) }));
  assert.equal(store.doubtful(row(1)), false);
  await store.read(row(1));
  assert.equal(store.doubtful(row(1)), true);
  assert.equal(store.doubtful(row(2)), false);
});

test('the list says which drafts may already be sent, and a missing answer is never a no', async () => {
  const listing = (rows: object[]) => parseListing({ drafts: rows, failed: [], cursor: null }).drafts.map(d => d.unconfirmed);
  assert.deepEqual(listing([row(1, { unconfirmed: true }), row(2), row(3, { unconfirmed: null }), { ...row(4), unconfirmed: undefined }]), [true, false, null, null]);
  assert.equal(discardWarning([false, false]), null);
  assert.match(discardWarning([true])!, /^This email may/);
  assert.match(discardWarning([false, true, null])!, /^Some of these/);
  assert.match(discardWarning([false, null])!, /^We couldn’t check/);
  assert.equal(rowStatus(undefined, null), null);
  assert.equal(rowStatus(undefined, true), 'Not confirmed as sent');
  assert.equal(rowStatus({}, true), 'Sending…');
  assert.equal(rowStatus({ result: { status: 'refused', reason: 'frozen' } }, false), 'Not sent');

  const { store } = setup(body => body.op === 'list' ? page([row(1, { unconfirmed: true })]) : { status: 'ok', draft: opened() });
  await store.refresh();
  assert.equal(store.doubtful(store.get().drafts![0]), true);
  // Opened later: the server knows better by now.
  await store.read(row(1));
  assert.equal(store.doubtful(store.get().drafts![0]), false);
});

test('a second send that was refused leaves the first one unconfirmed in the list', async () => {
  const { store } = setup(body => body.op === 'list' ? page([row(1)]) : body.op === 'read' ? { status: 'ok', draft: opened({ unconfirmed: true, again: 'a' }) }
    : { status: 'refused', reason: 'frozen' });
  await store.refresh();
  const found = await store.read(row(1));
  assert(found.status === 'ok');
  assert.equal((await store.send(found.draft, { again: 'a' })).status, 'refused');
  const [listed] = store.get().drafts!;
  assert.equal(rowStatus(store.get().sends.get(keyOf(listed)), store.doubtful(listed)), 'Not confirmed as sent');
});

test('the keyboard of a search does not cover the bar of a selection', () => {
  assert.match(readFileSync('src/drafts/Drafts.tsx', 'utf8'), /selecting\(true\);[^}]*Keyboard\.dismiss\(\);/);
});
