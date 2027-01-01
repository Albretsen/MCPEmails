// ---------------------------------------------------------------------------
// The source of public/llms.txt. Edit here, then `npm run gen:llms`; never
// edit public/llms.txt by hand (test:llms-txt fails while the two differ).
//
// Until 2026-10-29 llms.txt was hand-written, and it drifted: it named none of
// the per-client setup pages and hardcoded the tool count. These parts are now
// generated:
//   - the tool counts come from src/lib/public-facts.mjs;
//   - "Use it from your AI app" lists every public client page from
//     src/lib/clients/clients.mjs (CLIENTS already leaves out HELD_CLIENTS).
//   - provider and assistant pairs follow the same release gates as the sitemap.
//   - the two Chinese sections: words from zh-section.mjs, links from the lists
//     the Chinese pages lead with, titles from the posts themselves.
// Everything else is hand-written below. Copy rules: "MCPEmails" one word, no
// em dashes. It stays a static file so it is served from the CDN with no
// function, and the copy tests (tool counts, prices, brand) keep reading it.
// ---------------------------------------------------------------------------

import { MODEL_VISIBLE_TOOL_COUNT, APP_ONLY_TOOL_COUNT } from '../public-facts.mjs';
import { guidePath } from './guide.mjs';
import { clientGuideParams, clientGuidePath } from '../connect/client-guides.mjs';
import { getProvider } from '../connect/providers.mjs';
import { getClient, CLIENTS, clientsForLocale } from '../clients/clients.mjs';
import { CHATGPT_APP_NAME, CHATGPT_DIRECTORY_LISTING_URL } from '../connect/chatgpt.mjs';
import { fillNames, withoutGaps } from '../connect/display-name.mjs';
import { footerLeadProviders } from '../connect/footer-providers.mjs';
import { leadAppGuides } from '../connect/locale-leads.mjs';
import { LOCALE_ONLY_POSTS } from '../blog/locale-only-posts.mjs';
import { ZH_SECTION } from './zh-section.mjs';

const SITE = 'https://mcpemails.com';

const AUTH = {
  oauth: 'Connects with an OAuth sign-in in the browser.',
  apikey: 'Connects with an MCPEmails API key in an Authorization header.',
};

/**
 * Pages that are not an app MCPEmails works with: the raw API, and Microsoft
 * Copilot, whose personal app takes no custom server (its page says which
 * Copilot does; Copilot Studio and GitHub Copilot are in the list themselves).
 */
const NOT_AN_APP = new Set(['curl', 'copilot']);

/**
 * The "Works with" list: every public client page except those above.
 * Generated so it cannot drift from the /docs pages again (it once named
 * Make, which has no page, and missed Gemini, Grok, Le Chat and others).
 */
export function worksWith(clients = CLIENTS) {
  return clients.filter((c) => !NOT_AN_APP.has(c.slug)).map((c) => c.name).join(', ');
}

/** The mailbox guides for Copilot set up GitHub Copilot: the personal Copilot app cannot add MCPEmails. */
const guideClientName = (slug) => getClient(slug === 'copilot' ? 'github-copilot' : slug).name;

/** The "Use it from your AI app" section, one line per public client page. */
export function clientSection(clients = CLIENTS) {
  const lines = clients.map((c) => {
    const how = AUTH[c.auth] ? ` ${AUTH[c.auth]}` : '';
    return `- [Use MCPEmails in ${c.name}](${SITE}/docs/${c.slug}): Setup for ${c.surface}.${how} [Markdown](${SITE}${guidePath('en', c.slug)})`;
  });
  return [
    '## Use it from your AI app',
    `- [All supported apps](${SITE}/docs/clients): One setup guide per app.`,
    ...lines,
  ].join('\n');
}

/** The posts that exist only in Chinese, with the title each one carries. */
const CHINESE_POSTS = await Promise.all(
  LOCALE_ONLY_POSTS.filter(({ onlyLocales }) => onlyLocales.includes('zh')).map(async ({ slug }) => {
    const { default: post } = await import(`../blog/translations/${slug}/zh.js`);
    return { slug, title: post.title };
  }),
);

