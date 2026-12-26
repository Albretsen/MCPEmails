// Facts about Claude's and ChatGPT's own connectors below were checked on
// 2026-09-29 against the vendors' help centres:
//   - support.claude.com/en/articles/10166901 (Google Workspace connectors):
//     Claude reaches "the Google account you've connected".
//   - claude.com/changelog/connect-multiple-google-accounts, read 2026-12-22:
//     since 2026-12-16 Claude connects more than one Gmail, Google Calendar or
//     Google Drive account and searches them in one chat; Customize, Gmail,
//     "Add another account"; beta; individual Free, Pro and Max plans;
//     claude.ai, desktop, iOS and Android. Team and Enterprise are not
//     stated: claim nothing for them either way.
//   - help.openai.com/en/articles/6825453 (ChatGPT release notes): 2026-08-28,
//     multiple accounts for the Gmail, Google Calendar and Google Contacts
//     plugins on Plus, Pro, Business and Enterprise; 2026-09-17, multiple
//     accounts extended to other plugins, all plans.
// Custom connector setup steps (Claude: Customize > Connectors > + Add > Add
// custom connector; ChatGPT: Plugins > Personal > Add > Add custom MCP server,
// no developer mode) were re-checked on 2026-10-26 against
// support.claude.com/en/articles/11175166 and help.openai.com/en/articles/12584461.
// The ChatGPT plan list was re-read on 2026-11-11: OpenAI names Business and
// Enterprise/Edu (full support) and Pro (read/fetch only); Go and Plus are not
// mentioned. Any Mailbox, the plugin, is a separate route and installs on every
// ChatGPT plan, Free, Go and Plus included (confirmed by the owner on
// 2026-12-22); a Business or Enterprise admin may need to allow it.
// This is the page meant to answer "connect multiple Gmail accounts to
// Claude": keep that question in the title, the description, the opening and
// the first H2.
// Re-check both before editing the "What the built-in connectors do" section;
// these products change monthly. Prices are deliberately not quoted: they are
// on /pricing, and a repricing must not leave this post wrong.
const post = {
  slug: 'multiple-email-accounts-in-claude-and-chatgpt',
  title: 'Connect Multiple Gmail Accounts to Claude and ChatGPT',
  description:
    "Connect multiple Gmail accounts to Claude with Add another account. When Claude's own connector is enough, and when one MCP connector for every mailbox fits.",
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'Several work and personal email accounts connected to Claude and ChatGPT through one MCP connector',
  authorId: 'asgeir',
  publishedAt: '2026-09-29T09:00:00.000Z',
  updatedAt: '2026-12-26T00:00:00.000Z',
  tags: ['Multiple inboxes', 'Claude', 'ChatGPT', 'MCP'],
  featured: false,
  content: `**Yes, you can connect multiple Gmail accounts to Claude.** Since 16 December 2026 Claude's own Gmail connector takes more than one Google account: in **Customize**, open **Gmail** and choose **Add another account**. ChatGPT's Gmail plugin has done the same since August 2026. If every mailbox you have is a Gmail account, that is all you need.

This guide gives those steps first. Then it covers what the built-in connectors leave out: your own address, info@, sales@ and the invoices inbox at different providers, answered in one chat and in both assistants.

**Jump to:** [Several Gmail accounts in Claude](#connect-multiple-gmail-accounts-to-claude) · [Built-in connectors](#what-the-built-in-connectors-do) · [One connector for every mailbox](#one-connector-for-every-mailbox) · [Claude setup](#add-it-to-claude) · [ChatGPT setup](#add-it-to-chatgpt) · [Plans](#how-many-mailboxes-each-plan-connects)

## Connect multiple Gmail accounts to Claude

1. In Claude, open **Customize** and open **Gmail**.
2. Choose **Add another account** and sign in with the next Google account.
3. In a chat, ask across them, for example "search my work and my personal Gmail for the Hetzner invoice".

[Anthropic's changelog](https://claude.com/changelog/connect-multiple-google-accounts) lists this as a beta for individual Free, Pro and Max plans, on claude.ai, the desktop app, iOS and Android. The same step adds more Google Calendar and Google Drive accounts.

**Who that is enough for.** Anyone whose mail is all in Gmail and who only needs it in Claude. There is nothing to install.

**When MCPEmails is the better fit:**

- **Gmail next to other providers.** Outlook.com, iCloud, Yahoo, or a company mailbox on its own domain or any IMAP host, in the same chat as Gmail.
- **The same mailboxes in every assistant.** One connection works in Claude, ChatGPT, Cursor and other MCP clients.
- **More control over sending.** A send can wait for your approval on mcpemails.com, outside the chat. A connection can be read-only. Sends can be scheduled for later.

## What the built-in connectors do

Both assistants ship their own mail connectors, and they have moved quickly, so here is where they stood in December 2026.

- **ChatGPT.** Since late August 2026 its own Gmail, Google Calendar and Google Contacts plugins can hold more than one account on Plus, Pro, Business and Enterprise, so a personal and a work Gmail can sit in the same conversation. In September OpenAI extended multiple accounts to other plugins. If every mailbox you have is a Google account, ChatGPT's own plugin may be all you need.
- **Claude.** Since 16 December 2026 the Gmail connector can hold more than one Google account, as a beta on individual Free, Pro and Max plans. The [steps are above](#connect-multiple-gmail-accounts-to-claude).

What neither is built for is the mailbox a company actually runs on its own domain when that domain is not on Google or Microsoft: IONOS, Zoho Mail, Namecheap Private Email, STRATO, Migadu, a cPanel host or your own server. Those speak IMAP and SMTP, and reaching them takes something that speaks IMAP. [How to connect any email account to Claude or ChatGPT](/blog/connect-any-email-to-claude-and-chatgpt) lists every route, including the other hosted services and the self-hosted ones.

## One connector for every mailbox

MCPEmails is a hosted MCP server. You connect each mailbox to it once, and your AI client reaches all of them through one URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Any mix of providers.** Gmail and Google Workspace (Google app password), Outlook and Microsoft 365 (Sign in with Microsoft), iCloud, Fastmail, Yahoo, Zoho, Yandex, and any mailbox that speaks IMAP and SMTP. There is a page per host under [connect](/connect), including [IONOS](/connect/ionos), [Zoho Mail](/connect/zoho), [Namecheap](/connect/namecheap), [STRATO](/connect/strato), [Migadu](/connect/migadu), [Google Workspace](/connect/google-workspace) and [Microsoft 365](/connect/office365).
- **The same mailboxes in both assistants.** It is a standard MCP server, so the one connection works in Claude and in ChatGPT, and in Cursor, VS Code and other MCP clients too. Add a mailbox once and every client sees it.
- **The agent knows which mailbox is which.** It calls \`inbox_list\` and gets every connected address with its display name. Every other tool names the mailbox it acts on, so you just say "in sales@" in plain language.
- **Replies leave from the right address.** Each mailbox sends through its own provider or SMTP server, with its own sender name and signature. A reply to a thread in support@ goes out from support@.

The mail an assistant reads is fetched live for each request and not stored. What is kept is what has to wait or what a feature you turn on needs, such as a message you schedule for later or a send held for your approval.

## Connect the mailboxes

In the MCPEmails dashboard, open **Inboxes**, then **Connect Inbox**, once per mailbox:

- **Company mailbox on its own domain.** Choose **IMAP** and type the address. Common hosts are recognised from the address, and a Google Workspace domain is recognised from its mail records, so the settings fill themselves in. Use the password or app password your host requires.
- **Gmail or Google Workspace.** A Google app password over IMAP. Google offers one only after 2-Step Verification is on, and on Workspace your administrator can switch app passwords and IMAP off.
- **Outlook or Microsoft 365.** Sign in with Microsoft. A work or school account may need its IT admin to approve the app once for the whole organisation.

Give each mailbox a clear display name, such as "Acme Sales" rather than "work2". It is what the agent reads to tell them apart, and it is the name recipients see.

## Add it to Claude

In claude.ai or Claude Desktop:

1. Open **Customize → Connectors**.
2. Click **+ Add**, then **Add custom connector**. Name it MCPEmails, paste \`https://mcpemails.com/api/mcp\` and click **Continue**.
3. Keep the detected sign-in settings, click **Add**, sign in to MCPEmails, and approve.
4. In a chat, click **+** at the lower left, choose **Connectors** and switch MCPEmails on.

Claude's Free plan allows one custom connector, and Pro and Max have no limit. On Team and Enterprise, an Owner adds it under **Organization settings → Connectors** and members click **Connect** under **Customize → Connectors**.

Every mailbox you connected is now available. The [Claude guide](/blog/connect-claude-to-email) has the details.

For two Outlook work accounts, see [how to connect multiple Microsoft 365 accounts to Claude](/blog/multiple-microsoft-365-accounts-in-claude). The walkthrough includes a test for each address and a separate path for delegated mailboxes.

## Add it to ChatGPT

**Quickest route: the plugin directory.** Since 16 November 2026, MCPEmails is in the ChatGPT plugin directory as **Any Mailbox**. In ChatGPT, open **Plugins**, search for Any Mailbox, click **Install plugin**, then **Connect**, and sign in to MCPEmails. Any Mailbox installs on every ChatGPT plan, including Free, Go and Plus. In a Business or Enterprise workspace, an admin may need to allow it first. If your workspace does not allow it, add a custom MCP server with the steps below.

A paid ChatGPT plan can add a custom MCP server on chatgpt.com in a browser; the mobile app cannot add one. OpenAI's help page lists Business and Enterprise/Edu, where an admin or owner adds it for the workspace, and read and fetch tools only on Pro; Go and Plus are not mentioned.

1. Open **Plugins**, then **Personal**, click **Add** at the top right and choose **Add custom MCP server**.
2. Name it MCPEmails, paste \`https://mcpemails.com/api/mcp\` under **Connection**, choose **OAuth**, tick **I understand and want to continue**, and click **Create as a plugin**.
3. Sign in with MCPEmails and approve.
4. In a chat, type **@** and pick MCPEmails. The pick applies to that message, so @mention it again when a follow-up needs your email.

The [ChatGPT guide](/blog/connect-chatgpt-to-email) covers the menus and the common errors.

## Prompts that use several mailboxes

> Go through sales@ and info@ and list every enquiry from this week that nobody has answered. One combined list, tagged with the mailbox it came from. Do not send or move anything.

> Find the Hetzner invoice from August. Search every connected mailbox and tell me which one it is in.

> Draft a reply from support@ to the latest delivery complaint. Show it to me before sending.

On Pro and Business, one call can search every mailbox at once. On Free and Personal one call reaches one mailbox, so "search every mailbox" is the agent running the search once per mailbox and merging the answers. Ask for one combined list, or you may get one report per account. [Managing multiple email accounts with AI](/blog/manage-multiple-email-accounts-with-ai) goes deeper into scoping, sender identity and per-mailbox review.

## Keep a human on the send button

Set a mailbox's **Sending rule** to **Review before sending** and every send, reply, forward, draft send and scheduled send from it waits for a signed-in approval: on the **Approvals** page in the dashboard, from the approval email, or in the MCPEmails phone app. It is set per mailbox, so the invoices inbox can be held while your own sends freely. It is included on every plan, Free too. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).

## How many mailboxes each plan connects

- **Free:** one mailbox.
- **Personal:** a few mailboxes, for one person.
- **Pro:** more mailboxes, still on one login.
- **Business:** a block of included mailboxes with a per-mailbox price above it, and for when a second person needs a login of their own.

A company with info@, sales@ and invoices@ plus your own address is four mailboxes, which puts you on Pro. Current mailbox counts and prices are on the [pricing page](/pricing), and [MCPEmails for business](/for/business) shows how one person runs every company mailbox from one agent.

If two people answer support@, [give each person their own mailbox permissions](/blog/shared-inbox-chatgpt-claude).

## FAQ

**How do I connect multiple Gmail accounts to Claude?**
In Claude, open **Customize**, open **Gmail** and choose **Add another account**, then sign in with the next Google account. Anthropic lists this as a beta for individual Free, Pro and Max plans.

**Can Claude use more than one email account at once?**
Yes. Claude's own Gmail connector can hold several Google accounts. For other providers, or a mix, connect each mailbox to MCPEmails, add one custom connector to Claude, and Claude sees all of them and names the mailbox on every call.

**Can ChatGPT use more than one email account?**
Its own Gmail plugin can now hold several Google accounts. For mailboxes that are not on Google, such as a company address at IONOS, Zoho or a cPanel host, install MCPEmails as the Any Mailbox plugin and every connected mailbox is available.

**Do I need a separate connector per mailbox?**
No. One connector URL covers every mailbox in your MCPEmails workspace, and the same URL works in Claude, ChatGPT and other MCP clients.

**Will a reply go out from the right address?**
Yes. Each mailbox sends through its own provider or mail server with its own display name and signature. To send from another address on an IMAP mailbox, add it in that mailbox's settings in the dashboard and verify it with the code emailed to that address. Outlook sends from the connected address, and a From address that is not verified is refused.

**Is the mail from all those accounts stored?**
The mail an assistant reads is not: it is fetched live from your provider on each request and discarded. The encrypted credential for each mailbox is kept, plus what a feature you turn on needs, such as a scheduled message. See [security](/security).

## Next step

[Start free](/signup) with your busiest mailbox, add the MCPEmails connector to Claude or ChatGPT, and ask what needs a reply today. Add the other mailboxes when you want one answer instead of several.`,
};

export default post;
