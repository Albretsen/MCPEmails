// Facts about Grok's connectors, read again on 2026-12-26 at docs.grok.com.
// Grok's docs now name the company differently than before, so this post says
// "Grok" and "Grok's docs" and never names the company.
//   - docs.grok.com/grok/connectors: "Connectors are available to all Grok
//     users", custom ones included; on Grok Business and Enterprise "a team
//     admin must first provision a connector"; custom: "Go to
//     grok.com/connectors", "Click New Connector, then select Custom". The
//     form is titled Custom Connector and has Name (required), Server URL,
//     Headers and an Add MCP button; the server must be "reachable over the
//     public internet". Built-in list includes "Gmail & Google Calendar" and
//     "Outlook Mail & Calendar". No steps for the phone apps, and no address
//     parameter that fills in the form.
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
//     plans not mentioned. Write "documented for work or school accounts",
//     never "does not work with Outlook.com".
//   - docs.grok.com/grok/connector-management: the admin path (console.x.ai,
//     Grok Business, Connectors, + Add Connector, Other, Team Read-Write).
//   - docs.grok.com/grok-bot/computer-and-apps: Grok Bot desktop app: Connect
//     apps, Add a custom connector, Name, Type Remote HTTPS, Server URL, Add
//     plugin, then Authenticate (Authorize on a phone, where you ask the Bot to
//     add the server by URL). A team admin's MCP policy can block a server. The
//     Gmail app holds one mailbox at a time; that can change, so the post says
//     "currently". Grok Bot on a Mac can read Apple Mail, iCloud included,
//     while that Mac is on: never write that it cannot reach iCloud at all.
//   - docs.grok.com/grok-bot/deep-links: a prompt link fills in a message, is
//     never sent automatically and needs the app and a primary Bot. Never call
//     it one click.
//   - docs.grok.com/x-subscription/pricing: Grok Bot is on Premium, Super and
//     Ultra; some other accounts are offered a trial credit. No prices here.
//   - docs.grok.com/build/features/mcp-servers and the CLI reference: grok mcp
//     add --transport http; sign-in is /mcps, select the server, press i.
// What Grok's docs do not say, this post does not claim: phone app setup for
// grok.com, personal Microsoft accounts, how Gmail write permissions work
// outside an organization. No phone link for grok.com is published.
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
  content: `**Yes, Grok can read your email.** Grok has built-in connectors for Gmail and for Outlook, set up at grok.com/connectors, and both read whole messages, attachments included. Both can draft, and both can send, reply and forward; Grok's docs say the Gmail connection starts read-only until write permissions are turned on. For Yahoo, iCloud, a company mailbox on an IMAP host, or several providers in one chat, add an MCP server such as MCPEmails as a custom connector. Grok's docs say connectors, custom ones included, are available to all Grok users.

This page sorts out which case you are in. Each section links the page of Grok's documentation it rests on.

**Jump to:** [Gmail](#gmail-groks-own-connector) · [Outlook](#outlook-groks-own-connector) · [What they miss](#what-the-built-in-connectors-do-not-cover) · [MCPEmails](#how-mcpemails-fills-the-gap) · [Grok Bot](#grok-bot) · [Sending](#can-grok-send-emails) · [FAQ](#faq)

## Gmail: Grok's own connector

Grok's [Gmail and Google Calendar connector](https://docs.grok.com/grok/connectors/gmail-google-calendar) signs in with your Google account. According to Grok's docs:

- **Read and search.** Grok reads full messages, with the body, headers and attachments, and searches with Gmail's own operators such as \`from:\` and \`has:attachment\`.
- **Drafts** you review before sending.
- **Send, reply and forward**, once write permissions are enabled.

Where it stops: Grok's docs say the base connection is read-only, and that write and send are turned on step by step by your organization's administrators. The page does not say how that works for a personal Google account, and it does not mention connecting a second one. For Grok Bot, the docs currently say its Gmail app holds one mailbox at a time.

## Outlook: Grok's own connector

The [Outlook Mail and Calendar connector](https://docs.grok.com/grok/connectors/outlook) searches your mailbox, reads full messages with attachments, writes drafts with To, Cc and Bcc, and can send, reply-all and forward. It can also attach a file Grok made to a draft.

Grok's page documents signing in with a Microsoft work or school account, and says some organizations need an Azure AD administrator to approve the app first. It does not say whether a personal Outlook.com or Hotmail address works.

## What the built-in connectors do not cover

- **Yahoo Mail and AOL.**
- **iCloud Mail.** Grok has no iCloud connector. Grok Bot on a Mac can read the Mail app on that Mac, iCloud included, while the Mac is switched on.
- **Company mailboxes on an IMAP host**: Fastmail, Zoho Mail, IONOS, STRATO, a cPanel host or your own server.
- **Personal Outlook.com and Hotmail**: the Outlook connector is documented for work or school accounts.
- **Several providers in one answer**, so that one question searches a Gmail, a Yahoo account and info@ together.

## How MCPEmails fills the gap

MCPEmails is a hosted MCP server for email. You connect each mailbox to it once, and Grok reaches all of them through one custom connector: Gmail with a Google app password, [Outlook.com and Microsoft 365](/connect/outlook) with Sign in with Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (or Sign in with Fastmail), Zoho (or Sign in with Zoho) and Yandex with an app password, and any mailbox that speaks [IMAP and SMTP](/connect/imap).

### Add it to Grok

1. [Create a free MCPEmails account](/signup) and connect a mailbox under **Inboxes**, then **Connect Inbox**.
2. Signed in to Grok, open \`grok.com/connectors\` in a browser. Click **New Connector**, then **Custom**. In the **Custom Connector** form, type MCPEmails as the **Name** and paste \`https://mcpemails.com/api/mcp\` as the **Server URL**. Leave **Headers** empty and click **Add MCP**.
3. A popup opens the MCPEmails sign-in. Sign in and choose how much access Grok gets: **Read-only**, **Standard** (adds drafts and sending) or **Full access** (adds scheduling, folders and deleting). Grok registers itself over OAuth, so there is no API key to paste.

On Grok Business and Enterprise, a team admin adds the server first at console.x.ai, under **Grok Business**, **Connectors**, **+ Add Connector**, **Other**; each member then signs in with their own MCPEmails account. The [Grok setup page](/docs/grok) has the admin steps.

There is one guide per mailbox, [Yahoo Mail in Grok](/connect/yahoo/grok), [iCloud Mail in Grok](/connect/icloud/grok) and [any IMAP mailbox in Grok](/connect/imap/grok), and one for [several email accounts at once](/blog/connect-multiple-email-accounts-to-grok).

What you get beyond the built-in connectors:

- **Several mailboxes in one chat.** Grok calls \`inbox_list\`, sees every connected address and names the mailbox on each call.
- **Schedule and organize.** Grok can schedule a send for later, and move, flag, archive or delete mail once you give it Full access.
- **Read attachments**, such as a PDF, Word or Excel file, without MCPEmails keeping them.
- **The same mailboxes elsewhere.** The same connection works in [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), Cursor and other MCP clients.

Mail is fetched live from your provider for each request and is not stored. What is kept: the encrypted credential for each mailbox, and what a feature you use needs, such as a scheduled message, a send held for review, a reminder or the automation run log.

## Grok Bot

Grok Bot is a separate product from the Grok chat. It is on the Premium, Super and Ultra plans, and some other accounts are offered a trial credit. It takes MCPEmails as a custom connector too:

- **Desktop app:** choose **Connect apps**, then **Add a custom connector**. Enter MCPEmails as the **Name**, set **Type** to **Remote HTTPS**, paste \`https://mcpemails.com/api/mcp\` as the **Server URL** and click **Add plugin**. Then click **Authenticate** and sign in to MCPEmails.
- **Phone:** ask the Bot to add the MCP server by its URL, then tap **Authorize** and sign in.
- **With a link:** [this prompt link](https://cursor.com/grok-bot/link/v1/prompt?text=Add%20this%20MCP%20server%20as%20a%20custom%20connector%20named%20MCPEmails%3A%20https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) opens a page with a button that opens Grok Bot with the request filled in as a message. Nothing is sent until you send it, and it needs the Grok Bot app and a primary Bot.

The [Grok Bot setup page](/docs/grok-bot) has each step. On a team, an admin's MCP policy can block a server. In the terminal, Grok Build adds the same server with \`grok mcp add --transport http mcpemails https://mcpemails.com/api/mcp\`; then type \`/mcps\` inside \`grok\`, select the server and press \`i\` to sign in.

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
Grok's docs say connectors, custom ones included, are available to all Grok users. On Grok Business and Enterprise, a team admin provisions a connector before members can use it. Grok Bot is on the Premium, Super and Ultra plans.

**Can I add a custom MCP connector in the Grok app on my phone?**
Grok's docs give the steps for grok.com in a browser and none for the phone apps, so add the connector in a browser, signed in to the Grok account you use in the app. In Grok Bot on a phone, ask the Bot to add the MCP server by its URL.

**Can Grok read several email accounts at once?**
Yes, through MCPEmails: every mailbox you connect appears in Grok through the one custom connector. See [how to connect multiple email accounts to Grok](/blog/connect-multiple-email-accounts-to-grok).

**Does Grok need an API key for MCPEmails?**
No. Grok runs the OAuth sign-in when you add the connector, so nothing secret is pasted into Grok.

**Can ChatGPT or Claude read my email too?**
Yes. See [Can ChatGPT read my email?](/blog/can-chatgpt-read-my-email) and [Can Claude read my email?](/blog/can-claude-read-my-email)

## Next step

If your mail is all in Gmail or a work Outlook account, try Grok's own connector first. For anything else, [start free](/signup), connect a mailbox, add \`https://mcpemails.com/api/mcp\` as a custom connector in Grok and ask it what needs a reply today.`,
};

export default post;
