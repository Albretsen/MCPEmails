import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDraft } from '../src/approval/fixture.ts';
import { languages, translate } from '../src/i18n/index.ts';
import { finished, keepLines, linesOf, addresses, addressInput, editLine, examples, labelColumn, leaveLine, limitProblem, lineOf, normalizeRecipients, rawOf, recipientError, removeFrom, suggestions, validEmail } from '../src/approval/addressUtils.ts';
import { formatSchedule, scheduleError, tomorrowAtNine } from '../src/approval/scheduleUtils.ts';
import { clock } from '../src/i18n/dates.ts';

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
  assert.deepEqual(suggestions([entries], 'chen', []), [examples[0]]);
  assert.deepEqual(suggestions([entries], 'chen', ['MAYA@example.com']), []);
  assert.equal(suggestions([entries], '@example', []).length, 3);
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
  // Written like every other time in the app, without a zone or its name.
  assert.equal(formatSchedule(future, new Date(now)), 'Today, ' + clock(future));
  assert.equal(formatSchedule('someday'), 'Unknown time');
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
  assert.deepEqual(suggestions([examples], query, completed), [examples[0]]);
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
    const width = (label: string) => [...label].reduce((sum, letter) => sum + (/[\u1100-\uffef]/.test(letter) ? 16 : 16 * .55), 0);
    for (const label of labels) assert.ok(column >= width(label), language + ' ' + label);
    // And leave most of a small phone to the addresses.
    assert.ok(column < 150, language + ' ' + column);
    assert.ok(labelColumn(labels, 16, 2) >= column * 2 - 2);
  }
});

const [a, b, c] = ['a@example.com', 'b@example.com', 'c@example.com'];
const three = [a, b, c].join(', ');

test('an address that is edited replaces its chip and is never beside it', () => {
  for (const [index, address] of [a, b, c].entries()) {
    const editing = editLine(lineOf(three), index);
    assert.equal(editing.text, address);
    assert.ok(![...editing.before, ...editing.after].includes(address));
    // Saving, or a lock, while it is edited. Then leaving or Enter without typing.
    assert.equal(rawOf(editing), three);
    assert.deepEqual(leaveLine(editing), lineOf(three));
    assert.deepEqual(leaveLine(leaveLine(editing)), lineOf(three));
    const typed = { ...editing, text: address + 'x' };
    const expected = [a, b, c].map(old => old === address ? old + 'x' : old);
    assert.deepEqual(addresses(rawOf(typed)), expected);
    assert.deepEqual(leaveLine(typed), lineOf(expected.join(', ')));
    // The editor that opens again after a lock starts from what was saved in memory.
    assert.deepEqual(lineOf(rawOf(typed)).before, expected);
  }
});

test('from one address to another, or with one half typed, nothing is lost or repeated', () => {
  let line = lineOf(three);
  for (const index of [0, 1, 0, 1, 1]) {
    line = editLine(line, index);
    assert.equal(rawOf(line), three);
    assert.equal(line.before.length + line.after.length, 2);
  }
  assert.deepEqual(editLine({ before: [a], text: 'new@example.com, ', after: [c] }, 1), { before: [a, 'new@example.com'], text: c, after: [] });
  assert.deepEqual(editLine({ before: [a], text: 'new@example.com', after: [c] }, 0), { before: [], text: a, after: ['new@example.com', c] });
  assert.deepEqual(removeFrom({ before: [a], text: 'x', after: [b, c] }, 1), { before: [a], text: 'x', after: [c] });
  assert.deepEqual(leaveLine({ before: [a], text: '', after: [c] }), { before: [a], text: '', after: [c] });
  assert.equal(rawOf({ before: [a], text: '', after: [c] }), [a, c].join(', '));
  assert.deepEqual(leaveLine({ before: [], text: ' ', after: [] }), lineOf(''));
});

