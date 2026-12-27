import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { hosted, paths } from '../src/auth/accountTransport.ts';
import type { Options } from '../src/auth/fixtureClient.ts';
import { createAutomations } from '../src/automations/store.ts';
import { approvalEdit, reviewDraft } from '../src/settings/approval.ts';
import { createSettingsClient } from '../src/settings/client.ts';
import type { AppData, ApprovalChange, AttentionItem, NotificationPreferences } from '../src/settings/contract.ts';
import { createEdits } from '../src/settings/edits.ts';
import { createInboxChanges } from '../src/settings/inboxChanges.ts';
import { inboxClient } from '../src/settings/inboxClient.ts';
import { sampleSettings } from '../src/settings/presentation.ts';
import { createOutbox } from '../src/storage/outbox.ts';
import { createStore } from '../src/storage/store.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [person, workspaceId, inbox, automation, request] = [1, 2, 3, 4, 5].map(id);
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise(resolve => setImmediate(resolve)); };
const ours = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'x-mcpemails-mobile': 'settings-v1' } });

/** The app on a phone, and a server that does what it is asked for. Only the network between them isn't real. */
function phone() {
  const { user, mailboxes: [box], ...sample } = sampleSettings();
  const item: AttentionItem = { kind: 'approval', id: request, mailboxId: inbox, revision: 5, createdAt: '2026-12-26T10:00:00Z', subject: 'Friday', recipients: ['sam@example.com'],
    canDecide: true, draft: { subject: 'Friday', body: 'See you at ten.', to: ['sam@example.com'], cc: [], bcc: [], sendAt: null, attachments: [], editable: true } };
  const data: AppData = { ...sample, user: { ...user, id: person }, workspaceId, noDelivery: false, attention: [item], mailboxes: [{ ...box, id: inbox }] };
  const row = { id: automation, name: 'Invoices', action: 'forward', state: 'on', failing: false, cause: null, failures: 0, mailbox: { id: inbox, email: box.email, name: null, state: 'ok', canReconnect: true },
    running: false, paused: null, waiting: 0, catchUp: 'missed', intervalMinutes: 60, nextCheckAt: null, lastCheckAt: null, stoppedAt: null, result: null, filter: [],
    targets: ['sam@example.com'], withoutApproval: true, version: 'v1' };
  const server = { asked: [] as string[], online: true, /** What a change gets instead. */ answer: undefined as (() => Response) | undefined };
  const envelope = { user: data.user, workspaceId, canManage: true };
  function change(path: string, body: Record<string, unknown>) {
    if (path === '/settings/approval') {
      const draft = { ...item.draft!, ...(body as unknown as ApprovalChange).draft, attachments: [] };
      data.attention = [{ ...item, subject: draft.subject, revision: 6, draft }];
    } else if (path === '/settings/notifications') data.mailboxes[0].notifications = body.preferences as NotificationPreferences;
    else if (path === '/mailbox') {
      data.mailboxes[0].displayName = body.name as string;
      return { ...envelope, mailboxId: inbox, name: body.name };
    } else if (path === '/automations/' + automation) return { ...envelope, outcome: 'saved', automation: Object.assign(row, { state: body.enabled ? 'on' : 'off' }) };
    else assert.fail('Nobody saves later with ' + path);
    return data;
  }
  const transport = (async (url: string, { method, headers, body }: { method?: string; headers?: Record<string, string>; body?: string }) => {
    const path = new URL(url).pathname.replace('/api/mobile', '');
    const answer = () => {
      if (!headers?.Authorization) return ours({}, 401);
      if (method === 'GET') return ours(path === '/automations' ? { ...envelope, automations: [row] } : data);
      server.asked.push(method + ' ' + path);
      return server.answer?.() ?? ours(change(path, JSON.parse(body!)));
    };
    if (!server.online) throw new TypeError('Network request failed');
    return Object.defineProperty(answer(), 'url', { value: url });
  }) as unknown as typeof fetch;

  const ask = <T>(path: string, options?: Options) => hosted<T>(transport, person, 'token', () => true, path, options);
  const client = createSettingsClient(ask);
  const shelf = createStore().shelf('staging:casey', workspaceId);
  const timers = new Map<number, () => void>();
  let next = 0;
  const outbox = createOutbox(shelf, { clock: { set: run => { timers.set(++next, run); return next; }, clear: timer => { timers.delete(timer as number); } } });
  let seen = structuredClone(data);
  const load = async () => seen = structuredClone(await client.load());
  const edits = createEdits({ shelf, outbox, name: () => 'n' + ++next, data: () => seen, refresh: load, load, change: client.changeApproval,
    copies: { has: () => true, drop: () => {}, read: async () => new Uint8Array(1), write: async () => {}, put: () => {}, also: () => {} } });
  let refused = 0;
  const inboxes = createInboxChanges({ outbox, account: () => seen, fresh: () => undefined, load, show: data => { seen = data; }, back: () => { refused++; },
    notify: client.setNotifications, rename: (id, name, previous) => inboxClient(ask, { userId: person, workspaceId }, id).rename(name, previous) });
  const automations = createAutomations(ask, workspaceId, { kept: shelf, outbox, again: 0 });
  return { server, outbox, edits, inboxes, automations, item, data, row,
    async start() { edits.start(); inboxes.start(); automations.start(); await automations.refresh(); },
    /** How many changes somebody has been told about. */
    back: () => edits.returned().length + refused + (automations.get().problem ? 1 : 0),
    /** The next `times` that it tries again by itself. */
    async wait(times: number) { for (; times; times--) { for (const [id, run] of [...timers]) { timers.delete(id); run(); } await settle(); } } };
}
type Phone = ReturnType<typeof phone>;

