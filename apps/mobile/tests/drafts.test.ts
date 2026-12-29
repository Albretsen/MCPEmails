import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hosted, NotAsked, NotOurs, WorkspaceUnavailable } from '../src/auth/accountTransport.ts';
import { parseListing, parseOpened, parseSending, type Listed, type Opened } from '../src/drafts/contract.ts';
import { sampleRequest } from '../src/drafts/sample.ts';
import { brief, createEditing, fieldsOf, statusOf, type Typing } from '../src/drafts/editing.ts';
import { createOutbox } from '../src/drafts/outbox.ts';
import { ageing, createDrafts, fresh, hasOlder, keyOf, listOf, patience, type Change, type Edited, type Request } from '../src/drafts/store.ts';
import { byDay, discardProblem, limits, rowStatus, saveProblem, sendMessage, sendProblem, stillUnsure, unsure } from '../src/drafts/words.ts';
import { previewTarget } from '../src/onboarding/entry.ts';
import type { Memory } from '../src/approval/memory.ts';
import { createUndo, times } from '../src/ui/undo.ts';

type Body = { op: string; id?: string; version?: string; cursor?: string; q?: string; sendAnyway?: boolean; again?: string; workspaceId: string; items?: { id: string; mailboxId: string; version?: string; writtenAt?: string }[] };
const row = (n: number, more: Partial<Listed> = {}): Listed => ({ id: 'd' + n, mailboxId: 'box', mailbox: 'sam@example.com',
  writtenAt: new Date(Date.UTC(2026, 11, 24, 12) - n * 60000).toISOString(), subject: 'S' + n, to: ['maya@example.com'], preview: 'Hi', unconfirmed: false, ...more });
const opened = (more: Partial<Opened> = {}): Opened => ({ id: 'd1', mailboxId: 'box', mailbox: 'sam@example.com', version: 'v1', writtenAt: null, from: 'sam@example.com',
  replyTo: [], to: ['maya@example.com'], cc: [], bcc: [], subject: 'S1', text: 'Hi', attachments: [], edit: { body: 'Hi', signature: null, quote: null },
  canEdit: true, canDiscard: true, canSend: true, held: false, unconfirmed: false, again: null, earlier: false, ...more });
function setup(answer: (body: Body, call: number) => unknown, now?: () => number, more: Parameters<typeof createDrafts>[3] = {}, ahead = false) {
  const asked: Body[] = [];
  /** Who each request was for, when the store knows. */
  const named: [string, string | undefined][] = [];
  const request: Request = async (path, options) => {
    assert.equal(path, '/drafts');
    const body = options!.body as Body;
    // Most tests are about one request, and talk to a server that reads nothing ahead.
    if (body.op === 'open' && !ahead) throw failure(400);
    asked.push(body);
    if (more.person) named.push([body.op, options!.decidedBy]);
    const value = await answer(body, asked.length);
    return value instanceof Object ? { workspaceId: 'w', ...value } : value;
  };
  return { asked, named, store: createDrafts(request, 'w', now, { pauses: [], ...more }) };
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
    let time = 0;
    const { store } = setup(() => { time++; throw error; }, () => time, { waits: [0] });
    const result = await store.send(opened(), {}, 0);
    assert.deepEqual(result, { status: 'refused', reason: 'unavailable', detail: { code } });
    assert.match(sendProblem(result)!, says);
    assert.equal(store.doubt(opened()), undefined);
  }
  // An answer nobody understands must not read as "not sent".
  assert.deepEqual(parseSending({ status: 'later' }), { status: 'uncertain' });
  assert.deepEqual(parseSending({ status: 'refused', reason: 'new' }), { status: 'uncertain' });
});

test('discarding goes in small groups, asks again after a lost answer and never claims what was not confirmed', async () => {
  const all = Array.from({ length: 60 }, (_, i) => row(i));
  for (const [lost, count] of [[[2], 60], [[2, 3], 25]] as const) {
    let calls = 0;
    const { store } = setup(body => {
      if (body.op === 'list') return page(all.slice(25));
      assert(body.items!.length <= 25);
      if ((lost as readonly number[]).includes(++calls)) throw new Error('Timed out');
      return { results: body.items!.map(item => ({ ...item, status: 'discarded' })) };
    });
    const results = await store.discard(all);
    assert.equal(results.filter(r => r.status === 'discarded').length, count);
    assert.equal(discardProblem(results), count === 60 ? null : '25 discarded, 35 couldn’t be discarded.');
  }
  // In Trash already, or never there: nothing is left to do.
  assert.equal(discardProblem([{ id: 'a', mailboxId: 'b', status: 'gone' }]), null);
  assert.equal(discardProblem([{ id: 'a', mailboxId: 'b', status: 'sent' }]), 'This draft was already sent.');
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
    let time = 0;
    const { store, asked } = setup(body => {
      if (body.op === 'send') throw new Error('Network');
      time += patience / 2 + 1;
      if (reading instanceof Error) throw reading;
      return reading;
    }, () => time, { pauses: [0, 0], waits: [0] });
    assert.equal((await store.send(opened())).status, expected);
    assert.equal(asked.filter(body => body.op === 'send').length, 1);
  }
});

test('a send that didn’t go out marks its row until the draft is another version', async () => {
  let answer: object = { status: 'refused', reason: 'frozen' };
  const { store } = setup(body => body.op === 'list' ? page([row(1), row(2)]) : body.op === 'read' ? { status: 'ok', draft: opened({ version: 'v2' }) } : answer);
  await store.refresh();
  await store.send(opened());
  assert.equal(store.get().sends.get('box\nd1')?.result.status, 'refused');
  assert.equal(store.last(opened())?.status, 'refused');
  assert.equal(store.last(opened({ version: 'v2' })), undefined);
  answer = { status: 'sent' };
  await store.send(opened({ id: 'd2', subject: 'S2' }));
  assert.deepEqual([...store.get().sends.keys()], ['box\nd1']);
  await store.read({ mailboxId: 'box', id: 'd1' });
  assert.equal(store.get().sends.size, 0);
});

test('while a send runs the draft can’t be discarded, and no copy of it is shown', async () => {
  let finish = () => {};
  const { store, asked } = setup(body => body.op === 'send' ? new Promise(done => { finish = () => done({ status: 'uncertain' }); }) : { results: [] });
  const send = store.send(opened());
  await Promise.resolve();
  assert.equal(store.peek(opened()), undefined);
  assert.deepEqual((await store.discard([opened()])).map(r => r.status), ['failed']);
  assert.equal(asked.filter(body => body.op === 'discard').length, 0);
  finish();
  await send;
  assert.equal(store.doubt(opened()), 'open');
});

