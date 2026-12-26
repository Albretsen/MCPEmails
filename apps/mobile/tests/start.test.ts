import assert from 'node:assert/strict';
import { test } from 'node:test';
import { within } from '../src/approval/memory.ts';
import { WorkspaceUnavailable } from '../src/auth/accountTransport.ts';
import { placeIn, placeKey, type Place } from '../src/navigation/place.ts';
import { requestKey } from '../src/settings/approval.ts';
import type { AppData, AttentionItem } from '../src/settings/contract.ts';
import { goneFrom, keepAnswer, leave, open, prepare, received, returnTo, startFrom } from '../src/storage/start.ts';
import { createStore } from '../src/storage/store.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [person, here, box, box2] = [id(1), id(2), id(3), id(4)];
const start = Date.parse('2027-01-01T08:00:00Z');
const minute = 60_000;
const mailbox = (id: string) => ({ id, email: 'inbox@example.com', provider: 'gmail', status: 'active', canEdit: true, policy: 'dashboard' as const,
  notifications: { enabled: true, payloadMode: 'private' as const, quietStart: null, quietEnd: null, quietTimezone: null } });
const request = (n: number, extra: Partial<AttentionItem> = {}): AttentionItem => ({ id: id(n), mailboxId: box, kind: 'approval', subject: 'Offer', createdAt: '2027-01-01T07:00:00Z',
  recipients: ['casey@example.com'], revision: 1, canDecide: true,
  draft: { subject: 'Offer', body: 'Hello', to: ['casey@example.com'], cc: [], bcc: [], sendAt: null, editable: true }, ...extra });
const data = (extra: Partial<AppData> = {}): AppData => ({ user: { id: person, email: 'me@example.com' }, workspaceId: here, chatEnabled: true, canWrite: true, noDelivery: false,
  mailboxes: [mailbox(box)], attention: [request(10), request(11)], activity: [], ...extra });
const owner = 'staging:' + person;

test('the app opens with the last answer, without what has expired since', () => {
  const shelf = createStore().shelf(owner, here);
  assert.equal(startFrom(shelf, person, here, start), undefined);
  const answer = data({ attention: [request(10, { expiresAt: '2027-01-01T08:30:00Z' }), request(11, { expiresAt: '2027-01-02T08:00:00Z' }), request(12)] });
  keepAnswer(shelf, answer);
  assert.equal(startFrom(shelf, person, here, start), answer);
  assert.deepEqual(startFrom(shelf, person, here, start + 30 * minute)?.attention.map(item => item.id), [id(11), id(12)]);
  // Only for this person and this workspace, and only what the app itself would take from the server.
  assert.equal(startFrom(shelf, id(99), here, start), undefined);
  assert.equal(startFrom(shelf, person, id(99), start), undefined);
  shelf.set('copy/data', { ...answer, attention: 'none' });
  assert.equal(startFrom(shelf, person, here, start), undefined);
});

test('the same answer again is not written again', () => {
  const shelf = createStore().shelf(owner, here);
  const first = data();
  keepAnswer(shelf, first);
  keepAnswer(shelf, data());
  assert.equal(shelf.get('copy/data'), first);
  const next = data({ canWrite: false });
  keepAnswer(shelf, next);
  assert.equal(shelf.get('copy/data'), next);
});

test('what is kept of a workspace goes with the first answer that no longer lists it, and with no other', async () => {
  const [other, gone] = [id(20), id(21)];
  const names = (...ids: string[]) => ids.map(id => ({ id, name: 'Work' }));
  const left = async (answer: Partial<AppData>) => {
    const store = createStore();
    for (const name of ['', here, other, gone]) store.shelf(owner, name).set('typed/a', 'Text');
    await received(store, owner, data(answer));
    assert.equal(startFrom(store.shelf(owner, here), person, here, start)?.workspaceId, here);
    return ['', here, other, gone].filter(name => store.shelf(owner, name).get('typed/a'));
  };
  const all = ['', here, other, gone];
  assert.deepEqual(await left({ workspaces: names(other, here) }), ['', here, other]);
  assert.deepEqual(await left({ workspaces: names(here) }), ['', here]);
  assert.deepEqual(await left({ workspaces: names(gone, other, here) }), all);
  // No list, or one that can't be all of them.
  for (const workspaces of [undefined, null, 'none', [], names(other), [...names(here), { id: 'odd', name: 'Work' }], [...names(here), null],
    names(here, ...Array.from({ length: 199 }, (_, n) => id(100 + n)))]) assert.deepEqual(await left({ workspaces }), all);
});

test('nobody is taken to a workspace that the phone has nothing of and can’t read', async () => {
  const shelf = createStore().shelf(owner, here);
  let calls = 0;
  const go = (answer: () => AppData) => prepare(shelf, person, here, async () => { calls++; return answer(); });
  assert.equal(await go(() => { throw new Error('Offline'); }), false);
  // An answer about somebody else, or about another workspace, is none.
  assert.equal(await go(() => data({ workspaceId: id(99) })), false);
  assert.equal(await go(() => data({ user: { id: id(99), email: 'you@example.com' } })), false);
  // Left it, or it is gone: who goes there is told so.
  assert.equal(await go(() => { throw new WorkspaceUnavailable(here); }), true);
  assert.equal(startFrom(shelf, person, here, start), undefined);
  assert.equal(await go(() => data()), true);
  assert.deepEqual([startFrom(shelf, person, here, start), calls], [data(), 5]);
  // From now on there is something to show, so nothing is asked first.
  assert.equal(await go(() => { throw new Error('Offline'); }), true);
  assert.equal(calls, 5);
});

