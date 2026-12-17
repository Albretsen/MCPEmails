/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import { providerAction } from '../src/ui/registration.ts';

const staging = {
  environment: 'staging', status: 'signedOut',
  signInWithGoogle: async () => {},
  signInWithApple: async () => {},
  signInWithGitHub: async () => {},
};

test('registration reuses only the corresponding guarded staging sign-in handlers', () => {
  assert.equal(providerAction(staging, 'google'), staging.signInWithGoogle);
  assert.equal(providerAction(staging, 'apple'), staging.signInWithApple);
  assert.equal(providerAction(staging, 'github'), staging.signInWithGitHub);
});

test('guest previews, fixture registration and all non-idle states exclude provider actions', () => {
  for (const id of ['google', 'apple', 'github'] as const) {
    assert.equal(providerAction(null, id), null);
    assert.equal(providerAction({ ...staging, environment: 'fixture' }, id), null);
    for (const status of ['submitting', 'signedIn', 'locked', 'unlocking', 'restoring', 'offline', 'signingOut']) {
      assert.equal(providerAction({ ...staging, status }, id), null);
    }
  }
});

import { testSignInAction, testSignInEnabled, developmentEntry } from '../src/ui/registration.ts';

test('test sign-in defaults on only in explicit staging development and supports opt-out', () => {
  assert.equal(testSignInEnabled(true, 'staging'), true);
  assert.equal(testSignInEnabled(true, 'staging', 'enabled'), true);
  assert.equal(testSignInEnabled(true, 'staging', 'disabled'), false);
  assert.equal(testSignInEnabled(true, 'staging', 'invalid'), false);
  assert.equal(testSignInEnabled(false, 'staging', 'enabled'), false);
  for (const environment of [undefined, 'fixture', 'production']) {
    assert.equal(testSignInEnabled(true, environment, 'enabled'), false);
  }
});

test('only a ready development account can replace the provider buttons', () => {
  assert.equal(developmentEntry(true, true, false), 'buttons');
  assert.equal(developmentEntry(true, true, true), 'automatic');
  for (const automatic of [false, true]) {
    assert.equal(developmentEntry(false, true, automatic), 'regular');
    assert.equal(developmentEntry(true, false, automatic), 'regular');
  }
  let calls = 0;
  const enter = () => { calls++; };
  assert.equal(testSignInAction(false, null, enter), null);
  assert.equal(testSignInAction(true, staging, enter), null);
  assert.equal(testSignInAction(true, null), null);
  const start = testSignInAction(true, null, enter);
  assert.equal(start, enter);
  start?.();
  assert.equal(calls, 1);
});
