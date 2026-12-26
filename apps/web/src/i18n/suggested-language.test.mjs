// Run with: node --test src/i18n/suggested-language.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { offeredLocale, OFFERED_LOCALES } from './suggested-language.mjs';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const visit = (language, agent = CHROME) => new Headers({ 'accept-language': language, 'user-agent': agent });

test('a Chinese browser on an English page is offered Chinese', () => {
  for (const language of ['zh-CN,zh;q=0.9,en;q=0.8', 'zh', 'zh-Hans-CN']) {
    assert.equal(offeredLocale('en', visit(language)), 'zh', language);
  }
});

test('nobody else is', () => {
  assert.equal(offeredLocale('zh', visit('zh-CN')), null, 'already there');
  assert.equal(offeredLocale('de', visit('zh-CN')), null, 'chose German');
  assert.equal(offeredLocale('en', visit('en-US,en;q=0.9,zh;q=0.8')), null, 'prefers English');
  assert.equal(offeredLocale('en', visit('de-DE,de;q=0.9')), null, 'not switched on yet');
  assert.equal(offeredLocale('en', new Headers()), null, 'says nothing');
  assert.deepEqual(OFFERED_LOCALES, ['zh']);
});

test('crawlers get the page and nothing else', () => {
  for (const agent of [
    'Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Sogou web spider/4.0', 'Bytespider', 'YisouSpider',
  ]) assert.equal(offeredLocale('en', visit('zh-CN', agent)), null, agent);
});
