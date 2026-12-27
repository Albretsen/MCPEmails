import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import type { Draft } from '../src/approval/fixture.ts';
import { within } from '../src/approval/memory.ts';
import type { Opened } from '../src/drafts/contract.ts';
import { fieldsOf, typingKey, type Typing } from '../src/drafts/editing.ts';
import { createOutbox as createDraftsOutbox } from '../src/drafts/outbox.ts';
import type { DraftStore } from '../src/drafts/store.ts';
import { createSupportForm, supportKey } from '../src/help/form.ts';
import { placeKey, type Place } from '../src/navigation/place.ts';
import { approvalEdit, requestKey, reviewDraft } from '../src/settings/approval.ts';
import type { AppData, AttentionItem } from '../src/settings/contract.ts';
import { createEdits, type RequestTyping } from '../src/settings/edits.ts';
import { workspaceVisit } from '../src/settings/workspace.ts';
import { outboxOf, type Outbox } from '../src/storage/outbox.ts';
import { open, prepare, received } from '../src/storage/start.ts';
import { createStore, type Phone, type Store } from '../src/storage/store.ts';
import { createUndo } from '../src/ui/undo.ts';

// The app opens with what the phone has of a workspace. Here the phone hasn't said it yet when the first screen is there.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [person, workspace, inbox] = [1, 2, 3].map(id);
const owner = 'staging:' + person;
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise(resolve => setImmediate(resolve)); };
const bytes = (text: string) => new TextEncoder().encode(text);
const box = { id: inbox, email: 'casey@example.com', provider: 'gmail', status: 'active', canEdit: true, policy: 'dashboard' as const,
  notifications: { enabled: true, payloadMode: 'private' as const, quietStart: null, quietEnd: null, quietTimezone: null } };
const request = (n: number, body = 'See you at ten.'): AttentionItem => ({ kind: 'approval', id: id(n), mailboxId: inbox, revision: 5, createdAt: '2026-12-26T10:00:00Z', subject: 'Friday',
  recipients: ['sam@example.com'], canDecide: true, draft: { subject: 'Friday', body, to: ['sam@example.com'], cc: [], bcc: [], sendAt: null, attachments: [], editable: true } });
const account = (...attention: AttentionItem[]): AppData => ({ user: { id: person, email: 'casey@example.com' }, workspaceId: workspace, chatEnabled: true, canWrite: true, noDelivery: false,
  mailboxes: [box], attention, activity: [] });

/** A phone, and the app opened on it as often as needed. */
function phone() {
  const files = new Map<string, Uint8Array>();
  let secret: string | null = null;
  let hold: Promise<void> | undefined;
  const device: Phone = {
    files: {
      list: async () => [...files].map(([name, { length }]) => ({ name, size: length })),
      async read(name) { await hold; return files.get(name) ?? assert.fail('Missing'); },
      async write(name, bytes) { files.set(name, bytes); },
      async remove(name) { files.delete(name); },
    },
    secret: { get: async () => secret, set: async value => { secret = value; }, remove: async () => { secret = null; } },
    cipher: {
      key: async () => randomBytes(8).toString('hex'), lock: async bytes => bytes.slice(), open: async bytes => bytes.slice(),
      digest: async text => createHash('sha256').update(text).digest('hex'),
    },
  };
  return {
    files,
    /** It keeps everybody waiting, until the returned call. */
    slow() {
      let answer = () => {};
      hold = new Promise(resolve => { answer = resolve; });
      return async () => { hold = undefined; answer(); await settle(); };
    },
    start() {
      const timers = new Map<number, () => void>();
      let next = 0;
      const store = createStore(device, { clock: { set: run => { timers.set(++next, run); return next; }, clear: timer => { timers.delete(timer as number); } } });
      /** The app waits no longer, and whatever has to be written is on its way. */
      const patience = async () => { for (const [id, run] of [...timers]) { timers.delete(id); run(); } await settle(); };
      return { store, patience, shelf: () => store.shelf(owner, workspace) };
    },
    /** What the app leaves behind. */
    async before(use: (shelf: ReturnType<Store['shelf']>, store: Store) => unknown) {
      const { store, shelf } = this.start();
      await shelf().ready;
      await use(shelf(), store);
      await settle();
      await store.flush();
    },
    /** The app on a phone that takes too long. It is open already. */
    async late() {
      const answer = this.slow();
      const app = this.start();
      app.shelf();
      await settle();
      await app.patience();
      assert.equal(app.shelf().loaded(), true);
      return { ...app, answer };
    },
  };
}
const waiting = (outbox: Outbox) => outbox.snapshot().map(({ target, value }) => target + ': ' + value);
/** What waits for the next start. */
async function left(device: ReturnType<typeof phone>) {
  const { shelf } = device.start();
  await shelf().ready;
  return waiting(outboxOf(shelf()));
}

