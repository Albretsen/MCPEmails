import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { after, createChanges, renewing, sameTime, withChanges } from '../src/activity/changes.ts';
import { filters, leaves, statusOf, stories, timeline } from '../src/activity/timeline.ts';
import type { ActivityCommand, ActivityEntry, AppData } from '../src/settings/contract.ts';
import { deliver, offers, waitingFor } from '../src/settings/recovery.ts';

const mailboxId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const createdAt = '2026-12-16T18:12:59.000012+00:00';
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const send: ActivityEntry = { id: 'send', mailboxId, kind: 'send', status: 'scheduled', version: 'v1', createdAt, updatedAt: createdAt,
  recipients: ['maya@example.com'], subject: 'Order', canManage: true, sendAt: later(600) };
const failed: ActivityEntry = { ...send, id: 'failed', status: 'failed', canRetry: true, reason: 'The message could not be sent.' };
const expired: ActivityEntry = { ...send, id: 'old', kind: 'approval', status: 'expired', version: '1', canManage: undefined, sendAt: undefined, canRenew: true };
const data = (activity: ActivityEntry[], more: Partial<AppData> = {}): AppData => ({
  user: { id: 'me', email: 'alex@example.com' }, workspaceId: 'w', canWrite: true, chatEnabled: false, noDelivery: false, attention: [], activity,
  mailboxes: [{ id: mailboxId, email: 'alex@example.com', provider: 'gmail', status: 'active', policy: 'chat', canEdit: true,
    notifications: { enabled: true, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null } }], ...more,
});
const command = ({ id, version }: ActivityEntry, action: ActivityCommand['action'], sendAt?: string): ActivityCommand =>
  ({ action, id, mailboxId, createdAt, version, ...(sendAt ? { sendAt } : {}) });
const texts = (value: AppData) => stories(value.activity!).map(story => statusOf(story).text);

test('an email looks at once as it will, and goes back when that is undone or refused', () => {
  const account = data([send, failed, expired]);
  const made = createChanges();
  let told = 0;
  const stop = made.subscribe(() => { told++; });
  assert.equal(withChanges(account, made.get()), account);
  for (const [entry, action, text] of [[send, 'cancel', 'Canceled'], [failed, 'retry', 'Sending…'], [expired, 'renew', 'Asked again']] as const) {
    made.set(entry, after(command(entry, action)), 1);
    const shown = withChanges(account, made.get()).activity!.filter(row => row.id === entry.id);
    assert.deepEqual(texts(data(shown)), [text]);
    assert.deepEqual(offers(account, shown[0]), [], 'nothing more can be done to it meanwhile');
    made.drop(entry);
    assert.deepEqual(withChanges(account, made.get()).activity, account.activity);
  }
  assert.ok(renewing({ ...expired, ...after(command(expired, 'renew')) }));
  assert.equal(renewing({ ...expired, renewedAs: mailboxId }), false);
  assert.equal(told, 6);
  made.drop(send);
  assert.equal(told, 6, 'nothing changed');
  stop();
  // The one before it can still be replaced: another time, or no send at all.
  const time = later(1200);
  made.set(send, after(command(send, 'reschedule', time)), 7);
  const [moved] = withChanges(account, made.get()).activity!;
  assert.deepEqual([moved.sendAt, moved.status, offers(account, moved)], [time, 'scheduled', ['reschedule', 'cancel']]);
  assert.equal(made.of(moved)?.card, 7);
  // Chosen again before the server knows of the first: only a time that the server doesn't have is a change for it.
  const { was } = made.of(moved)!;
  assert.deepEqual([send.sendAt!, time, later(1300)].map(at => sameTime(was, command(moved, 'reschedule', at))), [true, false, false]);
  assert.equal(sameTime(was, command(moved, 'cancel')), false);
  // It can be taken back until the server is told. From then on nothing else is done to it.
  assert.deepEqual([made.telling(send), made.telling(failed)], [false, false]);
  made.set(send, after(command(send, 'reschedule', time)));
  assert.equal(made.telling(send), true);
  made.drop(send);
  assert.equal(made.telling(send), false);
});

test('a swiped row only slides away from a list that it really leaves', () => {
  for (const [entry, action] of [[send, 'cancel'], [send, 'reschedule'], [failed, 'retry'], [expired, 'renew']] as const) {
    const made = createChanges();
    made.set(entry, after(command(entry, action, later(1200))), 1);
    for (const filter of filters) {
      const shown = (value: AppData) => timeline(stories(value.activity!), filter).length > 0;
      if (!shown(data([entry]))) continue;
      assert.equal(leaves(filter, action), !shown(withChanges(data([entry]), made.get())), [filter, action].join(' '));
    }
  }
});

test('what the server says next ends it', () => {
  const made = createChanges();
  made.set(send, after(command(send, 'cancel')));
  // It was sent before the cancel arrived.
  assert.deepEqual(texts(withChanges(data([{ ...send, version: 'v2', status: 'sent' }]), made.get())), ['Sent']);
  // The old request keeps its version when it is put up again.
  made.set(expired, after(command(expired, 'renew')));
  const [row] = withChanges(data([{ ...expired, canRenew: undefined, renewedAs: 'new-request' }]), made.get()).activity!;
  assert.equal(row.renewedAs, 'new-request');
  made.clear();
  assert.equal(made.of(expired), undefined, 'and so does signing out');
});

