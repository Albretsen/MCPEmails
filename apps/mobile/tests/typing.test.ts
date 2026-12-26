import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { lookOf, typing } from '../src/ui/typing.ts';

test('a render that lags behind fast typing is not a change by the app', () => {
  const field = typing('');
  field.add('a');
  field.add('ab');
  field.add('abc');
  assert.equal(field.changedByApp('a'), false);
  assert.equal(field.changedByApp('ab'), false);
  assert.equal(field.changedByApp('abc'), false);
});

test('text set by the app is written to the field, also over unfinished typing', () => {
  const field = typing('');
  field.add('a');
  assert.equal(field.changedByApp('a'), false);
  assert.equal(field.changedByApp(''), true);
  assert.equal(field.changedByApp(''), false);
  field.add('x');
  field.add('xy');
  assert.equal(field.changedByApp('suggested'), true);
  assert.equal(field.changedByApp('suggested'), false);
});

test('once rendering has caught up, going back to earlier text is a change by the app', () => {
  const field = typing('');
  field.add('a');
  field.add('ab');
  assert.equal(field.changedByApp('ab'), false);
  assert.equal(field.changedByApp('a'), true);
});

test('a switch between light and dark, or another text size, starts the field with what is typed by now', () => {
  const field = typing('Saved');
  const day = { color: '#000', fontSize: 17, minHeight: 44 };
  assert.equal(field.startWith(lookOf(day, 1)), 'Saved');
  field.add('Saved and more');
  // The focus ring, a new height or any other render writes nothing.
  assert.equal(field.startWith(lookOf({ ...day, minHeight: 90, borderColor: 'blue' }, 1)), 'Saved');
  assert.equal(field.startWith(lookOf({ ...day, color: '#fff' }, 1)), 'Saved and more');
  field.add('Saved');
  assert.equal(field.startWith(lookOf({ ...day, color: '#fff' }, 1)), 'Saved and more');
  assert.equal(field.startWith(lookOf({ ...day, color: '#fff' }, 1.3)), 'Saved');
});

test('text set by the app is what a new field starts with', () => {
  const field = typing('a');
  assert.equal(field.startWith('0'), 'a');
  assert(field.changedByApp('b'));
  assert.equal(field.startWith('1'), 'b');
});

test('text that is taken out at once is emptied, though the value is what it was', () => {
  // A paste in an empty recipient field: the addresses are chips now, and were still in the field as text.
  const field = typing('');
  field.add('maya@example.com, sam@example.com');
  assert(field.changedByApp(''));
  assert.match(readFileSync('src/ui/Field.tsx', 'utf8'), /\}, \[value, typed, taken\]\);/);
  const recipients = readFileSync('src/approval/Recipients.tsx', 'utf8');
  assert.match(recipients, /taken\.current = \{ key, text: next\.taken \};\s+pasted\(count => count \+ 1\);/);
  assert.match(recipients, /value=\{input\} taken=\{pastes\}/);
});

test('a field that the app empties keeps nothing of the text it started with', () => {
  const field = typing('');
  assert.equal(field.startWith('empty'), '');
  assert(field.changedByApp('maya@example.com'));
  assert.equal(field.startWith('new field'), 'maya@example.com');
  // Left or cleared without a key pressed. Android writes the starting text again with the next layout.
  assert(field.changedByApp(''));
  assert.equal(field.startWith('cleared'), '');
  const source = readFileSync('src/ui/Field.tsx', 'utf8');
  assert.match(source, /if \(value \|\| !input\.current\?\.isFocused\(\)\) return startOver/);
  assert.match(source, /input\.current\.clear\(\);\s+clear\(last => last \+ 1\);/);
  assert.match(source, /typed\.startWith\(lookOf\([^;]*, id, cleared\)\)/);
  assert.match(source, /autoFocus=\{props\.autoFocus && !\(id && !value\)\}/);
});