/** Everything that is saved here first and brought to the server afterwards, by the file that does it: what it asks for,
 * a change, and whether the server has it. */
const ways: Record<string, [asks: string, change: (app: Phone) => void, saved: (app: Phone) => boolean][]> = {
  'automations/store.ts': [['PATCH /automations/' + automation, app => app.automations.turn(automation, false), app => app.row.state === 'off']],
  'settings/edits.ts': [['PATCH /settings/approval', app => app.edits.save(approvalEdit(app.item, { ...reviewDraft(app.item.draft!, ''), summary: 'See you at noon.' })),
    app => app.data.attention[0].draft!.body === 'See you at noon.']],
  'settings/inboxChanges.ts': [
    ['PATCH /settings/notifications', app => app.inboxes.save([inbox], { notifications: { enabled: false } }), app => !app.data.mailboxes[0].notifications.enabled],
    ['POST /mailbox', app => app.inboxes.save([inbox], { name: 'Alex S' }), app => app.data.mailboxes[0].displayName === 'Alex S'],
  ],
};
/** A no that stays a no. A request that is as it was can be worked on at that moment, so an edit of it is tried a few more times. */
const noes = (asks: string) => asks === 'PATCH /settings/approval' ? [400, 403, 413] : [400, 403, 404, 409, 413];
async function each(answers: (asks: string) => (() => Response)[], run: (app: Phone, what: string) => Promise<void>) {
  for (const [asks, change] of Object.values(ways).flat()) for (const answer of answers(asks)) {
    const app = phone();
    await app.start();
    app.server.answer = answer;
    change(app);
    await settle();
    await run(app, asks + ' ' + answer().status);
    assert.ok(app.server.asked.every(one => one === asks));
  }
}
const statuses = (all: number[]) => all.map(status => () => ours({ error: 'Mobile request unavailable' }, status));
const page = (status: number) => () => new Response('A page of something in between', { status });

test('whatever is saved later has a line in this file', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(file => /\.tsx?$/.test(file) && file !== 'storage/outbox.ts' &&
    /\.courier\(/.test(readFileSync('src/' + file, 'utf8')));
  assert.deepEqual(files.sort(), Object.keys(ways));
});

test('a change the server turns down comes back at once, and isn’t asked for again', async () => {
  // Too large is a no from anybody.
  await each(asks => [...statuses(noes(asks)), page(413)], async (app, what) => {
    assert.deepEqual([app.back(), app.outbox.snapshot()], [1, []], what);
    // The request is looked at once more before anybody gets a text back.
    const { length } = app.server.asked;
    assert.ok(length === 1 || (length === 2 && app.edits.returned().length), what);
    await app.wait(3);
    assert.equal(app.server.asked.length, length);
  });
});

test('an answer that decides nothing counts as a try, and after eight of them the change comes back', async () => {
  await each(asks => [...statuses([404, 408, 409, 429, 500, 503].filter(status => !noes(asks).includes(status))), ...[200, 403, 502].map(page)], async (app, what) => {
    await app.wait(6);
    assert.deepEqual([app.server.asked.length, app.back(), app.outbox.snapshot().length], [7, 0, 1], what);
    await app.wait(5);
    assert.deepEqual([app.server.asked.length, app.back(), app.outbox.snapshot()], [8, 1, []], what);
  });
});

test('without a connection a change waits for as long as it takes, and then arrives', async () => {
  for (const [asks, change, saved] of Object.values(ways).flat()) {
    const app = phone();
    await app.start();
    app.server.online = false;
    change(app);
    await app.wait(40);
    assert.deepEqual([app.server.asked, app.back(), app.outbox.snapshot().length, saved(app)], [[], 0, 1, false], asks);
    app.server.online = true;
    await app.wait(1);
    assert.deepEqual([app.server.asked, app.back(), app.outbox.snapshot(), saved(app)], [[asks], 0, [], true], asks);
  }
});

test('the server’s no has its number, whatever somebody asked it to do', async () => {
  let status = 0;
  const transport = (async (url: string, { headers }: { headers?: Record<string, string> }) =>
    Object.defineProperty(ours({}, headers?.Authorization ? status : 401), 'url', { value: url })) as unknown as typeof fetch;
  const asked = [...paths, 'PATCH /settings', 'PATCH /automations/' + automation,
    ...['mailbox', 'handoff', 'consent', 'allow', 'held', 'devices', 'support', 'drafts'].map(path => 'POST /' + path), 'DELETE /devices'].filter(path => !path.startsWith('GET'));
  for (const [method, path] of asked.map(asks => asks.split(' ')))
    for (status of [400, 403, 409, 503])
      await assert.rejects(hosted(transport, person, 'token', () => true, path, { method: method as 'POST', body: {} }), { status }, method + ' ' + path);
  // A page that can’t be read is read again, and nobody asks why.
  status = 503;
  for (const path of ['/settings', '/assistant', '/automations'])
    await assert.rejects(hosted(transport, person, 'token', () => true, path), error => error instanceof Error && !('status' in error));
});
