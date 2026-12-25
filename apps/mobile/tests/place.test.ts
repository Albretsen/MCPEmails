import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createSession, type Saved } from '../src/auth/session.ts';
import { glance, pagesOf, places } from '../src/navigation/place.ts';
import { blankProgress } from '../src/onboarding/progress.ts';
import type { AppData } from '../src/settings/contract.ts';

const start = 1_800_000_000_000;
const minute = 60_000;

/** Signed in with the app lock on, in front. */
async function open() {
  const person = { id: 'casey', email: 'casey@example.com', refresh: 'r', access: 'a', expiresAt: start + 60 * minute };
  let saved: Saved | null = { id: 'casey', refresh: 'r', lock: true };
  const asked: string[] = [];
  const session = createSession({ authenticate: async () => person, refresh: async () => person, revoke: async () => {} }, {
    load: async () => saved, save: async value => { saved = value; }, remove: async () => { saved = null; },
    verify: async () => { asked.push('unlock'); return true; },
  });
  await session.retry();
  await session.unlock();
  assert.equal(session.snapshot().resumed, false);
  return { session, asked };
}

test('a short trip out of the app asks nothing, and shows nothing while it lasts', async () => {
  const { session, asked } = await open();
  session.background(start, 5_000);
  assert.deepEqual([session.snapshot().status, session.snapshot().away, session.snapshot().userId], ['locked', true, null]);
  await assert.rejects(session.account(async () => 'mail'), /unavailable/);
  void session.foreground(start + minute - 1, 5_000 + minute - 1);
  assert.deepEqual([session.snapshot().status, session.snapshot().away, session.snapshot().resumed], ['signedIn', false, true]);
  assert.equal(asked.length, 1);
});

test('a trip past the deadline needs an unlock, whichever clock says so', async () => {
  for (const [name, wall, steady] of [
    ['both clocks', minute, minute], ['a phone that slept', minute, 200], ['a clock set back a little', 5_000, 10 * minute],
    ['a clock set back before the start', -1, 5_000], ['a clock set forward', 24 * 60 * minute, 5_000], ['no second clock', minute, undefined],
  ] as const) {
    const { session, asked } = await open();
    session.background(start, 1_000);
    void session.foreground(start + wall, steady === undefined ? undefined : 1_000 + steady);
    // No timer ran. The answer is there before anything can be drawn.
    const now = session.snapshot();
    assert.deepEqual([now.status, now.away, now.resumed, now.userId], ['locked', false, false, null], name);
    await assert.rejects(session.account(async () => 'mail'));
    await session.unlock();
    assert.deepEqual([session.snapshot().status, session.snapshot().resumed, asked.length], ['signedIn', false, 2], name);
  }
});

test('the empty page never stays after a return', async () => {
  // A return while the phone's storage is still writing.
  const { session } = await open();
  session.background(start);
  void session.foreground(start + 5 * minute);
  session.background(start + 6 * minute);
  assert.equal(session.snapshot().status, 'locked');
  void session.foreground(start + 6 * minute + 1);
  assert.deepEqual([session.snapshot().status, session.snapshot().away], ['locked', false]);
});

test('the pages come back without anything that was asked on them', () => {
  const state = { index: 2, routeNames: [], key: 'k', stale: false as const, type: 'stack', routes: [
    { key: '1', name: 'Tabs', params: { screen: 'Attention', params: { screen: 'Feed' } }, state: { index: 1, routes: [
      { key: 'a', name: 'Attention' }, { key: 'b', name: 'Automations', state: { index: 1, routes: [
        { key: 'c', name: 'AutomationList' }, { key: 'd', name: 'Automation', params: { id: 'x' } }] } }] } },
    { key: '2', name: 'Request', params: { id: 'r', revision: 3, fromNotification: true, choice: 'APPROVE', sheet: true, notificationTicket: 9 } },
    { key: '3', name: 'Ask' }] };
  assert.deepEqual(pagesOf(state), { index: 1, routes: [
    { name: 'Tabs', state: { index: 1, routes: [{ name: 'Attention' }, { name: 'Automations', state: { index: 1, routes: [
      { name: 'AutomationList' }, { name: 'Automation', params: { id: 'x' } }] } }] } },
    // Opened by a notification stays the stricter kind: it still asks before a decision.
    { name: 'Request', params: { id: 'r', revision: 3, fromNotification: true } }] });
  assert.equal(pagesOf(undefined), undefined);
  assert.equal(pagesOf({ routes: [{ name: 'Ask' }] }), undefined);
});

