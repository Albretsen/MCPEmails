import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHINA_COMPANY_GUIDE, findStepZeroGuide, stepZeroLines, stepZeroSecret, STEP_ZERO_GUIDES } from './connect-step-zero.ts';
import { MAIL_HOST_PRESETS } from '../email-providers/host-presets.ts';
import { OWN_HOST_PROVIDERS } from '../email-providers/mx-hints.ts';

const webRoot = new URL('../../../', import.meta.url);
const LOCALES = ['en', 'nb', 'es', 'fr', 'de', 'it', 'ja', 'pt', 'zh'];
const messages = Object.fromEntries(
  LOCALES.map((locale) => [locale, JSON.parse(readFileSync(new URL(`messages/${locale}/dashboardChrome.json`, webRoot), 'utf8'))]),
);
const lookup = (locale: string, key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages[locale]);

test('the providers the build spec names each have a guide', () => {
  const cases: [Parameters<typeof findStepZeroGuide>[0], string][] = [
    [{ card: 'gmail' }, 'gmail'],
    [{ card: 'yahoo' }, 'yahoo'],
    [{ card: 'icloud' }, 'icloud'],
    [{ card: 'zoho' }, 'zoho'],
    [{ card: 'yandex' }, 'yandex'],
    [{ email: 'me@aol.com' }, 'aol'],
    [{ email: 'me@example.org', host: 'imap.ionos.de' }, 'ionos'],
    [{ email: 'me@gmx.net' }, 'gmx'],
    [{ email: 'me@web.de' }, 'web_de'],
    [{ email: 'me@t-online.de' }, 't_online'],
    [{ email: 'me@qq.com' }, 'qq'],
    [{ email: 'me@163.com' }, 'netease'],
    [{ email: 'me@126.com' }, 'netease'],
    [{ email: 'me@mail.ru' }, 'mail_ru'],
    [{ email: 'me@naver.com' }, 'naver'],
    [{ email: 'me@hanmail.net' }, 'daum'],
    [{ email: 'me@kakao.com' }, 'kakao'],
    [{ email: 'me@seznam.cz' }, 'seznam'],
    [{ email: 'me@virginmedia.com' }, 'virgin_media'],
    [{ email: 'me@yahoo.co.jp' }, 'yahoo_jp'],
    [{ email: 'me@gmail.com' }, 'gmail'],
    // A custom or ISP domain autodiscovery found on Yahoo's MX gets the
    // neutral hosted line, not Yahoo's own app-password page.
    [{ email: 'me@family.example.org', detectedProvider: 'yahoo' }, 'yahoo_hosted'],
    [{ email: 'me@frontier.com', detectedProvider: 'yahoo' }, 'yahoo_hosted'],
    [{ email: 'me@att.net' }, 'att'],
    [{ email: 'me@sbcglobal.net' }, 'att'],
    [{ email: 'me@kunde.example.org', detectedProvider: 'att' }, 'att'],
    [{ email: 'me@example.org', detectedProvider: 'domeneshop' }, 'domeneshop'],
  ];
  for (const [input, id] of cases) {
    assert.equal(findStepZeroGuide(input)?.id, id, JSON.stringify(input));
  }
});

test('no guide for a mailbox nothing has identified, or for Fastmail', () => {
  assert.equal(findStepZeroGuide({ email: 'me@example.org' }), null);
  assert.equal(findStepZeroGuide({ email: '' }), null);
  assert.equal(findStepZeroGuide({ card: 'fastmail', email: 'me@gmail.com' }), null);
});

test('the clicked card wins over the address', () => {
  assert.equal(findStepZeroGuide({ card: 'icloud', email: 'me@gmail.com' })?.id, 'icloud');
});

