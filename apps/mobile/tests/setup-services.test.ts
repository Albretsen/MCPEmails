/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { openSetupPage, openSignupPage, type SetupDestination } from '../src/onboarding/services.ts';

// This separate test process never imports React Native or opens a browser.
const runtime = globalThis as typeof globalThis & { __DEV__: boolean };
runtime.__DEV__ = true;
process.env.EXPO_PUBLIC_AUTH_ENV = 'staging';
const signedIn = { environment: 'staging', status: 'signedIn', userId: 'account-secret' };
const signedOut = { environment: 'staging', status: 'signedOut', userId: null };

test('handoff has fixed targets without any user information, production servers or credentials', async () => {
  const urls: string[] = [];
  const open = async (url: string) => { urls.push(url); };
  for (const key of ['mailbox', 'attention', 'gmail', 'outlook', 'icloud', 'imap', 'Claude', 'ChatGPT'] as const) {
    assert.equal(await openSetupPage(signedIn, key, open), true);
  }
  assert.equal(await openSignupPage(signedOut, open), true);
  assert.deepEqual(urls, [
    'https://staging.mcpemails.com/dashboard/inboxes',
    'https://staging.mcpemails.com/dashboard',
    ...['gmail', 'outlook', 'icloud', 'imap'].map(slug => 'https://staging.mcpemails.com/dashboard/inboxes?provider=' + slug),
    'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fstaging.mcpemails.com%2Fapi%2Fmcp',
    'https://chatgpt.com/plugins',
    'https://staging.mcpemails.com/signup',
  ]);
});

test('guest, fixture, wrong auth state and untrusted destination cannot initiate handoff', async () => {
  let calls = 0;
  const open = async () => { calls++; };
  for (const account of [null, { ...signedIn, environment: 'fixture' }, { ...signedOut, environment: 'fixture' },
    { ...signedIn, status: 'locked' }, { ...signedOut, status: 'submitting' }, { ...signedIn, userId: null }]) {
    assert.equal(await openSetupPage(account, 'mailbox', open), false);
    assert.equal(await openSignupPage(account, open), false);
  }
  assert.equal(await openSignupPage(signedIn, open), false);
  assert.equal(await openSetupPage(signedOut, 'mailbox', open), false);
  for (const key of ['usage', 'settings', '__proto__', 'constructor', 'https://example.invalid', 'mailbox?x=1']) {
    assert.equal(await openSetupPage(signedIn, key as SetupDestination, open), false);
  }
  try {
    runtime.__DEV__ = false;
    assert.equal(await openSetupPage(signedIn, 'Claude', async () => {}), true);
    assert.equal(await openSignupPage(signedOut, async () => {}), true);
    process.env.EXPO_PUBLIC_AUTH_ENV = 'production';
    assert.equal(await openSetupPage(signedIn, 'Claude', open), false);
    assert.equal(await openSignupPage(signedOut, open), false);
    runtime.__DEV__ = true;
    process.env.EXPO_PUBLIC_AUTH_ENV = 'fixture';
    assert.equal(await openSetupPage(signedIn, 'ChatGPT', open), false);
    assert.equal(await openSignupPage(signedOut, open), false);
  } finally {
    runtime.__DEV__ = true;
    process.env.EXPO_PUBLIC_AUTH_ENV = 'staging';
  }
  assert.equal(calls, 0);
});

test('OS handoff failure is recoverable and exposes no native errors', async () => {
  const fail = async () => { throw new Error('private diagnostic'); };
  assert.equal(await openSetupPage(signedIn, 'Claude', fail), false);
  assert.equal(await openSignupPage(signedOut, fail), false);
});

test('account settings use fixed staging pages and never launch from a paired account', async () => {
  const targets: string[] = [];
  const open = async (url: string) => { targets.push(url); };
  for (const page of ['security', 'members', 'keys'] as const) {
    assert.equal(await openSetupPage({ ...signedIn, automatic: true }, page, open), false);
    assert.equal(await openSetupPage(signedIn, page, open), true);
    assert.equal(targets.pop(), 'https://staging.mcpemails.com/dashboard/' + page);
    assert.equal(targets.length, 0);
  }
});
