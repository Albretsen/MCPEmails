// ---------------------------------------------------------------------------
// Who the /authorize consent screen says is asking, and where the code goes.
//
// WHY THIS EXISTS (2026-10-16). /api/oauth/register is anonymous (RFC 7591),
// and it used to store the registrant's own `client_name` and `client_uri`,
// which the consent screen then printed as the requesting party: "Claude ·
// anthropic.com wants access". It never printed the redirect_uri host, which is
// the one fact that decides who receives the authorization code. Because the
// registrant also generates the PKCE pair, PKCE does not help the victim: a
// code delivered to https://attacker.example/cb plus the attacker's verifier
// redeems for a token on the victim's mailboxes.
//
// The CIMD path (cimd.ts) already learnt this: it shows the HOST of the
// client_id URL and throws the document's client_name away. This module applies
// the same idea to every client, keyed on the VALIDATED redirect_uri:
//
//   destination   where the code is delivered: a web host, an app on this
//                 device (custom scheme), or a loopback port on this device.
//   verification  'registered'  a row we seeded ourselves (claude-desktop,
//                               cursor-v1, ...): its name and byline are ours.
//                 'verified'    the code goes to an https host that belongs to
//                               a known vendor (claude.ai, chatgpt.com, ...).
//                               The name keeps the heading but is labelled as
//                               self-reported (vendors put the user's own
//                               connector name there).
//                 'local'       the code stays on the user's device: a
//                               loopback port, or one of the KNOWN native-app
//                               schemes (NATIVE_APP_SCHEMES: claude, cursor,
//                               vscode, windsurf, ...). A remote attacker
//                               cannot receive it from a link.
//                 'unverified'  any other https host, and any other custom
//                               scheme. The heading becomes the DESTINATION
//                               and the self-asserted name is shown only as a
//                               labelled, secondary "calls itself" line. A
//                               custom scheme is not proof of a local app:
//                               microsoft-edge:https://h/, x-safari-https://h/
//                               and intent:// open a web page in a browser
//                               (those are refused outright in
//                               redirect-scheme.ts; this is the backstop).
//   impersonates  the self-asserted name uses a known vendor's name (Claude,
//                 ChatGPT, Cursor, MCPEmails, ...; Google and Grok only as the
//                 whole name) while the code goes to a
//                 web host or app scheme that is NOT that vendor's. Not raised
//                 when the destination is a known vendor HOST (the code goes
//                 to that vendor regardless) or a loopback port. The screen
//                 warns explicitly. Registration is not refused for it: a host
//                 this list has not met yet must degrade to a warning, never
//                 to a broken connector, because DCR is how Claude, ChatGPT
//                 and Cursor connect.
//
// The legitimate main paths therefore look like this:
//   Claude (claude.ai DCR)          "Claude", Verified · claude.ai
//   ChatGPT (chatgpt.com DCR/CIMD)  "ChatGPT", Verified · chatgpt.com
//   Cursor (cursor:// DCR)          "Cursor", On this device · cursor://
//   WorkBuddy, TRAE, Grok Bot       the app's own name from NATIVE_APP_SCHEMES,
//                                   On this device · workbuddy:// and so on
//   Google (Gemini, DCR)            "Google", Verified · oauth-redirect.googleusercontent.com
//                                   (also oauth-redirect-test. and -sandbox.),
//                                   ONLY on the pinned /{r|a}/user_bound_custom-
//                                   mcp-<digits>-mcpemails_com or -mcp-<hex id>
//                                   path (see VENDORS)
//   Grok (grok.com DCR)             "Grok", Verified · grok.com
//   Claude Code / Codex / VS Code   name, On this device · 127.0.0.1:port
//
// Hosts are compared EXACTLY against URL.hostname, never by substring or
// suffix (see OPENAI_HOSTS in consent-presets.ts for the incident that taught
// that). This matters most for Google: anyone can serve content from SOME
// googleusercontent.com subdomain, so only the three oauth-redirect* hosts
// Google's connector actually registers are trusted, never the suffix. Pure: no node: imports, so the rule is unit testable and the same
// object can be handed to the client component.
// ---------------------------------------------------------------------------

