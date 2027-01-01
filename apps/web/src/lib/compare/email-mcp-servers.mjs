/**
 * Copy and facts for /best-email-mcp-servers.
 *
 * Deliberately not a next-intl namespace, for the same reason the provider
 * landing copy is not (see src/lib/connect/content.mjs): the root layout hands
 * every loaded namespace to NextIntlClientProvider, so anything under
 * `messages/` is serialised into the HTML of every marketing page. This page's
 * copy is several kilobytes that no other page needs.
 *
 * ---------------------------------------------------------------------------
 * RULES FOR EDITING THIS FILE
 * ---------------------------------------------------------------------------
 * 1. Every claim about a company other than us names a source URL in SOURCES,
 *    and that source carries the ISO date it was last read (`checkedOn`). If
 *    you change a claim, re-read the source and move its date. CHECKED_ON is
 *    derived (the oldest `checkedOn`), so the page can never say "read on X"
 *    while one source is older than X. email-mcp-servers.test.mjs enforces the
 *    shape. Competitor pricing and feature sets change without notice; an
 *    undated comparison becomes a false statement about a real business on a
 *    schedule we do not control.
 *
 * 2. Never state a competitor capability as absent unless the absence is
 *    itself sourced. Where the public pages do not say, the cell reads
 *    NOT_STATED and the table footnote explains what that means. "We could not
 *    find it" is not the same claim as "it does not exist" and must not be
 *    printed as one.
 *
 * 3. Do not cite anyone's review scores, ratings or customer counts, ours or
 *    theirs. Social proof is not a product difference and arguing about a
 *    competitor's is a bad look.
 *
 * 4. Do not claim that Claude's or ChatGPT's built-in connectors are read-only
 *    or draft-only. Claude's Gmail connector sends, replies and forwards, with
 *    an approval prompt by default (support.claude.com article 10166901). That
 *    page carries no date, so do not print one for when sending arrived.
 *
 * 5. The ranking is ours and the page says so. We are #1 against the criteria
 *    in `method`, and those criteria are printed before the list so a reader
 *    can disagree with the weighting rather than guess at it. Every entry,
 *    ours included, carries a `cons` list, and the places a competitor beats
 *    us stay on the page. A list we win every line of reads as an
 *    advertisement, and a reader who checks one line and finds it slanted
 *    stops believing the other nine.
 *
 * 6. Keep it short. Every entry is a verdict, a price, its strengths, its
 *    weaknesses, and who it is for. If a sentence is not one of those five
 *    things, it belongs on another page or nowhere.
 *
 * 7. No tool counts, ours or anyone's. Every server groups its tools
 *    differently, our own count changes with releases, and a stale number here
 *    is exactly what answer engines repeat. The test fails on "<number> tools".
 *
 * 8. Our own facts come from this repository, never from memory: prices from
 *    src/lib/stripe/plans.ts and messages/en/pricing.json (copy the pricing
 *    page's wording for the Free plan exactly), scopes from the live
 *    /.well-known/oauth-authorization-server, residency from
 *    messages/en/security.json. Data is stored in Stockholm, with mail
 *    processed live in Frankfurt (EU). There is no region picker.
 */

import { CHATGPT_DIRECTORY_LISTING_URL } from '../connect/chatgpt.mjs';


/** Date of the last substantive edit to this page. Feeds the visible "Updated" line, JSON-LD dateModified and the sitemap. */
export const PAGE_UPDATED = '2027-01-01';
const editionYear = PAGE_UPDATED.slice(0, 4);

/** First published (under the old slug, /email-mcp-servers-compared). */
export const DATE_PUBLISHED = '2026-09-08';

/** Cell marker: the public pages we checked did not say either way. */
export const NOT_STATED = 'Not stated';

export const PATH = '/best-email-mcp-servers';

/** The slug this page used until 12 September 2026. Kept for the redirect. */
export const LEGACY_PATH = '/email-mcp-servers-compared';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** '2026-10-20' -> '20 October 2026'. Parsed by hand so no timezone can shift the day. */
export function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/**
 * Every page we read to write this. Printed on the page, not merely tracked in
 * a comment: a comparison a reader cannot check is an advertisement.
 */
