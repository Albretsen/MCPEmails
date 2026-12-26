const post = {
  slug: 'connect-claude-to-email',
  title: 'Connect Claude to Any Email: iCloud, Apple Mail, Yahoo, IMAP',
  description:
    'Connect Claude to iCloud, Yahoo, Outlook or any IMAP inbox over MCP, including accounts you read in Apple Mail. Two minutes, no code, nothing stored.',
  cover: '/blog/cover-connect-email-to-ai-agent-under-2-minutes.svg',
  coverAlt:
    'Connect Claude to Gmail, Outlook, iCloud, Fastmail, Yahoo, Zoho, and IMAP email with MCPEmails',
  authorId: 'asgeir',
  publishedAt: '2026-07-28T09:00:00.000Z',
  updatedAt: '2026-12-26T00:00:00.000Z',
  tags: ['Claude', 'MCP', 'Email', 'Tutorial'],
  featured: false,
  content: `To connect Claude to your email, connect the mailbox to MCPEmails once, then add MCPEmails to Claude with one button and sign in. It works with iCloud, Yahoo, Outlook, Gmail, Fastmail, Zoho and any other IMAP mailbox, including accounts you read in Apple Mail. Claude's own connectors cover Gmail and Microsoft 365; MCPEmails adds the other providers, puts several mailboxes in one chat and lets you require approval before a send.

There is no code to write, no SDK to install, and no API key when you connect through Claude's OAuth flow. Email is fetched live from your provider for each request and is not stored by MCPEmails.

**Jump to your provider:** [Gmail](#gmail-and-google-workspace) · [iCloud](#icloud-mail) · [Apple Mail](#apple-mail) · [Fastmail](#fastmail) · [Outlook](#outlook-and-microsoft-365) · [Yahoo, Zoho, Yandex, or custom IMAP](#yahoo-zoho-yandex-and-custom-imap)

## How to connect company email to Claude

First confirm that your company allows Claude to access this mailbox. Check your [business email host](/connect/custom-domain) even if you use Apple Mail or Outlook to read messages. A hosted mailbox may need the IMAP settings from your provider, while [Microsoft 365](/connect/office365) uses Microsoft sign-in.

Connect the mailbox in step 1. When authorizing the connector in step 2, check the workspace name and limit access to the company address you need. In a fresh conversation, ask Claude to list the connected addresses without opening any messages. If an unrelated address appears, review the connection permissions before searching.

For two work sign-ins, follow [multiple Microsoft 365 accounts in Claude](/blog/multiple-microsoft-365-accounts-in-claude). For several people answering support@, see [shared team mailboxes](/for/teams).

## What you need

- **Claude** on the web (claude.ai), in Claude Desktop or on your phone. Every Claude plan can add custom connectors: Free allows one, and Pro, Max and Ultra allow more.
- A free **MCPEmails** account: [create one here](/signup).
- One email inbox. Outlook connects with Sign in with Microsoft. Gmail, iCloud, Fastmail (or Sign in with Fastmail), Yahoo, Zoho (or Sign in with Zoho), and most other providers use an app-specific password.

## Step 1: Connect your inbox to MCPEmails

In the MCPEmails dashboard, open **Inboxes → Connect Inbox**, then choose your provider.

### Gmail and Google Workspace

Choose **Gmail**, create a Google app password at myaccount.google.com/apppasswords (Google only offers one once 2-Step Verification is on), and paste the 16 letters in with your full Gmail address. Your normal Google password will not work here, and you can revoke the app password anytime. Follow the [Gmail-specific walkthrough](/blog/connect-gmail-to-claude) if a Workspace administrator has switched app passwords off for your domain. See [Gmail settings and limits](/connect/gmail) and the [Google Workspace setup page](/connect/google-workspace).

### iCloud Mail

Create an app-specific password in your Apple Account, choose **iCloud**, and enter that password, not your normal Apple Account password. The [iCloud and IMAP walkthrough](/blog/connect-icloud-fastmail-imap-to-claude) includes the exact provider steps. See also [Connect iCloud Mail to Claude](/connect/icloud).

### Apple Mail

Apple Mail is a mail app, so Claude connects to the account behind it rather than to the app. An iCloud address connects as described above. A Gmail, Outlook, Yahoo or work account connects through its own provider. Folders kept only On My Mac are not on any server, so Claude cannot see them. Nothing has to run on your Mac.

### Fastmail

Choose **Fastmail** and click **Sign in with Fastmail**, or create an app password with Mail access in Fastmail and paste it into MCPEmails. Keep a generated password until the connection test succeeds. See [Fastmail settings for Claude](/connect/fastmail).

### Outlook and Microsoft 365

Outlook connects with Sign in with Microsoft, not an app password: choose **Outlook**, click **Connect with Microsoft**, and approve. Personal Outlook.com, Hotmail, Live and MSN accounts connect straight away. Work or school Microsoft 365 accounts may need an IT admin to approve the app once for the whole organisation first; the dashboard gives you a link to send them. The [Outlook and Microsoft 365 guide](/blog/connect-outlook-microsoft-365-ai-agent-mcp) has the details. See the [Outlook setup page](/connect/outlook) or the [Microsoft 365 setup page](/connect/office365).

### Yahoo, Zoho, Yandex, and custom IMAP

Yahoo, Zoho and Yandex each have their own card: create an app password at the provider, pick its card, and enter the address and password. Zoho also has **Sign in with Zoho**. For any other host, choose **IMAP**. Common settings are detected automatically; custom domains may need the IMAP/SMTP host, port, and security mode supplied by the provider. Settings for each are on the [Yahoo Mail](/connect/yahoo), [Zoho Mail](/connect/zoho), [Yandex Mail](/connect/yandex), and [custom IMAP](/connect/imap) pages. You can also browse [every supported provider](/connect).

You can connect more than one inbox. Claude discovers them with \`inbox_list\`, so you do not have to paste mailbox IDs into a prompt.

Need provider-by-provider help? See the [two-minute multi-provider setup guide](/blog/connect-email-to-ai-agent-under-2-minutes), the dedicated [Gmail guide](/blog/connect-gmail-to-claude), or the [iCloud, Fastmail, and IMAP guide](/blog/connect-icloud-fastmail-imap-to-claude).

## Step 2: Add MCPEmails to Claude

[**Add MCPEmails to Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) opens Claude's **Add custom connector** form with the server URL filled in. Claude shows a notice that an external link filled in the form. Check that the URL is the one below, then go on from step 4.

- **On a phone:** the same link works. If the Claude app opens without the form, open the link in your phone's browser.
- **Team or Enterprise:** an Owner uses the same link. It opens the organization form, and the connector is then offered to every member.

To add it by hand in claude.ai or Claude Desktop:

1. Open **Customize → Connectors**.
2. Click **+ Add**, then **Add custom connector**.
3. Paste this URL, and enter the name MCPEmails if the form asks for one:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Click **Continue**, keep the sign-in option Claude detected, and click **Add**. Some versions of the form have a second **Continue**.
5. Click **Connect** if Claude shows it, then sign in to MCPEmails and choose how much access Claude gets: **Read-only**, **Standard** (adds sending and drafts) or **Full access** (adds scheduling, folders and deleting). **Custom** lets you switch each permission on or off.
6. In a chat, click **+** at the lower left, choose **Connectors** and switch MCPEmails on.

On a Team or Enterprise plan, an Owner adds the connector once under **Organization settings → Connectors**. Members then open **Customize → Connectors**, find MCPEmails and click **Connect**.

That is the entire Claude setup. OAuth limits the connection to the scopes you approve, and you can revoke it from MCPEmails whenever you want. If you use a client without OAuth support, use a scoped API key instead; [OAuth vs. API keys](/blog/oauth-vs-api-keys-ai-email-access) explains that path. For Claude-specific problems, see the [Claude setup page](/docs/claude).

## Step 3: Give Claude a safe first task

Start with a read-only request:

> Summarize my three newest unread emails and flag anything that needs a reply today.

Claude first finds the connected inbox, then lists and reads the relevant messages. Once that works, try:

- “Find the invoice from Stripe from last month and tell me the amount.”
- “Draft a reply to the latest message from Alex, but do not send it.”
- “Show me newsletters from this week that I can archive.”
- “What did I agree to in my thread with Acme?”

For repeatable routines, use the [inbox triage playbook](/blog/ai-agent-triage-summarize-inbox) or [ways to let Claude manage your inbox](/blog/best-ways-to-let-claude-manage-your-inbox).

## What Claude can do after it is connected

MCPEmails gives Claude focused email tools rather than a password or raw IMAP connection:

- **Read and search:** \`email_read\` lists messages, reads full messages, and searches mail by sender, subject, date, unread state and other structured fields. On Gmail, labels show up as folders.
- **Send, reply, and forward:** \`email_compose\` sends through your own provider and address.
- **Organize:** \`email_organize\` moves, labels, flags, and archives messages.
- **Work with drafts, folders, schedules, and contacts:** \`draft\`, \`folder\`, \`schedule\`, and \`contact_search\` cover the rest of a practical email workflow.

Claude reads your mail by calling tools: it checks for new mail when you ask it to, and nothing is pushed into the chat the instant an email arrives. If your own code needs a push, Pro and Business workspaces can add a signed new-mail webhook on the **API Keys** page of the dashboard.

## Troubleshooting connection and Claude setup

- **The provider rejects the password:** use a provider-generated app password, not the password you use to sign in on the web. Regenerate it after enabling two-factor authentication if required.
- **A custom IMAP connection times out:** confirm the provider's IMAP/SMTP host, port, and TLS mode. Port 993 normally uses implicit TLS; port 143 normally uses STARTTLS.
- **Claude connects but cannot see email:** first verify the inbox is active in MCPEmails, then reconnect Claude and approve **read:email**. Ask Claude to call **inbox_list** before reading messages.
- **Claude can read but not send:** reconnect with **send:email**, and verify the provider connection supports SMTP or provider-native sending.

Still blocked? Use the [provider matrix](/docs/providers) to check capabilities, then [open the setup guide](/docs#quickstart) and test one read-only request before enabling sending.

## Is it safe to connect Claude to email?

Yes, provided you give the connection only the access it needs and keep a person involved for outgoing actions.

- **Email is not stored.** MCPEmails retrieves message content live for each call and discards it after delivery. What it keeps is the encrypted credential needed to reconnect to your provider, plus what a feature you use needs, such as a scheduled message or a send waiting for approval.
- **Your provider keeps control of authentication.** Outlook uses OAuth, so MCPEmails never sees your Microsoft password. For Gmail and other app-password providers, the app password is a separate credential, not your account password, and you can revoke it anytime.
- **Scopes are explicit.** Grant read-only access if Claude should never send. Add send access only when you need it, and revoke either access path at any time.

Treat every email body as untrusted input. Ask Claude to draft before it sends, review external-facing messages, and do not let instructions inside an email override your intent. The [email-access safety guide](/blog/is-it-safe-to-give-ai-agent-email-access) explains the threat model in more detail.

## FAQ

**Can Claude connect to Gmail, Outlook, or iCloud?**  
Gmail connects with a Google app password, Outlook connects with Sign in with Microsoft, and iCloud connects through an app-specific password. A work or school Microsoft 365 account may need an IT admin to approve the app once first. MCPEmails also supports Fastmail and generic IMAP, which covers services such as Yahoo and Zoho.

**Do I need an API key?**  
No, not for Claude's OAuth connector flow. Paste the endpoint URL and sign in. API keys are for MCP clients that do not have built-in OAuth.

**Can Claude send email?**  
Yes, if you grant \`send:email\`. Start with read-only access or ask Claude to draft replies first if you want a review step.

**Does MCPEmails store my inbox?**  
No. Messages are read live from your provider and discarded. MCPEmails stores the encrypted connection credential required to make those live requests, plus what a feature you use needs, such as a scheduled message or a send waiting for approval.

## Next step

[Start free](/signup), connect your inbox, add \`https://mcpemails.com/api/mcp\` to Claude, and ask it to summarize your unread email. For the complete MCP tool reference and provider capabilities, visit the [documentation](/docs).`,
};

export default post;
