import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CommonActions, StackActions, StackRouter, TabRouter } from '@react-navigation/routers';
import { setStoppedAutomations, stoppedAutomations, subscribeToStopped } from '../src/automations/stopped.ts';
import { translate } from '../src/i18n/index.ts';
import { attentionHome, badge, tabBadges, tabIcons, workspaceKey } from '../src/navigation/tabs.ts';
import { badgeCount } from '../src/notifications/badge.ts';
import type { AppData } from '../src/settings/contract.ts';

const draft = { subject: 'Hello', body: 'Hi', to: ['maya@example.com'], cc: [], bcc: [], sendAt: null };
const item = (id: string, more: object = {}) => ({ id, mailboxId: 'box', kind: 'approval', subject: 'Hello',
  createdAt: '2026-12-22T09:00:00Z', recipients: ['maya@example.com'], revision: 1, canDecide: true, draft, ...more });
const data = (attention: object[], more: object = {}) => ({ user: { id: 'sam' }, workspaceId: 'studio',
  mailboxes: [{ id: 'box' }], canWrite: true, noDelivery: false, attention, ...more }) as unknown as AppData;

test('the Attention badge is the app icon count, not the number of rows', () => {
  const mixed = data([item('1'), item('2'), item('3', { canDecide: false }),
    item('4', { kind: 'disconnected', draft: undefined }), item('5', { kind: 'failed', draft: undefined })]);
  assert.equal(tabBadges(mixed, 0).Attention, '2');
  assert.equal(tabBadges(mixed, 0).Attention, String(badgeCount(mixed)));
  assert.equal(tabBadges(data([item('1')], { canWrite: false }), 0).Attention, undefined);
  assert.deepEqual(tabBadges(data([]), 1), { Attention: undefined, Automations: '1', Activity: undefined });
});

test('a badge is absent at zero, short when large and never nonsense', () => {
  assert.equal(badge(0), undefined);
  assert.equal(badge(-1), undefined);
  assert.equal(badge(NaN), undefined);
  assert.equal(badge(99), '99');
  assert.equal(badge(100), '99+');
});

test('stopped automations never carry over to another person, workspace or environment', () => {
  const mine = workspaceKey('staging', data([]));
  const other = workspaceKey('staging', data([], { workspaceId: 'second' }));
  assert.notEqual(mine, other);
  assert.notEqual(mine, workspaceKey('production', data([])));
  assert.notEqual(mine, workspaceKey('staging', data([], { user: { id: 'kai' } })));
  let changes = 0;
  const stop = subscribeToStopped(() => { changes++; });
  setStoppedAutomations(mine, 2);
  setStoppedAutomations(mine, 2);
  assert.equal(changes, 1);
  assert.equal(stoppedAutomations(mine), 2);
  assert.equal(stoppedAutomations(other), 0);
  setStoppedAutomations(other, 0);
  assert.equal(stoppedAutomations(mine), 0);
  stop();
  setStoppedAutomations(mine, 0);
  assert.equal(changes, 2);
});

const root = StackRouter({});
const rootOptions = { routeNames: ['Tabs', 'Request', 'Settings'], routeParamList: {}, routeGetIdList: {} };
const tabs = TabRouter({});
const tabOptions = { routeNames: ['Attention', 'Automations', 'Activity'], routeParamList: {}, routeGetIdList: {} };
const names = (state: { routes: readonly { name: string }[] }) => state.routes.map(route => route.name);

test('a review from a notification opens above any tab and Back returns to that tab', () => {
  const open = StackActions.push('Request', { id: '1' });
  // No tab knows the review, so the request reaches the stack around the tabs.
  const inTabs = tabs.getStateForAction(tabs.getInitialState(tabOptions), CommonActions.navigate('Activity'), tabOptions)!;
  assert.equal(tabs.getStateForAction(inTabs as never, open as never, tabOptions), null);
  const start = root.getRehydratedState({ routes: [{ name: 'Tabs', state: inTabs as never }] }, rootOptions);
  const opened = root.getStateForAction(start, open, rootOptions)!;
  assert.deepEqual(names(opened), ['Tabs', 'Request']);
  const back = root.getStateForAction(opened as never, CommonActions.goBack(), rootOptions)!;
  assert.deepEqual(names(back), ['Tabs']);
  assert.equal(back.routes[0].state, inTabs);
});

test('Back to Attention leaves the review and asks for the Attention list', () => {
  const start = root.getRehydratedState({ routes: [{ name: 'Tabs' }, { name: 'Settings' }, { name: 'Request' }] }, rootOptions);
  const home = root.getStateForAction(start, StackActions.popTo('Tabs', attentionHome), rootOptions)!;
  assert.deepEqual(names(home), ['Tabs']);
  assert.deepEqual(home.routes[0].params, attentionHome);
});

test('Android Back goes to Attention first and then leaves the app', () => {
  const first = tabs.getInitialState(tabOptions);
  assert.equal(first.routes[first.index].name, 'Attention');
  const activity = tabs.getStateForAction(first, CommonActions.navigate('Activity'), tabOptions)!;
  const back = tabs.getStateForAction(activity as never, CommonActions.goBack(), tabOptions)!;
  assert.equal(back.routes[back.index!].name, 'Attention');
  assert.equal(tabs.getStateForAction(back as never, CommonActions.goBack(), tabOptions), null);
});

test('every tab has a translated name and an icon on both platforms', () => {
  for (const [name, icon] of Object.entries(tabIcons)) {
    assert.notEqual(translate('nb', name), name);
    const file = 'modules/air-preview/android/src/main/res/drawable/' + icon.android + '.xml';
    assert.ok(existsSync(file), file);
    assert.match(readFileSync(file, 'utf8'), /android:pathData="M/);
  }
});