test('nobody sees the workspace that an answer names before the phone has said what it has of it', async () => {
  const device = phone();
  await device.before(shelf => outboxOf(shelf).put('request', 'r1', 'A careful edit'));

  // The workspace somebody was in is gone, so the server says which one opens.
  const answer = device.slow();
  const app = device.start();
  const visit = workspaceVisit(async <T>() => account() as T, undefined, () => assert.fail(), () => {}, data => received(app.store, owner, data));
  let shown: string[] | undefined;
  const reading = visit.request('/settings').then(() => { shown = waiting(outboxOf(app.shelf())); });
  await settle();
  assert.equal(shown, undefined);
  await answer();
  await reading;
  assert.deepEqual(shown, ['r1: A careful edit']);
  outboxOf(app.shelf()).put('automation', 'a', 'off');
  await app.store.flush();
  assert.deepEqual(await left(device), ['r1: A careful edit', 'a: off']);
});

test('a phone that says nothing holds nobody up, and an answer for a workspace that was left meanwhile is not shown', async () => {
  const device = phone();
  await device.before(shelf => shelf.set('typed/a', 'Hello'));
  device.slow();
  const app = device.start();
  const visit = () => workspaceVisit(async <T>() => account() as T, undefined, () => assert.fail(), () => {}, data => received(app.store, owner, data));
  const [stays, goes] = [visit(), visit()];
  const here = stays.request<AppData>('/settings');
  const left = assert.rejects(goes.request('/settings'), /Workspace changed/);
  await settle();
  goes.close();
  await app.patience();
  assert.equal((await here).workspaceId, workspace);
  await left;
});

test('what waited before goes first once the phone says so, and an older change never over a newer one', async () => {
  const device = phone();
  await device.before(shelf => {
    outboxOf(shelf).put('request', 'r1', 'A careful edit');
    outboxOf(shelf).put('automation', 'a', 'off');
    outboxOf(shelf).put('automation', 'b', 'off');
  });
  const app = await device.late();
  const outbox = outboxOf(app.shelf());
  let heard = 0;
  outbox.subscribe(() => { heard++; });
  // Nothing is there yet. Somebody goes on, and turns one of them on and another one off.
  assert.deepEqual(waiting(outbox), []);
  outbox.put('automation', 'a', 'on');
  outbox.put('automation', 'c', 'off');
  heard = 0;
  await app.answer();
  const all = ['r1: A careful edit', 'b: off', 'a: on', 'c: off'];
  assert.deepEqual([waiting(outbox), heard], [all, 1]);
  await app.store.flush();
  assert.deepEqual(await left(device), all);

  // With somebody who brings them. What was saved again has arrived before the phone says that there was an older one.
  const again = await device.late();
  const asked: string[] = [];
  const queue = outboxOf(again.shelf());
  for (const kind of ['request', 'automation']) queue.courier<string, void, void>(kind, {
    deliver: async value => { asked.push(kind + ' ' + value); return { done: undefined }; }, merge: (_, next) => next, after: value => value, back: () => assert.fail() });
  queue.put('request', 'r1', 'A better edit');
  await settle();
  assert.deepEqual(asked, ['request A better edit']);
  await again.answer();
  assert.deepEqual(asked, ['request A better edit', 'automation off', 'automation on', 'automation off']);
  await again.store.flush();
  assert.deepEqual(await left(device), []);
});

