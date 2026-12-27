/**
 * What the connect dialog's second step opens with.
 *
 * The first screen has one job: from an address, a provider button, the mailbox
 * somebody left half way, or a mailbox already connected on the same domain,
 * work out which step comes next and what is already known there. This file is
 * that decision; components/dashboard/ConnectStart.jsx is the screen and
 * ConnectModal.jsx the step. Pure and client-safe.
 *
 * The provider comes from the address wherever there is one (inbox-detect.ts,
 * shared with setup): a button only decides when nothing has been typed.
 */
import { detectFromAddress, detectFromTable, isCompleteAddress, isUnsupportedKind, type InboxDetection, type InboxKind } from '../onboarding/inbox-detect.ts';
import { emailDomain, findMailHostPreset } from '../email-providers/host-presets.ts';
import { DEFAULT_ZOHO_REGION, zohoSettingsFromHost } from '../email-providers/imap-presets.ts';
import { inboxHealth } from '../inboxes/health.ts';
import { isBusinessEmailDomain } from '../segment/consumer-domains.mjs';

export interface ServerForm {
  imapHost: string;
  imapPort: number;
  imapSecurity: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: string;
}

/** The shape ConnectModal also takes as `preselect`, plus what is known of the mailbox. */
export interface ConnectStart {
  /** A card in ConnectModal.jsx: PROVIDERS or CHINA_CARDS `k`. */
  card: string;
  /** '' when a button was pressed with nothing typed. */
  email: string;
  /** Servers for the IMAP form, or null to leave it empty. */
  form: ServerForm | null;
  label: string | null;
  /** The host-presets.ts row, for which password this provider wants. */
  provider: string | null;
  requiresAppPassword: boolean;
  appPasswordHelpUrl: string | null;
  /** Where the servers came from: a lookup source, or 'same_domain'. */
  source: string | null;
  zoho?: { region: string; accountType: string };
  yandexAccountType?: 'personal' | 'business';
  /** One half only, when the mailbox it copies has only one. */
  connectionMode?: string;
  /** The connected mailbox whose servers these are. */
  sameServersAs?: string;
  /** That mailbox signs in with another name than its address, so this one will too. */
  ownLogin?: boolean;
}

const start = (card: string, email: string, more: Partial<ConnectStart> = {}): ConnectStart => ({
  card, email, form: null, label: null, provider: null, requiresAppPassword: false, appPasswordHelpUrl: null, source: null, ...more,
});

/** Kinds with a step of their own. The others use the IMAP form, filled in. */
const CARD_BY_KIND: Partial<Record<InboxKind, string>> = {
  gmail: 'gmail',
  google_workspace: 'gmail',
  outlook: 'outlook',
  microsoft365: 'outlook',
  icloud: 'icloud',
  yahoo: 'yahoo',
  zoho: 'zoho',
  yandex: 'yandex',
  fastmail: 'fastmail',
};

/** The kind of mailbox a step is for. The address knows best. */
export function kindForCard(card: string, address: string | null | undefined): InboxKind {
  return detectFromAddress(address)?.kind ?? KIND_BY_CARD[card] ?? 'imap';
}
const KIND_BY_CARD: Readonly<Record<string, InboxKind>> = {
  gmail: 'google_workspace', outlook: 'microsoft365', icloud: 'icloud', yahoo: 'yahoo', zoho: 'zoho', yandex: 'yandex', fastmail: 'fastmail',
};

/**
 * These two sign a custom domain in with another name than its address (the
 * iCloud or Yahoo account it hangs on), and only the IMAP form has a field for
 * that. Zoho, Yandex and Fastmail ask for it, or for the region, on their own
 * step.
 */
const LOGIN_IS_ANOTHER_ADDRESS = new Set<InboxKind>(['icloud', 'yahoo']);

/** The address in what was typed or pasted: "Ada <ada@firm.example>", or one with the full stop of its sentence. */
export function addressIn(text: string): string {
  return (/<([^<>]*@[^<>]*)>/.exec(text)?.[1] ?? text).trim().replace(/[.,;]+$/, '');
}

