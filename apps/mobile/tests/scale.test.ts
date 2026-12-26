import assert from 'node:assert/strict';
import test from 'node:test';
import { languages, translate } from '../src/i18n/index.ts';
import { breakable, fits, growth, iconScale, textWidth, together } from '../src/ui/scale.ts';

// What React Native multiplies text with at the largest size of an iPhone.
const largest = 3.571;

test('an icon grows with the text beside it, up to a limit, and never gets smaller than it was drawn', () => {
  assert.equal(iconScale(.82), 1);
  assert.equal(iconScale(1), 1);
  assert.equal(iconScale(1.35), 1.35);
  assert.equal(iconScale(largest), 1.6);
  // With its room around it, the largest icon in a round button still fits in 44 points.
  assert.ok(24 * iconScale(largest) <= 44);
});

test('the estimate of a text’s width is never less than the system font needs', () => {
  // Measured in San Francisco semibold at 17 points, as parts of the text size.
  for (const [word, measured] of Object.entries({ Notifications: 5.96, Benachrichtigungen: 9.43, Automatisierungen: 8.9, Approuver: 4.92, Attention: 4.33 })) {
    const estimate = textWidth(word);
    assert.ok(estimate >= measured && estimate < measured * 1.2, word + ' ' + estimate);
  }
});

test('a title stops growing before one of its words breaks, and at 60 points', () => {
  // The text column of a sign-in page on a 402 points wide phone.
  const room = 354;
  assert.equal(growth('Sign in', 34, room), 60 / 34);
  const long = growth('Passwort zurücksetzen', 34, room);
  assert.ok(long < 60 / 34 && textWidth('zurücksetzen') * 34 * long <= room + .01);
  // It never gets smaller than at the normal text size, even when the word is too long for that.
  assert.equal(growth('Donaudampfschifffahrtsgesellschaft', 34, room), 1);
  assert.equal(growth('', 17, room), 60 / 17);
  // Only the longest word counts. Chinese and Japanese go on anywhere, a hyphen is a place to go on.
  assert.equal(growth('a a a a a a a a a a a a a a a', 17, 100), growth('a', 17, 100));
  assert.equal(growth('承認待ちの下書きを確認', 17, 200), 60 / 17);
  assert.ok(growth('E-Mail-Benachrichtigungen', 17, 200) === growth('Benachrichtigungen', 17, 200));
});

test('the buttons and headings of every language keep their words whole at the largest text size', () => {
  for (const language of languages) {
    for (const key of ['Back to Attention', 'Choose mailboxes', 'Try again', 'Reconnect mailbox', 'Sign in', 'Create account', 'Done']) {
      const label = translate(language, key);
      for (const width of [320, 375, 402, 440]) {
        const size = 17 * Math.min(largest, growth(label, 17, width - 88));
        for (const word of label.split(/[\s-]/)) {
          if (!/[\u1100-\uffef]/.test(word)) assert.ok(textWidth(word) * size <= width - 88 + .01, [language, label, width].join(' '));
        }
        assert.ok(size >= 20, 'and are still larger than normal text: ' + [language, label, width, size].join(' '));
      }
    }
  }
});

test('an address goes on below after its @ or a dot, and nothing else is touched', () => {
  const shown = (text: string) => breakable(text).replaceAll('\u200b', '|');
  assert.equal(shown('alex@example.com'), 'alex@|example.|com');
  assert.equal(shown('To a.lee@mail.shop.example.com, b@example.com'), 'To a.|lee@|mail.|shop.|example.|com, b@|example.|com');
  assert.equal(shown('See 3.5 of example.com. Done.'), 'See 3.5 of example.com. Done.');
  assert.equal(breakable('No address'), 'No address');
});

test('two buttons stand side by side only while both fit on a line', () => {
  // Half of the bar on a 402 points wide phone, without the room in a button.
  const half = 362 / 2 - 22;
  assert.ok(fits(['Reject', 'Approve'], 17, half, 1));
  assert.ok(fits(['Reject', 'Approve'], 17, half, 1.9));
  assert.ok(!fits(['Reject', 'Approve'], 17, half, largest));
  // Text smaller than normal changes nothing.
  assert.equal(fits(['Reject', 'Approve'], 17, half, .8), fits(['Reject', 'Approve'], 17, half, 1));
});

test('a short last word takes the one before it along', () => {
  const half = 393 / 2 / 15;
  assert.equal(together('It explains how we handle your data.', half), 'It explains how we handle your\u00a0data.');
  // With large text the two would take more than half a line, and one that is wider than the line would break in a word.
  assert.equal(together('It explains how we handle your data.', half / 3.1), 'It explains how we handle your data.');
  assert.equal(together('Weiter mit der Datenschutzerklärung lesen.', half), 'Weiter mit der Datenschutzerklärung lesen.');
  assert.equal(together('データの取り扱いについて説明します。', half), 'データの取り扱いについて説明します。');
  assert.equal(together('', half), '');
});
