import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { addresses, leaveLine, lineOf, rawOf, suggestions, typeInto, type Entry, type Line } from '../src/approval/addressUtils.ts';
import { knownPeople, sources, type Person } from '../src/approval/people.ts';
import { sampleRequest } from '../src/drafts/sample.ts';
import type { Listed } from '../src/drafts/contract.ts';

const [a, b, c] = ['a@example.com', 'b@example.com', 'c@example.com'];
const empty = lineOf('');
/** One key after the other, as somebody types it. */
function typed(keys: string, line: Line = empty) {
  let field = line.text;
  let taken = '';
  for (const key of keys) {
    field += key;
    const next = typeInto(line, field, taken);
    // The app empties the field, or gives it other text.
    if (next.line.text !== field) field = next.line.text;
    ({ line, taken } = next);
  }
  return line;
}
const pasted = (text: string, line: Line = empty) => typeInto(line, line.text + text).line;

test('several addresses pasted at once are one each, however they are separated', () => {
  const all = { before: [a, b], text: '', after: [] };
  for (const text of [`${a}, ${b}`, `${a}\n${b}`, `${a}\r\n${b}\r\n`, `${a};${b}`, ` ${a} ${b}`, `${a}\t${b}`, `A <${a}>, "B, B" <${b}>`, `${a}，${b}`, `${a}、${b}；`]) {
    assert.deepEqual(pasted(text), all, JSON.stringify(text));
  }
  assert.deepEqual(pasted(a), { before: [a], text: '', after: [] });
  assert.deepEqual(pasted(`Maya Chen <${a}>`), { before: [a], text: '', after: [] });
  assert.deepEqual(pasted(`${b}, `, { before: [a], text: '', after: [c] }), { before: [a, b], text: '', after: [c] });
});

test('a finished address is one of the list at once, also a wrong one', () => {
  for (const end of [',', ';', ' ', '，']) assert.deepEqual(typed(a + end), { before: [a], text: '', after: [] }, end);
  assert.deepEqual(typed(`${a}, ${b}, `), { before: [a, b], text: ' ', after: [] });
  assert.deepEqual(typed(`Maya <${a}>`), { before: [a], text: '', after: [] });
  assert.deepEqual(typed('maya@example, '), { before: ['maya@example'], text: ' ', after: [] });
  assert.deepEqual(pasted(`${a}, maya, ${b}`), { before: [a, 'maya', b], text: '', after: [] });
  // Nobody has finished these yet.
  for (const text of [a, 'maya@example', 'maya@example com', 'Maya Ch', 'Maya ', '"Chen, Maya', '"Chen, Maya" <maya@exa', ',', ', m', ',m']) {
    assert.deepEqual(typed(text), { before: [], text, after: [] }, text);
  }
  // A key that makes an address whole is not the end of it.
  assert.deepEqual(typed('m', { before: [], text: 'maya@example.co', after: [b] }), { before: [], text: 'maya@example.com', after: [b] });
  assert.deepEqual(typeInto({ before: [], text: 'maya@example.com', after: [] }, 'maya@example.co').line.text, 'maya@example.co');
});

test('nothing is lost or repeated when somebody types faster than the app', () => {
  // The phone has sent the comma and the next letter before it hears that the field is to be empty.
  const first = typeInto({ before: [], text: a, after: [] }, a + ',');
  assert.deepEqual(first, { line: { before: [a], text: '', after: [] }, taken: a + ',', late: false });
  const second = typeInto(first.line, a + ',b', first.taken);
  assert.deepEqual(second, { line: { before: [a], text: 'b', after: [] }, taken: a + ',', late: true });
  // All of it in one go, before anything was drawn.
  let { line, taken }: { line: Line; taken: string } = first;
  const whole = a + ',' + b + ',';
  for (let i = a.length + 2; i <= whole.length; i++) ({ line, taken } = typeInto(line, whole.slice(0, i), taken));
  // Not empty: the field still shows everything and has to start over with something else.
  assert.deepEqual(line, { before: [a, b], text: ' ', after: [] });
  assert.equal(taken, whole);
  assert.deepEqual(addresses(rawOf(line)), [a, b]);
  assert.deepEqual(leaveLine(line), lineOf([a, b].join(', ')));
  // The same twice in a row.
  assert.deepEqual(typeInto(first.line, a + ',', first.taken).line, { before: [a], text: ' ', after: [] });
  // The field was emptied in time.
  assert.deepEqual(typeInto(first.line, 'b', first.taken), { line: { before: [a], text: 'b', after: [] }, taken: '', late: false });
});

const person = (id: string, name: string, ...addresses: string[]): Person => ({ id, name, addresses });

