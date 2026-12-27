import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileOf, type EditAttachment } from '../src/approval/attachmentProtocol.ts';
import type { Draft } from '../src/approval/fixture.ts';
import { inlineEdit } from '../src/approval/inlineEdit.ts';
import type { Known } from '../src/approval/memory.ts';
import { approvalKey } from '../src/settings/allow.ts';
import { approvalEdit, requestKey, requestShown, reviewDraft, sameVersion, saveEdit, type Unsaved } from '../src/settings/approval.ts';
import type { ActivityEntry, AppData, ApprovalChange, AttentionItem } from '../src/settings/contract.ts';
import { createEdits, returnedText, tellReturned, type RequestTyping } from '../src/settings/edits.ts';
import { createOutbox } from '../src/storage/outbox.ts';
import { createStore } from '../src/storage/store.ts';
import { createUndo } from '../src/ui/undo.ts';

const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve)); };
const box = { id: 'm', email: 'casey@example.com', status: 'active' } as AppData['mailboxes'][0];
const request = (change: Partial<AttentionItem> = {}): AttentionItem => ({
  id: 'r', kind: 'approval', mailboxId: 'm', createdAt: '2026-12-26T10:00:00Z', revision: 5, subject: 'Friday', recipients: ['sam@example.com'], canDecide: true,
  draft: { subject: 'Friday', body: 'See you at ten.', to: ['sam@example.com'], cc: [], bcc: [], sendAt: null, attachments: [], editable: true }, ...change } as AttentionItem);
const account = (attention: AttentionItem[], activity: Partial<ActivityEntry>[] = []): AppData =>
  ({ user: { id: 'casey', email: '' }, workspaceId: 'w', canWrite: true, noDelivery: false, mailboxes: [box], attention, activity }) as unknown as AppData;
const text = (item: AttentionItem | undefined) => item?.draft?.body;
const bytes = (text: string) => new TextEncoder().encode(text);
/** A file as the server names it: by its place in one version of a request. */
const inFile = (place: number, name: string, size = 3) => ({ id: 'server-' + place, name, mime: 'text/plain', size });

/** A phone, its server, and the app opened on it as often as needed. */
function setup(first = account([request()])) {
  const store = createStore();
  const shelf = () => store.shelf('staging:casey', 'w');
  const server = {
    /** What the account really is. */
    truth: first,
    /** What the app last read, and whether it reads again when it is asked to. */
    seen: first as AppData | undefined, reads: true,
    online: true, refuse: undefined as { status: number; reason?: string } | undefined,
    /** Holds every change until the test lets it go. */
    hold: undefined as Promise<void> | undefined, lost: false,
    /** What somebody else does right after a change. */
    meanwhile: undefined as (() => void) | undefined, asked: [] as ApprovalChange[], loads: 0,
  };
  const reload = async () => { if (server.online && server.reads) server.seen = server.truth; };
  /** Every file that is there already is named as this version has it. */
  const knows = ({ draft }: ApprovalChange, item: AttentionItem) => (draft!.attachments ?? []).every(file =>
    !('id' in file) || item.draft!.attachments!.some(own => JSON.stringify(own) === JSON.stringify(file)));
  /** What the server does with an edit. */
  function write(change: ApprovalChange) {
    const { attachments, ...draft } = change.draft!;
    const files = attachments?.map((file: EditAttachment, i) => inFile(i, file.name, 'id' in file ? file.size : file.bytes.length));
    server.truth = { ...server.truth, attention: server.truth.attention.map(item => item.id !== change.id ? item : { ...item, revision: item.revision + (item.saved ? 2 : 1), subject: draft.subject,
      recipients: draft.to, ...(item.edit ? { edit: { ...item.edit, body: draft.body } } : {}),
      draft: { ...item.draft!, ...draft, body: item.edit ? item.draft!.body.replace(item.edit.body, draft.body) : draft.body, attachments: files ?? item.draft!.attachments } }) };
  }
  const refused = (answer: { status: number; reason?: string }) => Object.assign(new Error('Refused'), answer);
  const reach = () => { if (!server.online) throw new Error('No connection'); };
  async function load() {
    server.loads++;
    reach();
    return server.truth;
  }
  async function change(change: ApprovalChange) {
    assert.equal(Number.isInteger(change.revision), true, 'the server knows whole numbers only');
    reach();
    server.asked.push(change);
    await server.hold;
    if (server.refuse) throw refused(server.refuse);
    const item = server.truth.attention.find(item => item.id === change.id);
    if (item?.revision !== change.revision) throw refused({ status: 409 });
    if (!knows(change, item)) throw refused({ status: 400 });
    write(change);
    server.meanwhile?.();
    if (server.lost) { server.lost = false; throw new Error('No connection'); }
    return server.truth;
  }
  let files = 0;
  /** Where the form and the viewer read what somebody added. The phone may empty it. */
  const cache = new Map<string, Uint8Array>();
  const read: string[] = [];
  /** What is in the files that the phone can show without asking for them, by their key. */
  const opened = new Map<string, string>();
  const copies = {
    has: (uri: string) => cache.has(uri), drop: (uri: string) => { cache.delete(uri); },
    async read(uri: string) { read.push(uri); await undefined; return cache.get(uri) ?? assert.fail('gone'); },
    async write(uri: string, bytes: Uint8Array) { cache.set(uri, bytes); },
    put(key: string, _: string, bytes: Uint8Array) { opened.set(key, new TextDecoder().decode(bytes)); },
    also(from: string, to: string) { if (opened.has(from) && !opened.has(to)) opened.set(to, opened.get(from)!); },
  };
  return {
    server, shelf, write, reload, cache, read, opened,
    typed: () => shelf().get<RequestTyping>('typed/' + requestKey(request())),
    type: (typing: RequestTyping | undefined) => shelf().set('typed/' + requestKey(request()), typing),
    start() {
      const timers = new Map<number, () => void>();
      let next = 0;
      const outbox = createOutbox(shelf(), { clock: { set: run => { timers.set(++next, run); return next; }, clear: timer => { timers.delete(timer as number); } } });
      const edits = createEdits({ shelf: shelf(), outbox, copies, name: () => 'n' + ++files, data: () => server.seen, refresh: reload, load, change });
      const stop = edits.start();
      const shown = () => edits.view(server.seen!).attention.find(item => item.id === 'r');
      return { ...edits, outbox, stop, shown,
        /** The next moment it tries again by itself. */
        async tick() { await settle(); for (const [id, run] of [...timers]) { timers.delete(id); run(); } await settle(); },
        /** Exactly as the page of a request saves. */
        async save(next: Partial<Draft>, uploads?: EditAttachment[], opened = shown()!, base = opened) {
          const result = await saveEdit({ opened, base }, { ...reviewDraft(opened.draft!, box.email), ...next }, uploads, {
            now: shown, act: async change => edits.save(change), refusal: () => ({ status: 403 }), reload });
          if ('saved' in result) edits.keep(opened, undefined);
          return result;
        } };
    },
  };
}

