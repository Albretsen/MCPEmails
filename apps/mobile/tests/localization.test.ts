import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { catalogs, languages, resolveLocale, translate } from '../src/i18n/index.ts';
import development from '../src/i18n/development.ts';
import { attentionSubject } from '../src/settings/feedState.ts';

const all = [...catalogs, development];
const keys = new Set(all.flatMap(catalog => Object.keys(catalog)));
const tokens = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

test('native language order agrees with web routing, including regional variants and fallback', () => {
  const source = readFileSync('../web/src/i18n/routing.ts', 'utf8');
  const list = source.match(/locales:\s*\[([^\]]+)\]/)?.[1];
  assert.deepEqual(list?.match(/[a-z]{2}/g), languages);
  assert.equal(resolveLocale('no-NO'), 'nb');
  assert.equal(resolveLocale('pt_BR'), 'pt');
  assert.equal(resolveLocale('nl-NL,zh-Hans-CN,en'), 'zh');
  assert.equal(resolveLocale('sv-SE'), 'en');
});

test('each native string has one translation per non-English locale with matching placeholders', () => {
  assert.equal(keys.size, all.reduce((size, catalog) => size + Object.keys(catalog).length, 0));
  for (const catalog of all) for (const [key, texts] of Object.entries(catalog)) {
    assert.equal(texts.length, languages.length - 1, key);
    for (const text of texts) {
      assert.ok(text.trim(), key);
      assert.deepEqual(tokens(text), tokens(key), key);
    }
  }
  assert.equal(translate('de', 'Unlock with {method}', { method: '{method} $&' }).includes('{method} $&'), true);
  assert.equal(attentionSubject({ kind: 'approval', subject: 'Mailbox disconnected' }), 'Mailbox disconnected');
});

test('literal mobile translation calls resolve to a catalog entry', () => {
  const paths = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter(file => /\.tsx?$/.test(file) && !file.startsWith('i18n/')).map(file => 'src/' + file);
  const missing = new Set<string>();
  for (const path of ['App.tsx', ...paths]) {
    const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest);
    function check(node: ts.Node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') {
        const key = node.arguments[0];
        if (key && ts.isStringLiteralLike(key) && !keys.has(key.text)) missing.add(path + ' ' + key.text);
      }
      ts.forEachChild(node, check);
    }
    check(file);
  }
  assert.deepEqual([...missing], []);
});

