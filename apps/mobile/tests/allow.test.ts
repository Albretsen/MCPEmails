import assert from 'node:assert/strict';
import test from 'node:test';
import { allowClient, allowFacts, allowSummary, changeMessage, readOffer, readRules, ruleStatus, settled, type Offer, type Rule } from '../src/settings/allow.ts';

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
  assert.ok(note.includes('"Hi Limits: 1"'));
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
  assert.equal(changeMessage('done'), '');
  assert.equal(new Set(['changed', 'gone', 'blocked', undefined].map(changeMessage)).size, 4);
});

test('a rule never reads as on while forwards wait', () => {
  const on = ruleStatus(rule, false);
  assert.ok(on.includes('3') && on.includes('25'));
  assert.equal(new Set([on, ruleStatus(rule, true), ruleStatus({ ...rule, state: 'off' }, false), ruleStatus({ ...rule, state: 'paused' }, false)]).size, 4);
});

test('after an unclear try, only a saved rule settles it', () => {
  for (const result of ['changed', 'blocked', 'unknown'] as const) {
    assert.equal(settled(result, true), 'unknown');
    assert.equal(settled(result, false), result);
  }
  assert.equal(settled('saved', true), 'saved');
});