test('the page shows what was saved at once, and the server gets it as a change of the version it was made from', async () => {
  const phone = setup();
  phone.server.online = false;
  const app = phone.start();
  const before = app.view(phone.server.seen!);
  assert.equal(before, phone.server.seen);
  const result = await app.save({ title: 'Saturday', summary: 'See you at eleven.', recipient: 'sam@example.com, kim@example.com' });
  assert.ok('saved' in result);
  const item = app.shown()!;
  assert.deepEqual([item.subject, text(item), item.recipients], ['Saturday', 'See you at eleven.', ['sam@example.com', 'kim@example.com']]);
  // Until the server has it nothing can be decided about it: it refuses a number that isn’t whole.
  assert.ok(item.revision > 5 && item.revision < 6 && !Number.isInteger(item.revision));
  assert.equal(result.saved.revision, item.revision);
  assert.equal(app.known(item).revision, 5);
  // The account itself is untouched, and nothing is drawn again while nothing changes.
  assert.equal(text(phone.server.seen!.attention[0]), 'See you at ten.');
  assert.equal(app.view(phone.server.seen!), app.view(phone.server.seen!));

  phone.server.online = true;
  await app.tick();
  assert.deepEqual(phone.server.asked.map(({ revision, action, draft }) => [revision, action, draft!.body]), [[5, 'edit', 'See you at eleven.']]);
  // Its answer says it all.
  assert.deepEqual([app.outbox.snapshot(), phone.server.loads], [[], 0]);
  // For whoever looks at it nothing happened, and a decision names the server’s number.
  assert.deepEqual([app.shown()!.revision, text(app.shown())], [item.revision, 'See you at eleven.']);
  assert.equal(app.known(app.shown()!).revision, 6);
  // A notification only knows the server’s number.
  assert.equal(app.here({ ...request(), revision: 6 }).revision, item.revision);
  assert.equal(phone.typed(), undefined);
});

test('a held mailbox draft with files advances through the claim and the edit before a decision', async () => {
  const phone = setup(account([request({ saved: true, files: [{ name: 'plan.png', bytes: 3 }] })]));
  const app = phone.start();
  await app.save({ summary: 'New time' });
  const written = app.shown()!;
  await settle();
  assert.deepEqual([app.returned(), app.outbox.snapshot(), phone.server.loads], [[], [], 0]);
  assert.equal((await app.arrived(written))?.revision, 7);
  assert.equal(text(app.shown()), 'New time');
});

test('a notification about words that were edited here is about the page that shows them', async () => {
  const phone = setup();
  const app = phone.start();
  const before = approvalKey(app.shown()!);
  await app.save({ summary: 'See you at eleven.' });
  const page = approvalKey(app.shown()!);
  // The server doesn't have it yet, so a notification is about what the edit was made from. The words on the page are
  // this person's own, not somebody else's change.
  assert.ok(sameVersion(page, before, app.here));
  await settle();
  // A reminder names the version that the server has now.
  const reminder = approvalKey(phone.server.seen!.attention[0]);
  assert.deepEqual([before.revision, reminder.revision, page.revision], [5, 6, app.shown()!.revision]);
  assert.ok(sameVersion(page, reminder, app.here) && sameVersion(reminder, page, app.here));
  // A page that another notification opened has that number too.
  assert.ok(sameVersion(reminder, { ...reminder }, app.here));
  // What came before, what comes after it and another request are not on that page.
  for (const other of [before, { ...reminder, revision: 7 }]) assert.ok(!sameVersion(page, other, app.here), JSON.stringify(other));
  for (const other of [{ id: 'other' }, { mailboxId: 'other' }, { createdAt: '2026-01-01T00:00:00Z' }])
    assert.ok(!sameVersion(reminder, { ...reminder, ...other }), JSON.stringify(other));
});

test('an edit of an edit goes after the first one, and only once', async () => {
  const phone = setup();
  const app = phone.start();
  let go = () => {};
  phone.server.hold = new Promise(resolve => { go = resolve; });
  await app.save({ summary: 'One' });
  await settle();
  const first = app.shown()!.revision;
  await app.save({ summary: 'Two' });
  await app.save({ summary: 'Three' });
  assert.equal(text(app.shown()), 'Three');
  assert.ok(app.shown()!.revision > first && app.shown()!.revision < 6);
  go();
  await settle();
  assert.deepEqual(phone.server.asked.map(({ revision, draft }) => [revision, draft!.body]), [[5, 'One'], [6, 'Three']]);
  assert.equal(app.known(app.shown()!).revision, 7);
  assert.equal(text(phone.server.truth.attention[0]), 'Three');
});