const SOURCE_ITEMS = [
  { label: 'MCPEmails plans, search limits and send review', url: 'https://mcpemails.com/pricing', checkedOn: '2026-12-28' },
  { label: 'MCPEmails inbox actions, attachments and permissions', url: 'https://mcpemails.com/docs', checkedOn: '2026-12-28' },
  { label: 'IMAP, SMTP and receive-only setup', url: 'https://mcpemails.com/connect/imap', checkedOn: '2026-12-28' },
  { label: 'Yahoo Mail setup', url: 'https://mcpemails.com/connect/yahoo', checkedOn: '2026-12-28' },
  { label: 'iCloud Mail setup', url: 'https://mcpemails.com/connect/icloud', checkedOn: '2026-12-28' },
  { label: 'Gmail sign-in options', url: 'https://mcpemails.com/connect/gmail', checkedOn: '2026-12-28' },
  { label: 'MCPEmails security and provider credentials', url: 'https://mcpemails.com/security', checkedOn: '2026-12-28' },
  { label: 'MCPEmails privacy and retention, section 2.5', url: 'https://mcpemails.com/privacy', checkedOn: '2026-12-28' },
  { label: 'MCPEmails calendar access', url: 'https://mcpemails.com/calendar', checkedOn: '2026-12-28' },
  { label: 'MCPEmails saved contacts', url: 'https://mcpemails.com/contacts', checkedOn: '2026-12-28' },
  { label: 'Any Mailbox setup in ChatGPT', url: 'https://mcpemails.com/docs/chatgpt', checkedOn: '2026-12-28' },
  { label: 'Andock plugin installation guide', url: 'https://andock.app/blog/connect-any-imap-mailbox-to-chatgpt', checkedOn: '2026-12-28' },
  { label: 'MCPEmails in the ChatGPT plugin directory, as Any Mailbox', url: CHATGPT_DIRECTORY_LISTING_URL, checkedOn: '2026-12-28' },
  { label: 'Mailbox MCP pricing, plan limits and directory listings', url: 'https://mailbox-mcp.com/pricing/', checkedOn: '2026-12-28' },
  { label: 'Mailbox MCP security: storage, permission levels, send confirmation', url: 'https://mailbox-mcp.com/security/', checkedOn: '2026-12-28' },
  { label: 'Mailbox MCP privacy policy: server location', url: 'https://mailbox-mcp.com/privacy/', checkedOn: '2026-12-28' },
  { label: 'Mailbox MCP providers, Microsoft and Gmail connection, calendar', url: 'https://mailbox-mcp.com/', checkedOn: '2026-12-28' },
  { label: 'Mailbox MCP in the ChatGPT plugin directory', url: 'https://chatgpt.com/plugins/plugin_asdk_app_6a96d5e9880c8191aa2a97ec908b4f39', checkedOn: '2026-12-28' },
  { label: 'anymailmcp pricing, permissions, hosting and storage', url: 'https://anymailmcp.com/', checkedOn: '2026-12-28' },
  { label: 'anymailmcp supported providers', url: 'https://anymailmcp.com/providers', checkedOn: '2026-12-28' },
  { label: 'MailMCP pricing and plan limits', url: 'https://mailmcp.io/en/pricing', checkedOn: '2026-12-28' },
  { label: 'MailMCP features, protocol and calendar', url: 'https://mailmcp.io/en/features', checkedOn: '2026-12-28' },
  { label: 'MailMCP privacy policy, storage and hosting', url: 'https://mailmcp.io/en/legal/privacy', checkedOn: '2026-12-28' },
  { label: 'MailMCP guide to adding it to ChatGPT', url: 'https://mailmcp.io/en/use-cases/imap-connector-chatgpt', checkedOn: '2026-12-28' },
  { label: 'Andock: price, providers, permission levels, approval', url: 'https://andock.app/', checkedOn: '2026-12-28' },
  { label: 'Andock privacy policy: operator and hosting', url: 'https://andock.app/privacy', checkedOn: '2026-12-28' },
  { label: 'Andock security', url: 'https://andock.app/help/security.md', checkedOn: '2026-12-28' },
  { label: 'Composio pricing, limits and plan features', url: 'https://composio.dev/pricing', checkedOn: '2026-12-28' },
  { label: 'Composio toolkit catalogue', url: 'https://composio.dev/toolkits', checkedOn: '2026-12-28' },
  { label: 'Composio guide to installing it in ChatGPT', url: 'https://composio.dev/toolkits/zoho_mail/framework/chatgpt', checkedOn: '2026-12-28' },
  { label: 'Fastmail MCP server help article', url: 'https://www.fastmail.help/hc/en-us/articles/15869557281295', checkedOn: '2026-12-28' },
  { label: 'Zoho Mail MCP getting started', url: 'https://www.zoho.com/mail/help/mcp/getting-started.html', checkedOn: '2026-12-28' },
  { label: 'Google Gmail MCP server setup and tool reference', url: 'https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server', checkedOn: '2026-12-28' },
  { label: 'Hostinger Mail API and MCP', url: 'https://www.hostinger.com/mail-api', checkedOn: '2026-12-28' },
  { label: 'Wh1isper/mcp-email-server', url: 'https://github.com/Wh1isper/mcp-email-server', checkedOn: '2026-12-28' },
  { label: 'Wh1isper/mcp-email-server 1.11.0 release notes: per-account permissions', url: 'https://github.com/Wh1isper/mcp-email-server/releases/tag/1.11.0', checkedOn: '2026-12-28' },
  { label: 'codefuturist/email-mcp', url: 'https://github.com/codefuturist/email-mcp', checkedOn: '2026-12-28' },
  { label: 'hypersimple-ch/hypermail-mcp', url: 'https://github.com/hypersimple-ch/hypermail-mcp', checkedOn: '2026-12-28' },
  { label: 'Softeria/ms-365-mcp-server', url: 'https://github.com/Softeria/ms-365-mcp-server', checkedOn: '2026-12-28' },
  { label: 'taylorwilsdon/google_workspace_mcp', url: 'https://github.com/taylorwilsdon/google_workspace_mcp', checkedOn: '2026-12-28' },
  { label: 'Claude Google Workspace connectors (Gmail send, reply, forward, attachments)', url: 'https://support.claude.com/en/articles/10166901-use-google-workspace-connectors', checkedOn: '2026-12-28' },
  { label: 'ChatGPT release notes (Gmail and Outlook sending, 8 June 2026)', url: 'https://help.openai.com/en/articles/6825453-chatgpt-release-notes', checkedOn: '2026-12-28' },
  { label: 'Nylas MCP server documentation', url: 'https://developer.nylas.com/docs/dev-guide/mcp/', checkedOn: '2026-12-28' },
  { label: 'AgentMail', url: 'https://www.agentmail.to/', checkedOn: '2026-12-28' },
  { label: 'Our own OAuth authorisation server metadata', url: 'https://mcpemails.com/.well-known/oauth-authorization-server', checkedOn: '2026-12-28' },
];

