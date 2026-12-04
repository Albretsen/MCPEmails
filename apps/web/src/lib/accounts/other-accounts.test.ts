// One person, one account (MCPE-16): the web side of the cross-account lookups.
// Run with: npm run test:other-accounts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  connectedInAnotherAccount,
  loadOtherAccountNotice,
  otherAccountNotice,
  type OtherAccountRow,
} from './other-accounts.ts';
import { switchAccountLoginUrl } from '../auth/switch-account.ts';

const owned = (over: Partial<OtherAccountRow> = {}): OtherAccountRow => ({
  match: 'mailbox', masked_email: 'a***@corp.com', mailbox_count: 2, paid: true, held_count: 0, ...over,
});

test('no rows, no notice', () => {
  assert.equal(otherAccountNotice([]), null);
  assert.equal(otherAccountNotice(null), null);
});

test('an owned account that holds something is named by its masked address with counts', () => {
  assert.deepEqual(otherAccountNotice([owned()]), { kind: 'owned', maskedEmail: 'a***@corp.com', mailboxes: 2, paid: true, held: 0 });
});

test('an empty owned account is not worth a banner', () => {
  assert.equal(otherAccountNotice([owned({ mailbox_count: 0, paid: false, held_count: 0 })]), null);
});

test('the account holding a held send wins over a larger one', () => {
  const n = otherAccountNotice([owned({ masked_email: 'b***@x.com', mailbox_count: 5 }), owned({ masked_email: 'c***@y.com', mailbox_count: 1, paid: false, held_count: 1 })]);
  assert.equal(n?.kind === 'owned' ? n.maskedEmail : null, 'c***@y.com');
});

test('a row without a masked address is never shown as an owned account', () => {
  assert.equal(otherAccountNotice([owned({ masked_email: 'full@corp.com' })]), null);
  assert.equal(otherAccountNotice([owned({ masked_email: null })]), null);
});

test('login_connected alone gives the address-free notice; an owned row beats it', () => {
  const lc: OtherAccountRow = { match: 'login_connected', masked_email: null, mailbox_count: null, paid: null, held_count: null };
  assert.deepEqual(otherAccountNotice([lc]), { kind: 'login_connected' });
  assert.equal(otherAccountNotice([lc, owned()])?.kind, 'owned');
});

test('a failed lookup shows nothing rather than throwing', async () => {
  const failing = { rpc: async () => ({ data: null, error: { message: 'boom' } }) };
  const throwing = { rpc: async () => { throw new Error('down'); } };
  assert.equal(await loadOtherAccountNotice(failing as never), null);
  assert.equal(await loadOtherAccountNotice(throwing as never), null);
});

function fakeDb(memberships: string[], inboxWorkspaces: string[], seen: { emails?: string[] } = {}) {
  return {
    from(table: string) {
      return {
        select() {
          return {
            eq: async () => ({ data: table === 'workspace_members' ? memberships.map((workspace_id) => ({ workspace_id })) : [], error: null }),
            in(_col: string, values: string[]) {
              seen.emails = values;
              return { is: async () => ({ data: inboxWorkspaces.map((workspace_id) => ({ workspace_id })), error: null }) };
            },
          };
        },
      };
    },
  };
}

test('connectedInAnotherAccount: true only for a workspace the person is not in', async () => {
  assert.equal(await connectedInAnotherAccount(fakeDb(['w1'], ['w1']) as never, 'u1', 'a@corp.com'), false);
  assert.equal(await connectedInAnotherAccount(fakeDb(['w1', 'w2'], ['w1', 'w2']) as never, 'u1', 'a@corp.com'), false);
  assert.equal(await connectedInAnotherAccount(fakeDb(['w1'], ['w1', 'w9']) as never, 'u1', 'a@corp.com'), true);
});

test('connectedInAnotherAccount: matches the lower-cased address too', async () => {
  const seen: { emails?: string[] } = {};
  await connectedInAnotherAccount(fakeDb(['w1'], [], seen) as never, 'u1', 'Kari@Corp.com');
  assert.deepEqual(seen.emails, ['Kari@Corp.com', 'kari@corp.com']);
});

test('connectedInAnotherAccount: false on missing input or a failing database', async () => {
  assert.equal(await connectedInAnotherAccount(fakeDb([], ['w9']) as never, '', 'a@corp.com'), false);
  assert.equal(await connectedInAnotherAccount(fakeDb([], ['w9']) as never, 'u1', ''), false);
  const broken = { from() { throw new Error('down'); } };
  assert.equal(await connectedInAnotherAccount(broken as never, 'u1', 'a@corp.com'), false);
});

test('switchAccountLoginUrl carries only a same-origin path', () => {
  assert.equal(switchAccountLoginUrl('/authorize?client_id=x&state=y'), '/login?redirect=%2Fauthorize%3Fclient_id%3Dx%26state%3Dy');
  assert.equal(switchAccountLoginUrl('//evil.example'), '/login');
  assert.equal(switchAccountLoginUrl('https://evil.example'), '/login');
  assert.equal(switchAccountLoginUrl(null), '/login');
});