test('what stands around the words of a saved draft stays where it was', async () => {
  const held = request({ edit: { body: 'See you at ten.', signature: 'Casey', quote: '> When?' } as AttentionItem['edit'],
    draft: { ...request().draft!, body: 'See you at ten.\n\nCasey\n\n> When?' } });
  const phone = setup(account([held]));
  phone.server.online = false;
  const app = phone.start();
  await app.save({ summary: 'See you at noon.' });
  assert.equal(text(app.shown()), 'See you at noon.\n\nCasey\n\n> When?');
  assert.equal(app.shown()!.edit!.body, 'See you at noon.');
  phone.server.online = true;
  await app.tick();
  assert.equal(phone.server.asked[0].draft!.body, 'See you at noon.');
  assert.equal(text(phone.server.truth.attention[0]), 'See you at noon.\n\nCasey\n\n> When?');
});

test('a request that was changed elsewhere shows as it is, and the text comes back to its form', async () => {
  const phone = setup();
  phone.server.online = false;
  const app = phone.start();
  await app.save({ summary: 'Mine' });
  phone.write(approvalEdit(request(), { ...reviewDraft(request().draft!, ''), summary: 'Theirs' }));
  phone.server.online = true;
  await phone.reload();
  // Not told yet: it still shows what this person saved.
  assert.equal(text(app.shown()), 'Mine');
  const page = app.shown()!;
  await app.tick();
  assert.deepEqual([text(app.shown()), app.shown()!.revision], ['Theirs', 6]);
  assert.equal(phone.server.asked.length, 0);
  const typing = phone.typed()!;
  assert.deepEqual([typing.why, typing.next.summary, typing.item.revision, typing.base.revision], ['changed', 'Mine', 5, 6]);
  assert.deepEqual(app.returned(), [typing]);
  // The page that showed it moves on to the version that is there, and says so.
  assert.deepEqual(requestShown(app.view(phone.server.seen!).attention, app.here(page)), { item: app.shown(), moved: true });
  // Told once, the next save goes to it.
  assert.ok('saved' in await app.save(typing.next, undefined, typing.item, typing.base));
  await settle();
  assert.deepEqual(phone.server.asked.map(({ revision, draft }) => [revision, draft!.body]), [[6, 'Mine']]);
});

test('every refusal has its reason, and text typed meanwhile is what comes back', async () => {
  for (const [refuse, why] of [[{ status: 403 }, 'locked'], [{ status: 400 }, 'invalid'], [{ status: 409, reason: 'draft_gone' }, 'draft_gone']] as [{ status: number; reason?: string }, Unsaved][]) {
    const phone = setup();
    phone.server.refuse = refuse;
    const app = phone.start();
    await app.save({ summary: 'Saved' });
    const opened = app.shown()!;
    phone.type({ item: opened, box, base: opened, next: { ...reviewDraft(opened.draft!, box.email), summary: 'Saved, and then some' } });
    await settle();
    assert.deepEqual([phone.typed()!.why, phone.typed()!.next.summary], [why, 'Saved, and then some']);
    assert.equal(text(app.shown()), 'See you at ten.');
  }
  const gone = setup();
  gone.server.online = false;
  const app = gone.start();
  await app.save({ summary: 'Too late' });
  gone.server.truth = account([], [{ ...request(), kind: 'approval', status: 'approved' }] as never);
  gone.server.online = true;
  await gone.reload();
  await app.tick();
  assert.equal(gone.typed()!.why, 'gone');
});

test('nobody gets a text back because the app knew something old', async () => {
  // The phone thinks that the request has gone. Only the server can say so.
  const phone = setup();
  phone.server.online = false;
  const app = phone.start();
  await app.save({ summary: 'Mine' });
  phone.server.seen = account([]);
  phone.server.reads = false;
  await app.tick();
  assert.deepEqual([phone.server.asked.length, app.returned(), app.outbox.snapshot().length], [0, [], 1]);
  phone.server.online = true;
  await app.tick();
  assert.deepEqual([text(phone.server.truth.attention[0]), app.returned()], ['Mine', []]);

  // Saved in an earlier run that never heard about it, and the app opens with what it had before that.
  const again = setup();
  const closed = again.start();
  again.server.lost = true;
  await closed.save({ summary: 'Once' });
  await settle();
  closed.stop();
  again.server.reads = false;
  const reopened = again.start();
  await settle();
  assert.deepEqual([reopened.outbox.snapshot(), reopened.returned()], [[], []]);
  assert.equal(again.server.truth.attention[0].revision, 6);
});

test('a page never goes back to the words from before the save, whenever the app reads again', async () => {
  const phone = setup();
  phone.server.reads = false;
  const app = phone.start();
  await app.save({ summary: 'One' });
  await settle();
  assert.deepEqual([app.outbox.snapshot(), text(phone.server.seen!.attention[0])], [[], 'See you at ten.']);
  assert.equal(text(app.shown()), 'One');
  // And the next save is about the version that is there now.
  await app.save({ summary: 'Two' });
  await settle();
  assert.deepEqual(phone.server.asked.map(({ revision }) => revision), [5, 6]);
  assert.deepEqual([text(app.shown()), app.returned()], ['Two', []]);
  phone.server.reads = true;
  await phone.reload();
  assert.deepEqual([text(app.shown()), app.known(app.shown()!).revision], ['Two', 7]);
});

test('no answer means later, and a server in trouble gives the text back only after a while', async () => {
  const phone = setup();
  const app = phone.start();
  phone.server.online = false;
  await app.save({ summary: 'Mine' });
  for (let i = 0; i < 20; i++) await app.tick();
  assert.equal(app.outbox.snapshot().length, 1);
  phone.server.online = true;
  phone.server.refuse = { status: 503 };
  await app.tick();
  assert.equal(phone.typed(), undefined);
  for (let i = 0; i < 7; i++) await app.tick();
  assert.equal(phone.typed()!.why, 'unknown');
});

test('an app that was closed shows and delivers what was saved in it', async () => {
  const phone = setup();
  phone.server.online = false;
  const closed = phone.start();
  await closed.save({ summary: 'Saved yesterday' });
  const { revision } = closed.shown()!;
  closed.stop();
  const app = phone.start();
  assert.deepEqual([text(app.shown()), app.shown()!.revision], ['Saved yesterday', revision]);
  phone.server.online = true;
  await app.tick();
  assert.equal(text(phone.server.truth.attention[0]), 'Saved yesterday');
  app.stop();
  // Also the number, for the page that was open.
  assert.equal(phone.start().shown()!.revision, revision);
});