import { verifiedCallback } from '@/lib/oauth/verified-callbacks';
import { isBrowserHandoffScheme, isSafeRedirectScheme } from '@/lib/oauth/redirect-scheme';

export type VendorId =
  | 'anthropic' | 'openai' | 'cursor' | 'vscode' | 'mcpemails' | 'google' | 'xai'
  | 'meta' | 'manus' | 'moonshot' | 'mistral';

interface Vendor {
  id: VendorId;
  /** The name shown in the impersonation warning. */
  label: string;
  /** Matched as a substring of the squashed name: distinctive enough not to collide. */
  substrings: readonly string[];
  /** Matched only as the start of a word: common English words ("cursor"). */
  words: readonly string[];
  /**
   * Matched only at the START of the squashed name: "MCPEmails Support" is
   * flagged, "Toffu - MCPEmails" (a platform labelling a connection with the
   * server it connects to) is not.
   */
  leading?: readonly string[];
  /**
   * Matched only when the WHOLE name is made of these words ("Google",
   * "Google Gemini", "G o o g l e"), never when they are part of a longer
   * name ("Google Sheets MCP", "Gmail via Zapier"). For vendors whose name
   * third-party products legitimately carry.
   */
  names?: readonly string[];
  /** Exact https hostnames that vendor receives codes on. */
  hosts: ReadonlySet<string>;
  /**
   * For a host the vendor SHARES with third parties: the URL.pathname must
   * match this (anchored) and the URI must carry no query or fragment, or the
   * destination is not this vendor's. Omitted: the host alone decides.
   */
  paths?: RegExp;
  /** Native-app schemes that vendor registers (without the colon). */
  schemes: ReadonlySet<string>;
}

