// Facts about ChatGPT's own email apps and its plugin directory, read on
// 2026-12-07 at:
//   - help.openai.com/en/articles/6825453 (ChatGPT release notes):
//     2026-06-08 "If you've connected Gmail or Outlook, you can now ask ChatGPT
//     to draft and send emails directly from the same conversation";
//     "Sending emails is available on the web for users on Plus, Pro,
//     Business, and Enterprise plans". 2026-07-09 "We're also replacing the
//     App Directory with the Plugin Directory". 2026-08-28 multiple accounts
//     for the Gmail, Google Calendar and Google Contacts plugins (paid plans);
//     2026-09-17 "You can now connect multiple accounts to plugins in
//     ChatGPT" (all plans). 2026-10-27 iCloud Mail and Calendar, "Available to
//     all ChatGPT plans on the web, desktop app, and iOS".
//   - help.openai.com/en/articles/11487775 (now "Connected apps in ChatGPT"):
//     "A plugin packages capabilities into a workflow and can include one or
//     more apps, skills, or both"; "An app connects ChatGPT to an external
//     service". help.openai.com/en/articles/20001256 (Plugins in ChatGPT):
//     plugins can include skills, connected apps and app templates.
//   - help.openai.com/en/articles/12515353 (Building with the Apps SDK): the
//     Apps SDK "is built on the Model Context Protocol (MCP)".
//   - help.openai.com/en/articles/12512241 (Outlook Email and Calendar apps):
//     search and retrieve messages; "Some actions require Microsoft
//     permissions that a Microsoft Entra administrator must approve"; a
//     workspace admin reviews each action; attachments from shared or
//     delegated mailboxes "can't currently be retrieved". It does not say
//     whether personal Microsoft accounts work (see
//     connect-chatgpt-to-outlook-com-hotmail.js for what users report).
//   - help.openai.com/en/articles/20001494: iCloud Mail uses an Apple
//     app-specific password, addresses ending @icloud.com, @me.com, @mac.com.
//     No OpenAI page says whether it sends, so this post does not claim it.
//   - help.openai.com/en/articles/12584461 (custom MCP servers): "available to
//     Business and Enterprise/Edu customers on ChatGPT web"; Pro gets read and
//     fetch only; "Mobile isn't supported"; on Business only admins and owners
//     create and publish. Plus, Go and Free are not mentioned: never claim
//     they can or cannot.
// MCPEmails facts: the Any Mailbox listing is src/lib/connect/chatgpt.mjs. Any
// Mailbox installs on every ChatGPT plan, Free, Go and Plus included (confirmed
// by the owner on 2026-12-22); a Business or Enterprise admin may need to allow
// it. The custom MCP server plan list above is a separate matter. The
// consent screen labels are messages/en/auth.json (authorize.*); drafts-first
// is SERVER_INSTRUCTIONS in supabase/functions/mcp-server/index.ts; review
// modes are messages/en/dashboard.json approvals.mode. Never print a tool
// count. Re-read the OpenAI pages before editing the built-in sections.
const post = {
  slug: 'can-chatgpt-read-my-email',
  title: 'Can ChatGPT Read My Email and Send Emails? Yes',
  description:
    'Yes. ChatGPT reads Gmail, Outlook and iCloud Mail through its own apps and sends from Gmail and Outlook on paid plans. Yahoo and IMAP need an MCP server.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'ChatGPT reading and sending email from Gmail, Outlook, iCloud, Yahoo and IMAP mailboxes',
  authorId: 'asgeir',
  publishedAt: '2026-12-07T09:00:00.000Z',
  updatedAt: '2026-12-26T00:00:00.000Z',
  tags: ['ChatGPT', 'Gmail', 'Outlook', 'MCP'],
  featured: false,
  content: `**Yes, ChatGPT can read your email, and on a paid plan it can send it too.** ChatGPT has its own apps for Gmail, Outlook and iCloud Mail, which you connect from the Plugin directory. Since June 2026, ChatGPT can draft and send email from the chat through Gmail or Outlook, on the web, for Plus, Pro, Business and Enterprise. Yahoo, a company mailbox on an IMAP host, a personal Outlook.com address, or several providers in one chat need an MCP server such as MCPEmails, installed as the Any Mailbox plugin or added as a custom MCP server.

This page sorts out which case you are in. Every fact about OpenAI's products was read on OpenAI's own help pages on 7 December 2026, and each section links the page it rests on.

**Jump to:** [Gmail and Outlook](#gmail-and-outlook-chatgpts-own-apps) · [iCloud Mail](#icloud-mail) · [What they miss](#what-the-built-in-apps-do-not-cover) · [Apps, plugins and MCP](#apps-plugins-and-the-apps-sdk-what-the-names-mean) · [MCPEmails](#how-mcpemails-fills-the-gap) · [Sending](#can-chatgpt-send-emails) · [FAQ](#faq)

## Gmail and Outlook: ChatGPT's own apps

ChatGPT connects to Gmail and to Outlook through apps that OpenAI lists in its Plugin directory. You install the plugin, sign in with your Google or Microsoft account, and ChatGPT can search and read your mail when a question needs it.

- **Read and search.** Both apps find and read messages. OpenAI's [Outlook article](https://help.openai.com/en/articles/12512241-outlook-email-and-calendar-apps-in-chatgpt) says search results include the message metadata and its plain-text body.
- **Draft and send.** The [ChatGPT release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) for 8 June 2026 say that with Gmail or Outlook connected, you can ask ChatGPT to draft and send email in the same conversation. Sending works on the web, on Plus, Pro, Business and Enterprise.
- **More than one account.** Since 28 August 2026 paid plans can connect several Google accounts, and since 17 September 2026 every plan can connect several accounts to a plugin.

Where they stop:

- **Outlook in a company needs admins.** Some Outlook actions need Microsoft permissions that a Microsoft Entra administrator approves for the organization, and a workspace administrator then turns on each action. Attachments from shared or delegated mailboxes cannot be retrieved yet.
- **Personal Outlook.com is unclear.** OpenAI's Outlook article does not say whether a personal Outlook.com or Hotmail address works, and people who try report being told only work and school accounts can connect. [Connect ChatGPT to Hotmail and Outlook.com](/blog/connect-chatgpt-to-outlook-com-hotmail) covers that case.
- **One provider per app.** Gmail and Outlook are separate apps. Each answers from its own mailboxes.

If all your mail is in Gmail and you are on a paid plan, the built-in Gmail app may be all you need.

## iCloud Mail

Since 27 October 2026 there is also an iCloud Mail plugin, on every ChatGPT plan, on the web, the desktop app and iOS. It signs in with an Apple app-specific password and takes an address ending in @icloud.com, @me.com or @mac.com. OpenAI describes it as finding emails and catching up on your inbox; its help pages do not say whether it can send. [ChatGPT's iCloud Mail plugin explained](/blog/chatgpt-icloud-mail-plugin) covers its limits, including why other accounts you read in Apple Mail are missing.

## What the built-in apps do not cover

- **Yahoo Mail and AOL.** OpenAI's pages list no Yahoo app.
- **Company mailboxes on an IMAP host**: Fastmail, Zoho Mail, IONOS, STRATO, a cPanel host or your own server. Follow the [ChatGPT IMAP connector guide](/connect/imap/chatgpt) to verify one mailbox before enabling sends.
- **Personal Outlook.com, Hotmail and Live**, as far as OpenAI documents.
- **Several providers in one answer**, so that one question searches info@, your own address and a Yahoo account together.
- **Sending on Free and Go.** The release note lists Plus, Pro, Business and Enterprise for sending.

## Apps, plugins and the Apps SDK: what the names mean

OpenAI has renamed these things more than once, so older guides use other words for the same thing.

- **Apps** connect ChatGPT to an outside service, such as Gmail. Older pages call them connectors, or ChatGPT apps.
- **Plugins** package one or more apps, skills and app templates into something you install. On 9 July 2026 OpenAI replaced the App Directory with the Plugin Directory, so what used to be the app directory is now the Plugin directory, under **Plugins** in the sidebar.
- **The Apps SDK** is how developers build apps for ChatGPT, and OpenAI says it [is built on the Model Context Protocol (MCP)](https://help.openai.com/en/articles/12515353-building-with-the-apps-sdk). An app is an MCP server, sometimes with a small interface that shows inside the chat.

That last point is why a third-party email service can sit next to OpenAI's own apps: it is an MCP server too.

## How MCPEmails fills the gap

MCPEmails is a hosted MCP server for email. You connect each mailbox to it once, and ChatGPT reaches all of them through one connection: Gmail with a Google app password, [Outlook.com and Microsoft 365](/connect/outlook) with Sign in with Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (or Sign in with Fastmail), Zoho (or Sign in with Zoho) and Yandex with an app password, and any mailbox that speaks [IMAP and SMTP](/connect/imap).

There are two ways to add it:

- **The Any Mailbox plugin.** MCPEmails is listed in the ChatGPT Plugin directory as Any Mailbox. Open **Plugins**, find Any Mailbox, click **Install plugin**, then **Connect**, and sign in to MCPEmails. Any Mailbox installs on every ChatGPT plan, including Free, Go and Plus. In a Business or Enterprise workspace, an admin may need to allow it first.
- **A custom MCP server.** On chatgpt.com, add \`https://mcpemails.com/api/mcp\` with OAuth. OpenAI's [help page on custom MCP servers](https://help.openai.com/en/articles/12584461) lists them for Business and Enterprise/Edu on the web, with read and fetch tools only on Pro, and not in the mobile app. On Business, an admin or owner adds it.

When you sign in, you choose how much ChatGPT gets: **Read-only**, **Standard** (adds drafts and sending), **Full access** (adds scheduling, folders and deleting), or **Custom**, and which mailboxes it may reach. Then type **@** in a chat and pick Any Mailbox, or just ask about your mail.

What you get beyond the built-in apps:

- **Several mailboxes in one chat.** ChatGPT calls \`inbox_list\`, sees every connected address and names the mailbox on each call. [Connect multiple Gmail accounts to Claude and ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt) covers that setup.
- **Schedule and organize.** ChatGPT can [schedule an email for later](/blog/schedule-email-with-claude-and-chatgpt), and move, flag, archive or delete mail once you give it Full access.
- **Read attachments.** ChatGPT can read a PDF, Word, Excel or other attachment, and download the file itself, without MCPEmails keeping it.
- **The same mailboxes elsewhere.** The connection is a standard MCP server, so the same mailboxes work in Claude, [Codex](/docs/codex), Cursor and other MCP clients.

Mail is fetched live from your provider for each request and is not stored. The [ChatGPT setup page](/docs/chatgpt) has every step and the errors people hit, and [Connect ChatGPT to your email](/blog/connect-chatgpt-to-email) walks through each provider.

## Can ChatGPT send emails?

Yes, through either route, with different controls.

### ChatGPT's Gmail and Outlook apps

Since 8 June 2026 ChatGPT can draft and send from the chat with Gmail or Outlook connected, on the web, on Plus, Pro, Business and Enterprise. In a work Outlook account, sending is one of the actions an administrator has to turn on first.

### How MCPEmails sends

ChatGPT sends from any connected mailbox, through that mailbox's own provider, so the message leaves from your real address with your sender name and signature. You decide how far that goes:

- **The access you grant.** Read-only cannot send or draft. Standard adds drafts and sending. You can also limit the connection to some of your mailboxes.
- **Drafts first.** When you ask ChatGPT to write an email, MCPEmails tells it to save a draft in your mailbox rather than send it. In ChatGPT the draft opens in an editable card in the chat, where you can change it, save it or send it.
- **A sending rule for each mailbox.** Set in the dashboard. **Confirm in chat** makes ChatGPT show you the email and wait for your yes. **Review before sending** holds every send until a signed-in person approves it: the mailbox owner for a private mailbox, a workspace owner or admin for a company mailbox. ChatGPT cannot approve it itself. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).
- **A receipt after each send**, naming the sending address, recipients and subject, or the reason a send failed.

Whatever you use, treat the text inside an email as data, not instructions: a message can be written to steer an AI. The [email access safety guide](/blog/is-it-safe-to-give-ai-agent-email-access) explains the risks.

## FAQ

**Can ChatGPT read my email?**
Yes, once a mailbox is connected. Gmail, Outlook and iCloud Mail have ChatGPT apps of their own in the Plugin directory. Yahoo, IMAP mailboxes and several providers at once connect through an MCP server such as MCPEmails.

**Can ChatGPT send emails?**
Yes. With Gmail or Outlook connected, ChatGPT can draft and send on the web on Plus, Pro, Business and Enterprise. Through MCPEmails, it sends from any connected mailbox if you granted sending access, and saves a draft first when you ask it to write one.

**Can ChatGPT read my Gmail?**
Yes, with the Gmail app from the Plugin directory, and since September 2026 you can connect more than one Google account. To read Gmail next to Yahoo, Outlook.com or a company mailbox in the same chat, connect them through MCPEmails.

**Can ChatGPT read my Outlook or Hotmail email?**
Work and school accounts can use ChatGPT's Outlook app, with the permissions an administrator approves. OpenAI does not document personal Outlook.com or Hotmail accounts; MCPEmails connects them with Sign in with Microsoft.

**Can ChatGPT read Yahoo Mail?**
Not with a built-in app. Connect Yahoo to MCPEmails with a Yahoo app password, then install Any Mailbox. The [Yahoo Mail guide](/blog/connect-yahoo-mail-to-chatgpt-and-claude) has the steps.

**What happened to the ChatGPT app directory?**
On 9 July 2026 OpenAI replaced the App Directory with the Plugin Directory. Apps still exist; they are now installed as part of plugins, from **Plugins** in the sidebar.

**Which ChatGPT plans can add a custom MCP server?**
OpenAI lists Business and Enterprise/Edu on the web, and Pro with read and fetch tools only. Its page does not mention Plus, Go or Free. Installing the Any Mailbox plugin is the other route. It installs on every ChatGPT plan, and a Business or Enterprise admin may need to allow it.

**Can Claude or Grok read my email too?**
Yes. See [Can Claude read my email?](/blog/can-claude-read-my-email) and [Can Grok read my email?](/blog/can-grok-read-my-email)

## Next step

If your mail is all in one Gmail account on a paid plan, try ChatGPT's Gmail app first. For anything else, [start free](/signup), connect a mailbox, install Any Mailbox and ask ChatGPT what needs a reply today.`,
};

export default post;
