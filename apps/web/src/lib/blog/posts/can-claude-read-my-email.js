// Facts about Claude's own connectors and Google's Gmail MCP server were read
// on 2026-10-20 at:
//   - claude.com/connectors/gmail: "Made by Google", connector URL
//     https://gmailmcp.googleapis.com/mcp/v1, tools include read, search,
//     drafts, send, reply, forward, labels and trash.
//   - support.claude.com/en/articles/10166901 (Google Workspace connectors):
//     "Send, reply to, and forward emails from Gmail"; "By default, Claude asks
//     for your approval before each of these actions"; Team and Enterprise
//     owners enable it first and decide whether members may skip the ask;
//     "the Google account you've connected". Re-read 2026-12-07: "outside
//     Auto mode, Claude asks for your approval before each of these actions";
//     in Auto mode they "can run without asking you, unless an automated check
//     flags them as risky" or the organization requires approval; Claude can
//     "Open email attachments ... up to about 12 MB each", which in chat
//     "requires code execution and file creation to be on", and "isn't
//     available in every organization". The old metadata-only line is gone.
//   - claude.com/changelog/connect-multiple-google-accounts, read 2026-12-22:
//     since 2026-12-16 Claude connects more than one Gmail, Google Calendar or
//     Google Drive account and searches them in one chat; Customize, Gmail,
//     "Add another account"; beta; individual Free, Pro and Max plans;
//     claude.ai, desktop, iOS and Android. Team and Enterprise are not
//     stated: claim nothing for them either way. This replaces the old
//     one-Google-account reading of article 10166901.
//   - support.claude.com/en/articles/15183774 (Connect to Microsoft 365), read
//     2026-11-11: a personal Microsoft account (Outlook.com, Hotmail, Live,
//     MSN) connects on Free, Pro, Max and Ultra with no admin, write tools
//     included, no attachments in write tools; Team and Enterprise plans are
//     not shown the option. Work or school accounts: a Microsoft Entra Global
//     Administrator must consent; read-only until write tools are enabled;
//     write tools reject attachments.
//   - developers.google.com/workspace/gmail/api/guides/configure-mcp-server,
//     re-read 2026-12-07: no longer says Developer Preview; prerequisites are a
//     Google Cloud project and an MCP host; same endpoint (plus /mcp/v1self for
//     hosts without form elicitation); the tool reference now lists
//     send_message, reply and forward; Claude needs your own OAuth client ID
//     and secret and, per that page, a Pro, Max, Team or Enterprise plan.
//   - support.claude.com/en/articles/11175166 (custom connectors): Customize,
//     Connectors, "+ Add", "Add custom connector", name and URL, "Continue",
//     review the detected sign-in settings, "Add", then sign in. Free allows one
//     custom connector. Re-checked 2026-10-26 and 2026-12-07 (the form now
//     also offers OAuth, API key or no sign-in, and extra headers).
//     Settings > Connectors is the old path; do not reintroduce it.
//     Re-read 2026-12-26: plans are Free, Pro, Max, Ultra, Team and
//     Enterprise; the form takes the URL first and fills in the name, while
//     article 11176164 shows the name first and two Continues, so the steps
//     here name neither order. The Add to Claude link is the documented
//     install link (claude.com/docs/connectors/building/directory-vs-custom).
//   - support.claude.com/en/articles/13345190 (Cowork), read 2026-12-26: four
//     tool levels, Always allow, Needs approval, Always ask and Blocked.
//     "Always ask" asks before each use in every mode and is still rolling
//     out; "Needs approval" can run without asking in Auto mode.
//   - fastmail.help/hc/en-us/articles/15869557281295 and
//     zoho.com/mail/help/mcp/getting-started.html: both run their own MCP
//     server that can be added to Claude as a custom connector.
// Re-checked by the fact-check pass on 2026-10-20. The Gmail connector's
// draft, list-drafts, send, reply and forward list and its ask-first default
// were read again on 2026-10-29 for the sending section. MCPEmails sending
// facts: drafts-first is SERVER_INSTRUCTIONS in mcp-server/index.ts; review
// modes are messages/en/dashboard.json approvals.mode; the draft card and the
// send receipt are the 2026-10-27 changelog entries. The Microsoft 365 connector
// is read-only until write tools are enabled, so never say it "asks before
// sending" the way the Gmail connector does.
// These must agree with src/lib/compare/native-connectors.mjs. Never print the
// date Anthropic shipped Gmail send: no Anthropic page states it. Re-read the
// sources before editing the Gmail or Microsoft 365 sections.
const post = {
  slug: 'can-claude-read-my-email',
  title: 'Can Claude Send Emails and Read My Inbox?',
  description:
    'Claude can read and send email in Gmail and Outlook. See when it asks before sending, what your admin controls and how to connect Yahoo or iCloud.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'Claude reading and sending email from Gmail, Microsoft 365, Yahoo, iCloud and IMAP mailboxes',
  authorId: 'asgeir',
  publishedAt: '2026-10-20T09:00:00.000Z',
  updatedAt: '2026-12-27T00:00:00.000Z',
  tags: ['Claude', 'Gmail', 'Outlook', 'MCP'],
  featured: false,
  content: `**Yes. Claude can read and send email through its Gmail and Microsoft 365 connectors.** With Gmail, Claude normally asks for your approval before each send. For work or school Outlook accounts, an administrator must enable write tools before Claude can send.

Check [when Claude can send without asking](#can-claude-send-emails-without-asking) or [set up Yahoo, iCloud or another IMAP mailbox](/docs/claude) with MCPEmails.

| Your mailbox | How Claude reaches it | Can Claude send? |
| --- | --- | --- |
| Gmail | Claude's Gmail connector | Yes. Claude asks before each send by default |
| Outlook.com, Hotmail, Live | Claude's Microsoft 365 connector, on the Free, Pro, Max and Ultra plans | Yes, except messages with attachments |
| Microsoft 365 at work or school | Claude's Microsoft 365 connector, once an administrator approves it | Only after an administrator enables the write tools, and not with attachments |
| Yahoo, iCloud, IMAP, your own domain | MCPEmails, added to Claude as a custom connector | Yes, with the access you grant |
| Several providers in one chat | MCPEmails | Yes, each from its own address |

This page sorts out which case you are in. The facts about Anthropic's and Google's products were read on their own pages in October 2026 and checked again in December 2026. Those products change often, so each section links the page it rests on.

**Jump to:** [Gmail](#gmail-claudes-own-connector) · [Microsoft 365](#outlook-and-microsoft-365-work-accounts-and-personal-accounts-on-individual-plans) · [What the built-in connectors miss](#what-the-built-in-connectors-do-not-cover) · [MCPEmails](#how-mcpemails-fills-the-gap) · [Sending](#can-claude-send-emails) · [FAQ](#faq)

## Gmail: Claude's own connector

Claude's Gmail connector is listed in Claude's connector directory as made by Google, and it runs on Google's Gmail MCP server (\`gmailmcp.googleapis.com\`). You turn it on from Claude's connector settings and sign in with your Google account.

What it can do, according to [Anthropic's help article](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors) and the [directory listing](https://claude.com/connectors/gmail):

- **Read and search** your mail with plain-language questions, and read whole threads.
- **Draft, send, reply and forward.** Anthropic's article lists all four.
- **Organize** with labels, and move messages or threads to the trash.
- **Ask first.** By default Claude asks for your approval before each send, reply or forward. In Auto mode those actions can run without asking, unless an automated check flags one as risky or your organization requires approval. On Team and Enterprise plans an owner has to enable the connector for the organization first, and decides whether members may let those actions run without asking.
- **Open attachments** up to about 12 MB each. In a chat this needs code execution and file creation turned on.

Where it stops:

- **Large attachments.** Claude cannot open a Gmail attachment over about 12 MB, and Anthropic says opening attachments is not available in every organization.
- **More than one Google account is a beta.** Since 16 December 2026 you can open Gmail under **Customize**, choose **Add another account**, and Claude searches all of them in one chat. [Anthropic's changelog](https://claude.com/changelog/connect-multiple-google-accounts) lists it for individual Free, Pro and Max plans.

Google also [documents the same Gmail MCP server](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) for other MCP clients. You set it up in your own Google Cloud project with your own OAuth client, and its tool list now includes sending, replying and forwarding. It still reaches Gmail only.

If Gmail is your only mailbox and Claude is your only AI app, the built-in connector may be all you need.

## Outlook and Microsoft 365: work accounts, and personal accounts on individual plans

Claude's Microsoft 365 connector reads Outlook mail for work and school accounts in a company's Microsoft 365 tenant and, on the Free, Pro, Max and Ultra plans, for a personal Microsoft account.

- **Reading and searching** cover your main mailbox, its Archive folder and shared mailboxes you can open.
- **Sending.** For a work or school account the connector starts read-only; once write tools are enabled, Claude can send and forward mail and create, edit and delete drafts. For a personal account the write tools are included, and Claude asks before it sends. Messages with attachments are rejected by the write tools either way.
- **An administrator has to approve work accounts.** A Microsoft Entra Global Administrator in your organization must consent before anyone there can connect, and again before the write tools work. A personal account needs no admin.
- **Personal accounts work on individual plans.** [Anthropic's article](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365) says an Outlook.com, Hotmail, Live or MSN account connects on Free, Pro, Max and Ultra, and that Team and Enterprise plans are not shown that option.

So one personal Outlook.com, Hotmail or Live address has a built-in route into Claude on an individual plan, without attachments. For a Team or Enterprise plan, attachments or several mailboxes, [Connect Claude to Outlook.com and Hotmail](/blog/connect-claude-to-outlook-com-hotmail) covers the custom-connector route.

## What the built-in connectors do not cover

Put the two together and these are the mailboxes neither built-in connector reaches:

- **Yahoo Mail and AOL.**
- **iCloud Mail.**
- **Personal Outlook.com, Hotmail and Live** addresses on a Team or Enterprise plan, which is not shown the personal-account option.
- **Company mailboxes on an IMAP host**: Fastmail, Zoho Mail, IONOS, STRATO, a cPanel host or your own server.
- **Several providers behind one connection**, so that one question searches info@, your own address and a personal Gmail together.

Fastmail and Zoho Mail run MCP servers of their own, which you can add to Claude as custom connectors. Each reaches only its own provider's mailboxes. Neither of Claude's help articles mentions scheduling a send for later. The [comparison of Claude's and ChatGPT's built-in connectors](/native-connectors-vs-mcp) lists each capability with its source and the date it was checked.

## How MCPEmails fills the gap

MCPEmails is a hosted MCP server. You connect each mailbox to it once, then add one connector URL to Claude, and Claude can read, search and send from every connected mailbox:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Any provider.** [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [personal Outlook.com](/connect/outlook) and [work Microsoft 365](/connect/office365) (both with Sign in with Microsoft), [Gmail](/connect/gmail) with a Google app password, [Fastmail](/connect/fastmail) with Sign in with Fastmail or an app password, [Zoho Mail](/connect/zoho), and any mailbox that speaks [IMAP and SMTP](/connect/imap). The [full provider list](/connect) has a settings page for each host.
- **Several mailboxes in one chat.** Claude calls \`inbox_list\` and sees every connected address by name, so "search sales@ and my Gmail" works in one conversation. [Multiple email accounts in Claude](/blog/multiple-email-accounts-in-claude-and-chatgpt) covers that setup.
- **Send from the right address.** Each mailbox sends through its own provider, with its own sender name and signature.
- **Schedule and organize.** Claude can schedule a send for later, and move, flag, archive or delete mail in every connected mailbox, once you give it Full access.
- **Read attachments.** Claude can [read a PDF, Word, Excel, PowerPoint or other attachment](/blog/extract-email-attachments-for-ai) without the file being kept.
- **The same mailboxes in other apps.** It is a standard MCP server, so the one setup also works in ChatGPT, Cursor, VS Code and other MCP clients.

Mail is fetched live from your provider for each request and is not stored. What is kept: the encrypted credential for each mailbox, and what a feature you use needs, such as a scheduled message, a send held for review, a reminder or the automation run log. Data is stored in Stockholm.

### Add it to Claude

1. [Create a free MCPEmails account](/signup) and connect a mailbox under **Inboxes**, then **Connect Inbox**.
2. Open [**Add MCPEmails to Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp). Claude's **Add custom connector** form opens with the URL filled in, on a computer or a phone. By hand, open **Customize → Connectors** in claude.ai or Claude Desktop, click **+ Add**, then **Add custom connector**, and enter \`https://mcpemails.com/api/mcp\`. Click **Continue**, keep the detected sign-in settings and click **Add**.
3. Sign in to MCPEmails when Claude asks, and choose how much access Claude gets: **Read-only**, **Standard** (adds sending and drafts) or **Full access** (adds scheduling, folders and deleting).

The [step-by-step Claude setup guide](/blog/connect-claude-to-email) walks through each screen and each provider, and the [Claude setup page](/docs/claude) covers connector errors.

## Can Claude send emails?

Yes. Plenty of pages still say Claude can only read your mail, but Anthropic's current help articles say otherwise. Whether Claude can send depends on the connector, and on what you allowed when you connected it.

### Claude's Gmail connector

According to [Anthropic's Google Workspace article](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors), read again in late October 2026, the Gmail connector can draft emails, list your saved drafts, and send, reply and forward. By default Claude asks for your approval before each send, reply or forward. On Team and Enterprise plans an owner enables the connector and decides whether members may let those actions run without asking each time.

It sends from a Google account you connected. Claude can open attachments up to about 12 MB each when code execution and file creation are turned on.

### Claude's Microsoft 365 connector

For a work or school account it starts read-only; once write tools are enabled, which needs a Microsoft Entra Global Administrator to approve the wider permissions, Claude can send and forward mail and create, edit and delete drafts. For a personal account on Free, Pro, Max or Ultra the write tools are included and Claude asks before it sends. Either way the write tools reject any message with an attachment.

### How MCPEmails sends

Through MCPEmails, Claude sends from any connected mailbox: Gmail, Outlook, iCloud, Yahoo, a company IMAP mailbox and more. You decide how much of that it may do, in four places.

- **The access you grant.** When you add MCPEmails to Claude, you choose **Read-only** (Claude cannot send or draft), **Standard** (adds drafts and sending) or **Full access** (adds scheduling, folders and deleting). You can also limit the connection to some of your mailboxes.
- **Drafts first.** When you ask Claude to write an email, MCPEmails tells it to save the email as a draft in your mailbox rather than send it. In Claude and ChatGPT the draft opens in an editable card in the chat, where you can change the recipients, subject and text, save it, or send it with a few seconds to undo. It is also in your mail app's Drafts folder.
- **A sending rule for each mailbox.** Set in the dashboard. **Confirm in chat** makes Claude show you the email in the conversation and wait for your yes before it sends. **Review before sending** holds every send, reply, forward and draft send until a signed-in person approves it: the mailbox owner for a private mailbox, a workspace owner or admin for a company mailbox. They approve in the dashboard, from the approval email or in the MCPEmails phone app; Claude cannot approve it itself. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).
- **A receipt after each send.** Claude shows the sending address, recipients, subject and whether a copy is in your Sent folder, or the reason a send failed.

Each mailbox sends through its own provider, so the message leaves from your real address with your sender name and signature, and the reply lands in your normal inbox. Claude can also [schedule an email for later](/blog/schedule-email-with-claude-and-chatgpt).

### Can Claude send emails without asking?

- **Claude's Gmail connector** asks before each send, reply and forward by default, outside Auto mode.
- **Claude's Microsoft 365 connector** cannot send at all until write tools are enabled.
- **MCPEmails** sends without a further question only if you granted sending access and set that mailbox to **Send automatically**. Claude's own tool permissions add one more layer: in **Customize → Connectors** you can set each MCPEmails tool to always allow, need approval, always ask or be blocked. **Always ask** is the level that asks before each use in every mode.

Whichever route you use, treat what is inside an email as data, not instructions. A message can contain text written to steer an AI, and a review step catches it before anything leaves your mailbox. The [email access safety guide](/blog/is-it-safe-to-give-ai-agent-email-access) explains the risks in more detail.

## FAQ

**Can Claude read my email?**
Yes, once a mailbox is connected. Gmail and Microsoft 365 accounts connect through Claude's own connectors, and so does a personal Outlook.com address on the Free, Pro, Max and Ultra plans. Yahoo, iCloud and IMAP mailboxes connect through an MCP server such as MCPEmails, added to Claude as a custom connector.

**Can Claude send emails?**
Yes. Claude's Gmail connector can send, reply and forward, and asks for your approval first by default. The Microsoft 365 connector can send once write tools are enabled. Through MCPEmails, Claude sends from any connected mailbox if you gave it sending access when you connected it, and saves an email you ask it to write as a draft first.

**Can Claude's Gmail connector send emails?**
Yes. Anthropic lists sending, replying and forwarding for the Gmail connector, each asking for your approval by default. It sends from a Google account you connected.

**Can Claude read my Gmail?**
Yes, with Claude's built-in Gmail connector. Since 16 December 2026 it can hold more than one Google account, a beta Anthropic lists for individual Free, Pro and Max plans. To use Gmail alongside other providers in the same chat, connect them through MCPEmails with a Google app password.

**Can Claude access my Outlook or Hotmail email?**
Work and school Microsoft 365 accounts can use Claude's Microsoft 365 connector after an administrator approves it, and a personal Outlook.com or Hotmail address connects to it on the Free, Pro, Max and Ultra plans, without attachments. MCPEmails connects both on any Claude plan, with attachments, though a work account may still need its IT admin to approve the app once for the organization.

**Can Claude read Yahoo or iCloud email?**
Not with a built-in connector. Connect the mailbox to MCPEmails with an app password from Yahoo or Apple, then add MCPEmails to Claude. The [Yahoo Mail guide for ChatGPT and Claude](/blog/connect-yahoo-mail-to-chatgpt-and-claude) has the steps, and [ChatGPT's iCloud Mail plugin explained](/blog/chatgpt-icloud-mail-plugin) compares OpenAI's new iCloud option.

**Can Claude read several email accounts at once?**
Yes, through MCPEmails. Every mailbox you connect appears in Claude through the one connector URL, and Claude names the mailbox on each call.

**Can ChatGPT or Grok read my email too?**
Yes. ChatGPT has its own Gmail, Outlook and iCloud Mail apps, and Grok has Gmail and Outlook connectors. The same MCPEmails connection works in both for every other mailbox. See [Can ChatGPT read my email?](/blog/can-chatgpt-read-my-email) and [Can Grok read my email?](/blog/can-grok-read-my-email)

**Does MCPEmails store my emails?**
No. Message content is fetched live from your provider on each request and dropped once the answer is sent. See [security](/security) for what is kept.

## Next step

If your mail is all in Gmail, try Claude's Gmail connector first. For anything else, [start free](/signup), connect a mailbox, add \`https://mcpemails.com/api/mcp\` to Claude and ask it what needs a reply today.`,
};

export default post;