/** Edits of requests as the app has them. The server takes everything. */
function edits(app: { shelf: () => ReturnType<Store['shelf']> }, first: AppData) {
  const server = { data: first, files: [] as string[] };
  let n = 0;
  const cache = new Map([['cache/one/photo.jpg', bytes('A photo')]]);
  const made = createEdits({ shelf: app.shelf(), outbox: outboxOf(app.shelf()), name: () => 'n' + ++n, data: () => server.data, refresh: async () => {}, load: async () => server.data,
    copies: { has: uri => cache.has(uri), read: async uri => cache.get(uri)!, write: async () => {}, drop: () => {}, put: () => {}, also: () => {} },
    change: async ({ id, draft }) => {
      server.files.push(...draft!.attachments!.map(file => 'bytes' in file ? new TextDecoder().decode(file.bytes) : 'known'));
      const { attachments: _, ...words } = draft!;
      server.data = { ...server.data, attention: server.data.attention.map(item => item.id !== id ? item
        : { ...item, revision: 6, draft: { ...item.draft!, ...words, attachments: [{ id: 's1', name: 'plan.pdf', mime: 'application/pdf', size: 6 }] } }) };
      return server.data;
    } });
  return { ...made, server };
}
const words = (item: AttentionItem, summary: string, files?: Draft['files']): Draft => ({ ...reviewDraft(item.draft!, box.email), summary, ...(files ? { files } : {}) });

test('an edit, typed text and the files of both are still there when the first answer was faster than the phone', async () => {
  const [one, two] = [request(10), request(11)];
  const device = phone();
  await device.before(shelf => {
    const app = edits({ shelf: () => shelf }, account(one, two));
    app.save(approvalEdit(one, words(one, 'See you at noon.'), [{ name: 'plan.pdf', mime: 'application/pdf', bytes: bytes('A plan') }]));
    app.keep(two, { item: two, box, base: two, next: words(two, 'Half a sentence', [{ uri: 'cache/one/photo.jpg', name: 'photo.jpg', mime: 'image/jpeg', size: 7 }] as unknown as Draft['files']) });
  });
  const kinds = () => [...device.files.keys()].map(name => name.split('-')[0]).filter(kind => kind !== 'copy').sort();
  assert.deepEqual(kinds(), ['file', 'file', 'typed', 'typed']);

  const app = await device.late();
  const now = edits(app, account(one, two));
  let drawn = 0;
  now.subscribe(() => { drawn++; });
  void now.tidy(now.server.data);
  // The page of the other one opens and closes. Nothing was typed there.
  now.keep(two, undefined);
  await app.answer();
  await app.store.flush();
  assert.deepEqual(kinds(), ['file', 'file', 'typed', 'typed']);
  assert.ok(drawn);
  assert.equal(now.view(now.server.data).attention[0].draft!.body, 'See you at noon.');
  assert.equal(app.shelf().get<RequestTyping>('typed/' + requestKey(two))?.next.summary, 'Half a sentence');
  now.start();
  await settle();
  assert.deepEqual([now.server.data.attention[0].draft!.body, now.server.files], ['See you at noon.', ['A plan']]);
  // The next answer takes away what nobody needs any more, and only that.
  await now.tidy(now.server.data);
  await app.store.flush();
  assert.deepEqual(kinds(), ['file', 'typed']);
});