const key = ({ id, mailboxId, createdAt, revision }: AttentionItem) => ({ id, mailboxId, createdAt, revision });
const place = (page: { name: string; params?: object }, extra: Record<string, unknown> = {}, at = start): Place => ({ workspace: here, at, values: {
  search: 'invoice', pages: { index: 1, routes: [{ name: 'Tabs', state: { index: 2, routes: [{ name: 'Attention' }, { name: 'Drafts' }, { name: 'Automations' }] } }, page] }, ...extra } });
const opened = (value?: Place) => (value?.values.pages as { routes: { name: string }[] } | undefined)?.routes.map(route => route.name);

test('after a short absence the same page is open, after a long one the app starts where it always does', () => {
  const typed = createStore().shelf(owner, here);
  const request = place({ name: 'Request', params: key(data().attention[0]) });
  assert.deepEqual(returnTo(request, here, data(), typed, start + 29 * minute), request);
  assert.equal(returnTo(request, here, data(), typed, start + 30 * minute), undefined);
  // A clock that was set back says nothing about how long it has been.
  assert.equal(returnTo(request, here, data(), typed, start - 1), undefined);
  assert.equal(returnTo(request, id(99), data(), typed, start), undefined);
  assert.equal(returnTo(request, here, undefined, typed, start), undefined);
  assert.equal(returnTo(undefined, here, data(), typed, start), undefined);
});

test('a form with typed text opens again however long it has been', () => {
  const typed = createStore().shelf(owner, here);
  const [first, second] = data().attention;
  typed.set(requestKey(first), { next: 'Half a sentence' });
  const later = start + 3 * 24 * 60 * minute;
  assert.deepEqual(opened(returnTo(place({ name: 'Request', params: key(first) }), here, data(), typed, later)), ['Tabs', 'Request']);
  // Left on another page, the text waits in its form.
  assert.equal(returnTo(place({ name: 'Request', params: key(second) }), here, data(), typed, later), undefined);
  assert.equal(returnTo(place({ name: 'Settings' }), here, data(), typed, later), undefined);
  for (const [page, form] of [[{ name: 'Send us a message' }, 'support'], [{ name: 'Mailbox', mailboxId: box }, 'sender/' + box]] as const) {
    const settings = place({ name: 'Settings', params: page });
    assert.equal(returnTo(settings, here, data(), typed, later), undefined);
    typed.set(form, 'Half a sentence');
    assert.deepEqual(opened(returnTo(settings, here, data(), typed, later)), ['Tabs', 'Settings']);
  }
  // A save gave the draft another id. The page still has the one it was opened with.
  const draft = { mailboxId: box, id: 'one' };
  typed.set('draft/' + box + '\ntwo', { next: 'Half a sentence' });
  assert.equal(returnTo(place({ name: 'Draft', params: draft }), here, data(), typed, later), undefined);
  assert.deepEqual(opened(returnTo(place({ name: 'Draft', params: draft }, { ['draft/' + box + '\none']: { mailboxId: box, id: 'two' } }), here, data(), typed, later)), ['Tabs', 'Draft']);
});

test('no page opens about something that is gone, unless it holds typed text', () => {
  const typed = createStore().shelf(owner, here);
  const [first] = data().attention;
  const now = data({ attention: [request(11)] });
  assert.deepEqual(opened(returnTo(place({ name: 'Request', params: key(first) }), here, now, typed, start)), ['Tabs']);
  typed.set(requestKey(first), { next: 'Half a sentence' });
  assert.deepEqual(opened(returnTo(place({ name: 'Request', params: key(first) }), here, now, typed, start)), ['Tabs', 'Request']);
  const gone = goneFrom(now, typed);
  assert.equal(gone({ name: 'Draft', params: { mailboxId: box2, id: 'one' } }), true);
  assert.equal(gone({ name: 'Draft', params: { mailboxId: box, id: 'one' } }), false);
  assert.equal(gone({ name: 'Settings', params: { name: 'Mailbox', mailboxId: box2 } }), true);
  assert.equal(gone({ name: 'Settings', params: { name: 'Help' } }), false);
  assert.equal(gone({ name: 'History', params: { id: id(50), mailboxId: box, createdAt: '2027-01-01T07:00:00Z', kind: 'send' } }), true);
  assert.equal(gone({ name: 'Tabs' }), false);
});

test('the place is taken off the phone before it is shown, and only the first screen of a start gets it', async () => {
  const store = createStore();
  const mine = store.shelf(owner, '');
  const shelf = store.shelf(owner, here);
  const seen: (boolean | undefined)[] = [];
  const watched = { ...store, flush: async () => { seen.push(mine.get(placeKey) !== undefined); await store.flush(); } };
  keepAnswer(shelf, data());
  const page = place({ name: 'Request', params: key(data().attention[0]) });
  mine.set(placeKey, page);
  await open(watched, owner, person, here, start + minute);
  assert.deepEqual([seen, mine.get(placeKey)], [[false], page]);
  // Back from behind the lock: where somebody is stays as it is, however long that took.
  await open(watched, owner, person, here, start + 5 * 60 * minute);
  assert.deepEqual([seen.length, mine.get(placeKey)], [1, page]);
  placeIn(mine, here, () => start).set('search', 'offer');
  leave(mine, start + 7 * minute);
  assert.equal(mine.get<Place>(placeKey)?.at, start + 7 * minute);
  assert.equal(within(shelf, 'typed/').all('').length, 0);
});