/** The oldest read date across every source, as ISO. The page's "read on" claim. */
export const CHECKED_ON_ISO = SOURCE_ITEMS.map((s) => s.checkedOn).sort()[0];

/** The same date, as prose. */
export const CHECKED_ON = formatDate(CHECKED_ON_ISO);

export const SOURCES = {
  title: 'Sources',
  sub: 'Review dates appear beside each source. Prices and plan limits may change.',
  items: SOURCE_ITEMS,
};

export const meta = {
  title: 'Best email MCP servers in ' + editionYear,
  description:
    'Compare email MCP servers for Claude and ChatGPT. Check prices, attachment support and send approvals for Gmail, Outlook, Yahoo, iCloud and IMAP.',
};

export const hero = {
  eyebrow: 'Email for Claude, ChatGPT and Cursor',
  titleLine1: 'The best email MCP',
  titleLine2: 'servers in ' + editionYear,
  lead:
    'If you use Gmail in just one AI app, try its built-in connector first. For Yahoo, iCloud or a custom IMAP inbox, check three things. What does each mailbox cost? Which attachments can your assistant read? Can you approve each reply before it goes out?',
  updatedLabel: 'Updated',
  meta0: CHECKED_ON_ISO === PAGE_UPDATED ? `Sources checked ${CHECKED_ON}` : `Sources checked on ${CHECKED_ON} or later`,
  meta1: 'Prices and free limits',
  meta2: 'Strengths and drawbacks',
};

export const quickPicks = {
  title: 'The short version',
  items: [
    { rank: 1, label: 'Best overall', name: 'MCPEmails', why: 'Search mail, read attachments and draft replies from the right inbox. Require approval before sending on any plan.' },
    { rank: 5, label: 'One free IMAP inbox', name: 'Andock', why: 'Connect one supported mailbox such as Yahoo, GMX or iCloud at no cost.' },
    { rank: 3, label: 'Up to five IMAP inboxes', name: 'anymailmcp', why: 'EUR 4.99 a month before VAT for up to five mailboxes.' },
    { rank: 12, label: 'Gmail in one AI app', name: 'Built-in connectors', why: 'Try the Gmail connection in Claude or ChatGPT first if it covers your needs.' },
    { rank: 7, label: 'Fastmail or Zoho alone', name: 'Provider-run servers', why: 'Use the MCP server from the company that hosts your mail.' },
    { rank: 8, label: 'Self-hosting', name: 'Wh1isper/mcp-email-server', why: 'Run locally with separate permissions for each account.' },
  ],
};

export const example = {
  title: 'Try the same request on each server',
  prompt: 'Find the last invoice from Acme in my work inbox. Read the attached PDF, tell me the total and due date, and draft a reply asking for an itemized copy. Leave it unsent.',
  detail: 'Check that the amount came from the PDF, the reply stays in the original thread and the draft uses your work address. For a read-only test, stop after the due date.',
};

export const method = {
  title: 'How we ranked them',
  body: 'We build MCPEmails, our first pick. We give the most weight to mailbox coverage and everyday tasks such as search, attachment reading and replies. Next we consider access controls and storage, cost as you add inboxes, portability and setup effort. We checked published documentation for the comparisons. Each source below has its own review date.',
};

/**
 * The ranked list.
 *
 * `us: true` marks our own entry: the view tints it and labels it, and the
 * JSON-LD ItemList uses the same order. Every entry needs `cons`. See rule 5.
 */
