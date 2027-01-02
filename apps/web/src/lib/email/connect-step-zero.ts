// Browser-safe: the connect modal calls this on render. The only runtime
// import is the host-preset table the modal already bundles.
import {
  FEISHU_CLIENT_HELP,
  findMailHostPreset,
  MAIL_139_CLIENT_HELP,
  NETEASE_CODE_HELP,
  NETEASE_VIP_CODE_HELP,
  providerNameIn,
  SINA_CODE_HELP,
  SINA_VIP_CODE_HELP,
  TELEKOM_MAIL_PASSWORD_HELP,
} from '@/lib/email-providers/host-presets';

/**
 * "Step zero": what to do on the provider's side BEFORE typing a password.
 *
 * The fix table in auth-failure-help.ts answers after a login was refused.
 * By then the person has waited up to 40 seconds and been told they were
 * wrong. Most of those refusals were knowable in advance: the provider needs a
 * switch turned on first (GMX, WEB.DE, QQ, NetEase, Naver, Kakao) or refuses
 * the account password outright (Gmail, Yahoo, iCloud, AOL, T-Online). In the
 * 90 days to 2026-12-02 the Gmail card connected 73% of the workspaces that
 * started it, and 132 of its 138 failures were the Google password typed
 * where an app password belongs.
 *
 * So once the card, the address or the mail host names one of these
 * providers, the form shows at most three short lines above the password
 * field: the switch to turn on, which password works, and one link to the
 * exact settings page. Data only: keys and URLs, rendered by the modal in the
 * user's language.
 *
 * Links go to the provider's own pages. Daum and Sohu have no stable
 * official deep link, so they get the steps alone.
 */

export interface StepZeroLine {
  key: string;
  values?: Record<string, string>;
}

export interface StepZeroGuide {
  /** Stable id, for tests and analytics. */
  id: string;
  /** Name substituted into the shared sentences. */
  label: string;
  /** `MAIL_HOST_PRESETS` ids and modal card names that identify this provider. */
  presetIds: readonly string[];
  /** Address domains for providers with no host preset. */
  domains?: readonly string[];
  /**
   * Reached only when autodiscovery named this preset id from the domain's
   * DNS and the address is not on the provider's own domain (see
   * findStepZeroGuide): a custom or ISP domain hosted on Yahoo's platform.
   */
  hostedOn?: string;
  /** Keys under dashboardChrome, in the order to do them. */
  steps: readonly string[];
  /** The provider's own page for the switch or the password, when it has one. */
  url: string | null;
  /** `url` explains the steps; it does not open the setting itself. */
  helpPage?: boolean;
  /** Official help articles keyed by onboarding step. */
  stepHelp?: Readonly<Record<string, string>>;
}

const TWO_STEP = 'connect.step0.twoStep';
const IMAP_ON = 'connect.step0.imap';
const APP_PASSWORD = 'connect.step0.appPassword';
const APP_PASSWORD_IF_TWO_STEP = 'connect.step0.appPasswordIfTwoStep';
// GMX and WEB.DE do not say when a normal password is refused, so this line does not depend on two-factor.
const APP_PASSWORD_IF_REFUSED = 'connect.step0.appPasswordIfRefused';
const AUTH_CODE = 'connect.step0.code';
// An administrator decides whether mail programs may sign in at all.
const ADMIN_ALLOWS = 'connect.step0.adminAllows';
// The mailbox password works until a separate one for mail programs exists.
const CLIENT_PASSWORD_IF_MADE = 'connect.step0.clientPasswordIfMade';

export const NETEASE_COMPANY_CODE = 'connect.step0.neteaseCompanyPassword';

const NAVER_IMAP_HELP = 'https://help.naver.com/service/30029/contents/21344';