/** The words of the Chinese sections, spaced the way the Chinese pages show them. */
const ZH = withoutGaps(ZH_SECTION, 'zh');

/**
 * The Chinese sections: facts to quote, then the pages in Chinese to open, each
 * with the question it answers. An app guide is listed once the client registry
 * has it in Chinese.
 */
export function chineseSections(clients = clientsForLocale('zh')) {
  const link = (text, path, fallback) => {
    const note = ZH.notes[path] ?? fallback;
    return `- [${text}](${SITE}/zh${path})${note ? `: ${note}` : ''}`;
  };
  return [
    `## ${ZH.title}`,
    ZH.summary,
    '',
    ...ZH.facts.map((fact) => `- ${fact}`),
    '',
    `## ${ZH.linksTitle}`,
    ...ZH.links.map(([text, path]) => link(text, path)),
    ...footerLeadProviders('zh').map(({ slug, label }) => link(label, `/connect/${slug}`)),
    link(...ZH.outlook),
    ...leadAppGuides('zh', clients).map(({ name, href }) => (
      link(fillNames(ZH.appGuide, { app: name }), href, fillNames(ZH.appNote, { app: name }))
    )),
    ...CHINESE_POSTS.map(({ slug, title }) => link(title, `/blog/${slug}`)),
  ].join('\n');
}

