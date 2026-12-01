// Run: npm run test:onboarding
//
// The rules behind the "Welcome to <workspace>" checklist (MCPE-7): who gets
// it, which steps it has, when each is done, and how its state is saved in
// user_metadata.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WELCOME_METADATA_KEY,
  WELCOME_WINDOW_DAYS,
  inboxesAwaitingCompanyChoice,
  isWelcomeAction,
  welcomeEligible,
  welcomeFlags,
  welcomeShowsAtLoad,
  welcomeSteps,
  withWelcomeAction,
} from './welcome-checklist.ts';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-12-01T12:00:00Z');
const ago = (days: number) => new Date(now - days * DAY).toISOString();

test('eligible: a recent member, admin or viewer who is not the owner', () => {
  for (const role of ['member', 'admin', 'viewer']) {
    assert.equal(welcomeEligible({ role, isOwner: false, joinedAt: ago(1), dismissed: false, now }), true, role);
  }
});

test('not eligible: the owner, a dismissed card, an old or unknown join, no role', () => {
  assert.equal(welcomeEligible({ role: 'owner', isOwner: true, joinedAt: ago(1), dismissed: false, now }), false);
  assert.equal(welcomeEligible({ role: 'admin', isOwner: true, joinedAt: ago(1), dismissed: false, now }), false);
  assert.equal(welcomeEligible({ role: 'member', isOwner: false, joinedAt: ago(1), dismissed: true, now }), false);
  assert.equal(welcomeEligible({ role: 'member', isOwner: false, joinedAt: ago(WELCOME_WINDOW_DAYS + 1), dismissed: false, now }), false);
  assert.equal(welcomeEligible({ role: 'member', isOwner: false, joinedAt: null, dismissed: false, now }), false);
  assert.equal(welcomeEligible({ role: 'member', isOwner: false, joinedAt: 'nope', dismissed: false, now }), false);
  assert.equal(welcomeEligible({ role: null, isOwner: false, joinedAt: ago(1), dismissed: false, now }), false);
});

test('a member has three steps, none done on arrival', () => {
  const r = welcomeSteps({ flags: {}, role: 'member', ownInboxCount: 0, aiConnected: false, firstCallAt: null });
  assert.deepEqual(r.steps.map((s) => s.id), ['access', 'mailbox', 'ai']);
  assert.deepEqual(r.steps.map((s) => s.done), [false, false, false]);
  assert.equal(r.steps[1].state, 'todo');
  assert.equal(r.steps[2].state, 'connect');
  assert.equal(r.doneCount, 0);
  assert.equal(r.allDone, false);
});

test('a viewer has no mailbox step', () => {
  const r = welcomeSteps({ flags: {}, role: 'viewer', ownInboxCount: 0, aiConnected: false, firstCallAt: null });
  assert.deepEqual(r.steps.map((s) => s.id), ['access', 'ai']);
});

test('done states: seen, own mailbox or skipped, connected then first call', () => {
  const seen = welcomeSteps({ flags: { accessSeen: true }, role: 'member', ownInboxCount: 0, aiConnected: false, firstCallAt: null });
  assert.equal(seen.steps[0].done, true);

  const own = welcomeSteps({ flags: {}, role: 'member', ownInboxCount: 1, aiConnected: false, firstCallAt: null });
  assert.equal(own.steps[1].done, true);
  assert.equal(own.steps[1].state, 'done');

  const skipped = welcomeSteps({ flags: { mailboxSkipped: true }, role: 'member', ownInboxCount: 0, aiConnected: false, firstCallAt: null });
  assert.equal(skipped.steps[1].done, true);
  assert.equal(skipped.steps[1].state, 'skipped');

  const waiting = welcomeSteps({ flags: {}, role: 'member', ownInboxCount: 0, aiConnected: true, firstCallAt: null });
  assert.equal(waiting.steps[2].done, false, 'a connected app is not done until the first call lands');
  assert.equal(waiting.steps[2].state, 'waiting');

  const all = welcomeSteps({ flags: { accessSeen: true, mailboxSkipped: true }, role: 'member', ownInboxCount: 0, aiConnected: true, firstCallAt: ago(0) });
  assert.equal(all.allDone, true);
  assert.equal(all.doneCount, 3);
});

