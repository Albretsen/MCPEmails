import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { afterAuthentication, bottomPage, createEntryStore, entryReady, exampleStack, firstScreen, accountTransition, previewTarget } from '../src/onboarding/entry.ts';
import { reduceSetup } from '../src/onboarding/model.ts';
import { transientGuide } from '../src/onboarding/progress.ts';

test('browser handoff cannot persist an account claim; legacy signup markers go to regular sign-in', async () => {
  const entries = new Map<string, string>();
  const device = createEntryStore({
    get: async key => entries.get(key) ?? null,
    set: async (key, value) => { entries.set(key, value); },
  });
  assert.equal(await device.read('staging'), 'Welcome');
  entries.set('mcpemails.staging.first-run.v1', 'signup');
  assert.equal(await device.read('staging'), 'SignIn');
  assert.equal(await device.read('fixture'), 'Welcome');
  const login = device.remember('staging');
  assert.equal(await device.read('staging'), 'SignIn');
  await login;
  assert.deepEqual([...entries.values()], ['returning']);
  const unavailable = async () => { throw new Error('unavailable'); };
  const blocked = createEntryStore({ get: unavailable, set: unavailable });
  await blocked.remember('staging');
  assert.equal(await blocked.read('staging'), 'SignIn');
});

test('new accounts start at mailbox, first-time existing users go home, restored users go home', () => {
  const first = { ...transientGuide(), firstVisit: true };
  const registration = afterAuthentication(first, true);
  assert.equal(registration.firstVisit, true);
  let setup = registration.progress.setup;
  assert.equal(setup.signedIn, true);
  assert.equal(setup.step, 'mailbox');
  setup = reduceSetup(setup, { type: 'next' });
  assert.equal(setup.step, 'assistant');
  setup = reduceSetup(setup, { type: 'assistant', assistant: 'ChatGPT' });
  setup = reduceSetup(setup, { type: 'next' });
  assert.equal(setup.step, 'approvals');
  assert.equal(reduceSetup(setup, { type: 'next' }), setup);
  const existing = afterAuthentication(first, false);
  assert.equal(existing.firstVisit, false);
  const known = { ...existing, firstVisit: false };
  assert.equal(afterAuthentication(known, true), known);
  assert.equal(afterAuthentication(known, false), known);
});

test('only exact development welcome links open a guest demo, preserving Attention links', () => {
  for (const scheme of ['com.mcpemails.staging', 'mcpemails-dev', 'com.mcpemails.mobile.dev']) {
    const url = scheme + '://preview/welcome';
    assert.equal(previewTarget(url, true), 'welcome');
    assert.equal(previewTarget(url, false), null);
    for (const suffix of ['#route', '/mailbox', '?auth=true', '/']) assert.equal(previewTarget(url + suffix, true), null);
    assert.equal(previewTarget(scheme + '://preview/attention/walkthrough', true), 'walkthrough');
  }
  assert.equal(previewTarget('https://preview/welcome', true), null);
  assert.equal(previewTarget(null, true), null);
});

test('explicit real staging selection affects only the signed-out destination', () => {
  assert.equal(firstScreen('Welcome'), 'Welcome');
  assert.equal(firstScreen('SignIn'), 'SignIn');
  for (const entry of ['Welcome', 'SignIn'] as const) {
    assert.equal(firstScreen(entry, 'new'), 'Register');
    assert.equal(firstScreen(entry, 'existing'), 'SignIn');
  }
});

test('canceling browser email signup discards credentials and returns to providers without duplicate login', () => {
  assert.equal(accountTransition(['Welcome', 'Register', 'Credentials'], 'SignIn'), 'replace');
  assert.equal(accountTransition(['Register', 'Credentials'], 'SignIn'), 'replace');
  assert.equal(accountTransition(['SignIn', 'Register', 'Credentials'], 'SignIn'), 'pop');
  assert.equal(accountTransition(['Welcome'], 'SignIn'), 'push');
  assert.equal(accountTransition(['Welcome', 'Demo', 'Result'], 'SignIn'), 'push');
});

test('Back from an account page reached through Examples keeps the picker, example and result', () => {
  const registration = ['Welcome', 'SignIn', 'Register', 'Demo', 'Example'];
  assert.equal(accountTransition(registration, 'Register'), 'push');
  const result = ['Welcome', 'SignIn', 'Demo', 'Result'];
  assert.equal(accountTransition(result, 'SignIn'), 'push');
  for (const page of ['SignIn', 'Register'] as const) {
    for (const end of [[], ['Example'], ['Result']]) {
      const history = [page, 'Demo', ...end];
      assert.equal(accountTransition(history, page), 'push');
      assert.equal(accountTransition([...history, page, 'Demo', ...end], page), 'push');
    }
  }
});

