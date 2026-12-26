import assert from 'node:assert/strict';
import test from 'node:test';
import { addRule, allowClient, allowFacts, allowSummary, readOffer, readRules, type Offer, type Outcome, type Rule, type RuleAction, type Rules } from '../src/settings/allow.ts';
import { changeProblem, createRemovals, removals, removeRule, ruleChanges, ruleLine } from '../src/settings/allowed.ts';
import { createUndo, times } from '../src/ui/undo.ts';

const scope = { userId: 'u', workspaceId: 'w' };
const key = { id: 'a', mailboxId: 'b', createdAt: 'c', revision: 2 };
const offer: Offer = { recipients: ['books@example.com', 'tax@example.com'], automation: 'Invoices', note: '', version: 'v', dailyLimit: 25,
  conditions: [{ field: 'from', value: 'billing@example.net' }, { field: 'has_attachment', value: true }] };
const rule: Rule = { id: 'r', version: 'v1', name: 'books@example.com', recipients: ['books@example.com'], allAutomations: false,
  automations: [{ name: 'Invoices', changed: false }], otherAutomations: 0, allInboxes: false, inboxes: ['me@example.org'], otherInboxes: 0,
  dailyLimit: 25, usedToday: 3, verifiedOnly: true, state: 'on' };
const list = { canManage: true, pausedAll: false, rules: [rule] };
const signal = () => new AbortController().signal;
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function manual() {
  let now = 0;
  let list: { at: number; run: () => void }[] = [];
  return {
    set(run: () => void, ms: number) { const timer = { at: now + ms, run }; list.push(timer); return timer; },
    clear(timer: unknown) { list = list.filter(item => item !== timer); },
    pass(ms: number) {
      now += ms;
      for (let next = list.find(item => item.at <= now); next; next = list.find(item => item.at <= now)) {
        list = list.filter(item => item !== next);
        next.run();
      }
    },
  };
}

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

/** A server with one rule, which it changes the way apps/web/src/lib/mobile/allow.ts does. `lost`: it does what it is told,
 * but the answer never arrives. `stuck`: it can only remove the rule. `hold`: what it is told next waits for this. */
function rules(first: Partial<Rule> = {}) {
  let stored: Rule | undefined = { ...rule, ...first };
  let version = 1;
  const server = { calls: [] as [RuleAction, string][], lost: false, offline: false, stuck: false, hold: undefined as Promise<void> | undefined,
    /** Whether a forward goes out without asking. */
    sends: () => stored?.state === 'on',
    gone: () => !stored,
    /** Somebody changed it on the web. */
    edit(patch: Partial<Rule>) { stored = { ...stored!, ...patch, version: 'v' + ++version }; } };
  const now = (): Rules => ({ ...list, rules: stored ? [stored] : [] });
  function change(action: RuleAction, seen: string) {
    if (!stored) return 'gone';
    if (action === 'remove') { stored = undefined; return 'done'; }
    if (action === 'resume' && stored.version !== seen) return 'changed';
    if (action === 'resume' ? stored.state === 'on' : stored.state === 'off') return 'done';
    if (server.stuck) return 'blocked';
    server.edit({ state: action === 'resume' ? 'on' : 'off' });
    return 'done';
  }
  const changes = ruleChanges({
    async list() { if (server.offline) throw Error('offline'); return now(); },
    async change(action, { version }) {
      server.calls.push([action, version]);
      await (server.hold ?? Promise.resolve());
      if (server.offline) throw Error('offline');
      const result = change(action, version);
      if (server.lost) throw Error('no answer');
      return { result, rules: now() };
    },
  });
  const shown: Rules[] = [];
  const close = changes.attach(value => { shown.push(value); });
  return { server, shown, close, ...changes };
}

