import assert from 'node:assert/strict';
import test from 'node:test';
import { sendCard } from '../src/approval/sendSummary.ts';
import { regionalTag } from '../src/i18n/index.ts';

test('the send confirmation names every recipient, Cc and Bcc included', () => {
  const draft = { title: 'Plan', mailbox: 'me@example.org', recipient: 'a@example.org', cc: '', bcc: '', scheduled: null };
  assert.equal(sendCard(draft).detail, 'From me@example.org\nTo a@example.org');
  assert.equal(sendCard({ ...draft, cc: 'b@example.org, c@example.org', bcc: 'd@example.org' }).detail,
    'From me@example.org\nTo a@example.org\nCc b@example.org, c@example.org\nBcc d@example.org');
});

test('dates follow the region of the phone, words follow the app language', () => {
  const at = new Date(2026, 11, 22, 15, 46);
  assert.equal(regionalTag('en', 'nb-NO'), 'en-NO');
  assert.equal(regionalTag('en', 'en_GB'), 'en-GB');
  assert.equal(regionalTag('zh', 'zh-Hant-TW'), 'zh-TW');
  assert.equal(regionalTag('en', 'en'), 'en');
  // English (US) on an iPhone in Norway: the engine leaves out the region that was chosen.
  assert.equal(regionalTag('en', 'en-US', 'NO'), 'en-NO');
  assert.equal(regionalTag('es', 'es-ES', '419'), 'es-419');
  assert.match(at.toLocaleString(regionalTag('en', 'nb-NO')), /15[:.]46/);
  assert.match(at.toLocaleString(regionalTag('en', 'en-US')), /^12\/22\/2026/);
});
