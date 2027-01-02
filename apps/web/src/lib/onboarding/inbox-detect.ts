/**
 * Email-first inbox detection for the /onboarding inbox step (plan A3).
 *
 * One address in, one answer out: which panel to show (`kind`), what to call
 * the provider, and the server settings when we know them. Two halves:
 *
 *   detectFromAddress(email)    browser, instant, no network. The static
 *                               table (host-presets.ts) plus the consumer
 *                               Microsoft and Proton domains. Null means "ask
 *                               the server", never "unknown".
 *   detectInboxDomain(domain)   server, in inbox-detect-server.ts (GET
 *                               /api/onboarding/detect). The same table, then
 *                               the domain's MX (Microsoft 365, Google
 *                               Workspace), then autodiscover.ts (SRV, MX,
 *                               ISPDB, ISPDB on the MX base domain, and last
 *                               the domain's own mail servers).
 *
 * This file is client-safe; the server half is split out because
 * autodiscover.ts reaches node:dns through host-guard.ts.
 */
import {
  emailDomain,
  findMailHostPreset,
  MAIL_HOST_PRESETS,
  prefillFromPreset,
  type MailHostPrefill,
} from '../email-providers/host-presets.ts';
import { CODE_DOMAINS } from '../email-providers/authorization-code.ts';
import { normalizeAppPassword } from '../email-providers/imap-presets.ts';
import type { AutodiscoverSource } from '../email-providers/autodiscover.ts';
import { mxHintFromRecords } from '../email-providers/mx-hints.ts';
import { isMicrosoftConsumerDomain } from '../email-providers/microsoft-accounts.ts';
import { CHINA_COMPANY_GUIDE, findStepZeroGuide, NETEASE_COMPANY_CODE, stepZeroSecret, type StepZeroGuide, type StepZeroSecret } from '../email/connect-step-zero.ts';

/**
 * The provider panels the inbox step knows. `imap` = any other mailbox.
 * `microsoft365_china` = the 21Vianet edition, which cannot be connected.
 */
export const INBOX_KINDS = [
  'gmail', 'google_workspace', 'icloud', 'yahoo', 'aol', 'gmx', 'web_de',
  'outlook', 'microsoft365', 'microsoft365_china', 'fastmail', 'zoho', 'yandex', 'proton', 'imap',
] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

export type InboxDetectSource = AutodiscoverSource | 'none';

export interface InboxDetection {
  kind: InboxKind;
  /** Provider name to show ("Strato", "Google Workspace"), or null. */
  label: string | null;
  source: InboxDetectSource;
  /** IMAP/SMTP settings when known (null for Microsoft, Proton, or nothing found). */
  settings: MailHostPrefill | null;
  /** True when the address is on the customer's own domain, not the provider's. */
  customDomain: boolean;
}

/** Preset ids (host-presets.ts) that have a panel of their own. */
const KIND_BY_PRESET: Record<string, InboxKind> = {
  gmail: 'gmail',
  icloud: 'icloud',
  yahoo: 'yahoo',
  aol: 'aol',
  gmx: 'gmx',
  'gmx-com': 'gmx',
  'web-de': 'web_de',
  fastmail: 'fastmail',
  zoho: 'zoho',
  yandex: 'yandex',
};

const PROTON_DOMAINS = new Set(['proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me']);

/** Country variants the table does not list one by one (yahoo.es, gmx.fr, ...). */
function familyKind(domain: string): InboxKind | null {
  if (/^(yahoo|ymail)\.[a-z]{2,3}(\.[a-z]{2})?$/.test(domain)) return 'yahoo';
  if (/^gmx\.[a-z]{2,3}(\.[a-z]{2})?$/.test(domain)) return 'gmx';
  return null;
}

/** The family's table entry, so a country variant still gets settings. */
function familyPreset(kind: InboxKind): MailHostPrefill | null {
  const sample = kind === 'yahoo' ? 'x@yahoo.com' : kind === 'gmx' ? 'x@gmx.net' : null;
  const preset = sample ? findMailHostPreset({ email: sample }) : null;
  return preset ? prefillFromPreset(preset) : null;
}