test('a send that failed leaves Attention with the same tap', () => {
  const item = { id: 'failed', mailboxId, kind: 'failed' as const, createdAt, recipients: [], revision: 0, subject: 'Order' };
  const others = [{ ...item, id: 'other' }, { ...item, kind: 'approval' as const }];
  const account = data([failed], { attention: [item, ...others] });
  const made = createChanges();
  made.set(failed, after(command(failed, 'retry')), 1);
  assert.deepEqual(withChanges(account, made.get()).attention, others);
  assert.equal(timeline(stories(withChanges(account, made.get()).activity!), 'Problems').length, 0);
  made.drop(failed);
  assert.equal(withChanges(account, made.get()).attention.length, 3);
});

test('only what can be done now is offered, the suggestion first and what gets rid of it last', () => {
  assert.deepEqual(offers(data([]), send), ['reschedule', 'cancel']);
  assert.deepEqual(offers(data([]), failed), ['retry', 'cancel']);
  assert.deepEqual(offers(data([]), expired), ['renew']);
  assert.deepEqual(offers(data([]), { ...failed, outcomeUnknown: true, canManage: false }), []);
  assert.deepEqual(offers(data([], { canWrite: false }), send), []);
  const account = data([]);
  assert.deepEqual(offers({ ...account, mailboxes: [{ ...account.mailboxes[0], status: 'error' }] }, expired), []);
});

test('the request that replaced an expired one is found while it waits', () => {
  const item = { id: 'new', mailboxId, kind: 'approval' as const, createdAt, recipients: [], revision: 1, subject: 'Order' };
  const old = { ...expired, renewedAs: 'new' };
  assert.equal(waitingFor(data([old], { attention: [item] }), old), item);
  assert.equal(waitingFor(data([old]), old), undefined);
  assert.equal(waitingFor(data([old], { attention: [{ ...item, mailboxId: 'other' }] }), old), undefined);
  assert.equal(waitingFor(data([expired], { attention: [item] }), expired), undefined);
});

/** An account that answers the way each try says, and only hears a command when it does. */
function server(tries: ('busy' | 'refuses' | 'lost' | 'late' | 'does')[], read = true) {
  let account = data([send]);
  const heard: string[] = [];
  const done = { ...send, version: 'v2', status: 'cancelled' as const };
  return { heard, latest: () => account, change: (next: ActivityEntry) => { account = data([next]); },
    reload: async () => read && tries[0] !== 'busy',
    recover: async ({ version }: ActivityCommand) => {
      const answer = tries.shift() ?? 'refuses';
      if (answer !== 'busy') heard.push(version);
      if (answer === 'does' || answer === 'late') account = data([done]);
      return answer === 'does';
    } };
}
const cancel = command(send, 'cancel');
const pauses: number[] = [];
const pause = async (ms: number) => { pauses.push(ms); };

test('a decision made on another page reaches the server once, and says how that went', async () => {
  const quick = server(['does']);
  assert.ok(await deliver(cancel, quick, pause));
  assert.deepEqual([quick.heard, pauses], [['v1'], []]);
  // Something else was being saved.
  const busy = server(['busy', 'busy', 'does']);
  assert.ok(await deliver(cancel, busy, pause));
  assert.deepEqual([busy.heard.length, pauses.length], [1, 1]);
  // It went through, but the answer never came.
  const late = server(['late', 'does']);
  assert.ok(await deliver(cancel, late, pause));
  assert.equal(late.heard.length, 1);
});

test('a decision the server refuses is given up, and never made about another version', async () => {
  const refused = server([]);
  assert.equal(await deliver(cancel, refused, pause), false);
  assert.equal(refused.heard.length, 2, 'one more try once the account has been read again');
  const sent = server(['refuses', 'does']);
  sent.change({ ...send, version: 'v2', status: 'sent' });
  assert.equal(await deliver(cancel, sent, pause), false);
  assert.equal(sent.heard.length, 1);
});

test('without an answer it stops by itself, soon enough for somebody who waits, and says that nobody answered', async () => {
  const lost = Array.from({ length: 8 }, () => 'lost' as const);
  pauses.length = 0;
  const offline = server(lost, false);
  // Neither a yes nor a no.
  assert.equal(await deliver(cancel, offline, pause), undefined);
  assert.deepEqual([offline.heard.length, pauses.length], [5, 5]);
  // Each try can take long on a bad connection. No new one starts after 20 seconds.
  let now = 0;
  const slow = server(lost, false);
  assert.equal(await deliver(cancel, { ...slow, recover: command => { now += 12_000; return slow.recover(command); } }, pause, () => now), undefined);
  assert.equal(slow.heard.length, 2);
});

test('nothing in Activity asks first, and what is on its way is not done twice', () => {
  const actions = readFileSync('src/activity/useManage.tsx', 'utf8');
  assert.doesNotMatch(actions, /showAlert|DecisionPrompt/);
  // The check of who it is stays, and the version is checked again after it.
  assert.match(actions, /before\.data\.noDelivery \|\| !before\.verifyDecisions\) return apply\(\);/);
  assert.match(actions, /if \(!canFinishRecovery\(before\.data, data, command\)\) return false;/);
  assert.match(actions, /made\.card === undefined \|\| !undo\.undo\(made\.card\)\)\) return false;/);
});
