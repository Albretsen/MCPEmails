import assert from 'node:assert/strict';
import test from 'node:test';
import { accountLabels } from '../src/settings/identity.ts';
import type { AttentionItem, Mailbox } from '../src/settings/contract.ts';
import { emptyFeed, inboxesState, inboxState, notChecked, outdated, showPullRefresh } from '../src/settings/feedState.ts';
import { sampleSettings } from '../src/settings/presentation.ts';
import { undo } from '../src/ui/undo.ts';

test('a setup or browser refresh never pulls the Attention scroll position down', () => {
  assert.equal(showPullRefresh(false, false, true), false);
  assert.equal(showPullRefresh(true, false, true), false);
  assert.equal(showPullRefresh(true, true, true), true);
  assert.equal(showPullRefresh(false, true, true), false);
  assert.equal(showPullRefresh(true, true, false), false);
});

test('somebody who pulls without a connection gets one answer, and it is gone once something is', () => {
  const message = 'Couldn’t refresh. Check your connection and try again.';
  notChecked();
  const putAway = notChecked();
  assert.deepEqual([undo.get()?.message, undo.get()?.phase], [message, 'failed']);
  putAway();
  assert.equal(undo.get(), undefined);
  // Read and put away already. Nothing else is touched.
  undo.tell({ message: 'Couldn’t approve', failed: true });
  putAway();
  assert.equal(undo.get()?.message, 'Couldn’t approve');
  undo.clear();
});

test('one look that fails doesn’t take back that everything is done, but an old answer says nothing', () => {
  const seen = 1_000_000;
  assert.deepEqual([outdated(1, seen, seen + 3_600_000), outdated(2, seen, seen + 60_000), outdated(2, seen, seen + 60_001)], [false, false, true]);
  // No answer since the app was opened, or a clock that was set back.
  assert.deepEqual([outdated(1, 0), outdated(2, 0), outdated(2, seen, seen - 1)], [false, true, true]);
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

/** An account with these inboxes. `error` is what the server also lists in Attention. */
function account(...states: string[]) {
  const [box] = sampleSettings().mailboxes;
  const mailboxes = states.map((status, i): Mailbox => ({ ...box, id: 'box' + i, status }));
  const attention = mailboxes.filter(({ status }) => status === 'error').map(({ id }): AttentionItem =>
    ({ id: 'item' + id, mailboxId: id, kind: 'disconnected', subject: 'Mailbox disconnected', createdAt: '', recipients: [], revision: 0 }));
  return { mailboxes, attention };
}

test('Settings says that an inbox needs attention exactly when Attention lists it', () => {
  const { mailboxes, attention } = account('active', 'pending', 'error');
  assert.deepEqual(mailboxes.map(box => inboxState({ attention }, box)), ['connected', 'unfinished', 'attention']);
  // A failed send or a request says nothing about the inbox itself.
  const other = attention.map(item => ({ ...item, kind: 'failed' as const }));
  assert.equal(inboxState({ attention: other }, mailboxes[0]), 'connected');
  // Whatever the status says: Attention has it, so it needs attention.
  assert.equal(inboxState({ attention: [{ ...attention[0], mailboxId: 'box0' }] }, mailboxes[0]), 'attention');
});

test('the summary of all inboxes names the most urgent thing only', () => {
  const text = (...states: string[]) => inboxesState(account(...states)).text;
  assert.equal(text(), 'No inboxes');
  assert.equal(text('active'), 'Connected');
  assert.equal(text('active', 'active'), 'All connected');
  assert.equal(text('active', 'pending'), '1 not finished');
  assert.equal(text('pending', 'pending'), '2 not finished');
  assert.equal(text('error', 'pending', 'active'), '1 needs attention');
  assert.equal(text('error', 'error'), '2 need attention');
  assert.deepEqual(['active', 'pending', 'error'].map(status => inboxesState(account(status)).state), ['connected', 'unfinished', 'attention']);
});
