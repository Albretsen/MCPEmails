// ---------------------------------------------------------------------------
// /help search for Chinese questions, which have no spaces, against the real
// zh index. Every other language must keep the results it had.
//
// Run with: node --test --experimental-strip-types
//   --import ./scripts/register-dom-tests.mjs src/lib/support/search-chinese.test.mjs
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';

import { getHelpCenterData } from './help-center-data.mjs';
import { HELP_LOCALES } from './help-content.mjs';
import { chineseWords, prepareIndex, searchIndex, MAX_RESULTS } from './search-filter.mjs';

const indexFor = async (locale) => (await getHelpCenterData(locale)).index;

/** What a reader types, and an entry that must be among the first three. */
const QUESTIONS = {
  取消订阅: 'article:change-or-cancel-plan', // cancel my subscription
  收费: 'article:choose-a-plan', // what does it cost
  腾讯企业邮箱: 'provider:tencent-exmail',
  阿里邮箱: 'provider:aliyun',
  新浪: 'provider:sina',
  139: 'provider:imap', // no page of its own: the guide for any mailbox
  飞书: 'provider:imap',
  收不到: 'article:assistant-sees-nothing', // I receive nothing
  连接失败: 'article:imap-password-rejected', // connection failed
  怎么连接QQ邮箱: 'provider:qq', // how do I connect QQ mail
  授权码: 'article:qq-163-authorization-code',
  '如何取消我的订阅？': 'article:change-or-cancel-plan',
  企业邮箱: 'provider:tencent-exmail',
};

for (const [name, options] of [['Intl.Segmenter', {}], ['two-character pieces', { Segmenter: null }]]) {
  test(`Chinese questions without spaces find an answer (${name})`, async () => {
    const prepared = prepareIndex(await indexFor('zh'), options);
    const wrong = [];
    for (const [question, id] of Object.entries(QUESTIONS)) {
      const got = searchIndex(prepared, question).map((e) => e.id);
      if (!got.slice(0, 3).includes(id)) wrong.push(`${question}: got ${got.slice(0, 3).join(' ') || 'nothing'}, want ${id}`);
      assert.equal(got.length <= MAX_RESULTS, true);
      assert.equal(new Set(got).size, got.length, `${question} lists an entry twice`);
    }
    assert.deepEqual(wrong, []);
  });

  test(`question words alone, and words we know nothing about, still find nothing (${name})`, async () => {
    const prepared = prepareIndex(await indexFor('zh'), options);
    for (const question of ['怎么', '为什么', '火星文', '拿铁咖啡机']) {
      assert.deepEqual(searchIndex(prepared, question).map((e) => e.id), [], question);
    }
  });
}

test('a Chinese phrase that stood in an entry before still leads', async () => {
  const prepared = prepareIndex(await indexFor('zh'));
  for (const [question, id] of [['删除账户', 'article:disconnect-or-delete'], ['QQ', 'provider:qq'], ['163', 'provider:netease-163'], ['退款', 'article:change-or-cancel-plan']]) {
    assert.equal(searchIndex(prepared, question)[0]?.id, id, question);
  }
});

test('the two-character fallback overlaps, and no single character is a word', () => {
  assert.deepEqual(chineseWords('取消订阅', null), ['取消', '消订', '订阅']);
  assert.deepEqual(chineseWords('收', null), ['收']);
  assert.equal(chineseWords('怎么连接邮箱').every((w) => w.length > 1), true);
});

test('no other language gets the second pass, Japanese included', async () => {
  for (const locale of HELP_LOCALES) {
    const prepared = prepareIndex(await indexFor(locale));
    assert.equal(Boolean(prepared.chinese), locale === 'zh', locale);
  }
});

test('other languages answer as they did', async () => {
  const CASES = {
    en: { 'cancel subscription': 'article:change-or-cancel-plan', outlok: 'article:connect-outlook-microsoft-365', gmial: 'provider:gmail' },
    ja: { 解約: 'article:change-or-cancel-plan' },
    ko: { gmail: 'provider:gmail' },
    de: { ionos: 'provider:ionos' },
  };
  const wrong = [];
  for (const [locale, cases] of Object.entries(CASES)) {
    const prepared = prepareIndex(await indexFor(locale));
    for (const [question, id] of Object.entries(cases)) {
      const got = searchIndex(prepared, question)[0]?.id;
      if (got !== id) wrong.push(`${locale} ${question}: ${got}`);
    }
  }
  assert.deepEqual(wrong, []);
});
