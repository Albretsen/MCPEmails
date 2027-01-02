// English only for now. Custom apps in the Gemini app also show on accounts
// outside the US (see below), so translations are a later step, not ruled out.
//
// Facts about Google's products were read again on 2026-12-26 at:
//   - support.google.com/gemini/answer/15229592 (Google Workspace connected
//     app, Gmail): find information, summarize emails and answer questions
//     about them, use an email's content in other apps. Cannot access comments
//     or images in Gmail, count emails or report storage. Needs the same
//     account as Workspace, History on, "Smart features in other Google
//     products" on in Gmail settings, an admin to allow connected apps on work
//     or school accounts. Does not say it drafts or sends.
//   - support.google.com/gemini/answer/13695044 (connected apps): Customize
//     (More first when it is hidden), Connectors, the app, More options,
//     Disconnect.
//   - support.google.com/mail/answer/10079371 (Gmail smart features): Settings,
//     See all settings, General. "Smart features" has the box "Turn on smart
//     features in Gmail, Chat, and Meet". "Google Workspace smart features",
//     Manage Workspace smart feature settings, has two switches: "Smart
//     features in Google Workspace" (the Gemini features that summarize
//     content, create drafts and find key information across Workspace) and
//     "Smart features in other Google products" (Personal Intelligence in the
//     Gemini app, for personal accounts), then Save. Off by default in the
//     EEA, Japan, Switzerland and the UK.
//   - support.google.com/mail/answer/14355636 (Gemini in Gmail side panel):
//     summarize threads, create or refine drafts, organize, search for details,
//     propose meeting times; needs an eligible Google Workspace or Google AI
//     plan, personal accounts through Google Workspace Experiments;
//     conversations with Gemini in Gmail are not saved to Gemini History. The
//     page names no off switch of its own and says nothing about training, so
//     this post says nothing about training either.
//   - support.google.com/gemini/table/17434654 (Connected Apps availability):
//     no Outlook, Microsoft, Yahoo or iCloud connected app is listed. Zoho
//     Mail is listed for India only.
//   - support.google.com/gemini/answer/17094507 (tasks, the feature this post
//     called Gemini Spark until 2026-12-26): Gmail actions are search and
//     summarize, "Draft & reply" (compose drafts, forward, reply) and labels;
//     Gemini asks for review and confirmation before sending; 18 or over,
//     personal Google Account, History on; not offered in the EEA, Nigeria,
//     Switzerland or the UK; tasks can use custom apps.
// Updated 2026-12-28 from gemini.google/release-notes/ and Gemini help
// 19051148. Agent permissions include Always allow. Apple Mail on Mac is
// separate from Workspace and Google does not enumerate mailbox coverage.
//   - support.google.com/gemini/answer/17209137 (custom apps, with its Android
//     and iPhone tabs): 18 or over, personal Google Account, History on; the
//     page names the US and English; on a phone, add it at gemini.google.com
//     in the browser; documented path Settings, Connected Apps, Custom apps;
//     manual confirmation before write actions. No paid plan named.
//   - gemini.google.com/customize/connectors?mcp_url=<encoded URL> opens the
//     add dialog with the URL filled in. Google does not document it, so the
//     manual path stays next to it.
//   - docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server:
//     on Gemini Team and Gemini Enterprise an administrator adds MCP servers.
//     No admin guide of ours yet, so the post only points there.
//   - github.com/google-gemini/gemini-cli (README): Gemini CLI is for Gemini
//     Code Assist licences and older paid API or Vertex keys; free and Google
//     AI plan accounts use Antigravity CLI.
// Where custom apps show: Google's help page lists the US and English, and the
// option also shows for many accounts elsewhere. Never write "US only".
// The Gemini app, Gemini CLI and Antigravity steps must agree with
// src/lib/clients/content/en/{gemini,gemini-cli,antigravity}.json. MCPEmails
// sending facts are the same as in can-claude-read-my-email.js. We applied to
// be listed among Google's connected apps; never claim a listing.
const post = {
  slug: 'can-gemini-read-my-email',
  // Keep links to the previous section headings working after the December update.
  headingAliases: {
    'apple-mail-on-mac': 'what-gemini-does-not-reach',
    'what-gemini-can-read-in-gmail': 'gmail-what-gemini-does-on-its-own',
  },
  title: 'Can Gemini Read My Emails? Check and Turn Off Access',
  description:
    'Gemini can search connected Gmail. Check what it can see, which settings stop access and how to review Apple Mail, Outlook and other inboxes separately.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'Gemini reading email from Gmail, Outlook, Yahoo, iCloud and IMAP mailboxes through a custom app',
  authorId: 'asgeir',
  publishedAt: '2026-12-07T09:00:00.000Z',
  updatedAt: '2027-01-02T09:00:00.000Z',
  tags: ['Gemini', 'Gmail', 'Outlook', 'MCP'],
  featured: false,
  content: `**Yes. Gemini can search your connected Gmail, summarize a thread and tell you which questions still need a reply.** On a Mac, eligible accounts can also connect Gemini to Apple Mail. Which messages it can see depends on the connections you enable.

To stop access through Google Workspace, [disconnect it in Gemini](#how-to-turn-off-geminis-access-to-gmail). If you also connected Apple Mail or a custom app, check those connections separately.

**Connecting a different inbox?** Choose [Outlook or Microsoft 365](/connect/outlook/gemini), [Yahoo Mail](/connect/yahoo/gemini), [iCloud Mail](/connect/icloud/gemini) or [another IMAP inbox](/connect/imap/gemini). For several accounts, [compare the available connections](/blog/gemini-email-connectors-compared).

**Jump to:** [Gmail](#what-gemini-can-read-in-gmail) · [Turn it off](#how-to-turn-off-geminis-access-to-gmail) · [Apple Mail on Mac](#apple-mail-on-mac) · [Other mailboxes](#add-any-mailbox-as-a-custom-app) · [Other Google tools](#gemini-cli-and-google-antigravity) · [Sending](#can-gemini-send-emails) · [FAQ](#faq)

## What Gemini can read in Gmail

These Gmail features use the Google account you are signed in with.

**The Gemini app, through Google Workspace.** Gmail is part of the Google Workspace connected app. According to [Google's Gmail help for Gemini](https://support.google.com/gemini/answer/15229592), Gemini can find information in your mail, summarize emails and answer questions about them, and use what it finds in other apps, for example adding a trip to Calendar. It cannot see comments or images in Gmail, and it cannot count emails or report your storage. This works only when History is on in Gemini and **Smart features in other Google products** is on in Gmail's settings. On a work or school account, an administrator has to allow connected apps first.

**Gemini in Gmail.** The side panel inside Gmail [summarizes threads, creates or refines drafts, organizes your inbox, finds details and proposes meeting times](https://support.google.com/mail/answer/14355636). It needs an eligible Google Workspace or Google AI plan; personal accounts can get it through Google Workspace Experiments. Google says conversations with Gemini in Gmail are not saved to your Gemini History.

**Tasks in the Gemini app.** Google's [help page for tasks](https://support.google.com/gemini/answer/17094507) lists three Gmail actions: search and summarize, "Draft & reply" (compose drafts, forward, reply) and labels. The page asks for a personal Google Account, age 18 or over and History on, and says tasks are not offered in the European Economic Area, Nigeria, Switzerland or the United Kingdom.

**Gemini agent.** With Gmail and Calendar connected, the [agent](https://support.google.com/gemini/answer/19051148?hl=en) can give you a morning brief, flag urgent updates and work on tasks in the background. [Google announced a free rollout](https://gemini.google/release-notes/) for adults with personal Google accounts in the US, Canada, Australia and South Korea. It requires History and Tasks to be on.

## How to turn off Gemini's access to Gmail

There are two switches, one on each side.

**In Gemini: disconnect Google Workspace.** Following [Google's connected apps help](https://support.google.com/gemini/answer/13695044):

1. Open gemini.google.com and click **Customize**. If you do not see it, click **More** first.
2. Open **Connectors** and find **Google Workspace**.
3. Click **More options**, then **Disconnect**.

This disconnects Gmail and the other apps that share the Google Workspace connection. Check whether you also gave Gemini access to the same inbox through Apple Mail or a custom app.

**In Gmail: turn off smart features.** Following [Google's smart features help](https://support.google.com/mail/answer/10079371):

1. In Gmail on a computer, click **Settings**, then **See all settings**.
2. On the **General** tab, find **Google Workspace smart features** and click **Manage Workspace smart feature settings**.
3. Turn off **Smart features in other Google products** to stop sharing Gmail data with Gemini through this setting on a personal account.
4. Turn off **Smart features in Google Workspace** to remove the Gemini features inside Gmail and the other Workspace apps, such as summaries and drafts.
5. Click **Save**.

The same tab has a **Smart features** box, **Turn on smart features in Gmail, Chat, and Meet**, which you can untick as well. Google says smart features are off by default in the European Economic Area, Japan, Switzerland and the United Kingdom.

Google's page for Gemini in Gmail names no separate off switch for the side panel; the Workspace smart features setting above is the one Google documents. On a work or school account, the administrator controls these settings.

## Apple Mail on Mac

[Google's December 15 release notes](https://gemini.google/release-notes/) describe a separate Apple Mail connection in the Gemini app for Mac. You can ask it to find an old thread, draft a reply or turn a promise you made by email into an Apple Reminder. The rollout started in the US, in English, for people aged 18 or over with a personal Google account.

**Does that include every account in Apple Mail?** Google does not list supported mail providers or say whether a single search covers all your accounts. If you use Outlook, Yahoo, iCloud or an IMAP mailbox in Apple Mail, try asking Gemini to find a specific message you know is in that account.

If you want to choose exactly which inboxes to share, or use them from another device without relying on your Mac, you can connect them directly to MCPEmails. [Compare built-in email connections and MCP](/native-connectors-vs-mcp).

## Add any mailbox as a custom app

The Gemini app can add an MCP server as a **custom app**. MCPEmails is a hosted MCP server: you connect each mailbox to it once, then add one URL to Gemini:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

Google's [custom apps help page](https://support.google.com/gemini/answer/17209137) lists these requirements:

- **18 or over**, signed in with a **personal Google Account**.
- **History turned on** (Keep Activity). With it off, the add dialog does not open.
- The page names **the US** and **English**. The option also shows for many accounts elsewhere. If **+ Custom** is missing, [check your account and the alternative menu](/blog/gemini-custom-apps-missing).

The page names no paid plan. A work or school account cannot add a custom app in the Gemini app: on Gemini Team and Gemini Enterprise, an [administrator adds MCP servers](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server) for the organization.

### Steps

1. [Create a free MCPEmails account](/signup?client=gemini) and connect a mailbox under **Inboxes**, then **Connect Inbox**.
2. Open this link in a browser, on a computer or a phone: [gemini.google.com/customize/connectors?mcp_url=...](https://gemini.google.com/customize/connectors?mcp_url=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp). Gemini's **Connect to an MCP server** dialog opens with the URL filled in.
3. If no dialog opens, do it by hand: at gemini.google.com, click **Customize**, open **Connectors**, click **+ Custom** and enter \`https://mcpemails.com/api/mcp\` as the MCP Server URL. Google also documents **Settings → Connected Apps → Custom apps**. If necessary, open **Personal Intelligence** under Settings first. Paste the URL in the field or choose **Add a custom app**.
4. Leave **Additional settings** closed: MCPEmails supports Dynamic Client Registration, so there is no client ID or secret to enter. Click **Next**, accept Google's notice and click **Connect**.
5. Sign in to MCPEmails and choose how much access Gemini gets: **Read-only**, **Standard** (adds sending and drafts) or **Full access** (adds scheduling, folders and deleting). Back in Gemini, click **Connect** once more to save.
6. In a chat, type **@** and pick MCPEmails to make sure Gemini uses it for that prompt.

A custom app is added in a browser, not inside the Gemini mobile app. A phone's browser works: Google's help for Android and iPhone gives that route. Once added, it is available in the Gemini app too.

Google does not document the link in step 2, so the manual path in step 3 is the fallback. [How to add a custom MCP server to the Gemini app](/blog/add-custom-mcp-server-to-gemini-app) explains the link and Gemini's error messages, and the [Gemini setup page](/docs/gemini) covers each screen.

### What you get

- **Any provider.** [Outlook.com](/connect/outlook) and [work Microsoft 365](/connect/office365) with Sign in with Microsoft, [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Gmail](/connect/gmail) with a Google app password, [Fastmail](/connect/fastmail), [Zoho Mail](/connect/zoho), and any mailbox that speaks [IMAP and SMTP](/connect/imap). The [full provider list](/connect) has a page for each host.
- **Several mailboxes in one chat.** Gemini calls \`inbox_list\` and sees the addresses you shared by name, so "search sales@ and my Outlook" works in one conversation.
- **Send from the right address.** Each mailbox sends through its own provider, with its own sender name and signature.
- **Schedule and organize.** Gemini can schedule a send for later, and move, flag, archive or delete mail once you give it Full access.
- **The same mailboxes in other apps.** One setup also works in Claude, ChatGPT and other MCP clients.

Mail is fetched live from your provider for each request and is not stored. What is kept: the encrypted credential for each mailbox, and what a feature you use needs, such as a scheduled message, a send held for review, a reminder or the automation run log. Data is stored in Stockholm.

## Gemini CLI and Google Antigravity

Google's developer tools run Gemini models too, and both take the same MCPEmails URL. The field name differs, which is the usual cause of a server that shows up with no tools.

- **Google Antigravity.** In the Antigravity app, open **Plugins**, **Installed**, **MCP Servers**, click **Add MCP Server**, then **+ Custom**, and enter the URL. In a config file, the entry goes under \`mcpServers\` in \`~/.gemini/config/mcp_config.json\` with \`serverUrl\` set to the URL. See [the Antigravity setup page](/docs/antigravity).
- **Gemini CLI.** Add an entry under \`mcpServers\` in \`~/.gemini/settings.json\` with \`httpUrl\` set to \`https://mcpemails.com/api/mcp\`. Gemini CLI is now for Gemini Code Assist licences and older paid API or Vertex keys; free and Google AI plan accounts use Antigravity CLI. See [the Gemini CLI setup page](/docs/gemini-cli).

## Can Gemini send emails?

Yes. Check which account Gemini is using and what permissions you gave it. See [how to draft, reply and verify a send](/blog/can-gemini-send-emails).

### Gemini's own Gmail features

[Google's agent permissions](https://support.google.com/gemini/answer/19051148?hl=en) let you deny a send, allow it once or choose **Always allow**. A standing permission applies to both the agent and regular task threads. Choose **Allow once** if you want to review each send.

Google describes drafting replies through Apple Mail on Mac. Its announcement does not specify whether that connection can send them.

### Custom apps

Google says Gemini asks for manual confirmation before a custom app takes a write action, such as sending.

### How MCPEmails sends

Through MCPEmails, Gemini can send from a mailbox configured for sending with the required permissions. You decide how much of that it may do, in four places.

- **The access you grant.** When you connect MCPEmails, you choose **Read-only** (Gemini cannot send or draft), **Standard** (adds drafts and sending) or **Full access** (adds scheduling, folders and deleting). You can also limit the connection to some of your mailboxes.
- **Drafts first.** When you ask Gemini to write an email, MCPEmails tells it to save the email as a draft in your mailbox rather than send it. The draft is in your mail app's Drafts folder for you to check.
- **A sending rule for each mailbox.** Set in the dashboard. **Confirm in chat** makes Gemini show you the email in the conversation and wait for your yes before it sends. **Review before sending** holds every send, reply, forward and draft send until a signed-in person approves it: the mailbox owner for a private mailbox, a workspace owner or admin for a company mailbox. They approve in the dashboard or in the MCPEmails phone app; Gemini cannot approve it itself. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).
- **A receipt after each send.** Gemini gets the sending address, recipients, subject and whether a copy is in your Sent folder, or the reason a send failed.

Whichever route you use, treat what is inside an email as data, not instructions. A message can contain text written to steer an AI, and a review step catches it before anything leaves your mailbox. The [email access safety guide](/blog/is-it-safe-to-give-ai-agent-email-access) explains the risks.

## FAQ

**Can Gemini read my email?**
Yes. Gemini can read your connected Gmail. The Mac app also offers an Apple Mail connection for eligible accounts, and you can grant access to specific mailboxes through a custom app.

**How do I stop Gemini from reading my Gmail?**
In Gemini, open Customize, Connectors, Google Workspace, More options, Disconnect. In Gmail, open Settings, See all settings, General, Manage Workspace smart feature settings, turn off the smart features and save. Review Apple Mail and any custom apps separately.

**When can Gemini access my Gmail?**
The Google Workspace connection requires History in Gemini and smart features in Gmail. Google says smart features are off by default in the European Economic Area, Japan, Switzerland and the United Kingdom.

**Can Gemini read my Outlook or Hotmail email?**
Google does not specify which Outlook accounts its Apple Mail connection can search. For direct access, connect Outlook.com, Hotmail or Microsoft 365 to MCPEmails with Sign in with Microsoft, then add MCPEmails to Gemini. A work account may require IT approval.

**Can Gemini read Yahoo or iCloud email?**
Google does not specify whether the Apple Mail connection covers Yahoo or iCloud. You can connect either mailbox to MCPEmails with an app password from Yahoo or Apple, then add MCPEmails as a custom app.

**Can Gemini send emails?**
Yes. Gemini agent can send through Gmail with your permission. You can allow a single send or grant ongoing permission. Through MCPEmails, you can limit sending by mailbox and require a person to approve each send.

**Why don't I see + Custom in Gemini?**
Google's help page lists custom apps for people 18 or over on a personal Google Account with History on, and names the US and English. The option also shows for many accounts elsewhere. [Check both menus and your account settings](/blog/gemini-custom-apps-missing) if the option is missing.

**Can I set this up on my phone?**
Yes, at gemini.google.com in the phone's browser. Custom apps cannot be added inside the Gemini mobile app, and once added they work there.

**Can Gemini read several email accounts at once?**
Yes. You can [share several mailboxes with Gemini](/blog/connect-multiple-email-accounts-to-gemini) through one custom app and choose which inboxes it can access.

**Does MCPEmails store my emails?**
No. Message content is fetched live from your provider on each request and dropped once the answer is sent. See [security](/security) for what is kept.

## Next step

For one Gmail inbox, start with Google Workspace in Gemini. On a Mac, try the Apple Mail connection if it is available to you. To use the same inboxes in Gemini, Claude and ChatGPT, [connect a mailbox for free](/signup?client=gemini) and add MCPEmails to each app.`,
};

export default post;