test('a save whose answer was lost is not made twice, and nobody hears that something changed', async () => {
  const phone = setup();
  const app = phone.start();
  phone.server.lost = true;
  await app.save({ summary: 'Once' });
  await settle();
  assert.equal(app.outbox.snapshot().length, 1);
  await phone.reload();
  await app.tick();
  assert.equal(phone.server.asked.length, 1);
  assert.deepEqual([app.outbox.snapshot(), app.returned(), app.known(app.shown()!).revision], [[], [], 6]);
});

test('saved again after a lost answer: the server gets both in order, and a decision goes to the last words', async () => {
  for (const closed of [false, true]) {
    const phone = setup();
    let app = phone.start();
    phone.server.lost = true;
    await app.save({ summary: 'One' });
    await settle();
    assert.deepEqual([text(phone.server.truth.attention[0]), app.outbox.snapshot().length], ['One', 1]);
    phone.server.online = false;
    if (closed) { app.stop(); app = phone.start(); }
    await app.save({ summary: 'Two' });
    const decided = app.arrived(app.shown()!);
    await app.tick();
    assert.equal(text(app.shown()), 'Two');
    phone.server.online = true;
    await phone.reload();
    await app.tick();
    assert.deepEqual([text(phone.server.truth.attention[0]), text(app.shown()), app.returned(), app.outbox.snapshot()], ['Two', 'Two', [], []]);
    assert.deepEqual(phone.server.asked.map(({ revision, draft }) => [revision, draft!.body]), [[5, 'One'], [6, 'Two']]);
    const item = await decided;
    assert.deepEqual([item?.revision, text(item)], [7, 'Two']);
  }
});

test('saved again after a lost answer, and changed by somebody else: the last text comes back', async () => {
  const phone = setup();
  const app = phone.start();
  phone.server.lost = true;
  await app.save({ summary: 'One' });
  await settle();
  phone.server.online = false;
  await app.save({ summary: 'Two' });
  const [item] = phone.server.truth.attention;
  phone.write(approvalEdit(item, { ...reviewDraft(item.draft!, ''), summary: 'Theirs' }));
  phone.server.online = true;
  await phone.reload();
  await app.tick();
  assert.deepEqual([text(phone.server.truth.attention[0]), text(app.shown()), phone.server.asked.length], ['Theirs', 'Theirs', 1]);
  assert.deepEqual(app.returned().map(({ why, next }) => [why, next.summary]), [['changed', 'Two']]);
});

test('a decision waits for the words it is about, and never goes to others', async () => {
  const phone = setup();
  phone.server.online = false;
  const app = phone.start();
  assert.equal(await app.arrived(request()).then(item => item!.revision), 5);
  await app.save({ summary: 'Mine' });
  const item = app.shown()!;
  let words: AttentionItem | undefined | 'none yet' = 'none yet';
  void app.arrived(item).then(value => { words = value; });
  await app.tick();
  assert.equal(words, 'none yet');
  phone.server.online = true;
  await app.tick();
  assert.deepEqual([(words as unknown as AttentionItem).revision, text(words as unknown as AttentionItem)], [6, 'Mine']);
  // Known by now, so nobody waits.
  assert.equal((await app.arrived(item))!.revision, 6);

  // The server didn’t take them.
  phone.server.refuse = { status: 409, reason: 'locked' };
  await app.save({ summary: 'Never there' });
  const refused = app.arrived(app.shown()!);
  await settle();
  assert.equal(await refused, undefined);

  // Changed once more since.
  phone.server.refuse = undefined;
  phone.server.online = false;
  await app.save({ summary: 'Older' });
  const older = app.arrived(app.shown()!);
  await app.save({ summary: 'Newer' });
  assert.equal(await older, undefined);
});

test('files that were added stay on the phone until the server has them', async () => {
  const phone = setup();
  phone.server.online = false;
  const app = phone.start();
  const upload = { name: 'notes.txt', mime: 'text/plain', bytes: bytes('Some notes') };
  await app.save({ attachments: ['notes.txt'] }, [upload]);
  const [file] = app.shown()!.draft!.attachments!;
  assert.deepEqual({ ...file, id: '' }, { id: '', name: 'notes.txt', mime: 'text/plain', size: 10 });
  assert.deepEqual(await app.file(file), bytes('Some notes'));
  assert.equal(app.file({ ...file, id: 'server-1' }), undefined);
  // What is queued names the file only.
  assert.deepEqual(app.outbox.snapshot().map(({ value }) => (value as { change: ApprovalChange }).change.draft!.attachments), [[file]]);
  await app.tidy(phone.server.seen!);
  // An edit of the edit keeps it, without picking it again.
  await app.save({ summary: 'With notes' }, [file]);
  phone.server.online = true;
  await app.tick();
  assert.deepEqual(phone.server.asked[0].draft!.attachments, [upload]);
  assert.deepEqual(app.shown()!.draft!.attachments, [{ id: 'server-0', name: 'notes.txt', mime: 'text/plain', size: 10 }]);
  await app.tidy(phone.server.seen!);
  assert.equal(await app.file(file), undefined);
});

test('a second edit names a file as the server does, once it has it', async () => {
  const phone = setup();
  const app = phone.start();
  let go = () => {};
  phone.server.hold = new Promise(resolve => { go = resolve; });
  await app.save({ attachments: ['notes.txt'] }, [{ name: 'notes.txt', mime: 'text/plain', bytes: bytes('abc') }]);
  await settle();
  await app.save({ summary: 'More' }, app.shown()!.draft!.attachments);
  go();
  await settle();
  assert.deepEqual(phone.server.asked[1].draft!.attachments, [{ id: 'server-0', name: 'notes.txt', mime: 'text/plain', size: 3 }]);
});