const VENDORS: readonly Vendor[] = [
  {
    id: 'anthropic',
    label: 'Claude (Anthropic)',
    substrings: ['claude', 'anthropic'],
    words: [],
    hosts: new Set([
      'claude.ai', 'www.claude.ai', 'claude.com', 'www.claude.com',
      'anthropic.com', 'www.anthropic.com', 'console.anthropic.com', 'platform.claude.com',
    ]),
    schemes: new Set(['claude']),
  },
  {
    id: 'openai',
    label: 'ChatGPT (OpenAI)',
    substrings: ['chatgpt', 'openai'],
    words: ['codex'],
    hosts: new Set(['chatgpt.com', 'chat.openai.com', 'openai.com', 'www.openai.com', 'platform.openai.com']),
    schemes: new Set(),
  },
  {
    id: 'cursor',
    label: 'Cursor',
    substrings: ['anysphere'],
    words: ['cursor'],
    hosts: new Set(['cursor.com', 'www.cursor.com', 'cursor.sh']),
    schemes: new Set(['cursor']),
  },
  {
    id: 'vscode',
    label: 'Visual Studio Code',
    substrings: ['vscode', 'visualstudiocode'],
    words: [],
    hosts: new Set(['vscode.dev', 'insiders.vscode.dev']),
    schemes: new Set(['vscode', 'vscode-insiders']),
  },
  {
    id: 'mcpemails',
    label: 'MCPEmails',
    // Leading only: connector platforms (Toffu, MCPHub, drio) name the client
    // "<platform> - MCPEmails" after the server they connect to, which is not
    // an impersonation. Seen 2026-09..11, flagged red before 2026-12-07.
    substrings: [],
    words: [],
    leading: ['mcpemail'],
    hosts: new Set(['mcpemails.com', 'www.mcpemails.com']),
    schemes: new Set(),
  },
  // Google and xAI only match a name that IS the vendor's name. Countless
  // third-party tools carry "Google"/"Gmail"/"Gemini" in their name ("Google
  // Sheets MCP", "Gmail via Zapier") and "grok" is an English word ("Grokking
  // Mail"), so substring or word-start matching (as for claude/cursor) would
  // paint honest connectors red. A client calling itself exactly "Google",
  // "Gemini", "Grok" or "xAI" on a destination those vendors do not own is
  // the impersonation that matters, and is flagged. "Gmail" alone is not
  // flagged: Google's connector registers as "Google", and "Gmail" is the
  // generic name of many Gmail connectors. Any other host is still Unverified
  // with the host as heading; this only decides the red alert.
  {
    id: 'google',
    label: 'Google',
    substrings: [],
    words: [],
    names: ['google', 'gemini'],
    // Exact hosts seen on Google's DCR registrations (2026-10-17). Never the
    // googleusercontent.com suffix: other subdomains serve arbitrary content.
    hosts: new Set([
      'oauth-redirect.googleusercontent.com',
      'oauth-redirect-test.googleusercontent.com',
      'oauth-redirect-sandbox.googleusercontent.com',
    ]),
    // These hosts are Google's SHARED account-linking redirect: any Google
    // developer project (a Google Home action, ...) gets /r/<project-id> on
    // them, and that project's own fulfillment receives the code. So the host
    // alone proves nothing. Real registrations use
    // /{r|a}/user_bound_custom-mcp-<digits>-mcpemails_com (seen 2026-10-17) or,
    // since Google changed the format, /{r|a}/user_bound_custom-mcp-<hex id>
    // (seen 2026-12-07). Google Cloud project ids cannot contain "_", so no
    // third-party project can produce either. pathname keeps
    // percent-encoding, so %5F, %2F or "//" never match.
    paths: /^\/(r|a)\/user_bound_custom-mcp-(?:\d+-mcpemails_com|[0-9a-f]{8,64})\/?$/,
    schemes: new Set(),
  },
  {
    id: 'xai',
    label: 'Grok (xAI)',
    substrings: [],
    words: [],
    names: ['grok', 'xai'],
    // Only grok.com is observed. No www./x.com/twitter.com: no evidence they
    // receive codes. Grok Bot's grokbot: scheme is in NATIVE_APP_SCHEMES.
    hosts: new Set(['grok.com']),
    schemes: new Set(),
  },
  // Hosts only: large assistants whose own servers receive the code on these
  // exact hosts (seen on production DCR registrations, 2026-08..12). They
  // were shown as Unverified with the host as heading. No name matching, so
  // they never raise the impersonation alert. Keep shared hosts out of this host-wide list.
  // Their exact platform callbacks live in verified-callbacks.ts.
  {
    id: 'meta',
    label: 'Meta AI',
    substrings: [],
    words: [],
    // Meta redirects the original agent.meta.ai callback to muse.ai.
    // Verify only the OAuth endpoint, never other routes on either host.
    hosts: new Set(['agent.meta.ai', 'muse.ai']),
    paths: /^\/api\/hatch\/oauth\/callback$/,
    schemes: new Set(),
  },
  {
    id: 'manus',
    label: 'Manus',
    substrings: [],
    words: [],
    hosts: new Set(['manus.im']),
    schemes: new Set(),
  },
  {
    id: 'moonshot',
    label: 'Kimi (Moonshot AI)',
    substrings: [],
    words: [],
    // kimi.ai outside China, kimi.com in China. Kimi builds the callback from
    // the site's own origin plus /mcp-oauth-callback (its web code), so on both
    // hosts only that path is Kimi's.
    hosts: new Set(['www.kimi.ai', 'www.kimi.com']),
    paths: /^\/mcp-oauth-callback$/,
    schemes: new Set(),
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    substrings: [],
    words: [],
    hosts: new Set(['callback.mistral.ai']),
    schemes: new Set(),
  },
];

