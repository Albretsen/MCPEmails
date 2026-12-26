import assert from 'node:assert/strict';
import test from 'node:test';
import { AccountAccessLost, hosted, WorkspaceUnavailable } from '../src/auth/accountTransport.ts';
import type { Access } from '../src/auth/Account.ts';
import type { Options } from '../src/auth/fixtureClient.ts';
import { approvalOpening, type OpeningState } from '../src/notifications/opening.ts';
import { noticeOpener } from '../src/notifications/notices.ts';
import type { AppData } from '../src/settings/contract.ts';
import { heldTaps, otherWorkspace, sessionRequest, workspaceChoice, workspaceOptions, workspaceVisit } from '../src/settings/workspace.ts';

const id = (n: number) => `${n}1111111-aaaa-4111-8111-aaaaaaaaaaaa`;
const [user, a, b, gone, mailbox] = [1, 2, 3, 4, 5].map(id);
const data = (workspaceId = a): AppData => ({ user: { id: user, email: 'a@example.org' }, workspaceId,
  workspaces: [{ id: a, name: 'A' }, { id: b, name: 'B' }], chatEnabled: true, canWrite: true, noDelivery: false, mailboxes: [], attention: [] });
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

// A server that answers in its own time, for the workspace each request names.
function server(memberships = [a, b]) {
  const sent: { path: string; workspaceId?: string; answer: () => void }[] = [];
  const request: Access['request'] = <T>(path: string, options?: Options) => new Promise<T>((resolve, reject) => {
    const { workspaceId } = options ?? {};
    sent.push({ path, workspaceId, answer: () => workspaceId && !memberships.includes(workspaceId)
      ? reject(new WorkspaceUnavailable(workspaceId)) : resolve(data(workspaceId ?? a) as T) });
  });
  return { request, sent };
}

function transport(status: number, body: unknown = { user: { id: user }, workspaceId: b }) {
  const seen: Headers[] = [];
  const api = (async (input: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (headers.has('authorization')) seen.push(headers);
    const response = Response.json(body, { status: headers.has('authorization') ? status : 401, headers: { 'x-mcpemails-mobile': 'settings-v1' } });
    Object.defineProperty(response, 'url', { value: input });
    return response;
  }) as typeof fetch;
  return { api, seen };
}

test('the transport names the workspace only when one is chosen', async () => {
  const { api, seen } = transport(200);
  await hosted(api, user, 'token', () => true, '/settings');
  await hosted(api, user, 'token', () => true, '/settings', { workspaceId: b });
  assert.deepEqual(seen.map(headers => headers.get('x-mcpemails-workspace')), [null, b]);
});

test('a lost workspace never signs the phone out, a lost account still does', async () => {
  let signedOut = 0;
  const call = (status: number, options?: Options) => hosted(transport(status).api, user, 'token', () => true, '/settings', options, () => { signedOut++; });
  await assert.rejects(call(412, { workspaceId: b }), (error: unknown) => error instanceof WorkspaceUnavailable && error.workspaceId === b);
  await assert.rejects(call(412), (error: unknown) => !(error instanceof WorkspaceUnavailable));
  assert.equal(signedOut, 0);
  for (const status of [401, 403]) await assert.rejects(call(status, { workspaceId: b }), AccountAccessLost);
  assert.equal(signedOut, 2);
});

test('a write keeps its workspace after a switch, and its late answer is dropped', async () => {
  const { request, sent } = server();
  const first = workspaceVisit(request, a, () => assert.fail('still a member'));
  const write = first.request('/settings/approval', { method: 'PATCH', body: {} });
  const read = first.request('/settings');
  first.close();
  const second = workspaceVisit(request, b, () => assert.fail('still a member'));
  const next = second.request<AppData>('/settings');
  sent.forEach(({ answer }) => answer());
  assert.deepEqual(sent.map(item => item.workspaceId), [a, a, b]);
  await assert.rejects(write, /Workspace changed/);
  await assert.rejects(read, /Workspace changed/);
  assert.equal((await next).workspaceId, b);
  await assert.rejects(first.request('/settings/approval', { method: 'PATCH' }), /Workspace changed/);
  assert.equal(sent.length, 3, 'nothing more is sent for the workspace that was left');
});

