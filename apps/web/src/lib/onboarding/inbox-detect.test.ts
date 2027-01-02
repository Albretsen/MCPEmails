// The onboarding inbox step's provider detection and connect routing (WP-E).
// Run with: npm run test:onboarding-inbox
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHINA_COMPANY_GUIDE, STEP_ZERO_GUIDES } from '../email/connect-step-zero.ts';
import { APP_PASSWORD_LINKS } from '../analytics/activation-events.ts';
import { findMailHostPreset, prefillFromPreset } from '../email-providers/host-presets.ts';
import { describeConnectFailure } from './connect-failure.ts';
import {
  companyGuide,
  connectRequestFor,
  detectFromAddress,
  detectFromTable,
  detectionForChoice,
  detectionForStart,
  guideAfterRefusal,
  imapStartForChoice,
  imapStartFromSlug,
  isCompleteAddress,
  isMicrosoftKind,
  isUnsupportedKind,
  kindFromProviderSlug,
  panelGuide,
  panelLinks,
  panelNoteKey,
  serversFor,
  withChinaMicrosoft,
  type InboxDetection,
  type ManualServers,
} from './inbox-detect.ts';
import { detectInboxDomain } from './inbox-detect-server.ts';
import type { AutodiscoverDeps, MxRecord, SrvRecord } from '../email-providers/autodiscover.ts';

const STRATO_ISPDB = `<?xml version="1.0"?>
<clientConfig version="1.1"><emailProvider id="strato.de">
<displayName>Strato</displayName>
<incomingServer type="imap"><hostname>imap.strato.de</hostname><port>993</port><socketType>SSL</socketType></incomingServer>
<outgoingServer type="smtp"><hostname>smtp.strato.de</hostname><port>465</port><socketType>SSL</socketType></outgoingServer>
</emailProvider></clientConfig>`;

function deps(input: { mx?: MxRecord[]; srv?: Record<string, SrvRecord[]>; ispdb?: Record<string, string> } = {}) {
  const asked: string[] = [];
  const mxCalls: string[] = [];
  const d: AutodiscoverDeps = {
    resolveSrv: async (name) => input.srv?.[name] ?? [],
    resolveMx: async (name) => { mxCalls.push(name); return input.mx ?? []; },
    fetchIspdb: async (url) => { asked.push(url); const key = url.split('/').pop() ?? ''; return input.ispdb?.[decodeURIComponent(key)] ?? null; },
  };
  return { d, asked, mxCalls };
}

test('the address must be complete before anything is detected', () => {
  assert.equal(isCompleteAddress('me@'), false);
  assert.equal(isCompleteAddress('me@gmail'), false);
  assert.equal(isCompleteAddress('me@gmail.'), false);
  assert.equal(isCompleteAddress('me@gmail.com'), true);
  assert.equal(detectFromAddress('me@gmail.'), null);
  for (const whole of ['post@bjørnsen.no', 'post@xn--bjrnsen-r1a.no', 'a@почта.рф', 'a@xn--80a1acny.xn--p1ai', 'a@भारत.भारत']) assert.equal(isCompleteAddress(whole), true, whole);
  for (const not of ['a@firma.n', 'a@firma.12', 'a@fir ma.no', 'a@fir_ma.no', 'a@.no', '@firma.no']) assert.equal(isCompleteAddress(not), false, not);
});

test('consumer domains are detected in the browser from the table', () => {
  assert.equal(detectFromAddress('a@gmail.com')?.kind, 'gmail');
  assert.equal(detectFromAddress('a@googlemail.com')?.kind, 'gmail');
  assert.equal(detectFromAddress('a@me.com')?.kind, 'icloud');
  assert.equal(detectFromAddress('a@yahoo.com')?.kind, 'yahoo');
  assert.equal(detectFromAddress('a@yahoo.es')?.kind, 'yahoo', 'country variants not in the table');
  assert.equal(detectFromAddress('a@yahoo.es')?.settings?.imapHost, 'imap.mail.yahoo.com');
  assert.equal(detectFromAddress('a@aol.com')?.kind, 'aol');
  assert.equal(detectFromAddress('a@gmx.de')?.kind, 'gmx');
  assert.equal(detectFromAddress('a@web.de')?.kind, 'web_de');
  assert.equal(detectFromAddress('a@hotmail.no')?.kind, 'outlook');
  assert.equal(detectFromAddress('a@outlook.com')?.kind, 'outlook');
  assert.equal(detectFromAddress('a@proton.me')?.kind, 'proton');
  assert.equal(detectFromAddress('a@gmail.com')?.customDomain, false);
});