test('flags are saved per workspace and read back; junk is ignored', () => {
  let meta: Record<string, unknown> = { other: 1 };
  meta = { ...meta, [WELCOME_METADATA_KEY]: withWelcomeAction(meta, 'ws-a', 'access_seen') };
  meta = { ...meta, [WELCOME_METADATA_KEY]: withWelcomeAction(meta, 'ws-a', 'skip_mailbox') };
  meta = { ...meta, [WELCOME_METADATA_KEY]: withWelcomeAction(meta, 'ws-b', 'dismiss') };
  assert.deepEqual(welcomeFlags(meta, 'ws-a'), { accessSeen: true, mailboxSkipped: true });
  assert.deepEqual(welcomeFlags(meta, 'ws-b'), { dismissed: true });
  assert.deepEqual(welcomeFlags(meta, 'ws-c'), {});

  meta = { ...meta, [WELCOME_METADATA_KEY]: withWelcomeAction(meta, 'ws-a', 'unskip_mailbox') };
  assert.deepEqual(welcomeFlags(meta, 'ws-a'), { accessSeen: true });

  assert.deepEqual(welcomeFlags({ [WELCOME_METADATA_KEY]: 'x' }, 'ws-a'), {});
  assert.deepEqual(welcomeFlags({ [WELCOME_METADATA_KEY]: { 'ws-a': { dismissed: 'yes', accessSeen: true } } }, 'ws-a'), { accessSeen: true });
  assert.deepEqual(welcomeFlags(null, 'ws-a'), {});
});

test('the saved map stays bounded, newest kept', () => {
  let meta: Record<string, unknown> = {};
  for (let i = 0; i < 30; i += 1) {
    meta = { [WELCOME_METADATA_KEY]: withWelcomeAction(meta, `ws-${i}`, 'access_seen') };
  }
  const keys = Object.keys(meta[WELCOME_METADATA_KEY] as object);
  assert.equal(keys.length, 20);
  assert.equal(keys.includes('ws-29'), true);
  assert.equal(keys.includes('ws-0'), false);
});

test('only known actions are accepted', () => {
  assert.equal(isWelcomeAction('dismiss'), true);
  assert.equal(isWelcomeAction('access_seen'), true);
  assert.equal(isWelcomeAction('DISMISS'), false);
  assert.equal(isWelcomeAction(undefined), false);
  assert.equal(isWelcomeAction({ action: 'dismiss' }), false);
});

test('the company choice applies only to mailboxes connected after it was made, and only while private', () => {
  const own = [
    { id: 'old', visibility: 'private' },
    { id: 'new', visibility: 'private' },
    { id: 'new-company', visibility: 'company' },
  ];
  assert.deepEqual(inboxesAwaitingCompanyChoice({ choice: 'company', before: ['old'] }, own), ['new']);
  assert.deepEqual(inboxesAwaitingCompanyChoice({ choice: 'private', before: [] }, own), []);
  assert.deepEqual(inboxesAwaitingCompanyChoice(null, own), []);
  assert.deepEqual(inboxesAwaitingCompanyChoice({ choice: 'company', before: 'x' as unknown as string[] }, own), []);
});

test('shows at load: decided from the server facts, before any client fetch', () => {
  const facts = { eligible: true, workspaceId: 'ws-a', role: 'member', flags: {}, aiConnected: false, firstCallAt: null };
  const at = { workspaceId: 'ws-a', ownInboxCount: 0 };
  assert.equal(welcomeShowsAtLoad(facts, at), true);
  // Dismissed, owner, or out of the window: the server says not eligible.
  assert.equal(welcomeShowsAtLoad({ eligible: false }, at), false);
  assert.equal(welcomeShowsAtLoad(null, at), false);
  assert.equal(welcomeShowsAtLoad(undefined, at), false);
  // Facts for another workspace never show here.
  assert.equal(welcomeShowsAtLoad(facts, { ...at, workspaceId: 'ws-b' }), false);
  // Every step already done: nothing to show.
  const done = { ...facts, flags: { accessSeen: true }, aiConnected: true, firstCallAt: '2026-12-01T10:00:00Z' };
  assert.equal(welcomeShowsAtLoad(done, { ...at, ownInboxCount: 1 }), false);
  assert.equal(welcomeShowsAtLoad(done, at), true, 'the mailbox step is still open');
  assert.equal(welcomeShowsAtLoad({ ...done, role: 'viewer' }, at), false, 'a viewer has no mailbox step');
});
