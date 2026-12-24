import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDraft } from '../src/approval/fixture.ts';
import { languages, translate } from '../src/i18n/index.ts';
import { addresses, addressInput, aroundInput, examples, labelColumn, normalizeRecipients, recipientError, suggestions, validEmail } from '../src/approval/addressUtils.ts';
import { formatSchedule, scheduleError, tomorrowAtNine } from '../src/approval/scheduleUtils.ts';

test('pasted lists support separators, display names, plus addresses and quoted names', () => {
  const list = 'Maya Chen <maya@example.com>; "Martin, Theo" <theo@example.com>,\n sam+studio@example.com\tlia@example.org, ';
  assert.equal(normalizeRecipients(list), 'maya@example.com, theo@example.com, sam+studio@example.com, lia@example.org');
  assert.deepEqual(addresses('alex@example.com;bad-address\n'), ['alex@example.com', 'bad-address']);
});

test('reject missing To, malformed tokens and duplicate addresses across every field', () => {
  const draft = { recipient: 'alex@example.com', cc: '', bcc: '' };
  assert.equal(recipientError(draft), null);
  assert.match(recipientError({ ...draft, recipient: ' ; ' })!, /To/);
  for (const key of ['recipient', 'cc', 'bcc']) {
    assert.match(recipientError({ ...draft, [key]: 'x@example.com, ALEX@example.com; alex@example.com' })!, /once/);
    assert.ok(recipientError({ ...draft, [key]: 'x@example.com, bad' }));
  }
  assert.match(recipientError({ ...draft, cc: 'x@example.com', bcc: 'X@example.com' })!, /once/);
  for (const bad of ['a..b@example.org', '.a@example.org', 'a@-example.org', 'a@@example.org', 'a@ex..com', 'a@domain', 'a@.']) {
    assert.equal(validEmail(bad), false);
  }
});

test('suggest by name or address excluding already chosen, duplicate and invalid entries', () => {
  const entries = [...examples, examples[0], { name: 'Chen', address: 'bad' }];
  assert.deepEqual(suggestions(entries, 'chen', []), [examples[0]]);
  assert.deepEqual(suggestions(entries, 'chen', ['MAYA@example.com']), []);
  assert.equal(suggestions(entries, '@example', []).length, 3);
});

test('Now is explicit. Malformed, impossible, elapsed and exactly current instants fail validation', () => {
  const now = Date.parse('2026-12-30T09:20:00.000Z');
  assert.equal(scheduleError(null, now), null);
  assert.equal(formatSchedule(null), 'Now');
  for (const invalid of ['', 'Monday', '2027-02-30T09:20:00.000Z', new Date(now - 1).toISOString(), new Date(now).toISOString()]) {
    assert.ok(scheduleError(invalid, now));
  }
  const future = new Date(now + 1).toISOString();
  assert.equal(scheduleError(future, now), null);
  assert.ok(scheduleError(future, now + 2));
  assert.match(formatSchedule(future), /2026/);
});

test('fixture is nine local time across month, year and daylight-saving boundaries', () => {
  for (const today of [new Date(2026, 11, 31, 23), new Date(2026, 2, 28, 12), new Date(2026, 9, 24, 10)]) {
    const tomorrow = new Date(tomorrowAtNine(today));
    assert.equal(tomorrow.getHours(), 9);
    assert.equal(tomorrow.getMinutes(), 0);
    assert.ok(tomorrow > today);
    assert.notEqual(tomorrow.getDate(), today.getDate());
  }
});

test('rapid full-buffer input events after choosing Theo keep each Bcc address once', () => {
  const chips = ['theo@example.com'];
  const sequence = 'sky@example.com,team@example.org,';
  let raw = chips[0];
  let pending = '';
  for (let i = 1; i <= sequence.length; i++) {
    const committed = addresses(raw.slice(0, raw.length - pending.length));
    assert.deepEqual(committed, chips);
    pending = sequence.slice(0, i);
    const event = addressInput(committed, pending);
    raw = event.raw;
    assert.equal(raw, chips[0] + ', ' + pending);
    if (pending.endsWith(',t')) {
      assert.equal(event.query, 't');
      assert.deepEqual(event.completed, [...chips, 'sky@example.com']);
    }
  }
  assert.deepEqual(addresses(raw), [...chips, 'sky@example.com', 'team@example.org']);
  assert.equal(recipientError({ recipient: 'maya@example.com', cc: '', bcc: raw }), null);
});

test('suggestion replaces only the final query after a paste, including multiple-word names', () => {
  const { query, completed } = addressInput(['alex@example.org'], 'Sky <sky@example.org>; Maya Ch');
  assert.equal(query, 'Maya Ch');
  assert.deepEqual(completed, ['alex@example.org', 'sky@example.org']);
  assert.deepEqual(suggestions(examples, query, completed), [examples[0]]);
});

test('an unfinished draft can be saved, a held email can’t', () => {
  const empty = { title: '', summary: '', mailbox: '', recipient: '', cc: '', bcc: '', scheduled: null, attachments: [] };
  assert.equal(validateDraft(empty, true), null);
  assert.equal(validateDraft({ ...empty, bcc: 'maya@example.com' }, true), null);
  // An address that is there still has to be one.
  assert.ok(validateDraft({ ...empty, cc: 'maya@' }, true));
  assert.ok(validateDraft(empty));
  assert.ok(validateDraft({ ...empty, recipient: 'maya@example.com' }));
  assert.ok(validateDraft({ ...empty, recipient: 'maya@example.com', title: 'Hi' }));
  assert.equal(validateDraft({ ...empty, recipient: 'maya@example.com', title: 'Hi', summary: 'Hi' }), null);
});

test('the address labels fit on one line in every language', () => {
  for (const language of languages) {
    const labels = ['To', 'Cc', 'Bcc'].map(label => translate(language, label));
    const column = labelColumn(labels, 16, 1);
    for (const label of labels) assert.ok(column >= [...label].length * 16 * (/[\u1100-\uffef]/.test(label) ? 1 : .55), language + ' ' + label);
    // And leave most of a small phone to the addresses.
    assert.ok(column < 150, language + ' ' + column);
    assert.ok(labelColumn(labels, 16, 2) >= column * 2 - 2);
  }
});

test('an address that is edited keeps its place while it is typed', () => {
  const [a, b, c] = ['a@example.com', 'b@example.com', 'c@example.com'];
  let { raw } = addressInput([a], b, [c]);
  for (const text of ['b@example.co', 'b2@example.com', 'b2@example.com, ', '', 'x', 'x y@example.com']) {
    raw = addressInput([a], text, [c]).raw;
    assert.deepEqual(aroundInput(raw, text, c), { before: [a], after: [c] });
    assert.deepEqual(addresses(raw), [a, ...addresses(text), c]);
  }
  for (const [before, after] of [[[], [b, c]], [[a, b], []], [[], []]]) {
    raw = addressInput(before, 'x@example.com', after).raw;
    assert.deepEqual(aroundInput(raw, 'x@example.com', after.join(', ')), { before, after });
  }
});
