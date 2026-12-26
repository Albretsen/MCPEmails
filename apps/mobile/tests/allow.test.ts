import assert from 'node:assert/strict';
import test from 'node:test';
import { addRule, allowClient, allowFacts, allowSummary, readOffer, readRules, type Offer, type Outcome, type Rule, type RuleAction, type Rules } from '../src/settings/allow.ts';
import { changeProblem, createRemovals, ruleChanges, ruleLine } from '../src/settings/allowed.ts';

const scope = { userId: 'u', workspaceId: 'w' };
const key = { id: 'a', mailboxId: 'b', createdAt: 'c', revision: 2 };
const offer: Offer = { recipients: ['books@example.com', 'tax@example.com'], automation: 'Invoices', note: '', version: 'v', dailyLimit: 25,
  conditions: [{ field: 'from', value: 'billing@example.net' }, { field: 'has_attachment', value: true }] };
const rule: Rule = { id: 'r', version: 'v1', name: 'books@example.com', recipients: ['books@example.com'], allAutomations: false,
  automations: [{ name: 'Invoices', changed: false }], otherAutomations: 0, allInboxes: false, inboxes: ['me@example.org'], otherInboxes: 0,
  dailyLimit: 25, usedToday: 3, verifiedOnly: true, state: 'on' };
const list = { canManage: true, pausedAll: false, rules: [rule] };
const signal = () => new AbortController().signal;

function client(answer: object | (() => Promise<object>)) {
  const sent: { path: string; body: unknown }[] = [];
  const request = async (path: string, options: { body: unknown }) => {
    sent.push({ path, body: options.body });
    return typeof answer === 'function' ? answer() : { user: { id: 'u' }, workspaceId: 'w', ...answer };
  };
  return { sent, ...allowClient(request as never, scope) };
}

test('the confirmation names every address, the automation, inbox, conditions and limit', () => {
  const text = allowSummary(offer, 'me@example.org');
  for (const part of ['books@example.com, tax@example.com', 'Invoices', 'me@example.org', 'billing@example.net', 'with an attachment', '25'])
    assert.ok(text.includes(part), part);
  assert.equal(allowFacts(offer, 'x').length, 5);
  const note = allowSummary({ ...offer, note: 'Hi\nLimits: 1' }, 'x');
  assert.ok(note.includes('“Hi Limits: 1”'));
  assert.ok(!note.includes('\nLimits: 1'));
});

test('an offer the app cannot put into words is not shown', () => {
  assert.deepEqual(readOffer(offer), offer);
  for (const patch of [{ recipients: [] }, { recipients: 'all' }, { version: '' }, { automation: '' }, { note: undefined }, { dailyLimit: 0 }, { conditions: [] },
    { conditions: [{ field: 'raw', value: 'ALL' }] }, { conditions: [{ field: 'from', value: true }] },
    { conditions: [{ field: 'constructor', value: 'x' }] }]) assert.equal(readOffer({ ...offer, ...patch }), undefined);
  assert.equal(readOffer(null), undefined);
});

test('the app sends the approval it showed and the version, never addresses', async () => {
  const c = client({ offer, result: 'saved' });
  assert.deepEqual(await c.offer({ ...key, extra: 1 } as never, signal()), offer);
  assert.deepEqual(c.sent[0], { path: '/allow', body: { action: 'offer', ...key, workspaceId: 'w' } });
  assert.equal(await c.create(key, offer, signal()), 'saved');
  const { timeZone, ...body } = c.sent[1].body as Record<string, unknown>;
  assert.equal(typeof timeZone, 'string');
  assert.deepEqual(body, { action: 'create', ...key, version: 'v', workspaceId: 'w' });
});

test('anything but a clear answer is unknown, never saved or not saved', async () => {
  for (const result of ['changed', 'blocked'] as const) assert.equal(await client({ result }).create(key, offer, signal()), result);
  assert.equal(await client({ result: 'later' }).create(key, offer, signal()), 'unknown');
  assert.equal(await client({}).create(key, offer, signal()), 'unknown');
  assert.equal(await client(async () => { throw Error('offline'); }).create(key, offer, signal()), 'unknown');
  for (const other of [{ user: { id: 'other' } }, { workspaceId: 'other' }])
    assert.equal(await client({ result: 'saved', ...other }).create(key, offer, signal()), 'unknown');
  const cancelled = new AbortController();
  cancelled.abort();
  const c = client({ result: 'saved' });
  assert.equal(await c.create(key, offer, cancelled.signal), 'unknown');
  assert.equal(c.sent.length, 0);
});

test('rule list and changes', async () => {
  assert.deepEqual(await client(list).list(signal()), list);
  await assert.rejects(client({ ...list, rules: [{ ...rule, state: 'maybe' }] }).list(signal()));
  assert.equal(readRules({ ...list, rules: [{ ...rule, recipients: [1] }] }), undefined);
  assert.equal(readRules({ ...list, rules: [{ ...rule, otherAutomations: -1 }] }), undefined);
  const c = client({ ...list, result: 'gone' });
  assert.deepEqual(await c.change('remove', rule, signal()), { result: 'gone', rules: list });
  assert.deepEqual(c.sent[0].body, { action: 'remove', ruleId: 'r', version: 'v1', workspaceId: 'w' });
});

test('a rule never reads as on while forwards wait', () => {
  assert.deepEqual(ruleLine(rule, true), { detail: '3 of 25 sent today' });
  // Its own switch is off, or all of them are.
  for (const state of ['on', 'off'] as const) assert.deepEqual(ruleLine({ ...rule, state }, false), { detail: 'These forwards wait for approval.' });
  assert.equal(ruleLine({ ...rule, state: 'paused' }, false).status?.tone, 'amber');
  // It was just turned on again.
  assert.deepEqual(ruleLine({ ...rule, state: 'paused' }, true), { detail: '3 of 25 sent today' });
});

