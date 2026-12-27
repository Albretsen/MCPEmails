const post = {
  slug: 'how-to-give-your-ai-agent-email-access',
  title: 'How to Give Your AI Agent Access to Email',
  description:
    'Give your AI agent read and send access to a real inbox over MCP: Gmail, Outlook, iCloud, Fastmail, or IMAP. How it works, the tools, security, and setup.',
  cover: '/blog/cover-how-to-give-your-ai-agent-email-access.svg',
  coverAlt: 'How to give your AI agent access to email over MCP (MCPEmails)',
  authorId: 'asgeir',
  publishedAt: "2026-06-02T09:00:00.000Z",
  updatedAt: "2026-12-26T09:00:00.000Z",
  tags: ['MCP', 'AI agents', 'Email', 'Tutorial'],
  featured: true,
  content: `To give an AI agent access to email, you connect your inbox to an MCP server and point your agent at one endpoint URL. The agent then gets a small set of tools for reading, searching, and sending mail. The hard part isn't the agent; it's doing this without leaking your password into a prompt, a log, or a vector store. That last mile is what this guide is about.

If you just want the fast path: connect an inbox in the dashboard, paste the MCP endpoint into [claude.ai](https://claude.ai), Claude Desktop, Cursor, or your own agent, and call \`inbox_list\` first. The rest of this post explains what's actually happening, why the security model matters, and how to wire up every supported provider.

## What "email over MCP" actually means

The [Model Context Protocol](https://modelcontextprotocol.io) is a standard way to expose tools to a language model over HTTP. An MCP email server presents your inbox not as raw IMAP, but as a handful of typed verbs the agent can call: list messages, read one, search, send, reply. The agent reasons over those verbs. It never touches the underlying mailbox protocol, and it never sees your credentials.

That's the whole idea behind [MCPEmails](/). One endpoint, one set of tools, any MCP-compatible client. If you want the ground-up explanation of the architecture, the companion post [what is an MCP email server](/blog/what-is-an-mcp-email-server) covers it in plain English.

## Why the last mile is hard

Hooking a model up to email looks trivial until you try it for real. Three things bite:

1. **Auth is different for every provider.** Outlook and Microsoft 365 want OAuth through Microsoft identity. Gmail wants a Google app password, which Google only lets you create once 2-Step Verification is on. iCloud wants an app-specific password, and Fastmail takes its own sign-in or an app password. Each has its own token refresh cycle and its own failure modes.
2. **Credentials are radioactive.** A mailbox password sitting in a chat transcript or a log line is a breach waiting to happen. You cannot let the model hold the secret.
3. **Email is shaped badly for agents.** MIME, threading headers, HTML versus plain text, attachments, folders that are really labels. The model needs a clean response, not RFC 5322.

The naive DIY fix (hand the model an IMAP library and your password) fails all three at once. Most "Gmail MCP server" repos on GitHub stop right there.

## How MCPEmails solves it

Four design decisions do the heavy lifting. They're the reason I trust this with my own inbox.

### Email is fetched live and never stored

Every tool call hits your provider in real time: IMAP/SMTP for Gmail, iCloud, Fastmail and the rest, or Microsoft Graph for Outlook. Message bodies, subjects, and attachments are handed to the agent and discarded immediately. The mail your agent reads is not cached, indexed, or warehoused. What is kept is the encrypted credential for each inbox, plus what a feature you turn on needs, such as a scheduled email or a send waiting for your approval. If you want the long version of why this matters, read [why "email never stored" matters](/blog/why-email-never-stored-matters).

### Credentials are AES-256-GCM encrypted at rest

The app password or OAuth token for each inbox is encrypted before it's written to the database. It's decrypted on our servers only when a request needs it, and it's never sent to your agent. The encryption key is kept as a server secret, separate from the database. So even a database leak hands an attacker ciphertext, not your inbox.

### Sending goes through your own provider

When the agent sends or replies, the mail leaves through your Gmail, your Microsoft 365, or your SMTP server. MCPEmails never relays from its own domain. Your deliverability and domain reputation stay entirely yours: no shared-IP spam-folder roulette.

### It's standard MCP over HTTP

The server speaks Streamable HTTP per the MCP 2025-06-18 spec. No SDK to install, no custom client. It drops into anything that speaks MCP.

## The tools your agent gets

A handful of consolidated, action-based tools cover the whole surface area: reading, composing, organizing, plus more for folders, scheduling, and contacts. The agent always starts with \`inbox_list\` to discover what's connected and grab each inbox's ID; it never hardcodes a UUID.

- \`inbox_list\`: discover connected accounts and their capabilities
- \`email_read\` (action \`list\`): paginated, newest-first, per inbox
- \`email_read\` (action \`read\`): parsed plain text, optional sanitized HTML, optional attachments
- \`email_read\` (action \`search\`): structured fields (sender, subject, dates, unread) translated to each provider's own search
- \`email_compose\` (action \`send\`): compose with CC/BCC, HTML, and attachments up to 15 MB total
- \`email_compose\` (action \`reply\`): same, and it sets the threading headers (In-Reply-To, References) for you
- \`email_organize\`: move, copy, flag, or archive (one action per call)

One thing to know up front: the tools themselves are **request and response**. The server answers when your agent asks, and the simplest way to react to new mail is to poll on a schedule, for example \`email_read\` (action \`list\`) with \`unread: true\`. If you want a push instead, Pro and Business workspaces can add a webhook under **API Keys** in the dashboard: MCPEmails then sends a signed POST to your URL when new mail arrives, with message IDs your agent opens with \`email_read\`. The [auto-responder build guide](/blog/build-email-auto-responder-mcp-agent) shows both patterns.

A morning-triage run reads like this:

\`\`\`json
{
  "step1": "inbox_list                  → finds your work Gmail",
  "step2": "email_read (action list)    → last 24h, unread: true",
  "step3": "email_read (action read)    → full body for anything urgent",
  "step4": "email_compose (action reply) → draft, or just summarize and wait"
}
\`\`\`

No password crossed the wire. The agent held capabilities, not credentials. For more ideas, see [7 things an AI agent can do with inbox access](/blog/7-things-ai-agent-can-do-with-inbox-access) and the deeper [triage and summarize walkthrough](/blog/ai-agent-triage-summarize-inbox).

## Supported providers and how each connects

You connect an inbox once in **Dashboard → Inboxes → Connect Inbox**. How you authenticate depends on the provider.

### OAuth providers (sign in, no password)

- **Outlook / Microsoft 365**: OAuth 2.0 via Sign in with Microsoft, over Microsoft Graph rather than IMAP. Personal Outlook.com, Hotmail, Live and MSN accounts connect straight away. Work or school Microsoft 365 accounts may need an IT admin to approve the app once for the whole organisation first; the dashboard gives you a link to send them. Setup details in [connect Outlook and Microsoft 365 to an AI agent](/blog/connect-outlook-microsoft-365-ai-agent-mcp).

### App-password providers

Gmail, iCloud, Fastmail, Yahoo, Zoho, Yandex, and any generic IMAP mailbox connect with an app-specific password. You generate the password in your provider's security settings and paste it into MCPEmails. Gmail app passwords come from your Google Account, and Google requires 2-Step Verification before it will create one. iCloud passwords come from account.apple.com; Fastmail takes an app password too (create one in Fastmail settings), or **Sign in with Fastmail** with no password at all, and Zoho has **Sign in with Zoho**. They all ride the same IMAP/SMTP transport and share an identical feature set. The full walkthrough lives in [connect iCloud, Fastmail, or any IMAP inbox to Claude](/blog/connect-icloud-fastmail-imap-to-claude).

## Connecting your AI client

Same endpoint, same tools, two ways in depending on whether your client speaks OAuth.

### OAuth-capable clients (no API key)

claude.ai, Claude Desktop, Cursor, and similar clients connect with OAuth 2.0 Authorization Code + PKCE and RFC 7591 Dynamic Client Registration. In claude.ai it's **Customize → Connectors → + Add → Add custom connector**, paste the MCP endpoint URL, click **Continue**, then **Add**, sign in to your MCPEmails account, and approve. The token carries exactly the access you pick on the consent screen: **Read-only**, **Standard** (adds sending and drafts), **Full access** (adds scheduling, folders and deleting), or a **Custom** set with each permission switched on or off. For step-by-step walkthroughs, see [set up Claude with your inbox](/blog/connect-claude-to-email) and [add your email to ChatGPT](/blog/connect-chatgpt-to-email).

### Clients without OAuth (API key)

Cline, JetBrains, custom scripts, and raw cURL use a scoped API key. Create one in **Dashboard → API Keys**, pick its scopes, and copy it (it's shown once). Pass it as \`Authorization: Bearer YOUR_API_KEY\`. Full setup for these is in [email for AI agents in Cursor, Cline, and VS Code](/blog/email-for-ai-agents-cursor-cline-vscode), and the trade-off between the two approaches is covered in [OAuth vs API keys for AI email access](/blog/oauth-vs-api-keys-ai-email-access).

Either way, you revoke any connection from the dashboard in one click. Grab the exact endpoint URL from [the docs](/docs); copy it from there rather than typing it by hand.

## Is this safe? And the rate limits

Yes, and the [is it safe to give an AI agent email access](/blog/is-it-safe-to-give-ai-agent-email-access) post makes the full case. The model holds scoped capabilities, not your password; credentials are encrypted; the mail it reads is not stored; sending stays on your provider; access revokes in one click.

On rate limits, each workspace has a per-minute ceiling that scales with your plan (see [pricing](/pricing)), and each API key gets per-minute, hourly and daily windows sized to that plan, so one key can use the whole ceiling and several keys share it. When you hit a limit the server returns a retryable error with a \`retry_after\` value in seconds. Honor it. And never blindly auto-retry an \`email_compose\` send, or you'll send duplicates: \`email_read\` with action \`send_status\` says whether it went out.

## Pricing

Plans are priced by connected inboxes. API keys are unlimited on every tier, and tiers also differ on burst rate, analytics history, team features, and support.

- **Free.** No card, forever. One connected inbox, usage analytics, the help center and email support.
- **Personal.** More inboxes for one person, a higher burst rate, longer analytics history, priority email support.
- **Pro.** For one person running a business: more inboxes again, a higher burst rate still, years of analytics history, and webhooks for new mail.
- **Business.** Everything in Pro, for a team, with members at no extra cost: each person's own mailboxes stay private, shared mailboxes are company-wide, a block of mailboxes is included with a per-mailbox price above it, roles, admins who approve held sends, an audit log with CSV export, and a separate workspace per client or business.

Current prices and inbox counts are on the [pricing page](/pricing).

## Get started

Connect an inbox, paste the endpoint into your agent, and call \`inbox_list\`. That's the whole onboarding. [Start free](/signup) or skim the [quick-start](/docs#quickstart); you'll have an agent reading real mail in a couple of minutes.`,
};

export default post;
