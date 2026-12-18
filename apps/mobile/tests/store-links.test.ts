/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { openSetupPage, type SetupDestination } from '../src/onboarding/services.ts';

test('deletion and privacy use fixed, credential-free links for live staging accounts only', async () => {
  (globalThis as typeof globalThis & { __DEV__: boolean }).__DEV__ = true;
  process.env.EXPO_PUBLIC_AUTH_ENV = 'staging';
  const urls: string[] = [];
  const open = async (url: string) => { urls.push(url); };
  const context = 'deleteAccount.1900000000000.' + 'r'.repeat(22) + '.' + 'h'.repeat(43);
  const account = {
    environment: 'staging', userId: 'private-id', status: 'signedIn',
    async request<T>() { return { context, user: { id: 'private-id' }, workspaceId: 'workspace', paired: false } as T; },
  };
  for (const destination of ['privacy', 'deleteAccount'] as const) {
    assert.equal(await openSetupPage(account, destination, open), true);
    for (const invalid of [{ automatic: true }, { environment: 'fixture' }, { userId: null }, { status: 'signedOut' }]) {
      assert.equal(await openSetupPage({ ...account, ...invalid }, destination, open), false);
    }
  }
  for (const destination of ['settings', 'usage', 'billing', 'pricing']) {
    assert.equal(await openSetupPage(account, destination as SetupDestination, open), false);
  }
  assert.deepEqual(urls, ['https://staging.mcpemails.com/privacy?view=reader', 'https://staging.mcpemails.com/api/mobile/handoff?context=' + context]);
});