export const entries = [
  {
    rank: 1,
    name: 'MCPEmails',
    tag: "Editor's pick",
    us: true,
    href: '/signup',
    verdict:
      'Connect Yahoo Mail, iCloud Mail or a company mailbox to Claude, ChatGPT and Cursor through one MCP URL. Search for a message, read its attachments and save a reply in the same thread.',
    price: 'Free includes 1 inbox, 150 email actions a month, first 3 days uncounted. Personal costs $9 a month for 3 inboxes ($86.40 a year). Pro costs $19 a month for up to 10 ($182.40 a year). Standard Business pricing is $39 a month ($374.40 a year) for unlimited people and 10 mailboxes, then $3 a month per extra mailbox.',
    pros: [
      'Search by sender, subject or date. Read text from PDFs, Word documents and spreadsheets. Pro and Business can search all connected inboxes at once, snooze mail and track unanswered messages.',
      'Use Microsoft sign-in for Outlook and Microsoft 365, provider sign-in or an app password for Fastmail and Zoho, and an app password for Yahoo and iCloud. For custom domains, connect with IMAP and SMTP.',
      'Choose which inboxes each assistant can use. Start with read-only access, allow drafts separately or require server-side review before sending on any plan.',
      'Connect Google Calendar to check availability and review changes to events without guests. Search saved Google Contacts with read-only access.',
      'The source is available under AGPL-3.0 with Docker Compose for self-hosting.',
    ],
    cons: [
      'Gmail uses an app password by default. Google sign-in has limited availability on Pro and Business and can show an unverified app warning.',
      'The single search across all mailboxes requires Pro or Business. For three to five IMAP inboxes, anymailmcp has a lower monthly price.',
      'No region picker. Account data is stored in Stockholm and mailbox connections run in Frankfurt. MCPEmails has no security certification of its own.',
    ],
    bestFor: 'People who use Yahoo, iCloud or a custom domain, especially if they switch between inboxes or AI apps.',
  },
  {
    rank: 2,
    name: 'Mailbox MCP',
    href: 'https://mailbox-mcp.com/',
    verdict:
      'A hosted server from BSolve IT Limited in London. It reads attachments, drafts replies and lets you set permissions for each connection.',
    price: 'Free: 5 MCP calls per mailbox in any rolling 24 hours. Pro is GBP 34.99 + VAT a year per mailbox (GBP 2.92 a month) for up to 1,000 calls a day, with larger tiers up to 10,000 calls a day at GBP 399.99 a year; there is no monthly option. Team Access is extra, from GBP 119.99 + VAT a year.',
    pros: [
      'Microsoft 365 and Outlook.com over a Microsoft sign-in, Gmail with an app password, iCloud, Yahoo, GMX and WEB.DE, and any IMAP host.',
      'Reads PDFs and Office documents. Separately connected calendars support booking and invitation replies.',
      'Three permission levels per connection: Read only, Draft and file, or Send and delete. Messages are not copied into their database.',
      'Listed in the ChatGPT plugin directory (since 1 October 2026, per its pricing page), and Cyber Essentials certified.',
    ],
    cons: [
      'Sends are confirmed by your AI app, not held on their server: their security page calls the destructive marking a hint in the protocol, not a rule, and an "always allow" setting removes it.',
      'Annual billing only, per mailbox, so three mailboxes are GBP 104.97 + VAT a year.',
      `A self-hosting option is ${NOT_STATED.toLowerCase()}.`,
    ],
    bestFor: 'One or two mailboxes with predictable daily usage and annual billing.',
  },
  {
    rank: 3,
    name: 'anymailmcp',
    href: 'https://anymailmcp.com/',
    verdict:
      'A hosted email MCP server for any IMAP mailbox, sometimes written Anymail MCP, with CalDAV calendars and CardDAV contacts, hosted in the EU. The lowest price here for a handful of mailboxes.',
    price: 'Free: 1 mailbox, 15 calls a day, 45 a week, 150 a month. Solo is EUR 4.99 a month excl. VAT for up to 5 mailboxes with no call caps. Team is EUR 29.99 a month excl. VAT for everyone on your company domain.',
    pros: [
      'One Solo subscription covers up to five IMAP mailboxes.',
      'CalDAV calendars, tasks and CardDAV contacts alongside mail, on the free plan too.',
      'Read-only, read and organize, or full access, chosen per mailbox and enforced on their servers. Message contents are not stored.',
      'Servers and data in the European Union.',
    ],
    cons: [
      'Its provider list does not document Microsoft sign-in for Outlook.com or Microsoft 365.',
      `An approval hold before sending is ${NOT_STATED.toLowerCase()}.`,
      `A ChatGPT plugin directory listing is ${NOT_STATED.toLowerCase()} on its site.`,
    ],
    bestFor: 'Several IMAP mailboxes outside Microsoft, on the smallest monthly bill.',
  },
  {
    rank: 4,
    name: 'MailMCP',
    href: 'https://mailmcp.io/',
    verdict:
      'A hosted MCP email server run from Paris, hosted in France, with CalDAV calendar tools on Pro. Priced per mailbox, with commitment and volume tiers.',
    price: 'Free: 1 mailbox, 5 MCP calls a day. Pro starts at EUR 7.99 per mailbox a month, EUR 2.99 a month on a 12-month term, or EUR 1.99 a month on a 24-month term (500 AI actions a day). Higher tiers go to 6,000 actions a day, with 15% off from the 5th mailbox and 20% from the 10th.',
    pros: [
      'Hosting in France on LWS servers that are ISO 27001 certified, and a stated position that data stays in the EU.',
      'The cheapest per-mailbox price here on a long commitment.',
      'Any IMAP and SMTP mailbox, over OAuth2 with PKCE. No email content stored; scheduled mail is kept encrypted until it sends.',
    ],
    cons: [
      'Billed per mailbox, so each extra mailbox adds its full price before the volume discount starts.',
      'The free tier allows five MCP calls a day. Reading a thread and drafting a reply can take several calls.',
      'Its own ChatGPT guide adds it as a custom connector in Developer mode, and a Microsoft sign-in is not mentioned.',
    ],
    bestFor: 'One mailbox, EU hosting, and a willingness to commit for a year or two.',
  },
  {
    rank: 5,
    name: 'Andock',
    href: 'https://andock.app/',
    verdict:
      'A free hosted connector from AMINI GmbH in Zug, Switzerland, for one IMAP mailbox per account at providers such as GMX, WEB.DE, Yahoo, iCloud, IONOS and Bluewin. It leaves Gmail and Microsoft 365 to the connectors built into your AI app.',
    price: 'Free, no card. Its site says it will announce any future price first.',
    pros: [
      'Free, with three levels: Read only, Drafts (the default) and Full, which adds sending. Deleting is off at every level.',
      'When sending is enabled, Andock can hold messages for approval on its own site.',
      'Where supported, it can find free times and add appointments without inviting guests.',
      'No copy of your mailbox is kept. A message waiting for approval is kept until it is sent, discarded or expires.',
    ],
    cons: [
      'No Gmail and no Microsoft 365, by design.',
      'One mailbox per Andock account, so several mailboxes mean several accounts and several connectors.',
      'Runs on Cloudflare, usually near where you first used it, with sign-in through Clerk in the USA; no fixed region.',
    ],
    bestFor: 'One mailbox at a European or regional provider, at no cost.',
  },
  {
    rank: 6,
    name: 'Composio',
    href: 'https://composio.dev/',
    verdict:
      'Composio connects an agent to email and other apps through a managed MCP gateway.',
    price: 'Free: up to 3 members and 10,000 tool calls a month, with $2 of credit once. Standard, listed as coming soon, is $18 per seat a month with 10,000 tool calls per seat, then $0.005 a call. Enterprise is priced on request.',
    pros: [
      'One gateway and one auth layer for Gmail, Outlook, Salesforce, Linear, Slack, GitHub and 2,000+ more.',
      'A free tier sized in tool calls, if that is your unit.',
      'Its own guide installs it from the ChatGPT plugin directory.',
    ],
    cons: [
      'We found no generic IMAP toolkit in its catalogue, so a mailbox at a small host or iCloud is not obviously covered.',
      `Message storage and data residency are ${NOT_STATED.toLowerCase()} for the free plan; the coming Standard plan lists zero data retention.`,
    ],
    bestFor: 'Agents where email is one tool among many and you are already building on an SDK.',
  },
  {
    rank: 7,
    shortName: 'Provider-run servers',
    name: 'Your mail provider\'s own MCP server',
    href: 'https://www.fastmail.help/hc/en-us/articles/15869557281295',
    verdict:
      'Some providers now run their own: Fastmail, Zoho Mail, Hostinger Mail, and Google for Gmail. Each reaches only that provider\'s mailboxes, and each is free to try if you already use it.',
    price: 'Zoho says its MCP is free on free and paid Zoho Mail plans; Hostinger includes it on every plan; Fastmail and Google state no separate price.',
    pros: [
      'Fastmail (api.fastmail.com/mcp): separate read, write and send access levels, across mail, contacts and calendars.',
      'Zoho Mail: send, reply, labels, flags and folders over OAuth 2.0. Hostinger Mail: read, send and search with an API key.',
      'Google\'s Gmail MCP server now lists send, reply and forward tools next to search, drafts and labels.',
      'Run by the company that already holds your mail, so no third party joins the chain.',
    ],
    cons: [
      'One provider each. If you have a Fastmail and an iCloud mailbox, that is two setups, and we found no official server from Apple or Yahoo.',
      'Google\'s Gmail MCP server needs your own Google Cloud project and OAuth client, and its page says Claude needs a paid plan for it.',
      'Fastmail\'s does not reach attachments, and in Claude it connects one Fastmail account only.',
    ],
    bestFor: 'People whose mail lives with one of those providers and nowhere else.',
    linkLabel: 'Fastmail\'s MCP help article',
  },
  {
    rank: 8,
    name: 'Wh1isper/mcp-email-server',
    href: 'https://github.com/Wh1isper/mcp-email-server',
    verdict:
      'A local IMAP and SMTP server for multiple accounts. Install it with uvx and configure each mailbox in a local interface.',
    price: 'Free and BSD-3-Clause. You pay for the machine it runs on.',
    pros: [
      'Multi-account, on Windows, macOS and Linux, with no hosted party in the path.',
      'Since 1.11.0, per-account permission classes (draft, organize, delete, send, append), and an empty list makes an account read-only.',
      'You can restrict outbound mail to a list of permitted recipients.',
    ],
    cons: [
      'Single user, single machine. A second device means setting it up again.',
      'Long-lived mailbox credentials on the machine it runs on, and no human approval step before a send.',
    ],
    bestFor: 'One person, one machine, managing their own credentials. Often still listed under its old path, ai-zerolab/mcp-email-server.',
  },
  {
    rank: 9,
    name: 'codefuturist/email-mcp',
    href: 'https://github.com/codefuturist/email-mcp',
    verdict:
      'Schedule email, apply rules to incoming messages and extract calendar invitations over stdio or Streamable HTTP.',
    price: 'Free and LGPL-3.0, on npm as @codefuturist/email-mcp.',
    pros: [
      'Supports local Calendar event lookup on macOS.',
      'Experimental OAuth2 for Gmail and Microsoft 365, not just app passwords.',
      'Can run as a networked Streamable HTTP server as well as locally.',
    ],
    cons: [
      'Attachment downloads are capped at 5 MB.',
      'The feature surface is the configuration burden. Expect to spend time on it.',
    ],
    bestFor: 'Self-hosters who want everything and will read the README to get it.',
  },
  {
    rank: 10,
    name: 'Hypermail MCP',
    href: 'https://github.com/hypersimple-ch/hypermail-mcp',
    verdict:
      'A self-hosted server that reaches Gmail through the Gmail API with a Google sign-in, Outlook and Microsoft 365 through Microsoft Graph, and anything else over IMAP and SMTP, run over stdio or HTTP.',
    price: 'Free and MIT, on npm as hypermail-mcp, or as a Docker image.',
    pros: [
      'Google and Microsoft sign-in for Gmail and Outlook, rather than app passwords, without a hosted party: its publisher runs no hosting or token storage.',
      'Tools can be switched on or off for the whole server.',
    ],
    cons: [
      'Its HTTP mode has no built-in authentication, so it needs a private network or an authenticated proxy in front.',
      'No approval step of its own: confirming a send is left to your AI app, and the tool filters apply to every user alike.',
    ],
    bestFor: 'Self-hosters who want Gmail and Outlook sign-in on their own machine.',
  },
  {
    rank: 11,
    name: 'Single-provider servers you run yourself',
    href: 'https://github.com/Softeria/ms-365-mcp-server',
    verdict:
      'Two open source projects cover one ecosystem each in depth: Softeria/ms-365-mcp-server for Microsoft 365 over Microsoft Graph, and taylorwilsdon/google_workspace_mcp for Gmail and the rest of Google Workspace.',
    price: 'Both free and MIT. You run them, and the Google one needs your own Google Cloud OAuth client.',
    pros: [
      'Mail sits next to calendar, files and the rest of that suite in one server.',
      'Both have a read-only switch and ways to limit the tools they expose; both can run as a remote Streamable HTTP server.',
      'Microsoft or Google sign-in, with no third party holding your tokens.',
    ],
    cons: [
      'One provider each, so a Yahoo or iCloud mailbox needs another server.',
      'No human approval step on the server; confirming a send is up to your AI app.',
    ],
    bestFor: 'Developers who live in Microsoft 365 or Google Workspace and want more of the suite than mail.',
    linkLabel: 'Softeria/ms-365-mcp-server on GitHub',
  },
  {
    rank: 12,
    shortName: 'Built-in connectors',
    name: 'Built-in Claude and ChatGPT connectors',
    href: 'https://support.claude.com/en/articles/10166901-use-google-workspace-connectors',
    verdict:
      'Claude\'s Gmail connector sends, replies and forwards, and by default asks for your approval before each. ChatGPT\'s Gmail and Outlook apps can draft and send on its paid plans.',
    price: 'Included with that vendor\'s app.',
    pros: [
      'Nothing to install, configure or pay for separately.',
      'Claude\'s Gmail connector sends with an approval prompt in front of it, outside Auto mode, and can open attachments up to about 12 MB when code execution and file creation are enabled.',
    ],
    cons: [
      'It only works inside that one vendor\'s app. Your setup does not move to Cursor, to an SDK agent, or to the next model you try.',
      'Coverage is the provider list that vendor chose, mainly Gmail and Microsoft 365, not every mailbox you own. ChatGPT sends from Gmail and Outlook on Plus, Pro, Business and Enterprise only, on the web.',
    ],
    bestFor: 'People with one AI app and one mainstream mailbox, who expect that to stay true.',
    // "Visit Built-in Claude and ChatGPT connectors" is not a sentence. This
    // entry is a category rather than a product, so its outbound link names the
    // page it actually goes to.
    linkLabel: "Claude's Gmail connector help",
    moreHref: '/native-connectors-vs-mcp',
    moreLabel: 'Native connectors vs MCP, in full',
  },
];