// One thing has one word, in every language: docs/mobile/wording.md. What is left of a text is ours once the names other apps use are gone.
const names = /\{\w+\}|MCPEmails|mcpemails|Any Mailbox|AI Assistant|Agent Panel|Google Workspace|read:email|devin mcp login|Logg på med Apple|Appleでサインイン/g;
const word = (list: string) => new RegExp(`(?<!\\p{L})(?:${list})(?!\\p{L})`, 'iu');
const never: Record<string, [RegExp, string][]> = {
  en: [[/mailbox/i, 'inbox'], [/approval request|request for approval|\bheld\b|\bpending\b/i, 'request, waiting'], [word('den(?:y|ied)|decline[ds]?'), 'reject'],
    [word('rules?|triage'), 'automation, Always allowed'], [word('alerts?|push'), 'notification'], [word('AI|agents?|bots?'), 'assistant'], [word('devices?'), 'phone'],
    [word('retry|reload'), 'try again'], [word('enabled?|disabled?|(?:de)?activated?'), 'turn on, turn off'], [/(?:delete|remove) (?:this |the |your )?drafts?/i, 'discard'],
    [/\be-mail|\bmail\b(?! app)|\blog ?(?:in|out)\b|cancell/i, 'email, sign in, canceled'], [/\bplease\b|successful/i, 'nothing'],
    [/\bsessions?\b|\bsync|\bstorage\b|\boffline\b/i, 'what a person sees']],
  nb: [[/postkasse|postboks/i, 'innboks'], [/kladd/i, 'utkast'], [word('KI|AI'), 'assistent'], [/automatiseringsregel|automatikk/i, 'automatisering'], [/avslå|nekte(?!lse)/i, 'avvise'],
    [/notifikasjon|push-?varsel|varsling/i, 'varsel'], [/koble[sr]? (?:den |dem |det |innboksen )?til igjen/i, 'koble til på nytt'], [/godkjenningsforesp|anmodning/i, 'forespørsel'],
    [word('logge? (?:på|av)'), 'logge inn, logge ut'], [/arbeidsflate|workspace/i, 'arbeidsområde'], [/epost/i, 'e-post'], [/aktiver/i, 'slå på'], [/vennligst/i, 'nothing']],
  es: [[/bandeja/i, 'buzón'], [/petici|solicitud(?:es)? de aprobaci/i, 'solicitud'], [word('IA'), 'asistente'], [word('reglas?'), 'automatización, Siempre permitido'], [/e-?mail/i, 'correo'],
    [/deneg/i, 'rechazar'], [word('avisos?|alertas?'), 'notificación'], [/tel[ée]fono|dispositivo/i, 'móvil'], [word('por favor|usted'), 'tú']],
  fr: [[/bo[îi]tes? de réception/i, 'boîte mail'], [/requête|demandes? d’approbation(?!…)/i, 'demande'], [word('IA'), 'assistant'], [word('règles?'), 'automatisation, Toujours autorisé'], [/courriel/i, 'e-mail'],
    [word('rejet(?:er|é|ée|és|ées|ez|te)?'), 'refuser'], [/alerte/i, 'notification'], [/appareil(?! photo)/i, 'téléphone'], [/paramètres/i, 'réglages'], [/examin/i, 'vérifier'], [/s’il vous plaît|veuillez/i, 'nothing']],
  zh: [[/收件箱|信箱/, '邮箱'], [/申请|审批请求/, '请求'], [word('AI'), '助手'], [/规则/, '自动化, 始终允许'], [/电子邮件/, '邮件'], [/驳回/, '拒绝'], [/撤消/, '撤销'], [/丢弃|放弃/, '舍弃'], [/推送/, '通知'],
    [/设备/, '手机'], [/账号|帐号|帐户/, '账户'], [/您/, '你'], [/登入|登出|注销/, '登录, 退出登录'], [/工作空间/, '工作区']],
  de: [[/posteing[aä]ng|mailbox/i, 'Postfach'], [/freigabeanfrage|anforderung/i, 'Anfrage'], [word('KI'), 'Assistent'], [word('regeln?|\\p{L}*automatik'), 'Automatisierung, Immer erlaubt'], [/genehmig/i, 'freigeben'],
    [/verweiger/i, 'ablehnen'], [/mitteilung/i, 'Benachrichtigung'], [/ger[äa]t(?!\p{L})|smartphone|telefon/iu, 'Handy'], [/arbeitsbereich/i, 'Workspace'], [/einlogg/i, 'anmelden'],
    [/[^.?:\n] (?:Sie|Ihnen|Ihre?[nmrs]?)(?!\p{L})/u, 'du'], [word('(?:de)?aktivier\\p{L}*'), 'einschalten, ausschalten']],
  pt: [[/caixas? de (?:e-mail|correio)/i, 'caixa de entrada'], [word('pedidos?'), 'solicitação'], [/solicitaç(?:ão|ões) de aprovaç/i, 'solicitação'], [word('IA'), 'assistente'], [word('regras?'), 'automação, Sempre permitido'],
    [word('avisos?|alertas?'), 'notificação'], [/telefone|dispositivo|aparelho/i, 'celular'], [word('login'), 'entrar'], [word('emails?'), 'e-mail'], [/por favor/i, 'nothing']],
  ja: [[/メールボックス|受信箱/, '受信トレイ'], [/リクエスト(?!ヘッダー)|承認依頼/, '依頼'], [word('AI'), 'アシスタント'], [/ルール|オートメーション/, '自動化, 常に許可'], [/取り消/, '元に戻す'], [/アラート/, '通知'],
    [/端末|デバイス|スマートフォン|携帯/, 'スマホ'], [/サイン(?:イン|アウト)/, 'ログイン, ログアウト'], [/(?<!プ)レビュー/, '確認'], [/有効化|無効化/, 'オンにする, オフにする']],
  it: [[/posta in arrivo|casell[ae] di posta/i, 'casella'], [/richiest[ae] di approvazione/i, 'richiesta'], [word('IA'), 'assistente'], [word('regol[ae]'), 'automazione, Sempre consentiti'], [/e-mail/i, 'email'],
    [/respin/i, 'rifiutare'], [/scart/i, 'eliminare'], [word('avvis[oi]'), 'notifica'], [/dispositivo|cellulare|smartphone/i, 'telefono'], [/spazi[oo]? di lavoro/i, 'workspace'], [/riconne/i, 'ricollegare'], [/per favore/i, 'nothing']],
  ko: [[/받은 ?편지함(?!에서 이)|사서함/, '메일함'], [/도우미|비서/, '어시스턴트'], [word('AI'), '어시스턴트'], [/규칙/, '자동화, 항상 허용'], [/거절/, '거부'], [/되돌리/, '실행 취소'], [/푸시/, '알림'],
    [/(?<!숨)기기|스마트폰|핸드폰/, '휴대폰'], [/작업 공간/, '워크스페이스'], [/전송/, '보내다, 발송'], [/활성화/, '켜기, 끄기'], [/재연결/, '다시 연결']],
};
// The headline of the first page, and the two places that mean computers as well.
const onPurpose = ['Email in your AI app', 'Devices and recent activity', 'on another device'];
// Other apps are talked about in their own words.
const elsewhere = ['Connect MCPEmails in Warp’s agent settings.', 'Enable mcpemails in Cursor.'];