test('the one request behind a notification never takes the place of the whole answer', async () => {
  let kept = 0;
  const visit = workspaceVisit(async <T>() => data(a) as T, a, () => assert.fail(), undefined, async () => { kept++; });
  await visit.request('/settings/review', { method: 'POST', body: {} });
  assert.equal(kept, 0);
  await visit.request('/settings');
  await visit.request('/settings/approval', { method: 'PATCH', body: {} });
  assert.equal(kept, 2);
  // Nor does an answer with less in it, or one about another workspace.
  const answers: unknown[] = [{ user: { id: user }, workspaceId: a, ready: true }, data(b)];
  const other = workspaceVisit(async <T>() => answers.shift() as T, a, () => assert.fail(), undefined, async () => { kept++; });
  await other.request('/devices', { method: 'POST', body: {} });
  await other.request('/settings', { workspaceId: b });
  assert.deepEqual([kept, answers], [2, []]);
});

test('without a choice no workspace is named', async () => {
  const { request, sent } = server();
  const visit = workspaceVisit(request, undefined, () => assert.fail());
  const read = visit.request('/settings', { method: 'GET' });
  sent[0].answer();
  await read;
  assert.equal(sent[0].workspaceId, undefined);
  assert.equal(sessionRequest(visit.request), request);
});

test('the first workspace shown is named from then on, also when the default moves', async () => {
  const members = [b];
  const { request, sent } = server(members);
  // The oldest membership answers a request that names none.
  const api: Access['request'] = (path, options) => options?.workspaceId ? request(path, options)
    : Promise.resolve(data(members[0]) as never);
  const shown: string[] = [];
  let lost = 0;
  const visit = workspaceVisit(api, undefined, () => { lost++; }, id => shown.push(id));
  assert.equal((await visit.request<AppData>('/settings')).workspaceId, b);
  members.unshift(a);
  const reads = [visit.request<AppData>('/settings'), visit.request<AppData>('/events'), visit.request('/devices', { workspaceId: a })];
  assert.deepEqual(sent.map(item => item.workspaceId), [b, b, a]);
  sent.forEach(({ answer }) => answer());
  assert.equal((await reads[0] as AppData).workspaceId, b);
  await Promise.all(reads);
  assert.deepEqual([shown, lost], [[b], 0]);
  // Removed from it: the usual way back, once.
  members.pop();
  const gone = [visit.request('/settings'), visit.request('/events')];
  sent.slice(3).forEach(({ answer }) => answer());
  for (const read of gone) await assert.rejects(read, WorkspaceUnavailable);
  assert.deepEqual([shown, lost], [[b], 1]);
});

test('only what fills the screen settles the workspace, and the first one wins', async () => {
  const answers: ((value: unknown) => void)[] = [];
  const request: Access['request'] = <T>() => new Promise<T>(resolve => answers.push(resolve as (value: unknown) => void));
  const shown: string[] = [];
  const visit = workspaceVisit(request, undefined, () => assert.fail(), id => shown.push(id));
  const reads = ['/settings/review', '/settings', '/settings', '/settings'].map(path => visit.request(path));
  answers[0](data(b));
  answers[1]({ workspaceId: b });
  await reads[0]; await reads[1];
  assert.deepEqual(shown, []);
  answers[2](data(a));
  await reads[2];
  answers[3](data(b));
  await assert.rejects(reads[3], /Workspace changed/);
  assert.deepEqual(shown, [a]);
  const left = workspaceVisit(request, undefined, () => assert.fail(), () => assert.fail('signed out or switched before the answer'));
  const late = left.request('/settings');
  left.close();
  answers[4](data(a));
  await assert.rejects(late, /Workspace changed/);
  const offline = workspaceVisit(async () => { throw Error('offline'); }, undefined, () => assert.fail(), () => assert.fail());
  await assert.rejects(offline.request('/settings'), /offline/);
});