/** Column headings for the summary table, in order. */
export const columns = [
  { key: 'us', label: 'MCPEmails', featured: true },
  { key: 'mailboxmcp', label: 'Mailbox MCP', featured: false },
  { key: 'anymailmcp', label: 'anymailmcp', featured: false },
  { key: 'mailmcp', label: 'MailMCP', featured: false },
  { key: 'andock', label: 'Andock', featured: false },
  { key: 'selfhosted', label: 'Self-hosted', featured: false },
];

export const tableSub = 'Compare five hosted email services with self-hosting. An email action and an MCP call can cover different amounts of work.';

/**
 * The summary table. Short cells on purpose: the detail is in `entries`, and a
 * table nobody can scan is a table nobody reads.
 *
 * `us` cells are verifiable from this repository: see rule 8.
 */
export const rows = [
  {
    label: 'Billed per',
    us: 'Plan, with inboxes included. Business includes 10 mailboxes and unlimited people, then $3/mo per extra mailbox.',
    mailboxmcp: 'Mailbox, plus optional Team Access per account.',
    anymailmcp: 'Account (up to 5 mailboxes), or company domain on Team.',
    mailmcp: 'Mailbox, with discounts from the 5th.',
    andock: 'Nothing. Free.',
    selfhosted: 'Nothing. Your own machine.',
  },
  {
    label: 'Free tier',
    us: '1 inbox, 150 email actions a month, first 3 days uncounted.',
    mailboxmcp: '5 calls per mailbox in any 24 hours.',
    anymailmcp: '1 mailbox, 15 calls a day, 45 a week, 150 a month.',
    mailmcp: '1 mailbox, 5 MCP calls a day.',
    andock: 'Free, 1 mailbox per account.',
    selfhosted: 'Unlimited.',
  },
  {
    label: 'Cheapest paid',
    us: '$9/mo or $86.40/yr for 3 inboxes.',
    mailboxmcp: 'GBP 34.99 + VAT/yr per mailbox. Annual only.',
    anymailmcp: 'EUR 4.99/mo excl. VAT for up to 5 mailboxes.',
    mailmcp: 'EUR 7.99/mailbox/mo, or EUR 1.99/mo on 24 months.',
    andock: 'No paid plan.',
    selfhosted: 'No licence fee.',
  },
  {
    label: 'Gmail by Google sign-in',
    us: 'App password by default. Limited sign-in on Pro and Business.',
    mailboxmcp: 'No. App password.',
    anymailmcp: NOT_STATED,
    mailmcp: NOT_STATED,
    andock: 'No Gmail.',
    selfhosted: 'Hypermail, google_workspace_mcp.',
  },
  {
    label: 'Outlook and Microsoft 365 by Microsoft sign-in',
    us: true,
    mailboxmcp: true,
    anymailmcp: 'Not listed on its providers page.',
    mailmcp: 'Outlook listed as IMAP. Sign-in not mentioned.',
    andock: 'No Microsoft 365.',
    selfhosted: 'Hypermail, ms-365-mcp-server.',
  },
  {
    label: 'IMAP mailboxes',
    us: true,
    mailboxmcp: true,
    anymailmcp: true,
    mailmcp: true,
    andock: 'Listed providers, one per account.',
    selfhosted: true,
  },
  {
    label: 'Read attachments',
    us: 'Extract text from PDFs, Office files and archives. Scans need a client that displays images.',
    mailboxmcp: 'PDFs, Office files and images.',
    anymailmcp: 'Download files up to 25 MB.',
    mailmcp: 'PDFs, Office files and images.',
    andock: NOT_STATED,
    selfhosted: 'Varies. codefuturist caps downloads at 5 MB.',
  },
  {
    label: 'Permission levels',
    us: '9 application permissions. Separate calendar and address book access.',
    mailboxmcp: 'Read only, draft and file, or send and delete.',
    anymailmcp: 'Read-only, read and organize, or full, per mailbox.',
    mailmcp: 'Read-only, drafts only or full per mailbox.',
    andock: 'Read only, drafts, or full. No delete.',
    selfhosted: 'Wh1isper: per-account classes.',
  },
  {
    label: 'Send held on the server for approval',
    us: 'Optional per inbox on every plan.',
    mailboxmcp: 'No. Your AI app confirms.',
    anymailmcp: NOT_STATED,
    mailmcp: 'Scheduled sends reviewable; nothing stated for others.',
    andock: 'Yes, on its site, on by default.',
    selfhosted: 'Depends on the project.',
  },
  {
    label: 'Message content stored',
    us: 'Live reads. Some features retain content or metadata. See the storage FAQ.',
    mailboxmcp: 'No, per their security page.',
    anymailmcp: 'No. Opt-in watch keeps headers 7 days.',
    mailmcp: 'No. Scheduled mail until it sends.',
    andock: 'No. Mail awaiting approval until it goes.',
    selfhosted: 'Depends on the server, logs and AI client.',
  },
  {
    label: 'Where it runs',
    us: 'Storage in Stockholm. Mail processed live in Frankfurt (EU).',
    mailboxmcp: 'London, UK. Cyber Essentials.',
    anymailmcp: 'European Union.',
    mailmcp: 'France, on an ISO 27001 certified host.',
    andock: 'Cloudflare, near where you first use it.',
    selfhosted: 'Wherever you put it.',
  },
  {
    label: 'Calendar access',
    us: 'Google Calendar, Outlook and CalDAV calendars, including iCloud.',
    mailboxmcp: 'Microsoft 365, Exchange, Google Calendar and CalDAV.',
    anymailmcp: 'CalDAV.',
    mailmcp: 'CalDAV on Pro.',
    andock: 'Where the provider offers it.',
    selfhosted: 'Varies by project and operating system.',
  },
  {
    label: 'Scheduling',
    us: 'Share busy times or event details. On Google Calendar, approve changes to events without guests before your assistant applies them.',
    mailboxmcp: 'Check availability, book and RSVP.',
    anymailmcp: 'List, create, change and delete events.',
    mailmcp: 'Calendar tools on Pro.',
    andock: 'Find slots and add appointments without inviting guests.',
    selfhosted: 'Microsoft 365 and Google Workspace servers cover their own calendars.',
  },
  {
    label: 'Contact lookup',
    us: 'Recent correspondents and connected address books, including saved Google Contacts (read-only).',
    mailboxmcp: 'Outlook contacts and CardDAV.',
    anymailmcp: 'CardDAV search and editing.',
    mailmcp: NOT_STATED,
    andock: 'Provider contacts where supported.',
    selfhosted: 'Varies by project.',
  },
  {
    label: 'In the ChatGPT plugin directory',
    us: 'Listed, as Any Mailbox.',
    mailboxmcp: 'Listed.',
    anymailmcp: NOT_STATED,
    mailmcp: 'Its guide adds it in Developer mode.',
    andock: 'Its guide links to the plugin.',
    selfhosted: 'No. Added by hand.',
  },
  {
    label: 'Run the same code yourself',
    us: 'Yes. AGPL-3.0, Docker Compose.',
    mailboxmcp: NOT_STATED,
    anymailmcp: NOT_STATED,
    mailmcp: NOT_STATED,
    andock: 'Its skills are MIT. Service licensing is not stated.',
    selfhosted: 'That is the whole proposition.',
  },
];

