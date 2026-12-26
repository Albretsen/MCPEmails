const post = {
  slug: 'connect-outlook-microsoft-365-ai-agent-mcp',
  title: 'Connect Outlook and Microsoft 365 to an AI Agent via MCP',
  description:
    'Connect Outlook.com or Microsoft 365 to your AI agent over MCP. Sign in with Microsoft, no app password. Work accounts may need IT admin approval once.',
  cover: '/blog/cover-connect-outlook-microsoft-365-ai-agent-mcp.svg',
  coverAlt: 'Connecting Outlook and Microsoft 365 to an AI agent over MCP',
  authorId: 'asgeir',
  publishedAt: "2026-05-18T09:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
  tags: ['Outlook', 'Tutorial', 'MCP', 'AI agents'],
  featured: false,
  content: `To connect an Outlook or Microsoft 365 mailbox to your AI agent, you add the inbox in the MCPEmails dashboard with **Sign in with Microsoft**, then point your agent at one MCP endpoint. There is no app password, no IMAP or SMTP settings, no Azure portal and no Graph server of your own. A personal Outlook.com account connects in a couple of minutes. A work or school Microsoft 365 account often needs one extra step first: an IT admin approves the app once for the whole organisation.

Most "AI for email" guides assume Gmail and stop there. If you live in Outlook, this is the Outlook-first version: which accounts connect straight away, what the admin approval step looks like, what your agent can do once it is connected, and the few places where Outlook behaves differently from Gmail.

## Personal accounts and work accounts are two different cases

Microsoft email is not one thing, and the difference decides how your connection goes.

- **Personal Microsoft accounts**: Outlook.com, Hotmail, Live and MSN addresses. You sign in with Microsoft, approve the permissions yourself, and you are connected. No admin is involved.
- **Work or school Microsoft 365 accounts**: these live in your organisation's Microsoft Entra tenant. Many organisations require an IT admin to approve a third-party app before anyone can use it. Microsoft's default consent policy (since late 2025) does not let employees approve mailbox read access for themselves, so in many tenants you will not be able to finish the connection alone. That is a Microsoft tenant policy, not something MCPEmails can switch off, and it applies to any third-party email app.

The admin approval is a one-time step for the whole organisation. Once it is done, every employee connects the normal way.

Each case also has a one-page summary: [Outlook.com](/connect/outlook) for personal accounts and [Microsoft 365](/connect/office365) for work and school accounts.

## Connect your Outlook or Microsoft 365 inbox

Two parts: connect the mailbox, then connect the agent. They are separate on purpose. The mailbox connection lets MCPEmails reach your mailbox, and the agent connection lets your AI client reach MCPEmails.

### Step 1: Add the inbox

1. [Start free](/signup) and open the dashboard.
2. Go to **Inboxes → Connect Inbox** and pick **Outlook**.
3. Click **Connect with Microsoft**. You are sent to Microsoft's own sign-in page.
4. Sign in with your Microsoft account and complete MFA if your account uses it.
5. Review the consent screen and approve. Microsoft shows the app as coming from a verified publisher, and it asks for permission to read and write your mail, send mail as you, and keep access until you disconnect.

MCPEmails stores the resulting OAuth token encrypted, not a copy of your mailbox. You never type your Microsoft password into MCPEmails, and there is no app password to generate. That is the main difference from the IMAP providers: [iCloud, Fastmail, and generic IMAP mailboxes](/blog/connect-icloud-fastmail-imap-to-claude) use an app-specific password instead (Fastmail also has its own sign-in).

### If your organisation has to approve the app first

On a work or school account, Microsoft may stop you before the consent screen and say that admin approval is required. When that happens, the dashboard gives you a shareable approval link:

1. Copy the link and send it to your IT admin.
2. Your admin opens it, signs in with their Microsoft admin account, and approves MCPEmails once for the whole organisation. They do not need an MCPEmails account.
3. Come back to the dashboard and connect Outlook as in Step 1. It now goes through like a personal account.

To show your admin exactly which permissions they approve, send them [the Microsoft 365 admin approval page](/docs/microsoft-365-admin-consent) along with the link.

Your admin approves the app for the organisation, and each person still signs in with their own account and connects only their own mailbox.

### If the account has no Exchange mailbox

Some Microsoft accounts have no Exchange Online mailbox, for example an admin account without an Exchange licence, or an organisation whose mail is hosted somewhere else. MCPEmails refuses those accounts because there is nothing to connect, and tells you so. If your mail actually lives on another server, connect the address with IMAP instead.

### If it is a shared or delegated mailbox

A shared mailbox has no sign-in of its own, so you connect it through yours. Go to **Inboxes → Connect Inbox**, pick **Outlook**, tick **Shared or delegated mailbox**, enter the mailbox's address, click **Connect with Microsoft** and sign in with your own work account. You need Full Access to read the mailbox, and Send As or Send on Behalf to send from it. An admin approval given earlier for ordinary mailboxes does not cover shared ones: tick the box first, then send your admin the new approval link.

### Step 2: Connect your agent

You connect a client once, and the same setup works for every inbox on your account. For OAuth-capable clients (claude.ai, Claude Desktop, Cursor), in claude.ai it is:

**Customize → Connectors → + Add → Add custom connector → paste the URL → Continue → Add → sign in & approve.**

The endpoint is:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

When you click **Add**, you sign in to your MCPEmails account and pick the access on our consent screen: **Read-only**, **Standard** (adds sending and drafts), **Full access** (adds scheduling, folders and deleting), or **Custom** to switch permissions on one by one. No API key changes hands.

For clients that do not speak OAuth (Cline, JetBrains plugins, your own scripts, raw cURL), generate a scoped key in **Dashboard → API Keys** and send it as \`Authorization: Bearer YOUR_API_KEY\`. The full walk-through for those clients lives in [email for AI agents in Cursor, Cline, and VS Code](/blog/email-for-ai-agents-cursor-cline-vscode). If you are weighing the two approaches, [OAuth vs API keys for AI email access](/blog/oauth-vs-api-keys-ai-email-access) lays out the trade-offs.

Using two separate work sign-ins? Follow [multiple Microsoft 365 accounts in Claude](/blog/multiple-microsoft-365-accounts-in-claude) to test each address and troubleshoot a missing mailbox.

## Microsoft Graph, under the hood

Outlook connects through Microsoft Graph, not IMAP. Every tool call your agent makes goes to Graph in real time: read a message, and MCPEmails fetches it from Graph, hands the result to your agent, and discards it. Send a message, and it goes out through Graph from your real address, so your deliverability and reputation stay yours. MCPEmails never relays mail from its own domain.

## What your agent can do with an Outlook inbox

- Read and search mail.
- Send, reply and forward. A message you send can carry up to 15 MB of attachments, and downloading an attachment or forwarding an original with its attachments works up to 25 MB.
- Work with drafts, and schedule a send for later.
- Work with folders, including nested folders.
- Move, copy and archive messages.
- Flag and unflag messages, and mark them read or unread.
- Move messages to Deleted Items, or delete them permanently.
- Use the signature you set for that inbox on every message the agent sends.

### Where Outlook differs from Gmail

**Folders, not labels.** Outlook organises mail in folders. The label tools are Gmail-only, so on an Outlook inbox your agent files mail by moving it into a folder. The one exception is automations: an automation's label action applies an Outlook category to the message.

**Search.** Outlook search runs on Microsoft Graph's own search. One Graph limitation matters: a text search cannot be combined with the unread, has-attachment, flagged or date filters. When your query includes text, those filters are not applied, and the result tells your agent which ones were left out. If you need both, search for the text first and let the agent narrow the results it gets back.

**New Outlook.com accounts.** Microsoft may temporarily block sending from a brand-new Outlook.com account that sends many messages in a short burst. That is Microsoft's anti-abuse protection. If sending fails on a new account, send at a slower pace and try again later.

## A workflow worth setting up

Here is a triage loop that works well on an Outlook inbox. Once or twice an hour, the agent:

1. Lists unread mail in the inbox.
2. Reads anything that looks time-sensitive.
3. Summarizes the batch and drafts replies for the ones you would obviously answer.
4. Leaves everything unread until you confirm.

MCPEmails does not push new mail to your agent, so the agent checks on a schedule you choose. For triage that is fine. For the polling patterns that hold up, read [how to triage and summarize an inbox](/blog/ai-agent-triage-summarize-inbox).

## Compared to building your own Microsoft 365 server

The self-hosted Outlook MCP servers on GitHub all hit the same wall: the Entra app registration, admin consent and Graph token lifecycle are the actual work, and you own them forever. The self-hosted MCPEmails stack is IMAP and SMTP only. The Outlook connector stays on the hosted product, so a self-hoster who wants it would have to register their own Microsoft Entra app. With the hosted approach, the token is encrypted at rest, decrypted only at call time, and you can disconnect the inbox from the dashboard at any time. [Hosted vs self-hosted](/blog/hosted-vs-self-hosted-gmail-mcp-server) goes deeper on the trade-offs.

If you want the conceptual background on why this layer exists at all, the [complete guide to giving your AI agent email access](/blog/how-to-give-your-ai-agent-email-access) is the place to start. Otherwise, [start free](/signup), connect your Outlook inbox, point your agent at the endpoint, and give it something to read.`,
};

export default post;