export const STEP_ZERO_GUIDES: readonly StepZeroGuide[] = [
  {
    // support.google.com/accounts/answer/185833: app passwords need 2-Step
    // Verification and live at myaccount.google.com/apppasswords.
    id: 'gmail',
    label: 'Google',
    presetIds: ['gmail'],
    steps: [TWO_STEP, APP_PASSWORD],
    url: 'https://myaccount.google.com/apppasswords',
  },
  {
    // help.yahoo.com/kb/SLN15241.
    id: 'yahoo',
    label: 'Yahoo',
    presetIds: ['yahoo'],
    steps: [APP_PASSWORD],
    url: 'https://login.yahoo.com/myaccount/security/app-password',
  },
  {
    // support.apple.com/en-us/102654: app-specific passwords need two-factor
    // authentication; account.apple.com, Sign-In and Security.
    id: 'icloud',
    label: 'Apple',
    presetIds: ['icloud'],
    steps: [TWO_STEP, APP_PASSWORD],
    url: 'https://account.apple.com/account/manage',
  },
  {
    // att.com support KM1240308: mail apps need a 16-character secure mail
    // key, created in the AT&T profile under Settings, Add secure mail key.
    // AT&T mail runs on Yahoo's platform but this is not a Yahoo app password.
    id: 'att',
    label: 'AT&T',
    presetIds: ['att'],
    steps: ['connect.step0.attKey'],
    url: 'https://www.att.com/acctmgmt/myprofile/overview',
  },
  {
    // A domain whose MX is Yahoo's but whose address is not a Yahoo address:
    // a Yahoo Small Business custom domain, or an ISP that moved its mail to
    // Yahoo (frontier.com). The servers are Yahoo's, but where the password
    // is made depends on who sold the mailbox, so the line names no company
    // and links nowhere.
    id: 'yahoo_hosted',
    label: 'Yahoo',
    presetIds: [],
    hostedOn: 'yahoo',
    steps: ['connect.step0.yahooHosted'],
    url: null,
  },
  {
    id: 'aol',
    label: 'AOL',
    presetIds: ['aol'],
    steps: [APP_PASSWORD],
    url: 'https://login.aol.com/myaccount/security/app-password',
  },
  {
    // zoho.com/mail/help/imap-access.html: IMAP Access is off until turned
    // on; with two-factor, SSO or SAML an application-specific password.
    id: 'zoho',
    label: 'Zoho',
    presetIds: ['zoho'],
    steps: [IMAP_ON, APP_PASSWORD_IF_TWO_STEP],
    url: 'https://www.zoho.com/mail/help/imap-access.html',
  },
  {
    // ionos.json: every address has its own password, set under Email in the
    // control panel. 337 rejected logins on IONOS in 90 days, the most of any host.
    id: 'ionos',
    label: 'IONOS',
    presetIds: ['ionos', 'ionos-de', 'ionos-uk', 'ionos-fr', 'ionos-es', 'ionos-it', 'ionos-exchange'],
    steps: ['connect.step0.mailboxPassword'],
    url: 'https://www.ionos.com/help/email/general-topics/ionos-mail-server-details-for-imap-pop3-and-smtp/',
  },
  {
    // hilfe.gmx.net/pop-imap/einschalten.html: POP3 and IMAP access is off by default.
    id: 'gmx',
    label: 'GMX',
    presetIds: ['gmx', 'gmx-com'],
    steps: [IMAP_ON, APP_PASSWORD_IF_REFUSED],
    url: 'https://hilfe.gmx.net/pop-imap/einschalten.html',
  },
  {
    id: 'web_de',
    label: 'WEB.DE',
    presetIds: ['web-de'],
    steps: [IMAP_ON, APP_PASSWORD_IF_REFUSED],
    url: 'https://hilfe.web.de/pop-imap/einschalten.html',
  },
  {
    // Only the "Passwort für E-Mail-Programme" works, never the Telekom login.
    id: 't_online',
    label: 'Telekom',
    presetIds: ['t-online'],
    steps: ['connect.step0.tOnline'],
    url: TELEKOM_MAIL_PASSWORD_HELP,
  },
  {
    // help.mail.qq.com/detail/106/985: turn on the IMAP/SMTP service, then the
    // authorization code.
    id: 'qq',
    label: 'QQ Mail',
    presetIds: ['qq'],
    steps: [IMAP_ON, AUTH_CODE],
    url: 'https://help.mail.qq.com/detail/106/985',
    helpPage: true,
  },
  {
    // NetEase FAQ: Settings, POP3/SMTP/IMAP, turn on IMAP/SMTP, verify by SMS,
    // then a 16-character authorization code shown once. Same for 126 and yeah.net.
    id: 'netease',
    label: 'NetEase Mail',
    presetIds: ['netease-163', 'netease-126', 'netease-yeah'],
    steps: [IMAP_ON, AUTH_CODE],
    url: NETEASE_CODE_HELP,
    helpPage: true,
  },
  {
    // help.vip.163.com: the same code, "in place of your mailbox password",
    // for vip.163.com, vip.126.com and 188.com.
    id: 'netease_vip',
    label: 'NetEase VIP Mail',
    presetIds: ['netease-vip-163', 'netease-vip-126', 'netease-188'],
    steps: [IMAP_ON, AUTH_CODE],
    url: NETEASE_VIP_CODE_HELP,
    helpPage: true,
  },
  {
    // help.sina.com.cn 1566: a 16-character authorization code, and the
    // POP/IMAP/SMTP service ticked on.
    id: 'sina',
    label: 'Sina Mail',
    presetIds: ['sina', 'sina-cn'],
    steps: [IMAP_ON, AUTH_CODE],
    url: SINA_CODE_HELP,
    helpPage: true,
  },
  {
    // help.sina.com.cn 1567: IMAP can be turned on only once the code is on.
    id: 'sina_vip',
    label: 'Sina VIP',
    presetIds: ['sina-vip'],
    steps: [IMAP_ON, AUTH_CODE],
    url: SINA_VIP_CODE_HELP,
    helpPage: true,
  },
  {
    // help.mail.10086.cn 3421 and 3292: IMAP is off by default, and the
    // password is the 139 authorization code.
    id: 'mail_139',
    label: '139 Mail',
    presetIds: ['china-mobile-139'],
    steps: [IMAP_ON, AUTH_CODE],
    url: MAIL_139_CLIENT_HELP,
    helpPage: true,
  },
  {
    // help.189.cn/client/client.html: turn the service on; the account
    // password works until a client password is made, then only that one.
    id: 'mail_189',
    label: '189 Mail',
    presetIds: ['china-telecom-189'],
    steps: [IMAP_ON, CLIENT_PASSWORD_IF_MADE],
    url: 'https://help.189.cn/client/client.html',
    helpPage: true,
  },
  {
    // Sohu has no public help page on this, so the line stays neutral.
    id: 'sohu',
    label: 'Sohu Mail',
    presetIds: ['sohu'],
    steps: [IMAP_ON, CLIENT_PASSWORD_IF_MADE],
    url: null,
  },
  {
    // help.aliyun.com 465546: where the personal mailbox turns IMAP on. No page
    // of theirs says which password it takes, so the line stays neutral.
    id: 'aliyun_personal',
    label: 'Aliyun Mail',
    presetIds: ['aliyun-personal'],
    steps: [IMAP_ON, CLIENT_PASSWORD_IF_MADE],
    url: 'https://help.aliyun.com/zh/document_detail/465546.html',
    helpPage: true,
  },
  {
    // open.work.weixin.qq.com/help2/pc/19886: the mailbox password, or with
    // secure login (安全登录) on, a client password from 设置 > 邮箱绑定.
    id: 'tencent_exmail',
    label: 'Tencent Exmail',
    presetIds: ['tencent-exmail'],
    steps: [IMAP_ON, 'connect.step0.exmailPassword'],
    url: 'https://open.work.weixin.qq.com/help2/pc/19886',
    helpPage: true,
  },
  {
    // help.aliyun.com 444269: mail programs are blocked until the
    // administrator allows them; the login password works unless the client
    // security password (三方客户端安全密码) is on.
    id: 'alibaba_mail',
    label: 'Alibaba Mail',
    presetIds: ['alibaba-mail'],
    steps: [ADMIN_ALLOWS, 'connect.step0.alibabaPassword'],
    url: 'https://help.aliyun.com/zh/document_detail/444269.html',
    helpPage: true,
  },
  {
    // office.163.com, client authorization code (客户端授权码): optional per
    // company, on by default for new ones since February 2026.
    id: 'netease_qiye',
    label: 'NetEase business mail',
    presetIds: ['netease-qiye', 'netease-qiye-north'],
    steps: [NETEASE_COMPANY_CODE],
    url: 'https://office.163.com/helpCenter/mail/d/1892483316119646210.html',
    helpPage: true,
  },
  {
    // feishu.cn/hc 360049068017: the administrator turns on third-party mail
    // clients, then each member generates a password for them.
    id: 'feishu',
    label: 'Feishu Mail',
    presetIds: ['feishu'],
    steps: [ADMIN_ALLOWS, 'connect.step0.feishuPassword'],
    url: FEISHU_CLIENT_HELP,
    helpPage: true,
  },
  {
    // id.yandex.com/security/app-passwords; IMAP access sits under Email clients.
    id: 'yandex',
    label: 'Yandex',
    presetIds: ['yandex'],
    steps: [IMAP_ON, APP_PASSWORD],
    url: 'https://id.yandex.com/security/app-passwords',
  },
  {
    // help.mail.ru/mail/login/mailer: a password for external applications.
    id: 'mail_ru',
    label: 'Mail.ru',
    presetIds: ['mail-ru'],
    steps: [APP_PASSWORD],
    url: 'https://help.mail.ru/mail/login/mailer/',
  },
  {
    // Naver requires 2-step verification and an application password for
    // IMAP/SMTP, and IMAP switched on in Mail settings (POP3/IMAP).
    id: 'naver',
    label: 'Naver',
    presetIds: [],
    domains: ['naver.com'],
    steps: [TWO_STEP, IMAP_ON, APP_PASSWORD],
    url: NAVER_IMAP_HELP,
    helpPage: true,
    stepHelp: {
      twoStep: 'https://help.naver.com/service/5640/contents/19238?lang=ko&osType=PC',
      imap: NAVER_IMAP_HELP,
      appPassword: 'https://help.naver.com/service/5640/contents/8584?lang=ko',
    },
  },
  {
    // cs.daum.net FAQ 24081: IMAP/POP3 on in Daum Mail settings, and a
    // separate app password.
    id: 'daum',
    label: 'Daum',
    presetIds: [],
    domains: ['daum.net', 'hanmail.net'],
    steps: [IMAP_ON, APP_PASSWORD],
    url: null,
  },
  {
    // cs.kakao.com/helps_html/1073209281: 2-step verification and an app
    // password; IMAP is switched on at mail.kakao.com/setting/POP3IMAP.
    id: 'kakao',
    label: 'Kakao',
    presetIds: [],
    domains: ['kakao.com'],
    steps: [TWO_STEP, IMAP_ON, APP_PASSWORD],
    url: 'https://mail.kakao.com/setting/POP3IMAP',
  },
  {
    // o-seznam.cz: IMAP is always on; with two-step verification an app password.
    id: 'seznam',
    label: 'Seznam',
    presetIds: ['seznam'],
    steps: [APP_PASSWORD_IF_TWO_STEP],
    url: 'https://o-seznam.cz/napoveda/ucet/dvoufazove-overeni/postovni-programy/',
  },
  {
    // virginmedia.com help: the app password is made in the My Virgin Media
    // app, not on the web.
    id: 'virgin_media',
    label: 'Virgin Media',
    presetIds: ['virgin-media'],
    steps: ['connect.step0.virginMedia'],
    url: 'https://www.virginmedia.com/help/virgin-media-mail-how-to-use-email-with-mail-clients',
  },
  {
    // whatsnewmail.yahoo.co.jp 2026-02-26: IMAP/POP/SMTP access is allowed on
    // the mail-program settings page; the password is the Yahoo! JAPAN ID one.
    id: 'yahoo_jp',
    label: 'Yahoo! JAPAN',
    presetIds: ['yahoo-jp'],
    steps: [IMAP_ON, 'connect.step0.accountPassword'],
    url: 'https://mail.yahoo.co.jp/?action=options&page=moption-mailer',
  },
  {
    // help.domeneshop.no "Oppsett av e-post": the username is the mailbox
    // name (for example mittnavn1), not the address.
    id: 'domeneshop',
    label: 'Domeneshop',
    presetIds: ['domeneshop'],
    steps: ['connect.step0.domeneshopUsername'],
    url: 'https://help.domeneshop.no/nb/articles/588688-oppsett-av-epost',
  },
];

