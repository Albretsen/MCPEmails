// Facts about Grok, read on 2026-12-26 (Grok's docs now name the company
// differently than before, so this post says "Grok" and "Grok's docs"):
//   - docs.grok.com/grok/connectors: connectors, custom ones included, are
//     available to all Grok users; Business and Enterprise need an admin
//     first; grok.com/connectors, New Connector, Custom. The form is titled
//     Custom Connector and has Name, Server URL, Headers and an Add MCP
//     button. No address parameter fills it in.
//   - docs.grok.com/grok/connectors/gmail-google-calendar and
//     docs.grok.com/grok/connectors/outlook: Grok's own mail connectors. The
//     Outlook page documents sign-in with a Microsoft work or school account
//     and says nothing about personal accounts: never write that it does not
//     work with Outlook.com.
//   - docs.grok.com/grok-bot/computer-and-apps: in the Grok Bot desktop app,
//     Connect apps, Add a custom connector, Name, Type Remote HTTPS, Server
//     URL, Add plugin, then sign in; on a phone, ask the Bot to add the server
//     by URL; a team admin's MCP policy can block a server; the Gmail app
//     holds one mailbox at a time. That last sentence can change (another
//     Grok page speaks of any connected Gmail account), so the post states it
//     as what the docs currently say and builds no title on it.
//   - docs.grok.com/grok-bot/deep-links: a prompt link opens Grok Bot with a
//     message filled in. It is never sent automatically and needs the app and
//     a primary Bot. Do not call it one click.
//   - docs.grok.com/x-subscription/pricing: Grok Bot is on Premium, Super and
//     Ultra; some other accounts are offered a trial credit. No prices here.
//   - docs.grok.com/build/features/mcp-servers and the CLI reference: grok mcp
//     add --transport http; sign-in is /mcps, select the server, press i.
//     There is no login subcommand.
//   - docs.grok.com/grok/connector-management: console.x.ai, Grok Business,
//     Connectors, + Add Connector, Other.
//   - Grok has no official iCloud Mail, Yahoo or IMAP app. Grok Bot on a Mac
//     can read Apple Mail, iCloud included, while that Mac is on: never write
//     that Grok Bot cannot reach iCloud mail at all.
// No phone link is published for grok.com. The steps must agree with
// src/lib/clients/content/en/grok.json and can-grok-read-my-email.js. Inbox
// counts per MCPEmails plan are the ones in client-guides/en.json. Never
// print a tool count.
const post = {
  slug: 'connect-multiple-email-accounts-to-grok',
  title: 'How to Connect Multiple Email Accounts to Grok',
  description:
    "Grok's own mail connectors cover Gmail and Outlook. To use several mailboxes from any provider in one chat, add them all through one custom connector.",
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'Grok reading several mailboxes at once: Gmail, Outlook, Yahoo, iCloud and a company IMAP address',
  authorId: 'asgeir',
  publishedAt: '2026-12-26T09:00:00.000Z',
  updatedAt: '2026-12-26T09:00:00.000Z',
  tags: ['Grok', 'Multiple inboxes', 'Gmail', 'MCP'],
  featured: false,
  content: `**Connect every mailbox to MCPEmails, then add MCPEmails to Grok once as a custom connector.** Grok then sees each connected address, whether it is Gmail, Outlook, Yahoo, iCloud or a company mailbox on an IMAP host, and names the mailbox on every request. Grok's own connectors cover Gmail and Outlook only, and its docs do not describe adding a second account of the same kind.

**Jump to:** [Grok's own connectors](#what-groks-own-connectors-cover) · [Setup](#one-connector-for-every-mailbox) · [Asking](#ask-across-mailboxes) · [Limits you set](#choose-what-grok-may-see-and-send) · [Grok Bot](#grok-bot) · [Terminal](#grok-in-the-terminal) · [Teams](#grok-business-and-enterprise) · [FAQ](#faq)

## What Grok's own connectors cover

Grok has two mail connectors of its own, both set up at grok.com/connectors:

- **[Gmail and Google Calendar](https://docs.grok.com/grok/connectors/gmail-google-calendar).** Signs in with a Google account.
- **[Outlook Mail and Calendar](https://docs.grok.com/grok/connectors/outlook).** Grok's docs describe signing in with a Microsoft work or school account.

Neither page describes connecting a second mailbox of the same kind. For Grok Bot, Grok's docs currently say its Gmail app holds one mailbox at a time, and that can change. Grok has no connector of its own for Yahoo Mail, iCloud Mail or a general IMAP mailbox.

So two Gmail accounts, a Gmail next to a Yahoo, or a personal address next to info@ and sales@ all need another route.

## One connector for every mailbox

MCPEmails is a hosted MCP server for email. Each mailbox is connected to it once, and Grok reaches all of them through one custom connector.

1. [Create a free MCPEmails account](/signup).
2. Under **Inboxes**, click **Connect Inbox** once per mailbox: [Gmail](/connect/gmail) with a Google app password, [Outlook.com](/connect/outlook) and [work Microsoft 365](/connect/office365) with Sign in with Microsoft, [Yahoo Mail](/connect/yahoo) and [iCloud Mail](/connect/icloud) with an app password, and any other mailbox with its [IMAP and SMTP](/connect/imap) settings.
3. Signed in to Grok, open \`grok.com/connectors\` in a browser. Click **New Connector**, then **Custom**.
4. In the **Custom Connector** form, type MCPEmails as the **Name** and paste \`https://mcpemails.com/api/mcp\` as the **Server URL**. Leave **Headers** empty and click **Add MCP**.
5. A popup opens the MCPEmails sign-in. Choose **All inboxes** or **Specific inboxes**, and the access Grok gets: **Read-only**, **Standard** (adds drafts and sending) or **Full access** (adds scheduling, folders and deleting).

Grok's docs say connectors, custom ones included, are available to all Grok users. Grok has no link that fills in this form, and its docs give the custom connector steps for grok.com in a browser, so add it there.

How many mailboxes fit depends on your MCPEmails plan: one inbox is free, Personal connects three and Pro up to ten.

## Ask across mailboxes

Once connected, name the mailbox in your question, or ask about all of them:

- "Which inboxes do I have?"
- "What arrived in sales@ and in my Yahoo since Friday?"
- "Search every inbox for the invoice from the hosting company."
- "Draft a reply from my work address, not from Gmail."

Grok lists the connected addresses first and names one on each request, so a reply goes out from the mailbox the message arrived in, through that mailbox's own provider, with its own sender name and signature.

## Choose what Grok may see and send

- **Which mailboxes.** With **Specific inboxes**, Grok sees only the ones you ticked. **All inboxes** includes mailboxes you add later.
- **How much access.** Read-only cannot send or draft. Standard adds drafts and sending. Full access adds scheduling, folders and deleting.
- **Drafts first.** When you ask Grok to write an email, MCPEmails tells it to save a draft in your mailbox instead of sending it.
- **A sending rule for each mailbox.** In the dashboard, **Confirm in chat** makes Grok show you the email and wait for your yes. **Review before sending** holds every send from that mailbox until a signed-in person approves it: the mailbox owner for a private mailbox, a workspace owner or admin for a company mailbox. A shared address can be held for approval while your own is not. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).

Mail is fetched live from your provider for each request and is not stored. What is kept: the encrypted credential for each mailbox, and what a feature you use needs, such as a scheduled message, a send held for review, a reminder or the automation run log. Data is stored in Stockholm.

## Grok Bot

Grok Bot is a separate product from the Grok chat, on the Premium, Super and Ultra plans. Some other accounts are offered a trial credit. It takes the same connector. The [Grok Bot setup page](/docs/grok-bot) has each step.

- **Desktop app:** choose **Connect apps**, then **Add a custom connector**. Enter MCPEmails as the **Name**, set **Type** to **Remote HTTPS**, paste \`https://mcpemails.com/api/mcp\` as the **Server URL** and click **Add plugin**. Then click **Authenticate** and sign in.
- **Phone:** ask the Bot to add the MCP server by its URL, then tap **Authorize** and sign in.
- **With a link:** [this prompt link](https://cursor.com/grok-bot/link/v1/prompt?text=Add%20this%20MCP%20server%20as%20a%20custom%20connector%20named%20MCPEmails%3A%20https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) opens a page with a button that opens Grok Bot with the request filled in as a message. Nothing is sent until you send it, and it needs the Grok Bot app and a primary Bot.

On a team, an admin's MCP policy can block a server, so ask the admin if the connector does not appear.

Grok Bot on a Mac can also read the Mail app on that Mac, iCloud Mail included, while the Mac is switched on. MCPEmails is hosted, so it works with every computer off and from Windows and phones too.

## Grok in the terminal

Grok Build, the coding tool, adds the server with one command:

\`\`\`
grok mcp add --transport http mcpemails https://mcpemails.com/api/mcp
\`\`\`

Then start \`grok\`, type \`/mcps\`, select the server and press \`i\` to sign in.

## Grok Business and Enterprise

On team plans, an admin adds the connector first: at console.x.ai, open **Grok Business**, **Connectors**, **+ Add Connector**, then **Other**. After that, each member connects and signs in with their own MCPEmails account, so each person reaches their own mailboxes.

## FAQ

**Can Grok connect more than one email account?**
Yes, through one MCPEmails connector that holds every mailbox you connect. Grok's own Gmail and Outlook connector pages do not describe adding a second account.

**Can Grok use two Gmail accounts at once?**
Through MCPEmails, yes: connect each Gmail account with its own Google app password, and both appear in Grok through the one connector.

**Can Grok read Yahoo or iCloud mail?**
Not with a connector of its own. Both connect to MCPEmails with an app password and then appear in Grok next to your other mailboxes. See [Yahoo Mail in Grok](/connect/yahoo/grok) and [iCloud Mail in Grok](/connect/icloud/grok).

**Does it work on the free Grok plan?**
Grok's docs say connectors, custom ones included, are available to all Grok users. Grok Bot needs a Premium, Super or Ultra plan, or a trial credit.

**How does Grok know which mailbox to send from?**
Every request names one mailbox. Tell Grok which address to use, or let it reply from the mailbox the message arrived in.

**Can I keep one mailbox out of Grok?**
Yes. Choose Specific inboxes when you sign in to MCPEmails from Grok and leave that mailbox unticked.

**Can ChatGPT or Claude use the same mailboxes?**
Yes. The same MCPEmails account works in [ChatGPT](/docs/chatgpt), [Claude](/docs/claude) and other MCP clients. For Grok alone, see [Can Grok read my email?](/blog/can-grok-read-my-email)

## Next step

[Start free](/signup), connect your first mailbox, add \`https://mcpemails.com/api/mcp\` as a custom connector at grok.com/connectors and ask Grok which inboxes it can see.`,
};

export default post;