test('a custom domain is not guessed in the browser', () => {
  assert.equal(detectFromAddress('hello@some-company.example.org'), null);
});

test('server: Microsoft 365 from the MX names new domains get', async () => {
  const { d } = deps({ mx: [{ exchange: 'contoso-com.i-v1.mx.microsoft', priority: 0 }] });
  assert.equal((await detectInboxDomain('contoso.com', d)).kind, 'microsoft365');
});

test('server: Microsoft 365 from the MX', async () => {
  const { d } = deps({ mx: [{ exchange: 'contoso-com.mail.protection.outlook.com', priority: 0 }] });
  const found = await detectInboxDomain('contoso.com', d);
  assert.equal(found.kind, 'microsoft365');
  assert.equal(found.settings, null);
});

test('server: Google Workspace from the MX, with Gmail servers', async () => {
  const { d } = deps({ mx: [{ exchange: 'aspmx.l.google.com', priority: 1 }] });
  const found = await detectInboxDomain('acme-firm.com', d);
  assert.equal(found.kind, 'google_workspace');
  assert.equal(found.customDomain, true);
  assert.equal(found.settings?.imapHost, 'imap.gmail.com');
});

test('server: a Strato domain is known from its rzone.de MX, without the ISPDB', async () => {
  const { d, asked, mxCalls } = deps({ mx: [{ exchange: 'smtpin.rzone.de', priority: 5 }], ispdb: { 'rzone.de': STRATO_ISPDB } });
  const found = await detectInboxDomain('baeckerei-muster.de', d);
  assert.equal(found.kind, 'imap');
  assert.equal(found.label, 'STRATO');
  assert.equal(found.settings?.imapHost, 'imap.strato.de');
  assert.equal(found.settings?.smtpPort, 465);
  assert.equal(asked.some((u) => u.endsWith('/rzone.de')), false, asked.join(','));
  assert.equal(mxCalls.length, 1, 'one MX lookup shared with autodiscover');
});

test('server: a host the table does not know, through the ISPDB on the MX base domain', async () => {
  const ispdb = STRATO_ISPDB.replaceAll('strato.de', 'examplemailhost.net').replace('<displayName>Strato</displayName>', '<displayName>Example Mailhost</displayName>');
  const { d, asked, mxCalls } = deps({ mx: [{ exchange: 'mx1.examplemailhost.net', priority: 5 }], ispdb: { 'examplemailhost.net': ispdb } });
  const found = await detectInboxDomain('baeckerei-muster.de', d);
  assert.equal(found.kind, 'imap');
  assert.equal(found.source, 'ispdb_mx');
  assert.equal(found.label, 'Example Mailhost');
  assert.equal(found.settings?.imapHost, 'imap.examplemailhost.net');
  assert.ok(asked.some((u) => u.endsWith('/examplemailhost.net')), asked.join(','));
  assert.equal(mxCalls.length, 1, 'one MX lookup shared with autodiscover');
});

test('server: nothing found is the manual form', async () => {
  const { d } = deps();
  const found = await detectInboxDomain('nothing-here.org', d);
  assert.deepEqual([found.kind, found.source, found.settings], ['imap', 'none', null]);
});

test('server: refuses names that are not public mail domains', async () => {
  const { d, mxCalls } = deps();
  const found = await detectInboxDomain('localhost', d);
  assert.equal(found.source, 'none');
  assert.equal(mxCalls.length, 0);
});

test('server: a consumer domain never touches DNS', async () => {
  const { d, mxCalls } = deps();
  assert.equal((await detectInboxDomain('icloud.com', d)).kind, 'icloud');
  assert.equal(mxCalls.length, 0);
});

test('?provider= slugs preselect a panel', () => {
  assert.equal(kindFromProviderSlug('gmail'), 'gmail');
  assert.equal(kindFromProviderSlug('google-workspace'), 'google_workspace');
  assert.equal(kindFromProviderSlug('office365'), 'microsoft365');
  assert.equal(kindFromProviderSlug('strato'), null);
  assert.equal(kindFromProviderSlug(null), null);
});