/**
 * For someone who picked "Company mail (Tencent, Alibaba, NetEase)" and whose
 * address has not told us which one yet: what holds for all of them.
 */
export const CHINA_COMPANY_GUIDE: StepZeroGuide = {
  id: 'china_company',
  label: '',
  presetIds: [],
  steps: ['connect.step0.companyAddress', 'connect.step0.companyPassword'],
  url: null,
};

const CODE_STEPS = [AUTH_CODE];
const APP_STEPS = [APP_PASSWORD, 'connect.step0.virginMedia', 'connect.step0.attKey', 'connect.step0.feishuPassword'];
const EITHER_STEPS = [
  CLIENT_PASSWORD_IF_MADE, NETEASE_COMPANY_CODE,
  'connect.step0.exmailPassword', 'connect.step0.alibabaPassword', 'connect.step0.companyPassword',
];

/**
 * What the guide has the person paste, for the field's label and hint: an
 * authorization code, an app password, either the mailbox password or a
 * separate one, or null for guides that leave it at the password.
 */
export type StepZeroSecret = 'code' | 'app' | 'either' | null;

export function stepZeroSecret(guide: StepZeroGuide | null | undefined): StepZeroSecret {
  const has = (keys: readonly string[]) => Boolean(guide?.steps.some((step) => keys.includes(step)));
  return has(CODE_STEPS) ? 'code' : has(APP_STEPS) ? 'app' : has(EITHER_STEPS) ? 'either' : null;
}