/** Table answer for a domain, or null. Shared by both halves. */
export function detectFromTable(domain: string): InboxDetection | null {
  if (!domain) return null;
  if (isMicrosoftConsumerDomain(domain)) {
    return { kind: 'outlook', label: 'Outlook', source: 'table', settings: null, customDomain: false };
  }
  if (PROTON_DOMAINS.has(domain)) {
    return { kind: 'proton', label: 'Proton Mail', source: 'table', settings: null, customDomain: false };
  }
  const preset = findMailHostPreset({ email: `x@${domain}` });
  if (preset) {
    const settings = prefillFromPreset(preset, domain);
    // A domain that matched by host suffix rather than by the provider's own
    // domain list (a subdomain of migadu.com, say) is still a known host.
    const own = Boolean(preset.domains?.includes(domain));
    const kind = KIND_BY_PRESET[preset.id] ?? 'imap';
    return { kind, label: preset.label, source: 'table', settings, customDomain: !own };
  }
  const family = familyKind(domain);
  if (family) {
    const settings = familyPreset(family);
    return { kind: family, label: settings?.label ?? null, source: 'table', settings, customDomain: false };
  }
  return null;
}

/**
 * Instant, in the browser. Null when the address is not complete yet or the
 * table does not know its domain (then call the detect endpoint).
 */
export function detectFromAddress(email: string | null | undefined): InboxDetection | null {
  const value = String(email ?? '').trim();
  if (!isCompleteAddress(value)) return null;
  return detectFromTable(emailDomain(value));
}

/**
 * "a@b.co": something before the @, and a dotted domain that is not still being
 * typed. Letters outside a-z count too (bjørnsen.no), and what DNS calls them.
 */
export function isCompleteAddress(value: string | null | undefined): boolean {
  const v = String(value ?? '').trim();
  const at = v.lastIndexOf('@');
  if (at < 1) return false;
  const domain = v.slice(at + 1).toLowerCase();
  return /^[\p{L}\p{M}\p{N}-]+(\.[\p{L}\p{M}\p{N}-]+)*\.(\p{L}[\p{L}\p{M}]+|xn--[a-z0-9-]+)$/u.test(domain) && !/\s/.test(v);
}

/**
 * The ?provider= slug from a /connect/<slug> page, as a panel to start on
 * before an address is typed. Only the panels whose steps do not depend on the
 * address; everything else waits for detection.
 */
export function kindFromProviderSlug(slug: string | null | undefined): InboxKind | null {
  switch (String(slug ?? '').toLowerCase()) {
    case 'gmail': return 'gmail';
    case 'google-workspace': return 'google_workspace';
    case 'icloud': return 'icloud';
    case 'yahoo': return 'yahoo';
    case 'aol': return 'aol';
    case 'gmx': return 'gmx';
    case 'web-de': case 'webde': return 'web_de';
    case 'outlook': case 'hotmail': return 'outlook';
    case 'office365': case 'microsoft-365': return 'microsoft365';
    case 'fastmail': return 'fastmail';
    case 'zoho': return 'zoho';
    case 'yandex': return 'yandex';
    case 'proton': return 'proton';
    default: return null;
  }
}

/**
 * The Chinese choices in the provider list. Not kinds: each opens the IMAP
 * panel, with that provider's servers and steps.
 */
export const CHINA_CHOICES = ['qq', 'netease', 'company'] as const;
export type ChinaChoice = (typeof CHINA_CHOICES)[number];

/** An IMAP panel to start on before an address says which mailbox it is. */
export interface ImapStart {
  /** The choice it stands for in the list, or null for a page without one. */
  choice: ChinaChoice | null;
  /** The table row (host-presets.ts) to fill in, or null for company mail. */
  preset: string | null;
}