test('branded addresses use the app-password route, custom domains the IMAP route', () => {
  const gmail = detectFromAddress('me@gmail.com') as InboxDetection;
  assert.deepEqual(connectRequestFor({ detection: gmail, email: 'Me@Gmail.com', password: 'abcd' })?.body, {
    service: 'gmail', email: 'me@gmail.com', appPassword: 'abcd',
  });
  assert.equal(connectRequestFor({ detection: gmail, email: 'me@gmail.com', password: 'x' })?.endpoint, '/api/inboxes/app-password');

  const workspace = detectionForChoice('gmail', 'me@acme-firm.com', null);
  const viaImap = connectRequestFor({ detection: workspace, email: 'me@acme-firm.com', password: 'x' });
  assert.equal(viaImap?.endpoint, '/api/inboxes/imap');
  assert.equal(viaImap?.body.imapHost, 'imap.gmail.com');
  assert.equal(viaImap?.body.mode, 'both');

  const fastmail = detectFromAddress('me@fastmail.com') as InboxDetection;
  assert.equal(connectRequestFor({ detection: fastmail, email: 'me@fastmail.com', password: 'x' })?.endpoint, '/api/inboxes/fastmail-app-password');

  const gmx = detectFromAddress('me@gmx.de') as InboxDetection;
  assert.equal(connectRequestFor({ detection: gmx, email: 'me@gmx.de', password: 'x' })?.endpoint, '/api/inboxes/imap');

  // A Zoho account can sign in only at its own data center.
  const zoho = detectFromAddress('me@zohomail.eu') as InboxDetection;
  assert.equal(connectRequestFor({ detection: zoho, email: 'me@zohomail.eu', password: 'x' })?.body.imapHost, 'imap.zoho.eu');
});

test('reading only always goes to the IMAP route with mode imap and no SMTP', () => {
  const gmail = detectFromAddress('me@gmail.com') as InboxDetection;
  const req = connectRequestFor({ detection: gmail, email: 'me@gmail.com', password: 'x', readOnly: true });
  assert.equal(req?.endpoint, '/api/inboxes/imap');
  assert.equal(req?.body.mode, 'imap');
  assert.equal(req?.body.smtpHost, undefined);
});

test('Microsoft, Proton and an unknown domain without servers have nothing to submit', () => {
  const outlook = detectFromAddress('me@outlook.com') as InboxDetection;
  assert.equal(connectRequestFor({ detection: outlook, email: 'me@outlook.com', password: 'x' }), null);
  const none: InboxDetection = { kind: 'imap', label: null, source: 'none', settings: null, customDomain: true };
  assert.equal(connectRequestFor({ detection: none, email: 'me@x.org', password: 'x' }), null);
  const manual = connectRequestFor({
    detection: none, email: 'me@x.org', password: 'x',
    manual: { imapHost: ' Mail.X.org ', imapPort: 143, smtpHost: 'mail.x.org', smtpPort: 587, username: 'me' },
  });
  assert.deepEqual(
    [manual?.body.imapHost, manual?.body.imapSecurity, manual?.body.smtpSecurity, manual?.body.username],
    ['mail.x.org', 'starttls', 'starttls', 'me'],
  );
});

test('typed servers win over found ones, field by field, and security follows the port', () => {
  const found = detectFromTable('strato.de')?.settings;
  assert.deepEqual([found?.imapPort, found?.smtpPort, found?.smtpSecurity], [993, 465, 'tls']);
  assert.equal(serversFor(found).imapHost, found?.imapHost);
  assert.equal(serversFor(found, { username: 'me' }).smtpHost, found?.smtpHost);
  const typed = serversFor(found, { smtpHost: 'smtp.example.org', smtpPort: 587 });
  assert.deepEqual([typed.imapHost, typed.smtpHost, typed.smtpPort, typed.smtpSecurity], [found?.imapHost, 'smtp.example.org', 587, 'starttls']);
  // Emptied is not the same as left alone.
  assert.equal(serversFor(found, { imapHost: '' }).imapHost, '');
  // A found port no menu lists keeps the security that was found with it.
  assert.equal(serversFor({ ...found!, imapPort: 143, imapSecurity: 'tls' }).imapSecurity, 'tls');
  assert.deepEqual(serversFor(null), { imapHost: '', imapPort: 993, imapSecurity: 'tls', smtpHost: '', smtpPort: 465, smtpSecurity: 'tls' });

  const detection: InboxDetection = { kind: 'imap', label: null, source: 'probe', settings: found!, customDomain: true };
  const body = (manual: ManualServers) => connectRequestFor({ detection, email: 'me@x.org', password: 'x', manual })?.body;
  assert.equal(body({ imapHost: ' Mail.X.org ' })?.imapHost, 'mail.x.org');
  assert.equal(body({ imapHost: ' ' }), undefined);
  assert.equal(body({ smtpHost: '' }), undefined);
});

