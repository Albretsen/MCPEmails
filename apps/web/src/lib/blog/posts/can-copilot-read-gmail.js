// Facts about Microsoft's and GitHub's products, read on 2026-12-26:
//   - support.microsoft.com/en-us/microsoft-copilot/connecting-microsoft-copilot-to-other-services
//     (personal Copilot): connectors are OneDrive, Outlook.com (email,
//     calendar, contacts; the same Microsoft account you use in Copilot),
//     Google Drive, and Gmail with Google Calendar and Contacts. Path:
//     Profile, Connectors, Connect next to Gmail, Continue to Gmail; in a chat
//     the plus button, then Use connectors. The page describes finding and
//     retrieving emails and contact details. It does not mention drafting or
//     sending, and it mentions no way to add another service or a server.
//   - support.microsoft.com/en-us/outlook/link-non-microsoft-email-accounts-to-your-existing-microsoft-subscription-for-premium-benefits:
//     Gmail, Yahoo and iCloud accounts in the new Outlook for Windows get
//     Copilot features when a Microsoft 365 Personal, Family or Premium
//     subscription is on a Microsoft account with the same email address.
//     Path: View, View settings (or File, Account info), Accounts, Your
//     accounts, the account, Manage, Add Account.
//   - Microsoft's public plugin catalogue for Microsoft 365 Copilot lists a
//     Gmail plugin published by Microsoft and no title for IMAP, Yahoo, iCloud,
//     Fastmail or Proton. Each organization's admin approves plugins.
//   - learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent:
//     Tools, Add a tool, New tool, Model Context Protocol; OAuth 2.0 with
//     Dynamic discovery; Streamable transport.
//   - code.visualstudio.com/docs/agent-customization/mcp-servers and
//     docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers:
//     the VS Code and Copilot CLI steps.
//   - docs.github.com/en/copilot/concepts/customizations/mcp: the policy "MCP
//     servers in Copilot" is off by default for organizations.
//   - docs.github.com/en/copilot/reference/supported-connectors: GitHub's
//     verified connectors have none for Gmail, Yahoo, iCloud or IMAP.
// Not claimed here: that a Cowork plugin upload signs in to MCPEmails, any
// Microsoft or GitHub price, and anything about what the personal Copilot
// app's Gmail connector cannot do beyond what Microsoft's page leaves out.
// Gmail connects to MCPEmails with a Google app password over IMAP
// (/connect/gmail): never write "Gmail OAuth" for MCPEmails.
// MCPEmails facts are the same as in can-grok-read-my-email.js. Never print a
// tool count.
const post = {
  slug: 'can-copilot-read-gmail',
  title: 'Can Copilot Read Gmail? An Answer for Each Copilot',
  description:
    'Yes in the personal Copilot app, which has a Gmail connector. Outlook, Microsoft 365 Copilot, Copilot Studio and GitHub Copilot each work differently.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'The Copilot app, Outlook, Microsoft 365 Copilot and GitHub Copilot next to a Gmail mailbox',
  authorId: 'asgeir',
  publishedAt: '2026-12-26T09:00:00.000Z',
  updatedAt: '2026-12-26T09:00:00.000Z',
  tags: ['Gmail', 'Outlook', 'Connectors', 'MCP'],
  featured: false,
  content: `**Yes, the personal Copilot app can read Gmail.** It has a Gmail connector, with Google Calendar and Contacts, under your profile, then Connectors. The other Copilots differ: Copilot in the new Outlook for Windows works on a Gmail account with a matching Microsoft 365 subscription, Microsoft 365 Copilot at work depends on what your admin approves, and GitHub Copilot reads Gmail through an MCP server such as MCPEmails.

**Jump to:** [Copilot app](#the-copilot-app) · [Copilot in Outlook](#copilot-in-outlook) · [Microsoft 365 Copilot](#microsoft-365-copilot-at-work) · [Copilot Studio](#copilot-studio) · [GitHub Copilot](#github-copilot) · [Other mailboxes](#yahoo-icloud-and-other-mailboxes) · [FAQ](#faq)

## The Copilot app

**Short answer: yes, with Microsoft's own Gmail connector.**

This is the Copilot at copilot.com, in Windows and in the iPhone and Android apps, used with a personal Microsoft account. Microsoft's [page on connecting Copilot to other services](https://support.microsoft.com/en-us/microsoft-copilot/connecting-microsoft-copilot-to-other-services) lists four connectors: OneDrive, Outlook.com, Google Drive, and Gmail with Google Calendar and Contacts.

1. Click your profile, then **Connectors**.
2. Click **Connect** next to Gmail, then **Continue to Gmail**, and sign in to Google.
3. In a chat, click the plus button, then **Use connectors**, and ask about your mail.

Microsoft describes finding and retrieving emails and contact details. Its page does not mention drafting or sending Gmail from Copilot.

The list is fixed. The page describes no way to add another mail service, a server address or a custom connector, so MCPEmails [cannot be added to the personal Copilot app](/docs/copilot).

## Copilot in Outlook

**Short answer: yes, for a Gmail account in the new Outlook for Windows, with a Microsoft 365 subscription on a matching account.**

Microsoft's [page on non-Microsoft accounts in Outlook](https://support.microsoft.com/en-us/outlook/link-non-microsoft-email-accounts-to-your-existing-microsoft-subscription-for-premium-benefits) says Gmail, Yahoo and iCloud accounts can use Copilot features in the new Outlook for Windows. The condition: your Microsoft 365 Personal, Family or Premium subscription is on a Microsoft account with the same email address as that mailbox.

To set it up, open **View**, then **View settings** (or **File**, then **Account info**), go to **Accounts**, **Your accounts**, pick the account, click **Manage** and then **Add Account**.

## Microsoft 365 Copilot at work

**Short answer: only if your organization has approved a way in.**

Microsoft 365 Copilot is the work and school product. It reads the Outlook mailbox of your work account. For Gmail, Microsoft's plugin catalogue for Microsoft 365 Copilot includes a Gmail plugin published by Microsoft, and an admin decides which plugins people in the organization may use. Ask your IT admin whether it is turned on.

## Copilot Studio

**Short answer: yes, when the person who builds the agent adds an MCP server.**

Copilot Studio is where a company builds its own agents. An agent can be given an MCP server under **Tools**, **Add a tool**, **New tool**, **Model Context Protocol**, with **OAuth 2.0** and **Dynamic discovery** as the sign-in. With MCPEmails as that server, the agent reaches Gmail and any other connected mailbox, and it can be published to Teams and Microsoft 365 Copilot. The [Copilot Studio setup page](/docs/copilot-studio) has each step.

## GitHub Copilot

**Short answer: not on its own, and yes with an MCP server.**

GitHub Copilot is the coding assistant in VS Code, Visual Studio, the GitHub Copilot app and the terminal. GitHub's list of verified connectors has none for Gmail, Yahoo, iCloud or IMAP mail. It does take MCP servers, and MCPEmails is one:

1. [Create a free MCPEmails account](/signup) and connect your Gmail under **Inboxes**, then **Connect Inbox**. Gmail connects with a [Google app password](/connect/gmail).
2. In VS Code, open the Command Palette and run **Chat: Open Customizations**. Select **MCP Servers**, then **Add Server (+)**, choose **HTTP**, paste \`https://mcpemails.com/api/mcp\` and name it \`mcpemails\`. Select **Global**, then **Copilot Global**.
3. Approve the sign-in prompt and choose in the browser what Copilot may do: **Read-only**, **Standard** (adds drafts and sending) or **Full access**.

In [Copilot CLI](/docs/copilot-cli) the same thing is two lines:

\`\`\`
copilot mcp add --transport http mcpemails https://mcpemails.com/api/mcp
/mcp auth mcpemails
\`\`\`

The first line runs in your shell. The second runs inside \`copilot\`, if \`/mcp\` shows that the server needs a sign-in.

Two things to know. In Visual Studio, the tools of a new server start switched off, so turn them on. On Copilot Business and Enterprise, the policy **MCP servers in Copilot** is off until an admin turns it on. The setup pages for [GitHub Copilot](/docs/github-copilot) and [VS Code](/docs/vscode) have each step.

## Yahoo, iCloud and other mailboxes

The same split applies to mail outside Gmail:

- **The Copilot app** connects Outlook.com and Gmail only.
- **Copilot in the new Outlook for Windows** also covers Yahoo and iCloud accounts, under the subscription rule above. Microsoft's page names those three account types and no other IMAP mailbox.
- **GitHub Copilot and Copilot Studio** reach any mailbox you connect to MCPEmails: [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Outlook.com](/connect/outlook), [work Microsoft 365](/connect/office365), [Fastmail](/connect/fastmail) and any mailbox that speaks [IMAP and SMTP](/connect/imap), several at once.

Through MCPEmails, mail is fetched live from your provider for each request and is not stored. What is kept: the encrypted credential for each mailbox, and what a feature you use needs, such as a scheduled message, a send held for review, a reminder or the automation run log. Data is stored in Stockholm.

## Can Copilot send Gmail?

For the Copilot app, Microsoft's page describes finding and retrieving emails and does not mention sending.

Through MCPEmails, in GitHub Copilot or a Copilot Studio agent, Copilot can send from any connected mailbox, and you decide how far it goes:

- **The access you grant.** Read-only cannot send or draft. Standard adds drafts and sending.
- **Drafts first.** When you ask Copilot to write an email, MCPEmails tells it to save a draft in your mailbox instead of sending it.
- **A sending rule for each mailbox.** Set in the dashboard. **Confirm in chat** makes Copilot show you the email and wait for your yes. **Review before sending** holds every send until a signed-in person approves it: the mailbox owner for a private mailbox, a workspace owner or admin for a company mailbox. Copilot cannot approve it itself. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).

## FAQ

**Can Copilot read Gmail?**
The personal Copilot app can, through its Gmail connector under your profile, then Connectors. Copilot in the new Outlook for Windows can, with a Microsoft 365 subscription on a Microsoft account with the same address. GitHub Copilot can through an MCP server such as MCPEmails.

**How do I connect Gmail to Copilot?**
In the Copilot app, click your profile, then Connectors, then Connect next to Gmail, then Continue to Gmail, and sign in to Google.

**Can Copilot send email from Gmail?**
Microsoft's page for the Copilot app describes finding and retrieving emails and does not mention sending. Through MCPEmails, GitHub Copilot and Copilot Studio agents can draft and send from a connected Gmail if you granted sending access.

**Can I add a custom connector or MCP server to the Copilot app?**
No. The personal Copilot app has a fixed list of connectors. MCP servers can be added in GitHub Copilot and in Copilot Studio.

**Can Copilot read Yahoo or iCloud mail?**
Copilot in the new Outlook for Windows can, under the same subscription rule as Gmail. The Copilot app cannot. GitHub Copilot can through MCPEmails.

**Does MCPEmails store my emails?**
No. Message content is fetched live from your provider on each request and dropped once the answer is sent. See [security](/security) for what is kept.

## Next step

For Gmail in the Copilot app, use Microsoft's own connector. For Gmail next to other mailboxes in GitHub Copilot or a Copilot Studio agent, [start free](/signup), connect a mailbox and add \`https://mcpemails.com/api/mcp\` as an MCP server.`,
};

export default post;