test('files in another order, and a new one that looks like the one it replaces, are not mixed up by the next edit', async () => {
  const names = ['a.txt', 'b.txt', 'c.txt'];
  const like = { name: 'a.txt', mime: 'text/plain', bytes: bytes('xyz') };
  /** `make` saves the edits, and none of them has arrived when it is done. */
  async function sent(first: AttentionItem, make: (app: ReturnType<ReturnType<typeof setup>['start']>) => Promise<void>) {
    const phone = setup(account([first]));
    const app = phone.start();
    let go = () => {};
    phone.server.hold = new Promise(resolve => { go = resolve; });
    await make(app);
    go();
    await settle();
    assert.deepEqual([app.returned(), app.outbox.snapshot()], [[], []]);
    return phone.server.asked.map(({ draft }) => draft!.attachments?.map(file => 'id' in file ? file.id + ' ' + file.name : new TextDecoder().decode(file.bytes)));
  }
  // Three files are added. Then one of them is replaced, and then the text is changed.
  assert.deepEqual(await sent(request(), async app => {
    await app.save({ attachments: names }, names.map(name => ({ ...like, name, bytes: bytes('abc') })));
    await settle();
    const [, b, c] = app.shown()!.draft!.attachments!;
    await app.save({ attachments: ['c.txt', 'a.txt', 'b.txt'] }, [c, like, b]);
    await app.save({ summary: 'More' }, app.shown()!.draft!.attachments);
  }), [['abc', 'abc', 'abc'], ['server-2 c.txt', 'xyz', 'server-1 b.txt']]);
  // The first edit leaves the files alone.
  assert.deepEqual(await sent(request(), async app => {
    await app.save({ summary: 'One' });
    await settle();
    await app.save({ attachments: ['a.txt'] }, [like]);
  }), [undefined, ['xyz']]);
  // The request had them already.
  const files = names.map((name, i) => inFile(i, name));
  assert.deepEqual(await sent(request({ draft: { ...request().draft!, attachments: files } }), async app => {
    await app.save({ attachments: ['c.txt', 'a.txt', 'b.txt'] }, [files[2], like, files[1]]);
    await settle();
    await app.save({ summary: 'More' }, app.shown()!.draft!.attachments);
  }), [['server-2 c.txt', 'xyz', 'server-1 b.txt'], ['server-0 c.txt', 'server-1 a.txt', 'server-2 b.txt']]);
});

test('without one of its files a request has the others under new ids, and the edit after that finds them', async () => {
  const names = ['a.txt', 'b.txt', 'c.txt'];
  const files = names.map((name, i) => inFile(i, name));
  // The answer of the first one is lost, or it is on its way while the second one is made.
  for (const lost of [true, false]) {
    const phone = setup(account([request({ draft: { ...request().draft!, attachments: files } })]));
    const app = phone.start();
    let go = () => {};
    if (lost) phone.server.lost = true; else phone.server.hold = new Promise(resolve => { go = resolve; });
    await app.save({ attachments: ['b.txt', 'c.txt'] }, files.slice(1));
    await settle();
    await app.save({ summary: 'Without the first' }, app.shown()!.draft!.attachments);
    go();
    await phone.reload();
    await app.tick();
    assert.deepEqual(app.outbox.snapshot(), []);
    if (lost) {
      // A peer can replace a file with an identically named one while the answer is missing.
      assert.deepEqual(app.returned().map(({ why, next }) => [why, next.summary]), [['changed', 'Without the first']]);
      assert.equal(text(phone.server.truth.attention[0]), text(request()));
    } else {
      assert.deepEqual([app.returned(), text(phone.server.truth.attention[0])], [[], 'Without the first']);
    }
    assert.deepEqual(app.shown()!.draft!.attachments, [inFile(0, 'b.txt'), inFile(1, 'c.txt')]);
  }

  // It arrived while the form was open, so what is saved now still has the old ids.
  const phone = setup(account([request({ draft: { ...request().draft!, attachments: files } })]));
  const app = phone.start();
  await app.save({ attachments: ['b.txt', 'c.txt'] }, files.slice(1));
  const opened = app.shown()!;
  await settle();
  assert.deepEqual(app.shown()!.draft!.attachments, [inFile(0, 'b.txt'), inFile(1, 'c.txt')]);
  await app.save({ summary: 'Without the first' }, opened.draft!.attachments, app.shown());
  await settle();
  assert.deepEqual([app.returned(), text(phone.server.truth.attention[0])], [[], 'Without the first']);

  // So does one from this phone that the server has by now, and the phone no longer.
  await app.save({ attachments: ['b.txt', 'new.txt'] }, [inFile(0, 'b.txt'), { name: 'new.txt', mime: 'text/plain', bytes: bytes('New') }]);
  const added = app.shown()!.draft!.attachments!;
  await settle();
  await app.tidy(phone.server.seen!);
  assert.equal(await app.file(added[1]), undefined);
  await app.save({ summary: 'With a new one' }, added, app.shown());
  await settle();
  assert.deepEqual([app.returned(), text(phone.server.truth.attention[0])], [[], 'With a new one']);
  assert.deepEqual(phone.server.asked.at(-1)!.draft!.attachments, [inFile(0, 'b.txt'), inFile(1, 'new.txt')]);
});