test('Google links pick the right account with authuser', () => {
  const links = panelLinks('gmail', 'Me@Gmail.com');
  assert.equal(links.app_passwords, 'https://myaccount.google.com/apppasswords?authuser=me%40gmail.com');
  assert.ok(links.two_step?.startsWith('https://myaccount.google.com/signinoptions/two-step-verification?authuser='));
  assert.equal(panelLinks('gmail', 'me@').app_passwords, 'https://myaccount.google.com/apppasswords');
  assert.equal(panelLinks('icloud', 'a@icloud.com').app_passwords, 'https://account.apple.com/account/manage');
  assert.equal(panelLinks('aol', 'a@aol.com').app_passwords, 'https://login.aol.com/myaccount/security/app-password');
  assert.ok(panelLinks('gmx', 'a@gmx.de').imap_setting);
  assert.ok(panelLinks('gmx', 'a@gmx.de').app_passwords);
  assert.ok(panelLinks('web_de', 'a@web.de').app_passwords);
  assert.deepEqual(panelLinks('outlook', 'a@outlook.com'), {});
});

test('a Yahoo! JAPAN address is not routed to the Yahoo app-password card', () => {
  // The family pattern would call yahoo.co.jp "Yahoo"; the table must win.
  const detection = detectFromAddress('a@yahoo.co.jp') as InboxDetection;
  assert.equal(detection.kind, 'imap');
  assert.equal(detection.label, 'Yahoo! JAPAN');
  assert.equal(detection.settings?.imapHost, 'imap.mail.yahoo.co.jp');
  const request = connectRequestFor({ detection, email: 'a@yahoo.co.jp', password: 'x' });
  assert.equal(request?.endpoint, '/api/inboxes/imap');
  assert.equal(request?.body.imapHost, 'imap.mail.yahoo.co.jp');
  // yahoo.com.br is ordinary Yahoo and keeps the card.
  assert.equal(detectFromAddress('a@yahoo.com.br')?.kind, 'yahoo');
});

test('T-Online and Yahoo! JAPAN get a note naming the password they want', () => {
  assert.equal(panelNoteKey(detectFromAddress('a@t-online.de')?.settings), 'noteTOnline');
  assert.equal(panelNoteKey(detectFromAddress('a@magenta.de')?.settings), 'noteTOnline');
  assert.equal(panelNoteKey(detectFromAddress('a@yahoo.co.jp')?.settings), 'noteYahooJapan');
  assert.equal(panelNoteKey(detectFromAddress('a@gmx.de')?.settings), null);
  assert.equal(panelNoteKey(null), null);
  // The T-Online panel link is the article on that password, not the help root.
  const tOnline = detectFromAddress('a@t-online.de');
  assert.equal(
    panelLinks('imap', 'a@t-online.de', tOnline?.settings).app_passwords,
    'https://www.telekom.de/hilfe/apps-dienste/e-mail/programm-passwort-verwalten',
  );
});

test('a provider that refuses the mailbox password gets its own steps in the panel', () => {
  const guide = (email: string) => {
    const found = detectFromAddress(email);
    return panelGuide(found?.kind ?? 'imap', email, found?.settings);
  };
  const keys = (email: string) => guide(email)?.steps.map((step) => step.key) ?? null;
  assert.deepEqual(keys('a@naver.com'), ['twoStep', 'imap', 'appPassword']);
  assert.deepEqual(guide('a@naver.com')?.steps.map(({ link }) => [
    link?.id, link?.help, link && new URL(link.url).hostname, link && new URL(link.url).pathname,
  ]), [
    ['account_security', true, 'help.naver.com', '/service/5640/contents/19238'],
    ['imap_setting', true, 'help.naver.com', '/service/30029/contents/21344'],
    ['app_passwords', true, 'help.naver.com', '/service/5640/contents/8584'],
  ]);
  assert.deepEqual(keys('a@qq.com'), ['imap', 'code']);
  assert.deepEqual(keys('a@163.com'), ['imap', 'code']);
  assert.deepEqual(keys('a@mail.ru'), ['appPassword']);
  assert.deepEqual(keys('a@yandex.ru'), ['imap', 'appPassword']);
  assert.deepEqual(keys('a@zoho.com'), ['imap', 'appPasswordIfTwoStep']);
  assert.deepEqual(keys('a@sbcglobal.net'), ['attKey']);
  // Named for the message: "QQ Mail needs the authorization code", not "imap".
  assert.equal(guide('a@naver.com')?.provider, 'Naver');
  assert.equal(guide('a@naver.com')?.steps.find(step => step.key === 'imap')?.link?.url, 'https://help.naver.com/service/30029/contents/21344');
  // And for the field's label: what the steps have them paste.
  assert.deepEqual(['a@naver.com', 'a@virginmedia.com', 'a@att.net', 'a@qq.com', 'a@163.com', 'a@zoho.com'].map((email) => guide(email)?.secret),
    ['app', 'app', 'app', 'code', 'code', null]);
  // The links sit on the step they are about.
  const zoho = guide('a@zoho.com');
  assert.deepEqual(zoho?.steps.map((step) => step.link?.id ?? null), ['imap_setting', 'app_passwords']);
  // Panels and notes with steps of their own keep them, and so does an unknown host.
  for (const email of ['a@gmail.com', 'a@icloud.com', 'a@yahoo.com', 'a@gmx.de', 'a@t-online.de', 'a@yahoo.co.jp', 'a@fastmail.com', 'a@firm.example']) {
    assert.equal(guide(email), null, email);
  }
});

