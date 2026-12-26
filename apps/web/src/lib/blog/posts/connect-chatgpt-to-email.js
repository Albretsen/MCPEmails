const post = {
  slug: 'connect-chatgpt-to-email',
  title: 'Connect Work Email on Your Own Domain to ChatGPT',
  description:
    'Connect a work mailbox on your own domain to ChatGPT with Any Mailbox: find your mail host, add the IMAP settings, limit access to one inbox and test it.',
  cover: '/blog/cover-email-for-ai-agents-cursor-cline-vscode.svg',
  coverAlt:
    'Connect ChatGPT and OpenAI Codex to Gmail, Outlook, iCloud, Fastmail and IMAP email with MCPEmails',
  authorId: 'asgeir',
  publishedAt: '2026-09-15T09:00:00.000Z',
  updatedAt: '2026-12-26T00:00:00.000Z',
  tags: ['ChatGPT', 'IMAP', 'MCP', 'Email', 'Tutorial'],
  featured: false,
  content: `To connect work email on your own domain to ChatGPT, add the mailbox to MCPEmails with your mail host's IMAP and SMTP settings, then open [Any Mailbox in ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e), select **Connect** and sign in. Any Mailbox is the MCPEmails plugin in the ChatGPT plugin directory, and it installs on every ChatGPT plan. ChatGPT's own Gmail and Outlook plugins reach mailboxes hosted by Google and Microsoft, so an address at a web host or on your own server needs this route.

This guide is for an address like orders@example.com. For a personal Outlook.com, Hotmail, Yahoo, iCloud or Gmail address, use the [ChatGPT setup page](/docs/chatgpt), which links a guide for each.

**Jump to:** [Find your mail host](#step-1-find-out-who-hosts-the-mailbox) · [Connect the mailbox](#step-2-connect-the-mailbox-to-mcpemails) · [Add it to ChatGPT](#step-3-open-any-mailbox-in-chatgpt) · [Troubleshooting](#troubleshooting)

## How to connect your work email to ChatGPT

Start by checking which apps your employer allows. If you already have access to an approved email app in ChatGPT, try it with a test message first. For an address like orders@example.com hosted outside Gmail or Outlook, [identify your mail provider](/connect/custom-domain) and connect the receiving mailbox in step 2. Choose the [ChatGPT connection](#step-3-open-any-mailbox-in-chatgpt) your workspace permits.

Keep the first connection limited to one work inbox. If orders@ forwards to your personal address, connecting that inbox could also expose unrelated messages. Ask IT for a separate mailbox before [setting up a shared queue](/for/customer-support).

## What you need

- **ChatGPT, on any plan.** Any Mailbox installs on every ChatGPT plan, including Free, Go and Plus. In a Business or Enterprise workspace, an admin may need to allow it first.
- **A free MCPEmails account.** [Create one here](/signup). The free plan holds one connected inbox and needs no card.
- **The mailbox's sign-in details.** The full email address, its password or an app password, and the IMAP and SMTP server names from your mail host.

## Step 1: Find out who hosts the mailbox

The domain in your address does not say where the mailbox lives. Three cases cover most company addresses:

- **Google Workspace.** The mailbox is a Gmail mailbox, and ChatGPT's own Gmail plugin may be all you need if your workspace allows it. To use it through Any Mailbox, connect it with a Google app password. See [Google Workspace setup](/connect/google-workspace).
- **Microsoft 365.** OpenAI describes its own Outlook plugin for work and school accounts, with an administrator's approval. Through Any Mailbox, choose **Outlook** and click **Connect with Microsoft**. A work or school Microsoft 365 account may need an IT admin to approve the app once for the whole organisation; the dashboard gives you a link to send them. See [Microsoft 365 setup](/connect/office365).
- **A web host or your own server.** A mailbox at IONOS, STRATO, a cPanel host or a mail server your company runs is an IMAP mailbox. ChatGPT has no plugin of its own for it. The rest of this guide covers this case.

If you do not know which one you have, type the address into the [IMAP and SMTP settings lookup](/tools/email-settings-lookup). It reads the domain's MX records and shows which provider runs the mailbox, with the server names and ports.

## Step 2: Connect the mailbox to MCPEmails

In the MCPEmails dashboard, open **Inboxes**, then **Connect Inbox**. Choose **IMAP / SMTP**, then **Enter credentials**. Check the server names and ports against your host’s settings. Use a mailbox or app password as required. Under **Advanced settings** you can enter a separate username or choose **Receive only**.

The [ChatGPT IMAP connector page](/connect/imap/chatgpt) explains each field, and [IONOS](/connect/ionos/chatgpt) and [STRATO](/connect/strato/chatgpt) have pages with their own server names. Every other host is in the [setup guides](/connect) and the [provider matrix](/docs/providers).

Connect more than one mailbox if your plan allows it. ChatGPT discovers them with \`inbox_list\`, so you never paste a mailbox id into a prompt.

## Step 3: Open Any Mailbox in ChatGPT

[**Open Any Mailbox in ChatGPT**](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) and select **Connect** (or **Install plugin** first, if you see it). If you are signed out, ChatGPT asks you to log in and brings you back to the same page. The link works on a phone too. In the desktop app, open **Plugins** in the sidebar and search for Any Mailbox.

In a Business or Enterprise workspace, an admin may need to allow Any Mailbox first. If the workspace does not allow it, an admin can add MCPEmails as a custom MCP server instead. OpenAI offers [custom MCP servers](https://help.openai.com/en/articles/12584461) to Business, Enterprise and Edu workspaces, on chatgpt.com only:

1. On chatgpt.com, open **Plugins**, select the plus button and choose **Add custom MCP server**.
2. Name it MCPEmails and paste this URL under **Connection**:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

3. Choose **OAuth**, tick **I understand and want to continue**, and click **Create as a plugin**.
4. Sign in with MCPEmails and approve.
5. In a chat, type **@** and pick MCPEmails. The pick applies to that message, so @mention MCPEmails again when a follow-up needs your email.

OpenAI moves these menus from time to time, so check the [ChatGPT setup page](/docs/chatgpt) for the current path.

## Step 4: Limit ChatGPT to the work inbox

The consent screen is ours, not OpenAI's. For ChatGPT it opens on **Full access**, because ChatGPT does not come back to ask for more access later. For a first connection, choose **Read-only** and **Specific inboxes**, untick every mailbox except the work address, then click **Allow access**. **Read-only** is enough for triage, summarizing and finding things, and takes every irreversible action off the table. **Customize permissions** lists all nine permissions (read, search, send, folders, delete, drafts, contacts, scheduling and automations).

Granting too little is recoverable. When a tool needs a permission ChatGPT's connection lacks, the tool result says which one is missing and asks ChatGPT to reconnect. An inbox owner can also require [human approval](/blog/approve-ai-agent-email-sends) in the dashboard, which holds every send, reply, forward, draft send and scheduled send until a person releases it.

## Step 5: Check it with one message

Send a test message to the work address from Outlook or webmail with a unique subject, then try this in a new chat.

> Search only orders@example.com for “Order test 218”. Show the sender, date and subject. Leave the message in place and make no changes.

If ChatGPT answers without looking at your mail, type **@** and pick Any Mailbox. Once the search works, try:

- "Find the invoice from Stripe from last month and tell me the amount."
- "Draft a reply to the latest message from Alex, but leave it as a draft."
- "Show me newsletters from this week I could archive, and wait for my confirmation."

For repeatable routines, start from the [inbox triage playbook](/blog/ai-agent-triage-summarize-inbox) or the [workflow prompt collection](/blog/ai-agent-email-workflows-and-prompts).

## What ChatGPT can do once it is connected

Try these tasks in order. Each requires the matching permissions.

- **Read-only**. Ask which inboxes are connected, then search one address for a sender and subject. Ask for text from a supported attachment.
- **Standard**. Save a reply as a draft and review it in your mail app. Sending also requires SMTP.
- **Full access or custom permissions**. Move a message to an existing folder or schedule a reply. Check the inbox approval settings before relying on automatic delivery.

One limit to plan around: inside a chat, ChatGPT checks for new mail when you ask it to, not the moment a message lands. Nothing in the connector wakes ChatGPT on its own. (Your own code can be woken: Pro and Business workspaces can add a webhook under API Keys that posts to your URL when new mail arrives.)

## Troubleshooting

- **ChatGPT answers without touching your mail.** Type **@** and select **Any Mailbox**, or the name you chose for your custom server.
- **Any Mailbox cannot be installed in your workspace.** In a Business or Enterprise workspace an admin decides which plugins members can use. Ask them to allow it.
- **No option to add a custom MCP server.** Custom MCP servers are added on chatgpt.com in a browser, not in the phone apps, and OpenAI offers them to Business, Enterprise and Edu workspaces. In a Business workspace only an admin or owner can create one.
- **The provider rejects your password.** Check the login name and whether your provider requires an app password. Some providers only issue one once two-factor authentication is on.
- **A custom IMAP connection times out.** Confirm the host, port and TLS mode. Port 993 normally uses implicit TLS; port 143 normally uses STARTTLS.
- **ChatGPT connects but sees no mail.** Check the inbox is active in the dashboard, confirm the connection holds \`read:email\`, and ask ChatGPT to call \`inbox_list\` first.
- **ChatGPT reads mail but cannot send.** Check that SMTP is connected for the mailbox and that the connection has send permission. If the inbox requires approval, look under Approvals in the dashboard for a held send.

## FAQ

**Can I connect my business email to ChatGPT?**
Yes. Connect the mailbox to MCPEmails, open Any Mailbox in ChatGPT and sign in. It works for an address on your own domain whether the mailbox is at a web host, at Google Workspace or at Microsoft 365.

**Does ChatGPT work with IMAP email?**
Not by itself. ChatGPT's own mail plugins are for Gmail, Outlook and iCloud Mail. Any Mailbox connects any mailbox that speaks IMAP and SMTP.

**Do I need an API key for ChatGPT?**
No. Any Mailbox signs in with OAuth, and so does a custom MCP server when you choose OAuth. API keys are for scripts and for clients that cannot run a browser sign-in. OpenAI Codex has its own [setup page](/docs/codex).

**Is my email stored on your servers?**
MCPEmails fetches messages from your provider when requested. It encrypts mailbox credentials and can retain content needed for features such as pending approvals and scheduled sends. ChatGPT receives the tool results under your workspace’s data settings.

**What does it cost?**
Free covers one connected inbox. Paid plans add inboxes; see the [pricing page](/pricing).

## Next step

[Start free](/signup), add the mailbox and open Any Mailbox in ChatGPT. Ask which inboxes it can access. For other mailboxes, see the [ChatGPT setup guide](/docs/chatgpt) or the [tool reference](/docs).`,
};

export default post;