/** A mailbox MCPEmails cannot reach at all: the first screen says so and stays. */
export function noticeFor(detection: InboxDetection | null): 'proton' | 'microsoft365_china' | null {
  return detection && isUnsupportedKind(detection.kind) ? (detection.kind as 'proton' | 'microsoft365_china') : null;
}

/** Zoho's own domains say which data centre the account is in. */
const ZOHO_REGION_BY_DOMAIN: Readonly<Record<string, string>> = { 'zoho.eu': 'eu', 'zoho.in': 'in' };

/** The step for an address, given what is known of it (null: nothing was found). */
export function startFor(email: string, detection: InboxDetection | null): ConnectStart {
  const address = email.trim();
  const settings = detection?.settings ?? null;
  const card = detection && !(detection.customDomain && LOGIN_IS_ANOTHER_ADDRESS.has(detection.kind))
    ? CARD_BY_KIND[detection.kind]
    : undefined;
  if (card === 'zoho') {
    const found = zohoSettingsFromHost(settings?.imapHost);
    return start(card, address, {
      zoho: {
        region: ZOHO_REGION_BY_DOMAIN[emailDomain(address)] ?? found?.region ?? DEFAULT_ZOHO_REGION,
        accountType: detection?.customDomain ? 'organization' : 'personal',
      },
    });
  }
  if (card === 'yandex') return start(card, address, { yandexAccountType: detection?.customDomain ? 'business' : 'personal' });
  if (card) return start(card, address);
  // The one IMAP provider with its own card: its short text names the two-factor rule.
  if (settings?.provider === 'mailbox-org') return start('mailbox-org', address);
  return start('generic', address, {
    form: settings && {
      imapHost: settings.imapHost,
      imapPort: settings.imapPort,
      imapSecurity: settings.imapSecurity,
      smtpHost: settings.smtpHost,
      smtpPort: settings.smtpPort,
      smtpSecurity: settings.smtpSecurity,
    },
    label: settings ? detection?.label ?? settings.label ?? null : null,
    provider: settings?.provider ?? null,
    requiresAppPassword: settings?.requiresAppPassword === true,
    appPasswordHelpUrl: settings?.appPasswordHelpUrl ?? null,
    source: settings ? detection?.source ?? null : null,
  });
}

/**
 * A provider button. An address typed above it comes along when it can be that
 * provider's: a company domain can sit anywhere, but me@yahoo.com has nothing to
 * do on the Gmail step. Three buttons stand for several services ("Yahoo and
 * AOL", QQ, NetEase), so there an address of theirs decides the servers.
 */
export function startForCard(card: string, typed = ''): ConnectStart {
  const address = typed.trim();
  if (!isCompleteAddress(address)) return start(card, '');
  const known = detectFromAddress(address);
  if (!known) return start(card, address);
  const own = startFor(address, known);
  if (own.card === card || own.provider?.startsWith(card) || (card === 'yahoo' && known.kind === 'aol')) return own;
  return start(card, '');
}

/** "Enter the servers yourself": the IMAP form, with the address if there is one. */
export function startByHand(typed = ''): ConnectStart {
  return start('generic', isCompleteAddress(typed) ? typed.trim() : '');
}

/** One row of the dashboard's inbox list (app/dashboard/[[...section]]/page.js). */
export interface ConnectedInbox {
  address: string;
  provider?: string | null;
  service?: string | null;
  status?: string | null;
  parked?: boolean;
  lastError?: string | null;
  username?: string | null;
  connectionMode?: string | null;
  imapHost?: string | null;
  imapPort?: number | null;
  imapSecurity?: string | null;
  smtpHost?: string | null;
  smtpPort?: number | null;
  smtpSecurity?: string | null;
}

