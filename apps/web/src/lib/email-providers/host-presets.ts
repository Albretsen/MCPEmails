import { CODE_DOMAINS } from './authorization-code.ts';
// `SmtpSecurity` is the same two-value transport union for both protocols; it
// lives in imap-presets because that module is already safe to import from the
// browser bundle, which validate-imap (net/tls) is not.
import { zohoHostsByName, type SmtpSecurity as MailSecurity } from './imap-presets.ts';

/**
 * Known IMAP/SMTP settings for hosting providers the generic connector meets.
 *
 * This is a different table from IMAP_PRESETS. That one lists the four branded
 * consumer services that get their own card in the connect modal, and its
 * entries are chosen by clicking a logo. This one is a lookup: the user types
 * an address or a host into the generic IMAP form and we recognise where the
 * mailbox actually lives.
 *
 * It exists because of what the failures look like. Generic IMAP succeeds only
 * a quarter of the time, and the recorded attempts are a user guessing: one
 * workspace made twelve consecutive attempts against imap.ionos.com, cycling
 * 993/implicit-TLS and 143/STARTTLS, when IONOS serves both and the password
 * was the problem all along. Every host in the list below was picked from that
 * failure data, not from a directory of mail providers, so each entry retires
 * a real set of failed attempts.
 *
 * The settings are the vendor-documented ones (2026). Where a provider
 * documents two working combinations we record the one that is documented
 * first, because the transport fallback (see email/transport-autodetect.ts)
 * will find the other on its own if the first does not answer.
 */
export interface MailHostPreset {
  /** Stable id, used in diagnostics. Never shown to a user. */
  id: string;
  /** Human-readable provider name, shown in the connect form. */
  label: string;
  /**
   * Email domains served by this provider. Matched exactly, so a customer on
   * their own domain is found through `hostSuffixes` instead.
   */
  domains?: readonly string[];
  /**
   * Suffixes of email domains served by this provider, each starting with a
   * dot (".ocn.ne.jp" matches name@abc.ocn.ne.jp). Japanese ISPs put most
   * customers on a subdomain of their own (taro_s@aa2.so-net.ne.jp,
   * nif-taro@mba.nifty.com) while documenting one mail host for all of them,
   * so `domains` alone never matched the addresses people actually have. Only
   * for a provider whose own help says every such address uses these servers.
   */
  domainSuffixes?: readonly string[];
  /**
   * Mail hostnames this provider serves, matched as an exact host or as a
   * suffix (".mail.ovh.net" matches ex4.mail.ovh.net). This is the half that
   * catches custom-domain customers, who are most of the failures: they know
   * their mail host because their host told them, but not the port.
   */
  hostSuffixes?: readonly string[];
  /**
   * MX hostnames this provider publishes, matched the same way as
   * `hostSuffixes`. Only present where the MX name cannot be reached through
   * `hostSuffixes`, which is most of the table: Migadu answers MX with
   * aspmx1.migadu.com and Zoho with mx.zoho.com, both of which already end in
   * a listed suffix, so they need nothing here.
   *
   * The two that do are the two that matter most for a business mailbox on a
   * custom domain, and they were checked against live DNS rather than
   * documentation:
   *   dig MX stripe.com  -> aspmx.l.google.com, alt1.aspmx.l.google.com
   *   dig MX icloud.com  -> mx01.mail.icloud.com, mx02.mail.icloud.com
   * Neither name shares a label with the provider's IMAP host, so without this
   * field a Google Workspace domain resolves to nothing and the user is left
   * guessing at settings we already know.
   */
  mxSuffixes?: readonly string[];
  /**
   * Set when an MX name that matches this entry does NOT identify it, so MX
   * lookup must skip it. Exactly one entry needs this: OVH serves both Hosted
   * Exchange and shared hosting from mail.ovh.net, the two need different SMTP
   * settings (Exchange does not listen on 465 at all), and the MX name alone
   * cannot tell them apart. Skipping the Exchange entry lets an ambiguous
   * .mail.ovh.net MX fall through to the shared-hosting one, which is the far
   * more common mailbox and whose settings the transport fallback can recover
   * from; filling in Exchange's host for a shared-hosting customer could not
   * be recovered from, because the hostname itself would be wrong.
   */
  mxAmbiguous?: boolean;
  imapHost: string;
  imapPort: number;
  imapSecurity: MailSecurity;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: MailSecurity;
  /**
   * True when the provider's ordinary account password cannot authenticate a
   * mail client, so a rejected login is a missing app password rather than a
   * typo. Only set where the provider actually enforces it; guessing here is
   * how the old one-size-fits-all error message misled people.
   */
  requiresAppPassword?: boolean;
  /** Where the user generates that app password, when one is required. */
  appPasswordHelpUrl?: string;
}

/** Telekom's help article on the separate password for mail programs. */
export const TELEKOM_MAIL_PASSWORD_HELP = 'https://www.telekom.de/hilfe/apps-dienste/e-mail/programm-passwort-verwalten';

/**
 * The Chinese vendors' own pages on the credential a mail program needs. Opened
 * on 2026-12-26; the long NetEase ids are how its help centre addresses a page.
 */
export const NETEASE_CODE_HELP = 'https://help.mail.163.com/faqDetail.do?code=d7a5dc8471cd0c0e8b4b8f4f8e49998b374173cfe9171305fa1ce630d7f67ac286624f309a1a7089';
export const NETEASE_VIP_CODE_HELP = 'https://help.vip.163.com/faqDetail.do?code=d7a5dc8471cd0c0e8b4b8f4f8e49998b374173cfe9171305fa1ce630d7f67ac26322b70fe063261c';
export const SINA_CODE_HELP = 'https://help.sina.com.cn/comquestiondetail/view/1566/';
export const SINA_VIP_CODE_HELP = 'https://help.sina.com.cn/comquestiondetail/view/1567/';
export const MAIL_139_CLIENT_HELP = 'https://help.mail.10086.cn/statichtml/0/Content/3421.html';
export const FEISHU_CLIENT_HELP = 'https://www.feishu.cn/hc/zh-CN/articles/360049068017';

/**
 * What the Chinese services call themselves, by the label used above. A person
 * reading Chinese looks for 网易邮箱, not "NetEase Mail".
 */
const CHINESE_NAMES: Readonly<Record<string, string>> = {
  'QQ Mail': 'QQ邮箱',
  'NetEase Mail': '网易邮箱',
  'NetEase 163': '网易163邮箱',
  'NetEase 126': '网易126邮箱',
  'NetEase yeah.net': '网易yeah.net邮箱',
  'NetEase VIP Mail': '网易VIP邮箱',
  'NetEase VIP 163': '网易VIP邮箱',
  'NetEase VIP 126': '网易VIP邮箱',
  'NetEase 188': '网易188邮箱',
  'NetEase business mail': '网易企业邮箱',
  'Sina Mail': '新浪邮箱',
  'Sina VIP': '新浪VIP邮箱',
  'Sohu Mail': '搜狐邮箱',
  '139 Mail': '139邮箱',
  '189 Mail': '189邮箱',
  'Aliyun Mail': '阿里云邮箱',
  'Alibaba Mail': '阿里邮箱',
  'Tencent Exmail': '腾讯企业邮箱',
  'Feishu Mail': '飞书邮箱',
};

/** A provider's name in the reader's language: its own Chinese name in Chinese, otherwise as given. */
export function providerNameIn(locale: string | null | undefined, label: string): string {
  return locale === 'zh' ? CHINESE_NAMES[label] ?? label : label;
}