function domainOf(email: string | null | undefined): string {
  const value = String(email ?? '').trim().toLowerCase().replace(/\.$/, '');
  const at = value.lastIndexOf('@');
  return at < 0 ? '' : value.slice(at + 1);
}

/**
 * The guide for an attempt, or null.
 *
 * `card` is the branded card that was clicked and wins outright. For the
 * generic form: the typed mail host or the address (through the host table),
 * then the address domain for providers with no table entry, then the
 * provider autodiscovery named from the domain's DNS (`detectedProvider`),
 * which is how a custom domain on Yahoo gets Yahoo's steps.
 */
export function findStepZeroGuide(input: {
  card?: string | null;
  email?: string | null;
  host?: string | null;
  detectedProvider?: string | null;
}): StepZeroGuide | null {
  const byPreset = (id: string | null | undefined) =>
    id ? STEP_ZERO_GUIDES.find((guide) => guide.presetIds.includes(id)) ?? null : null;
  const card = String(input.card ?? '');
  if (card && card !== 'generic') return byPreset(card);
  if (input.host?.trim().toLowerCase() === 'imap.naver.com') {
    return STEP_ZERO_GUIDES.find((guide) => guide.id === 'naver') ?? null;
  }
  const preset = findMailHostPreset({ email: input.email, host: input.host });
  const fromPreset = byPreset(preset?.id);
  if (fromPreset) return fromPreset;
  const domain = domainOf(input.email);
  const fromDomain = domain ? STEP_ZERO_GUIDES.find((guide) => guide.domains?.includes(domain)) ?? null : null;
  if (fromDomain) return fromDomain;
  // Named only by DNS, on a domain that is not the provider's own: a hosted
  // guide when there is one (the Yahoo platform hosts other companies' mail),
  // otherwise the provider's own.
  const detected = String(input.detectedProvider ?? '');
  if (!detected) return null;
  return STEP_ZERO_GUIDES.find((guide) => guide.hostedOn === detected) ?? byPreset(detected);
}

/** The lines to render, with the provider name filled in, in Chinese for a Chinese reader. */
export function stepZeroLines(guide: StepZeroGuide, locale?: string): StepZeroLine[] {
  return guide.steps.map((key) => ({ key, values: { provider: providerNameIn(locale, guide.label) } }));
}