test('one thing has one word on every screen, in every language', () => {
  for (const catalog of catalogs) for (const [key, texts] of Object.entries(catalog)) {
    if (onPurpose.includes(key)) continue;
    for (const [index, text] of [key, ...texts].entries()) {
      if (index === 0 && elsewhere.includes(key)) continue;
      const rest = text.replace(names, '');
      for (const [other, ours] of never[languages[index]]) assert.doesNotMatch(rest, other, `${languages[index]} “${text}” says “${rest.match(other)?.[0]}”. Ours: ${ours}`);
    }
  }
});

test('a text is written the way its language writes, and calm in all of them', () => {
  const quotes: Record<string, string> = { en: '“”', nb: '«»', es: '«»', fr: '«»', zh: '“”', de: '„“', pt: '“”', ja: '「」', it: '«»', ko: '“”‘’' };
  for (const catalog of catalogs) for (const [key, texts] of Object.entries(catalog)) for (const [index, text] of [key, ...texts].entries()) {
    const at = languages[index] + ' ' + text;
    // An example of an email can say anything.
    if (!key.includes('\n')) assert.doesNotMatch(text, /[!！¡]/, at);
    assert.doesNotMatch(text, /[–—'"]|\.\.\.|^\s|\s$/, at);
    for (const mark of text.match(/[“”„‘«»「」]/g) ?? []) assert.ok(quotes[languages[index]].includes(mark), at);
    // A card reads “…” at the end as something that is still under way.
    assert.equal(text.endsWith('…'), key.endsWith('…'), at);
    if (languages[index] === 'fr') assert.doesNotMatch(text, / [?!:;»]|« |[^\s\u00a0][?!»]/, at);
    if (languages[index] === 'es') assert.equal(text.split('?').length, text.split('¿').length, at);
    if (['zh', 'ja'].includes(languages[index])) assert.doesNotMatch(text, /[\u3040-\u30ff\u4e00-\u9fff][,;:?.](?!\d)/, at);
  }
});

test('every text is shown somewhere', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter(file => /\.tsx?$/.test(file) && (!file.startsWith('i18n/') || file === 'i18n/dates.ts')).map(file => 'src/' + file);
  const used = new Set<string>();
  for (const path of ['App.tsx', 'scripts/ios-strings.cjs', 'scripts/android-strings.cjs', '../web/src/lib/onboarding/mobile-guides.mjs', ...files]) {
    const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest);
    (function look(node: ts.Node) {
      if (ts.isStringLiteralLike(node)) used.add(node.text);
      ts.forEachChild(node, look);
    })(file);
  }
  for (const place of ['widget-extension', 'notification-extension', 'notify-extension', 'modules/air-preview/ios']) for (const file of readdirSync(place))
    if (file.endsWith('.swift')) for (const [, text] of readFileSync(`${place}/${file}`, 'utf8').matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) used.add(text);
  assert.deepEqual([...keys].filter(key => !used.has(key)), []);
});

test('Android notification and document controls match the supported locales', () => {
  const base = 'modules/air-preview/android/src/main/res/';
  const xml = readFileSync(base + 'xml/mcp_locales.xml', 'utf8');
  assert.deepEqual([...xml.matchAll(/android:name="(\w+)"/g)].map(m => m[1]), languages);
  function names(code: string) {
    const resource = readFileSync(base + (code === 'en' ? 'values' : 'values-' + code) + '/approval_strings.xml', 'utf8');
    assert.match(resource, /%1\$d/);
    assert.match(resource, /%2\$d/);
    return [...resource.matchAll(/<string name="(\w+)">[^<]+<\/string>/g)].map(m => m[1]).sort();
  }
  for (const language of languages) assert.deepEqual(names(language), names('en'));
});