const IMAP_START_BY_SLUG: Readonly<Record<string, ImapStart>> = {
  qq: { choice: 'qq', preset: 'qq' },
  'netease-163': { choice: 'netease', preset: 'netease-163' },
  'netease-126': { choice: 'netease', preset: 'netease-126' },
  sina: { choice: null, preset: 'sina' },
  aliyun: { choice: null, preset: 'aliyun-personal' },
  'tencent-exmail': { choice: 'company', preset: 'tencent-exmail' },
};

/** The same slugs as kindFromProviderSlug, for the Chinese pages under /connect. */
export function imapStartFromSlug(slug: string | null | undefined): ImapStart | null {
  return IMAP_START_BY_SLUG[String(slug ?? '').toLowerCase()] ?? null;
}

export function imapStartForChoice(choice: ChinaChoice): ImapStart {
  return { choice, preset: choice === 'qq' ? 'qq' : choice === 'netease' ? 'netease-163' : null };
}

/** These also run other people's domains, so an unknown domain can still be theirs. */
const HOSTS_CUSTOM_DOMAINS = new Set(['qq', 'tencent-exmail']);

/**
 * The detection for an ImapStart. What the address itself says wins: 126.com
 * has other servers than 163.com, and a company domain never gets the servers
 * of a free service.
 */
export function detectionForStart(start: ImapStart, email: string, detected: InboxDetection | null): InboxDetection {
  const typed = isCompleteAddress(email);
  const own = typed ? detectFromTable(emailDomain(email)) : null;
  if (own?.kind === 'imap' && own.settings) return own;
  const preset = start.preset ? MAIL_HOST_PRESETS.find((row) => row.id === start.preset) : null;
  if (preset && !detected?.settings && (!typed || HOSTS_CUSTOM_DOMAINS.has(preset.id))) {
    return { kind: 'imap', label: preset.label, source: 'none', settings: prefillFromPreset(preset), customDomain: typed };
  }
  if (detected?.kind === 'imap' && detected.settings) return detected;
  return detectionForChoice('imap', email, null);
}

/** Panels whose mailbox signs in with Microsoft, not a password. */
export function isMicrosoftKind(kind: InboxKind | null | undefined): boolean {
  return kind === 'outlook' || kind === 'microsoft365';
}

/**
 * Nothing found, and the domain's mail runs on Microsoft 365 operated by
 * 21Vianet in China (mx-hints.ts): there is nothing to connect to, and the step
 * has to say so instead of asking for servers.
 */
export function withChinaMicrosoft(detection: InboxDetection, mx: Parameters<typeof mxHintFromRecords>[0]): InboxDetection {
  if (detection.settings || detection.kind !== 'imap') return detection;
  const hint = mxHintFromRecords(mx);
  if (hint?.kind !== 'microsoft365_china') return detection;
  return { kind: 'microsoft365_china', label: hint.label, source: 'mx', settings: null, customDomain: true };
}

/** Mailboxes MCPEmails cannot reach at all: a notice, no form. */
export function isUnsupportedKind(kind: InboxKind | null | undefined): boolean {
  return kind === 'proton' || kind === 'microsoft365_china';
}

/** The `provider` an onboarding funnel row is filed under (ACTIVATION_PROVIDERS). */
export function funnelProviderForKind(kind: InboxKind | null | undefined): string {
  switch (kind) {
    case 'gmail': case 'google_workspace': return 'gmail';
    case 'outlook': case 'microsoft365': return 'outlook';
    case 'icloud': case 'yahoo': case 'aol': case 'gmx': case 'web_de':
    case 'fastmail': case 'zoho': case 'yandex':
      return kind;
    case 'imap': return 'generic_imap';
    default: return 'unknown';
  }
}

/** The branded app-password route's `service`, when this panel uses it. */
const APP_PASSWORD_SERVICE: Partial<Record<InboxKind, string>> = {
  gmail: 'gmail',
  icloud: 'icloud',
  yahoo: 'yahoo',
  yandex: 'yandex',
};

export interface ConnectRequest {
  endpoint: '/api/inboxes/app-password' | '/api/inboxes/fastmail-app-password' | '/api/inboxes/imap';
  body: Record<string, unknown>;
}

