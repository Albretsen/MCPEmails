// Run with: node --test src/i18n/title-join.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { closeCjkGaps, titleJoin } from './title-join.mjs';

test('no space after full-width punctuation or between two Chinese or Japanese characters', () => {
  assert.equal(titleJoin('将 QQ 邮箱连接到 Claude，', '使用授权码'), '');
  assert.equal(titleJoin('连接任意邮箱：', 'IMAP 指南'), '');
  assert.equal(titleJoin('连接你的邮箱。', 'Claude'), '');
  assert.equal(titleJoin('连接你的邮箱', '到人工智能'), '');
  assert.equal(titleJoin('メールを', '接続する'), '');
});

test('a space stays next to Latin text and in every language that writes one', () => {
  assert.equal(titleJoin('将邮箱连接到', 'Claude'), ' ');
  assert.equal(titleJoin('Connect Gmail to Claude,', 'with an app password'), ' ');
  assert.equal(titleJoin('Gmail을 Claude에', '연결하세요'), ' ');
});

test('no Chinese provider heading gets a gap after its punctuation', () => {
  const dir = new URL('../lib/connect/content/zh/', import.meta.url);
  let checked = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const { hero } = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    if (!hero?.titleLine2) continue;
    const joined = hero.titleLine1 + titleJoin(hero.titleLine1, hero.titleLine2) + hero.titleLine2;
    assert.doesNotMatch(joined, /[，。：；！？、）] /, file);
    checked += 1;
  }
  assert.ok(checked > 50, `${checked} headings read`);
});

test('a Chinese name filled into a sentence closes the gap, a Latin name keeps it', () => {
  assert.equal(closeCjkGaps('在 网易邮箱 设置中开启 IMAP 服务。'), '在网易邮箱设置中开启 IMAP 服务。');
  assert.equal(closeCjkGaps('连接 企业邮箱'), '连接企业邮箱');
  assert.equal(closeCjkGaps('在 Gmail 设置中开启 IMAP 服务。'), '在 Gmail 设置中开启 IMAP 服务。');
  assert.equal(closeCjkGaps('连接 QQ邮箱'), '连接 QQ邮箱');
  assert.equal(closeCjkGaps('NetEase Mail 설정에서 IMAP을 켜세요'), 'NetEase Mail 설정에서 IMAP을 켜세요');
  assert.equal(closeCjkGaps('Turn on IMAP in Gmail settings.'), 'Turn on IMAP in Gmail settings.');
  assert.equal(closeCjkGaps(undefined), undefined);
});
