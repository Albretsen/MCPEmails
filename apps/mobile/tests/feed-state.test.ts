import assert from 'node:assert/strict';
import test from 'node:test';
import { accountLabels } from '../src/settings/identity.ts';
import { emptyFeed, showPullRefresh } from '../src/settings/feedState.ts';

test('a setup or browser refresh never pulls the Attention scroll position down', () => {
  assert.equal(showPullRefresh(false, false, true), false);
  assert.equal(showPullRefresh(true, false, true), false);
  assert.equal(showPullRefresh(true, true, true), true);
  assert.equal(showPullRefresh(false, true, true), false);
  assert.equal(showPullRefresh(true, true, false), false);
});

test('relay identifiers stay in account details and never become names or workspace titles', () => {
  const email = 'z81abcde20@privaterelay.appleid.com';
  const user = { id: 'owner', email, displayName: 'Z81AbCde20' };
  for (const workspaceName of [undefined, email, 'z81abcde20', 'Z81abcde20’s workspace']) {
    assert.deepEqual(accountLabels({ user, workspaceName }), {
      profile: 'Apple account', detail: email, workspace: 'Personal workspace',
    });
  }
  assert.equal(accountLabels({ user: { ...user, email: 'z81abcde20@private.icloud.com' } }).profile, 'Apple account');
  assert.deepEqual(accountLabels({ user: { ...user, displayName: 'Jean' }, workspaceName: 'Editorial' }), {
    profile: 'Jean', detail: email, workspace: 'Editorial',
  });
  assert.equal(accountLabels({ user: { id: 'owner', email: 'user@example.com' } }).workspace, 'Unnamed workspace');
});

test('only a connected inbox earns the clear checkmark', () => {
  assert.equal(emptyFeed([]).icon.ios, 'tray');
  assert.equal(emptyFeed([{ status: 'disconnected' }]).connected, false);
  assert.equal(emptyFeed([{ status: 'active' }]).icon.ios, 'checkmark.circle');
});