/** What was typed in the server form. A field left alone is undefined. */
export interface ManualServers {
  imapHost?: string;
  imapPort?: number;
  smtpHost?: string;
  smtpPort?: number;
  /** Login name when it is not the address (generic route only). Blank = the address. */
  username?: string;
}

function securityFor(protocol: 'imap' | 'smtp', port: number): 'tls' | 'starttls' {
  if (protocol === 'imap') return port === 143 ? 'starttls' : 'tls';
  return port === 587 ? 'starttls' : 'tls';
}

/** The servers the form shows and sends: what was typed, else what was found. */
export function serversFor(settings: MailHostPrefill | null | undefined, manual?: ManualServers | null) {
  const imapPort = manual?.imapPort ?? settings?.imapPort ?? 993;
  const smtpPort = manual?.smtpPort ?? settings?.smtpPort ?? 465;
  return {
    imapHost: manual?.imapHost ?? settings?.imapHost ?? '',
    imapPort,
    imapSecurity: imapPort === settings?.imapPort ? settings.imapSecurity : securityFor('imap', imapPort),
    smtpHost: manual?.smtpHost ?? settings?.smtpHost ?? '',
    smtpPort,
    smtpSecurity: smtpPort === settings?.smtpPort ? settings.smtpSecurity : securityFor('smtp', smtpPort),
  };
}

/**
 * Which existing connect route a detection goes to, and with what body. The
 * routes are the dashboard's own (no forked backend):
 *
 *   gmail / icloud / yahoo / yandex on the provider's own domain
 *                         -> /api/inboxes/app-password { service }
 *   fastmail (own domain) -> /api/inboxes/fastmail-app-password
 *   everything else       -> /api/inboxes/imap with the typed (or detected)
 *                            servers; `readOnly` sends mode 'imap'
 *
 * A read-only connection always takes the generic route, the only one with a
 * connection mode. Returns null when there is nothing to connect with yet
 * (Microsoft, Proton, or no servers for an unknown domain).
 */
export function connectRequestFor(input: {
  detection: InboxDetection;
  email: string;
  password: string;
  readOnly?: boolean;
  manual?: ManualServers | null;
}): ConnectRequest | null {
  const { detection, readOnly = false } = input;
  const email = String(input.email ?? '').trim().toLowerCase();
  let appPassword = String(input.password ?? '');
  if (isMicrosoftKind(detection.kind) || isUnsupportedKind(detection.kind)) return null;

  const service = APP_PASSWORD_SERVICE[detection.kind];
  if (!readOnly && service && !detection.customDomain) {
    const body: Record<string, unknown> = { service, email, appPassword };
    if (service === 'yandex') body.yandexAccountType = 'personal';
    return { endpoint: '/api/inboxes/app-password', body };
  }
  if (!readOnly && detection.kind === 'fastmail' && !detection.customDomain) {
    return { endpoint: '/api/inboxes/fastmail-app-password', body: { email, appPassword } };
  }

  const username = String(input.manual?.username ?? '').trim();
  const shown = serversFor(detection.settings, input.manual);
  const servers = { ...shown, imapHost: shown.imapHost.trim().toLowerCase(), smtpHost: shown.smtpHost.trim().toLowerCase() };
  if (!servers.imapHost) return null;
  // Match the destination after manual overrides. Only generated codes can
  // safely lose grouping spaces, including when connecting for reading only.
  const preset = findMailHostPreset({ host: servers.imapHost });
  if (preset && Object.hasOwn(CODE_DOMAINS, preset.id)) appPassword = normalizeAppPassword(appPassword);
  if (readOnly) {
    return {
      endpoint: '/api/inboxes/imap',
      body: { email, username, appPassword, mode: 'imap', imapHost: servers.imapHost, imapPort: servers.imapPort, imapSecurity: servers.imapSecurity },
    };
  }
  if (!servers.smtpHost) return null;
  return { endpoint: '/api/inboxes/imap', body: { email, username, appPassword, mode: 'both', ...servers } };
}