test('what was on screen is for the same person, and only without an unlock', () => {
  const guide = { progress: blankProgress(), firstVisit: false, save: async () => true };
  const data = { workspaceId: 'w' } as AppData;
  glance.keep({ owner: 'production:casey', id: 'w', guide });
  glance.data('production:someone', { workspaceId: 'x' } as AppData);
  assert.equal(glance.take('production:casey', true)?.data, undefined);
  glance.data('production:casey', data);
  // The same visit, told again when its screens are back.
  glance.keep({ owner: 'production:casey', id: 'w', guide });
  assert.equal(glance.take('production:casey', true)?.data, data);
  assert.equal(glance.take('production:casey', false), undefined);
  assert.equal(glance.take('production:someone', true), undefined);
  glance.keep({ owner: 'production:casey', id: 'other', guide });
  assert.equal(glance.take('production:casey', true)?.data, undefined);
  // The default workspace, named once it was shown, is still the same one.
  glance.drop();
  glance.keep({ owner: 'production:casey', guide });
  glance.data('production:casey', data);
  glance.keep({ owner: 'production:casey', id: 'w', guide });
  assert.deepEqual([glance.take('production:casey', true)?.id, glance.take('production:casey', true)?.data], ['w', data]);
  glance.keep({ owner: 'production:casey', id: 'other', guide });
  // The open draft, for the same person in the same workspace.
  glance.page('draft/a', 'text');
  glance.page('draft/b');
  glance.keep({ owner: 'production:casey', id: 'other', guide });
  assert.equal(glance.again('draft/a'), 'text');
  assert.equal(glance.again('draft/b'), undefined);
  glance.keep({ owner: 'production:casey', id: 'w', guide });
  assert.equal(glance.again('draft/a'), undefined);
  glance.page('draft/a', 'text');
  glance.drop();
  assert.equal(glance.take('production:casey', true), undefined);
  assert.equal(glance.again('draft/a'), undefined);
  glance.page('draft/a', 'text');
  assert.equal(glance.again('draft/a'), undefined);
});

test('the place is in memory only, and gone on sign-out and in another workspace', () => {
  assert.doesNotMatch(readFileSync('src/navigation/place.ts', 'utf8'), /SecureStore|AsyncStorage|file-system|import .*expo/);
  const app = readFileSync('App.tsx', 'utf8');
  assert.match(app, /auth\.status === 'signedOut'\) \{[^}]*places\.clear\(\)/);
  assert.match(app, /const go = useCallback\(\(id\?: string\) => \{[^}]*places\.clear\(\);\s+glance\.drop\(\);/);
  assert.match(app, /if \(!home && !auth\.away\) glance\.drop\(\)/);
  const mine = places.for('production:casey');
  mine.set('w/pages', {});
  places.clear();
  // A screen on its way out can't bring it back.
  mine.set('w/pages', {});
  assert.equal(places.for('production:casey').get('w/pages'), undefined);
});

test('a draft shown again after a short trip can only be read until it has been read again', () => {
  const source = readFileSync('src/drafts/DraftReview.tsx', 'utf8');
  assert.match(source, /const busy = [^;]*\|\| unread;/);
  assert.match(source, /edit=\{draft\.canEdit && draft\.edit && !unread/);
  assert.match(source, /AppState\.currentState === 'active'\) glance\.page\(newest\)/);
});