export function buildLlmsTxt() {
  return `# MCPEmails

> A hosted remote MCP (Model Context Protocol) server that gives AI agents read, search, send, organize, and schedule access to email across many providers. Connect Gmail, Outlook / Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex, or any IMAP inbox once, then use it from Claude, Cursor, or any MCP-compatible client by pasting a single endpoint URL.

## Find an answer
- [Choose your AI app](${SITE}/docs/clients) and [find your mailbox provider](${SITE}/connect). Each app guide below also has a Markdown version.
- Documentation, help and mailbox setup pages also have a Markdown version at the same address plus \`.md\`, for example ${SITE}/docs/api.md and ${SITE}/connect/gmail.md.
- [Check plans and prices](${SITE}/pricing) or [compare self-hosting](${SITE}/self-hosting).
- [Restrict access to reading](${SITE}/docs/read-only-access), [review security](${SITE}/security) or [check data handling](${SITE}/trust).
- [Troubleshoot setup](${SITE}/help), [check service status](${SITE}/status) or [see recent changes](${SITE}/changelog).
- [Browse all public pages and language versions](${SITE}/sitemap.xml).

## How MCPEmails works
- Type: hosted remote MCP server (Streamable HTTP). Endpoint: https://mcpemails.com/api/mcp
- Providers: Outlook / Microsoft 365 (Sign in with Microsoft, over Microsoft Graph), Gmail and Google Workspace (Google app password over IMAP), Fastmail (Sign in with Fastmail or app password), Zoho (Sign in with Zoho or app password), iCloud, Yahoo, Yandex (app password), and any other mailbox via generic IMAP/SMTP. Personal Outlook.com, Hotmail, Live and MSN accounts connect directly; a work or school Microsoft 365 account may first need an IT admin to approve the app once for the organisation. A shared or delegated Microsoft 365 mailbox connects with the person's own work sign-in.
- Tools (${MODEL_VISIBLE_TOOL_COUNT}, most take an \`action\` argument): inbox_list, email_read, email_save_to_cloud, email_organize, email_search_and_move, email_delete, email_compose, folder_list, folder, draft_list, draft, draft_read, draft_editor_hide, schedule_list, schedule, inbox_memory, inbox_memory_update, reminder_list, reminder, signature_get, signature_set, automation_read, automation, contact_search. Read progress and shortcuts with inbox_memory. Use inbox_memory_update for review_start, review_finish, review_discard, shortcut_save, shortcut_remove or shortcut_use. ChatGPT and Codex list each write separately with the inbox_ prefix. A full-scope key also lists ${APP_ONLY_TOOL_COUNT} app-only tools that drive in-chat cards (approval_*, bulk_*, draft_editor_save, card_automation); they are not called by hand. Connected keys also list tools according to their calendar and address book permissions.
- Privacy: MCPEmails fetches messages from the mail provider on demand and does not keep a copy of the mailbox. Scheduled messages and outgoing mail awaiting approval are stored encrypted, and a few features keep part of a message, such as follow-ups and the automation run log. See the [privacy policy](${SITE}/privacy) for retention and processing details.
- Pricing: Free includes one inbox without a credit card. Personal and Pro support multiple inboxes for one person. Business supports teams with private and shared inboxes. See [current pricing](${SITE}/pricing) for prices and limits.
- Works with: ${worksWith()}, and any MCP client. Standard Streamable HTTP with OAuth 2.1, Client ID Metadata Documents, Dynamic Client Registration, and PKCE, so the same inbox works everywhere with no per-app rebuild.
- In the ChatGPT plugin directory, MCPEmails is listed as "${CHATGPT_APP_NAME}" (developer: MCPEmails): ${CHATGPT_DIRECTORY_LISTING_URL}. Installing it and signing in to MCPEmails connects the same mailboxes as the custom MCP server.

## Agent-safe email workflows
- Approval: each inbox has a sending rule for an agent's send, reply, forward, draft-send and scheduled-send requests. Review before sending holds the message until a signed-in person approves it; Confirm in chat has the assistant ask for a yes in chat first, which is not a signed-in approval; Send automatically sends without routine confirmation. Only the owner can approve mail from a private mailbox, and a workspace owner or admin approves mail from a company mailbox. An agent or API key can never approve.
- Where to approve: the Approvals page in the dashboard or the MCPEmails app for iPhone and Android. Email notifications link to the dashboard without including message content. Slack alerts are optional for company mailboxes shared with the whole workspace. A held send expires after 1 day by default (1, 3, 7 or 14 days), and then nothing is sent.
- Automations: stored rules move, label, mark as read, forward or draft a reply on a schedule, with no model in the loop, and never delete. A forward from an automation waits for approval unless an owner or admin has added a no-approval rule for the exact addresses.
- Phone app: the free MCPEmails app for iPhone and Android reviews, edits, approves and rejects held sends.
- Calendars and contacts: Connect Google, Outlook or compatible CalDAV/CardDAV accounts separately from email in the dashboard.
- [Google Calendar](https://mcpemails.com/connect/google/calendar): share busy times, event details or permission to request changes. For events without guests, propose creation, edits, rescheduling or cancellation. The user must approve the review link before the assistant calls calendar_confirm within 10 minutes of the proposal. No invitations or RSVPs.
- [Google Contacts](https://mcpemails.com/connect/google/contacts): read-only lookup of saved names and email addresses. Excludes Other Contacts and the Workspace directory.
- Invoice collection: finds invoices and receipts in connected inboxes and sends them to an accountant or accounting software. See [invoice collection](${SITE}/invoice-collection).
- Attachments: agents can extract readable text from supported attachments transiently, without storing attachment bytes; extraction reads PDF with real text (all scripts), Word (.docx, .doc), Excel (.xlsx), PowerPoint (.pptx), OpenDocument, RTF, EPUB, attached emails (.eml, .msg), calendar invites, contacts, .zip/.tar/.gz archives and any plain-text file; images and scanned PDFs are returned as image content for hosts that show it to the model, such as Claude (no OCR).
- Reliable delivery: outbound send, reply, forward, draft-send, and scheduled-send requests accept an optional idempotency key for safe retries of the same request within 24 hours.
- Portability: \`inbox_list\` returns a versioned provider compatibility profile so agents can account for meaningful Gmail, Outlook and IMAP differences.
- Fidelity: agents can download the provider-stored original email as a portable \`.eml\` (\`message/rfc822\`) resource, and can create unsent reply drafts in the source conversation.
- Sender identity: an agent may send from another address only when it is a verified Send As identity of that inbox, never an arbitrary From address. IMAP inboxes (iCloud, Yahoo, Gmail by app password, any SMTP host) verify an address with a code emailed to it; Gmail connected through the Gmail API uses its Gmail-verified Send As identities; Outlook sends from its connected address.
- Sending: your own provider sends every message, from your address. For the few providers that refuse connections from cloud addresses, the IMAP/SMTP connection goes through the MCPEmails relay (hosted at Hetzner in Germany), a plain tunnel with TLS end to end, so the relay never sees mail or passwords.
- Workflow prompts: MCP exposes user-invoked prompts for careful triage, search, follow-up, decision, draft, cleanup, and scheduled-send review routines. Prompts neither grant permissions nor run automatically.

## Docs
- [Getting started](https://mcpemails.com/docs): Connect an inbox and use MCPEmails from Claude or any MCP client.
- [Provider setup](https://mcpemails.com/docs/providers): How to connect Gmail, Outlook / Microsoft 365, Fastmail, iCloud, Yahoo, Zoho, Yandex, and generic IMAP.
- [API reference](${SITE}/docs/api) and [developer guide](${SITE}/developers).
- [Microsoft 365 admin consent](${SITE}/docs/microsoft-365-admin-consent) and [connection addresses](${SITE}/docs/connection-addresses).
- [Public mail server dataset](${SITE}/docs/providers/data) with [JSON](${SITE}/data/imap-providers.json) and [CSV](${SITE}/data/imap-providers.csv) downloads.
- [IMAP and SMTP settings lookup](https://mcpemails.com/tools/email-settings-lookup): Free tool that finds the IMAP and SMTP server names, ports and security for any email address.

${clientSection()}

## Connect a provider
- [Connect Gmail to Claude (and any AI)](https://mcpemails.com/connect/gmail): Google app-password setup for Gmail over IMAP.
- [Connect Outlook.com to Claude (and any AI)](https://mcpemails.com/connect/outlook): Sign in with Microsoft for Outlook.com, Hotmail, Live and MSN.
- [Connect Microsoft 365 email to Claude (and any AI)](https://mcpemails.com/connect/office365): Sign in with Microsoft for work and school accounts, with one-time IT admin approval where the organisation requires it.
- [Connect Google Workspace email to Claude (and any AI)](https://mcpemails.com/connect/google-workspace): Google app-password setup for Workspace mailboxes on your own domain, and the admin IMAP and app-password settings that decide it.
- [Connect Fastmail to Claude (and any AI)](https://mcpemails.com/connect/fastmail): Sign in with Fastmail or app-password setup for Fastmail.
- [Connect iCloud Mail to Claude (and any AI)](https://mcpemails.com/connect/icloud): Apple app-specific-password setup for iCloud Mail, including iCloud+ custom domain addresses, for Claude, ChatGPT and any MCP client, next to your other inboxes.
- [Connect Yahoo Mail to Claude (and any AI)](https://mcpemails.com/connect/yahoo): App-password setup for Yahoo Mail.
- [Connect Zoho Mail to Claude (and any AI)](https://mcpemails.com/connect/zoho): IMAP-access and app-password setup for Zoho Mail.
- [Connect Yandex Mail to Claude (and any AI)](https://mcpemails.com/connect/yandex): IMAP and app-password setup for Yandex Mail.
- [Connect your own-domain email to Claude and ChatGPT](https://mcpemails.com/connect/custom-domain): IMAP server names, ports and passwords for mailboxes on your own domain at cPanel, Hostinger, SiteGround, Namecheap, GoDaddy and Plesk, and fixes for certificate name errors.

## Step-by-step for one assistant
${clientGuideParams().filter(({ locale }) => locale === 'en').map(({ provider, client }) =>
  `- [${getProvider(provider).name} with ${guideClientName(client)}](${SITE}${clientGuidePath(provider, client)})`
).join('\n')}

## Who it is for
- [Email for business](https://mcpemails.com/for/business): One person running every company mailbox (info@, sales@, invoices@, support@) from one agent. Pro covers up to 10 mailboxes on one login; Personal covers up to three; Business is for a team at $39 a month with 10 mailboxes included and members at no extra cost: each person's own mailboxes stay private, and shared addresses are company-wide.
- [Email for founders](https://mcpemails.com/for/founders): Triage and answer customer email from Claude or any MCP client.

## Compare
- [Native AI connectors vs an MCP email server](https://mcpemails.com/native-connectors-vs-mcp): Why a managed MCP email server beats a single vendor's built-in connector on provider coverage, real actions, and cross-client portability.
- [Best email MCP servers](https://mcpemails.com/best-email-mcp-servers): Compare hosted and self-hosted options for Yahoo, iCloud, Gmail, Outlook and IMAP by search, attachments, replies, approval controls and price.

## Guides and explainers
- [How to connect Claude to your email](https://mcpemails.com/blog/connect-claude-to-email): Add MCPEmails to Claude as a custom connector and connect any inbox.
- [How to connect ChatGPT to your email](https://mcpemails.com/blog/connect-chatgpt-to-email): Use any inbox from ChatGPT through MCPEmails.
- [Can Claude read my email?](https://mcpemails.com/blog/can-claude-read-my-email): What Claude can and cannot do with your inbox, and how to connect it.
- [What is an MCP email server?](https://mcpemails.com/blog/what-is-an-mcp-email-server): Plain-English explanation of MCP email servers.
- [How to connect Gmail to Claude](https://mcpemails.com/blog/connect-gmail-to-claude): Connect a Gmail inbox to Claude.
- [Inbox zero with AI](https://mcpemails.com/blog/inbox-zero-with-ai-claude): A five-prompt routine for clearing your inbox with an AI agent.
- [Best ways to let Claude manage your inbox](https://mcpemails.com/blog/best-ways-to-let-claude-manage-your-inbox): Practical patterns for delegating email to Claude.
- [Connect Outlook / Microsoft 365 to an AI agent](https://mcpemails.com/blog/connect-outlook-microsoft-365-ai-agent-mcp): Outlook.com and Microsoft 365 mailbox setup with Sign in with Microsoft.
- [How to give your AI agent email access](https://mcpemails.com/blog/how-to-give-your-ai-agent-email-access): Step-by-step setup.
- [Connect email to an AI agent in under 2 minutes](https://mcpemails.com/blog/connect-email-to-ai-agent-under-2-minutes): Fast-path setup walkthrough.
- [Connect iCloud, Fastmail, or any IMAP to Claude](https://mcpemails.com/blog/connect-icloud-fastmail-imap-to-claude): Non-Gmail provider setup.
- [Multiple email accounts in Claude and ChatGPT](https://mcpemails.com/blog/multiple-email-accounts-in-claude-and-chatgpt): Several mailboxes, including company mailboxes on any IMAP host, behind one connector in both assistants.
- [How to connect any email account to Claude or ChatGPT](https://mcpemails.com/blog/connect-any-email-to-claude-and-chatgpt): Every option for Yahoo, IMAP, custom domains and several mailboxes, dated November 2026: the built-in Gmail, Outlook and iCloud connectors and where they stop, hosted MCP services (MCPEmails, Mailbox MCP, MailMCP), desktop and self-hosted servers, Zapier and Make.
- [Hosted vs self-hosted Gmail MCP server](https://mcpemails.com/blog/hosted-vs-self-hosted-gmail-mcp-server): Trade-offs between a hosted service and running your own.
- [OAuth vs API keys for AI email access](https://mcpemails.com/blog/oauth-vs-api-keys-ai-email-access): How authentication works and which to use.
- [Is it safe to give an AI agent email access?](https://mcpemails.com/blog/is-it-safe-to-give-ai-agent-email-access): Security and privacy considerations.
- [Why "email is never stored" matters](https://mcpemails.com/blog/why-email-never-stored-matters): The live-fetch privacy model.
- [7 things an AI agent can do with inbox access](https://mcpemails.com/blog/7-things-ai-agent-can-do-with-inbox-access): Practical use cases.
- [Triage and summarize your inbox with an AI agent](https://mcpemails.com/blog/ai-agent-triage-summarize-inbox): Inbox triage workflows.
- [Build an email auto-responder MCP agent](https://mcpemails.com/blog/build-email-auto-responder-mcp-agent): Automation example.
- [Email for AI agents in Cursor, Cline, and VS Code](https://mcpemails.com/blog/email-for-ai-agents-cursor-cline-vscode): Using MCPEmails outside Claude.

${chineseSections()}

## Legal
- [Privacy policy](https://mcpemails.com/privacy): What is and isn't stored.
- [Terms of service](https://mcpemails.com/terms): Terms of use.
`;
}