const VENDOR_BY_ID = new Map(VENDORS.map((v) => [v.id, v]));

/** Tokens ignored by the whole-name (`names`) rule; bare numbers are too. */
const NAME_FILLER: ReadonlySet<string> = new Set(['inc', 'llc', 'ltd', 'ai', 'tm', 'official', 'assistant', 'app']);

/**
 * Look-alike characters folded to the Latin letter they imitate, after NFKC
 * (which already folds full-width and most compatibility forms). Only the
 * letters that occur in the vendor names need to be here.
 */
const CONFUSABLES: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ӏ: 'l', ԁ: 'd', һ: 'h', ո: 'n', ս: 'u',
  α: 'a', ε: 'e', ο: 'o', ρ: 'p', τ: 't', υ: 'u', ν: 'v', ι: 'i', κ: 'k',
  ɑ: 'a', ɡ: 'g', ı: 'i', ł: 'l', ⅼ: 'l', '0': 'o', '1': 'l', '3': 'e', '@': 'a', $: 's',
};

function foldName(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\s\S]/gu, (ch) => CONFUSABLES[ch] ?? ch);
}

/**
 * The known vendor whose name a self-asserted client_name uses, or null.
 * Separators, case, accents and common look-alikes do not hide it:
 * "C l a u d e", "Cl-aude", "ＣＬＡＵＤＥ" and "Сlaude" (Cyrillic С) all match.
 */