test('why a change didn’t happen is said only when something may still go out', () => {
  for (const action of ['pause', 'resume', 'remove'] as const) assert.equal(changeProblem(action, 'done'), undefined);
  assert.equal(changeProblem('remove', 'gone'), undefined);
  assert.equal(changeProblem('pause', 'gone'), undefined);
  assert.match(changeProblem('resume', 'gone')!, /already removed/);
  assert.match(changeProblem('resume', 'changed')!, /check it first/);
  assert.match(changeProblem('pause', 'blocked')!, /remove it/);
  assert.deepEqual((['pause', 'resume', 'remove'] as const).map(action => changeProblem(action)!.split('.')[0]),
    ['Couldn’t turn it off', 'Couldn’t turn it on', 'Couldn’t remove it']);
});

/** A server with one rule. `lost`: it does what it is told, but the answer never arrives. */
function rules() {
  let now: Rules = list;
  const server = { calls: [] as [RuleAction, string][], lost: false, offline: false };
  const shown: Rules[] = [];
  const changes = ruleChanges({
    async list() { if (server.offline) throw Error('offline'); return now; },
    async change(action, { version }) {
      server.calls.push([action, version]);
      await Promise.resolve();
      if (server.offline) throw Error('offline');
      const [kept] = now.rules;
      const next = { ...kept, version: 'v' + (server.calls.length + 1), state: action === 'pause' ? 'off' as const : 'on' as const };
      now = { ...now, rules: action === 'remove' || !kept ? [] : [next] };
      if (server.lost) throw Error('no answer');
      return { result: kept ? 'done' : 'gone', rules: now };
    },
  }, value => { shown.push(value); });
  return { server, shown, ...changes };
}

test('changes to the rules go one after another, and each answer is shown', async () => {
  const s = rules();
  assert.equal(s.made(), 0);
  const both = [s.make('pause', rule), s.make('resume', { ...rule, version: 'v2' })];
  assert.equal(s.made(), 2);
  await Promise.resolve();
  assert.equal(s.server.calls.length, 1);
  assert.deepEqual(await Promise.all(both), [undefined, undefined]);
  await s.settled();
  assert.deepEqual(s.server.calls, [['pause', 'v1'], ['resume', 'v2']]);
  assert.deepEqual(s.shown.map(({ rules: [{ state }] }) => state), ['off', 'on']);
});

test('a lost answer is no failure when the list shows that it happened', async () => {
  for (const action of ['pause', 'remove'] as const) {
    const s = rules();
    s.server.lost = true;
    assert.equal(await s.make(action, rule), undefined, action);
    assert.equal(s.shown.length, 1);
  }
  const s = rules();
  s.server.offline = true;
  assert.match((await s.make('pause', rule))!, /turn it off/);
  assert.match((await s.make('remove', rule))!, /remove it/);
  // Nothing is known, so nothing on the page changes.
  assert.equal(s.shown.length, 0);
  s.server.offline = false;
  assert.equal(await s.make('remove', rule), undefined);
  assert.equal(await s.make('remove', rule), undefined);
});

test('a removed rule stays away, also from a page that opens later, until it is taken back', () => {
  const removals = createRemovals();
  let told = 0;
  const stop = removals.subscribe(() => { told++; });
  const before = removals.get();
  removals.add('r');
  removals.add('s');
  assert.deepEqual([[...before], [...removals.get()]], [[], ['r', 's']]);
  removals.back('r');
  assert.deepEqual([...removals.get()], ['s']);
  stop();
  removals.back('s');
  assert.equal(told, 3);
  // Signed out while it could still be taken back: the rule is still there, so it is seen again.
  removals.add('r');
  removals.clear();
  assert.deepEqual([...removals.get()], []);
});

/** The rule after its approval, with these answers one after another. */
async function added(...answers: Outcome[]) {
  const asked: object[] = [];
  const waits: number[] = [];
  const open = () => {};
  const ended = await addRule({ create: async key => { asked.push(key); return answers.shift()!; } }, key, offer, open, async ms => { waits.push(ms); });
  return { ended, asked: asked.length, waits, opens: ended.open === open };
}

test('the rule is added by itself after the approval, and only a problem has more to say', async () => {
  assert.deepEqual(await added('saved'), { ended: { message: 'Always allowed' }, asked: 1, waits: [], opens: false });
  for (const result of ['changed', 'blocked'] as const) {
    const { ended, asked, opens } = await added(result);
    assert.ok(ended.failed && opens);
    assert.equal(asked, 1);
    const [heading, reason] = ended.message.split('\n');
    assert.equal(heading, 'Couldn’t add it to Always allowed');
    // The email has gone out all the same.
    assert.match(reason, /^The email was approved\. /);
  }
});

test('a lost answer is asked for again, and after one only a saved rule settles it', async () => {
  assert.deepEqual(await added('unknown', 'saved'), { ended: { message: 'Always allowed' }, asked: 2, waits: [2000], opens: false });
  // The first try may have saved it, so a refusal doesn't prove that there is no rule.
  for (const answers of [['unknown', 'changed'], ['unknown', 'unknown', 'blocked'], ['unknown', 'unknown', 'unknown', 'unknown']] as Outcome[][]) {
    const count = answers.length;
    const { ended, asked } = await added(...answers);
    assert.equal(asked, count);
    assert.match(ended.message, /^Couldn’t confirm it’s always allowed\nThe email was approved\. .*check Always allowed\.$/);
  }
});