test('text that was typed in a draft is saved once the phone says so, unless somebody has typed another one', async () => {
  const draft = (id: string): Opened => ({ id, mailboxId: inbox, mailbox: box.email, version: 'v1', writtenAt: null, from: box.email, replyTo: [], to: ['sam@example.com'], cc: [], bcc: [], subject: 'Friday',
    text: 'See you at ten.', attachments: [], edit: { body: 'See you at ten.', signature: null, quote: null }, canEdit: true, canDiscard: true, canSend: true, held: false, unconfirmed: false, again: null, earlier: false });
  const typing = (id: string, summary: string): Typing => ({ opened: draft(id), next: { ...fieldsOf(draft(id)), summary } });
  const key = (id: string) => 'typed/' + typingKey(draft(id));
  const screen = { open: () => {}, asked: () => {}, feel: () => {} };
  async function late() {
    const device = phone();
    await device.before(shelf => { for (const id of ['d1', 'd2', 'd3']) shelf.set(key(id), typing(id, 'From before, ' + id)); });
    const app = await device.late();
    const saved: string[] = [];
    const store = { get: () => ({ away: new Set() }), saved: () => {}, pause: () => new Promise(() => {}),
      edit: async (base: Opened, { body }: { body: string }) => { saved.push(base.id + ': ' + body); return { status: 'saved', draft: { ...base, version: 'v2', text: body, edit: { ...base.edit, body } } }; } } as unknown as DraftStore;
    return { app, saved, outbox: createDraftsOutbox(store, createUndo(), { kept: within(app.shelf(), 'typed/') }) };
  }

  const { app, saved, outbox } = await late();
  outbox.start(screen);
  // Two of them open before that. In one of them somebody types.
  const [looked, typed] = ['d2', 'd3'].map(id => outbox.text(draft(id), draft(id))!);
  looked.refreshed({ status: 'ok', draft: draft('d2') }, 'v1');
  typed.type(next => ({ ...next, summary: 'Typed since' }));
  outbox.leave(looked);
  await settle();
  assert.deepEqual(saved, []);
  await app.answer();
  assert.deepEqual(saved, ['d1: From before, d1', 'd2: From before, d2']);
  outbox.leave(typed);
  await settle();
  await app.store.flush();
  assert.deepEqual([saved.slice(2), app.shelf().all('typed/')], [['d3: Typed since'], []]);

  // Behind the lock nothing is asked, until somebody is back.
  const locked = await late();
  await locked.app.answer();
  assert.deepEqual(locked.saved, []);
  locked.outbox.start(screen);
  await settle();
  assert.equal(locked.saved.length, 3);
});

test('a message to us that was half written is in its form, unless another one was begun', async () => {
  const device = phone();
  await device.before(shelf => shelf.set('typed/' + supportKey, { topic: 'billing', message: 'I was wondering' }));
  for (const [begun, expected] of [['', 'I was wondering'], ['Hello', 'Hello']]) {
    const app = await device.late();
    const form = createSupportForm(() => 'one', within(app.shelf(), 'typed/'));
    let drawn = 0;
    form.subscribe(() => { drawn++; });
    form.edit({ topic: 'other', message: begun });
    drawn = 0;
    await app.answer();
    assert.deepEqual([form.snapshot().message, app.shelf().get<{ message: string }>('typed/' + supportKey)?.message, drawn], [expected, expected, begun ? 0 : 1]);
  }

  const mobile = { version: '1', platform: 'ios', os: '27' };
  // Another one was sent by then. That is what the page goes on saying.
  const app = await device.late();
  const form = createSupportForm(() => 'one', within(app.shelf(), 'typed/'));
  form.edit({ topic: 'other', message: 'Hello' });
  await form.send(async () => ({ reference: 'R1' }), mobile);
  await app.answer();
  assert.deepEqual([form.snapshot().status, form.snapshot().message], ['sent', '']);
});

