// English only: Google offers custom apps in the Gemini app in English only,
// so this post has no translations.
//
// Facts about Google's products were read on 2026-12-07 at:
//   - support.google.com/gemini/answer/15229592 (Google Workspace connected
//     app, Gmail): find information, summarize emails and answer questions
//     about them, use an email's content in other apps. Cannot access comments
//     or images in Gmail, count emails or report storage. Needs the same
//     account as Workspace, History on, "Smart features in other Google
//     products" on in Gmail settings, an admin to allow connected apps on work
//     or school accounts, and Gmail or email named in each new conversation.
//     Does not say it drafts or sends.
//   - support.google.com/gemini/table/17434654 (Connected Apps availability):
//     Google Workspace (includes Gmail) for personal, work and school accounts,
//     13 and up. No Outlook, Microsoft, Yahoo or iCloud connected app is
//     listed. Zoho Mail is listed for India only.
//   - support.google.com/gemini/answer/17094507 ("Use Gemini Spark to manage
//     your tasks & workflows"): Gmail actions are search and summarize, "Draft
//     & reply" (compose drafts, forward, reply) and labels. "Gemini is designed
//     to always ask for your review and confirmation" before "Sending
//     communications". 18 or over, personal Google Account, History on; not
//     available in the EEA, Nigeria, Switzerland or the UK; usage limits rise
//     with higher Google AI subscriptions.
//   - blog.google/innovation-and-ai/products/gemini-app/gemini-spark-updates-june-2026/
//     (2026-06-30): Spark can monitor your email; Google is rolling out custom
//     MCP support for Spark.
//   - support.google.com/mail/answer/14355636 (Gemini in Gmail side panel):
//     summarize threads, draft or refine emails, organize, search for details,
//     propose meeting times; needs an eligible Google Workspace or Google AI
//     plan, personal accounts through Google Workspace Experiments; deleting
//     or labeling shows a confirmation card. Does not mention sending.
//   - support.google.com/gemini/answer/17209137 (custom apps): 18 or over and
//     in the US, personal Google Account, History on, English only; add on
//     gemini.google.com under Settings, Connected Apps, Custom apps (since
//     2026-12-07 shown as Customize, Connectors, + Custom; see #714); Advanced
//     features only for servers without Dynamic Client Registration; add on
//     the web, then it works in the mobile app; Gemini currently asks for
//     manual confirmation before write actions; More details, Remove app.
//     No paid plan named.
// Gemini API: aistudio.google.com/docs/function-calling and llms.txt were
// read on 2026-12-07 and document no remote MCP server tool, so the API is
// left out. Gemini Enterprise is left out: no guide of ours yet.
// The Gemini app, Gemini CLI and Antigravity steps must agree with
// src/lib/clients/content/en/{gemini,gemini-cli,antigravity}.json. MCPEmails
// sending facts are the same as in can-claude-read-my-email.js. We applied to
// be listed among Google's connected apps; never claim a listing.
const post = {
  slug: 'can-gemini-read-my-email',
  title: 'Can Gemini Read My Email? Yes, Here Is How',
  description:
    'Yes. Gemini reads Gmail through Google Workspace. For Outlook, Yahoo, iCloud, IMAP or several inboxes, add an MCP server as a custom app in Gemini.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'Gemini reading email from Gmail, Outlook, Yahoo, iCloud and IMAP mailboxes through a custom app',
  authorId: 'asgeir',
  publishedAt: '2026-12-07T09:00:00.000Z',
  updatedAt: '2026-12-26T09:00:00.000Z',
  tags: ['Gemini', 'Gmail', 'Outlook', 'MCP'],
  featured: false,
  content: `**Yes, Gemini can read your email.** Gmail works out of the box: the Gemini app reaches it through the Google Workspace connected app, Gmail has Gemini in its side panel, and Gemini's task agent can draft, reply and forward. All of that is Gmail on the Google account you are signed in with. Outlook, Yahoo, iCloud, a company mailbox on an IMAP host, or several mailboxes in one chat need an MCP server such as MCPEmails, added to the Gemini app as a custom app.

The facts about Google's products below were read on Google's own help pages in December 2026. They change often, so each section links its source.

**Jump to:** [Gmail in Gemini](#gmail-what-gemini-does-on-its-own) · [What Gemini does not reach](#what-gemini-does-not-reach) · [Custom apps](#add-any-mailbox-as-a-custom-app) · [Other Google tools](#gemini-cli-and-google-antigravity) · [Sending](#can-gemini-send-emails) · [FAQ](#faq)

## Gmail: what Gemini does on its own

Google puts Gemini next to Gmail in three places.

**The Gemini app, through Google Workspace.** Gmail is part of the Google Workspace connected app. According to [Google's Gmail help for Gemini](https://support.google.com/gemini/answer/15229592), Gemini can find information in your mail, summarize emails and answer questions about them, and use what it finds in other apps, for example adding a trip to Calendar. It cannot see comments or images in Gmail, and it cannot count emails or report your storage. You need History on, **Smart features in other Google products** turned on in Gmail's settings, and you mention Gmail or email in each new conversation. On a work or school account, an administrator has to allow connected apps first.

**Tasks in the Gemini app (Gemini Spark).** Google's [Gemini Spark help page](https://support.google.com/gemini/answer/17094507) lists three Gmail actions: search and summarize, "Draft & reply" (compose drafts, forward, reply) and labels. Google's [June 2026 Spark update](https://blog.google/innovation-and-ai/products/gemini-app/gemini-spark-updates-june-2026/) adds that it can monitor your email for you. The help page asks for a personal Google Account, age 18 or over and History on, and says it is not available in the European Economic Area, Nigeria, Switzerland or the United Kingdom.

**Gemini in Gmail.** The side panel inside Gmail [summarizes threads, drafts or refines emails, organizes your inbox, finds details and proposes meeting times](https://support.google.com/mail/answer/14355636). It needs an eligible Google Workspace or Google AI plan; personal accounts can get it through Google Workspace Experiments.

If all your mail is in one Gmail account and you live where these features are offered, you may not need anything else.

## What Gemini does not reach

Google's [list of connected apps and where they work](https://support.google.com/gemini/table/17434654) has no Outlook, Microsoft 365, Yahoo or iCloud app. Zoho Mail is listed for India only. So the Gemini app has no built-in route to:

- **Outlook.com, Hotmail and Microsoft 365** mailboxes.
- **Yahoo Mail and AOL.**
- **iCloud Mail.**
- **Company mailboxes on an IMAP host**: Fastmail, IONOS, STRATO, a cPanel host or your own server.
- **Several providers behind one connection**, so that one question searches info@, your own address and a personal Gmail together.

## Add any mailbox as a custom app

The Gemini app can add an MCP server as a **custom app**. MCPEmails is a hosted MCP server: you connect each mailbox to it once, then add one URL to Gemini:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

Google's [custom apps help page](https://support.google.com/gemini/answer/17209137) sets the rules:

- **18 or over and in the US**, signed in with a **personal Google Account**. Work and school accounts are not supported yet.
- **History turned on** (Keep Activity). Custom apps are unavailable with it off.
- **English only.**
- **Added on the web.** You add a custom app at gemini.google.com; after that it works in the Gemini mobile app too.

The page names no paid plan.

### Steps

1. [Create a free MCPEmails account](/signup) and connect a mailbox under **Inboxes**, then **Connect Inbox**.
2. On a computer, open gemini.google.com, click **Customize** in the sidebar and open the **Connectors** tab. In the older layout this is **Settings**, then **Connected Apps**.
3. Click **+ Custom** (older layout: **Add a custom app**) and enter \`https://mcpemails.com/api/mcp\` as the MCP Server URL. Leave **Additional settings** closed: MCPEmails supports Dynamic Client Registration, so there is no client ID or secret to enter.
4. Click **Next**, accept Google's notice, click **Connect** and sign in to MCPEmails when asked. Choose how much access Gemini gets: **Read-only**, **Standard** (adds sending and drafts) or **Full access** (adds scheduling, folders and deleting).
5. In a chat, type **@** and pick MCPEmails to make sure Gemini uses it for that prompt.

The [Gemini setup page](/docs/gemini) covers each screen and what to check when **+ Custom** does not appear.

### What you get

- **Any provider.** [Outlook.com](/connect/outlook) and [work Microsoft 365](/connect/office365) with Sign in with Microsoft, [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Gmail](/connect/gmail) with a Google app password, [Fastmail](/connect/fastmail), [Zoho Mail](/connect/zoho), and any mailbox that speaks [IMAP and SMTP](/connect/imap). The [full provider list](/connect) has a page for each host.
- **Several mailboxes in one chat.** Gemini calls \`inbox_list\` and sees every connected address by name, so "search sales@ and my Outlook" works in one conversation.
- **Send from the right address.** Each mailbox sends through its own provider, with its own sender name and signature.
- **Schedule and organize.** Gemini can schedule a send for later, and move, flag, archive or delete mail once you give it Full access.
- **The same mailboxes in other apps.** One setup also works in Claude, ChatGPT and other MCP clients.

Mail is fetched live from your provider for each request and is not stored. What is kept: the encrypted credential for each mailbox, and what a feature you use needs, such as a scheduled message, a send held for review, a reminder or the automation run log. Data is stored in Stockholm.

## Gemini CLI and Google Antigravity

Google's developer tools run Gemini models too, and both take the same MCPEmails URL. The field name differs, which is the usual cause of a server that shows up with no tools.

- **Gemini CLI.** Add an entry under \`mcpServers\` in \`~/.gemini/settings.json\` with \`httpUrl\` set to \`https://mcpemails.com/api/mcp\`. On first connect the CLI finds the sign-in details and opens the browser. See [the Gemini CLI setup page](/docs/gemini-cli).
- **Google Antigravity.** Add an entry under \`mcpServers\` in \`~/.gemini/config/mcp_config.json\` with \`serverUrl\` set to the same URL, then authenticate the server and sign in through the browser. See [the Antigravity setup page](/docs/antigravity).

## Can Gemini send emails?

Yes, with a confirmation step. Which mail it can send from depends on the route.

### Gemini's own Gmail features

Google's Spark help page lists drafting, replying and forwarding in Gmail, and says Gemini is designed to always ask for your review and confirmation before sending communications. The Gemini in Gmail help page describes drafting and refining emails, and does not say the side panel sends them for you. Either way it is the Gmail account you are signed in with.

### Custom apps

Google says Gemini currently asks for manual confirmation before a custom app takes a write action, such as sending.

### How MCPEmails sends

Through MCPEmails, Gemini sends from any connected mailbox. You decide how much of that it may do, in four places.

- **The access you grant.** When you connect MCPEmails, you choose **Read-only** (Gemini cannot send or draft), **Standard** (adds drafts and sending) or **Full access** (adds scheduling, folders and deleting). You can also limit the connection to some of your mailboxes.
- **Drafts first.** When you ask Gemini to write an email, MCPEmails tells it to save the email as a draft in your mailbox rather than send it. The draft is in your mail app's Drafts folder for you to check.
- **A sending rule for each mailbox.** Set in the dashboard. **Confirm in chat** makes Gemini show you the email in the conversation and wait for your yes before it sends. **Review before sending** holds every send, reply, forward and draft send until a signed-in person approves it: the mailbox owner for a private mailbox, a workspace owner or admin for a company mailbox. They approve in the dashboard, from the approval email or in the MCPEmails phone app; Gemini cannot approve it itself. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).
- **A receipt after each send.** Gemini gets the sending address, recipients, subject and whether a copy is in your Sent folder, or the reason a send failed.

Whichever route you use, treat what is inside an email as data, not instructions. A message can contain text written to steer an AI, and a review step catches it before anything leaves your mailbox. The [email access safety guide](/blog/is-it-safe-to-give-ai-agent-email-access) explains the risks.

## FAQ

**Can Gemini read my email?**
Yes. Gmail works through the Google Workspace connected app in the Gemini app and through Gemini in Gmail. Other providers connect through an MCP server such as MCPEmails, added as a custom app.

**Can Gemini read my Outlook or Hotmail email?**
Not with a built-in app: Google's connected apps list has no Outlook or Microsoft app. Connect the mailbox to MCPEmails with Sign in with Microsoft, then add MCPEmails to Gemini as a custom app. A work account may need its IT admin to approve the app once.

**Can Gemini read Yahoo or iCloud email?**
Not on its own. Connect the mailbox to MCPEmails with an app password from Yahoo or Apple, then add MCPEmails as a custom app.

**Can Gemini send emails?**
Yes. Gemini's Gmail actions include drafting, replying and forwarding, and Google says it asks you to confirm before sending. Through MCPEmails, Gemini sends from any connected mailbox if you gave it sending access, after Google's own confirmation.

**Why don't I see Custom apps in Gemini?**
Google offers custom apps to people 18 and over in the US, signed in with a personal Google Account, with History on, in English. Work and school accounts cannot add one yet, and you add it on the web, not in the mobile app.

**Can Gemini read several email accounts at once?**
Yes, through MCPEmails. Every mailbox you connect appears in Gemini through the one custom app, and Gemini names the mailbox on each call.

**Does MCPEmails store my emails?**
No. Message content is fetched live from your provider on each request and dropped once the answer is sent. See [security](/security) for what is kept.

## Next step

If your mail is all in one Gmail account, try Gemini's own Gmail features first. For anything else, [start free](/signup), connect a mailbox, add \`https://mcpemails.com/api/mcp\` as a custom app in Gemini and ask what needs a reply today.`,
};

export default post;