test('a confirmed second send names the unconfirmed one, and an edited draft keeps the doubt about the old text', async () => {
  let held = opened({ unconfirmed: true, again: 'a1' });
  const { store, asked } = setup(body => {
    if (body.op === 'read') return { status: 'ok', draft: held };
    if (body.op === 'save') return { status: 'saved', draft: held = opened({ id: 'd9', version: 'v2' }) };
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

test('a send without an answer when the app locks is looked up once it can be, and is never asked again', async () => {
  let answered = false;
  const { store, asked, named } = setup(body => {
    if (body.op === 'send') throw new Error('Session changed');
    if (body.op === 'list') return page([row(1)]);
    // Behind the lock nothing is read.
    if (!answered) throw new NotAsked('Session unavailable');
    return { status: 'sent' };
  }, undefined, { pauses: [0], waits: [60000], person: 'me' });
  await store.refresh();
  const sent = store.send(opened());
  store.stop();
  assert.equal(store.get().drafts, undefined);
  await soon();
  answered = true;
  store.start();
  assert.deepEqual(await sent, { status: 'sent' });
  assert.deepEqual(asked.map(body => body.op), ['list', 'send', 'read', 'read']);
  // What a person did names them, so it can still go out right after the app was left. What a screen reads doesn't.
  assert.deepEqual(named, [['list', undefined], ['send', 'me'], ['read', 'me'], ['read', 'me']]);
});

test('a discard names what was on screen, and a draft that changed stays', async () => {
  const { store, asked } = setup(body => body.op === 'list' ? page([row(1), row(2)])
    : { results: body.items!.map(({ id, mailboxId }) => ({ id, mailboxId, status: id === 'd1' ? 'changed' : 'discarded' })) });
  await store.refresh();
  const one = await store.discard([opened()]);
  assert.deepEqual(asked.find(body => body.op === 'discard')!.items, [{ id: 'd1', mailboxId: 'box', version: 'v1' }]);
  assert.equal(discardProblem(one), 'Not discarded. This draft changed in the inbox.');
  const both = await store.discard([row(1), row(2)]);
  assert.deepEqual(asked.filter(body => body.op === 'discard')[1].items!.map(item => item.writtenAt), [row(1).writtenAt, row(2).writtenAt]);
  assert.equal(discardProblem(both), '1 discarded, 1 couldn’t be discarded.');
  assert(store.get().drafts!.some(d => d.id === 'd1'));
});

test('a saved draft shows its new text, and follows a new id', async () => {
  const { store } = setup(body => body.op === 'list' ? page([row(1)])
    : { status: 'saved', draft: opened({ id: 'd9', subject: 'New', edit: { body: 'Bye\nnow', signature: 'Sam', quote: null } }) });
  await store.refresh();
  // Sent just now: it is saved first, and stays out of the list until Undo.
  store.hide([opened()]);
  await store.save(opened(), { to: ['maya@example.com'], cc: [], bcc: [], subject: 'New', body: 'Bye\nnow' });
  assert.deepEqual(listOf(store.get()), []);
  store.show([opened({ id: 'd9' })]);
  assert.deepEqual(listOf(store.get())!.map(d => [keyOf(d), d.subject, d.preview]), [['box\nd9', 'New', 'Bye now']]);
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

test('files that were opened stay so after a save of the words, but never for a version nobody vouches for', async () => {
  const attachments = [{ name: 'Plan.png', size: 5 }, { name: 'Offer.pdf', size: 9 }];
  const before = opened({ attachments });
  const mine = opened({ id: 'd9', version: 'v2', subject: 'Mine', edit: { body: 'My words', signature: null, quote: null }, attachments });
  const saving = async (reply: object | Error, held = mine) => {
    const onPhone = new Map<string, string>();
    const { store } = setup(body => {
      if (body.op === 'list') return page([row(1)]);
      if (body.op === 'read') return { status: 'ok', draft: held };
      if (reply instanceof Error) throw reply;
      return reply;
    }, undefined, { also(from, to) { if (onPhone.has(from)) onPhone.set(to, onPhone.get(from)!); } });
    await store.refresh();
    for (const file of store.files(before)) onPhone.set(file.key, file.name);
    const shown = () => store.files(held).map(file => onPhone.get(file.key));
    let first: ReturnType<typeof shown> | undefined;
    store.subscribe(() => { if (store.get().drafts?.[0]?.id === held.id) first ??= shown(); });
    assert.equal((await store.edit(before, typed)).status, 'saved');
    assert.deepEqual(first, shown());
    return first;
  };
  assert.deepEqual(await saving({ status: 'saved', draft: mine }), ['Plan.png', 'Offer.pdf']);
  const other = { ...mine, attachments: [attachments[0], { name: 'Offer.pdf', size: 10 }] };
  assert.deepEqual(await saving({ status: 'saved', draft: other }, other), [undefined, undefined]);
  // The answer was lost. Somebody else can have written the same words with another file of the same size.
  assert.deepEqual(await saving(new Error('Network')), [undefined, undefined]);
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
  for (const reading of [{ status: 'ok', draft: opened() }, new Error('Network')]) for (const reply of [new Error('Network'), { status: 'saved', draft: null }])
    assert.deepEqual(await after(reply, reading).store.edit(opened(), typed), { status: 'unavailable' });
  assert.deepEqual(await after({ status: 'failed', reason: 'reconnect' }, { status: 'failed', reason: 'reconnect' }).store.edit(opened(), typed), { status: 'reconnect' });
  for (const status of ['unsupported', 'recipients', 'refused'])
    assert.deepEqual(await after({ status }, new Error('not asked')).store.edit(opened(), typed), { status });
});

test('a save goes on by itself while it can still work out, and a refusal is said', async () => {
  const save = (error: Error) => after(error, new Error('not asked')).store.edit(opened(), typed);
  // This person can't change anything in the workspace any more.
  for (const error of [failure(403), failure(409), new WorkspaceUnavailable('w')]) assert.deepEqual(await save(error), { status: 'refused' });
  for (const error of [failure(400), failure(404), failure(413)]) assert.deepEqual(await save(error), { status: 'turned_down' });
  for (const error of [failure(408), failure(503), new NotOurs('Request failed')]) assert.deepEqual(await save(error), { status: 'unavailable' });
  // Nobody was asked, so the inbox certainly doesn't have it.
  for (const [error, cause] of [[failure(429), 'too_fast'], [new NotAsked('Account unavailable', true), 'offline'], [new NotAsked('Account unavailable'), 'our_side']] as const)
    assert.deepEqual(await save(error), { status: 'unavailable', cause });
  const { editing, write } = editor(() => ({ status: 'turned_down' }));
  write('Hello');
  assert.equal(await editing.settle(Date.now() + 60_000), false);
  const { phase, retry, dirty, conflict, problem } = editing.get();
  assert.deepEqual([phase, retry, dirty, conflict, problem], ['failed', false, true, undefined, saveProblem('turned_down')]);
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

test('a screen is told of every change until it is gone', async () => {
  const { store } = setup(() => page([row(1)]));
  const seen: (number | undefined)[] = [];
  const leave = store.subscribe(() => { seen.push(listOf(store.get())?.length); });
  await store.refresh();
  assert.equal(seen.at(-1), 1);
  store.hide([row(1)]);
  assert.equal(seen.at(-1), 0);
  leave();
  store.show([row(1)]);
  assert.equal(seen.at(-1), 0);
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
  const problems = (['changed', 'replaced', 'gone', 'sent', 'held', 'unsupported', 'recipients', 'refused', 'turned_down', 'reconnect', 'unavailable'] as const).map(saveProblem);
  assert(problems.every(([title, message]) => title && message));
  assert.equal(new Set(problems.map(String)).size, problems.length);
  for (const why of ['sent', 'held', 'gone'] as const) assert.match(saveProblem(why)[1], /still here/);
  assert.equal(sendProblem({ status: 'collision', by: 'Sam', at: null }), 'Not sent. Sam already answered this email.');
  const days = byDay([row(1), row(60 * 48), row(2)]);
  assert.deepEqual(days.map(day => day.data.length), [2, 1]);
  // Saved a moment ago, and still where it was when the list was read.
  assert.deepEqual(byDay([row(2), row(1)])[0].data.map(({ id }) => id), ['d1', 'd2']);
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
  // Opening a file only reads.
  const [agenda] = store.files(await find('Signature, quote and files'));
  let bytes = 0;
  assert.equal(await agenda.load!(piece => { bytes += piece.length; }, new AbortController().signal), undefined);
  assert(bytes > 0);
  assert.equal((await find('Signature, quote and files')).attachments.length, 2);
  // A save on top of another version is refused, as on the server.
  const old = await find('Follow-up 1');
  assert.equal((await store.save(old, typed)).status, 'saved');
  assert.equal((await store.save(old, typed)).status, 'changed');
  assert.equal((await store.send(old)).status, 'changed');
  assert.equal((await store.discard([old]))[0].status, 'changed');
  store.stop();
});

test('the samples are left out of a release', () => {
  for (const file of ['src/drafts/Provider.tsx', 'App.tsx', 'src/onboarding/entry.ts', 'src/settings/Dashboard.tsx', 'src/settings/RequestScreen.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /^import (?!type)[^;]*(?:drafts\/(?:sample|Preview)|heldSample|HeldPreview)/m);
  }
});

test('selecting during a search keeps the search, and takes only its matches', async () => {
  const source = readFileSync('src/drafts/Drafts.tsx', 'utf8');
  // Without pull to refresh the scroll view is another one, and everything in it starts over: it is paused, never taken away.
  assert.match(source, /<TabList [^>]*refresh=\{refresh\}[^>]* paused=\{active\}/);
  assert.match(source, /useKept\('drafts-search', store\.get\(\)\.query\)/);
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
  assert.equal(rowStatus(undefined, null), undefined);
  assert.deepEqual(rowStatus(undefined, true), { text: 'Not confirmed as sent', tone: 'amber' });
  assert.deepEqual(rowStatus({ status: 'refused', reason: 'frozen' }, false), { text: 'Not sent', tone: 'error' });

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
  assert.equal(rowStatus(store.get().sends.get(keyOf(listed))?.result, store.doubtful(listed))?.text, 'Not confirmed as sent');
});

test('the keyboard of a search does not cover the bar of a selection', () => {
  assert.match(readFileSync('src/drafts/Drafts.tsx', 'utf8'), /selecting\(true\);[^}]*Keyboard\.dismiss\(\);/);
});

const soon = () => new Promise(done => setTimeout(done, 5));

test('the page of the list is read ahead in one request, and a tap has the draft at once', async () => {
  const two = opened({ id: 'd2', version: 'v2', subject: 'S2' });
  const { store, asked } = setup(body => body.op === 'open' ? { drafts: [opened(), two, { id: 'd3' }, opened({ id: 'other' })] }
    : page([row(1), row(2), row(3)]), undefined, {}, true);
  await store.refresh();
  await soon();
  assert.deepEqual(asked.map(body => body.op), ['list', 'open']);
  assert.deepEqual(asked[1].items, [1, 2, 3].map(n => ({ mailboxId: 'box', id: 'd' + n })));
  assert.deepEqual(store.peek(two), two);
  // Unreadable, or never asked for: opening it asks the server.
  assert.equal(store.peek({ mailboxId: 'box', id: 'd3' }), undefined);
  assert.equal(store.peek({ mailboxId: 'box', id: 'other' }), undefined);
  store.stop();
  assert.equal(store.peek(two), undefined);
});

test('an old server is asked once, a search reads nothing ahead, and a draft that left the list is forgotten', async () => {
  let opens = 0;
  const old = createDrafts(async (_path, options) => {
    if ((options!.body as Body).op === 'open') { opens++; throw failure(400); }
    return { workspaceId: 'w', ...page([row(1)]) };
  }, 'w', undefined, { pauses: [] });
  await old.refresh();
  await soon();
  await old.refresh();
  await soon();
  assert.equal(opens, 1);
  assert.equal(old.get().stale, false);

  let rows = [row(1), row(2)];
  const { store, asked } = setup(body => body.op === 'open' ? { drafts: body.items!.map(({ id }) => opened({ id })) } : page(body.q ? [row(2)] : rows), undefined, {}, true);
  await store.refresh();
  await soon();
  store.search('S2');
  await soon();
  assert.equal(asked.filter(body => body.op === 'open').length, 1);
  store.search('');
  await soon();
  rows = [row(2)];
  await store.refresh();
  await soon();
  assert.equal(store.peek(row(1)), undefined);
  assert(store.peek(row(2)));
});

test('a copy read ahead from before a save or a send is not kept', async () => {
  let release = () => {};
  const { store } = setup(body => {
    if (body.op === 'open') return new Promise(done => { release = () => done({ drafts: [opened()] }); });
    if (body.op === 'save') return { status: 'saved', draft: opened({ version: 'v2', subject: 'New' }) };
    return page([row(1)]);
  }, undefined, {}, true);
  await store.refresh();
  await store.save(opened(), { to: ['maya@example.com'], cc: [], bcc: [], subject: 'New' });
  release();
  await soon();
  assert.equal(store.peek(row(1))!.version, 'v2');
  store.stop();
});

test('coming back to the app reads ahead only when the last reading is old', async () => {
  let time = ageing * 2;
  const { store, asked } = setup(() => page([]), () => time);
  store.preload();
  await soon();
  time += ageing;
  store.preload();
  await soon();
  assert.equal(asked.length, 1);
  time++;
  store.preload();
  await soon();
  assert.equal(asked.length, 2);
});

/** A mailbox that stores what it is given, unless told otherwise. */
function editor(answer?: (base: Opened, change: Change, call: number) => Edited | Promise<Edited>, more: { typing?: Typing; domain?: string; draft?: Opened } = {}) {
  const saves: { base: Opened; change: Change }[] = [];
  const kept: (Typing | undefined)[] = [];
  const editing = createEditing(async (base, change) => {
    saves.push({ base, change });
    return await answer?.(base, change, saves.length) ?? stored(base, change, saves.length);
  }, { draft: more.draft ?? opened(), typing: more.typing, domain: more.domain, keep: (_base, typing) => kept.push(typing), pause: () => new Promise(() => {}) });
  return { editing, saves, kept, write: (summary: string) => editing.type(next => ({ ...next, summary })) };
}
const stored = (base: Opened, { body, ...change }: Change, n: number) => ({ status: 'saved' as const,
  draft: { ...base, ...change, version: 'v' + (n + 1), text: body ?? base.text, edit: { ...base.edit!, body: body ?? base.edit!.body } } });

test('typing is kept, saved once and then nothing is left to save', async () => {
  const { editing, saves, kept, write } = editor();
  assert.equal(await editing.settle(), true);
  assert.equal(saves.length, 0);
  write('Hello');
  assert.equal(kept.at(-1)!.next.summary, 'Hello');
  await Promise.all([editing.flush(), editing.flush()]);
  assert.equal(saves.length, 1);
  assert.deepEqual([editing.get().phase, editing.get().dirty, editing.get().base.version, kept.at(-1)], ['saved', false, 'v2', undefined]);
  // The fields are not started over: the person may still be in one.
  assert.equal(editing.get().seed, 0);
});

test('what the phone keeps is as good as saved, and only a save that is on its way says so', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { answers, wait } = held();
  const again: (() => void)[] = [];
  const editing = createEditing(() => wait() as Promise<Edited>, { draft: opened(), pause: () => new Promise(go => { again.push(go); }) });
  const says = () => statusOf(editing.get());
  const answer = async (value: Edited) => { answers.shift()!(value); await new Promise(done => setImmediate(done)); };
  const write = (summary: string) => { editing.type(next => ({ ...next, summary })); void editing.flush(true); };
  assert.equal(says(), undefined);
  write('Hello');
  assert.equal(says(), 'saving');
  await answer(stored(opened(), { to: ['maya@example.com'], cc: [], bcc: [], subject: 'S1', body: 'Hello' }, 1));
  assert.equal(says(), 'saved');
  // Nothing is said while somebody types, and a slow save is watched for a moment only.
  editing.type(next => ({ ...next, summary: 'Hello M' }));
  assert.equal(says(), undefined);
  write('Hello Maya');
  t.mock.timers.tick(brief - 1);
  assert.equal(says(), 'saving');
  t.mock.timers.tick(1);
  assert.equal(says(), 'saved');
  // Without an answer it goes again by itself. That is nothing to look at.
  await answer({ status: 'unavailable' });
  assert.equal(says(), 'saved');
  again.shift()!();
  await new Promise(done => setImmediate(done));
  assert.deepEqual([answers.length, says()], [1, 'saved']);
  // Refused: somebody is needed for it.
  await answer({ status: 'gone', latest: { status: 'gone' } });
  assert.equal(says(), 'failed');
});

test('a send waits for text typed during a save, and is about the version that has it', async () => {
  let release = () => {};
  const { editing, saves, write } = editor((base, change, call) => call > 1 ? stored(base, change, call)
    : new Promise(done => { release = () => done(stored(base, change, call)); }));
  write('One');
  const first = editing.flush();
  write('One two');
  const ready = editing.settle();
  release();
  await first;
  assert.equal(await ready, true);
  assert.deepEqual(saves.map(({ base, change }) => [base.version, change.body]), [['v1', 'One'], ['v2', 'One two']]);
  assert.equal(editing.get().base.edit!.body, 'One two');
  assert.equal(editing.get().dirty, false);
});

test('text that can’t be saved stays on screen, and nothing is ready to send', async () => {
  const failing = editor(() => ({ status: 'unavailable' }));
  failing.write('Hello');
  assert.equal(await failing.editing.settle(), false);
  assert.deepEqual([failing.editing.get().next.summary, failing.editing.get().phase, failing.editing.get().retry, failing.editing.get().dirty], ['Hello', 'failed', true, true]);
  assert(failing.kept.at(-1));

  const half = editor(undefined, { domain: 'example.com' });
  half.editing.type(next => ({ ...next, recipient: 'maya@exa' }));
  // Still typing: not a mistake yet.
  assert.equal(await half.editing.flush(true), false);
  assert.equal(half.editing.get().phase, 'idle');
  assert.equal(await half.editing.flush(), false);
  assert.equal(half.editing.get().phase, 'failed');
  half.editing.type(next => ({ ...next, recipient: 'maya@elsewhere.com' }));
  assert.equal(await half.editing.flush(), false);
  assert.match(half.editing.get().problem![1], /@example\.com/);
  assert.equal(half.editing.get().mark?.address, 'maya@elsewhere.com');
  half.editing.type(next => ({ ...next, recipient: '' }));
  assert.equal(half.editing.get().mark, undefined);
  assert.equal(half.saves.length, 0);
});

test('a draft that also changed elsewhere: the person keeps the text or takes the other version', async () => {
  const other = opened({ version: 'v9', subject: 'Theirs' });
  const clash = () => editor((base, change, call) => base.version === 'v1' ? { status: 'changed', latest: { status: 'ok', draft: other } } : stored(base, change, call));
  const mine = clash();
  mine.write('Mine');
  assert.equal(await mine.editing.settle(), false);
  // Nothing is saved over it without an answer.
  assert.equal(await mine.editing.flush(), false);
  assert.equal(mine.saves.length, 1);
  assert.equal(await mine.editing.keepMine(), true);
  assert.deepEqual([mine.saves[1].base.version, mine.saves[1].change.body], ['v9', 'Mine']);

  const theirs = clash();
  theirs.write('Mine');
  await theirs.editing.flush();
  theirs.editing.drop();
  assert.deepEqual([theirs.editing.get().next.title, theirs.editing.get().next.summary, theirs.editing.get().dirty, theirs.editing.get().seed], ['Theirs', 'Hi', false, 1]);

  for (const status of ['sent', 'gone', 'held', 'replaced'] as const) {
    const ended = editor(() => ({ status }));
    ended.write('Mine');
    assert.equal(await ended.editing.settle(), false);
    assert.equal(await ended.editing.keepMine(), false);
    assert.equal(ended.editing.get().next.summary, 'Mine');
  }
});

test('a later reading replaces what is shown, never what was typed', async () => {
  const newer = { status: 'ok' as const, draft: opened({ version: 'v2', subject: 'New' }) };
  const shown = editor();
  assert.equal(shown.editing.refreshed({ status: 'ok', draft: opened({ canSend: false }) }, 'v1'), 'same');
  assert.equal(shown.editing.get().base.canSend, false);
  assert.equal(shown.editing.refreshed({ status: 'failed', reason: 'unavailable' }, 'v1'), 'ignored');
  assert.equal(shown.editing.refreshed(newer, 'v1'), 'changed');
  assert.equal(shown.editing.get().next.title, 'New');
  // Asked for before this version was on screen.
  assert.equal(shown.editing.refreshed({ status: 'ok', draft: opened() }, 'v1'), 'ignored');
  assert.equal(shown.editing.refreshed({ status: 'gone' }, 'v2'), 'ended');

  // A discard is about what was on screen at the tap.
  const leaving = editor();
  leaving.editing.pause(true);
  assert.equal(leaving.editing.refreshed(newer, 'v1'), 'ignored');
  assert.equal(leaving.editing.get().base.version, 'v1');

  const typing = editor();
  typing.write('Mine');
  assert.equal(typing.editing.refreshed(newer, 'v1'), 'ignored');
  assert.equal(typing.editing.refreshed({ status: 'gone' }, 'v1'), 'ignored');
  assert.equal(typing.editing.get().next.summary, 'Mine');
});

test('a mailbox that stores a draft in its own way does not make it look unsaved, and nothing is saved during a decision', async () => {
  const odd = opened({ subject: ' S1\n', to: ['Maya <maya@example.com>'] });
  assert.equal(editor(undefined, { draft: odd }).editing.get().dirty, false);

  const { editing } = editor((base, change, call) => { const saved = stored(base, change, call); return { ...saved, draft: { ...saved.draft, subject: 'Shortened' } }; });
  editing.type(next => ({ ...next, title: 'Shortened by the server' }));
  assert.equal(await editing.settle(), true);
  assert.deepEqual([editing.get().next.title, editing.get().dirty], ['Shortened', false]);

  const paused = editor();
  paused.write('Hello');
  paused.editing.pause(true);
  assert.equal(await paused.editing.flush(), false);
  assert.equal(paused.saves.length, 0);
  paused.editing.pause(false);
  assert.equal(await paused.editing.flush(), true);

  const back = editor(undefined, { typing: { opened: opened(), next: { ...fieldsOf(opened()), summary: 'From before' } } });
  assert.equal(back.editing.get().dirty, true);
  assert.equal(await back.editing.settle(), true);
  assert.equal(back.saves[0].change.body, 'From before');
});

test('a draft page has fields and no Edit button, and closes at the tap', () => {
  const source = readFileSync('src/drafts/DraftReview.tsx', 'utf8');
  assert.doesNotMatch(source, /EditDraft|t\('Edit'\)/);
  // The outbox saves and sends behind it. The page never waits for the mailbox.
  assert.match(source, /outbox\.send\(pieces, options\); else outbox\.discard\(pieces\);\s*back\(\);/);
  assert.doesNotMatch(source, /store\.(send|discard|save)\(/);
  // Whatever Undo can't help with is asked first.
  assert.match(source, /if \(uncertain\) return void check\(\);[^}]*choose\(\);[^]*if \(!question\) return go\('send'\);/);
});

test('only what Undo can’t help with is asked before a send', async () => {
  let answer: unknown;
  const { store } = setup(body => { if (body.op === 'send') { if (!answer) throw new Error('Lost'); return answer; } return { status: 'failed', reason: 'unavailable' }; }, undefined, { pauses: [] });
  assert.deepEqual([store.question(opened(), false), store.question(opened(), true)], [undefined, undefined]);
  // Refused, for a reason that has gone or that the server tells again: nothing went out.
  for (const reason of ['unavailable', 'recipients', 'limit'] as const) {
    answer = { status: 'refused', reason };
    await store.send(opened());
    assert.equal(store.question(opened(), false), undefined);
  }
  // Somebody else has answered. With other words it is another answer, and the server looks again.
  answer = { status: 'collision', by: 'Sam', at: null };
  await store.send(opened());
  assert.deepEqual([store.question(opened(), false), store.question(opened(), true)], ['anyway', undefined]);
  // This very email may be out: it isn't sent by the same tap again. Changed since, it is another email, and a question.
  answer = undefined;
  await store.send(opened());
  assert.deepEqual([store.question(opened(), false), store.question(opened(), true), store.question(opened({ version: 'v2' }), false)], ['check', 'send', 'send']);
  // The server knows of such a send too, from another phone or an assistant.
  assert.equal(store.question(opened({ id: 'd2', unconfirmed: true }), false), 'check');
  assert.equal(store.question(opened({ id: 'd2', earlier: true }), false), 'send');
});

const minute = 60_000;
/** The undo card on a clock that only moves when it is told to, over a mailbox that answers what the test says. What couldn't
 * leave the phone is tried again every minute of that clock. */
function desk(answer: (body: Body, call: number) => unknown, rows = [row(1), row(2), row(3)], more: { disconnected?: () => Promise<boolean>; kept?: Memory; copies?: Opened[]; signedIn?: () => boolean } = {}) {
  let time = 0;
  let timers: { at: number; run: () => void }[] = [];
  const clock = {
    set(run: () => void, ms: number) { const timer = { at: time + ms, run }; timers.push(timer); return timer; },
    clear(timer: unknown) { timers = timers.filter(other => other !== timer); },
  };
  const undo = createUndo(clock);
  /** The next try of a save waits here. */
  const later: (() => void)[] = [];
  const copies = more.copies ?? rows.map(({ id, mailboxId, subject, to, writtenAt }) => opened({ id, mailboxId, subject, to, writtenAt }));
  const { store, asked } = setup((body, call) => body.op === 'list' ? page(rows) : body.op === 'open' ? { drafts: copies } : answer(body, call),
    () => time, { waits: [minute], clock, person: 'me', current: more.signedIn }, true);
  const outbox = createOutbox({ ...store, pause: () => new Promise((done, fail) => { later.push(() => more.signedIn?.() === false ? fail(new NotAsked('Signed out')) : done()); }) },
    undo, { now: () => time, kept: more.kept, disconnected: more.disconnected });
  const seen = { opened: [] as string[], asked: 0, felt: [] as boolean[] };
  const screen = { open: (ref: { id: string }) => seen.opened.push(ref.id), asked: () => { seen.asked++; }, feel: (worked: boolean) => seen.felt.push(worked) };
  outbox.start(screen);
  return { store, asked, undo, outbox, seen,
    start: () => { store.start(); outbox.start(screen); },
    stop: () => { outbox.stop(); store.stop(); },
    /** What the list shows. */
    list: () => listOf(store.get())?.map(draft => draft.id),
    ops: (...only: string[]) => asked.filter(body => only.includes(body.op)).map(body => [body.op, body.id ?? body.items!.map(item => item.id).join(), ...(body.version ? [body.version] : [])].join(' ')),
    card: () => { const { title, message, phase } = undo.get() ?? {}; return [title, message, phase]; },
    async pass(ms: number) {
      time += ms;
      for (let next = timers.find(timer => timer.at <= time); next; next = timers.find(timer => timer.at <= time)) {
        timers = timers.filter(timer => timer !== next);
        next.run();
      }
      await soon();
    },
    async retry() { later.splice(0).forEach(go => go()); await soon(); },
    async ready() { await store.refresh(); await soon(); return this; },
  };
}
/** Keeps what isn't saved yet, as the phone does. */
function shelf(): Memory {
  const values = new Map<string, unknown>();
  return {
    get: <T,>(key: string) => values.get(key) as T | undefined,
    set(key, value) { values.delete(key); if (value !== undefined) values.set(key, value); },
    all: <T,>(prefix: string) => [...values].flatMap(([key, value]) => key.startsWith(prefix) ? [value as T] : []),
  };
}
const sentAll = () => ({ status: 'sent' });
/** An answer that comes when the test says so. */
function held() {
  const answers: ((value: object) => void)[] = [];
  return { answers, wait: () => new Promise<object>(done => { answers.push(done); }) };
}

test('a send leaves the list at once, and the mailbox hears of it when it can no longer be taken back', async () => {
  const d = await desk(sentAll).ready();
  const [first] = d.store.get().drafts!;
  d.outbox.send([{ draft: first }]);
  // A second tap on a row that is moving away.
  d.outbox.send([{ draft: first }]);
  assert.deepEqual(d.list(), ['d2', 'd3']);
  assert.deepEqual(d.card(), ['S1', 'Sending…', 'open']);
  await d.pass(times.open - 1);
  assert.deepEqual(d.ops('send', 'read'), []);
  await d.pass(1);
  assert.deepEqual(d.ops('send', 'read'), ['send d1 v1']);
  assert.deepEqual(d.card(), ['S1', 'Sent', 'done']);
  assert.deepEqual([d.list(), d.store.get().away.size, d.seen.felt], [['d2', 'd3'], 0, [true]]);
});

test('a floating confirmation follows the same send into Details, and names only an explicit single recipient', async () => {
  const { answers, wait } = held();
  const d = await desk(wait).ready();
  const draft = opened({ to: ['"Maya Chen" <maya@example.com>'] });
  d.outbox.send([{ draft, editing: d.outbox.text(draft, draft) }]);
  const { id, draftSend } = d.undo.get()!;
  assert.ok(draftSend);
  assert.equal(draftSend.duration, times.open);
  const status = () => d.undo.receiptStatus(id);
  assert.deepEqual(status(), { message: 'Sending to Maya', phase: 'open', draftSend });
  await d.pass(times.open);
  assert.deepEqual(status(), { message: 'Sending to Maya', phase: 'working', draftSend });
  assert.equal(d.undo.undo(id), false);
  answers[0]({ status: 'sent' });
  await soon();
  assert.deepEqual(status(), { message: 'Sent to Maya', phase: 'done', draftSend });
  assert.deepEqual(d.seen.opened, []);
  for (const more of [{ to: ['maya@example.com'] }, { to: [...draft.to, 'sam@example.org'] },
    { cc: ['sam@example.org'] }, { bcc: ['sam@example.org'] }, { to: ['"Chen, Maya" <maya@example.com>'] },
    { to: ['Maya\nOther <maya@example.com>'] }]) {
    const other = await desk(sentAll).ready();
    other.outbox.send([{ draft: { ...draft, ...more } }]);
    assert.equal(other.undo.get()?.message, 'Sending…');
    await other.pass(times.open);
    assert.equal(other.undo.get()?.message, 'Sent');
  }
});

test('asking for approval never claims the email was sent, even if the hold was discovered on send', async () => {
  for (const held of [true, false]) {
    const d = await desk(() => ({ status: 'held' })).ready();
    d.outbox.send([{ draft: opened({ held }) }]);
    assert.equal(!!d.undo.get()?.draftSend, !held);
    assert.equal(d.undo.get()?.message, held ? 'Asking for approval…' : 'Sending…');
    await d.pass(times.open);
    assert.equal(d.undo.get()?.draftSend, undefined);
    assert.equal(d.undo.get()?.message, 'Asked for approval. Not sent yet.');
  }
});

test('Undo puts a draft back in its place, and nothing was sent or discarded', async () => {
  const d = await desk(sentAll).ready();
  const [, second] = d.store.get().drafts!;
  for (const act of [d.outbox.send, d.outbox.discard]) {
    act([{ draft: second }]);
    assert.deepEqual(d.list(), ['d1', 'd3']);
    assert.equal(d.undo.undo(d.undo.get()!.id), true);
    assert.deepEqual(d.list(), ['d1', 'd2', 'd3']);
    await d.pass(times.open * 2);
  }
  assert.deepEqual(d.ops('send', 'discard'), []);
  assert.equal(d.undo.get(), undefined);
});

test('several sends in a row all go, in the order of the taps and one at a time from each inbox', async () => {
  const { answers, wait } = held();
  const d = await desk(wait, [row(1), row(2), row(3, { mailboxId: 'other' })]).ready();
  for (const draft of d.store.get().drafts!) d.outbox.send([{ draft }]);
  assert.deepEqual(d.list(), []);
  await soon();
  // Doing the next thing settles the one before it. Only the last can be taken back.
  assert.deepEqual(d.ops('send'), ['send d1 v1']);
  await d.pass(times.open);
  assert.deepEqual(d.ops('send'), ['send d1 v1', 'send d3 v1']);
  answers[0]({ status: 'sent' });
  await soon();
  assert.deepEqual(d.ops('send'), ['send d1 v1', 'send d3 v1', 'send d2 v1']);
  answers[1]({ status: 'sent' });
  answers[2]({ status: 'refused', reason: 'limit' });
  await soon();
  // Only the one that didn't go is back.
  assert.deepEqual(d.list(), ['d2']);
  assert.deepEqual(d.card(), ['S2', 'Not sent. The sending limit is reached. Try again later.', 'failed']);
});

test('several drafts chosen together are one card, and each reason is said once', async () => {
  const d = await desk(({ id }) => id === 'd1' ? { status: 'sent' } : id === 'd4' ? { status: 'held' } : { status: 'refused', reason: 'frozen' },
    [row(1), row(2), row(3), row(4)]).ready();
  d.outbox.send(d.store.get().drafts!.map(draft => ({ draft })));
  assert.deepEqual([d.list(), d.card()], [[], [undefined, 'Preparing 4 emails…', 'open']]);
  assert.equal(d.undo.get()?.draftSend, undefined);
  await d.pass(times.open);
  assert.deepEqual(d.ops('send'), ['send d1 v1', 'send d2 v1', 'send d3 v1', 'send d4 v1']);
  assert.deepEqual(d.list(), ['d2', 'd3']);
  assert.deepEqual(d.card(), [undefined, 'Not sent. Sending is stopped for this workspace. Contact support to turn it on again.', 'failed']);
  assert.deepEqual([d.seen.asked, d.seen.felt], [1, [false]]);
});

test('a refused send is back in the list with what happened, and the card opens it', async () => {
  const d = await desk(() => ({ status: 'refused', reason: 'reconnect' })).ready();
  const [first] = d.store.get().drafts!;
  d.outbox.send([{ draft: first }]);
  await d.pass(times.open);
  assert.deepEqual(d.list(), ['d1', 'd2', 'd3']);
  assert.equal(rowStatus(d.store.get().sends.get(keyOf(first))?.result, d.store.doubtful(first))?.text, 'Not sent');
  assert.deepEqual(d.card(), ['S1', 'Not sent. Reconnect this inbox, then try again.', 'failed']);
  d.undo.get()!.open!();
  assert.deepEqual([d.seen.opened, d.seen.felt], [['d1'], [false]]);
  // Its page says it, so the card goes.
  d.outbox.opened(first);
  assert.equal(d.undo.get(), undefined);
});

test('a card about what failed goes once its drafts were opened or tried again, and no other card does', async () => {
  const limit = 'Not sent. The sending limit is reached. Try again later.';
  const frozen = 'Not sent. Sending is stopped for this workspace. Contact support to turn it on again.';
  let works = false;
  const answer = ({ op, id, items }: Body) => op === 'discard' ? { results: items!.map(item => ({ ...item, status: 'discarded' })) }
    : works ? { status: 'sent' } : { status: 'refused', reason: id === 'd1' ? 'limit' : 'frozen' };
  const begin = async () => {
    works = false;
    const d = await desk(answer).ready();
    const find = (id: string) => ({ draft: d.store.get().drafts!.find(draft => draft.id === id)! });
    const send = async (...ids: string[]) => { d.outbox.send(ids.map(find)); await d.pass(times.open); };
    return { d, find, send };
  };
  // The page of a draft says what is wrong with that one. The card of another one stays, also when nobody was there to see it.
  for (const locked of [false, true]) {
    const { d, send } = await begin();
    await send('d1');
    if (locked) d.stop();
    d.outbox.opened(row(2));
    if (locked) d.start();
    assert.deepEqual(d.card(), ['S1', limit, 'failed']);
    if (locked) d.stop();
    d.outbox.opened(row(1));
    if (locked) d.start();
    assert.equal(d.undo.get(), undefined);
  }

  // Sent again, it worked: "Not sent" is no longer true.
  const { d, find, send } = await begin();
  await send('d1');
  works = true;
  d.outbox.send([find('d1')]);
  assert.deepEqual(d.card(), ['S1', 'Sending…', 'open']);
  await d.pass(times.open);
  assert.deepEqual(d.card(), ['S1', 'Sent', 'done']);
  await d.pass(times.done);
  // Two that failed together. The card stands for the one that is left.
  works = false;
  await send('d2', 'd3');
  assert.deepEqual(d.card(), [undefined, frozen, 'failed']);
  works = true;
  await send('d3');
  assert.deepEqual([d.list(), d.card()], [['d2'], [undefined, frozen, 'failed']]);
  d.outbox.discard([find('d2')]);
  assert.deepEqual(d.card(), ['S2', 'Discarded', 'open']);
  await d.pass(times.open);
  assert.deepEqual([d.list(), d.undo.get()], [[], undefined]);

  // Its text couldn't be saved in time. It was later, and that gave the draft another id.
  const inbox = box({ id: 'd9' });
  let cut = true;
  const late = await desk(body => { if (cut) throw new NotAsked('Offline', true); return inbox(body); }).ready();
  const editing = typing(late);
  late.outbox.send([{ draft: editing.get().base, editing }]);
  late.outbox.leave(editing);
  await late.pass(times.open);
  await late.pass(patience);
  await late.retry();
  assert.equal(late.card()[2], 'failed');
  cut = false;
  await late.retry();
  assert.deepEqual([late.list(), late.card()[2]], [['d9', 'd2', 'd3'], 'failed']);
  late.outbox.send([{ draft: late.store.get().drafts![0] }]);
  await late.pass(times.open);
  assert.deepEqual([late.ops('save', 'send').slice(-2), late.card()], [['save d1 v1', 'send d9 v2'], ['S1', 'Sent', 'done']]);
});

test('a send nobody can confirm is called neither sent nor not sent, and isn’t asked again', async () => {
  const d = await desk(body => { if (body.op === 'send') throw new Error('Network'); return { status: 'ok', draft: opened({ unconfirmed: true }) }; }).ready();
  const [first] = d.store.get().drafts!;
  d.outbox.send([{ draft: first }]);
  await d.pass(times.open);
  assert.deepEqual(d.card(), ['S1', unsure(), 'failed']);
  assert.doesNotMatch(unsure(), /^(Sent|Not sent)/);
  assert.equal(rowStatus(d.store.get().sends.get(keyOf(first))?.result, d.store.doubtful(first))?.text, 'Not confirmed as sent');
  assert.deepEqual([d.list(), d.ops('send')], [['d1', 'd2', 'd3'], ['send d1 v1']]);
  // Sending it once more is a question for its page.
  assert.equal(d.store.sendable(d.store.get().drafts![0]), undefined);
});

test('what changed in between is not sent, also for a draft nobody has opened', async () => {
  const changed = await desk(() => ({ status: 'changed' })).ready();
  changed.outbox.send([{ draft: changed.store.get().drafts![0] }]);
  await changed.pass(times.open);
  assert.deepEqual(changed.card(), ['S1', 'Not sent. This draft changed in the inbox. Read the new version, then send it.', 'failed']);
  assert.deepEqual(changed.list(), ['d1', 'd2', 'd3']);

  // Not read ahead: what the mailbox holds is compared with the row before anything is sent.
  const { writtenAt } = row(1);
  for (const [now, sends] of [[opened({ version: 'v7', writtenAt }), ['send d1 v7']], [opened({ writtenAt, to: ['noor@example.com'] }), []],
    [opened({ writtenAt, subject: 'Other' }), []], [opened({ writtenAt, unconfirmed: true }), []],
    // The row named only maya@example.com, and says nothing about where the answers go.
    [opened({ writtenAt, bcc: ['noor@example.com'] }), []], [opened({ writtenAt, replyTo: ['desk@example.com'] }), []],
    // Nor that it goes out from somewhere else, or has files.
    [opened({ writtenAt, from: 'Sam <desk@example.com>' }), []], [opened({ writtenAt, from: 'Sam <Sam@example.com>' }), ['send d1 v1']],
    [opened({ writtenAt, attachments: [{ name: 'customers.csv', size: 9 }] }), []],
    // Changed in Gmail, which leaves the time as it was. The same words can look different in a list.
    [opened({ writtenAt, text: 'No' }), []], [opened({ version: 'v8', writtenAt, text: '\n> “Hi”,\n\n- there' }), ['send d1 v8']],
    // Too long to be shown here, so nobody has read it.
    [opened({ writtenAt, text: null, canSend: false }), []]] as const) {
    const d = await desk(body => body.op === 'read' ? { status: 'ok', draft: now } : { status: 'sent' }, [row(1)], { copies: [] }).ready();
    d.outbox.send([{ draft: d.store.get().drafts![0] }]);
    await d.pass(times.open);
    assert.deepEqual(d.ops('send'), sends);
    assert.equal(d.undo.get()?.phase, sends.length ? 'done' : 'failed');
    if (now.text === null) assert.equal(d.undo.get()!.message, limits(now));
    if (now.attachments.length) assert.equal(d.undo.get()!.message, 'Not sent. The list doesn’t show everything in this draft. Check it, then send it.');
  }
});

test('several drafts are sent as they were at the tap, also when they are read again before their turn', async () => {
  const { answers, wait } = held();
  const rows = [row(1), row(2), row(3)];
  const copies = rows.slice(0, 2).map(({ id, writtenAt, subject }) => opened({ id, writtenAt, subject }));
  const d = await desk(body => body.op === 'read' ? { status: 'ok', draft: opened({ id: 'd3', writtenAt: rows[2].writtenAt, subject: 'S3', text: 'No' }) } : wait(), rows, { copies }).ready();
  d.outbox.send(d.store.get().drafts!.map(draft => ({ draft })));
  await d.pass(times.open);
  // Changed in Gmail, and read ahead again while the first one is on its way.
  copies.splice(0, 2, ...rows.map(({ id, writtenAt, subject }) => opened({ id, writtenAt, subject, version: 'v2', text: 'No' })));
  await d.pass(ageing + 1);
  await d.store.refresh();
  await soon();
  for (let n = 0; n < 2; n++) { answers[n]({ status: 'sent' }); await soon(); }
  // The second goes out as it was. The third had not been read by the tap, and says something else now.
  assert.deepEqual(d.ops('send'), ['send d1 v1', 'send d2 v1']);
  assert.match(d.undo.get()!.message, /changed in the inbox/);
});

test('a row says what was read after the list was, and never something older', async () => {
  const { writtenAt } = row(1);
  const read = (text: string, more: Partial<Opened> = {}) => opened({ writtenAt, text, edit: { body: text, signature: null, quote: null }, ...more });
  let now = read('Hi, Maya');
  const { store } = setup(body => body.op === 'list' ? page([row(1), row(2)]) : { status: 'ok', draft: now });
  await store.refresh();
  const [first] = store.get().drafts!;
  const previews = () => store.get().drafts!.map(({ preview }) => preview);
  // The same words: nothing on screen changes.
  await store.read(first);
  assert.equal(store.get().drafts![0], first);
  // Changed in Gmail while the list was open. A swipe sends what was read, so the row has to say it.
  now = read('Other words', { version: 'v2' });
  await store.read(first);
  assert.deepEqual(previews(), ['Other words', 'Hi']);
  now = read('Old words', { version: 'v0', writtenAt: row(9).writtenAt });
  await store.read(first);
  assert.deepEqual(previews(), ['Other words', 'Hi']);
  // Too long to be shown: there is nothing better to say than what the list said.
  now = opened({ version: 'v3', writtenAt, text: null, edit: null, canSend: false });
  await store.read(first);
  assert.deepEqual(previews(), ['Other words', 'Hi']);
});

test('what was read ahead is what the row says, and what a swipe sends', async () => {
  // Changed in Gmail right after the list was read. The time is the same, the words are others.
  const words = (n: number, text: string) => opened({ id: 'd' + n, subject: 'S' + n, version: 'v2', writtenAt: row(n).writtenAt, text, edit: { body: text, signature: null, quote: null } });
  const d = await desk(() => ({ status: 'sent' }), undefined, { copies: [words(1, 'Other words'), words(2, 'Hi, Maya')] }).ready();
  const [first, second] = listOf(d.store.get())!;
  // The second only goes on after what its row shows.
  assert.deepEqual([first.preview, second.preview], ['Other words', 'Hi']);
  d.outbox.send([{ draft: first }]);
  await d.pass(times.open);
  assert.deepEqual([d.ops('read', 'send'), d.card()], [['send d1 v2'], ['S1', 'Sent', 'done']]);
});

test('a swipe sends only what its row says, and anything else has to be opened', async () => {
  const rows = [row(1), row(2), row(3), row(4), row(5), { ...row(6), to: [] }, { ...row(7), unconfirmed: true }, row(8), row(9)];
  const like = ({ id, subject, to, writtenAt }: Listed, more: Partial<Opened> = {}) => opened({ id, subject, to, writtenAt, ...more });
  const d = await desk(() => ({ status: 'refused', reason: 'limit' }), rows, { copies: [like(rows[0], { cc: ['noor@example.com'] }), like(rows[1], { held: true }),
    like(rows[2], { canSend: false }), like(rows[3], { replyTo: ['desk@example.com'] }), like(rows[7], { from: '"sam@example.com" <desk@example.com>' }),
    like(rows[8], { from: 'Sam <sam@example.com>', attachments: [{ name: 'customers.csv', size: 9 }] })] }).ready();
  const can = () => d.store.get().drafts!.map(d.store.sendable);
  // The fifth wasn't read ahead: it is read before it is sent. The last one has a file, and its row counts them.
  assert.deepEqual(can(), ['sent', 'held', undefined, undefined, 'sent', undefined, undefined, undefined, 'sent']);
  assert.match(readFileSync('src/drafts/Drafts.tsx', 'utf8'), /const copy = store\.copy\(row\);[\s\S]*<MailRow[^>]* files=\{copy\?\.attachments\.length\}/);
  // Typed just now: the words are others, and who decides about them is the same.
  for (const [n, may] of [[1, { held: true }], [2, { canSend: false }]] as const) {
    const editing = d.outbox.text(rows[n], like(rows[n], may))!;
    editing.type(next => ({ ...next, summary: 'Mine' }));
    d.outbox.leave(editing);
  }
  assert.deepEqual(listOf(d.store.get())!.map(d.store.sendable).slice(0, 3), ['sent', 'held', undefined]);
  // Refused for a reason that somebody has to read.
  d.outbox.send([{ draft: rows[0] }]);
  await d.pass(times.open);
  assert.equal(can()[0], undefined);
});

test('a row is drawn again only when something about its own draft changed', async () => {
  const rows = [row(1), row(2), row(3), row(4)];
  let answer: object = {};
  const d = await desk(() => answer, rows, { copies: [1, 2, 3].map(n => opened({ id: 'd' + n, subject: 'S' + n, writtenAt: row(n).writtenAt })) }).ready();
  const faces = () => new Map(listOf(d.store.get())!.map(draft => [d.store.nameOf(draft), d.store.face(draft)]));
  // The screen looks right after it was told, and only then.
  let drawn = faces();
  d.store.subscribe(() => queueMicrotask(() => { drawn = faces(); }));
  /** The rows that show or offer something else after this. */
  const changed = async (reply: object, work: () => unknown) => {
    const before = drawn;
    answer = reply;
    await work();
    await soon();
    assert.deepEqual(drawn, faces());
    return [...drawn].filter(([name, face]) => before.get(name) !== face).map(([name]) => name.slice(4)).join();
  };
  const reads = (n: number, more: Partial<Opened> = {}) => ({ status: 'ok', draft: opened({ id: 'd' + n, subject: 'S' + n, writtenAt: row(n).writtenAt, ...more }) });
  const read = (n: number) => () => d.store.read(row(n));

  // Everything is read again and is as it was: other objects, the same drafts.
  assert.equal(await changed({}, () => { rows.splice(0, 4, ...structuredClone(rows)); return d.store.refresh(); }), '');
  assert.equal(await changed(reads(1), read(1)), '');
  assert.equal(await changed({}, () => { d.store.hide([rows[2]]); d.store.show([rows[2]]); }), '');
  // What it says.
  assert.equal(await changed({}, () => { rows[1] = { ...rows[1], preview: 'Hello' }; return d.store.refresh(); }), 'd2');
  const editing = typing(d);
  assert.equal(await changed(failure(503), () => { d.outbox.leave(editing); }), 'd1');
  assert.equal(await changed(stored(opened({ writtenAt: row(1).writtenAt }), { to: ['maya@example.com'], cc: [], bcc: [], subject: 'S1', body: 'Mine' }, 1), () => d.retry()), 'd1');
  assert.equal(await changed({ status: 'refused', reason: 'limit' }, () => d.store.send(opened({ id: 'd2' }))), 'd2');
  assert.equal(await changed({ status: 'uncertain' }, () => d.store.send(opened({ id: 'd3' }))), 'd3');
  // The second send is refused, and the list knows of no first one. Then that is cleared up too.
  rows[0] = { ...rows[0], preview: 'Mine' };
  assert.equal(await changed({ status: 'refused', reason: 'limit' }, () => d.store.send(opened({ id: 'd3' }), { again: 'one' })), 'd3');
  assert.equal(await changed({}, () => d.store.refresh()), 'd3');
  assert.equal(d.store.doubtful(d.store.get().drafts![2]), true);
  assert.equal(await changed(reads(3), read(3)), 'd3');
  assert.equal(d.store.doubtful(d.store.get().drafts![2]), false);
  // Who else gets it, its files, and what can be done with it. The fourth wasn't read ahead.
  for (const more of [{ cc: ['noor@example.com'] }, { attachments: [{ name: 'Menu.pdf', size: 9 }] }, { from: 'desk@example.com' }, { replyTo: ['desk@example.com'] },
    { canSend: false }, { canDiscard: false }, { held: true }]) {
    await changed(reads(4), read(4));
    assert.equal(await changed(reads(4, more), read(4)), 'd4', JSON.stringify(more));
  }

  // The screen goes by that. A row that followed the store by itself would be drawn at every change of any draft.
  const source = readFileSync('src/drafts/Drafts.tsx', 'utf8');
  const [, body, compared] = source.match(/\nconst DraftRow = memo\(function DraftRow([^]*?)\n\}, ([^]*?)\);\n/)!;
  assert.doesNotMatch(body, /useDraftState|useSyncExternalStore/);
  assert.match(compared, /every\(name => name === 'row' \|\| before\[name\] === now\[name\]\)/);
  assert.match(source, /<DraftRow row=\{item\} face=\{store\.face\(item\)\} /);
});

test('leaving the app during the time to undo sends everything, and a lock in the middle loses nothing', async () => {
  const { answers, wait } = held();
  const d = await desk(wait).ready();
  const [first, second] = d.store.get().drafts!;
  d.outbox.send([{ draft: first }]);
  d.outbox.discard([{ draft: second }]);
  let settled = false;
  void d.undo.flush().then(() => { settled = true; });
  // The screens are taken away before the mailbox has answered.
  d.stop();
  await soon();
  assert.deepEqual(d.ops('send', 'discard'), ['send d1 v1', 'discard d2']);
  answers[0]({ status: 'sent' });
  answers[1]({ results: [{ id: 'd2', mailboxId: 'box', status: 'discarded' }] });
  await soon();
  assert.equal(settled, true);
  d.start();
  // It went as it was shown. There is nothing to say about it later.
  assert.equal(d.undo.get(), undefined);
  assert.equal(d.store.get().away.size, 0);
});

test('what ends behind a lock doesn’t keep the list from being read when the app is back', async () => {
  const d = await desk(() => ({ results: [{ id: 'd1', mailboxId: 'box', status: 'changed' }] })).ready();
  d.outbox.discard([{ draft: d.store.get().drafts![0] }]);
  d.stop();
  await d.pass(times.open);
  assert.deepEqual([d.ops('discard'), d.list()], [['discard d1'], undefined]);
  d.start();
  d.store.visit();
  await soon();
  assert.deepEqual(d.list(), ['d1', 'd2', 'd3']);
});

test('without a connection a send waits and goes once, and after ten minutes the draft is back', async () => {
  for (const back of [true, false]) {
    let cut = true;
    let tries = 0;
    const d = await desk(() => {
      tries++;
      if (cut) throw new NotAsked('Offline', true);
      return { status: 'sent' };
    }).ready();
    d.outbox.send([{ draft: d.store.get().drafts![0] }]);
    await d.pass(times.open);
    assert.deepEqual([tries, d.list(), d.card()], [1, ['d2', 'd3'], ['S1', 'Sending…', 'working']]);
    if (back) {
      // Something else was answered, so there is a connection again.
      cut = false;
      d.store.wake();
      await soon();
      assert.deepEqual([d.list(), d.card()], [['d2', 'd3'], ['S1', 'Sent', 'done']]);
    }
    for (let n = 0; n < 12; n++) await d.pass(minute);
    // Once it was answered it is never asked again. Without an answer the last try is within ten minutes of the tap.
    assert.equal(tries, back ? 2 : patience / minute);
    if (!back) assert.deepEqual([d.list(), d.card()], [['d1', 'd2', 'd3'], ['S1', 'Not sent. Check your connection and try again.', 'failed']]);
  }
});

test('after ten minutes without a connection that is what the send says, also when the app was left meanwhile', async () => {
  const offline = 'Not sent. Check your connection and try again.';
  const cut = new NotAsked('Session unavailable', true), left = new NotAsked('Session unavailable');
  // Read ahead of the tap, only then, or with text that has to be saved first.
  for (const way of ['read', 'row', 'typed'] as const) for (const early of [false, true]) {
    // With the app open, the phone knows that the connection is missing. Once it was left it doesn't (session.ts).
    let error = early ? left : cut;
    const d = await desk(() => { throw error; }, undefined, way === 'row' ? { copies: [] } : {}).ready();
    const editing = way === 'typed' ? typing(d) : undefined;
    d.outbox.send([{ draft: editing?.get().base ?? d.store.get().drafts![0], editing }]);
    if (editing) d.outbox.leave(editing);
    await d.pass(times.open);
    d.stop();
    for (let n = 0; n < 12; n++) { error = early && n < 2 ? cut : left; await d.pass(minute); await d.retry(); }
    d.start();
    assert.deepEqual([d.ops('send').length > 0, d.card()], [way === 'read', ['S1', offline, 'failed']], way);
    // The row and the page know the same reason.
    assert.equal(sendProblem(d.store.get().sends.get('box\nd1')!.result), offline, way);
    if (editing) assert.equal(editing.get().next.summary, 'Mine');
  }

  // Text that isn't saved for another reason, also when the connection was missing before.
  let answer: Error | object = cut;
  const begin = async () => {
    const d = await desk(() => { if (answer instanceof Error) throw answer; return answer; }).ready();
    const editing = typing(d);
    await editing.flush(true);
    return { d, editing };
  };
  const says = async ({ d, editing }: Awaited<ReturnType<typeof begin>>, error: Error) => {
    answer = error;
    d.outbox.send([{ draft: editing.get().base, editing }]);
    await d.pass(times.open);
    for (let n = 0; n < 12; n++) { await d.pass(minute); await d.retry(); }
    answer = cut;
    return d.card()[1];
  };
  const still = 'Not sent\nYour text is still here. Try again in a moment.';
  assert.equal(await says(await begin(), failure(503)), still);
  answer = left;
  assert.equal(await says(await begin(), left), still);
  const saved = await begin();
  answer = stored(opened(), { to: ['maya@example.com'], cc: [], bcc: [], subject: 'S1', body: 'Mine' }, 1);
  assert.equal(await saved.editing.flush(), true);
  saved.editing.type(next => ({ ...next, summary: 'More' }));
  assert.equal(await says(saved, left), still);
  const wrong = await begin();
  wrong.editing.type(next => ({ ...next, recipient: 'maya@' }));
  assert.equal(await says(wrong, cut), 'Not sent\n' + wrong.editing.get().mark!.reason);
});

test('what failed while nobody was there is told at the next start, and once dismissed never again', async () => {
  const { answers, wait } = held();
  const d = await desk(wait).ready();
  d.outbox.send([{ draft: d.store.get().drafts![0] }]);
  void d.undo.flush();
  d.stop();
  await soon();
  answers[0]({ status: 'refused', reason: 'frozen' });
  await soon();
  // Behind the lock, or in another workspace: not a word about it.
  assert.equal(d.undo.get(), undefined);
  d.start();
  assert.deepEqual(d.card(), ['S1', 'Not sent. Sending is stopped for this workspace. Contact support to turn it on again.', 'failed']);
  // Still there at the next lock.
  d.stop();
  assert.equal(d.undo.get(), undefined);
  d.start();
  assert.equal(d.undo.dismiss(d.undo.get()!.id), true);
  d.stop();
  d.start();
  assert.equal(d.undo.get(), undefined);
  // One that was seen as it failed counts the same.
  await d.ready();
  d.outbox.send([{ draft: d.store.get().drafts![1] }]);
  await d.pass(times.open);
  answers[1]({ status: 'refused', reason: 'limit' });
  await soon();
  d.stop();
  d.start();
  assert.deepEqual(d.card().slice(0, 2), ['S2', 'Not sent. The sending limit is reached. Try again later.']);
});

const typing = (d: ReturnType<typeof desk>, draft = opened(), summary = 'Mine') => {
  const editing = d.outbox.text(draft, draft)!;
  editing.type(next => ({ ...next, summary }));
  return editing;
};
/** A mailbox that holds what was saved last. */
function box(more: Partial<Opened> = {}) {
  let now = opened({ writtenAt: row(1).writtenAt });
  const change = (what: Partial<Opened>) => { now = { ...now, version: 'v' + (Number(now.version.slice(1)) + 1), ...what }; };
  return Object.assign((body: Body & Partial<Change>): object => {
    if (body.op === 'save') {
      if (body.version !== now.version) return { status: 'changed' };
      change({ subject: body.subject!, to: body.to!, text: body.body!, edit: { ...now.edit!, body: body.body! }, ...more });
      return { status: 'saved', draft: now };
    }
    if (body.op === 'discard') return { results: body.items!.map(({ id, mailboxId, version }) => ({ id, mailboxId, status: version && version !== now.version ? 'changed' : 'discarded' })) };
    return body.op === 'read' ? { status: 'ok', draft: now } : { status: body.version === now.version ? 'sent' : 'changed' };
  }, { now: () => now, /** Somebody else does this. */ change });
}
/** The same over a connection that loses answers. What was asked has happened all the same. */
function lossy(inbox = box()) {
  let lost = 0, no = '';
  return { inbox, lose: (answers: number) => { lost = answers; }, refuse: (op: string) => { no = op; },
    answer(body: Body) {
      if (body.op === no) throw failure(400);
      const reply = inbox(body);
      if (lost > 0) { lost--; throw new Error('Network'); }
      return reply;
    } };
}

test('text that isn’t saved yet is saved first, sent as that version, and still there after Undo', async () => {
  const d = await desk(box({ id: 'd9' })).ready();
  const editing = typing(d);
  d.outbox.send([{ draft: editing.get().base, editing }]);
  d.outbox.leave(editing);
  assert.deepEqual(d.list(), ['d2', 'd3']);
  await soon();
  // The save doesn't wait for the time to undo. The send does, also when the save gave the draft a new id.
  assert.deepEqual([d.ops('save', 'send'), d.list()], [['save d1 v1'], ['d2', 'd3']]);
  d.undo.undo(d.undo.get()!.id);
  assert.deepEqual(d.list(), ['d9', 'd2', 'd3']);
  assert.deepEqual(d.seen.opened, ['d9']);
  assert.equal(d.store.get().drafts![0].preview, 'Mine');

  const again = d.outbox.text({ id: 'd9', mailboxId: 'box' }, editing.get().base)!;
  assert.equal(again.get().next.summary, 'Mine');
  d.outbox.send([{ draft: again.get().base, editing: again }]);
  await d.pass(times.open);
  assert.deepEqual(d.ops('save', 'send'), ['save d1 v1', 'send d9 v2']);
  assert.deepEqual(d.card(), ['S1', 'Sent', 'done']);
});

test('text the inbox doesn’t take is not sent, and the draft is back with it', async () => {
  const cut = { status: 'failed', reason: 'reconnect' };
  for (const [reply, reading, message] of [[cut, cut, 'Not sent\nReconnect this inbox, then try again.'],
    [{ status: 'changed' }, { status: 'ok', draft: opened({ version: 'v8', subject: 'Theirs' }) }, 'Not sent\nIt was also changed somewhere else. Your text isn’t saved yet.'],
    // Sent from somewhere else meanwhile: that is not “Not sent”.
    [{ status: 'sent' }, cut, 'Already sent\nYour changes weren’t saved. Your text is still here if you want to copy it.']] as const) {
    const d = await desk(body => body.op === 'read' ? reading : reply).ready();
    const editing = typing(d);
    d.outbox.send([{ draft: editing.get().base, editing }]);
    d.outbox.leave(editing);
    await d.pass(times.open);
    assert.deepEqual(d.ops('send'), []);
    assert.deepEqual(d.card(), ['S1', message, 'failed']);
    assert.equal(d.outbox.text(opened()), editing);
    assert.equal(editing.get().next.summary, 'Mine');
    // Said once, by this card.
    d.undo.dismiss(d.undo.get()!.id);
    assert.equal(d.undo.get(), undefined);
  }
  // Stored in another way than it was typed: nobody has read that version.
  const d = await desk(box({ subject: 'Shortened' })).ready();
  const editing = typing(d);
  d.outbox.send([{ draft: editing.get().base, editing }]);
  await d.pass(times.open);
  assert.deepEqual([d.ops('send'), d.undo.get()!.phase], [[], 'failed']);
});

test('a save whose answer was lost is the person’s own: typing, a send and a discard go on from it', async () => {
  // On IMAP a save gives the draft a new id.
  for (const id of ['d1', 'd9']) {
    const begin = async () => {
      const kept = shelf();
      const mail = lossy(box({ id }));
      const rows = [row(1), row(2), row(3)];
      const d = await desk(mail.answer, rows, { kept }).ready();
      const editing = typing(d);
      const more = (summary: string) => editing.type(next => ({ ...next, summary }));
      // The save arrives. Its answer and the reading after it don’t.
      mail.lose(2);
      await editing.flush(true);
      return { d, mail, rows, kept, editing, more };
    };
    const calm = ({ d, editing }: Awaited<ReturnType<typeof begin>>) => {
      const { conflict, problem, dirty } = editing.get();
      assert.deepEqual([conflict, problem, dirty, d.undo.get()?.phase === 'failed'], [undefined, undefined, false, false]);
    };

    const on = await begin();
    // The next one gets no answer either.
    on.mail.lose(2);
    on.more('Mine, and');
    assert.equal(await on.editing.flush(true), false);
    on.more('Mine, and more');
    assert.equal(await on.editing.flush(true), true);
    assert.deepEqual(on.d.ops('save'), ['save d1 v1', 'save d1 v1', 'save d1 v1', `save ${id} v2`]);
    assert.deepEqual([on.editing.get().base.text, on.d.store.get().drafts![0].preview], ['Mine, and more', 'Mine, and more']);
    calm(on);
    // The list was read before anybody found out, so the row had its new id already. It stays that row.
    const listed = await begin();
    listed.rows[0] = row(1, { id });
    await listed.d.store.refresh();
    const name = listed.d.store.nameOf(listed.d.store.get().drafts![0]);
    assert.equal(await listed.editing.flush(), true);
    assert.deepEqual([listed.d.list(), listed.d.store.nameOf(listed.d.store.get().drafts![0])], [[id, 'd2', 'd3'], name]);
    // The page and its row are about the same draft again.
    assert.equal(on.d.outbox.text({ id, mailboxId: 'box' }), undefined);
    assert.equal(on.kept.all('draft/').length, 0);

    for (const words of ['Mine', 'Mine, and more', 'Hi']) {
      const send = await begin();
      // “Hi” is what it was before. That has to be saved too: the inbox has something else by now.
      send.more(words);
      send.d.outbox.send([{ draft: send.editing.get().base, editing: send.editing }]);
      send.d.outbox.leave(send.editing);
      await send.d.pass(times.open);
      assert.deepEqual([send.d.ops('send'), send.d.card()], [[`send ${id} ${words === 'Mine' ? 'v2' : 'v3'}`], ['S1', 'Sent', 'done']], words);
      assert.equal(send.editing.get().base.text, words);

      const discard = await begin();
      discard.more(words);
      discard.d.outbox.discard([{ draft: discard.editing.get().base, editing: discard.editing }]);
      discard.d.outbox.leave(discard.editing);
      await discard.d.pass(times.open);
      assert.deepEqual([discard.d.asked.at(-1)!.items, discard.d.undo.get()], [[{ id, mailboxId: 'box', version: 'v2' }], undefined], words);
      assert.deepEqual([discard.d.store.get().drafts!.map(draft => draft.id), discard.d.store.get().away.size, discard.kept.all('draft/')], [['d2', 'd3'], 0, []]);
    }
    // It couldn't be discarded: the row is back in its place, and so is what was typed.
    const stays = await begin();
    stays.more('Mine, and more');
    stays.d.outbox.discard([{ draft: stays.editing.get().base, editing: stays.editing }]);
    stays.d.outbox.leave(stays.editing);
    stays.mail.refuse('discard');
    stays.rows[0] = row(1, { id });
    await stays.d.pass(times.open);
    assert.deepEqual([stays.d.undo.get()!.phase, stays.d.list(), stays.mail.inbox.now().text], ['failed', [id, 'd2', 'd3'], 'Mine, and more']);
    assert.equal(listOf(stays.d.store.get())![0].preview, 'Mine, and more');

    // The app was closed before anybody found out.
    const closed = await begin();
    closed.more('Mine, and more');
    const next = await desk(closed.mail.answer, undefined, { kept: closed.kept }).ready();
    const { version, text } = closed.mail.inbox.now();
    assert.deepEqual([next.undo.get(), closed.kept.all('draft/'), version, text], [undefined, [], 'v3', 'Mine, and more']);
  }
});

test('after a save whose answer was lost, what somebody else changed is still asked about', async () => {
  const added = { attachments: [{ name: 'plan.pdf', size: 1 }] };
  // Their words, or more than words on top of this person's own.
  for (const [theirs, status] of [[{ text: 'Theirs', edit: { body: 'Theirs', signature: null, quote: null } }, 'changed'], [added, 'replaced']] as const) {
    const begin = async (words: string) => {
      const mail = lossy(box({ id: 'd9' }));
      const d = await desk(mail.answer).ready();
      const editing = typing(d);
      mail.lose(2);
      await editing.flush(true);
      mail.inbox.change(theirs);
      editing.type(next => ({ ...next, summary: words }));
      return { d, mail, editing, piece: { draft: editing.get().base, editing } };
    };
    const on = await begin('Mine, and more');
    assert.equal(await on.editing.flush(), false);
    assert.deepEqual([on.editing.get().conflict?.mine, on.editing.get().problem], [status === 'changed', saveProblem(status)]);

    const send = await begin('Mine, and more');
    send.d.outbox.send([send.piece]);
    await send.d.pass(times.open);
    const discard = await begin('Mine, and more');
    discard.d.outbox.discard([discard.piece]);
    await discard.d.pass(times.open);
    for (const { d, mail, editing } of [on, send, discard]) {
      assert.deepEqual([d.ops('send'), mail.inbox.now().version, editing.get().next.summary], [[], 'v3', 'Mine, and more']);
      assert.notEqual(d.asked.at(-1)!.items?.[0].version, 'v3');
    }
    assert.deepEqual([send, discard].map(({ d }) => d.undo.get()!.phase), ['failed', 'failed']);
    // With the old text back, nothing of this person is left to save.
    on.editing.type(next => ({ ...next, summary: 'Hi' }));
    assert.equal(on.editing.get().dirty, false);
  }
  // All of the text is there, and a file nobody has seen here.
  const mail = lossy();
  const d = await desk(mail.answer).ready();
  const editing = typing(d);
  mail.lose(2);
  await editing.flush(true);
  mail.inbox.change(added);
  d.outbox.send([{ draft: editing.get().base, editing }]);
  await d.pass(times.open);
  assert.deepEqual([d.ops('send'), d.undo.get()!.phase, editing.get().dirty, editing.get().base.attachments.length], [[], 'failed', false, 1]);
  // Now that it was on screen, it goes out.
  d.undo.dismiss(d.undo.get()!.id);
  d.outbox.send([{ draft: editing.get().base, editing }]);
  await d.pass(times.open);
  assert.deepEqual(d.ops('send'), ['send d1 v3']);
});

test('only a save that may have arrived is remembered', async () => {
  // Nothing left the phone, or the server said no: with the old text back there is nothing to save.
  for (const no of [{ status: 'unavailable', cause: 'offline' }, { status: 'turned_down' }, { status: 'recipients' }, { status: 'reconnect' }] as const) {
    const { editing, kept, write } = editor(() => no);
    write('Hello');
    await editing.flush();
    assert.equal(kept.at(-1)!.tried, undefined);
    write('Hi');
    assert.deepEqual([editing.get().dirty, kept.at(-1)], [false, undefined]);
  }
  // It may be in the inbox by now, so the old text has to be saved like any other.
  const { editing, saves, kept, write } = editor((base, change, call) => call < 26 ? { status: 'unavailable' } : stored(base, change, call));
  write('Hello');
  const saving = editing.flush();
  // Known before there is an answer: the app can close at any time.
  assert.deepEqual(kept.at(-1)!.tried!.map(({ body }) => body), ['Hello']);
  await saving;
  await editing.flush();
  assert.equal(kept.at(-1)!.tried!.length, 1);
  for (let n = 0; n < 23; n++) { write('Hello ' + n); await editing.flush(); }
  assert.equal(kept.at(-1)!.tried!.length, 20);
  write('Hi');
  assert.deepEqual([editing.get().dirty, await editing.flush(), saves.at(-1)!.change.body], [true, true, 'Hi']);
  assert.deepEqual([editing.get().dirty, kept.at(-1)], [false, undefined]);
});

test('a save that is confirmed without the draft is looked up, and a send goes on with it', async () => {
  const begin = async (unread: number, more: Partial<Opened> = {}) => {
    const mail = box({ id: 'd9', ...more });
    const d = await desk(body => {
      if (body.op === 'read' && unread-- > 0) throw new Error('Network');
      const reply = mail(body);
      return body.op === 'save' && 'draft' in reply ? { status: 'saved', draft: null } : reply;
    }).ready();
    const editing = typing(d);
    d.outbox.send([{ draft: editing.get().base, editing }]);
    await d.pass(times.open);
    return { d, editing };
  };
  const at = await begin(0);
  assert.deepEqual([at.d.ops('save', 'read', 'send'), at.d.card()], [['save d1 v1', 'read d1', 'send d9 v2'], ['S1', 'Sent', 'done']]);
  // It couldn't be read back either. The next try finds it.
  const later = await begin(1);
  assert.deepEqual([later.d.ops('send'), later.d.card()[2], later.editing.get().phase], [[], 'working', 'failed']);
  await later.d.retry();
  assert.deepEqual([later.d.ops('save', 'send'), later.d.card()], [['save d1 v1', 'save d1 v1', 'send d9 v2'], ['S1', 'Sent', 'done']]);
  // The inbox has it in its own way, and nobody has read that.
  const { d, editing } = await begin(0, { subject: 'Shortened' });
  assert.deepEqual([d.ops('send'), d.undo.get()!.phase, editing.get().next.title, editing.get().dirty], [[], 'failed', 'Shortened', false]);
});

test('a change from elsewhere can give a draft a new id, and its row follows what the page shows', async () => {
  const theirs = opened({ id: 'd9', version: 'v2', writtenAt: row(0).writtenAt, text: 'Theirs', edit: { body: 'Theirs', signature: null, quote: null } });
  const begin = async () => {
    const d = await desk(({ op }) => op === 'read' ? { status: 'ok', draft: theirs } : { status: 'changed' }).ready();
    return { d, says: () => [listOf(d.store.get())![0].id, listOf(d.store.get())![0].preview, d.store.get().unsaved.size] };
  };
  // Something was typed, and the person takes the other one.
  const chosen = await begin();
  const editing = typing(chosen.d);
  await editing.flush();
  assert.deepEqual([chosen.says(), editing.get().conflict?.latest?.id], [['d1', 'Mine', 1], 'd9']);
  editing.drop();
  assert.deepEqual(chosen.says(), ['d9', 'Theirs', 0]);
  // Or keeps what was typed: that is what the row says.
  const kept = await begin();
  const own = typing(kept.d);
  await own.flush();
  void own.keepMine();
  assert.deepEqual(kept.says(), ['d9', 'Mine', 1]);
  // Nothing was typed. The page reads it again behind the text, and finds the other one.
  const open = await begin();
  const page = open.d.outbox.text(opened(), opened({ writtenAt: row(1).writtenAt }))!;
  assert.equal(page.refreshed(await open.d.store.read(opened()), 'v1'), 'changed');
  assert.deepEqual(open.says(), ['d9', 'Theirs', 0]);
});

test('a discard during a save takes that text along, and never words that nobody has read here', async () => {
  const discard = async (theirs?: Partial<Opened>) => {
    const mail = box({ id: 'd9' });
    const rows = [row(1), row(2), row(3)];
    const { answers, wait } = held();
    const d = await desk(async body => {
      const reply = mail(body);
      if (body.op !== 'save') return reply;
      await wait();
      rows[0] = { ...rows[0], id: 'd9', preview: mail.now().text! };
      return { status: 'saved', draft: null };
    }, rows).ready();
    const editing = typing(d);
    void editing.flush();
    d.outbox.discard([{ draft: editing.get().base, editing }]);
    d.outbox.leave(editing);
    await soon();
    // Somebody else, right after the save has landed.
    if (theirs) mail.change(theirs);
    answers[0]({});
    await d.pass(times.open);
    return d;
  };
  const own = await discard();
  assert.deepEqual([own.asked.at(-1)!.items, own.list(), own.undo.get()], [[{ id: 'd9', mailboxId: 'box', version: 'v2' }], ['d2', 'd3'], undefined]);
  const other = await discard({ text: 'Theirs', edit: { body: 'Theirs', signature: null, quote: null } });
  assert.deepEqual([other.list(), other.card()], [['d9', 'd2', 'd3'], ['S1', 'Not discarded. This draft changed in the inbox.', 'failed']]);
  assert.equal(listOf(other.store.get())![0].preview, 'Theirs');
});

test('drafts are discarded as they were on screen, and only what stays is spoken of', async () => {
  const d = await desk(({ items }) => ({ results: items!.map(({ id, mailboxId }) => ({ id, mailboxId, status: id === 'd2' ? 'changed' : 'discarded' })) })).ready();
  const [first, second, third] = d.store.get().drafts!;
  d.outbox.discard([{ draft: first }]);
  assert.deepEqual([d.list(), d.card()], [['d2', 'd3'], ['S1', 'Discarded', 'open']]);
  await d.pass(times.open - 1);
  assert.deepEqual(d.ops('discard'), []);
  await d.pass(1);
  assert.deepEqual(d.asked.at(-1)!.items, [{ id: 'd1', mailboxId: 'box', writtenAt: first.writtenAt }]);
  assert.deepEqual([d.undo.get(), d.seen.felt], [undefined, []]);
  d.outbox.discard([{ draft: second }, { draft: third }]);
  assert.deepEqual(d.card(), [undefined, '2 discarded', 'open']);
  await d.pass(times.open);
  assert.deepEqual(d.ops('discard'), ['discard d1', 'discard d2,d3']);
  assert.deepEqual([d.store.get().drafts!.some(({ id }) => id === 'd2'), d.store.get().away.size], [true, 0]);
  assert.deepEqual(d.card(), ['S2', '1 discarded, 1 couldn’t be discarded.', 'failed']);
});

test('a discard takes the text on screen along, and Undo gives it back', async () => {
  const kept = shelf();
  const d = await desk(box(), undefined, { kept }).ready();
  const editing = typing(d);
  assert.equal(kept.all('draft/').length, 1);
  d.outbox.discard([{ draft: editing.get().base, editing }]);
  // The page saves as it loses the focus, and once more when it has closed. That would make another version of it now.
  void editing.flush(true);
  d.outbox.leave(editing);
  await soon();
  assert.deepEqual(d.ops('save'), []);
  d.undo.undo(d.undo.get()!.id);
  await soon();
  assert.deepEqual(d.ops('save', 'discard'), ['save d1 v1']);
  const other = typing(d, editing.get().base, 'More');
  d.outbox.discard([{ draft: other.get().base, editing: other }]);
  d.outbox.leave(other);
  await d.pass(times.open);
  assert.deepEqual(d.asked.at(-1)!.items, [{ id: 'd1', mailboxId: 'box', version: 'v2' }]);
  assert.deepEqual([kept.all('draft/'), d.outbox.text(opened())], [[], undefined]);

  // One that was on its way at the tap still arrives. What it made is what goes to Trash.
  const inbox = box();
  const { answers, wait } = held();
  const slow = await desk(async body => { if (body.op === 'save') await wait(); return inbox(body); }).ready();
  const last = typing(slow);
  void last.flush();
  slow.outbox.discard([{ draft: last.get().base, editing: last }]);
  slow.outbox.leave(last);
  await slow.pass(times.open);
  assert.deepEqual(slow.ops('save', 'discard'), ['save d1 v1']);
  answers[0]({});
  await soon();
  assert.deepEqual(slow.asked.at(-1)!.items, [{ id: 'd1', mailboxId: 'box', version: 'v2' }]);
  assert.deepEqual([slow.list(), slow.undo.get()], [['d2', 'd3'], undefined]);
});

test('text of a closed page goes on saving, and somebody is only told when they are needed', async () => {
  let cut = true;
  const inbox = box();
  const kept = shelf();
  const d = await desk(body => { if (cut) throw new NotAsked('Offline', true); return inbox(body); }, undefined, { kept }).ready();
  const editing = typing(d);
  d.outbox.leave(editing);
  await soon();
  assert.deepEqual([editing.get().phase, d.undo.get(), kept.all('draft/').length], ['failed', undefined, 1]);
  // The page opens again with it.
  assert.equal(d.outbox.text(opened(), opened()), editing);
  cut = false;
  await d.retry();
  assert.deepEqual([editing.get().phase, d.undo.get(), kept.all('draft/').length], ['saved', undefined, 0]);
  assert.equal(d.outbox.text(opened()), undefined);

  editing.type(next => ({ ...next, recipient: 'maya@' }));
  d.outbox.leave(editing);
  assert.deepEqual(d.card(), ['S1', 'Not saved\nCheck the spelling of this address.', 'failed']);
  assert.deepEqual(d.seen.felt, [false]);
  // Not repeated after a lock when it was dismissed.
  d.undo.dismiss(d.undo.get()!.id);
  d.stop();
  d.start();
  assert.equal(d.undo.get(), undefined);
});

test('the list shows what was typed before the inbox has it, and a save doesn’t make another row of it', async () => {
  const later = { status: 'ok', draft: opened({ id: 'd9', version: 'v2', subject: 'Mine', to: ['noor@example.com'], writtenAt: '2026-12-24T12:30:00Z',
    edit: { body: 'New text', signature: null, quote: null } }) };
  let answer: object | undefined;
  const d = await desk(() => { if (!answer) throw new NotAsked('Offline', true); return answer; }).ready();
  const shown = () => listOf(d.store.get())!.map(({ id, subject, to, preview }) => [id, subject, to.join(), preview].join(' | '));
  const [first] = d.store.get().drafts!;
  const name = d.store.nameOf(first);
  const editing = d.outbox.text(first, opened())!;
  editing.type(next => ({ ...next, title: 'Mine', recipient: 'noor@example.com', summary: 'New\ntext' }));
  d.outbox.leave(editing);
  assert.equal(shown()[0], 'd1 | Mine | noor@example.com | New text');
  // Also when the list is read again before it is saved.
  await d.store.refresh();
  assert.deepEqual([shown()[0], shown().length, d.store.get().drafts![0].subject], ['d1 | Mine | noor@example.com | New text', 3, 'S1']);
  // What was typed is dropped: it is the draft from the mailbox again.
  editing.drop();
  assert.equal(shown()[0], 'd1 | S1 | maya@example.com | Hi');

  const again = d.outbox.text(first, opened())!;
  again.type(next => ({ ...next, title: 'Mine', recipient: 'noor@example.com', summary: 'New text' }));
  answer = { status: 'saved', draft: later.draft };
  d.outbox.leave(again);
  await soon();
  assert.equal(shown()[0], 'd9 | Mine | noor@example.com | New text');
  assert.equal(d.store.get().unsaved.size, 0);
  assert.equal(d.store.nameOf(d.store.get().drafts![0]), name);
});

test('text from before the app was closed is saved when it opens, and nothing is asked once signed out', async () => {
  const kept = shelf();
  kept.set('draft/' + keyOf(opened()), { opened: opened(), next: { ...fieldsOf(opened()), summary: 'From before' } } satisfies Typing);
  const d = await desk(box(), undefined, { kept }).ready();
  assert.deepEqual([d.ops('save'), kept.all('draft/')], [['save d1 v1'], []]);

  let signedIn = true;
  const out = await desk(() => { throw new NotAsked('Offline', true); }, undefined, { signedIn: () => signedIn }).ready();
  const editing = typing(out);
  out.outbox.send([{ draft: editing.get().base, editing }]);
  const [, second] = out.store.get().drafts!;
  out.outbox.send([{ draft: second }]);
  await soon();
  out.stop();
  signedIn = false;
  const before = out.asked.length;
  await out.retry();
  await soon();
  assert.equal(out.asked.length, before);
  assert.equal(out.undo.get()?.phase, 'open');
});

/** What an app that was closed finds on the phone: only what can be written down. */
function phone() {
  const texts = new Map<string, string>();
  const kept: Memory = {
    get: <T,>(key: string) => texts.has(key) ? JSON.parse(texts.get(key)!) as T : undefined,
    set(key, value) { if (value === undefined) texts.delete(key); else texts.set(key, JSON.stringify(value)); },
    all: () => [],
  };
  return { kept, texts, copy: () => kept.get<{ drafts: Listed[]; read: { draft: Opened }[] }>('copy/drafts')! };
}
const copyOf = ({ id, mailboxId, subject, to, writtenAt }: Listed, more: Partial<Opened> = {}) => opened({ id, mailboxId, subject, to, writtenAt, ...more });

test('the app opens with the drafts and the texts it had, also without a connection, until the mailbox answers', async () => {
  const { kept, copy } = phone();
  const rows = [row(1), row(2), row(3)];
  const first = setup(body => body.op === 'list' ? page(rows, 'more') : { drafts: [copyOf(rows[0], { text: 'Hello' }), copyOf(rows[1], { text: 'x'.repeat(60_000) })] }, undefined, { kept }, true);
  await first.store.refresh();
  await soon();
  // A very long text is read again when it is opened. The list has it.
  assert.deepEqual([copy().drafts.map(d => d.id), copy().read.map(({ draft }) => draft.id)], [['d1', 'd2', 'd3'], ['d1']]);

  let answer: object | undefined;
  const next = setup(body => { if (!answer) throw new NotAsked('Offline', true); return body.op === 'list' ? answer : { drafts: [] }; }, undefined, { kept }, true);
  assert.deepEqual(next.store.get().drafts, rows);
  assert.equal(next.store.peek(rows[0])!.text, 'Hello');
  assert.equal(next.store.peek(rows[2]), undefined);
  // Coming to the list asks for it. Without an answer everything stays.
  next.store.visit();
  await next.store.refresh();
  assert.deepEqual([next.store.get().drafts, next.asked.length], [rows, 1]);
  // What the mailbox says takes the place of all of it. The third is older than that, and may be long gone: it isn't joined from the phone.
  answer = page([row(0), row(2)], 'more');
  await next.store.refresh(false);
  assert.deepEqual([next.store.get().drafts!.map(d => d.id), next.store.get().cursor, next.store.peek(rows[0])], [['d0', 'd2'], 'more', undefined]);
  assert.deepEqual(copy().drafts.map(d => d.id), ['d0', 'd2']);
});

test('a lock gives the drafts back at once, and what ended behind it is not among them, here or on the phone', async () => {
  const { kept, copy } = phone();
  let done = (_: object) => {};
  const { store } = setup(body => body.op === 'list' ? page([row(1), row(2)]) : body.op === 'open' ? { drafts: [copyOf(row(1)), copyOf(row(2))] }
    : new Promise(resolve => { done = resolve; }), undefined, { kept }, true);
  await store.refresh();
  await soon();
  const sent = store.send(copyOf(row(1)));
  store.stop();
  assert.deepEqual(store.get().drafts!.map(d => d.id), ['d1', 'd2']);
  done({ workspaceId: 'w', status: 'sent' });
  assert.deepEqual(await sent, { status: 'sent' });
  store.start();
  assert.deepEqual([store.get().drafts!.map(d => d.id), store.peek(row(2))!.id, store.peek(row(1))], [['d2'], 'd2', undefined]);
  assert.deepEqual([copy().drafts.map(d => d.id), copy().read.map(({ draft }) => draft.id)], [['d2'], ['d2']]);
});

test('a draft that may have been sent is read again after the app was closed', async () => {
  const { kept, copy } = phone();
  const { store } = setup(body => { if (body.op === 'send') throw new Error('Network'); return body.op === 'list' ? page([row(1)]) : { drafts: [copyOf(row(1))] }; }, undefined, { kept }, true);
  await store.refresh();
  await soon();
  assert.equal(copy().read.length, 1);
  assert.deepEqual(await store.send(copyOf(row(1))), { status: 'uncertain' });
  assert.deepEqual([copy().drafts[0].unconfirmed, copy().read], [true, []]);
  const next = setup(() => { throw new NotAsked('Offline', true); }, undefined, { kept });
  assert.equal(next.store.peek(row(1)), undefined);
  assert.equal(next.store.sendable(next.store.get().drafts![0]), undefined);
});

test('what a search found is not kept, and the list is there again when the search is cleared', async () => {
  const { kept, copy } = phone();
  const { store } = setup(body => page(body.q ? [row(7)] : [row(1), row(2)]), undefined, { kept });
  await store.refresh();
  store.search('seven');
  // Nothing on the phone has that word. It is not known yet whether a mailbox does.
  assert.equal(store.get().drafts, undefined);
  await store.refresh();
  assert.deepEqual([store.get().drafts!.map(d => d.id), copy().drafts.map(d => d.id)], [['d7'], ['d1', 'd2']]);
  store.search('');
  assert.deepEqual(store.get().drafts!.map(d => d.id), ['d1', 'd2']);
  // The search somebody had open is a search from the start.
  store.stop();
  store.start('seven');
  assert.deepEqual([store.get().query, store.get().drafts], ['seven', undefined]);
});

test('a search shows the drafts on the phone at once, and the mailboxes’ answer takes their place without a jump', async () => {
  const { kept } = phone();
  const rows = [row(1, { subject: 'Printer offer' }), row(2, { preview: 'Which PRINTER is it?' }), row(3, { to: ['printer@example.com'] }), row(4)];
  const older = row(90, { subject: 'Old printer' });
  const { store, asked } = setup(body => body.q === 'Printer' ? page([...rows.slice(0, 3), older]) : page(body.q ? [] : rows), undefined, { kept });
  const ids = () => store.get().drafts?.map(d => d.id);
  await store.refresh();
  store.find(' Printer');
  // The same rows in the same order as in the list, before anything is asked.
  assert.deepEqual([store.get().drafts, asked.length], [rows.slice(0, 3), 1]);
  // A pause in the typing.
  store.search(' Printer');
  store.search('Printer ');
  assert.deepEqual(ids(), ['d1', 'd2', 'd3']);
  await store.refresh();
  assert.deepEqual([ids(), asked.map(body => body.q)], [['d1', 'd2', 'd3', 'd90'], [undefined, 'Printer']]);
  // Somebody types on. What a mailbox has found stays for as long as it still fits.
  store.find('Printer o');
  assert.deepEqual(ids(), ['d1']);
  store.find('Old printer');
  assert.equal(ids(), undefined);
  store.find('Printer');
  assert.deepEqual(ids(), ['d1', 'd2', 'd3']);
  store.find('');
  assert.deepEqual(ids(), ['d1', 'd2', 'd3', 'd4']);
});

test('without a connection a search has the drafts on the phone, and goes on with the mailboxes when they answer', async () => {
  const { kept } = phone();
  await setup(() => page([row(1), row(2), row(3)], 'more'), undefined, { kept }).store.refresh();
  let cut = true;
  const { store } = setup(body => { if (cut) throw new NotAsked('Offline', true); return page(body.q ? [row(2), row(7)] : [row(1), row(2)], 'older'); }, undefined, { kept });
  const now = () => { const { drafts, stale, cursor } = store.get(); return [drafts?.map(d => d.id), stale, cursor]; };
  // The search from before the app was closed.
  store.start('s2');
  assert.deepEqual(now(), [['d2'], false, null]);
  store.visit();
  await soon();
  assert.deepEqual(now(), [['d2'], true, null]);
  // No draft on the phone has it, and nobody else can be asked: that is an answer.
  store.search('invoice');
  assert.deepEqual(now(), [[], true, null]);
  await soon();
  assert.deepEqual(now(), [[], true, null]);
  store.search('s2');
  await soon();
  cut = false;
  await store.refresh(false);
  assert.deepEqual(now(), [['d2', 'd7'], false, 'older']);
  // The same for the list itself: with what the mailboxes say comes the way to the older ones.
  cut = true;
  store.search('');
  await soon();
  assert.deepEqual(now(), [['d1', 'd2', 'd3'], true, null]);
  cut = false;
  await store.refresh(false);
  assert.deepEqual(now(), [['d1', 'd2'], false, 'older']);

  // Nothing on the phone to look through. Only then the page says that it couldn't load.
  const empty = setup(() => { throw new NotAsked('Offline', true); }, undefined, { kept: phone().kept }).store;
  empty.search('s2');
  await soon();
  assert.deepEqual([empty.get().drafts, empty.get().stale], [undefined, true]);
});

test('a search without a match speaks of older drafts only when there are some', async () => {
  const { kept, copy } = phone();
  let cut = false;
  const { store } = setup(body => { if (cut) throw new NotAsked('Offline', true); return body.cursor ? page([row(3)]) : page([row(1), row(2)], 'more'); }, undefined, { kept });
  const now = () => { const { drafts, stale, partial } = store.get(); return [drafts?.length, stale, partial]; };
  const reopened = () => setup(() => page([]), undefined, { kept }).store.get().partial;
  await store.refresh();
  cut = true;
  store.search('invoice');
  await soon();
  assert.deepEqual([now(), reopened()], [[0, true, true], true]);
  // All of them were read. Then nothing was left out, with or without a connection.
  cut = false;
  store.search('');
  await store.refresh();
  await store.more();
  cut = true;
  store.search('invoice');
  await soon();
  assert.deepEqual([now(), reopened()], [[0, true, false], false]);
  // The phone keeps the newest.
  await setup(() => page(Array.from({ length: 61 }, (_, index) => row(index + 1))), undefined, { kept }).store.refresh();
  assert.deepEqual([copy().drafts.length, reopened()], [60, true]);
});

test('where the drafts on the phone end the list doesn’t, also while no mailbox answers', async () => {
  const { kept } = phone();
  const all = Array.from({ length: 100 }, (_, n) => row(n + 1));
  let cut = false;
  const { store, asked } = setup(body => {
    if (cut) throw new NotAsked('Offline', true);
    const from = Number(body.cursor ?? 0);
    return body.q ? page([row(1)]) : page(all.slice(from, from + 25), from + 25 < all.length ? String(from + 25) : null);
  }, undefined, { kept });
  const now = () => { const { drafts, loadingMore, moreFailed } = store.get(); return [drafts?.length, hasOlder(store.get()), loadingMore, moreFailed]; };
  await store.refresh();
  await store.more();
  await store.more();
  store.search('s1');
  await store.refresh();
  assert.deepEqual(now(), [1, false, false, false]);
  // The search is cleared, and the first answer fails.
  cut = true;
  store.search('');
  await soon();
  assert.deepEqual(now(), [60, true, false, false]);
  // Somebody asks for the older ones. Where they would be it says that they couldn't be loaded, for as long as that is so.
  const asking = store.more();
  assert.deepEqual(now(), [60, true, true, false]);
  await asking;
  assert.deepEqual(now(), [60, true, false, true]);
  await store.refresh(false);
  assert.deepEqual(now(), [60, true, false, true]);
  cut = false;
  await store.more();
  assert.deepEqual(now(), [50, true, false, false]);
  await store.more();
  await store.more();
  assert.deepEqual(now(), [100, false, false, false]);
  // That was all of them, with or without an answer.
  cut = true;
  await store.refresh(false);
  const { length } = asked;
  await store.more();
  assert.deepEqual([asked.length, now()], [length, [100, false, false, false]]);

  // Another search, or the lock, in the middle of it.
  for (const leave of [() => store.search('s1'), () => store.stop()]) {
    store.search('s2');
    store.search('');
    await soon();
    const waiting = store.more();
    assert.deepEqual(now(), [60, true, true, false]);
    leave();
    await waiting;
    await soon();
    assert.deepEqual(now().slice(2), [false, false]);
  }
});

test('a search doesn’t bring back what is being sent, or was, and it knows what was typed just now', async () => {
  const { kept } = phone();
  const rows = [row(1), row(2), row(3)];
  let cut = false;
  const { store } = setup(body => { if (cut) throw new NotAsked('Offline', true); return body.op === 'send' ? { status: 'sent' } : page(rows); }, undefined, { kept });
  const ids = () => listOf(store.get())?.map(d => d.id);
  await store.refresh();
  store.hide([rows[0]]);
  store.find('s');
  assert.deepEqual(ids(), ['d2', 'd3']);
  // The only one that fits is on its way: the mailboxes may still have another.
  store.find('s1');
  assert.equal(ids(), undefined);
  store.find('s');
  store.show([rows[0]]);
  assert.deepEqual(ids(), ['d1', 'd2', 'd3']);
  await store.send(copyOf(rows[0]));
  for (const text of ['s1', 's', '']) {
    store.find(text);
    assert.deepEqual(ids(), text === 's1' ? undefined : ['d2', 'd3']);
  }
  cut = true;
  await store.edit(copyOf(rows[1]), { to: ['noor@example.com'], cc: [], bcc: [], subject: 'Mine', body: 'Not saved yet' });
  for (const text of ['noor', 'mine', 'not saved']) {
    store.find(text);
    assert.deepEqual(ids(), ['d2'], text);
  }
  store.find('s2');
  assert.equal(ids(), undefined);
});

test('what happens to a draft while a search is open also happens in the list behind it, here and on the phone', async () => {
  const { kept, copy } = phone();
  const rows = [row(1), row(2), row(3)];
  let away = false;
  const saved = copyOf(rows[1], { id: 'd2.1', version: 'v2', text: 'Newer words', edit: { body: 'Newer words', signature: null, quote: null } });
  const { store } = setup(body => {
    if (body.op === 'list') { if (away) throw new NotAsked('Offline', true); return page(body.q ? rows.slice(0, 2) : rows); }
    return body.op === 'open' ? { drafts: rows.map(it => copyOf(it)) } : body.op === 'send' ? { status: 'sent' } : { status: 'saved', draft: saved };
  }, undefined, { kept }, true);
  await store.refresh();
  await soon();
  store.search('one or two');
  await store.refresh();
  await store.send(copyOf(rows[0]));
  // Sent before the search was opened, and not among what it found.
  await store.send(copyOf(rows[2]));
  await store.save(copyOf(rows[1]), { to: rows[1].to, cc: [], bcc: [], subject: rows[1].subject, body: 'Newer words' });
  assert.deepEqual(copy().drafts.map(({ id, preview }) => [id, preview]), [['d2.1', 'Newer words']]);
  assert.deepEqual(copy().read.map(({ draft }) => draft.version), ['v2']);
  away = true;
  store.search('');
  assert.deepEqual(store.get().drafts!.map(({ id, preview }) => [id, preview]), [['d2.1', 'Newer words']]);
});

test('a copy that isn’t whole is as good as none', () => {
  for (const text of ['{}', '[]', '3', '{"drafts":[{}],"read":[]}', JSON.stringify({ drafts: [row(1)], read: [{ draft: {} }] })]) {
    const { kept, texts } = phone();
    texts.set('copy/drafts', text);
    assert.equal(setup(() => page([]), undefined, { kept }).store.get().drafts, undefined, text);
  }
});

test('every tab uses the same pull to refresh and the same first load', () => {
  const tabs = ['settings/Feed', 'drafts/Drafts', 'automations/Automations', 'activity/Activity'].map(name => readFileSync(`src/${name}.tsx`, 'utf8'));
  assert.match(tabs[0], /<TabList\b[^>]*\btestID="home"/);
  for (const source of tabs) assert.match(source, /<TabList /);
  for (const source of tabs.slice(0, 3)) assert.doesNotMatch(source, /RefreshControl/);
});

test('a disconnected send restores the original row and offers a recoverable error', async () => {
  const d = await desk(sentAll, [row(1)], { disconnected: async () => true }).ready();
  d.outbox.send([{ draft: d.store.get().drafts![0] }]);
  assert.equal(d.undo.get()?.message, 'Sending…');
  await d.pass(0);
  assert.deepEqual(d.ops('send'), []);
  assert.deepEqual(d.list(), ['d1']);
  const card = d.undo.get()!;
  assert.equal(card.phase, 'failed');
  assert.equal(card.draftSend, undefined);
  assert.equal(d.undo.receiptStatus(card.id)?.draftSend, undefined);
  assert.deepEqual(d.seen.opened, []);
  assert.equal(card.receipt, undefined);
  card.open!();
  assert.deepEqual(d.seen.opened, ['d1']);
});

test('Undo of a list send with pending edits stays on the list', async () => {
  const d = await desk(box()).ready();
  const editing = typing(d);
  d.outbox.leave(editing);
  d.outbox.send([{ draft: d.store.get().drafts![0] }]);
  assert.ok(d.undo.undo(d.undo.get()!.id));
  await d.pass(times.open);
  assert.deepEqual(d.seen.opened, []);
  assert.deepEqual(d.ops('send'), []);
});

test('the toast reads the edited text without consuming Undo', async () => {
  const d = await desk(sentAll).ready();
  const draft = opened(), editing = typing(d, draft, 'The latest words');
  d.outbox.send([{ draft, editing }]);
  const card = d.undo.get()!;
  assert.match(card.receipt!()[0].body!, /^The latest words/);
  assert.ok(d.undo.undo(card.id));
  assert.deepEqual(d.seen.opened, ['d1']);
  assert.deepEqual(d.ops('send'), []);
});