export function vendorForName(name: string | null | undefined): VendorId | null {
  if (typeof name !== 'string' || name.trim() === '') return null;
  // NFKC turns "™" into "TM" glued to the word ("googletm"); make the marks
  // separators first so they fall out as filler or punctuation.
  const unmarked = name.replace(/[™℠®©]/gu, ' ');
  const folded = foldName(unmarked);
  const squashed = folded.replace(/[^a-z0-9]/g, '');
  const tokens = folded.split(/[^a-z0-9]+/).filter(Boolean);
  // For the whole-name rule only: corporate and product filler that does not
  // make a name less of a vendor's ("Google Inc", "Gemini AI", "Grok 3").
  // Bare numbers are dropped BEFORE folding, which reads 3 as e and 1 as l.
  const core = unmarked
    .normalize('NFKC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t !== '' && !/^\p{N}+$/u.test(t))
    .map((t) => foldName(t).replace(/[^a-z0-9]/g, ''))
    .filter((t) => t !== '' && !NAME_FILLER.has(t));
  for (const vendor of VENDORS) {
    if (vendor.substrings.some((s) => squashed.includes(s))) return vendor.id;
    if (vendor.words.some((w) => tokens.some((t) => t.startsWith(w)) || squashed === w)) return vendor.id;
    if (vendor.leading?.some((l) => squashed.startsWith(l))) return vendor.id;
    const names = vendor.names;
    if (
      names &&
      (names.includes(squashed) || names.includes(core.join('')) || (core.length > 0 && core.every((t) => names.includes(t))))
    ) {
      return vendor.id;
    }
  }
  return null;
}

/**
 * The vendor that owns this exact https hostname, or null. For a vendor with
 * `paths` this is NOT proof the code goes to it; use vendorForWebRedirect.
 */
export function vendorForHost(hostname: string): VendorId | null {
  const h = hostname.toLowerCase();
  for (const vendor of VENDORS) if (vendor.hosts.has(h)) return vendor.id;
  return null;
}

/**
 * The vendor that receives a code sent to this http(s) redirect URI, or null:
 * the exact host, and for a vendor on a shared host (`paths`) also the pinned
 * path with no query or fragment.
 */
export function vendorForWebRedirect(redirectUri: string): VendorId | null {
  // URL parsing silently strips tabs, newlines and leading/trailing spaces
  // (so "/x/.\t./r/<pin>" became a clean pinned path). A URI that needs that
  // repair is never a vendor's.
  if (typeof redirectUri !== 'string' || /[\s\x00-\x1f\x7f]/.test(redirectUri)) return null;
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const id = vendorForHost(url.hostname);
  if (!id) return null;
  const paths = VENDOR_BY_ID.get(id)?.paths;
  if (!paths) return id;
  if ((id === 'meta' || id === 'moonshot') && (url.protocol !== 'https:' || url.port || url.username || url.password)) return null;
  // url.search/url.hash are '' for both "no ?" and a bare "?"; check the raw
  // string too so "...mcpemails_com?" or "#" is not accepted either.
  if (url.search !== '' || url.hash !== '' || /[?#]/.test(redirectUri)) return null;
  // URL resolves "/x/../r/...", "%2e%2e" and "\\" into a clean pathname; the
  // pinned path must be what was registered, not what it normalises to.
  if (/\\|\/(\.|%2e){1,2}(\/|$)/i.test(redirectUri)) return null;
  return paths.test(url.pathname) ? id : null;
}

export function vendorLabel(id: VendorId | null): string | null {
  return id ? VENDOR_BY_ID.get(id)?.label ?? null : null;
}

/** A native app whose links open on this device. */
interface NativeApp {
  /** The impersonation-checked vendor that owns the scheme, or null. */
  vendor: VendorId | null;
  /** Names of other vendors this app registers under without imitating them. */
  alsoCalls?: readonly VendorId[];
  /**
   * The app the scheme belongs to, printed as the heading instead of whatever
   * the registrant calls itself. It names the DESTINATION, like
   * verified-callbacks.ts does for a web address, and proves nothing more: any
   * program on the computer can claim a custom scheme, so these stay 'local'
   * ("on this device"), never 'verified'.
   */
  label?: string;
}

/**
 * Native-app schemes of clients people actually connect, and the vendor each
 * belongs to (null: a known app that is not one of the impersonation-checked
 * vendors). ONLY these count as "an app on this device". Any other custom
 * scheme is unverified: a scheme is just a string the registrant picks, and
 * some (microsoft-edge:, x-safari-https:, intent:, web+...:) open a web page
 * in a browser, which delivers the code to a remote host. Those are refused
 * outright by redirect-scheme.ts; this list is the positive half of the rule.
 */
const NATIVE_APP_SCHEMES: ReadonlyMap<string, NativeApp> = new Map<string, NativeApp>([
  ['claude', { vendor: 'anthropic' }],
  ['cursor', { vendor: 'cursor' }],
  ['vscode', { vendor: 'vscode' }],
  ['vscode-insiders', { vendor: 'vscode' }],
  ['vscodium', { vendor: null }],
  ['windsurf', { vendor: null }],
  ['zed', { vendor: null }],
  ['kiro', { vendor: null }],
  ['raycast', { vendor: null }],
  ['warp', { vendor: null }],
  // Tencent's desktop agent registers as "WorkBuddy Connector" on
  // workbuddy://workbuddy/mcp/custom-mcp%3A<server>/oauth/callback (every
  // production registration, 2026-08..12). workbuddy-ai is its edition outside
  // China and codebuddy its older product line (now WorkBuddy Code).
  ['workbuddy', { vendor: null, label: 'WorkBuddy' }],
  ['workbuddy-ai', { vendor: null, label: 'WorkBuddy' }],
  ['codebuddy', { vendor: null, label: 'WorkBuddy Code' }],
  // ByteDance's editor: trae outside China, trae-cn in China.
  ['trae', { vendor: null, label: 'TRAE' }],
  ['trae-cn', { vendor: null, label: 'TRAE CN' }],
  // Grok Bot shares Cursor's connector service and registers as "Cursor" on
  // grokbot://mcp/oauth/callback; docs.grok.com/grok-bot/deep-links documents
  // the scheme. "Cursor" is therefore not an imitation here, "Claude" still is.
  ['grokbot', { vendor: 'xai', alsoCalls: ['cursor'], label: 'Grok Bot' }],
]);

export type RedirectDestination =
  /** An https (or, for a seeded row, http) host on the network. */
  | { kind: 'web'; host: string; hostname: string }
  /** A loopback listener on the user's own machine. */
  | { kind: 'loopback'; host: string }
  /**
   * A custom scheme. `native` only for NATIVE_APP_SCHEMES. `webHost` is the
   * remote host a browser hand-off scheme would open, when one can be read.
   */
  | { kind: 'app'; scheme: string; native: boolean; webHost: string | null }
  | { kind: 'invalid' };

function isLoopbackHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname);
}

/** The web host a browser hand-off URI points at ("microsoft-edge:https://h/", "x-safari-https://h/"). */
function embeddedWebHost(url: URL): string | null {
  const rest = url.href.slice(url.protocol.length).trim();
  for (const candidate of [rest, `https:${rest}`]) {
    try {
      const inner = new URL(candidate);
      if ((inner.protocol === 'http:' || inner.protocol === 'https:') && inner.hostname) return inner.host;
    } catch {
      // not this shape
    }
  }
  return null;
}

/** Classify a redirect_uri by where a browser delivering the code would go. */
export function describeRedirectDestination(redirectUri: string | null | undefined): RedirectDestination {
  if (typeof redirectUri !== 'string' || redirectUri === '') return { kind: 'invalid' };
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return { kind: 'invalid' };
  }
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    if (isLoopbackHostname(url.hostname)) return { kind: 'loopback', host: url.host };
    if (url.hostname === '') return { kind: 'invalid' };
    return { kind: 'web', host: url.host, hostname: url.hostname };
  }
  const scheme = url.protocol.slice(0, -1).toLowerCase();
  // A hand-off scheme, or any scheme wrapping an http(s) URL, is a web page.
  const handsOff = isBrowserHandoffScheme(scheme) || !isSafeRedirectScheme(redirectUri);
  return {
    kind: 'app',
    scheme,
    native: !handsOff && NATIVE_APP_SCHEMES.has(scheme),
    webHost: handsOff ? embeddedWebHost(url) : null,
  };
}

