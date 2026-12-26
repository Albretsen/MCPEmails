import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestAddress } from './address-typo.ts';

test('a slip of a common mail domain gets the address that was meant', () => {
  const cases: [string, string][] = [
    ['me@gmail.con', 'me@gmail.com'],
    ['me@gmail.co', 'me@gmail.com'],
    ['me@gmail.cm', 'me@gmail.com'],
    ['me@gmial.com', 'me@gmail.com'],
    ['me@gmai.com', 'me@gmail.com'],
    ['me@gmaill.com', 'me@gmail.com'],
    ['me@mgail.com', 'me@gmail.com'],
    ['Me.Too+x@GMAIL.CON', 'Me.Too+x@gmail.com'],
    ['me@yahoo.con', 'me@yahoo.com'],
    ['me@yaho.co.uk', 'me@yahoo.co.uk'],
    ['me@hotmal.fr', 'me@hotmail.fr'],
    ['me@outlok.com', 'me@outlook.com'],
    ['me@iclud.com', 'me@icloud.com'],
    ['me@gmial.con', 'me@gmail.com'],
    ['me@gmx.fe', 'me@gmx.de'],
    // An ending that does not exist is wrong on anyone's domain.
    ['me@firma.example.con', 'me@firma.example.com'],
  ];
  for (const [typed, meant] of cases) assert.equal(suggestAddress(typed), meant, typed);
});

test('a real domain is never questioned', () => {
  for (const address of [
    'me@gmail.com', 'me@googlemail.com', 'me@mail.com', 'me@email.com', 'me@ymail.com', 'me@yahoo.no', 'me@yahoo.co.uk',
    'me@yahoo.co.jp', 'me@hotmail.no', 'me@outlook.de', 'me@icloud.com', 'me@gmx.fr', 'me@gmx.net', 'me@web.de', 'me@aol.com',
    'me@qq.com', 'me@hmail.com', 'me@firma.example', 'me@firma.co', 'me@firma.no', 'me@cloud.com', 'me@look.com',
  ]) assert.equal(suggestAddress(address), null, address);
});

test('nothing to say about an address still being typed', () => {
  for (const value of ['', 'me', 'me@', 'me@gmail', 'me@gmail.', 'me @gmail.con', null, undefined]) {
    assert.equal(suggestAddress(value), null, String(value));
  }
});