test('changes to the rules go one after another, and each answer is shown', async () => {
  const s = rules();
  const start = s.moves();
  const both = [s.make('pause', rule), s.make('resume', { ...rule, version: 'v2' })];
  const asked = s.moves();
  assert.notEqual(asked, start);
  await settle();
  assert.deepEqual((await Promise.all(both)).map(({ problem, rule }) => [problem, rule.state, rule.version]), [[undefined, 'off', 'v2'], [undefined, 'on', 'v3']]);
  await s.settled();
  assert.deepEqual(s.server.calls, [['pause', 'v1'], ['resume', 'v2']]);
  assert.deepEqual(s.shown.map(({ rules: [{ state }] }) => state), ['off', 'on']);
  // A list that was asked for while the server was busy may be from before its answer.
  assert.notEqual(s.moves(), asked);
});

test('the second change waits for the first, and goes with the version the first one left', async () => {
  const s = rules();
  let answer!: () => void;
  s.server.hold = new Promise(resolve => { answer = resolve; });
  const paused = s.make('pause', rule);
  const resumed = s.make('resume', paused.then(({ rule }) => rule));
  await settle();
  assert.deepEqual(s.server.calls, [['pause', 'v1']]);
  answer();
  assert.equal((await resumed).problem, undefined);
  assert.deepEqual(s.server.calls, [['pause', 'v1'], ['resume', 'v2']]);
});

test('every open page hears an answer, also one that opened after the change was made', async () => {
  const s = rules();
  const change = s.make('pause', rule);
  const later: Rules[] = [];
  s.attach(value => { later.push(value); });
  s.close();
  await change;
  assert.equal(s.shown.length, 0);
  assert.equal(later.length, 1);
  const third: Rules[] = [];
  s.attach(value => { third.push(value); });
  await s.make('remove', rule);
  assert.deepEqual([later.length, third.length], [2, 1]);
});

test('a lost answer is no failure when the list shows that it happened', async () => {
  for (const action of ['pause', 'remove'] as const) {
    const s = rules();
    s.server.lost = true;
    assert.equal((await s.make(action, rule)).problem, undefined, action);
    assert.equal(s.shown.length, 1);
  }
  const s = rules();
  s.server.offline = true;
  assert.match((await s.make('pause', rule)).problem!, /turn it off/);
  assert.match((await s.make('remove', rule)).problem!, /remove it/);
  assert.match((await s.make('resume', { ...rule, state: 'off' })).problem!, /turn it on/);
  // Nothing is known, so nothing on the page changes.
  assert.equal(s.shown.length, 0);
  s.server.offline = false;
  assert.equal((await s.make('remove', rule)).problem, undefined);
  assert.equal((await s.make('remove', rule)).problem, undefined);
});

/** Somebody taps Remove on the rule, with its switch as the server has it. */
function removing(first: Partial<Rule> = {}, server: Partial<ReturnType<typeof rules>['server']> = {}) {
  removals.clear();
  const clock = manual();
  const undo = createUndo(clock);
  const s = rules(first);
  Object.assign(s.server, server);
  const shown = { ...rule, ...first };
  const turned: Promise<{ problem?: string }>[] = [];
  removeRule(shown, shown.state === 'on', { title: 'books@example.com', changes: s, undo, again: now => { turned.push(s.make('resume', now)); } });
  const card = () => { const { title, message, phase } = undo.get() ?? {}; return phase && [phase, title, message]; };
  return { ...s, undo, turned, card, hidden: () => removals.get().has(rule.id),
    async pass(ms: number) { clock.pass(ms); await settle(); }, async back() { assert.equal(undo.undo(undo.get()!.id), true); await settle(); } };
}
const failed = ['failed', 'books@example.com', 'Couldn’t remove it. Check your connection and try again.'];

test('a removed rule sends nothing from the tap on, and is gone once nobody can take it back', async () => {
  const s = removing();
  assert.deepEqual(s.card(), ['open', 'books@example.com', 'Removed']);
  assert.equal(s.hidden(), true);
  await settle();
  // Told at once, not after the time to undo.
  assert.deepEqual(s.server.calls, [['pause', 'v1']]);
  assert.deepEqual([s.server.sends(), s.server.gone()], [false, false]);
  await s.pass(times.open);
  assert.deepEqual(s.server.calls, [['pause', 'v1'], ['remove', 'v2']]);
  assert.deepEqual([s.server.gone(), s.hidden(), s.card()], [true, true, undefined]);
});