/** A sample address on each panel's own domain, for its table settings. */
const SAMPLE_DOMAIN: Partial<Record<InboxKind, string>> = {
  gmail: 'gmail.com', google_workspace: 'gmail.com', icloud: 'icloud.com', yahoo: 'yahoo.com', aol: 'aol.com',
  gmx: 'gmx.net', web_de: 'web.de', fastmail: 'fastmail.com', zoho: 'zoho.com', yandex: 'yandex.com',
};

/**
 * The detection to connect with when the user picked a panel by hand (the
 * fallback list, "Not right?", or ?provider=). Keeps what detection found when
 * it is the same provider; otherwise takes the provider's table settings and
 * treats the address as a custom domain unless it is on the provider's own.
 */
export function detectionForChoice(kind: InboxKind, email: string, detected: InboxDetection | null): InboxDetection {
  if (detected && detected.kind === kind) return detected;
  if (kind === 'imap') {
    return { kind, label: null, source: 'none', settings: detected?.settings ?? null, customDomain: true };
  }
  const sample = SAMPLE_DOMAIN[kind];
  const preset = sample ? detectFromTable(sample) : null;
  const own = detectFromTable(emailDomain(String(email ?? '')));
  const onOwnDomain = Boolean(own && own.kind === kind && !own.customDomain);
  return {
    kind,
    label: kind === 'google_workspace' ? 'Google Workspace' : preset?.label ?? null,
    source: 'none',
    settings: preset?.settings ?? null,
    customDomain: kind === 'google_workspace' ? true : !onOwnDomain,
  };
}

/**
 * A provider-specific line for the generic IMAP panel, keyed by the preset the
 * detection found: `onboarding.steps.inbox.imap.<key>`. Only for providers
 * where the panel's general advice ("the mailbox password, or an app password")
 * would send the user to the wrong password. T-Online had 30 rejected logins
 * and no connected inbox: people paste their Telekom Login password. Yahoo!
 * JAPAN has no app passwords at all.
 */
const PANEL_NOTE_BY_PRESET: Readonly<Record<string, string>> = {
  't-online': 'noteTOnline',
  'yahoo-jp': 'noteYahooJapan',
};

export function panelNoteKey(settings: MailHostPrefill | null | undefined): string | null {
  return settings ? PANEL_NOTE_BY_PRESET[settings.provider] ?? null : null;
}

export type PanelLinkId = 'two_step' | 'app_passwords' | 'imap_setting';

/**
 * The external links a panel shows BEFORE any failure (plan A4), one per
 * checklist step. Google links carry `authuser=<address>` so a browser signed
 * in to several Google accounts opens the right one (report 33, rec 3).
 * App-password pages come from the host-preset table: the same URLs the
 * dashboard modal and the fix panel use.
 */
export function panelLinks(
  kind: InboxKind | null | undefined,
  email: string,
  settings?: MailHostPrefill | null,
): Partial<Record<PanelLinkId, string>> {
  const address = isCompleteAddress(email) ? String(email).trim().toLowerCase() : '';
  const google = (url: string) => (address ? `${url}?authuser=${encodeURIComponent(address)}` : url);
  const presetUrl = (domain: string) => findMailHostPreset({ email: `x@${domain}` })?.appPasswordHelpUrl ?? undefined;
  switch (kind) {
    case 'gmail': case 'google_workspace':
      return {
        two_step: google('https://myaccount.google.com/signinoptions/two-step-verification'),
        app_passwords: google('https://myaccount.google.com/apppasswords'),
      };
    case 'icloud': return { app_passwords: presetUrl('icloud.com') };
    case 'yahoo': return { app_passwords: presetUrl('yahoo.com') };
    case 'aol': return { app_passwords: presetUrl('aol.com') };
    case 'fastmail': return { app_passwords: presetUrl('fastmail.com') };
    case 'zoho': return { app_passwords: presetUrl('zoho.com') };
    case 'yandex': return { app_passwords: presetUrl('yandex.com') };
    case 'gmx': return { imap_setting: 'https://hilfe.gmx.net/pop-imap/einschalten.html', app_passwords: 'https://hilfe.gmx.net/sicherheit/2fa/anwendungsspezifisches-passwort.html' };
    case 'web_de': return { imap_setting: 'https://hilfe.web.de/pop-imap/einschalten.html', app_passwords: 'https://hilfe.web.de/sicherheit/2fa/anwendungsspezifisches-passwort.html' };
    case 'imap':
      return settings?.requiresAppPassword && settings.appPasswordHelpUrl ? { app_passwords: settings.appPasswordHelpUrl } : {};
    default: return {};
  }
}