/**
 * The step for a new address on a domain that already has a mailbox: the same
 * provider, or the same servers. Never the same login name, which is per
 * mailbox. Null when the row has nothing to go on: one connected a moment ago
 * is only an address until the page reloads.
 */
export function startLike(email: string, inbox: ConnectedInbox): ConnectStart | null {
  const address = email.trim();
  const same = { source: 'same_domain', sameServersAs: inbox.address };
  if (inbox.provider === 'outlook') return start('outlook', address, same);
  const service = inbox.service && inbox.service !== 'generic' ? inbox.service : inbox.provider;
  if (service === 'zoho') {
    return start('zoho', address, { ...same, zoho: zohoSettingsFromHost(inbox.imapHost) ?? { region: DEFAULT_ZOHO_REGION, accountType: 'organization' } });
  }
  if (service === 'yandex') return start('yandex', address, { ...same, yandexAccountType: 'business' });
  if (service === 'gmail' || service === 'fastmail' || service === 'icloud' || service === 'yahoo') return start(service, address, same);

  const mode = inbox.connectionMode ?? 'both';
  if ((mode !== 'smtp' && !inbox.imapHost) || (mode !== 'imap' && !inbox.smtpHost)) return null;
  const preset = findMailHostPreset({ email: address, host: inbox.imapHost ?? inbox.smtpHost });
  return start('generic', address, {
    ...same,
    form: {
      imapHost: inbox.imapHost ?? '',
      imapPort: inbox.imapPort ?? 993,
      imapSecurity: inbox.imapSecurity ?? 'tls',
      smtpHost: inbox.smtpHost ?? '',
      smtpPort: inbox.smtpPort ?? 465,
      smtpSecurity: inbox.smtpSecurity ?? 'tls',
    },
    connectionMode: mode,
    ownLogin: Boolean(inbox.username) && inbox.username?.trim().toLowerCase() !== inbox.address.toLowerCase(),
    label: preset?.label ?? null,
    provider: preset?.id ?? null,
    requiresAppPassword: preset?.requiresAppPassword === true,
    appPasswordHelpUrl: preset?.appPasswordHelpUrl ?? null,
  });
}

/** What is left to fill in when the servers come from a connected mailbox. */
export const sameServersHint = (from: { ownLogin?: boolean }): string => (from.ownLogin ? 'connect.start.sameHintLogin' : 'connect.start.sameHint');

/** Working right now, so what it connected with is worth copying. */
function works(inbox: ConnectedInbox): boolean {
  return inbox.status === 'active' && !inbox.parked
    && inboxHealth({ provider: inbox.provider, status: inbox.status, last_error: inbox.lastError }) === 'ok';
}

/** A customer's own domain: not a mail service, and not one of a provider's. */
function isOwnDomain(domain: string): boolean {
  return isBusinessEmailDomain(domain) && !detectFromTable(domain);
}

/**
 * The connected mailbox to copy from, newest first: on `domain`, or on whichever
 * own domain was used last. The list is ordered oldest first.
 */
export function mailboxToCopy(inboxes: readonly ConnectedInbox[] | null | undefined, domain?: string): ConnectedInbox | null {
  for (const inbox of [...(inboxes ?? [])].reverse()) {
    const own = emailDomain(inbox.address);
    if (domain && own !== domain) continue;
    if (isOwnDomain(own) && works(inbox) && startLike(`x@${own}`, inbox)) return inbox;
  }
  return null;
}

/**
 * The account's own address, when it is a fair guess at the mailbox. For Gmail
 * sign-ups it is not: most of them connect another one. Nor can a Proton
 * mailbox or Apple's private relay be connected at all.
 */
export function ownAddress(account: string | null | undefined): string {
  const address = String(account ?? '').trim().toLowerCase();
  if (!isCompleteAddress(address) || emailDomain(address) === 'privaterelay.appleid.com') return '';
  const known = detectFromAddress(address);
  return known && (known.kind === 'gmail' || isUnsupportedKind(known.kind)) ? '' : address;
}