test('losing the open workspace is reported once, losing another one is not', async () => {
  const { request, sent } = server([a]);
  let lost = 0;
  const visit = workspaceVisit(request, b, () => { lost++; });
  const reads = [visit.request('/settings'), visit.request('/events')];
  sent.forEach(({ answer }) => answer());
  for (const read of reads) await assert.rejects(read, WorkspaceUnavailable);
  assert.equal(lost, 1);
  const home = workspaceVisit(request, a, () => { lost++; });
  const other = home.request('/devices', { method: 'POST', workspaceId: gone });
  sent[2].answer();
  await assert.rejects(other, WorkspaceUnavailable);
  assert.equal(lost, 1);
});

test('a late refusal after a switch does not send the person back', async () => {
  const { request, sent } = server([a]);
  const visit = workspaceVisit(request, b, () => assert.fail('already left'));
  const read = visit.request('/settings');
  visit.close();
  sent[0].answer();
  await assert.rejects(read, WorkspaceUnavailable);
});

test('an answer for another workspace than the chosen one is never shown', async () => {
  let lost = 0;
  const visit = workspaceVisit(async <T>() => data(a) as T, b, () => { lost++; });
  await assert.rejects(visit.request('/settings'), WorkspaceUnavailable);
  assert.equal(lost, 1);
});

test('the choice is kept per account and server, and only as a hash', async () => {
  const saved = new Map<string, string>();
  const digest = async (value: string) => Buffer.from(value).toString('base64url');
  const choice = workspaceChoice({ digest, get: async key => saved.get(key) ?? null,
    set: async (key, value) => { saved.set(key, value); }, remove: async key => { saved.delete(key); } });
  void choice.save('production', user, a);
  void choice.save('production', user, b);
  assert.equal(await choice.load('production', user), b, 'the last of two quick choices');
  assert.equal(await choice.load('production', mailbox), undefined);
  assert.equal(await choice.load('staging', user), undefined);
  assert.equal(await choice.load('production', null), undefined);
  await choice.save('production', user);
  assert.equal(saved.size, 0);
  saved.set('mcpemails.workspace.v1.' + await digest(JSON.stringify(['production', user])), 'not an id');
  assert.equal(await choice.load('production', user), undefined);
});

test('the default that was shown is remembered per account, and never replaces a choice', async () => {
  const saved = new Map<string, string>();
  let broken = false;
  const choice = workspaceChoice({ digest: async value => value, get: async key => { if (broken) throw Error('locked'); return saved.get(key) ?? null; },
    set: async (key, value) => { saved.set(key, value); }, remove: async key => { saved.delete(key); } });
  await choice.settle('production', null, a);
  assert.equal(saved.size, 0);
  await choice.settle('production', user, a);
  assert.deepEqual([await choice.load('production', user), await choice.load('production', mailbox)], [a, undefined]);
  void choice.save('production', user, b);
  await choice.settle('production', user, a);
  assert.equal(await choice.load('production', user), b);
  broken = true;
  await choice.settle('production', user, a);
  broken = false;
  assert.equal(await choice.load('production', user), b, 'what could not be read is not replaced');
  // Lost access: forgotten, then the new default is remembered.
  void choice.save('production', user);
  await choice.settle('production', user, a);
  assert.equal(await choice.load('production', user), a);
});

test('the list survives odd names and drops what is not a workspace', () => {
  assert.deepEqual(workspaceOptions({}), [], 'an older server lists none');
  assert.deepEqual(workspaceOptions({ workspaces: [{ id: a, name: ' A ' }, { id: b, name: '\n' }, { id: 'x' }, null, { id: gone, name: 3 }] }),
    [{ id: a, name: 'A' }, { id: b, name: undefined }, { id: gone, name: undefined }]);
});

test('only a listed workspace of the same person can take over a tap', () => {
  assert.equal(otherWorkspace({ userId: user, workspaceId: b }, data()), b);
  for (const ref of [{ userId: user, workspaceId: a }, { userId: user, workspaceId: gone }, { userId: mailbox, workspaceId: b }, null, 'x'])
    assert.equal(otherWorkspace(ref, data()), undefined);
});