export const tableFootnote = `"${NOT_STATED}" means the pages we read did not answer that question, not that the capability is missing. Tool counts are absent on purpose: every server groups its tools differently, so a bigger number is not a better server.`;

export const scheduling = {
  title: 'Which MCP servers work with both email and calendars?',
  text: 'MCPEmails, Mailbox MCP and anymailmcp support email and compatible CalDAV calendars. MailMCP includes CalDAV on Pro. For a Fastmail inbox and calendar, try Fastmail’s own server.',
  example: 'In MCPEmails, connect Google Calendar and Google Contacts separately from Gmail. Share only busy times from a personal calendar to suggest openings in a work reply. Checking availability leaves the slot open.',
  calendar: 'Calendar setup',
  contacts: 'Contacts setup',
};

export const faq = {
  title: 'Before you pick one',
  sub: 'Start with the mailbox you already use and the actions you want to allow.',
  items: [
    {
      q: 'Which email MCP server is best?',
      a: 'Our pick is MCPEmails for searching mail, reading attachments and drafting replies across providers. For a single Gmail account in one AI app, try its built-in connector first. For several IMAP accounts on a budget, compare anymailmcp. For a local server, start with Wh1isper/mcp-email-server.',
    },
    {
      q: 'How do I connect Yahoo Mail, iCloud or a custom domain to ChatGPT or Claude?',
      a: 'For Yahoo or iCloud, create an app password with your provider. For a custom domain, get the IMAP and SMTP settings from your mail host. Connect the mailbox in MCPEmails. In ChatGPT, install Any Mailbox and connect it. In Claude, add https://mcpemails.com/api/mcp as a custom connector. Select the inbox and start with read-only access.',
      links: [['Yahoo Mail', '/connect/yahoo'], ['iCloud Mail', '/connect/icloud'], ['IMAP setup', '/connect/imap']],
    },
    {
      q: 'Can an MCP server send email with SMTP?',
      a: 'Yes. For a typical custom domain, the server uses IMAP to read and organize messages and SMTP to send them. MCPEmails also offers receive-only setup if you have no SMTP account. For Outlook or Microsoft 365, choose Microsoft sign-in instead.',
    },
    {
      q: 'Can I search several mailboxes at once?',
      a: 'Personal connects up to three inboxes that you can search individually. Pro and Business let you run one search across the inboxes you have shared with that connection. Choose the sending inbox before drafting a reply.',
    },
    {
      q: 'Which services can I install from the ChatGPT plugin directory?',
      a: 'Look for Any Mailbox by MCPEmails. Mailbox MCP is also listed. Andock and Composio link to installation instructions for their plugins. Connecting a plugin and granting access to an inbox are separate steps.',
      links: [['ChatGPT setup', '/docs/chatgpt']],
    },
    {
      q: 'When is a paid plan worth it?',
      a: 'A single inbox with occasional searches may fit the free plan. Compare the price for your actual mailbox count and check the daily limits. MCPEmails Personal includes three inboxes and unlimited email actions subject to fair use. Pro adds search across inboxes, follow-up reminders and snoozing.',
      links: [['Current plans and offers', '/pricing']],
    },
    {
      q: 'Does my provider have its own MCP server?',
      a: 'Fastmail, Zoho Mail and Hostinger Mail offer their own. Google documents a Gmail MCP server that requires a Google Cloud project. If all your mail is with one provider, check its server first.',
    },
    {
      q: 'What about Nylas, AgentMail or sending APIs?',
      a: 'Nylas connects mailboxes to a developer account. AgentMail creates inboxes for agents. A sending API can deliver mail from an application. For reading and replying to messages in an existing inbox, check that the server supports mailbox access too.',
    },
    {
      q: 'Does my AI assistant get my mailbox password?',
      a: 'Your assistant authorizes access to MCPEmails separately. Microsoft, Fastmail and Zoho offer provider sign-in. Gmail uses an app password by default, with limited Google sign-in on Pro and Business. Other IMAP hosts may require a mailbox password or an app password. Enter it in MCPEmails and keep it out of chat.',
    },
    {
      q: 'Can I require approval before sending?',
      a: 'Yes. Enable Review before sending on each MCPEmails inbox and pause any rules that skip approval. The server holds those messages for review. Immediate sends and scheduled sends have separate permissions. Choose read-only access for search and reading alone.',
      links: [['Access controls', '/security']],
    },
    {
      q: 'What does MCPEmails store?',
      a: 'MCPEmails fetches messages live and keeps no copy from ordinary reads. Scheduled and held sends retain encrypted content for a limited time. Follow-ups, snoozes and automation logs keep selected message details. Section 2.5 of the privacy policy lists the exceptions and retention periods.',
      links: [['Privacy and retention', '/privacy']],
    },
  ],
};

export const ctaBand = {
  title: 'Try it with your own inbox',
  sub: 'Connect one inbox free, choose read-only access and ask for the three newest subject lines. No card required.',
  ctaPrimary: 'Connect an inbox',
  ctaSecondary: 'Read the docs',
};