test('setup has a text, in every language, for every step a guide can show', () => {
  for (const locale of ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'ko', 'zh']) {
    const messages = JSON.parse(readFileSync(new URL(`../../../messages/${locale}/onboarding.json`, import.meta.url), 'utf8'));
    for (const key of ['open', ...[...STEP_ZERO_GUIDES, CHINA_COMPANY_GUIDE].flatMap((g) => g.steps.map((step) => step.slice(step.lastIndexOf('.') + 1)))]) {
      assert.equal(typeof messages.steps.inbox.guide[key], 'string', `${locale}: ${key}`);
    }
  }
});

test('gmx.com is the GMX panel too', () => {
  assert.equal(detectFromAddress('a@gmx.com')?.kind, 'gmx');
});

// ── Chinese mail ───────────────────────────────────────────────────────────

test('china: a /connect page for a Chinese service opens its own form', () => {
  const at = (slug: string, email = '') => {
    const start = imapStartFromSlug(slug);
    assert.ok(start, slug);
    return { choice: start.choice, found: detectionForStart(start, email, null) };
  };
  for (const [slug, choice, imapHost] of [
    ['qq', 'qq', 'imap.qq.com'], ['netease-163', 'netease', 'imap.163.com'], ['netease-126', 'netease', 'imap.126.com'],
    ['sina', null, 'imap.sina.com'], ['aliyun', null, 'imap.aliyun.com'], ['tencent-exmail', 'company', 'imap.exmail.qq.com'],
  ] as const) {
    const { choice: picked, found } = at(slug);
    assert.equal(picked, choice, slug);
    assert.equal(found.settings?.imapHost, imapHost, slug);
    assert.ok(panelGuide('imap', '', found.settings), slug);
  }
  assert.equal(imapStartFromSlug('gmail'), null);
  assert.equal(imapStartFromSlug(null), null);
  // The address decides once there is one.
  assert.equal(at('netease-163', 'me@126.com').found.settings?.imapHost, 'imap.126.com');
  // A company address never gets the free service's servers.
  for (const slug of ['netease-163', 'netease-126', 'sina', 'aliyun']) {
    assert.equal(at(slug, 'me@gongsi.no').found.settings, null, slug);
  }
  // Tencent runs other people's domains, so there the page's servers stand.
  assert.equal(at('tencent-exmail', 'me@gongsi.no').found.settings?.imapHost, 'imap.exmail.qq.com');
});

test('china: the choices in the list follow what the address turned out to be', () => {
  const exmail: InboxDetection = { ...detectionForStart(imapStartFromSlug('tencent-exmail')!, '', null), source: 'mx', customDomain: true };
  assert.equal(detectionForStart(imapStartForChoice('company'), 'me@gongsi.no', exmail), exmail);
  assert.equal(detectionForStart(imapStartForChoice('company'), '', null).settings, null);
  assert.deepEqual(companyGuide().steps.map((step) => step.key), ['companyAddress', 'companyPassword']);
  assert.equal(companyGuide().secret, 'either');
});