const tap = { userId: user, workspaceId: b, id: id(6), revision: '1', createdAt: '2026-12-16T08:00:00Z', localChoice: 'APPROVE' };
const item = { id: tap.id, revision: 1, createdAt: tap.createdAt, mailboxId: mailbox };

// The Dashboard's wiring, once per workspace on screen.
function open(taps: ReturnType<typeof heldTaps>, native: () => Promise<unknown>, choose: (id: string) => void) {
  const states: OpeningState[] = [];
  const routes: unknown[] = [];
  const opening = approvalOpening(() => taps.take('review', native), state => states.push(state), target => routes.push(target), () => {},
    undefined, (reference, snapshot) => {
      const workspace = otherWorkspace(reference, snapshot);
      if (!workspace) return false;
      taps.keep('review', reference);
      choose(workspace);
      return true;
    });
  return { opening, routes, states };
}

test('a tapped request opens in its own workspace with the same choice, never in the open one', async () => {
  const taps = heldTaps();
  const chosen: string[] = [];
  const native = [tap];
  const take = async () => native.shift() ?? null;
  const { signal } = new AbortController();
  const first = open(taps, take, workspace => chosen.push(workspace));
  first.opening.begin(signal, true, a);
  // The same id waits in the open workspace too. It must not be mistaken for it.
  const twin = { ...item, kind: 'approval' as const, subject: 'x', recipients: ['a@example.org'], canDecide: true,
    draft: { subject: 'x', body: 'x', to: ['a@example.org'], cc: [], bcc: [], sendAt: null } };
  await first.opening.resolve({ ...data(), attention: [twin] }, signal);
  assert.deepEqual([chosen, first.routes], [[b], []]);
  assert.equal(first.states.at(-1), 'opening', 'covered until the other workspace is ready');
  first.opening.clear();
  const second = open(taps, take, () => assert.fail('already there'));
  second.opening.begin(signal, false);
  await second.opening.resolve({ ...data(b), attention: [twin] }, signal);
  assert.deepEqual(second.routes, [{ ...item, sheet: true, choice: 'APPROVE' }]);
  second.opening.clear();
});

test('a tap for a workspace this person left opens nothing', async () => {
  const { signal } = new AbortController();
  const { opening, routes, states } = open(heldTaps(), async () => ({ ...tap, workspaceId: gone }), () => assert.fail());
  opening.begin(signal, true, a);
  await opening.resolve(data(), signal);
  assert.deepEqual([routes, states.at(-1)], [[], 'changed']);
});

test('a held tap is handed over once, expires, and gives way to a newer one', async () => {
  let time = 0;
  const taps = heldTaps(() => time);
  const none = async () => null;
  taps.keep('review', tap);
  assert.equal(await taps.take('notice', none), null);
  assert.equal(await taps.take('review', none), tap);
  assert.equal(await taps.take('review', none), null);
  taps.keep('review', tap);
  assert.equal(await taps.take('review', async () => 'newer'), 'newer');
  assert.equal(await taps.take('review', none), null);
  taps.keep('review', tap);
  time = 60_001;
  assert.equal(await taps.take('review', none), null);
  taps.keep('review', tap);
  await assert.doesNotReject(taps.take('review', async () => { throw Error('native'); }));
});

test('a connection notice moves to its workspace too', async () => {
  const notice = { kind: 'connection', userId: user, workspaceId: b, mailboxId: mailbox };
  const moved: unknown[] = [], pages: unknown[] = [];
  const flush = noticeOpener(async () => notice, page => pages.push(page), undefined,
    (input, snapshot) => !!otherWorkspace(input, snapshot) && !!moved.push(input));
  await flush(() => data());
  assert.deepEqual([moved, pages], [[notice], []]);
  await flush(() => data(b));
  assert.deepEqual(pages, [{ name: 'Mailbox', mailboxId: mailbox }]);
  await settle();
});