test('a message to us whose answer was lost keeps its id, and without any message the others still get what is theirs', async () => {
  const mobile = { version: '1', platform: 'ios', os: '27' };
  const asked: unknown[] = [];
  const ask = (reference?: string) => async (_: string, { body }: { body: unknown }) => {
    asked.push((body as { id: string }).id);
    return reference ? { reference } : assert.fail('No answer');
  };
  const device = phone();
  await device.before(async shelf => {
    const form = createSupportForm(() => 'first', within(shelf, 'typed/'));
    form.edit({ topic: 'bug', message: 'It stops' });
    await form.send(ask(), mobile);
  });
  const app = await device.late();
  const form = createSupportForm(() => 'second', within(app.shelf(), 'typed/'));
  await app.answer();
  await form.send(ask('R1'), mobile);
  assert.deepEqual([asked, form.snapshot().status], [['first', 'first'], 'sent']);

  const other = phone();
  await other.before(shelf => outboxOf(shelf).put('request', 'r1', 'A careful edit'));
  const { shelf, answer } = await other.late();
  createSupportForm(() => 'one', within(shelf(), 'typed/'));
  const outbox = outboxOf(shelf());
  await answer();
  assert.deepEqual(waiting(outbox), ['r1: A careful edit']);
});

const place = (tab: string): Place => ({ workspace, at: Date.now(), values: { pages: { index: 0, routes: [{ name: 'Tabs', state: { index: 0, routes: [{ name: tab }] } }] } } });

test('the first screen waits for what the phone has of the workspace, and for where somebody was', async () => {
  const device = phone();
  for (const was of [undefined, place('Drafts')]) {
    await device.before((shelf, store) => { shelf.set('copy/data', account()); store.shelf(owner, '').set(placeKey, was); });
    const { store, shelf } = device.start();
    // With a place to go back to, the workspace was read already. So what it waits for is that place.
    if (was) await shelf().ready;
    const answer = device.slow();
    let shown = false;
    const opening = open(store, owner, person, workspace).then(() => { shown = true; });
    await settle();
    assert.equal(shown, false);
    await answer();
    await opening;
    assert.deepEqual([shelf().get('copy/data'), store.shelf(owner, '').get(placeKey)], [account(), was]);
  }
});

test('another workspace opens with what the phone has of it, without a connection too', async () => {
  const device = phone();
  await device.before(shelf => shelf.set('copy/data', account(request(1))));
  const answer = device.slow();
  const { shelf } = device.start();
  const there = prepare(shelf(), person, workspace, () => assert.fail('nobody has to ask'));
  await settle();
  await answer();
  assert.equal(await there, true);
});

test('a place that comes too late is not gone back to, and never replaces where somebody is now', async () => {
  const device = phone();
  const before = () => device.before((shelf, store) => { shelf.set('copy/data', account()); store.shelf(owner, '').set(placeKey, place('Drafts')); });
  await before();
  const answer = device.slow();
  const app = device.start();
  const mine = app.store.shelf(owner, '');
  const opening = open(app.store, owner, person, workspace);
  await settle();
  await app.patience();
  await opening;
  await answer();
  assert.equal(mine.get(placeKey), undefined);

  // The first screen didn't wait for it, and somebody goes on while it is being taken off the phone.
  await before();
  const { store } = device.start();
  const now = place('Activity');
  const flush = async () => { store.shelf(owner, '').set(placeKey, now); await store.flush(); };
  await open({ ...store, flush }, owner, person, workspace);
  assert.equal(store.shelf(owner, '').get(placeKey), now);
});

test('nothing of somebody who has signed out turns up when the phone says at last what it had', async () => {
  const device = phone();
  await device.before(shelf => { shelf.set('typed/a', 'Hello'); outboxOf(shelf).put('request', 'r1', 'A careful edit'); });
  const app = await device.late();
  const shelf = app.shelf();
  const outbox = outboxOf(shelf);
  const out = app.store.wipe();
  await app.answer();
  await out;
  assert.deepEqual([shelf.all(''), outbox.snapshot(), device.files.size], [[], [], 0]);
});