test('china: steps, field and vendor page per service', () => {
  const guide = (host: string) => panelGuide('imap', 'me@gongsi.no', prefillFromPreset(findMailHostPreset({ host })!));
  const cases: [string, string[], string][] = [
    ['imap.vip.163.com', ['imap', 'code'], 'code'],
    ['imap.188.com', ['imap', 'code'], 'code'],
    ['imap.sina.com', ['imap', 'code'], 'code'],
    ['imap.139.com', ['imap', 'code'], 'code'],
    ['imap.189.cn', ['imap', 'clientPasswordIfMade'], 'either'],
    ['imap.sohu.com', ['imap', 'clientPasswordIfMade'], 'either'],
    ['imap.aliyun.com', ['imap', 'clientPasswordIfMade'], 'either'],
    ['imap.exmail.qq.com', ['imap', 'exmailPassword'], 'either'],
    ['imap.qiye.aliyun.com', ['adminAllows', 'alibabaPassword'], 'either'],
    ['imap.qiye.163.com', ['neteaseCompanyPassword'], 'either'],
    ['imap.feishu.cn', ['adminAllows', 'feishuPassword'], 'app'],
  ];
  for (const [host, keys, secret] of cases) {
    const found = guide(host);
    assert.deepEqual(found?.steps.map((step) => step.key), keys, host);
    assert.equal(found?.secret, secret, host);
    const links = found?.steps.map((step) => step.link).filter(Boolean) ?? [];
    assert.equal(links.length, host === 'imap.sohu.com' ? 0 : 1, host);
    // A link id outside the activation list would drop the click event.
    for (const link of links) assert.ok(link?.help && (APP_PASSWORD_LINKS as readonly string[]).includes(link.id), host);
  }
});

test('china: a refusal names the authorization code once the server asked for it', () => {
  const qiye = panelGuide('imap', 'me@gongsi.no', prefillFromPreset(findMailHostPreset({ host: 'imap.qiye.163.com' })!));
  const message = (auth_reason: string) => describeConnectFailure({
    result: { ok: false, status: 422, data: { error_code: 'auth_failed', auth_reason, phase: 'authentication' } },
    kind: 'imap', email: 'me@gongsi.no', imapHost: 'imap.qiye.163.com', guide: guideAfterRefusal(qiye, auth_reason),
  });
  assert.equal(message('app_password_required').message, 'codeRequired');
  assert.equal(message('password_rejected').message, 'checkSteps');
  assert.deepEqual(message('app_password_required').links.map((link) => [link.kind, link.id]), [['providerHelp', 'netease_qiye_help']]);
  // Other guides are left as they are.
  const exmail = panelGuide('imap', 'me@gongsi.no', prefillFromPreset(findMailHostPreset({ host: 'imap.exmail.qq.com' })!));
  assert.equal(guideAfterRefusal(exmail, 'app_password_required'), exmail);
});

test('china: Microsoft 365 run by 21Vianet is not sent to the Microsoft sign-in', async () => {
  const mx: MxRecord[] = [{ exchange: 'gongsi-no.mail.protection.partner.outlook.cn', priority: 0 }];
  const deps: AutodiscoverDeps = { resolveSrv: async () => [], resolveMx: async () => mx };
  const found = withChinaMicrosoft(await detectInboxDomain('gongsi.no', deps), mx);
  assert.equal(found.kind, 'microsoft365_china');
  assert.equal(isMicrosoftKind(found.kind), false);
  assert.equal(isUnsupportedKind(found.kind), true);
  assert.equal(connectRequestFor({ detection: found, email: 'me@gongsi.no', password: 'x' }), null);
  // Settings the domain published itself are kept, and other domains are untouched.
  const own = detectionForStart(imapStartFromSlug('tencent-exmail')!, '', null);
  assert.equal(withChinaMicrosoft(own, mx), own);
  const none: InboxDetection = { kind: 'imap', label: null, source: 'none', settings: null, customDomain: true };
  assert.equal(withChinaMicrosoft(none, [{ exchange: 'mx.gongsi.no', priority: 0 }]), none);
});

test('read-only connections clean up codes for the actual server and preserve company passwords', () => {
  const email = 'me@qq.com';
  const detection = detectFromAddress(email)!;
  const password = 'abcd\u00a0efgh ijkl\ufeffmnop';
  const request = (imapHost: string) => connectRequestFor({ email, detection, password, readOnly: true, manual: { imapHost } });
  for (const host of ['IMAP.QQ.COM', 'imap.vip.163.com', 'imap.vip.126.com', 'imap.188.com', 'imap.sina.com', 'imap.sina.cn']) {
    assert.equal(request(host)?.body.appPassword, 'abcdefghijklmnop', host);
  }
  for (const host of ['imap.exmail.qq.com', 'imap.qiye.163.com', 'imap.qq.com.example', 'imap.example.org']) {
    assert.equal(request(host)?.body.appPassword, password, host);
  }
});
