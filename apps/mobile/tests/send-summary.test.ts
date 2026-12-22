import assert from 'node:assert/strict';
import test from 'node:test';
import { sendSummary } from '../src/approval/sendSummary.ts';
import { regionalTag } from '../src/i18n/index.ts';

test('the send confirmation names every recipient, Cc and Bcc included', () => {
  const draft = { title: 'Plan', recipient: 'a@example.org', cc: '', bcc: '', scheduled: null };
  assert.equal(sendSummary(draft), 'Plan\n\nTo a@example.org');
  assert.equal(sendSummary({ ...draft, cc: 'b@example.org, c@example.org', bcc: 'd@example.org' }),
    'Plan\n\nTo a@example.org\nCc b@example.org, c@example.org\nBcc d@example.org');
});

test('dates follow the region of the phone, words follow the app language', () => {
  const at = new Date(2026, 11, 22, 15, 46);
  assert.equal(regionalTag('en', 'nb-NO'), 'en-NO');
  assert.equal(regionalTag('en', 'en_GB'), 'en-GB');
  assert.equal(regionalTag('zh', 'zh-Hant-TW'), 'zh-TW');
  assert.equal(regionalTag('en', 'en'), 'en');
  assert.match(at.toLocaleString(regionalTag('en', 'nb-NO')), /15[:.]46/);
  assert.match(at.toLocaleString(regionalTag('en', 'en-US')), /^12\/22\/2026/);
});