test('the recipient fields write the draft only from that state', () => {
  const source = readFileSync('src/approval/Recipients.tsx', 'utf8');
  assert.equal(source.match(/onChange\(/g)!.length, 1);
  assert.match(source, /const raw = rawOf\(next\);\s+onChange\(/);
  // The field that was left lets go of the focus.
  assert.match(source, /reopen\(current => current === key \? undefined : current\);\s+const line = latest\.current\[key\];\s+if \(!line\.text \|\| leaving\.current\) return;\s+ended\.current = \{ key, line, at: Date\.now\(\) \};\s+update\(key, leaveLine\(line\)\)/);
});

test('a typed address takes its own line once it no longer fits beside a chip', () => {
  // The same text, in the same style, decides the size. The field only fills it, so it is never remounted.
  const source = readFileSync('src/approval/Recipients.tsx', 'utf8');
  assert.match(source, /<View key="input" collapsable=\{false\} style=\{rests \? s\.resting : s\.typing\}[^>]*>\s+<Text [^>]*style=\{\[s\.input, s\.measure\]\}>\{input\}<\/Text>\s+<Field /);
  assert.match(source, /style=\{\[s\.input, StyleSheet\.absoluteFill,/);
});

test('a line full of addresses has no empty line for the next one, and a tap anywhere on it still opens the field', () => {
  const source = readFileSync('src/approval/Recipients.tsx', 'utf8');
  // Only while nobody types in it and nothing is half typed. Without an address the field itself is what is tapped.
  assert.match(source, /const rests = focused !== key && !input && !!chips\.length;/);
  assert.match(source, /const begin = \(\) => inputs\.current\[key\]\?\.focus\(\);/);
  // The label and the space around the addresses. A screen reader has one button for it, not a field without a size.
  assert.match(source, /<Pressable accessible=\{rests\} accessibilityRole="button" accessibilityLabel=\{label \+ ', ' \+ t\('Add recipients'\)\} onPress=\{begin\}/);
  assert.match(source, /<Pressable accessible=\{false\} style=\{\[s\.chips, [^\n]*onPress=\{begin\}>/);
  assert.match(source, /accessibilityElementsHidden=\{rests\} importantForAccessibility=\{rests \? 'no-hide-descendants' : 'auto'\}/);
  // A field without a size can't be focused on Android.
  assert.match(source, /resting: \{ position: 'absolute', right: 0, bottom: 0, width: 1, height: 1, opacity: 0 \}/);
});

test('an address that was half typed when the app was left is text again', () => {
  const draft = { recipient: 'a@example.com', cc: 'b@example.com, zed', bcc: 'wrong' };
  const lines = { recipient: lineOf(draft.recipient), cc: { before: ['b@example.com'], text: 'zed', after: [] }, bcc: lineOf(draft.bcc) };
  keepLines(draft, lines);
  assert.deepEqual(linesOf(draft), lines);
  // The approval editor opens again with a copy.
  assert.deepEqual(linesOf({ ...draft }), lines);
  assert.equal(JSON.stringify(draft), JSON.stringify({ recipient: draft.recipient, cc: draft.cc, bcc: draft.bcc }));
  // One that was finished stays marked as wrong, and other words are read from the draft itself.
  assert.deepEqual(linesOf(finished(draft)).cc.before, ['b@example.com', 'zed']);
  draft.cc = 'c@example.com';
  assert.deepEqual(linesOf(draft).cc, lineOf('c@example.com'));
});

test('the limits of an edited email name the field, and an address that was there may stay', () => {
  const draft = { title: 'Hello', summary: 'Text', recipient: 'maya@example.com', cc: '', bcc: '' };
  assert.equal(limitProblem(draft), null);
  assert.equal(limitProblem({ ...draft, title: 'x'.repeat(1000), summary: 'x'.repeat(20000) }), null);
  assert.equal(limitProblem({ ...draft, title: 'x'.repeat(1001), summary: 'x'.repeat(20001) })?.field, 'title');
  assert.equal(limitProblem({ ...draft, summary: 'x'.repeat(20001) })?.field, 'summary');
  const many = (count: number) => Array.from({ length: count }, (_, i) => `a${i}@example.com`).join(', ');
  assert.equal(limitProblem({ ...draft, cc: many(49) }), null);
  assert.equal(limitProblem({ ...draft, cc: many(50) })?.field, 'recipient');
  assert.equal(limitProblem({ ...draft, recipient: '', cc: many(50), bcc: 'sam@example.com' })?.field, 'cc');
  const outside = { ...draft, cc: 'sam@example.com, theo@elsewhere.com', bcc: 'lina@elsewhere.com' };
  assert.equal(limitProblem(outside), null);
  assert.deepEqual(limitProblem(outside, 'example.com'),
    { field: 'cc', address: 'theo@elsewhere.com', reason: 'Use only @example.com addresses in this workspace.' });
  assert.equal(limitProblem(outside, 'example.com', ['theo@elsewhere.com'])?.address, 'lina@elsewhere.com');
  assert.equal(limitProblem(outside, 'example.com', ['theo@elsewhere.com', 'lina@elsewhere.com']), null);
});
