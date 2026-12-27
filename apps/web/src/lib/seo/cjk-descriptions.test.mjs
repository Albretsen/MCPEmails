// The length of every Chinese, Japanese and Korean meta description, on every
// page the sitemap lists.
//
// Run: npm run test:cjk-descriptions (from apps/web).
//
// 100 to 130 characters, decided 2026-12-26 for the Chinese search pages. Baidu
// and Bing show about the first 75, so those have to carry the message; the rest
// is for the engines and assistants that take more. The limit for all languages
// (160, in meta-lengths.test.mjs) was made for Latin letters: a good English
// description translated into Chinese comes out at 60 to 90 characters.
//
// This asks the real routes for their metadata, so it needs no list of page
// kinds: a new page is held to it on the day it joins the sitemap.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { metadataAt } from '../../../scripts/test-pages.mjs';
import sitemap from '../../../app/sitemap.ts';

const MIN = 100;
const MAX = 130;

/** What tells a text in the language from the English one a page shows until it is translated. */
const OWN_SCRIPT = {
  zh: /\p{Script=Han}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  ko: /\p{Script=Hangul}/u,
};

// A page with a release date is held to this before it comes out, not on the day.
mock.timers.enable({ apis: ['Date'], now: Date.UTC(2100, 0) });
const addresses = sitemap().map(({ url }) => new URL(url).pathname);

for (const locale of Object.keys(OWN_SCRIPT)) {
  test(`${locale}: every description is ${MIN} to ${MAX} characters long`, async () => {
    const wrong = [];
    let measured = 0;
    for (const address of addresses) {
      if (address !== `/${locale}` && !address.startsWith(`/${locale}/`)) continue;
      const page = address.slice(locale.length + 1) || '/';
      const { description } = await metadataAt(locale, page);
      assert.ok(description, `${page} has no description`);
      if (!OWN_SCRIPT[locale].test(description)) continue;
      measured += 1;
      const length = [...description].length;
      const fit = length >= MIN && length <= MAX;
      if (!fit) {
        wrong.push(`${page} (${length}): ${description}`);
      }
    }
    assert.ok(measured > 30, `only ${measured} pages measured`);
    assert.deepEqual(wrong, [], `not ${MIN} to ${MAX} characters:\n${wrong.join('\n')}`);
  });
}