test('every preset id a guide names exists, and every link is https', () => {
  const ids = new Set(MAIL_HOST_PRESETS.map((preset) => preset.id));
  for (const guide of STEP_ZERO_GUIDES) {
    for (const id of guide.presetIds) assert.ok(ids.has(id), `${guide.id}: unknown preset ${id}`);
    assert.ok(guide.presetIds.length > 0 || (guide.domains?.length ?? 0) > 0 || Boolean(guide.hostedOn), `${guide.id} is unreachable`);
    if (guide.hostedOn) assert.ok(ids.has(guide.hostedOn), `${guide.id}: unknown preset ${guide.hostedOn}`);
    assert.ok(guide.steps.length > 0 && guide.steps.length <= 3, `${guide.id} has 1 to 3 steps`);
    if (guide.url !== null) assert.match(guide.url, /^https:\/\//, guide.id);
  }
});

test('every key the guides, hints and notices use is in every locale', () => {
  const keys = new Set<string>([
    'connect.step0.title',
    'connect.step0.openSettings',
    'connect.microsoft365Notice',
    'connect.errorMicrosoft365HostShort',
    'connect.mxHint.gateway',
    'connect.fix.outlookCancelled.adminBody',
    'connect.fix.outlookCancelled.adminAction',
    ...OWN_HOST_PROVIDERS.map((entry) => entry.whereKey),
  ]);
  for (const guide of [...STEP_ZERO_GUIDES, CHINA_COMPANY_GUIDE]) for (const line of stepZeroLines(guide)) keys.add(line.key);
  for (const locale of LOCALES) {
    for (const key of keys) {
      const value = lookup(locale, key);
      assert.equal(typeof value, 'string', `${locale}: ${key}`);
      assert.ok(!String(value).includes('<'), `${locale}: ${key} has a literal <`);
      assert.ok(!String(value).includes('—'), `${locale}: ${key} has an em dash`);
    }
  }
});

test('Chinese mail: each service is asked for the password it takes', () => {
  // [how it is identified, guide, what the field takes]
  const cases: [Parameters<typeof findStepZeroGuide>[0], string, string][] = [
    ...['qq.com', 'vip.qq.com', 'foxmail.com'].map((d) => [{ email: `me@${d}` }, 'qq', 'code'] as [{ email: string }, string, string]),
    ...['163.com', '126.com', 'yeah.net'].map((d) => [{ email: `me@${d}` }, 'netease', 'code'] as [{ email: string }, string, string]),
    ...['vip.163.com', 'vip.126.com', '188.com'].map((d) => [{ email: `me@${d}` }, 'netease_vip', 'code'] as [{ email: string }, string, string]),
    ...['sina.com', 'sina.cn'].map((d) => [{ email: `me@${d}` }, 'sina', 'code'] as [{ email: string }, string, string]),
    [{ email: 'me@vip.sina.com' }, 'sina_vip', 'code'],
    [{ email: 'me@139.com' }, 'mail_139', 'code'],
    [{ email: 'me@189.cn' }, 'mail_189', 'either'],
    [{ email: 'me@sohu.com' }, 'sohu', 'either'],
    [{ email: 'me@aliyun.com' }, 'aliyun_personal', 'either'],
    [{ email: 'me@gongsi.example.org', host: 'imap.exmail.qq.com' }, 'tencent_exmail', 'either'],
    [{ email: 'me@gongsi.example.org', detectedProvider: 'alibaba-mail' }, 'alibaba_mail', 'either'],
    [{ email: 'me@gongsi.example.org', host: 'imap.qiye.163.com' }, 'netease_qiye', 'either'],
    [{ email: 'me@gongsi.example.org', host: 'imaphz.qiye.163.com' }, 'netease_qiye', 'either'],
    [{ email: 'me@gongsi.example.org', host: 'imap.feishu.cn' }, 'feishu', 'app'],
  ];
  for (const [input, id, secret] of cases) {
    const guide = findStepZeroGuide(input);
    assert.equal(guide?.id, id, JSON.stringify(input));
    assert.equal(stepZeroSecret(guide), secret, id);
    // The vendor's own page on it. Sohu has none that can be read.
    assert.equal(Boolean(guide?.url && guide.helpPage), id !== 'sohu', id);
  }
  assert.equal(stepZeroSecret(CHINA_COMPANY_GUIDE), 'either');
  assert.equal(stepZeroSecret(findStepZeroGuide({ card: 'gmail' })), 'app');
  assert.equal(stepZeroSecret(findStepZeroGuide({ email: 'me@gmx.net' })), null);
  assert.equal(stepZeroSecret(null), null);
});

test('a step names the service in Chinese only for a Chinese reader', () => {
  const guide = findStepZeroGuide({ email: 'me@163.com' })!;
  assert.equal(stepZeroLines(guide, 'zh')[0].values?.provider, '网易邮箱');
  assert.equal(stepZeroLines(guide, 'en')[0].values?.provider, 'NetEase Mail');
});