test('a file that was opened or added here is there at once in the next version, and never another one', async () => {
  const files = ['a.txt', 'b.txt', 'c.txt'].map((name, i) => inFile(i, name));
  const fresh = { name: 'new.txt', mime: 'text/plain', bytes: bytes('New') };
  function start() {
    const phone = setup(account([request({ draft: { ...request().draft!, attachments: files } })]));
    for (const { id, name } of files) phone.opened.set(fileOf(approvalKey(request()), id), 'What was in ' + name);
    const app = phone.start();
    /** What the page can show of each file without asking for it. */
    const seen = () => {
      const { draft, ...item } = app.shown()!;
      return draft!.attachments!.map(({ id, name }) => [name, phone.opened.get(fileOf(app.known(approvalKey(item)), id))]);
    };
    // One goes, one comes, and all of them have another place.
    return { phone, app, seen, save: () => app.save({ attachments: ['c.txt', 'new.txt', 'b.txt'] }, [files[2], fresh, files[1]]) };
  }
  const all = [['c.txt', 'What was in c.txt'], ['new.txt', 'New'], ['b.txt', 'What was in b.txt']];
  const none = all.map(([name]) => [name, undefined]);
  {
    const { phone, app, seen, save } = start();
    await save();
    assert.deepEqual(seen(), all);
    // Saved once more, before the server had the first one.
    await app.save({ summary: 'More' }, app.shown()!.draft!.attachments);
    assert.deepEqual(seen(), all);
    await settle();
    assert.deepEqual([phone.server.asked.length, app.outbox.snapshot(), seen()], [2, [], all]);
  }
  // Names and sizes say nothing about what is in a file. After each of these it can be somebody else's.
  const same = { ...request(), draft: { ...request().draft!, attachments: files } };
  const theirs = approvalEdit(same, { ...reviewDraft(same.draft, ''), attachments: ['c.txt', 'new.txt', 'b.txt'] }, [files[2], fresh, files[1]]);
  for (const way of ['lost', 'before', 'after'] as const) {
    const { phone, app, seen, save } = start();
    if (way === 'lost') phone.server.lost = true;
    if (way === 'before') phone.server.online = false;
    if (way === 'after') phone.server.meanwhile = () => { phone.write(theirs); };
    await save();
    await settle();
    if (way === 'before') { phone.write(theirs); phone.server.online = true; }
    await phone.reload();
    await app.tick();
    assert.deepEqual([app.outbox.snapshot(), app.returned().map(({ why }) => why), seen()], [[], ['changed'], none], way);
    assert.equal(app.known(app.shown()!).revision, phone.server.truth.attention[0].revision);
    assert.equal(phone.typed()!.next.summary, text(request()));
  }
});

test('files that can’t be changed are the same ones in the next version', async () => {
  const { attachments: _, ...draft } = request().draft!;
  const phone = setup(account([request({ draft, files: [{ name: 'plan.png', bytes: 3 }, { name: 'map.png', bytes: 3 }] })]));
  phone.opened.set(fileOf(approvalKey(request()), 1), 'The map');
  const app = phone.start();
  await app.save({ summary: 'Mine' });
  await settle();
  const key = app.known(approvalKey(app.shown()!));
  assert.deepEqual([key.revision, phone.opened.get(fileOf(key, 0)), phone.opened.get(fileOf(key, 1))], [6, undefined, 'The map']);
});

test('a file that came back with its text goes along when that is saved again', async () => {
  const phone = setup();
  phone.server.online = false;
  const app = phone.start();
  const notes = { name: 'notes.txt', mime: 'text/plain', bytes: bytes('Some notes') };
  await app.save({ summary: 'With notes', attachments: ['notes.txt'] }, [notes]);
  phone.write(approvalEdit(request(), { ...reviewDraft(request().draft!, ''), summary: 'Theirs' }));
  phone.server.online = true;
  await phone.reload();
  await app.tick();
  const { item, base, next, files } = phone.typed()!;
  await app.save(next, files, item, base);
  await settle();
  assert.deepEqual(phone.server.asked.map(({ revision, draft }) => [revision, draft!.body, draft!.attachments]), [[6, 'With notes', [notes]]]);
});

test('a request whose files the server doesn’t list is saved without a word about them', async () => {
  const { attachments: _, ...draft } = request().draft!;
  const phone = setup(account([request({ draft })]));
  const app = phone.start();
  await app.save({ summary: 'Mine' });
  await settle();
  assert.deepEqual([text(phone.server.truth.attention[0]), 'attachments' in phone.server.asked[0].draft!], ['Mine', false]);
});

test('a file that is gone from the phone is said to be, and the rest comes back', async () => {
  const phone = setup();
  phone.server.online = false;
  const app = phone.start();
  await app.save({ summary: 'Both', attachments: ['a.txt', 'b.txt'] }, ['a.txt', 'b.txt'].map(name => ({ name, mime: 'text/plain', bytes: bytes(name) })));
  const [a, b] = app.shown()!.draft!.attachments!;
  await phone.shelf().onlyFiles(() => ['file/' + b.id.slice('local:'.length)]);
  phone.server.online = true;
  await app.tick();
  const typing = phone.typed()!;
  assert.deepEqual([typing.why, typing.next.summary, typing.next.attachments, typing.files], ['unknown', 'Both', ['a.txt', 'b.txt'], [b]]);
  assert.ok(a.id !== b.id);
  // Also what came back is still needed.
  await app.tidy(phone.server.seen!);
  assert.ok(await app.file(b));
});

test('an upgrade preserves a dismissed manual conflict until the reviewer explicitly retries', async () => {
  const item = request();
  const base = request({ revision: 6, draft: { ...item.draft!, body: 'Their version' } });
  const phone = setup(account([base]));
  const original = reviewDraft(item.draft!, box.email);
  const next = { ...original, summary: 'Mine' };
  phone.type({ item, box, base, next });
  const app = phone.start();
  const restored = phone.typed()!;
  assert.deepEqual(restored, { item, box, base, next, blocked: 'changed' });
  assert.deepEqual(app.returned(), [], 'the old error is not announced again');
  const writer = inlineEdit(original, restored.next, restored.blocked);
  const save = async (draft: Draft) => {
    const result = await app.save(draft, undefined, restored.item, restored.base);
    return 'saved' in result ? approvalKey(result.saved) : result.why;
  };
  assert.equal(await writer.flush(save), undefined);
  assert.deepEqual(app.outbox.snapshot(), []);
  assert.ok(await writer.flush(save, undefined, true));
  await settle();
  assert.equal(text(phone.server.truth.attention[0]), 'Mine');
  assert.deepEqual(phone.server.asked.map(change => change.revision), [6]);
});

