/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { firstWords, foldable, shortTo } from '../src/ui/recipients.ts';

test('a row names the first recipient and counts the others', () => {
  assert.deepEqual(shortTo(['anna@example.com']), { first: 'anna@example.com', more: 0 });
  assert.deepEqual(shortTo(['anna@example.com', 'bo@example.com', 'cai@example.com']), { first: 'anna@example.com', more: 2 });
  assert.deepEqual(shortTo([]), { first: undefined, more: 0 });
  // The same person in To and Cc is one person.
  assert.deepEqual(shortTo(['anna@example.com', 'Anna@example.com', ' bo@example.com ']), { first: 'anna@example.com', more: 1 });
});

test('a long address folds between its words, never inside one', () => {
  const parts = foldable('anna.berg@mail.example.com').split('\u200b');
  assert.deepEqual(parts, ['anna.', 'berg@', 'mail.', 'example.', 'com']);
  assert.equal(foldable('anna@example.com').replaceAll('\u200b', ''), 'anna@example.com');
  assert.equal(foldable('Anna.'), 'Anna.');
});

test('an email starts with its first words, not with empty lines', () => {
  assert.equal(firstWords('\n\n Hi Anna,\n\nHere is the plan.\t\n'), 'Hi Anna, Here is the plan.');
  assert.equal(firstWords(' \n '), undefined);
  assert.equal(firstWords(undefined), undefined);
  assert.equal(firstWords('a'.repeat(5000))?.length, 240);
});
