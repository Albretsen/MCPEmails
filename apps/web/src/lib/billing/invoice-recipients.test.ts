import assert from 'node:assert/strict';
import test from 'node:test';

import { isInvoiceRecipient, parseInvoiceRecipients } from './invoice-recipients.ts';

test('a comma, semicolon or newline separated string parses, lower-cased and de-duplicated', () => {
  assert.deepEqual(parseInvoiceRecipients(' Books@Example.com, cfo@example.co.uk;books@example.com\nx@y.io '), {
    ok: true,
    emails: ['books@example.com', 'cfo@example.co.uk', 'x@y.io'],
  });
});

test('an array parses the same way', () => {
  assert.deepEqual(parseInvoiceRecipients(['a@example.com', ' B@example.com ']), {
    ok: true,
    emails: ['a@example.com', 'b@example.com'],
  });
});

test('empty input clears the list', () => {
  assert.deepEqual(parseInvoiceRecipients(''), { ok: true, emails: [] });
  assert.deepEqual(parseInvoiceRecipients([]), { ok: true, emails: [] });
});

test('more than 3 distinct addresses is refused', () => {
  assert.deepEqual(parseInvoiceRecipients('a@x.com,b@x.com,c@x.com,d@x.com'), { ok: false, error: 'too_many' });
});

test('a malformed address is refused and named', () => {
  for (const bad of ['books', 'books@example', 'a@b@c.com', '<a@b.com>', 'a"b@c.com', 'a@b.c']) {
    const r = parseInvoiceRecipients(`ok@example.com, ${bad}`);
    assert.equal(r.ok, false, bad);
    if (!r.ok) assert.equal(r.error, 'invalid', bad);
  }
  const r = parseInvoiceRecipients('nope');
  assert.deepEqual(r, { ok: false, error: 'invalid', address: 'nope' });
});

test('anything but a string or a list of strings is bad input', () => {
  for (const v of [undefined, null, 3, {}, [1]]) {
    assert.deepEqual(parseInvoiceRecipients(v), { ok: false, error: 'bad_input' });
  }
});

test('the single-address rule matches the database check', () => {
  assert.equal(isInvoiceRecipient('books@example.com'), true);
  assert.equal(isInvoiceRecipient('Books@example.com'), false);
  assert.equal(isInvoiceRecipient(`${'a'.repeat(250)}@x.com`), false);
});