export interface PanelGuide {
  provider: string;
  /**
   * In the order to do them: `onboarding.steps.inbox.guide.<key>`, and the page
   * for that step. `help`: the page explains it, it is not the setting itself.
   */
  steps: { key: string; link: { id: PanelLinkId | 'account_security'; url: string; help?: boolean } | null }[];
  /**
   * What the last step has them paste, for the field's label. 'either': the
   * mailbox password, or a separate one when the mailbox has it. Null: a password.
   */
  secret: StepZeroSecret;
}

const stepKey = (key: string) => key.slice(key.lastIndexOf('.') + 1);

/** The steps for someone who picked company mail, until the address says whose it is. */
export function companyGuide(): PanelGuide {
  return {
    provider: '',
    steps: CHINA_COMPANY_GUIDE.steps.map((key) => ({ key: stepKey(key), link: null })),
    secret: stepZeroSecret(CHINA_COMPANY_GUIDE),
  };
}

/**
 * The guide to explain a refusal with. NetEase business mail takes the mailbox
 * password until the company turns authorization codes on. When the server
 * itself then answers that it wants the code (ERR.LOGIN.REQCODE), it is no
 * longer either of the two.
 */
export function guideAfterRefusal(guide: PanelGuide | null, authReason: unknown): PanelGuide | null {
  if (authReason !== 'app_password_required' || !guide?.steps.some((step) => step.key === stepKey(NETEASE_COMPANY_CODE))) return guide;
  return { ...guide, secret: 'code' };
}

/**
 * The provider's own steps for the IMAP, Zoho and Yandex panels, from the list
 * the dashboard shows (email/connect-step-zero.ts). Null when the panel's
 * general advice is right: the password of the mailbox. Naver, QQ, Kakao and
 * others refuse that one, and people were told to use it.
 */
export function panelGuide(
  kind: InboxKind | null | undefined,
  email: string,
  settings: MailHostPrefill | null | undefined,
): PanelGuide | null {
  if ((kind !== 'imap' && kind !== 'zoho' && kind !== 'yandex') || panelNoteKey(settings)) return null;
  const found: StepZeroGuide | null = findStepZeroGuide({ email, host: settings?.imapHost, detectedProvider: settings?.provider });
  if (!found && !settings?.requiresAppPassword) return null;

  const keys = found ? found.steps.map(stepKey) : ['appPassword'];
  const appPasswords = panelLinks(kind, email, settings).app_passwords;
  const steps: PanelGuide['steps'] = keys.map((key) => ({
    key,
    link: appPasswords && key.startsWith('appPassword') ? { id: 'app_passwords', url: appPasswords } : null,
  }));
  for (const step of steps) {
    const url = found?.stepHelp?.[step.key];
    if (!url) continue;
    const id = step.key === 'imap' ? 'imap_setting' : step.key === 'appPassword' ? 'app_passwords' : 'account_security';
    step.link = { id, url, help: true };
  }
  // The provider's other page, on the step it is about.
  if (found?.url && !steps.some((step) => step.link?.url === found.url)) {
    const onImap = keys.includes('imap');
    const step = steps[found.helpPage || !onImap ? steps.length - 1 : keys.indexOf('imap')];
    step.link ??= found.helpPage
      ? { id: 'account_security', url: found.url, help: true }
      : { id: onImap ? 'imap_setting' : 'account_security', url: found.url };
  }
  const secret = found ? stepZeroSecret(found) : 'app';
  return { provider: found?.label ?? settings?.label ?? '', steps, secret };
}
