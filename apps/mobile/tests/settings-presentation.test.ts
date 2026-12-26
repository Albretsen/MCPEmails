import assert from 'node:assert/strict';
import test from 'node:test';
import { canSelect, choice, groupedRules, notificationsLocked, pageTitle, providerOf, ruleOptions, ruleText, health, samePreferences, sampleSettings, type Store } from '../src/settings/presentation.ts';

test('preview settings cannot outlive their navigation session', () => {
  const sample = sampleSettings();
  sample.mailboxes[0].policy = 'inline';
  sample.mailboxes[0].notifications.enabled = false;
  assert.equal(sampleSettings().mailboxes[0].policy, 'dashboard');
  assert.equal(sampleSettings().mailboxes[0].notifications.enabled, true);
  assert.equal(sample.mailboxes.every(box => /@example\.(com|org)$/.test(box.email)), true);
});

test('approval controls respect mailbox, workspace and session restrictions', () => {
  const data = sampleSettings();
  const [box, restricted] = data.mailboxes;
  assert.equal(canSelect(data, box, 'dashboard'), true);
  assert.equal(canSelect(data, restricted, 'inline'), false);
  assert.equal(canSelect({ ...data, canWrite: false }, box, 'inline'), false);
  assert.equal(canSelect({ ...data, chatEnabled: false }, box, 'chat'), false);
  assert.equal(canSelect({ ...data, chatEnabled: false }, box, 'dashboard'), true);
  assert.equal(health('unexpected'), 'Check connection');
});

test('notification conflict detection includes details, hours and timezone', () => {
  const { notifications } = sampleSettings().mailboxes[0];
  const current = { ...notifications, quietStart: 1320, quietEnd: 0, quietTimezone: 'Europe/Oslo' };
  assert.equal(samePreferences(current, { ...current }), true);
  for (const change of [{ enabled: false }, { payloadMode: 'rich' as const }, { quietStart: 1200 },
    { quietEnd: 5 }, { quietTimezone: 'UTC' }]) {
    assert.equal(samePreferences(current, { ...current, ...change }), false);
  }
});

test('grouping requires fresh, complete workspace gates on the current platform', () => {
  const data = sampleSettings();
  for (const sendingRuleV2 of [undefined, null, false, { ios: true }, { ios: 'true', android: true }]) {
    for (const platform of ['ios', 'android']) {
      assert.equal(groupedRules({ data: { ...data, sendingRuleV2 }, stale: false }, platform), false);
    }
  }
  for (const ios of [false, true]) {
    const store = { data: { ...data, sendingRuleV2: { ios, android: !ios } }, stale: false };
    assert.equal(groupedRules(store, 'ios'), ios);
    assert.equal(groupedRules(store, 'android'), !ios);
    assert.equal(groupedRules(store, 'web'), false);
    assert.equal(groupedRules({ ...store, stale: true }, ios ? 'ios' : 'android'), false);
  }
});

test('review groups both wire modes and a paused chat rule remains visible only when saved', () => {
  for (const policy of ['dashboard', 'inline', 'chat', 'off'] as const) {
    assert.equal(choice(policy, false), policy);
    assert.equal(choice(policy, true), policy === 'inline' ? 'dashboard' : policy);
    assert.deepEqual(ruleOptions(policy, true, true), ['dashboard', 'chat', 'off']);
    assert.equal(ruleOptions(policy, true, false).includes('chat'), policy === 'chat');
    assert.deepEqual(ruleOptions(policy, false, false), ['dashboard', 'inline', 'chat', 'off']);
  }
  assert.match(ruleText('chat', true, false)[0], /inactive/);
});

test('a page is called what the row that opens it says, wherever it is opened from', () => {
  assert.equal(pageTitle(), 'Settings');
  assert.equal(pageTitle('Mailboxes'), 'Inboxes');
  assert.equal(pageTitle('Mailbox'), 'Inbox');
  // One inbox or all of them: the same setting has the same name.
  assert.equal(pageTitle('Approvals'), 'Ask me before sending');
  assert.equal(pageTitle('Sending rule'), pageTitle('Approvals'));
  assert.equal(pageTitle('New mail'), pageTitle('Notifications'));
  assert.equal(pageTitle('No-approval rules'), 'Always allowed');
  assert.equal(pageTitle('Help'), 'Help');
});

test('no rule promises a wait in Attention that doesn’t happen', () => {
  const said = (policy: 'dashboard' | 'inline' | 'chat' | 'off', grouped = true, chat = true) => ruleText(policy, grouped, chat).join(' ');
  for (const grouped of [true, false]) for (const policy of ['dashboard', 'inline'] as const) assert.match(said(policy, grouped), /waits in Attention/);
  assert.match(said('chat'), /Nothing waits in Attention/);
  assert.match(said('chat', true, false), /without asking/);
  assert.match(said('off'), /right away/);
});

test('every way the server names a provider has its mark, and the rest is a plain mailbox', () => {
  assert.deepEqual(['gmail', 'Google', 'microsoft', 'Outlook', 'icloud', 'Apple', 'imap', 'yahoo', ''].map(provider => providerOf({ provider })),
    ['gmail', 'gmail', 'outlook', 'outlook', 'icloud', 'icloud', 'imap', 'imap', 'imap']);
});

test('notifications stay open for the next tap while the last one is being saved', () => {
  const store: Store = { data: sampleSettings(), saving: false, stale: false, save: async () => false };
  assert.equal(notificationsLocked(store), false);
  assert.equal(notificationsLocked({ ...store, saving: true, pendingNotifications: new Map() }), false);
  // Something else is being saved, the account is old, or this person can only read.
  assert.equal(notificationsLocked({ ...store, saving: true }), true);
  assert.equal(notificationsLocked({ ...store, stale: true }), true);
  assert.equal(notificationsLocked({ ...store, data: { ...store.data, canWrite: false } }), true);
});
