// ---------------------------------------------------------------------------
// Dismissed dashboard notices, saved in user_metadata (dismissed-notices.ts).
//
// Pins: only known key shapes are stored; the list has no duplicates and is
// capped; the other-account key follows the ACCOUNT, not its counts; the
// mailbox line is keyed per mailbox, so only a newly flagged one comes back.
//
// Run: npm run test:other-accounts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DISMISSED_NOTICES_KEY,
  MAX_DISMISSED_NOTICES,
  dismissedNoticeList,
  elsewhereDismissKey,
  isDismissKey,
  otherAccountDismissKey,
  undismissedElsewhere,
  withDismissedNotice,
} from './dismissed-notices.ts';

test('isDismissKey accepts the known shapes and nothing else', () => {
  assert.equal(isDismissKey('oa:login'), true);
  assert.equal(isDismissKey('oa:1x2y3z'), true);
  assert.equal(isDismissKey('elsewhere:3f1c2a9e-0000-4000-8000-000000000001'), true);
  assert.equal(isDismissKey('review:trustpilot'), true);
  assert.equal(isDismissKey('review:trustpilot-opened'), true);
  assert.equal(isDismissKey('review:other'), false);
  assert.equal(isDismissKey('oa:'), false);
  assert.equal(isDismissKey('elsewhere:'), false);
  assert.equal(isDismissKey('welcome:ws'), false);
  assert.equal(isDismissKey('oa:a***@corp.com'), false);
  assert.equal(isDismissKey(`elsewhere:${'a'.repeat(65)}`), false);
  assert.equal(isDismissKey(42), false);
});

test('dismissedNoticeList reads only valid keys, once each', () => {
  assert.deepEqual(dismissedNoticeList(null), []);
  assert.deepEqual(dismissedNoticeList({}), []);
  assert.deepEqual(dismissedNoticeList({ [DISMISSED_NOTICES_KEY]: 'oa:login' }), []);
  assert.deepEqual(
    dismissedNoticeList({ [DISMISSED_NOTICES_KEY]: ['oa:login', 'bad key', 'oa:login', 'elsewhere:i1', 7] }),
    ['oa:login', 'elsewhere:i1'],
  );
});

test('withDismissedNotice adds once, newest last, and keeps the list short', () => {
  const one = withDismissedNotice({}, 'oa:login');
  assert.deepEqual(one, ['oa:login']);
  const again = withDismissedNotice({ [DISMISSED_NOTICES_KEY]: ['oa:login', 'elsewhere:i1'] }, 'oa:login');
  assert.deepEqual(again, ['elsewhere:i1', 'oa:login']);
  assert.deepEqual(withDismissedNotice({}, 'not a key'), []);
  let meta: Record<string, unknown> = {};
  for (let i = 0; i < MAX_DISMISSED_NOTICES + 10; i += 1) {
    meta = { [DISMISSED_NOTICES_KEY]: withDismissedNotice(meta, elsewhereDismissKey(`i${i}`)) };
  }
  const list = meta[DISMISSED_NOTICES_KEY] as string[];
  assert.equal(list.length, MAX_DISMISSED_NOTICES);
  assert.equal(list.at(-1), `elsewhere:i${MAX_DISMISSED_NOTICES + 9}`);
  assert.equal(list.includes('elsewhere:i0'), false, 'the oldest fall off');
});

test('otherAccountDismissKey follows the account, not what it holds', () => {
  const a = { kind: 'owned', maskedEmail: 'a***@corp.com', mailboxes: 1, paid: false, held: 0 };
  const key = otherAccountDismissKey(a);
  assert.equal(isDismissKey(key), true);
  assert.equal(otherAccountDismissKey({ ...a, mailboxes: 4, paid: true, held: 3 } as typeof a), key);
  assert.equal(otherAccountDismissKey({ ...a, maskedEmail: 'A***@CORP.COM' }), key, 'case does not matter');
  assert.notEqual(otherAccountDismissKey({ ...a, maskedEmail: 'b***@corp.com' }), key);
  assert.equal(otherAccountDismissKey({ kind: 'login_connected' }), 'oa:login');
  assert.equal(otherAccountDismissKey(null), null);
  assert.equal(otherAccountDismissKey({ kind: 'owned' }), null);
});

test('undismissedElsewhere: per mailbox, so only a newly flagged one shows', () => {
  const inboxes = [
    { id: 'i1', address: 'a@corp.com', connectedElsewhere: true },
    { id: 'i2', address: 'b@corp.com', connectedElsewhere: true },
    { id: 'i3', address: 'c@corp.com' },
    { id: 'i4', connectedElsewhere: true },
  ];
  assert.deepEqual(undismissedElsewhere(inboxes, []).map((i) => i.id), ['i1', 'i2']);
  assert.deepEqual(undismissedElsewhere(inboxes, ['elsewhere:i1']).map((i) => i.id), ['i2']);
  assert.deepEqual(undismissedElsewhere(inboxes, ['elsewhere:i1', 'elsewhere:i2']), []);
  assert.deepEqual(undismissedElsewhere(null, null), []);
});
