const post = {
  slug: 'connect-chatgpt-to-email',
  title: 'Connect ChatGPT to Your Email: Yahoo, iCloud, Outlook, IMAP',
  description:
    'Connect an existing inbox to ChatGPT with Any Mailbox, choose permissions and test IMAP access. Includes a custom MCP setup and Codex instructions.',
  cover: '/blog/cover-email-for-ai-agents-cursor-cline-vscode.svg',
  coverAlt:
    'Connect ChatGPT and OpenAI Codex to Gmail, Outlook, iCloud, Fastmail and IMAP email with MCPEmails',
  authorId: 'asgeir',
  publishedAt: '2026-09-15T09:00:00.000Z',
  updatedAt: '2026-12-27T00:00:00.000Z',
  tags: ['ChatGPT', 'Codex', 'MCP', 'Email', 'Tutorial'],
  featured: false,
  content: `For a mailbox on your own domain, use the [ChatGPT IMAP connector](/connect/imap/chatgpt). Add the inbox to MCPEmails, then choose **Any Mailbox** in ChatGPT. For Gmail or Outlook, check whether your workspace already offers the access you need.

Two OpenAI surfaces are involved, and they are set up differently. ChatGPT runs an OAuth flow in the browser, so there is no API key to paste. OpenAI Codex runs in your terminal and signs in through the browser too, after one command. Same endpoint, same tools.

**Jump to:** [ChatGPT setup](#step-2-add-the-connector-in-chatgpt) · [OpenAI Codex](#openai-codex-in-the-terminal) · [Troubleshooting](#troubleshooting)

## How to connect your work email to ChatGPT

Start by checking which apps your employer allows. If you already have access to an approved email app in ChatGPT, try it with a test message first. For an address like orders@example.com hosted outside Gmail or Outlook, [identify your mail provider](/connect/custom-domain) and connect the receiving mailbox in step 1. Choose the [ChatGPT connection](#step-2-add-the-connector-in-chatgpt) your workspace permits.

Keep the first connection limited to one work inbox. Send a test message from Outlook or webmail with a unique subject, then try this in a new chat.

> Search only orders@example.com for “Order test 218”. Show the sender, date and subject. Leave the message in place and make no changes.

If orders@ forwards to your personal address, connecting that inbox could also expose unrelated messages. Ask IT for a separate mailbox before [setting up a shared queue](/for/customer-support).

## What you need

- **ChatGPT, on any plan.** Any Mailbox installs on every ChatGPT plan, including Free, Go and Plus. In a Business or Enterprise workspace, an admin may need to allow it first. [Custom MCP servers](https://help.openai.com/en/articles/12584461) have separate requirements.
- **A free MCPEmails account.** [Create one here](/signup). The free plan holds one connected inbox and needs no card.
- **One mailbox.** Gmail, Outlook or Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex, or anything that speaks IMAP and SMTP.

If your ChatGPT workspace allows neither Any Mailbox nor a custom MCP server, the same inbox and URL already work in [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode) and the other [supported clients](/docs/clients).

## Step 1: Connect your inbox to MCPEmails

In the MCPEmails dashboard, open **Inboxes**, then **Connect Inbox**, then enter your email address.

### Gmail and Google Workspace

Gmail connects with a Google app password over IMAP. Turn on 2-Step Verification, create the app password at myaccount.google.com/apppasswords, and paste the 16 letters in with your full Gmail address; your normal Google password will not work. A Google Workspace admin can switch app passwords off for the domain, so ask them if the option is missing. The [Gmail walkthrough](/blog/connect-gmail-to-claude) has the steps.

### iCloud, Fastmail, Yahoo and Zoho

These want an app-specific password, not the password you type on the web. Create one at the provider, pick the provider in MCPEmails, and paste it in. Fastmail and Zoho also have a sign-in button on their card: **Sign in with Fastmail** and **Sign in with Zoho**. The [iCloud, Fastmail and IMAP guide](/blog/connect-icloud-fastmail-imap-to-claude) has the exact steps.

### Outlook and Microsoft 365

Outlook connects with Sign in with Microsoft, not an app password: choose **Outlook**, click **Connect with Microsoft**, and approve. Personal Outlook.com, Hotmail, Live and MSN accounts connect straight away. Work or school Microsoft 365 accounts may need an IT admin to approve the app once for the whole organisation first; the dashboard gives you a link to send them. The [Outlook and Microsoft 365 guide](/blog/connect-outlook-microsoft-365-ai-agent-mcp) has the details.

### Any other IMAP mailbox

Enter your email address and click **Continue**. Check the server names and ports against your host’s settings. Use a mailbox or app password as required. Under **Advanced settings** you can enter a separate username or choose **Receive only**. See the [provider matrix](/docs/providers) and [setup guides](/connect).

Connect more than one mailbox if your plan allows it. ChatGPT discovers them with \`inbox_list\`, so you never paste a mailbox id into a prompt.

## Step 2: Add the connector in ChatGPT

**Quickest route: the plugin directory.** Since 16 November 2026, MCPEmails is in the ChatGPT plugin directory as **Any Mailbox**. Open [Any Mailbox](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) in ChatGPT. The link works on a phone too. In the desktop app, open **Plugins** in the sidebar and search for Any Mailbox. Choose **Install plugin** if shown, then **Connect** when prompted, and sign in to MCPEmails. Any Mailbox installs on every ChatGPT plan, including Free, Go and Plus. In a Business or Enterprise workspace, an admin may need to allow it first. If your workspace does not allow it, add a custom MCP server with the steps below.

1. On chatgpt.com, open **Plugins**, select the plus button and choose **Add custom MCP server**. In a Business workspace an admin or owner does this.
2. Name it MCPEmails.
3. Under **Connection**, paste this URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Choose **OAuth**, tick **I understand and want to continue**, and click **Create as a plugin**.
5. Sign in with MCPEmails and approve.
6. Install the plugin you just created, then start a new chat, type **@** and pick MCPEmails. The pick applies to that message, so @mention MCPEmails again when a follow-up needs your email.

Pick OAuth, not "no authentication". This server refuses anonymous calls, so a connector created without authentication looks fine at setup and then fails on its first tool call, which is the confusing way round. With OAuth, ChatGPT registers itself and completes an authorization code flow with PKCE: no client id to create, no client secret anywhere. OpenAI moves these menus from time to time, so check the [ChatGPT setup page](/docs/chatgpt) for the current path.

## Step 3: Approve only the scopes you need

The consent screen is ours, not OpenAI's. For ChatGPT it opens on **Full access**, because ChatGPT does not come back to ask for more access later. Pick a narrower level before you click **Allow access** if you want one: **Read-only** is enough for triage, summarizing and finding things, and takes every irreversible action off the table. **Customize permissions** lists all nine permissions (read, search, send, folders, delete, drafts, contacts, scheduling and automations). The screen also lets every inbox in the workspace be reached by default, including ones you connect later; choose specific inboxes there to limit it.

Granting too little is recoverable. When a tool needs a permission ChatGPT's connection lacks, the tool result says which one is missing and asks ChatGPT to reconnect. A workspace owner or admin can also require [human approval](/blog/approve-ai-agent-email-sends) by setting an inbox to **Review before sending** in the dashboard, which holds every send, reply, forward, draft send and scheduled send until a signed-in person approves it.

## Step 4: Give ChatGPT a safe first task

Start read-only:

> Summarize my three newest unread emails and flag anything that needs a reply today. Do not send, move or delete anything.

ChatGPT finds the inbox first, then reads only the messages it needs. Once that works, try:

- "Find the invoice from Stripe from last month and tell me the amount."
- "Draft a reply to the latest message from Alex, but leave it as a draft."
- "Show me newsletters from this week I could archive, and wait for my confirmation."

For repeatable routines, start from the [inbox triage playbook](/blog/ai-agent-triage-summarize-inbox) or the [workflow prompt collection](/blog/ai-agent-email-workflows-and-prompts).

## What ChatGPT can do once it is connected

Try these tasks in order. Each requires the matching permissions.

- **Read-only**. Ask which inboxes are connected, then search one address for a sender and subject. Ask for text from a supported attachment.
- **Standard**. Save a reply as a draft and review it in your mail app. Sending also requires SMTP.
- **Full access or custom permissions**. Move a message to an existing folder or schedule a reply. Check the inbox's sending rule before relying on automatic delivery.

One limit to plan around: inside a chat, ChatGPT checks for new mail when you ask it to, not the moment a message lands. Nothing in the connector wakes ChatGPT on its own. (Your own code can be woken: Pro and Business workspaces can add a webhook under API Keys that posts to your URL when new mail arrives.)

## OpenAI Codex in the terminal

Codex is a different surface from ChatGPT on the web, and it is set up with a command. The terminal now signs in with a browser, so there is no key to create:

1. Run \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`. Codex detects that the server supports OAuth and opens your browser.
2. Sign in to MCPEmails, choose on the consent screen how much access Codex gets, and click **Allow access**.
3. If the browser did not open, run \`codex mcp login mcpemails\`.

A key as a Bearer header stays the way for a machine without a browser. In the dashboard, open **API Keys** and create a key, ticking only the scopes this agent needs. Put it in an environment variable and pass the name of that variable to \`codex mcp add\` with \`--bearer-token-env-var\`. Codex then sends the key in the \`Authorization: Bearer\` header. Key and OAuth connections hit the same endpoint and see the same tool catalogue. The only difference is where the token came from. To sanity-check the endpoint first, the [raw HTTP guide](/docs/curl) has a one-line \`tools/list\` call, and [OAuth vs API keys](/blog/oauth-vs-api-keys-ai-email-access) explains when each path is right.

Scope the access tightly. Read-only is usually correct for a coding agent: one that can summarize a support thread is useful, one that can send mail unattended is a different risk category.

## Troubleshooting

- **No option to add a custom MCP server.** Custom MCP servers are added on chatgpt.com in a browser, not in the mobile app. OpenAI offers them to Business, Enterprise and Edu workspaces only, and in a Business workspace an admin or owner creates it. On other plans, use Any Mailbox.
- **The connector fails on its first tool call.** It was probably created with no authentication. Delete it and recreate it with OAuth.
- **The connector is created, but ChatGPT answers without touching your mail.** Type **@** and select **Any Mailbox**, or the name you chose for your custom server.
- **The provider rejects your password.** Check the login name and whether your provider requires an app password. Some providers only issue one once two-factor authentication is on.
- **A custom IMAP connection times out.** Confirm the host, port and TLS mode. Port 993 normally uses implicit TLS; port 143 normally uses STARTTLS.
- **ChatGPT connects but sees no mail.** Check the inbox is active in the dashboard, confirm the connection holds \`read:email\`, and ask ChatGPT to call \`inbox_list\` first.

## FAQ

**Can ChatGPT read and send my email?**
Through the Any Mailbox plugin or a custom MCP server, yes: reading, searching, sending, replying, forwarding, organizing and scheduling, all limited to the scopes you approve at setup.

**Do I need an API key for ChatGPT?**
No. Choose OAuth and ChatGPT registers itself and completes the flow. API keys are for scripts and for machines without a browser.

**Is Codex set up the same way?**
No. Codex is set up from the terminal: run \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`, and Codex opens the browser for the same sign-in. A scoped API key on an \`Authorization: Bearer\` header is for machines without a browser. Same endpoint, same tools.

**Is my email stored on your servers?**
MCPEmails fetches messages from your provider when requested. It encrypts mailbox credentials and can retain content needed for features such as pending approvals and scheduled sends. ChatGPT receives the tool results under your workspace’s data settings.

**What does it cost?**
Free covers one connected inbox, with the limits listed on the [pricing page](/pricing). Paid plans add inboxes.

## Next step

[Start free](/signup), add the mailbox and open Any Mailbox in ChatGPT. Ask which inboxes it can access. See the [ChatGPT setup guide](/docs/chatgpt) or the [tool reference](/docs).`,
};

export default post;