test('people this phone knows go before its contacts, and a beginning before a middle', () => {
  const known: Entry[] = [{ name: '', address: 'press@maya.example.com' }, { name: '', address: 'sam@example.com' }, { name: '', address: 'maya@example.com' }];
  const contacts = [person('1', 'Omar Mayall', 'omar@example.com'), person('2', 'Amaya Ruiz', 'ruiz@example.com'), person('3', 'Maya Chen', 'maya@example.com', 'chen@example.org'), person('4', 'José Lima', 'jl@example.com')];
  const names = (query: string, used: string[] = []) => suggestions(sources(known, contacts), query, used).map(({ address }) => address);
  assert.deepEqual(names('maya'), ['maya@example.com', 'press@maya.example.com', 'omar@example.com']);
  assert.deepEqual(names('maya', ['MAYA@example.com', 'press@maya.example.com']), ['omar@example.com', 'chen@example.org', 'ruiz@example.com']);
  assert.deepEqual(names('jose'), ['jl@example.com']);
  assert.deepEqual(names('nobody'), []);
  // Typed out already: only a name still tells something.
  assert.deepEqual([names('SAM@example.co'), names('SAM@example.com'), names('maya@example.com')], [['sam@example.com'], [], ['maya@example.com']]);
  // A known address gets the name from the contacts, and is found by it.
  assert.deepEqual(suggestions(sources(known, contacts), 'chen', [])[0], { name: 'Maya Chen', address: 'maya@example.com' });
  assert.deepEqual(suggestions(sources([], [person('5', '김민준', 'mj@example.com')]), '기', []).length, 1);
  // Whoever starts with it goes first, in the order of the list, and each address comes once.
  const all = [['Joan Marsh', 'joan@example.com'], ['Mary Ann', 'ma@example.com'], ['Tim', 'mar.tim@example.com'], ['Ann Mar', 'MA@example.com'], ['Omar', 'omar@example.com']]
    .map(([name, address]) => ({ name, address }));
  assert.deepEqual(suggestions([all], 'mar', []).map(({ name }) => name), ['Joan Marsh', 'Mary Ann', 'Tim']);
  assert.deepEqual(suggestions([all], 'mar', ['joan@example.com', 'mar.tim@example.com']).map(({ name }) => name), ['Mary Ann', 'Omar']);
});

test('known addresses come from requests, activity and drafts, the ones used most first', async () => {
  const base = { id: '1', mailboxId: 'm', createdAt: '', revision: 1, subject: '' };
  const row = { id: '1', mailboxId: 'm', kind: 'send', status: 'sent', createdAt: '', updatedAt: '', version: '', subject: '' } as const;
  const draft = { subject: '', body: '', sendAt: null };
  const known = knownPeople({
    attention: [{ ...base, kind: 'approval', recipients: [a], draft: { ...draft, to: [a], cc: [b], bcc: [] } }, { ...base, kind: 'failed', recipients: ['Sam <sam@example.com>'] }],
    activity: [{ ...row, recipients: ['C@example.com', 'not an address'], bcc: [b] }, { ...row, recipients: [c] }],
  }, [{ to: [c] }, { to: ['new@example.com'] }] as Listed[]);
  assert.deepEqual(known.map(({ address }) => address), ['C@example.com', b, a, 'sam@example.com', 'new@example.com']);
  assert.deepEqual(knownPeople({ attention: [] }), []);
  // Also with the drafts as the server lists them.
  const { drafts } = await sampleRequest('w', 'drafts', 0)('/drafts', { method: 'POST', body: { op: 'list', workspaceId: 'w' } }) as { drafts: Listed[] };
  assert.ok(knownPeople({ attention: [] }, drafts).some(({ address }) => address === 'maya@example.com'));
});

test('the app never asks for the contacts, and what it reads stays in the form', () => {
  const contacts = readFileSync('src/approval/contacts.tsx', 'utf8');
  const field = readFileSync('src/approval/Recipients.tsx', 'utf8');
  assert.doesNotMatch(contacts + field + readFileSync('src/approval/phone.ts', 'utf8'), /request\w*Permission|console\.|fetch\(/);
  assert.match(contacts, /if \(!granted\) return \{ access: status === 'undetermined' \? 'ask' : 'none', people: \[\] \};/);
  // Left, locked or in the background: nothing of it stays in memory.
  assert.match(contacts, /if \(state !== 'background'\) return;\s+reading\.current = undefined;\s+setContacts\(latest\.current = undefined\);/);
  assert.match(readFileSync('App.tsx', 'utf8'), /auth\.status === 'signedOut'\) \{[^}]*forgetChoices\(\);/);
  // Where only one domain is allowed, nobody from the contacts is offered.
  assert.match(field, /const personal = !simulation && !domain;/);
  assert.match(field, /useContacts\(personal && !!focused/);
  assert.match(field, /const contactsButton = personal && canChoose/);
});

test('an address that was half typed is put back when the app is left', () => {
  const source = readFileSync('src/approval/Recipients.tsx', 'utf8');
  // Making the address must not forget what it was made from. Only the person does that.
  const update = source.slice(source.indexOf('function update('), source.indexOf('function change('));
  assert.doesNotMatch(update, /ended/);
  assert.match(source, /function change\([^)]*\) \{\s+ended\.current = undefined;/);
});