export type DestinationKind = 'web' | 'loopback' | 'app' | 'other';

export type ClientVerification = 'registered' | 'verified' | 'local' | 'unverified';

export interface ClientIdentity {
  verification: ClientVerification;
  sharedPlatform?: boolean;
  /** The consent heading and the default connection label. */
  displayName: string;
  /**
   * The registrant's own client_name when the screen must show it as a
   * labelled, secondary "calls itself" line (it is not the heading), else null.
   */
  selfReportedName: string | null;
  /** The byline to print, or '' when the byline is self-asserted. */
  byline: string;
  destination: RedirectDestination;
  /**
   * For the screen: 'app' only for a known native-app scheme; 'other' for any
   * other custom scheme (including browser hand-offs) or an unparseable URI.
   */
  destinationKind: DestinationKind;
  /** What to print after "Access will be sent to:". */
  destinationLabel: string;
  /** The vendor that owns the destination (web host or app scheme), or null. */
  destinationVendor: VendorId | null;
  /** Label of the vendor the name imitates while the code goes elsewhere, or null. */
  impersonates: string | null;
}

export interface ClientIdentityInput {
  clientId: string;
  /** For DCR: self-asserted. For CIMD: already the client_id host (cimd.ts). */
  clientName: string;
  clientByline?: string | null;
  /** True for a CIMD (URL) client_id. */
  isCimd: boolean;
  /** The redirect_uri AFTER the page validated it against the client. */
  redirectUri: string;
}

/** True for an RFC 7591 dynamically registered client (anonymous, self-described). */
export function isDynamicClientId(clientId: string): boolean {
  return clientId.startsWith('dyn_');
}