export const MAIL_HOST_PRESETS: readonly MailHostPreset[] = [
  // Brinkster KBA-01259-Z6F4B8. Verified STARTTLS and AUTH on 2525.
  {
    id: 'brinkster',
    label: 'Brinkster',
    hostSuffixes: ['mymail.brinkster.com'],
    mxSuffixes: ['.brinkster.com'],
    imapHost: 'mymail.brinkster.com',
    imapPort: 143,
    imapSecurity: 'starttls',
    smtpHost: 'mymail.brinkster.com',
    smtpPort: 2525,
    smtpSecurity: 'starttls',
  },
  // IONOS runs two mail platforms, and the host names are not interchangeable
  // labels for one server. The .com names (imap.ionos.com, mx00.ionos.com)
  // resolve to 74.208.x and present a certificate issued to IONOS Inc. (US);
  // the European names (.de, .co.uk, .fr, .es, .it, and the old 1und1/1and1
  // ones) resolve to 212.227.x and present one issued to IONOS SE. Each
  // country's help page documents its own names: ionos.de lists imap.ionos.de
  // and smtp.ionos.de, ionos.co.uk lists imap.ionos.co.uk, ionos.com lists
  // imap.ionos.com. This used to be one entry that answered imap.ionos.com for
  // every one of them, so a German custom domain (MX mx00.ionos.de) was
  // prefilled with the US host. In production every connected .de address on
  // IONOS uses imap.ionos.de or imap.1und1.de, and none uses imap.ionos.com.
  // `id` stays 'ionos' on the US entry so diagnostics keep their history.
  {
    id: 'ionos-de',
    label: 'IONOS',
    domains: ['ionos.de'],
    hostSuffixes: ['.ionos.de', '.1und1.de'],
    // The pre-rebrand MX name some older German 1&1 domains still publish.
    mxSuffixes: ['.kundenserver.de'],
    imapHost: 'imap.ionos.de',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.ionos.de',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'ionos-uk',
    label: 'IONOS',
    domains: ['ionos.co.uk'],
    hostSuffixes: ['.ionos.co.uk', '.1and1.co.uk'],
    imapHost: 'imap.ionos.co.uk',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.ionos.co.uk',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'ionos-fr',
    label: 'IONOS',
    domains: ['ionos.fr'],
    hostSuffixes: ['.ionos.fr', '.1and1.fr'],
    imapHost: 'imap.ionos.fr',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.ionos.fr',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'ionos-es',
    label: 'IONOS',
    domains: ['ionos.es'],
    hostSuffixes: ['.ionos.es', '.1and1.es'],
    imapHost: 'imap.ionos.es',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.ionos.es',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'ionos-it',
    label: 'IONOS',
    domains: ['ionos.it'],
    hostSuffixes: ['.ionos.it', '.1and1.it'],
    imapHost: 'imap.ionos.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.ionos.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'ionos',
    label: 'IONOS',
    domains: ['ionos.com', '1and1.com'],
    hostSuffixes: ['imap.ionos.com', 'smtp.ionos.com', '.1and1.com'],
    // mx00.ionos.com / mx01.ionos.com: a US custom domain. Not a hostSuffix,
    // because a typed "something.ionos.com" host is not evidence of anything.
    mxSuffixes: ['.ionos.com'],
    imapHost: 'imap.ionos.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.ionos.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // IONOS Microsoft Exchange, a separate product from IONOS mail. Probed on
    // 2026-11-04: Exchange IMAP4 on 993 (TLS) and submission on 587
    // (STARTTLS), certificate issued to IONOS SE. Three production inboxes use
    // these settings. Exchange does not listen for implicit TLS on 465.
    id: 'ionos-exchange',
    label: 'IONOS Exchange',
    hostSuffixes: ['exchange.ionos.eu'],
    imapHost: 'exchange.ionos.eu',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'exchange.ionos.eu',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    id: 'hostinger',
    label: 'Hostinger',
    hostSuffixes: ['.hostinger.com', '.hostinger.co', 'imap.hostinger.com', 'smtp.hostinger.com'],
    imapHost: 'imap.hostinger.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.hostinger.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    /**
     * OVH Hosted Exchange, served from ex<N>.mail.ovh.net. Listed ahead of
     * OVH's shared hosting because the hostname is more specific and because
     * the settings genuinely differ: Exchange does not listen on 465 at all,
     * so the shared-hosting defaults produce a connection that hangs until it
     * times out. That is exactly the ex4.mail.ovh.net failure in the data.
     */
    id: 'ovh-exchange',
    label: 'OVH Hosted Exchange',
    hostSuffixes: ['.mail.ovh.net'],
    mxAmbiguous: true,
    imapHost: 'ex.mail.ovh.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'ex.mail.ovh.net',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    id: 'ovh',
    label: 'OVH',
    hostSuffixes: ['ssl0.ovh.net', '.ovh.net', '.ovh.com'],
    imapHost: 'ssl0.ovh.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'ssl0.ovh.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'dreamhost',
    label: 'DreamHost',
    hostSuffixes: ['imap.dreamhost.com', 'smtp.dreamhost.com', '.dreamhost.com', '.dreamhostps.com'],
    imapHost: 'imap.dreamhost.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.dreamhost.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'titan',
    label: 'Titan Email',
    hostSuffixes: ['.titan.email'],
    imapHost: 'imap.titan.email',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.titan.email',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'privateemail',
    label: 'Namecheap Private Email',
    domains: ['privateemail.com'],
    hostSuffixes: ['.privateemail.com'],
    imapHost: 'mail.privateemail.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.privateemail.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'mailbox-org',
    label: 'mailbox.org',
    domains: ['mailbox.org'],
    hostSuffixes: ['.mailbox.org'],
    imapHost: 'imap.mailbox.org',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.mailbox.org',
    smtpPort: 465,
    smtpSecurity: 'tls',
    // Only required with 2FA. Ordinary passwords can contain spaces.
    appPasswordHelpUrl: 'https://kb.mailbox.org/en/private/security-and-privacy/e-mail-password/',
  },
  {
    id: 'migadu',
    label: 'Migadu',
    hostSuffixes: ['.migadu.com'],
    imapHost: 'imap.migadu.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.migadu.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    /**
     * UOL Host, UOL's business mail on the customer's own domain (Brazil).
     * uhserver.com is UOL's domain (its NS are ns*.host.uol.com.br), not
     * InMotion's, which this entry used to claim. The old host was wrong too:
     * mail.uhserver.com is a CNAME to UOL's webmail load balancer and does not
     * listen on 993, and the secureNN.uhserver.com names do not exist in DNS.
     * The hosts below were probed live on 2026-11-04 (certificate SAN covers
     * both) and are the ones every connected UOL Host inbox in production uses.
     * The address is always a custom domain, so the host is the only key.
     */
    id: 'uhserver',
    label: 'UOL Host',
    hostSuffixes: ['.uhserver.com'],
    imapHost: 'imap.uhserver.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtps.uhserver.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    /**
     * OpenSRS / Tucows hosted mail, resold under many registrars' names. The
     * cluster letter varies (mail.a, mail.b, …) and the customer must keep the
     * one they were given, so the resolved host is only a fallback for a user
     * who has none.
     */
    id: 'hostedemail',
    label: 'OpenSRS Hosted Email',
    hostSuffixes: ['.hostedemail.com'],
    imapHost: 'mail.hostedemail.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.hostedemail.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'zoho',
    label: 'Zoho Mail',
    domains: ['zoho.com', 'zohomail.com', 'zoho.eu', 'zohomail.eu', 'zoho.in', 'zohomail.in', 'zohomail.com.au', 'zohomail.jp', 'zohomailcloud.ca'],
    hostSuffixes: ['.zoho.com', '.zoho.eu', '.zoho.in', '.zoho.com.au', '.zoho.jp', '.zohocloud.ca'],
    imapHost: 'imap.zoho.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.zoho.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://accounts.zoho.com/home#security/device_pass',
  },
  {
    // GMX's German platform (gmx.de, gmx.net, gmx.at, gmx.ch). GMX's own
    // German help (hilfe.gmx.net, IMAP-Serverdaten) documents imap.gmx.net and
    // mail.gmx.net, with 465/SSL as the documented alternative to 587, and the
    // registry and the /connect/gmx page say the same. This entry used to give
    // these addresses the .com hosts, so the lookup tool answered differently
    // for gmx.net and gmx.de.
    id: 'gmx',
    label: 'GMX',
    domains: ['gmx.net', 'gmx.de', 'gmx.at', 'gmx.ch'],
    hostSuffixes: ['.gmx.net', '.gmx.de'],
    imapHost: 'imap.gmx.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.gmx.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // gmx.com, GMX's international platform, documents its own .com hosts.
    // German accounts also log in there (13 connected inboxes do), so a typed
    // imap.gmx.com still counts as GMX.
    id: 'gmx-com',
    label: 'GMX',
    domains: ['gmx.com'],
    hostSuffixes: ['.gmx.com'],
    imapHost: 'imap.gmx.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.gmx.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    id: 'mailcom',
    label: 'mail.com',
    domains: ['mail.com', 'email.com', 'usa.com', 'consultant.com'],
    hostSuffixes: ['imap.mail.com', 'smtp.mail.com'],
    imapHost: 'imap.mail.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.mail.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    id: 'fastmail',
    label: 'Fastmail',
    domains: ['fastmail.com', 'fastmail.fm', 'messagingengine.com'],
    hostSuffixes: ['.fastmail.com', '.messagingengine.com'],
    imapHost: 'imap.fastmail.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.fastmail.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://app.fastmail.com/settings/security/apppw',
  },
  {
    /**
     * Gmail. The only entry here that was not drawn from the failure log,
     * because until now a Google mailbox could not be connected any way but
     * OAuth, so there were no generic-form attempts to record. It is in the
     * table for the same reason every other branded service is: an address or
     * a host is what identifies the mailbox, and someone who types
     * me@gmail.com into the generic form has to get the same "your account
     * password will never work here" answer as someone who clicked the Gmail
     * card. Without the entry they would get the default advice to re-check a
     * password that cannot authenticate.
     *
     * Google Workspace custom domains are found through the host suffixes:
     * their address says nothing, but their mail server is imap.gmail.com.
     */
    id: 'gmail',
    label: 'Gmail',
    domains: ['gmail.com', 'googlemail.com'],
    hostSuffixes: ['.gmail.com', '.googlemail.com'],
    // What a Workspace domain publishes: aspmx.l.google.com and its alt1..alt4
    // siblings, plus the newer single-record smtp.google.com.
    mxSuffixes: ['.l.google.com', 'smtp.google.com', '.googlemail.com'],
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://myaccount.google.com/apppasswords',
  },
  {
    id: 'icloud',
    label: 'iCloud Mail',
    domains: ['icloud.com', 'me.com', 'mac.com'],
    hostSuffixes: ['.mail.me.com'],
    // iCloud+ Custom Email Domain publishes mx01/mx02.mail.icloud.com.
    mxSuffixes: ['.mail.icloud.com'],
    imapHost: 'imap.mail.me.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.mail.me.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://account.apple.com/account/manage',
  },
  {
    // AT&T (att.com support KM1010523, "POP3 and IMAP email settings"):
    // imap.mail.att.net 993 SSL, smtp.mail.att.net 465. Mail clients sign in
    // with a 16-character secure mail key from the AT&T profile, not the
    // account password (KM1240308). The legacy SBC and BellSouth domains are
    // on the same service; every one of them publishes
    // mx-att.mail.am0.yahoodns.net, which is how a custom AT&T domain is
    // found. Listed ahead of Yahoo, whose platform hosts it.
    id: 'att',
    label: 'AT&T Mail',
    domains: [
      'att.net', 'sbcglobal.net', 'bellsouth.net', 'ameritech.net', 'pacbell.net', 'swbell.net', 'flash.net',
      'prodigy.net',
    ],
    hostSuffixes: ['imap.mail.att.net', 'smtp.mail.att.net'],
    mxSuffixes: ['mx-att.mail.am0.yahoodns.net'],
    imapHost: 'imap.mail.att.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.mail.att.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://www.att.com/acctmgmt/myprofile/overview',
  },
  {
    id: 'yahoo',
    label: 'Yahoo Mail',
    // Yahoo's country domains all live on the same platform. yahoo.com.br is
    // the largest .br group in production. Yahoo! JAPAN (yahoo.co.jp) is a
    // different company and platform with no app passwords; see 'yahoo-jp'.
    domains: [
      'yahoo.com', 'yahoo.co.uk', 'yahoo.fr', 'yahoo.de', 'yahoo.com.br', 'yahoo.com.ar', 'yahoo.com.mx',
      'yahoo.es', 'yahoo.it', 'yahoo.ca', 'ymail.com', 'rocketmail.com',
      // Asia and Oceania. Yahoo Taiwan's help page (tw.help.yahoo.com SLN4075)
      // gives the same two hosts; kimo.com is its older address.
      'yahoo.com.tw', 'kimo.com', 'yahoo.com.hk', 'yahoo.com.sg', 'yahoo.com.my', 'yahoo.com.ph', 'yahoo.com.vn',
      'yahoo.co.id', 'yahoo.co.in', 'yahoo.in', 'yahoo.co.th', 'yahoo.com.au', 'yahoo.co.nz',
    ],
    hostSuffixes: ['.mail.yahoo.com'],
    // Yahoo's OWN MX names, listed one by one (dig MX on 2026-12-02):
    // mta5/6/7.am0 for yahoo.com, mx-eu.mail.am0 for yahoo.co.uk and the
    // other EU domains, mx-biz.mail.am0 for Yahoo Small Business custom
    // domains, and (2026-12-27) mx-tw.mail.gm0 for yahoo.com.tw and mx-apac
    // for the rest of Asia. Not a .yahoodns.net suffix: AT&T (mx-att.mail.am0) and
    // Rogers (mx-rogers.mail.am0) are hosted there too but sign in to their
    // own servers with their own credentials. AT&T has its own entry below.
    mxSuffixes: [
      'mta5.am0.yahoodns.net', 'mta6.am0.yahoodns.net', 'mta7.am0.yahoodns.net',
      'mx-eu.mail.am0.yahoodns.net', 'mx-biz.mail.am0.yahoodns.net',
      'mx-tw.mail.gm0.yahoodns.net', 'mx-apac.mail.gm0.yahoodns.net',
    ],
    imapHost: 'imap.mail.yahoo.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.mail.yahoo.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://login.yahoo.com/myaccount/security/app-password',
  },
  {
    id: 'yandex',
    label: 'Yandex Mail',
    domains: ['yandex.com', 'yandex.ru', 'ya.ru'],
    hostSuffixes: ['.yandex.com', '.yandex.ru'],
    imapHost: 'imap.yandex.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.yandex.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://id.yandex.com/security/app-passwords',
  },
  // ── Providers whose fix steps the connect panel names (CONNECT_FIX_PROVIDERS
  // in lib/email/auth-failure-help.ts). Hosts are the registry's verified
  // values (src/lib/connect/providers.mjs); the app-password flags and links
  // agree with the panel, which a test checks. Each is a host people typed
  // into the generic form and then failed on with the account password.
  {
    // AOL runs on Yahoo's platform but issues its own app passwords.
    id: 'aol',
    label: 'AOL Mail',
    domains: ['aol.com', 'aim.com'],
    hostSuffixes: ['imap.aol.com', 'smtp.aol.com'],
    // dig MX aol.com -> mx-aol.mail.gm0.yahoodns.net.
    mxSuffixes: ['mx-aol.mail.gm0.yahoodns.net'],
    imapHost: 'imap.aol.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.aol.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://login.aol.com/myaccount/security/app-password',
  },
  {
    // The website password is refused by mail clients; a "password for
    // external applications" is required (help.mail.ru, mail clients page).
    id: 'mail-ru',
    label: 'Mail.ru',
    domains: ['mail.ru', 'bk.ru', 'list.ru', 'inbox.ru'],
    hostSuffixes: ['imap.mail.ru', 'smtp.mail.ru'],
    imapHost: 'imap.mail.ru',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.mail.ru',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://help.mail.ru/mail/login/mailer/',
  },
  {
    // Tencent issues a 16-character authorization code once IMAP is on.
    id: 'qq',
    label: 'QQ Mail',
    domains: CODE_DOMAINS['qq'],
    hostSuffixes: ['imap.qq.com', 'smtp.qq.com'],
    // Its own MX, and mxdomain.qq.com for people who keep a domain on QQ Mail.
    // mxbiz1/2.qq.com is the company service, tencent-exmail below.
    mxSuffixes: ['mxdomain.qq.com', 'mx1.qq.com', 'mx2.qq.com', 'mx3.qq.com'],
    imapHost: 'imap.qq.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.qq.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://help.mail.qq.com/detail/106/985',
  },
  {
    // The Chinese consumer services below all answered on 993 and 465 with a
    // valid certificate and their own greeting on 2026-12-26 (TLS only, no login).
    // Each domain has its own servers: a 126.com address is refused on
    // imap.163.com. A mail client signs in with an authorization code, never the
    // login password (connect-step-zero.ts has the pages that say so).
    id: 'netease-163',
    label: 'NetEase 163',
    domains: CODE_DOMAINS['netease-163'],
    hostSuffixes: ['imap.163.com', 'smtp.163.com'],
    imapHost: 'imap.163.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.163.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: NETEASE_CODE_HELP,
  },
  {
    id: 'netease-126',
    label: 'NetEase 126',
    domains: CODE_DOMAINS['netease-126'],
    hostSuffixes: ['imap.126.com', 'smtp.126.com'],
    imapHost: 'imap.126.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.126.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: NETEASE_CODE_HELP,
  },
  {
    id: 'netease-yeah',
    label: 'NetEase yeah.net',
    domains: CODE_DOMAINS['netease-yeah'],
    hostSuffixes: ['imap.yeah.net', 'smtp.yeah.net'],
    imapHost: 'imap.yeah.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.yeah.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: NETEASE_CODE_HELP,
  },
  {
    id: 'netease-vip-163',
    label: 'NetEase VIP 163',
    domains: CODE_DOMAINS['netease-vip-163'],
    hostSuffixes: ['imap.vip.163.com', 'smtp.vip.163.com'],
    imapHost: 'imap.vip.163.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.vip.163.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: NETEASE_VIP_CODE_HELP,
  },
  {
    id: 'netease-vip-126',
    label: 'NetEase VIP 126',
    domains: CODE_DOMAINS['netease-vip-126'],
    hostSuffixes: ['imap.vip.126.com', 'smtp.vip.126.com'],
    imapHost: 'imap.vip.126.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.vip.126.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: NETEASE_VIP_CODE_HELP,
  },
  {
    id: 'netease-188',
    label: 'NetEase 188',
    domains: CODE_DOMAINS['netease-188'],
    hostSuffixes: ['imap.188.com', 'smtp.188.com'],
    imapHost: 'imap.188.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.188.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: NETEASE_VIP_CODE_HELP,
  },
  {
    // mail.sina.com.cn/mobile/help/help_s.html lists one pair of servers for
    // each of the three endings.
    id: 'sina',
    label: 'Sina Mail',
    domains: CODE_DOMAINS['sina'],
    hostSuffixes: ['imap.sina.com', 'smtp.sina.com'],
    imapHost: 'imap.sina.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.sina.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: SINA_CODE_HELP,
  },
  {
    id: 'sina-cn',
    label: 'Sina Mail',
    domains: CODE_DOMAINS['sina-cn'],
    hostSuffixes: ['imap.sina.cn', 'smtp.sina.cn'],
    imapHost: 'imap.sina.cn',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.sina.cn',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: SINA_CODE_HELP,
  },
  {
    id: 'sina-vip',
    label: 'Sina VIP',
    domains: CODE_DOMAINS['sina-vip'],
    hostSuffixes: ['imap.vip.sina.com', 'smtp.vip.sina.com'],
    imapHost: 'imap.vip.sina.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.vip.sina.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: SINA_VIP_CODE_HELP,
  },
  {
    // help.mail.10086.cn article 1454 lists the servers, 3421 the authorization
    // code.
    id: 'china-mobile-139',
    label: '139 Mail',
    domains: CODE_DOMAINS['china-mobile-139'],
    hostSuffixes: ['imap.139.com', 'smtp.139.com'],
    imapHost: 'imap.139.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.139.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: MAIL_139_CLIENT_HELP,
  },
  {
    // help.189.cn/client/client.html. The login password still works there until
    // a client password is made, so there is no flag.
    id: 'china-telecom-189',
    label: '189 Mail',
    domains: ['189.cn'],
    hostSuffixes: ['imap.189.cn', 'smtp.189.cn'],
    imapHost: 'imap.189.cn',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.189.cn',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // No public help page lists the servers; both answered as above.
    id: 'sohu',
    label: 'Sohu Mail',
    domains: ['sohu.com'],
    hostSuffixes: ['imap.sohu.com', 'smtp.sohu.com'],
    imapHost: 'imap.sohu.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.sohu.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Alibaba Cloud free personal mail, help.aliyun.com document 465307. Not the
    // company service: that one is alibaba-mail, on qiye.aliyun.com.
    id: 'aliyun-personal',
    label: 'Aliyun Mail',
    domains: ['aliyun.com'],
    hostSuffixes: ['imap.aliyun.com', 'smtp.aliyun.com'],
    imapHost: 'imap.aliyun.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.aliyun.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Only the "Passwort für E-Mail-Programme" authenticates, never the
    // Telekom Login password. The link is Telekom's article on that password;
    // it sits behind a bot check for scripts but opens for people.
    id: 't-online',
    label: 'T-Online',
    domains: ['t-online.de', 'magenta.de'],
    hostSuffixes: ['secureimap.t-online.de', 'securesmtp.t-online.de'],
    imapHost: 'secureimap.t-online.de',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'securesmtp.t-online.de',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: TELEKOM_MAIL_PASSWORD_HELP,
  },
  {
    // Each address issues its own device passwords; the Manager login is refused.
    id: 'infomaniak',
    label: 'Infomaniak',
    domains: ['ik.me'],
    hostSuffixes: ['mail.infomaniak.com'],
    // Customer domains publish mta-gw.infomaniak.ch (infomaniak.com FAQ 2110,
    // "manage MX records"), which shares nothing with the IMAP host, so MX
    // lookup missed every Infomaniak custom domain until this was added.
    mxSuffixes: ['.infomaniak.ch'],
    imapHost: 'mail.infomaniak.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.infomaniak.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://www.infomaniak.com/en/support/faq/1321/add-a-device-create-a-mail-password-from-the-mail-service',
  },
  {
    // Mailplug, Korean business mail on customers' own domains. Its help
    // centre says external mail clients cannot use the account password, only
    // a generated app password (FAQ "앱 비밀번호가 아닌 계정 비밀번호로는 연동할
    // 수 없나요?"). The IMAP server answers an account password with
    // "NO 553 sorry, that password allowed relay (#5.7.5)", which reads like
    // nothing to do with passwords. Domains publish securemx0N.mailplug.com.
    id: 'mailplug',
    label: 'Mailplug',
    hostSuffixes: ['.mailplug.co.kr'],
    mxSuffixes: ['.mailplug.com'],
    imapHost: 'imap.mailplug.co.kr',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.mailplug.co.kr',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://www.mailplug-help.com/26f0551b-47d3-80ca-8ffc-c14e82566cc8',
  },
  {
    // POP/IMAP is off by default; the "mot de passe dédié" is recommended, but
    // the account password is not refused outright, so no flag.
    id: 'orange',
    label: 'Orange',
    domains: ['orange.fr', 'wanadoo.fr'],
    hostSuffixes: ['imap.orange.fr', 'smtp.orange.fr'],
    imapHost: 'imap.orange.fr',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.orange.fr',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // The account password works until two-factor is on; then an app password.
    id: 'seznam',
    label: 'Seznam',
    // seznam.cz, email.cz and post.cz are the three domains Seznam offers
    // (blog.seznam.cz, 2017); imap.email.cz and imap.post.cz answer with the
    // same banner, but Seznam documents only the seznam.cz names.
    domains: ['seznam.cz', 'email.cz', 'post.cz'],
    hostSuffixes: ['imap.seznam.cz', 'smtp.seznam.cz'],
    imapHost: 'imap.seznam.cz',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.seznam.cz',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Same house rule as GMX: POP3/IMAP access starts switched off.
    id: 'web-de',
    label: 'WEB.DE',
    domains: ['web.de'],
    hostSuffixes: ['imap.web.de', 'smtp.web.de'],
    imapHost: 'imap.web.de',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.web.de',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  // ── Brazil (research 2026-11-04). Hosts were probed live (TLS handshake with
  // a verified chain) and, where production has inboxes there, match the
  // settings those inboxes connected with.
  {
    // Locaweb, the largest .br host. Every Locaweb mailbox uses the shared
    // email-ssl.com.br name (certificate *.email-ssl.com.br); the customer's
    // pop.<domain> is a CNAME to mail.ita.locaweb.com.br. The MX names are
    // listed exactly, not as .locaweb.com.br, because Locaweb also runs mail
    // for other brands under that zone (mx1.r7.email.locaweb.com.br) whose
    // users do not sign in at email-ssl.com.br.
    id: 'locaweb',
    label: 'Locaweb',
    hostSuffixes: ['email-ssl.com.br', '.email-ssl.com.br', 'mail.ita.locaweb.com.br'],
    mxSuffixes: ['mx.core.locaweb.com.br', 'mx.a.locaweb.com.br', 'mx.b.locaweb.com.br', 'mx.jk.locaweb.com.br'],
    imapHost: 'email-ssl.com.br',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'email-ssl.com.br',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // KingHost (Locaweb group). Sending is smtpi.kinghost.net: smtp.kinghost.net
    // did not answer on 465 or 587 from outside KingHost's network. Exact
    // hosts only, because the MX customers publish was not verified.
    id: 'kinghost',
    label: 'KingHost',
    hostSuffixes: ['imap.kinghost.net', 'smtpi.kinghost.net'],
    imapHost: 'imap.kinghost.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtpi.kinghost.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // UOL Mail. The registry and the ISPDB agree on 587/STARTTLS for sending.
    // IMAP has to be switched on in webmail (Ativar IMAP) first.
    id: 'uol',
    label: 'UOL Mail',
    domains: ['uol.com.br'],
    hostSuffixes: ['imap.uol.com.br', 'smtps.uol.com.br'],
    imapHost: 'imap.uol.com.br',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtps.uol.com.br',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // BOL, UOL's free service, on the same platform.
    id: 'bol',
    label: 'BOL',
    domains: ['bol.com.br'],
    hostSuffixes: ['imap.bol.com.br', 'smtps.bol.com.br'],
    imapHost: 'imap.bol.com.br',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtps.bol.com.br',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'terra',
    label: 'Terra',
    domains: ['terra.com.br'],
    hostSuffixes: ['imap.terra.com.br', 'smtp.terra.com.br'],
    imapHost: 'imap.terra.com.br',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.terra.com.br',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  // ── Japan (research 2026-11-04). Each host was probed live, and each
  // provider's own help page documents it. None of these is in the ISPDB with
  // IMAP, so without an entry here autodiscover finds nothing for them.
  {
    // Yahoo! JAPAN, not Yahoo: a different company and platform. There are no
    // app passwords; the ordinary Yahoo! JAPAN ID password works once IMAP and
    // SMTP access are switched on (support.yahoo-net.jp H000007321). The MX
    // names (mx*.mail.yahoo.co.jp) sit under the host suffix too.
    id: 'yahoo-jp',
    label: 'Yahoo! JAPAN',
    domains: ['yahoo.co.jp', 'ymail.ne.jp'],
    hostSuffixes: ['.mail.yahoo.co.jp'],
    imapHost: 'imap.mail.yahoo.co.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.mail.yahoo.co.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // docomo mail. The login is the IMAP-only ID and password shown in My
    // docomo, not the address. The servers do not support secure
    // renegotiation, see email/legacy-tls.ts.
    id: 'docomo',
    label: 'docomo mail',
    domains: ['docomo.ne.jp'],
    hostSuffixes: ['imap.spmode.ne.jp', 'imap2.spmode.ne.jp', 'smtp.spmode.ne.jp'],
    imapHost: 'imap.spmode.ne.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.spmode.ne.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // SoftBank Eメール(i). softbank.ne.jp is MMS on a different service.
    id: 'softbank',
    label: 'SoftBank',
    domains: ['i.softbank.jp'],
    hostSuffixes: ['imap.softbank.jp', 'smtp.softbank.jp'],
    imapHost: 'imap.softbank.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.softbank.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // SoftBank S!メール (MMS), the @softbank.ne.jp mailbox. SoftBank documents
    // these hosts in its メールアドレス持ち運び setup guide; probed 2026-11-30.
    id: 'softbank-mms',
    label: 'SoftBank',
    domains: ['softbank.ne.jp'],
    hostSuffixes: ['imap.softbank.ne.jp', 'smtp.softbank.ne.jp'],
    imapHost: 'imap.softbank.ne.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.softbank.ne.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // au mail. The login is the fixed username and the generated password
    // from au's メール設定情報 screen, not the address. au does not publish
    // the hosts on an open page; both answered a TLS probe on 2026-11-30, and
    // 587/STARTTLS answers too (the transport fallback finds it).
    id: 'au',
    label: 'au Mail',
    domains: ['au.com', 'ezweb.ne.jp'],
    hostSuffixes: ['imap.ezweb.ne.jp', 'smtp.ezweb.ne.jp'],
    imapHost: 'imap.ezweb.ne.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.ezweb.ne.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // OCN: the mail password, not the OCN ID password.
    id: 'ocn',
    label: 'OCN',
    domains: ['ocn.ne.jp'],
    // NTT gives the address form as xxxxxxxx@xxxx.ocn.ne.jp.
    domainSuffixes: ['.ocn.ne.jp'],
    hostSuffixes: ['imap.ocn.ne.jp', 'smtp.ocn.ne.jp'],
    imapHost: 'imap.ocn.ne.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.ocn.ne.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // BIGLOBE: one host for both halves; the BIGLOBE password, not the
    // connection password.
    id: 'biglobe',
    label: 'BIGLOBE',
    domains: ['biglobe.ne.jp'],
    domainSuffixes: ['.biglobe.ne.jp'],
    hostSuffixes: ['mail.biglobe.ne.jp'],
    imapHost: 'mail.biglobe.ne.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.biglobe.ne.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // @nifty: mail-app access over IMAP must be set to allowed (許可中) first.
    // The ISPDB's entry is plaintext POP on 110 and out of date.
    id: 'nifty',
    label: '@nifty',
    domains: ['nifty.com'],
    // @nifty's own example is nif-taro@mba.nifty.com.
    domainSuffixes: ['.nifty.com'],
    hostSuffixes: ['imap.nifty.com', 'smtp.nifty.com'],
    imapHost: 'imap.nifty.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.nifty.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // So-net: IMAP is a paid option, and sending is mail.so-net.ne.jp on
    // 587/STARTTLS.
    id: 'so-net',
    label: 'So-net',
    domains: ['so-net.ne.jp'],
    // So-net's own example is taro_s@aa2.so-net.ne.jp.
    domainSuffixes: ['.so-net.ne.jp'],
    hostSuffixes: ['imap.so-net.ne.jp', 'mail.so-net.ne.jp'],
    imapHost: 'imap.so-net.ne.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.so-net.ne.jp',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // plala: IMAP has to be turned on in plala Webmail first.
    id: 'plala',
    label: 'plala',
    domains: ['plala.or.jp'],
    domainSuffixes: ['.plala.or.jp'],
    hostSuffixes: ['imap.plala.or.jp', 'secure.plala.or.jp'],
    imapHost: 'imap.plala.or.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'secure.plala.or.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  // ── Japan, second batch (research 2026-11-30), probed live and documented
  // on each provider's own help pages.
  {
    // eo (Optage): support.eonet.jp setup_imap. The mail password from the
    // 登録証; note the s in both host names.
    id: 'eonet',
    label: 'eo Mail',
    domains: ['eonet.ne.jp'],
    domainSuffixes: ['.eonet.ne.jp'],
    hostSuffixes: ['imaps.eonet.ne.jp', 'smtps.eonet.ne.jp'],
    imapHost: 'imaps.eonet.ne.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtps.eonet.ne.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // J:COM NET: one pair of servers for both address domains
    // (cs.myjcom.jp knowledgeDetail 000477744).
    id: 'jcom',
    label: 'J:COM',
    domains: ['jcom.zaq.ne.jp', 'jcom.home.ne.jp'],
    hostSuffixes: ['imap.jcom.zaq.ne.jp', 'smtpa.jcom.zaq.ne.jp'],
    imapHost: 'imap.jcom.zaq.ne.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtpa.jcom.zaq.ne.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Lolipop: every customer domain uses the same two hosts
    // (lolipop.jp/manual/mail). Customers are on their own domains, so this
    // is found by the host they type.
    id: 'lolipop',
    label: 'Lolipop',
    hostSuffixes: ['imap.lolipop.jp', 'smtp.lolipop.jp'],
    imapHost: 'imap.lolipop.jp',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.lolipop.jp',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  // ── Germany, Austria, Switzerland (research 2026-11-04). Probed live; the
  // production column is how many connected inboxes already use the host.
  {
    // STRATO, the largest DACH host in production (47 inboxes). Custom
    // domains publish an rzone.de MX. imap.strato.com is a name people type;
    // it serves the same certificate and mailboxes.
    id: 'strato',
    label: 'STRATO',
    domains: ['strato.de'],
    hostSuffixes: ['imap.strato.de', 'smtp.strato.de', 'imap.strato.com'],
    mxSuffixes: ['.rzone.de'],
    imapHost: 'imap.strato.de',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.strato.de',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Hetzner (konsoleH). One mail host for every customer; MX names are
    // wwwNNN.your-server.de / mx*.your-server.de.
    id: 'hetzner',
    label: 'Hetzner',
    hostSuffixes: ['mail.your-server.de', '.your-server.de'],
    imapHost: 'mail.your-server.de',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.your-server.de',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // freenet: POP3, IMAP and SMTP must be activated in freenet Mail first.
    // 465 is what the registry and /connect/freenet document; 587 also works.
    id: 'freenet',
    label: 'freenet',
    domains: ['freenet.de'],
    hostSuffixes: ['mx.freenet.de'],
    imapHost: 'mx.freenet.de',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mx.freenet.de',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Vodafone mail, including the Arcor and Kabel Deutschland addresses. The
    // e-mail password is separate from the MeinVodafone login.
    id: 'vodafone',
    label: 'Vodafone',
    domains: ['vodafone.de', 'arcor.de', 'vodafonemail.de', 'kabelmail.de', 'kabelbw.de'],
    hostSuffixes: ['.vodafonemail.de'],
    imapHost: 'imap.vodafonemail.de',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.vodafonemail.de',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // A1 (Austria), including the old aon.at addresses. Sending is 587
    // STARTTLS only: 465 is refused.
    id: 'a1',
    label: 'A1',
    domains: ['a1.net', 'aon.at'],
    hostSuffixes: ['securemail.a1.net'],
    imapHost: 'securemail.a1.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'securemail.a1.net',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // Bluewin (Swisscom). MX mx0N.p.bluenet.ch.
    id: 'bluewin',
    label: 'Bluewin',
    domains: ['bluewin.ch'],
    hostSuffixes: ['imaps.bluewin.ch', 'smtpauths.bluewin.ch'],
    mxSuffixes: ['.p.bluenet.ch'],
    imapHost: 'imaps.bluewin.ch',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtpauths.bluewin.ch',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Hostpoint (Switzerland). Sending is asmtp.mail.hostpoint.ch; the MX
    // mx.mail.hostpoint.ch sits under the same suffix.
    id: 'hostpoint',
    label: 'Hostpoint',
    hostSuffixes: ['.mail.hostpoint.ch'],
    imapHost: 'imap.mail.hostpoint.ch',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'asmtp.mail.hostpoint.ch',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // cyon (Switzerland). MX mx01.cyon.ch.
    id: 'cyon',
    label: 'cyon',
    hostSuffixes: ['mail.cyon.ch', '.cyon.ch'],
    imapHost: 'mail.cyon.ch',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.cyon.ch',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // World4You (Austria). Sending is 587 STARTTLS: 465 is refused, which is
    // likely why this host has more failures than connected inboxes.
    id: 'world4you',
    label: 'World4You',
    hostSuffixes: ['imap.world4you.com', 'smtp.world4you.com'],
    imapHost: 'imap.world4you.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.world4you.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  // ── Italy (research 2026-11-10). Settings from each provider's own help
  // page; every host below completed a TLS handshake with a verified chain
  // and answered CAPABILITY or EHLO, except where the comment says otherwise.
  {
    // Aruba domain mailboxes (nome@tuodominio.ext): guide.aruba.it lists
    // imaps/smtps.aruba.it with SSL and authentication always required. The
    // address is always a custom domain, so the host is the key; Aruba's MX
    // names for hosted domains were not verified, so none are listed.
    id: 'aruba',
    label: 'Aruba',
    hostSuffixes: ['imaps.aruba.it', 'smtps.aruba.it', 'pop3s.aruba.it'],
    imapHost: 'imaps.aruba.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtps.aruba.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Aruba's free @aruba.it mailboxes document the names without the s.
    id: 'aruba-free',
    label: 'Aruba',
    domains: ['aruba.it'],
    hostSuffixes: ['imap.aruba.it', 'smtp.aruba.it', 'pop3.aruba.it'],
    imapHost: 'imap.aruba.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.aruba.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Libero Mail (Italiaonline): aiuto.libero.it names libero.it, iol.it,
    // blu.it and inwind.it as the domains on these hosts. With Password
    // Sicura on, a 16-character app password; the account password is not
    // refused otherwise, so no flag.
    id: 'libero',
    label: 'Libero Mail',
    domains: ['libero.it', 'iol.it', 'blu.it', 'inwind.it'],
    hostSuffixes: ['imapmail.libero.it', 'smtp.libero.it', 'popmail.libero.it'],
    imapHost: 'imapmail.libero.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.libero.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Virgilio Mail, same company, its own names (aiuto.virgilio.it).
    id: 'virgilio',
    label: 'Virgilio Mail',
    domains: ['virgilio.it'],
    hostSuffixes: ['in.virgilio.it', 'out.virgilio.it'],
    imapHost: 'in.virgilio.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'out.virgilio.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // TIM Mail documents 143 and 587 with STARTTLS only (tim.it assistenza,
    // protocolli-posta); 993 and 465 time out. Each domain has its own hosts.
    // Mail apps are allowed on a mailbox tied to an active TIM line, or from
    // TIM's own network; see the tim fix row.
    id: 'tim',
    label: 'TIM Mail',
    domains: ['tim.it'],
    hostSuffixes: ['imap.tim.it', 'smtp.tim.it', 'pop.tim.it'],
    imapHost: 'imap.tim.it',
    imapPort: 143,
    imapSecurity: 'starttls',
    smtpHost: 'smtp.tim.it',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    id: 'tim-alice',
    label: 'TIM Mail',
    domains: ['alice.it'],
    hostSuffixes: ['in.alice.it', 'out.alice.it'],
    imapHost: 'in.alice.it',
    imapPort: 143,
    imapSecurity: 'starttls',
    smtpHost: 'out.alice.it',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // The s in imaps/smtps.tin.it does not mean implicit TLS: TIM lists the
    // same 143/587 STARTTLS ports for tin.it.
    id: 'tim-tin',
    label: 'TIM Mail',
    domains: ['tin.it'],
    hostSuffixes: ['imaps.tin.it', 'smtps.tin.it', 'pops.tin.it'],
    imapHost: 'imaps.tin.it',
    imapPort: 143,
    imapSecurity: 'starttls',
    smtpHost: 'smtps.tin.it',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // Tiscali: IMAP on 993 answers. smtp.tiscali.it:465 is the documented
    // sending host, but from outside Tiscali's network it greets with "554
    // ESMTP server not available from your IP" (and offers only a 1024-bit DH
    // key), so the connect form ends up offering reading only. The settings
    // are still the ones Tiscali documents, which is what the lookup shows.
    id: 'tiscali',
    label: 'Tiscali Mail',
    domains: ['tiscali.it'],
    hostSuffixes: ['imap.tiscali.it', 'smtp.tiscali.it', 'pop.tiscali.it'],
    imapHost: 'imap.tiscali.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.tiscali.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  // ── PEC, Italian certified email. All three providers serve ordinary
  // IMAP/SMTP; the password rule differs, see the pec content and fix rows.
  {
    // Aruba PEC: @pec.it and pec.<domain> mailboxes. The MX for pec.it is
    // mx.pec.aruba.it, under the same suffix, so a custom PEC domain is found
    // through its MX. With verifica in 2 passaggi on, a six-month password for
    // mail programs; the mailbox password works otherwise, so no flag.
    id: 'aruba-pec',
    label: 'Aruba PEC',
    domains: ['pec.it'],
    hostSuffixes: ['.pec.aruba.it'],
    imapHost: 'imaps.pec.aruba.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtps.pec.aruba.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Legalmail (InfoCert): operating manual, mbox and sendm under
    // cert.legalmail.it, which also covers the mx.cert.legalmail.it MX. The
    // login is the User ID and mailbox password, or an optional Application
    // Password; nothing is refused by default, so no flag.
    id: 'legalmail',
    label: 'Legalmail',
    domains: ['legalmail.it'],
    hostSuffixes: ['.cert.legalmail.it'],
    imapHost: 'mbox.cert.legalmail.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'sendm.cert.legalmail.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Poste Italiane Postecert: the webmail password (Account Poste
    // Verificato) never works in a client; a client password is generated in
    // the PEC dashboard and expires every 90 days (poste.it PEC FAQ).
    id: 'postecert',
    label: 'Poste PEC',
    domains: ['postecert.it'],
    hostSuffixes: ['.postecert.it'],
    imapHost: 'mail.postecert.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.postecert.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://www.poste.it/assistenza/faq-posta-elettronica-certificata',
  },
  {
    // PEC postecertifica, Poste's current product, same rule.
    id: 'postecertifica',
    label: 'Poste PEC',
    domains: ['postecertifica.it'],
    hostSuffixes: ['.postecertifica.it'],
    imapHost: 'mail.postecertifica.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.postecertifica.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://www.poste.it/assistenza/faq-posta-elettronica-certificata',
  },
  // ── Czechia and Poland (research 2026-11-10). The Polish portals and
  // Seznam were already in the registry; these entries give the connect form
  // and a typed host the same answer the /connect page prints.
  {
    // Centrum.cz (Economia): freemail.help.economia.cz lists the centrum.cz
    // settings for cbox.cz, mujmail.cz "and other" domains too. SMTP needs the
    // free enlarged mailbox first; with two-factor on, an aplikační heslo.
    id: 'centrum',
    label: 'Centrum.cz',
    domains: ['centrum.cz', 'cbox.cz', 'mujmail.cz'],
    hostSuffixes: ['imap.centrum.cz', 'smtp.centrum.cz', 'pop3.centrum.cz'],
    imapHost: 'imap.centrum.cz',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.centrum.cz',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Atlas.cz: its own IMAP name, Centrum's SMTP.
    id: 'atlas',
    label: 'Atlas.cz',
    domains: ['atlas.cz'],
    hostSuffixes: ['imap.atlas.cz', 'pop3.atlas.cz'],
    imapHost: 'imap.atlas.cz',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.centrum.cz',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'volny',
    label: 'Volný.cz',
    domains: ['volny.cz'],
    hostSuffixes: ['imap.volny.cz', 'smtp.volny.cz', 'pop3.volny.cz'],
    imapHost: 'imap.volny.cz',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.volny.cz',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // WP Poczta: IMAP has to be switched on under Opcje > IMAP/POP; with
    // two-step login, a mail-program password (pomoc.wp.pl).
    id: 'wp',
    label: 'WP Poczta',
    domains: ['wp.pl'],
    hostSuffixes: ['imap.wp.pl', 'smtp.wp.pl', 'pop3.wp.pl'],
    imapHost: 'imap.wp.pl',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.wp.pl',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // o2.pl (same group as WP): one name for both halves (pomoc.o2.pl).
    id: 'o2-pl',
    label: 'o2.pl',
    domains: ['o2.pl'],
    hostSuffixes: ['poczta.o2.pl'],
    imapHost: 'poczta.o2.pl',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'poczta.o2.pl',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Onet Poczta: each protocol has its own switch under Konto Główne; with
    // two-step verification, a hasło do aplikacji (pomoc.poczta.onet.pl).
    id: 'onet',
    label: 'Onet Poczta',
    domains: ['onet.pl', 'op.pl', 'poczta.onet.pl'],
    hostSuffixes: ['.poczta.onet.pl'],
    imapHost: 'imap.poczta.onet.pl',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.poczta.onet.pl',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Interia: one host for both halves; the domain list is the one on
    // pomoc.poczta.interia.pl's parameters page. Mail programs must be
    // enabled (korzystam z programu pocztowego: TAK) and are blocked while
    // two-step login is on.
    id: 'interia',
    label: 'Interia',
    domains: ['interia.pl', 'interia.eu', 'poczta.fm', 'intmail.pl', 'interia.com', 'vip.interia.pl', 'interiowy.pl', 'adresik.net', 'pacz.to', 'pisz.to', 'ogarnij.se'],
    hostSuffixes: ['poczta.interia.pl'],
    imapHost: 'poczta.interia.pl',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'poczta.interia.pl',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Gazeta.pl Poczta (pomoc.gazeta.pl): the IMAP banner is Onet's, the
    // login is a Gazeta.pl account.
    id: 'gazeta-pl',
    label: 'Gazeta.pl Poczta',
    domains: ['gazeta.pl'],
    hostSuffixes: ['imap.gazeta.pl', 'smtp.gazeta.pl'],
    imapHost: 'imap.gazeta.pl',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.gazeta.pl',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  // ── Web hosts our users connect (research 2026-11-11). Settings from each
  // vendor's own help page; every host below completed a TLS handshake with a
  // verified chain and answered CAPABILITY and EHLO.
  {
    // cyber_Folks (Poland): no shared host. Each account lives on an
    // sNN.cyber-folks.pl server named in cyber_Admin under Dane
    // konfiguracyjne, all under one *.cyber-folks.pl certificate. The typed
    // host is the customer's own server and must be kept (settings-lookup
    // lists this id in CLUSTER_PRESETS); s1 is only a generic fallback.
    id: 'cyber-folks',
    label: 'cyber_Folks',
    hostSuffixes: ['.cyber-folks.pl'],
    imapHost: 's1.cyber-folks.pl',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 's1.cyber-folks.pl',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // TransIP email hosting (transip.eu knowledgebase 309). Its cPanel and
    // DirectAdmin packages have their own server names and are not this.
    id: 'transip',
    label: 'TransIP',
    hostSuffixes: ['.transip.email'],
    imapHost: 'imap.transip.email',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.transip.email',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Combell Basic mailboxes (combell.com help): the mailprotect.be platform,
    // with autodiscover SRV records pointing at the same names. Exchange and
    // Microsoft 365 mailboxes at Combell do not use these hosts.
    id: 'combell',
    label: 'Combell',
    hostSuffixes: ['.mailprotect.be'],
    imapHost: 'imap.mailprotect.be',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp-auth.mailprotect.be',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Websupport (Slovakia): the KB names imap/smtp.m1.websupport.sk; WebAdmin
    // shows each mailbox's own names under Prihlasovacie udaje, which sit
    // under the same suffix. GEO ochrana allows SK/CZ/HU/AT logins by default,
    // so a refused password here is usually the country list, not the password.
    id: 'websupport',
    label: 'Websupport',
    hostSuffixes: ['.websupport.sk'],
    imapHost: 'imap.m1.websupport.sk',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.m1.websupport.sk',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Websupport.cz documents imap/smtp.websupport.cz (iOS guide); same
    // Dovecot and ingress as the Slovak platform, own certificate.
    id: 'websupport-cz',
    label: 'Websupport',
    hostSuffixes: ['.websupport.cz'],
    imapHost: 'imap.websupport.cz',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.websupport.cz',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // REG.RU shared hosting (help.reg.ru): mail.hosting.reg.ru both ways on
    // an encrypted connection. The Yandex 360 and Mail.ru products REG.RU
    // resells use those providers' hosts and are matched by them.
    id: 'reg-ru',
    label: 'REG.RU',
    hostSuffixes: ['.hosting.reg.ru'],
    imapHost: 'mail.hosting.reg.ru',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.hosting.reg.ru',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // 20i's StackMail platform (docs.20i.com), also behind every 20i
    // reseller's white-labelled mail. Autodiscover points at the same names.
    id: 'stackmail',
    label: '20i StackMail',
    domains: ['stackmail.com'],
    hostSuffixes: ['.stackmail.com'],
    imapHost: 'imap.stackmail.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.stackmail.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Arsys (Spain) runs mailboxes on serviciodecorreo.es, the names its
    // support centre lists; mail.arsys.es from an old blog post refused 993.
    id: 'arsys',
    label: 'Arsys',
    hostSuffixes: ['.serviciodecorreo.es'],
    imapHost: 'imap.serviciodecorreo.es',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.serviciodecorreo.es',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  // ── Added 2026-12-02 from the autofill-miss and failure data. Each entry was
  // read off the provider's own help page (named in its comment) and its IMAP
  // host answered TLS on the listed port the same day (openssl s_client).
  // Providers whose settings could not be confirmed that way were left out
  // rather than guessed; the PR that added this block lists them.
  {
    // purelymail.com/docs/setup/technical: imap.purelymail.com 993,
    // smtp.purelymail.com 465. Custom domains publish
    // mailserver.purelymail.com (purelymail.com/docs/domainDocs), which the
    // host suffix already covers: there was simply no entry before.
    id: 'purelymail',
    label: 'Purelymail',
    hostSuffixes: ['.purelymail.com'],
    imapHost: 'imap.purelymail.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.purelymail.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // help.domeneshop.no "Oppsett av e-post": imap.domeneshop.no 993;
    // smtp.domeneshop.no on 587 STARTTLS or 465 SSL. 465 is used, as on the
    // /connect/domeneshop page, whose probe confirmed it. Customer
    // domains publish mx.domeneshop.no, covered by the host suffix. The
    // username is the Domeneshop mailbox name (for example mittnavn1), not
    // the address; the guidance above the password field says so.
    id: 'domeneshop',
    label: 'Domeneshop',
    hostSuffixes: ['.domeneshop.no'],
    imapHost: 'imap.domeneshop.no',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.domeneshop.no',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Alibaba Mail (Aliyun enterprise mail, China site): help.aliyun.com
    // document 36576 lists imap.qiye.aliyun.com 993 and smtp.qiye.aliyun.com
    // 465 (no 587). Customer domains publish the legacy mxn/mxw.mxhichina.com
    // or mx1-3.qiye.aliyun.com (help.aliyun.com document 446248). The
    // international sites (sg, hk, de, us) use other hosts and are not assumed.
    id: 'alibaba-mail',
    label: 'Alibaba Mail',
    hostSuffixes: ['.qiye.aliyun.com', '.mxhichina.com'],
    mxSuffixes: ['.mxhichina.com', '.qiye.aliyun.com'],
    imapHost: 'imap.qiye.aliyun.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.qiye.aliyun.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Tencent Exmail (enterprise QQ mail on a custom domain):
    // open.work.weixin.qq.com/help2/pc/19886 lists imap.exmail.qq.com 993 and
    // smtp.exmail.qq.com 465; domains publish mxbiz1/mxbiz2.qq.com
    // (help2/pc/14447). A client-specific password is needed only when
    // "security login" is on, so there is no flag.
    id: 'tencent-exmail',
    label: 'Tencent Exmail',
    hostSuffixes: ['imap.exmail.qq.com', 'smtp.exmail.qq.com'],
    mxSuffixes: ['mxbiz1.qq.com', 'mxbiz2.qq.com'],
    imapHost: 'imap.exmail.qq.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.exmail.qq.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // bt.com help, "What are the settings for outgoing and incoming BT email
    // servers": mail.btinternet.com, 993 SSL (not STARTTLS) and 465 SSL.
    id: 'bt',
    label: 'BT Mail',
    domains: ['btinternet.com', 'btopenworld.com'],
    hostSuffixes: ['mail.btinternet.com'],
    imapHost: 'mail.btinternet.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.btinternet.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // sky.com help, "Getting started with Sky Yahoo Mail": imap.tools.sky.com
    // 993 and smtp.tools.sky.com 465. Sky no longer issues app passwords and
    // the Sky iD password works, so no flag.
    id: 'sky',
    label: 'Sky Mail',
    domains: ['sky.com'],
    hostSuffixes: ['.tools.sky.com'],
    imapHost: 'imap.tools.sky.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.tools.sky.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // help-centre.talktalk.co.uk, "Email settings to access TalkTalk emails":
    // mail.talktalk.net 993, smtp.talktalk.net 587.
    id: 'talktalk',
    label: 'TalkTalk',
    domains: ['talktalk.net'],
    hostSuffixes: ['mail.talktalk.net', 'smtp.talktalk.net'],
    imapHost: 'mail.talktalk.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.talktalk.net',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // virginmedia.com help, "Virgin Media Mail: how to use email with mail
    // clients": imap.virginmedia.com 993, smtp.virginmedia.com 465, and an app
    // password made in the My Virgin Media app (Account details, Virgin Media
    // Mail, Manage). No web page generates one, so the link is that help page.
    id: 'virgin-media',
    label: 'Virgin Media',
    domains: ['virginmedia.com', 'ntlworld.com', 'blueyonder.co.uk', 'virgin.net'],
    hostSuffixes: ['imap.virginmedia.com', 'smtp.virginmedia.com'],
    imapHost: 'imap.virginmedia.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.virginmedia.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://www.virginmedia.com/help/virgin-media-mail-how-to-use-email-with-mail-clients',
  },
  {
    // 123-reg.co.uk help, "Use IMAP settings to add my Professional Email to a
    // client": imap.secureserver.net 993, smtpout.secureserver.net 465.
    // imap.123-reg.co.uk is a CNAME to the same server. Matched only on the
    // 123 Reg names: secureserver.net is GoDaddy's, whose customers would be
    // mislabelled.
    id: '123-reg',
    label: '123 Reg',
    hostSuffixes: ['imap.123-reg.co.uk', 'smtp.123-reg.co.uk'],
    imapHost: 'imap.secureserver.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtpout.secureserver.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // fasthosts.co.uk guides: mail.livemail.co.uk 993, smtp.livemail.co.uk 465.
    id: 'fasthosts',
    label: 'Fasthosts',
    hostSuffixes: ['.livemail.co.uk'],
    imapHost: 'mail.livemail.co.uk',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.livemail.co.uk',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // comunidad.movistar.es knowledge base (updated 2026-05-07): IMAP
    // imap.telefonica.net 993; SMTP smtp.telefonica.net on 25 with TLS, the
    // only port documented. The transport fallback tries 465 and 587 when 25
    // does not answer.
    id: 'movistar',
    label: 'Movistar',
    domains: ['telefonica.net', 'movistar.es'],
    hostSuffixes: ['imap.telefonica.net', 'smtp.telefonica.net', 'imap.movistar.es', 'smtp.movistar.es'],
    imapHost: 'imap.telefonica.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.telefonica.net',
    smtpPort: 25,
    smtpSecurity: 'starttls',
  },
  {
    // assistance.bouyguestelecom.fr "logiciel messagerie emails bbox":
    // imap.bbox.fr 993 (imap4.bbox.fr is an alias they say to drop) and
    // smtp.bbox.fr 465.
    id: 'bouygues',
    label: 'Bouygues Telecom',
    domains: ['bbox.fr'],
    hostSuffixes: ['.bbox.fr'],
    imapHost: 'imap.bbox.fr',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.bbox.fr',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // fastweb.it "Configura Outlook": imap.fastwebnet.it and
    // smtp.fastwebnet.it on 465 with authentication; 993 answers with TLS.
    id: 'fastweb',
    label: 'Fastweb',
    domains: ['fastwebnet.it'],
    hostSuffixes: ['imap.fastwebnet.it', 'smtp.fastwebnet.it'],
    imapHost: 'imap.fastwebnet.it',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.fastwebnet.it',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // proximus.be help centre, mail configuration: imap.proximus.be 993 and
    // relay.proximus.be 587 STARTTLS. skynet.be shares the MX
    // (mx.gtm-tc2.proximus.be), so it is found through the MX rather than
    // listed here on a forum's word.
    id: 'proximus',
    label: 'Proximus',
    domains: ['proximus.be'],
    hostSuffixes: ['.proximus.be'],
    imapHost: 'imap.proximus.be',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'relay.proximus.be',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // support.bell.ca "Manually update Bell Mail program settings":
    // imap.bell.net 993; smtphm.sympatico.ca on 25, or 587 when 25 fails.
    id: 'bell',
    label: 'Bell',
    domains: ['bell.net', 'sympatico.ca'],
    hostSuffixes: ['imap.bell.net', 'smtphm.sympatico.ca'],
    imapHost: 'imap.bell.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtphm.sympatico.ca',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  // Spectrum (spectrum.net support, "mobile email setup", article 110781)
  // serves its legacy domains from three hosts: IMAP 993 and outgoing 587 on
  // one name. Bright House first: its rr.com subdomains are listed one by one
  // and would otherwise fall into the Time Warner suffix below.
  {
    id: 'spectrum-brighthouse',
    label: 'Spectrum',
    domains: [
      'brighthouse.com', 'bak.rr.com', 'bham.rr.com', 'cfl.rr.com', 'emore.rr.com', 'eufala.rr.com',
      'indy.rr.com', 'mi.rr.com', 'panhandle.rr.com', 'tampabay.rr.com',
    ],
    hostSuffixes: ['mail.brighthouse.com'],
    imapHost: 'mail.brighthouse.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.brighthouse.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // Spectrum documents 587 with "SSL on", and mobile.charter.net does speak
    // implicit TLS there, not STARTTLS. The connect routes pair 587 with
    // STARTTLS, so the entry uses 465, where the same server answers implicit
    // TLS with a certificate valid for this name (checked 2026-12-02).
    id: 'spectrum-charter',
    label: 'Spectrum',
    domains: ['charter.net', 'spectrum.net', 'bresnan.net'],
    hostSuffixes: ['mobile.charter.net'],
    imapHost: 'mobile.charter.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mobile.charter.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    id: 'spectrum-twc',
    label: 'Spectrum',
    domains: ['twc.com', 'rr.com'],
    domainSuffixes: ['.rr.com'],
    hostSuffixes: ['mail.twc.com'],
    imapHost: 'mail.twc.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.twc.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // kpn.com "Instellen e-mail laptop/pc": imap.xs4all.nl 993 and
    // smtp.xs4all.nl 587 STARTTLS. KPN Mail en Cloud mailboxes (moved, or new
    // since 2026-10-26) use other servers and a separate IMAP password.
    id: 'xs4all',
    label: 'XS4ALL',
    domains: ['xs4all.nl'],
    hostSuffixes: ['imap.xs4all.nl', 'smtp.xs4all.nl'],
    imapHost: 'imap.xs4all.nl',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.xs4all.nl',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // kb.porkbun.com article 146: imap.porkbun.com 993, smtp.porkbun.com 587
    // STARTTLS (465 also). The password is the one set for the address, not
    // the Porkbun account login. Exact hosts only: Porkbun's MX
    // (fwd1/fwd2.porkbun.com) also serves plain email forwarding, where the
    // mailbox lives somewhere else, so it is no evidence of a Porkbun mailbox.
    id: 'porkbun',
    label: 'Porkbun',
    hostSuffixes: ['imap.porkbun.com', 'smtp.porkbun.com'],
    imapHost: 'imap.porkbun.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.porkbun.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // help.wedos.cz (WEDOS support answer): wes1-imap2.wedos.net 993 and
    // wes1-smtp2.wedos.net 465. Webhosting domains publish wes1-mx1/mx2.wedos.net.
    id: 'wedos',
    label: 'WEDOS',
    hostSuffixes: ['.wedos.net'],
    imapHost: 'wes1-imap2.wedos.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'wes1-smtp2.wedos.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // simply.com FAQ 849 and 355: mail.simply.com 993, smtp.simply.com 587
    // STARTTLS. Domains publish mx.simply.com.
    id: 'simply',
    label: 'Simply.com',
    hostSuffixes: ['.simply.com'],
    imapHost: 'mail.simply.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.simply.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // df.eu blog "sslin.df.eu / sslout.df.eu" and the df.eu FAQ: 993 and 465.
    // Domains publish mxlb.ispgateway.de (or mxlbpu without spam checks).
    id: 'domainfactory',
    label: 'domainfactory',
    hostSuffixes: ['sslin.df.eu', 'sslout.df.eu'],
    mxSuffixes: ['.ispgateway.de'],
    imapHost: 'sslin.df.eu',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'sslout.df.eu',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // helpdesk.hostnet.nl "E-mailinstellingen": imap.hostnet.nl 993,
    // smtp.hostnet.nl 587 STARTTLS. Domains publish mailfilter.hostnet.nl.
    id: 'hostnet',
    label: 'Hostnet',
    hostSuffixes: ['.hostnet.nl'],
    imapHost: 'imap.hostnet.nl',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.hostnet.nl',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // help.antagonist.nl "Wat zijn mijn inloggegevens": mail.antagonist.nl on
    // 993 and 465, both implicit TLS ("no STARTTLS").
    id: 'antagonist',
    label: 'Antagonist',
    hostSuffixes: ['mail.antagonist.nl'],
    imapHost: 'mail.antagonist.nl',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'mail.antagonist.nl',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // register.it "Parametri email": pop.securemail.pro 993 and
    // authsmtp.securemail.pro 465. imap.register.it resolves but serves a
    // certificate for another name, so it is not used. Domains publish
    // mail.register.it.
    id: 'register-it',
    label: 'Register.it',
    hostSuffixes: ['.securemail.pro'],
    mxSuffixes: ['mail.register.it'],
    imapHost: 'pop.securemail.pro',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'authsmtp.securemail.pro',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // wiki.ukr.net/ManageIMAPAccess: imap.ukr.net 993, smtp.ukr.net 465. Since
    // 2020-02-18 the main password is refused; a separate IMAP password is
    // created under Security settings, "Manage IMAP access".
    id: 'ukr-net',
    label: 'ukr.net',
    domains: ['ukr.net'],
    hostSuffixes: ['imap.ukr.net', 'smtp.ukr.net'],
    imapHost: 'imap.ukr.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.ukr.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://wiki.ukr.net/ManageIMAPAccess',
  },
  {
    // lib.webmail.hinet.net statement F-soft-1 and the 2025 SMTP update: the
    // IMAP host is the address's own domain, SMTP is msr.hinet.net 465. Only
    // msa.hinet.net is listed; the msNN.hinet.net hosts were not checked.
    id: 'hinet',
    label: 'HiNet',
    domains: ['msa.hinet.net'],
    hostSuffixes: ['msa.hinet.net', 'msr.hinet.net'],
    imapHost: 'msa.hinet.net',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'msr.hinet.net',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // help.worksmobile.com "POP3/IMAP/SMTP": imap.worksmobile.com 993 and
    // smtp.worksmobile.com 465 or 587. Since 2023-02-16 only a third-party app
    // password works. Domains publish jp1-aspmx1.worksmobile.com, and often
    // still have an old web host answering on their own mail. name.
    id: 'line-works',
    label: 'LINE WORKS',
    hostSuffixes: ['.worksmobile.com'],
    imapHost: 'imap.worksmobile.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.worksmobile.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: 'https://help.worksmobile.com/en/use-guides/settings/security/3rd-party-app-password/',
  },
  {
    // NetEase business mail runs on two sites. office.163.com (client setup
    // guides) lists imaphz/smtphz.qiye.163.com for East China, and its DNS page
    // lists hzmx01/02 as the MX of that site.
    id: 'netease-qiye',
    label: 'NetEase business mail',
    hostSuffixes: ['imaphz.qiye.163.com', 'smtphz.qiye.163.com'],
    mxSuffixes: ['hzmx01.mxmail.netease.com', 'hzmx02.mxmail.netease.com'],
    imapHost: 'imaphz.qiye.163.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtphz.qiye.163.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // The North China site: every other MX name live company domains publish
    // (checked 2026-12-26). The certificate is *.qiye.163.com, not the free
    // service on imap.163.com.
    id: 'netease-qiye-north',
    label: 'NetEase business mail',
    hostSuffixes: ['imap.qiye.163.com', 'smtp.qiye.163.com'],
    mxSuffixes: ['.qiye.163.com', 'qiye163mx01.mxmail.netease.com', 'qiye163mx02.mxmail.netease.com'],
    imapHost: 'imap.qiye.163.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.qiye.163.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
  {
    // Feishu Mail (Lark in China) on a company domain. feishu.cn publishes these
    // MX names; the servers answered on 2026-12-26. Lark outside China uses other
    // hosts and is not assumed.
    id: 'feishu',
    label: 'Feishu Mail',
    hostSuffixes: ['imap.feishu.cn', 'smtp.feishu.cn'],
    mxSuffixes: ['mx1.feishu.cn', 'mx2.feishu.cn', 'mx3.feishu.cn'],
    imapHost: 'imap.feishu.cn',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.feishu.cn',
    smtpPort: 465,
    smtpSecurity: 'tls',
    requiresAppPassword: true,
    appPasswordHelpUrl: FEISHU_CLIENT_HELP,
  },
  {
    // support.rebel.com Outlook guides: imap.rebel.com 993 and smtp.rebel.com
    // 587 STARTTLS. The MX is a mail platform several brands share, so only
    // Rebel's own part of it is listed (likewise for the entry below).
    id: 'rebel',
    label: 'Rebel',
    hostSuffixes: ['.rebel.com'],
    mxSuffixes: ['.rebel.xion.oxcs.net'],
    imapHost: 'imap.rebel.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.rebel.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  {
    // Its own help names no host. These two are what working logins use, and
    // both answered with a valid certificate on 2026-12-26.
    id: 'network-solutions',
    label: 'Network Solutions',
    hostSuffixes: ['netsol-imap-oxcs.hostingplatform.com', 'netsol-smtp-oxcs.hostingplatform.com'],
    mxSuffixes: ['.netsol.xion.oxcs.net'],
    imapHost: 'netsol-imap-oxcs.hostingplatform.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'netsol-smtp-oxcs.hostingplatform.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
];

/**
 * Hosting providers that give every account its OWN mail server and publish
 * that same server as the domain's MX. No fixed host can be prefilled for
 * them, but the MX name is the answer: an ALL-INKL domain whose MX is
 * w0123456.kasserver.com reads its mail from w0123456.kasserver.com.
 *
 * Only providers whose own help says both halves (the per-account host, and
 * that it is the default MX) are listed. Checked 2026-12-02:
 *   ALL-INKL: all-inkl.com Outlook guide (host <KAS login>.kasserver.com,
 *   993 SSL, 465 SSL) and its MX-change guide (the default MX is the same
 *   name). allinkl.kasserver.com answered 993 and 465 with *.kasserver.com.
 */
export interface MxAccountHost {
  id: string;
  label: string;
  /** The per-account MX name, which is also the IMAP and SMTP host. */
  pattern: RegExp;
  imapPort: number;
  imapSecurity: MailSecurity;
  smtpPort: number;
  smtpSecurity: MailSecurity;
}

export const MX_ACCOUNT_HOSTS: readonly MxAccountHost[] = [
  {
    id: 'all-inkl',
    label: 'ALL-INKL',
    pattern: /^w[0-9a-f]{5,8}\.kasserver\.com$/,
    imapPort: 993,
    imapSecurity: 'tls',
    smtpPort: 465,
    smtpSecurity: 'tls',
  },
];

/** The per-account host an MX name names, or null. */
export function findMxAccountHost(exchange: string): MxAccountHost | null {
  const host = normalizeHostname(String(exchange ?? ''));
  if (!host) return null;
  return MX_ACCOUNT_HOSTS.find((entry) => entry.pattern.test(host)) ?? null;
}

/** Lower-cased, trimmed, and with a trailing dot (a valid FQDN) removed. */
function normalizeHostname(value: string): string {
  return value.trim().toLowerCase().replace(/\.$/, '');
}

/** The domain part of an address, or '' when the input is not one. */
export function emailDomain(email: string): string {
  const at = String(email ?? '').lastIndexOf('@');
  return at < 0 ? '' : normalizeHostname(email.slice(at + 1));
}

function matchesHost(preset: MailHostPreset, host: string): boolean {
  if (!host || !preset.hostSuffixes) return false;
  return preset.hostSuffixes.some((suffix) =>
    suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix
  );
}

function matchesDomain(preset: MailHostPreset, domain: string): boolean {
  if (!domain) return false;
  if (preset.domains?.includes(domain)) return true;
  return Boolean(preset.domainSuffixes?.some((suffix) => suffix.startsWith('.') && domain.endsWith(suffix)));
}

/**
 * Find the provider serving a mailbox, from the address the user typed and/or
 * the mail host they typed.
 *
 * The host wins when both are present and both match, because a custom domain
 * says nothing about where its mail lives while a hostname is the mail server
 * itself. Entries are scanned in table order, so a more specific host suffix
 * must be listed ahead of the general one it sits inside (OVH's Hosted
 * Exchange ahead of OVH).
 */
export function findMailHostPreset(input: { email?: string | null; host?: string | null }): MailHostPreset | null {
  const host = normalizeHostname(String(input.host ?? ''));
  const domain = emailDomain(String(input.email ?? ''));

  const byHost = MAIL_HOST_PRESETS.find((preset) => matchesHost(preset, host));
  if (byHost) return byHost;

  // An address on the provider's own domain, e.g. someone@gmx.net.
  const byDomain = MAIL_HOST_PRESETS.find((preset) => matchesDomain(preset, domain));
  if (byDomain) return byDomain;

  // Last resort: a custom domain whose *mail* is delegated to a provider we
  // know, which we can only see if the domain itself sits under the provider's
  // (e.g. a subdomain of migadu.com). Deliberately not a heuristic on the
  // second-level label: guessing a host from a domain name is how a user ends
  // up authenticating against a stranger's server.
  return MAIL_HOST_PRESETS.find((preset) => matchesHost(preset, domain)) ?? null;
}

/**
 * Find the provider from an MX hostname the domain publishes.
 *
 * Separate from findMailHostPreset because an MX name is a different kind of
 * evidence from a mail host. It is authoritative about who RECEIVES the
 * domain's mail, which for every provider in this table is the same company
 * that serves its IMAP, but the name itself is usually not one a user would
 * ever type: nobody connects to aspmx.l.google.com. So `mxSuffixes` is checked
 * first (it exists precisely for names that share nothing with the IMAP host),
 * and only then does it fall back to the ordinary host match, which the
 * majority of the table already satisfies (aspmx1.migadu.com ends in
 * ".migadu.com", mx.zoho.com in ".zoho.com", in1-smtp.messagingengine.com in
 * ".messagingengine.com").
 *
 * Entries flagged `mxAmbiguous` are excluded: see the field's own comment for
 * the one case, which is OVH.
 */
export function findMailHostPresetByMx(exchange: string): MailHostPreset | null {
  const host = normalizeHostname(String(exchange ?? ''));
  if (!host) return null;
  const byMx = MAIL_HOST_PRESETS.find(
    (preset) =>
      preset.mxSuffixes?.some((suffix) =>
        suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix
      ) === true
  );
  if (byMx) return byMx;
  return MAIL_HOST_PRESETS.find((preset) => !preset.mxAmbiguous && matchesHost(preset, host)) ?? null;
}

/**
 * The connect-form values implied by a recognised provider: both hosts, both
 * ports and both security modes, ready to prefill.
 */
export interface MailHostPrefill {
  provider: string;
  label: string;
  imapHost: string;
  imapPort: number;
  imapSecurity: MailSecurity;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: MailSecurity;
  requiresAppPassword: boolean;
  appPasswordHelpUrl: string | null;
}

/**
 * The same shape, from a preset that was found by some other route. `foundBy` is
 * the address domain or mail record that led to it: Zoho has one row here and a
 * set of servers per data centre, and that name says which.
 */
export function prefillFromPreset(preset: MailHostPreset, foundBy = ''): MailHostPrefill {
  const { imapHost, smtpHost } = (preset.id === 'zoho' && zohoHostsByName(foundBy)) || preset;
  return {
    provider: preset.id,
    label: preset.label,
    imapHost,
    imapPort: preset.imapPort,
    imapSecurity: preset.imapSecurity,
    smtpHost,
    smtpPort: preset.smtpPort,
    smtpSecurity: preset.smtpSecurity,
    requiresAppPassword: preset.requiresAppPassword === true,
    appPasswordHelpUrl: preset.appPasswordHelpUrl ?? null,
  };
}

/**
 * The table lookup keyed by the address domain alone.
 *
 * The autodiscovery route never receives the local part of an address (there
 * is nothing it could do with one), so it needs a way in that does not require
 * inventing a fake mailbox name to satisfy `prefillFromEmail`.
 */
export function prefillFromDomain(domain: string): MailHostPrefill | null {
  const name = normalizeHostname(String(domain ?? ''));
  const preset = findMailHostPreset({ email: `x@${name}` });
  return preset ? prefillFromPreset(preset, name) : null;
}

/** The error code the Yahoo card answers with for a Yahoo! JAPAN address. */
export const YAHOO_JAPAN_USE_GENERIC = 'yahoo_japan_use_generic';

/**
 * True for an address on Yahoo! JAPAN (@yahoo.co.jp, @ymail.ne.jp).
 *
 * The Yahoo card connects to imap.mail.yahoo.com with a Yahoo app password.
 * Yahoo! JAPAN is a separate company on separate servers and has no app
 * passwords, so that card can never connect one of its addresses: it would
 * send a Yahoo! JAPAN password to Yahoo's US servers. The route refuses the
 * attempt and the modal points at the generic form, where the 'yahoo-jp'
 * preset fills in the right servers.
 */
export function isYahooJapanAddress(email: string | null | undefined): boolean {
  const domain = emailDomain(String(email ?? ''));
  return MAIL_HOST_PRESETS.find((preset) => preset.id === 'yahoo-jp')?.domains?.includes(domain) === true;
}

export function prefillFromEmail(email: string): MailHostPrefill | null {
  return prefillFromDomain(emailDomain(email));
}