test('late manual conflicts are restored without overriding newer input or existing refusal reasons', () => {
  const item = request();
  const next = { ...reviewDraft(item.draft!, box.email), summary: 'Mine' };
  const typing = { item, base: request({ revision: 6 }), next, box };
  const phone = setup();
  const listeners: ((came: Known) => void)[] = [];
  const shelf = phone.shelf();
  shelf.late = take => listeners.push(take);
  const app = phone.start();
  const came = new Map([['typed/' + requestKey(item), typing]]);
  const restore = () => listeners.forEach(take => take({
    get: <T>(key: string) => came.get(key) as T | undefined,
    all: <T>(prefix: string) => [...came].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value as T),
  }));
  phone.type(typing);
  restore();
  assert.equal(phone.typed()?.blocked, 'changed');
  app.keep(item, { ...typing, next: { ...next, summary: 'Newer' } });
  restore();
  assert.equal(phone.typed()?.next.summary, 'Newer');
  assert.equal(phone.typed()?.blocked, undefined);
  app.stop();
  phone.start().stop();
  assert.equal(phone.typed()?.blocked, undefined, 'a newer inline save can advance the base');
  for (const kept of [{ ...typing, why: 'invalid' }, { ...typing, blocked: 'locked' }, { ...typing, base: item }] as RequestTyping[]) {
    phone.type(kept);
    phone.start().stop();
    assert.equal(phone.typed(), kept);
  }
});

test('whoever has been told finds the text in its form, without hearing it again', async () => {
  const phone = setup();
  phone.server.refuse = { status: 400 };
  const app = phone.start();
  await app.save({ summary: 'Mine' });
  await settle();
  const before = app.version();
  app.told(request());
  assert.deepEqual([app.returned(), phone.typed()!.next.summary, app.version()], [[], 'Mine', before + 1]);
  app.told(request());
  assert.equal(app.version(), before + 1);
});

test('typed text stays as long as there is something to save it to, or somebody to tell', () => {
  const typing: RequestTyping = { item: request(), box, base: request(), next: reviewDraft(request().draft!, '') };
  const expired = { ...request(), kind: 'approval', status: 'expired' } as never;
  const check = (typing: RequestTyping, data: AppData, open = false) => {
    const phone = setup();
    const app = phone.start();
    phone.type(typing);
    if (open) app.page(request());
    void app.tidy(data);
    return phone;
  };
  const kept = (...args: Parameters<typeof check>) => !!check(...args).typed();
  assert.equal(kept(typing, account([request({ revision: 9 })])), true);
  assert.equal(kept(typing, account([])), false);
  assert.equal(kept(typing, account([]), true), true);
  assert.equal(kept({ ...typing, why: 'gone' }, account([])), true);
  // It can be put back up for approval, with the text.
  assert.equal(kept(typing, account([], [expired])), true);

  // Somebody did. The text goes along, and one that was saved already says that it isn’t in it.
  const next = request({ id: 'again', createdAt: '2026-12-27T10:00:00Z', revision: 1 });
  for (const why of [undefined, 'gone'] as const) {
    const phone = check({ ...typing, why }, account([next], [{ ...(expired as object), renewedAs: 'again' }]));
    assert.equal(phone.typed(), undefined);
    const moved = phone.shelf().get<RequestTyping>('typed/' + requestKey(next))!;
    assert.deepEqual([moved.item, moved.base, moved.next, moved.why], [next, next, typing.next, why && 'changed']);
  }

  // Not over what somebody has typed there by now.
  const phone = setup();
  const app = phone.start();
  const newer: RequestTyping = { item: next, box, base: next, next: { ...typing.next, summary: 'Typed since' } };
  phone.type(typing);
  phone.shelf().set('typed/' + requestKey(next), newer);
  void app.tidy(account([next], [{ ...(expired as object), renewedAs: 'again' }]));
  assert.deepEqual([phone.typed(), phone.shelf().get('typed/' + requestKey(next))], [undefined, newer]);
});

test('the number of a request goes with the request', async () => {
  const phone = setup();
  const app = phone.start();
  await app.save({ summary: 'Mine' });
  await settle();
  assert.ok(phone.shelf().get('copy/edited'));
  await app.tidy(phone.server.seen!);
  assert.ok(phone.shelf().get('copy/edited'));
  await app.tidy(account([]));
  assert.equal(phone.shelf().get('copy/edited'), undefined);
});

test('a request that nobody here may change any more is not queued', async () => {
  const phone = setup();
  const app = phone.start();
  const opened = app.shown()!;
  phone.server.seen = { ...phone.server.seen!, canWrite: false };
  assert.deepEqual(await app.save({ summary: 'Mine' }, undefined, opened).then(result => 'why' in result && result.why), 'locked');
  assert.deepEqual(app.outbox.snapshot(), []);
});

test('an edit that waited is not sent once nobody here may change the request any more, and its text comes back', async () => {
  for (const change of [{ canWrite: false }, { attention: [request({ canDecide: false })] }]) {
    const phone = setup();
    phone.server.online = false;
    const app = phone.start();
    await app.save({ summary: 'Mine' });
    phone.server.truth = { ...phone.server.truth, ...change };
    phone.server.online = true;
    await phone.reload();
    await app.tick();
    assert.deepEqual([phone.server.asked, app.outbox.snapshot(), app.returned().map(({ why, next }) => [why, next.summary])], [[], [], [['locked', 'Mine']]]);
  }
});

test('how a formatted email looks is not shown for other words', async () => {
  const phone = setup(account([request({ formatted: true })]));
  phone.server.online = false;
  const app = phone.start();
  assert.equal(app.shown()!.formatted, true);
  await app.save({ summary: 'Mine' });
  assert.equal(app.shown()!.formatted, undefined);
});

/** Text with a photo that was added to it, as the form has it. */
const photo = { name: 'photo.jpg', uri: 'file:///cache/Attachments/a1/photo.jpg', size: 3 } as NonNullable<Draft['files']>[0];
const withPhoto = (files = [photo]) => ({ item: request(), box, base: request(),
  next: { ...reviewDraft(request().draft!, box.email), summary: 'Look at this', attachments: files.map(({ name }) => name), files } });
const stored = 'file/a1/photo.jpg';

