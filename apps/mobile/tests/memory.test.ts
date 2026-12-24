import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { memory } from '../src/approval/memory.ts';

test('typed text is there for the same account only, until sign-out', () => {
  const held = memory();
  const mine = held.for('staging:me');
  mine.set('draft/a', 'Hello');
  mine.set('draft/b', 'Bye');
  mine.set('request/c', 'Hi');
  assert.deepEqual(held.for('staging:me').all('draft/'), ['Hello', 'Bye']);
  mine.set('draft/a', undefined);
  assert.equal(mine.get('draft/a'), undefined);
  const theirs = held.for('staging:other');
  assert.deepEqual(theirs.all(''), []);
  // A late write by a screen of the first account goes nowhere.
  mine.set('draft/a', 'Secret');
  assert.deepEqual(held.for('staging:other').all(''), []);
  assert.deepEqual(held.for('staging:me').all(''), []);
  held.for('staging:me').set('draft/a', 'Hello');
  held.clear();
  assert.deepEqual(held.for('staging:me').all(''), []);
});

test('typed text never reaches the phone’s storage', () => {
  for (const file of ['src/approval/memory.ts', 'src/approval/unsaved.ts']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /SecureStore|AsyncStorage|file-system|import .*expo/);
  }
});