export function describeClientIdentity({
  clientId,
  clientName,
  clientByline,
  isCimd,
  redirectUri,
}: ClientIdentityInput): ClientIdentity {
  const destination = describeRedirectDestination(redirectUri);
  const destinationLabel =
    destination.kind === 'web' || destination.kind === 'loopback'
      ? destination.host
      : destination.kind === 'app'
        ? destination.native
          ? `${destination.scheme}://`
          : destination.webHost
            ? `${destination.webHost} (${destination.scheme}:)`
            : `${destination.scheme}:`
        : '';
  const nativeApp =
    destination.kind === 'app' && destination.native ? NATIVE_APP_SCHEMES.get(destination.scheme) : undefined;
  const destinationVendor =
    destination.kind === 'web'
      ? vendorForWebRedirect(redirectUri)
      : nativeApp?.vendor ?? null;
  const destinationKind: DestinationKind =
    destination.kind === 'app' ? (destination.native ? 'app' : 'other') : destination.kind === 'invalid' ? 'other' : destination.kind;

  const name = typeof clientName === 'string' && clientName.trim() ? clientName.trim() : clientId;
  const base = { byline: '', destination, destinationKind, destinationLabel, destinationVendor };

  // A row in oauth_clients that is neither dyn_ nor a URL was put there by a
  // migration we wrote. Its name and byline are ours, not a registrant's.
  if (!isCimd && !isDynamicClientId(clientId)) {
    return { ...base, verification: 'registered', displayName: name, selfReportedName: null, byline: clientByline ?? '', impersonates: null };
  }

  const nameVendor = isCimd ? null : vendorForName(name);
  // A CIMD name is already the client_id host (cimd.ts); nothing self-reported.
  const reported = isCimd ? null : name;

  // A pinned callback identifies the destination, never the caller's chosen
  // name. Preserve existing brand warnings on shared platform callbacks.
  const callback = destination.kind === 'web' && verifiedCallback(redirectUri);
  if (callback) {
    return {
      ...base,
      verification: 'verified',
      sharedPlatform: callback.shared,
      displayName: isCimd ? name : callback.label,
      selfReportedName: name === callback.label ? null : reported,
      impersonates: callback.shared ? vendorLabel(nameVendor) : null,
    };
  }

  // A known vendor's own https host, or one of the known native-app schemes.
  // On a vendor HOST the code goes to that vendor whatever the name says:
  // Claude and ChatGPT put the user's own connector name ("MCPEmails") in
  // client_name, so no impersonation alert there. The name keeps the heading
  // and is labelled as self-reported.
  if (destination.kind === 'web' && destinationVendor) {
    return { ...base, verification: 'verified', displayName: name, selfReportedName: reported, impersonates: null };
  }

  // Loopback: the code stays on this machine, and the CLIs that use it (Claude
  // Code, Codex, Gemini CLI, VS Code) all name themselves. Not phishable from
  // a link, so the name stays the heading and no alert is raised.
  if (destination.kind === 'loopback') {
    return { ...base, verification: 'local', displayName: name, selfReportedName: reported, impersonates: null };
  }

  // A known native app, with a name that does not claim ANOTHER vendor.
  const impersonates =
    nameVendor && nameVendor !== destinationVendor && !nativeApp?.alsoCalls?.includes(nameVendor)
      ? vendorLabel(nameVendor)
      : null;
  const appLabel = isCimd ? undefined : nativeApp?.label;
  if (nativeApp && !impersonates) {
    return { ...base, verification: 'local', displayName: appLabel ?? name, selfReportedName: reported, impersonates: null };
  }

  // Everything else: an unknown web host, an unknown or hand-off scheme, or a
  // vendor's name on someone else's destination. The heading is the
  // destination, the name is a labelled secondary line.
  return {
    ...base,
    verification: 'unverified',
    displayName: isCimd ? name : (appLabel ?? destinationLabel) || name,
    selfReportedName: reported && reported !== destinationLabel ? reported : null,
    impersonates,
  };
}