test('switching providers reuses only pages opened since the latest example picker', () => {
  const result = ['Welcome', 'SignIn', 'Register', 'Demo', 'Result'];
  assert.equal(accountTransition([...result, 'SignIn'], 'Register'), 'push');
  assert.equal(accountTransition([...result, 'SignIn', 'Register'], 'SignIn'), 'pop');
  assert.equal(accountTransition([...result, 'Register', 'SignIn'], 'Register'), 'pop');
  assert.equal(accountTransition([...result, 'Register', 'Credentials'], 'SignIn'), 'replace');
  assert.equal(accountTransition([...result, 'SignIn', 'Register', 'Credentials'], 'SignIn'), 'pop');
});

test('launch waits for the sign-in navigator and the actual methods or error, without delaying the welcome tour', () => {
  const loading = { environment: 'staging', automatic: false };
  assert.equal(entryReady(false, 'Welcome', undefined, loading), false);
  assert.equal(entryReady(true, null, undefined, loading), false);
  assert.equal(entryReady(true, 'Welcome', undefined, loading), true);
  assert.equal(entryReady(true, 'Welcome', 'existing', loading), false);
  assert.equal(entryReady(true, 'SignIn', undefined, loading), false);
  assert.equal(entryReady(true, 'SignIn', undefined, { ...loading, methods: null }), true);
  assert.equal(entryReady(false, 'SignIn', undefined, { ...loading, methods: { email: true } }), false);
  assert.equal(entryReady(true, 'SignIn', undefined, { ...loading, methods: { email: true } }), true);
  assert.equal(entryReady(true, 'SignIn', undefined, { ...loading, automatic: true }), true);
});

test('the way to the examples stays when other pages lie on top of the sign-in page', () => {
  const stack = (...names: string[]) => names.map(name => ({ key: name + '-key', name }));
  // Opened first: whatever is pushed on top, and after coming back.
  for (const routes of [stack('SignIn'), stack('SignIn', 'Credentials'), stack('SignIn', 'Credentials', 'Reset'), stack('SignIn', 'Help')])
    assert.equal(bottomPage(routes, 'SignIn-key'), true);
  // Reached from the examples: there is a way back already.
  for (const routes of [stack('Welcome', 'SignIn'), stack('Welcome', 'SignIn', 'Credentials'), stack('Welcome', 'Register', 'SignIn'), []])
    assert.equal(bottomPage(routes, 'SignIn-key'), false);
  // canGoBack() answers for the whole stack. It is right for a button that was just pressed,
  // but a page that is drawn by it changes with whatever lies on top.
  for (const file of ['src/onboarding/FirstRun.tsx', 'src/ui/Air.tsx'])
    assert.doesNotMatch(readFileSync(file, 'utf8'), /\bcanGoBack\b/, file);
});

test('Back from a completed practice returns to the same picker and entry screen, even after Undo', () => {
  for (const entry of ['SignIn', 'Welcome']) {
    const root = { name: entry, key: 'same-login' };
    const picker = { name: 'Demo', key: 'same-scroll-position' };
    const review = [root, picker, { name: 'Example' }, { name: 'Review' }];
    const approved = exampleStack(review, 'approved')!;
    assert.deepEqual(approved, { index: 2, routes: [root, picker, { name: 'Result', params: { decision: 'approved' } }] });
    assert.equal(approved.routes[0], root);
    assert.equal(approved.routes[1], picker);
    const undo = exampleStack(approved.routes, 'undo')!;
    assert.deepEqual(undo, { index: 3, routes: [root, picker, { name: 'Example', params: { id: 'reply' } }, { name: 'Review' }] });
    assert.deepEqual(exampleStack(undo.routes, 'rejected'), {
      index: 2, routes: [root, picker, { name: 'Result', params: { decision: 'rejected' } }],
    });
  }
  assert.equal(exampleStack([{ name: 'SignIn' }], 'undo'), undefined);
});

test('a second practice decision and Undo preserve the earlier example and result behind the account pages', () => {
  const earlier = [
    { name: 'SignIn' }, { name: 'Demo' }, { name: 'Example', params: { id: 'followup' } },
    { name: 'Register' }, { name: 'Demo' }, { name: 'Result', params: { decision: 'approved' } },
    { name: 'SignIn' }, { name: 'Demo' },
  ];
  const review = [...earlier, { name: 'Example', params: { id: 'reply' } }, { name: 'Review' }];
  const result = exampleStack(review, 'rejected')!;
  assert.deepEqual(result.routes, [...earlier, { name: 'Result', params: { decision: 'rejected' } }]);
  assert.deepEqual(exampleStack(result.routes, 'undo')?.routes, review);
});

test('Explore examples pushes the picker above sign-in instead of replacing the root', () => {
  const source = readFileSync('src/onboarding/FirstRun.tsx', 'utf8');
  assert.match(source, /openExamples=.*navigation\.navigate\('Demo'\)/);
  assert.doesNotMatch(source, /navigation\.replace\('Welcome'\)/);
});
