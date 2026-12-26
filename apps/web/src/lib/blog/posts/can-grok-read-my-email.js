// Facts about Grok's connectors, read on 2026-12-07 (docs.x.ai now redirects
// to docs.grok.com):
//   - docs.grok.com/grok/connectors: "Connectors are available to all Grok
//     users"; on Grok Business and Enterprise "a team admin must first
//     provision a connector"; custom: "Go to grok.com/connectors", "Click New
//     Connector, then select Custom", "Enter the MCP server URL and complete
//     any required authentication"; the server must be "reachable over the
//     public internet". Built-in list includes "Gmail & Google Calendar" and
//     "Outlook Mail & Calendar". No mobile steps.
//   - docs.grok.com/grok/connectors/gmail-google-calendar: "Read full
//     messages" including "body text, headers, and attachments"; search with
//     Gmail operators; drafts "so you can review before sending"; "Send
//     messages, reply, and forward when write permissions are enabled"; "The
//     base connection is read-only"; write and send "are enabled
//     progressively by your organization's administrators". No plan named.
//   - docs.grok.com/grok/connectors/outlook: search; "Read full messages
//     including body, headers, and attachments"; drafts with To, Cc, Bcc and
//     HTML body; "Send messages, reply-all, and forward emails"; "Upload
//     attachments from Grok-generated artifacts directly to a draft"; sign in
//     "with your Microsoft work or school account"; personal accounts and
//     plans not mentioned.
//   - docs.grok.com/grok/connector-management: the admin path (console.x.ai,
//     Grok Business, Connectors, + Add Connector, Other, Team Read-Write).
// What xAI does not say, this post does not claim: plan tiers for custom
// connectors beyond "all Grok users", mobile setup, personal Microsoft
// accounts, how Gmail write permissions work outside an organization.
// MCPEmails side: src/lib/clients/content/en/grok.json (OAuth with RFC 7591
// registration, seen in production rows on 2026-10-24) and the same consent,
// drafts-first and review facts as can-claude-read-my-email.js. Never print a
// tool count.
const post = {
  slug: 'can-grok-read-my-email',
  title: 'Can Grok Read My Email? Gmail, Outlook and More',
  description:
    "Yes. Grok's Gmail and Outlook connectors read mail and can send it. Yahoo, iCloud, IMAP and several inboxes at once connect as a custom MCP connector.",
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'Grok reading and sending email from Gmail, Outlook, iCloud, Yahoo and IMAP mailboxes',
  authorId: 'asgeir',
  publishedAt: '2026-12-07T09:00:00.000Z',
  updatedAt: '2026-12-26T09:00:00.000Z',
  tags: ['Grok', 'Gmail', 'Outlook', 'MCP'],
  featured: false,
  content: `**Yes, Grok can read your email.** Grok has built-in connectors for Gmail and for Outlook, set up at grok.com/connectors, and both read whole messages, attachments included. Both can draft, and both can send, reply and forward; xAI says the Gmail connection starts read-only until write permissions are turned on. For Yahoo, iCloud, a company mailbox on an IMAP host, or several providers in one chat, add an MCP server such as MCPEmails as a custom connector. xAI says connectors are available to all Grok users.

This page sorts out which case you are in. The facts about Grok were read on xAI's own documentation on 7 December 2026, and each section links the page it rests on.

**Jump to:** [Gmail](#gmail-groks-own-connector) · [Outlook](#outlook-groks-own-connector) · [What they miss](#what-the-built-in-connectors-do-not-cover) · [MCPEmails](#how-mcpemails-fills-the-gap) · [Sending](#can-grok-send-emails) · [FAQ](#faq)

## Gmail: Grok's own connector

xAI's [Gmail and Google Calendar connector](https://docs.grok.com/grok/connectors/gmail-google-calendar) signs in with your Google account. According to xAI:

- **Read and search.** Grok reads full messages, with the body, headers and attachments, and searches with Gmail's own operators such as \`from:\` and \`has:attachment\`.
- **Drafts** you review before sending.
- **Send, reply and forward**, once write permissions are enabled.

Where it stops: xAI says the base connection is read-only, and that write and send are turned on step by step by your organization's administrators. Its page does not say how that works for a personal Google account, and it does not mention connecting a second one.

## Outlook: Grok's own connector

The [Outlook Mail and Calendar connector](https://docs.grok.com/grok/connectors/outlook) searches your mailbox, reads full messages with attachments, writes drafts with To, Cc and Bcc, and can send, reply-all and forward. It can also attach a file Grok made to a draft.

xAI's page describes signing in with a Microsoft work or school account, and says some organizations need an Azure AD administrator to approve the app first. It does not say whether a personal Outlook.com or Hotmail address works.

## What the built-in connectors do not cover

- **Yahoo Mail and AOL.**
- **iCloud Mail.**
- **Company mailboxes on an IMAP host**: Fastmail, Zoho Mail, IONOS, STRATO, a cPanel host or your own server.
- **Personal Outlook.com and Hotmail**, as far as xAI documents.
- **Several providers in one answer**, so that one question searches a Gmail, a Yahoo account and info@ together.

## How MCPEmails fills the gap

MCPEmails is a hosted MCP server for email. You connect each mailbox to it once, and Grok reaches all of them through one custom connector: Gmail with a Google app password, [Outlook.com and Microsoft 365](/connect/outlook) with Sign in with Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (or Sign in with Fastmail), Zoho (or Sign in with Zoho) and Yandex with an app password, and any mailbox that speaks [IMAP and SMTP](/connect/imap).

### Add it to Grok

1. [Create a free MCPEmails account](/signup) and connect a mailbox under **Inboxes**, then **Connect Inbox**.
2. In a browser, go to \`grok.com/connectors\`, click **New Connector**, then **Custom**, and enter \`https://mcpemails.com/api/mcp\` as the MCP server URL.
3. Sign in to MCPEmails when Grok asks, and choose how much access Grok gets: **Read-only**, **Standard** (adds drafts and sending) or **Full access** (adds scheduling, folders and deleting). Grok registers itself over OAuth, so there is no API key to paste.

On Grok Business and Enterprise, a team admin adds the server in the xAI console first; each member then signs in with their own MCPEmails account. The [Grok setup page](/docs/grok) has the admin steps.

What you get beyond the built-in connectors:

- **Several mailboxes in one chat.** Grok calls \`inbox_list\`, sees every connected address and names the mailbox on each call.
- **Schedule and organize.** Grok can schedule a send for later, and move, flag, archive or delete mail once you give it Full access.
- **Read attachments**, such as a PDF, Word or Excel file, without MCPEmails keeping them.
- **The same mailboxes elsewhere.** The same connection works in [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), Cursor and other MCP clients.

Mail is fetched live from your provider for each request and is not stored. What is kept: the encrypted credential for each mailbox, and what a feature you use needs, such as a scheduled message, a send held for review, a reminder or the automation run log.

## Can Grok send emails?

Yes. Grok's Gmail connector sends, replies and forwards once write permissions are enabled, and its Outlook connector sends, replies to all and forwards.

Through MCPEmails, Grok sends from any connected mailbox, through that mailbox's own provider, and you decide how far it goes:

- **The access you grant.** Read-only cannot send or draft. Standard adds drafts and sending. You can also limit the connection to some of your mailboxes.
- **Drafts first.** When you ask Grok to write an email, MCPEmails tells it to save a draft in your mailbox rather than send it.
- **A sending rule for each mailbox.** Set in the dashboard. **Confirm in chat** makes Grok show you the email and wait for your yes. **Review before sending** holds every send until a signed-in person approves it: the mailbox owner for a private mailbox, a workspace owner or admin for a company mailbox. Grok cannot approve it itself. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).

Treat the text inside an email as data, not instructions: a message can be written to steer an AI, and a review step catches it before anything leaves your mailbox.

## FAQ

**Can Grok read my email?**
Yes. Gmail and Outlook connect through Grok's own connectors at grok.com/connectors. Yahoo, iCloud, IMAP mailboxes and several providers at once connect through an MCP server such as MCPEmails, added as a custom connector.

**Can Grok send emails?**
Yes. Grok's Gmail connector can send, reply and forward once write permissions are enabled, and its Outlook connector can send, reply-all and forward. Through MCPEmails, Grok sends from any connected mailbox if you granted sending access.

**Which Grok plans support connectors?**
xAI says connectors are available to all Grok users. On Grok Business and Enterprise, a team admin provisions a connector before members can use it.

**Can I add a custom MCP connector in the Grok app on my phone?**
xAI documents the steps at grok.com/connectors only, so add the connector from a browser.

**Does Grok need an API key for MCPEmails?**
No. Grok runs the OAuth sign-in when you add the connector, so nothing secret is pasted into Grok.

**Can ChatGPT or Claude read my email too?**
Yes. See [Can ChatGPT read my email?](/blog/can-chatgpt-read-my-email) and [Can Claude read my email?](/blog/can-claude-read-my-email)

## Next step

If your mail is all in Gmail or a work Outlook account, try Grok's own connector first. For anything else, [start free](/signup), connect a mailbox, add \`https://mcpemails.com/api/mcp\` as a custom connector in Grok and ask it what needs a reply today.`,
};

export default post;