test('Undo turns a removed rule on again as it was, with the version it has by then', async () => {
  const s = removing();
  await settle();
  await s.back();
  assert.equal(s.hidden(), false);
  assert.deepEqual(s.server.calls, [['pause', 'v1'], ['resume', 'v2']]);
  assert.equal((await s.turned[0]).problem, undefined);
  await s.pass(60000);
  assert.deepEqual([s.server.sends(), s.server.calls.length, s.card()], [true, 2, undefined]);
});

test('Undo before the server has answered still ends with the rule on', async () => {
  let answer!: () => void;
  const s = removing({}, { hold: new Promise<void>(resolve => { answer = resolve; }) });
  await s.back();
  assert.deepEqual([s.server.calls, s.hidden()], [[['pause', 'v1']], false]);
  answer();
  assert.equal((await s.turned[0]).problem, undefined);
  assert.deepEqual([s.server.calls.at(-1), s.server.sends()], [['resume', 'v2'], true]);
});

test('what somebody else changed after the tap is not turned on by Undo', async () => {
  const s = removing();
  await settle();
  s.server.edit({ recipients: ['other@example.com'] });
  await s.back();
  assert.match((await s.turned[0]).problem!, /check it first/);
  assert.equal(s.server.sends(), false);
});

test('a rule that was off or paused is only removed, and Undo leaves it that way', async () => {
  for (const state of ['off', 'paused'] as const) {
    const s = removing({ state });
    await settle();
    assert.deepEqual(s.server.calls, []);
    await s.pass(times.open);
    assert.deepEqual([s.server.calls, s.server.gone()], [[['remove', 'v1']], true]);
    const other = removing({ state });
    await other.back();
    await other.pass(60000);
    assert.deepEqual([other.server.calls, other.turned.length, other.hidden()], [[], 0, false]);
  }
  // Its switch has just been moved to off, and the server hasn’t answered yet.
  const s = rules();
  const undo = createUndo(manual());
  removeRule(rule, false, { title: 'x', changes: s, undo, again: () => assert.fail('it was off') });
  assert.equal(undo.undo(undo.get()!.id), true);
  await settle();
  assert.equal(s.server.sends(), false);
});

test('a rule that can’t be turned off comes back at once, with a card that says so, and is not removed', async () => {
  const s = removing({}, { offline: true });
  await settle();
  assert.deepEqual([s.hidden(), s.card(), s.turned.length], [false, failed, 0]);
  s.server.offline = false;
  await s.pass(60000);
  assert.deepEqual([s.server.calls, s.card()], [[['pause', 'v1']], failed]);

  // The same when the answer takes longer than the time to undo.
  let answer!: () => void;
  const slow = removing({}, { offline: true, hold: new Promise<void>(resolve => { answer = resolve; }) });
  await slow.pass(times.open);
  assert.deepEqual([slow.hidden(), slow.card()?.[0]], [true, 'working']);
  answer();
  await settle();
  assert.deepEqual([slow.hidden(), slow.card(), slow.server.calls.length], [false, failed, 1]);
});

test('Undo of a removal that never reached the server says nothing: the rule is as it was', async () => {
  let answer!: () => void;
  const s = removing({}, { offline: true, hold: new Promise<void>(resolve => { answer = resolve; }) });
  await s.back();
  answer();
  assert.equal((await s.turned[0]).problem, undefined);
  await s.pass(60000);
  assert.deepEqual([s.hidden(), s.card()], [false, undefined]);
});

test('a rule the server can only remove is removed at once: nothing else would stop it', async () => {
  const s = removing({}, { stuck: true });
  await settle();
  assert.deepEqual(s.server.calls, [['pause', 'v1'], ['remove', 'v1']]);
  assert.deepEqual([s.server.gone(), s.hidden(), s.card()], [true, true, undefined]);
});

test('a rule that couldn’t be removed is back, turned off', async () => {
  const s = removing();
  await settle();
  s.server.offline = true;
  await s.pass(times.open);
  assert.deepEqual([s.hidden(), s.card(), s.server.sends()], [false, failed, false]);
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