test('what was added to typed text is kept with it, and is only where others can read it while its page is open', async () => {
  const phone = setup();
  const app = phone.start();
  const page = app.page(request());
  assert.equal(page.ready, true);
  phone.cache.set(photo.uri, bytes('jpg'));
  app.keep(request(), withPhoto());
  app.keep(request(), { ...withPhoto(), next: { ...withPhoto().next, summary: 'Look at this!' } });
  await settle();
  assert.deepEqual(await phone.shelf().file(stored), bytes('jpg'));
  assert.ok(phone.cache.has(photo.uri));
  await page.close();
  assert.equal(phone.cache.size, 0);

  // Opened again, also by an app that was closed in between.
  for (const app of [phone.start(), phone.start()]) {
    const page = app.page(request());
    assert.equal(page.ready, false);
    await page.bringBack();
    assert.deepEqual(phone.cache.get(photo.uri), bytes('jpg'));
    assert.equal(phone.typed()!.next.summary, 'Look at this!');
    await page.close();
    assert.equal(phone.cache.size, 0);
  }

  // A page that is opened while the one before it closes still finds it.
  const first = app.page(request());
  await first.bringBack();
  const closing = first.close();
  const second = app.page(request());
  assert.equal(second.ready, true);
  await closing;
  assert.ok(phone.cache.has(photo.uri));
});

test('a file goes with the text it was added to, and with the tap that takes it out', async () => {
  const phone = setup();
  const app = phone.start();
  const other = { ...photo, name: 'plan.pdf', uri: 'file:///cache/Attachments/b2/plan.pdf' };
  phone.cache.set(photo.uri, bytes('jpg')).set(other.uri, bytes('pdf'));
  app.keep(request(), withPhoto([photo, other]));
  await settle();
  app.keep(request(), withPhoto([other]));
  await settle();
  assert.deepEqual([await phone.shelf().file(stored), await phone.shelf().file('file/b2/plan.pdf')], [undefined, bytes('pdf')]);
  // The one that stays is not read again.
  assert.deepEqual(phone.read, [photo.uri, other.uri]);
  await app.tidy(phone.server.seen!);
  assert.deepEqual(await phone.shelf().file('file/b2/plan.pdf'), bytes('pdf'));
  // Thrown away.
  app.keep(request(), undefined);
  await settle();
  assert.equal(await phone.shelf().file('file/b2/plan.pdf'), undefined);
  // Taken out before it could be read.
  app.keep(request(), withPhoto());
  app.keep(request(), withPhoto([]));
  await settle();
  assert.equal(await phone.shelf().file(stored), undefined);
  // And added once more.
  app.keep(request(), withPhoto());
  await settle();
  assert.deepEqual(await phone.shelf().file(stored), bytes('jpg'));
});

test('a file that could not be kept stays where it is', async () => {
  const phone = setup();
  const app = phone.start();
  const page = app.page(request());
  app.keep(request(), withPhoto());
  await settle();
  // It could not be read at that moment.
  phone.cache.set(photo.uri, bytes('jpg'));
  await page.close();
  assert.ok(phone.cache.has(photo.uri));
  // The next letter tries again.
  app.keep(request(), withPhoto());
  await settle();
  assert.deepEqual(await phone.shelf().file(stored), bytes('jpg'));
});

test('typed text keeps why it came back until somebody has been told, whatever is typed meanwhile', async () => {
  const phone = setup();
  phone.server.refuse = { status: 400 };
  const app = phone.start();
  await app.save({ summary: 'Mine', attachments: ['notes.txt'] }, [{ name: 'notes.txt', mime: 'text/plain', bytes: bytes('abc') }]);
  await settle();
  const { files } = phone.typed()!;
  assert.equal(files!.length, 1);
  app.keep(request(), { ...phone.typed()!, next: { ...phone.typed()!.next, summary: 'Mine, and more' } });
  assert.deepEqual([phone.typed()!.why, phone.typed()!.files], ['invalid', files]);
  app.told(request());
  app.keep(request(), phone.typed());
  assert.deepEqual([phone.typed()!.why, phone.typed()!.files, phone.typed()!.next.summary], [undefined, files, 'Mine, and more']);
});

test('a card says that a text came back, once, and goes when somebody has seen it', async () => {
  const phone = setup();
  phone.server.refuse = { status: 409, reason: 'locked' };
  const app = phone.start();
  const undo = createUndo();
  const at = { page: false, decided: false };
  const opened: string[] = [];
  const stop = tellReturned(app, undo, { shows: () => at.page, decided: () => at.decided, open: item => { opened.push(item.id); } });
  await app.save({ title: 'Saturday' });
  assert.equal(undo.get(), undefined);
  await settle();
  const card = undo.get()!;
  assert.deepEqual([card.title, card.message, card.phase], ['Saturday', returnedText('locked'), 'failed']);
  assert.match(card.message, /^Couldn’t save your changes\n/);
  // Opened: the form says it now.
  card.open!();
  undo.dismiss(card.id, true);
  assert.deepEqual([opened, app.returned().length], [['r'], 1]);
  app.told(request());
  assert.equal(undo.get(), undefined);

  // Put away: nobody hears it again, and the text waits in its form.
  await app.save({ title: 'Sunday' });
  await settle();
  undo.dismiss(undo.get()!.id);
  assert.deepEqual([app.returned(), phone.typed()!.next.title, undo.get()], [[], 'Sunday', undefined]);

  // Its page says so itself, and so does the card of a decision about it.
  for (const where of ['page', 'decided'] as const) {
    at[where] = true;
    await app.save({ title: 'Monday' });
    await settle();
    assert.deepEqual([app.returned().length, undo.get()], [1, undefined]);
    app.told(request());
    at[where] = false;
  }
  // Nobody saw it before the app was closed.
  await app.save({ title: 'Tuesday' });
  stop();
  await settle();
  assert.equal(undo.get(), undefined);
  tellReturned(app, undo, { shows: () => false, decided: () => false, open: () => {} });
  assert.equal(undo.get()!.title, 'Tuesday');
  app.told(request());
  assert.equal(undo.get(), undefined);
});
