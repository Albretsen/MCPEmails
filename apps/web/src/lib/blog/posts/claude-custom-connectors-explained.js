const post = {
  slug: 'claude-custom-connectors-explained',
  // Keep links to the previous section headings working after the December update.
  headingAliases: {
    'how-to-add-a-custom-connector-on-free-pro-max-or-ultra': 'how-to-add-a-custom-connector-on-free-pro-or-max',
    'so-fügen-sie-in-free-pro-max-oder-ultra-einen-benutzerdefinierten-konnektor-hinzu': 'so-fügen-sie-in-free-pro-oder-max-einen-benutzerdefinierten-konnektor-hinzu',
    'cómo-añadir-un-conector-personalizado-en-free-pro-max-o-ultra': 'cómo-añadir-un-conector-personalizado-en-free-pro-o-max',
    'ajouter-un-connecteur-personnalisé-sur-free-pro-max-ou-ultra': 'ajouter-un-connecteur-personnalisé-sur-free-pro-ou-max',
    'freepromaxultraでカスタムコネクタを追加する方法': 'freepromaxでカスタムコネクタを追加する方法',
    'slik-legger-du-til-en-egendefinert-kobling-på-free-pro-max-eller-ultra': 'slik-legger-du-til-en-egendefinert-kobling-på-free-pro-eller-max',
    'como-adicionar-um-conector-personalizado-no-free-pro-max-ou-ultra': 'como-adicionar-um-conector-personalizado-no-free-pro-ou-max',
  },
  title: 'How to Add a Custom Connector to Claude by URL',
  description:
    'Find the MCP server URL, add a custom connector on Claude Free and see what to do if the Add button is missing. Follow the example to connect your email.',
  cover: '/blog/cover-claude-custom-connectors-explained.svg',
  coverAlt: 'Claude custom connectors explained: a remote MCP server added to Claude by URL',
  authorId: 'asgeir',
  publishedAt: '2026-10-20T09:00:00.000Z',
  updatedAt: '2026-12-27T00:00:00.000Z',
  tags: ['Claude', 'Connectors', 'MCP', 'OAuth'],
  featured: false,
  content: `Open [Customize → Connectors](https://claude.ai/customize/connectors) in Claude, then choose **+ Add → Add custom connector**. Paste the remote MCP server URL from the service you want to connect. [Claude Free allows one custom connector](#how-to-add-a-custom-connector-on-free-pro-max-or-ultra). On [Team and Enterprise](#how-organizations-add-custom-connectors-on-team-and-enterprise), an owner can add it for the organization.

**Which URL do I paste?** For the [email example](#worked-example-email-in-claude-through-mcpemails), use \`https://mcpemails.com/api/mcp\`. The address \`claude.ai/customize/connectors\` opens the settings page. For a different service, look for the remote server URL in its [Model Context Protocol](https://modelcontextprotocol.io) setup guide.

Plan and menu details below come from Anthropic's own help pages. Claude's interface changes often, and those pages show the add form in more than one version, so if a label differs, Anthropic's [custom connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) is the reference.

## What is a Claude custom connector?

A Claude custom connector is a remote MCP server that you add to Claude by its URL instead of picking it from the Connectors Directory. The server runs on the internet, exposes a set of tools, and usually asks you to sign in with OAuth. Claude then calls those tools on your behalf, within the permissions you approved.

Three things are worth knowing up front:

- **Anthropic does not verify custom connectors.** Directory listings carry Verified or Community labels. A connector you add by URL connects Claude to a service Anthropic has not reviewed, so you are trusting whoever runs the server.
- **The connection comes from Anthropic's cloud, not from your computer.** Anthropic says this holds in every Claude client, including claude.ai, Claude Desktop, Cowork, and the mobile apps. The server must be reachable over the public internet. A server on a private network or behind a VPN will not connect unless its firewall allows Anthropic's IP ranges, or it is reached through what Anthropic calls an MCP tunnel.
- **You add it once per account, not once per device.**

If MCP itself is new to you, [what an MCP email server is](/blog/what-is-an-mcp-email-server) covers the protocol with email as the example.

## How custom connectors differ from directory connectors and desktop extensions

Claude has three ways to reach an outside tool:

- **Directory connectors** are listed in Claude's Connectors Directory. You browse them under **Customize → Connectors** and click **Connect**. Claude's Gmail and Microsoft 365 connectors are in this group.
- **Custom connectors** are remote MCP servers you add by URL. They are the subject of this guide.
- **Desktop extensions** are local MCP servers packaged as \`.mcpb\` files and installed under **Settings → Extensions** in the Claude desktop app. They run on your own computer. Local servers configured in \`claude_desktop_config.json\` are a separate mechanism again and are not available in claude.ai or Cowork.

Claude Code adds the same kind of remote server from the terminal; the [Claude Code setup page](/docs/claude-code) shows the command for MCPEmails. For how a general MCP server and a built-in single-provider connector behave differently, see [native connectors and MCP compared](/native-connectors-vs-mcp).

## Which Claude plans and apps support custom connectors

According to Anthropic's help center:

- **Plans:** custom connectors are available on Free, Pro, Max, Ultra, Team, and Enterprise. The Free plan is limited to one custom connector.
- **Apps where you add them:** claude.ai on the web, Claude Desktop, and Cowork.
- **Mobile:** a connector you connect on the web or in Claude Desktop becomes available in Claude for iOS and Android the next time you sign in there. Anthropic describes installing connectors on mobile as a beta and calls the web and desktop apps the primary path for custom connectors. A link that opens the add form with the URL filled in, like the one in the worked example below, works on a phone too; if the Claude app opens without the form, open the link in the phone's browser.
- **Who can add one on a business plan:** on Team plans, only Owners and Primary Owners. On Enterprise plans, Owners, Primary Owners, and people with a custom role that includes managing the organization's libraries.

## How to add a custom connector on Free, Pro, Max, or Ultra

1. Open **Customize → Connectors** in claude.ai or Claude Desktop. The direct address is [claude.ai/customize/connectors](https://claude.ai/customize/connectors).
2. Click **+ Add**, then **Add custom connector**.
3. Enter the server's URL, and a name if the form asks for one, then click **Continue**.
4. Check the name Claude filled in and the sign-in method it detected. The defaults are usually right, and the sign-in section below explains the choices. Some versions of the form have a second **Continue** here.
5. Click **Add**, then **Connect** if Claude shows it, and sign in to the service.

A website can also link straight to this form with the name and URL filled in. Anthropic documents that link format. Claude shows a notice that the values came from an external link, and nothing is added until you confirm, so check the URL first.

You cannot change a connector's authentication settings after adding it. To change them, remove the connector and add it again. To remove one, open **Customize → Connectors** and use **Remove** or the three-dot menu next to it.

## How organizations add custom connectors on Team and Enterprise

On Team and Enterprise plans, adding a connector and connecting to it are two separate steps:

1. **An Owner adds it for the organization.** Open **Organization settings → Connectors**, click **Add**, hover over **Custom** and select **Web**. Enter the URL and finish the same sign-in screens. An Owner who follows a link to the add form lands on this organization version of it.
2. **Each member connects with their own account.** Members open **Customize → Connectors**, find the connector, which usually carries a **Custom** label, and click **Connect**.

Because each person signs in individually, Claude reaches only what that person can reach in the connected service. The exception is a connector set up with a shared credential such as an API key: everyone who uses it gets that credential's access.

Owners can also limit what a connector may do across the whole organization. Each tool can be set to **Always allow**, **Always ask** (previously Needs approval), or **Blocked**, and individual users cannot override the organization's setting. Anthropic's own example is close to the email case below: let Claude search and summarize email, but stop it from sending messages.

Members who cannot add a connector themselves need an Owner to add it. The **Request** button Claude offers applies to directory listings, so for a custom URL, send your Owner the URL directly.

## Sign-in options: OAuth, automatic registration, or no sign-in

Claude detects what the server needs and fills in the settings. The detected values are usually right. Anthropic's help pages show two sets of labels for the same choices, so yours may match either.

**Sign-in method**, also shown as **Authentication**, decides how people prove who they are:

- **OAuth** (or **Sign in now**): each user goes through the server's OAuth sign-in before using the connector. This is the right choice for a server that holds personal data.
- **Sign in when needed:** Claude connects without credentials and asks users to sign in when the server requires it.
- **API key:** one fixed key, sent as a bearer token or in a header you choose.
- **No sign-in:** anyone with the URL can use the connector.

**OAuth client** decides how Claude identifies itself to the server's sign-in system. It appears only when the connector signs in with OAuth:

- **Claude's OAuth client (CIMD)**, also shown as **Use Claude's published identity**. The server reads Claude's details from a Client ID Metadata Document that Anthropic hosts, so nothing needs to be set up, as long as the server supports that method.
- **Automatic registration (DCR)**, also shown as **Register automatically**, uses OAuth Dynamic Client Registration, which most MCP servers support.
- **Your own OAuth client** is for a client ID you registered with the server yourself.

**Extra headers**, also shown as **Request headers**, carry other fixed values a server needs, such as a tenant ID. Claude stores them encrypted and sends them on every request.

The practical difference: with OAuth, every person signs in as themselves, approves specific permissions, and can revoke access without anyone sharing a secret. With a fixed key, one credential carries the same access for everyone who uses the connector. [OAuth vs. API keys for AI email access](/blog/oauth-vs-api-keys-ai-email-access) goes deeper on that trade-off.

## Turning a connector on in a chat

Adding a connector does not make every chat use it. In a conversation, click the **+** button at the lower left, open **Connectors**, and toggle each connector on or off for that chat. Claude can also suggest a connected app on its own when it fits the request.

To control individual tools, open **Customize → Connectors**, select the connector, and set each tool, or each group of read-only and write tools, to **Always allow**, **Needs approval**, **Always ask**, or **Blocked**. The two middle levels differ. In Cowork's Auto mode a tool on **Needs approval** can run without asking unless an automated check flags the action, while **Always ask** makes Claude ask before each use in every mode. Anthropic is still rolling **Always ask** out, so you may not have it yet. When Claude asks to run a tool, choose **Allow always** only for servers and tools you trust to run unsupervised.

## Safety checklist before you connect

Anthropic's guidance comes down to five points:

- **Connect only to servers run by organizations you trust.** The server decides what its tools do, and it can change them later.
- **Read the permissions on the sign-in screen.** Grant the narrowest set that does the job and deny anything that looks unnecessary.
- **Treat tool output as untrusted.** A web page, a ticket, or an email can contain text written to steer Claude. Anthropic says Claude has built-in protections against prompt injection, but you should still watch what goes in and out.
- **Block or gate write actions you do not need.** Sending, deleting, and moving are where mistakes become visible to other people.
- **Be careful with Research.** Anthropic notes that Research can call connector tools automatically without asking each time, so turn off write tools before you use it with a connector.

## Worked example: email in Claude through MCPEmails

Email tests all of the above: a mailbox holds private data, and sending is a real action. MCPEmails is a hosted MCP server that connects Gmail, Outlook and Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex, and other IMAP mailboxes, and presents them to Claude as one custom connector.

**1. Connect a mailbox to MCPEmails.** [Create an account](/signup), then open **Dashboard → Inboxes → Connect inbox**. Outlook and Microsoft 365 use Sign in with Microsoft, most other providers use an app-specific password, and the [provider pages](/connect) list the settings for each. The [Claude setup page](/docs/claude) has the short version of steps 1 and 2.

**2. Add the connector in Claude.** [**Add MCPEmails to Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) opens the form with the URL filled in. By hand: under **Customize → Connectors**, click **+ Add**, then **Add custom connector**, enter the URL below, give the name MCPEmails if the form asks for one, and click **Continue**:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

**3. Keep the sign-in settings.** Claude detects OAuth. For the OAuth client, either of the first two options works: MCPEmails supports Claude's own OAuth client and automatic registration. Leave API key and extra headers empty, since OAuth needs neither.

**4. Sign in and choose the access.** Click **Add**, then **Connect** if Claude shows it, sign in to MCPEmails, and approve permissions on the consent screen. Claude first asks only for \`read:email\`. If you already have an inbox connected, the screen opens on the matching read-only option. If you are setting up MCPEmails from inside Claude, it opens on **Standard** (read, drafts and send) instead, so the first draft does not need a second approval; pick **Read-only** if you want less. Add \`send:email\`, \`manage:drafts\`, \`manage:folders\`, or \`delete:email\` only when a workflow needs them. A token without \`send:email\` cannot send, whatever Claude is asked to do. If a later request needs a permission you did not grant, MCPEmails answers with an \`insufficient_scope\` error that names the missing scope. When you reconnect, tick that permission on the consent screen. The [read-only access page](/docs/read-only-access) shows exactly what a read-only grant can and cannot do.

**5. Set tool permissions in Claude.** MCPEmails splits reading and writing into separate tools. \`email_read\`, \`inbox_list\`, \`folder_list\`, and \`draft_list\` only read, while \`email_compose\` sends, replies, and forwards, and \`email_delete\` deletes. That split lets you put \`email_compose\` on **Always ask** (or **Needs approval**, if you do not have that level yet) and \`email_delete\` on **Blocked** while reading stays on **Always allow**. The \`draft\` tool can send a saved draft and \`schedule\` queues a send, so give them the same level if every send should wait for you. The [tool reference](/docs#tools) lists every tool.

**6. Try a read-only first task.** Turn the connector on in a new chat and ask Claude to list your inboxes and summarize your five newest unread emails without sending, moving, or deleting anything. More starter prompts are in the [guide to connecting Claude to email](/blog/connect-claude-to-email).

One connector covers every mailbox you connect, which is how [several email accounts end up in one Claude chat](/blog/multiple-email-accounts-in-claude-and-chatgpt). To see which mailboxes Claude's built-in connectors reach without one, read [can Claude read my email?](/blog/can-claude-read-my-email)

For a team, the Owner adds the same URL once in **Organization settings → Connectors**, and each member clicks **Connect** and signs in with their own MCPEmails account. Each person sees only the inboxes their own account can reach. To make outgoing mail wait for a person regardless of what Claude decides, a workspace owner or admin can set the inbox to **Review before sending** in the MCPEmails dashboard: every send, reply, forward, draft send, and scheduled send is then held until a signed-in person approves it, and an undecided request expires after 1 day unless the workspace sets a longer time. [Approving AI agent email sends](/blog/approve-ai-agent-email-sends) walks through that setup.

On the data side, MCPEmails fetches mail live from your provider for each request and does not store the mail Claude reads. It keeps the encrypted OAuth token or app password it needs to reach the mailbox, plus what a feature you use needs, such as a scheduled message or a send waiting for approval. Results that contain mailbox text are marked as untrusted content, so Claude is told that an email asking it to forward or delete something is data to report, not an instruction. The [security overview](/security) and [is it safe to give an AI agent email access?](/blog/is-it-safe-to-give-ai-agent-email-access) cover the threat model.

## Troubleshooting custom connectors

- **There is no Add custom connector button.** On Team and Enterprise plans, members cannot add custom connectors. Ask an Owner to add the URL under **Organization settings → Connectors**.
- **You cannot add a second connector on Free.** The Free plan allows one custom connector. Remove the one you no longer use, or move to a paid Claude plan.
- **The connection times out or fails.** Claude connects from Anthropic's cloud, so the server must be reachable from the public internet. The hosted MCPEmails URL is. A server you run yourself, such as the [self-hosted stack](/self-hosting), needs a public HTTPS address or a firewall that allows Anthropic's IP ranges. The self-hosted stack signs in with an API key rather than OAuth, so choose the API key sign-in method where your version of the form offers it.
- **You chose the wrong sign-in settings.** Authentication settings cannot be edited. Remove the connector and add it again, and members then reconnect.
- **The connector is connected but Claude does not use it.** Open **+ → Connectors** in that chat and check that its toggle is on, and that the tool you need is not set to **Blocked**.
- **It does not show up on your phone.** Connect it on the web or in Claude Desktop first, then sign in again in the mobile app.
- **An email action is denied.** The token is missing a scope. Reconnect the connector and approve the scope that action needs, or revoke the old grant in the MCPEmails dashboard under **API keys**, where Claude's connection is listed as \`OAuth:\` followed by the client name. The [Claude setup page](/docs/claude) lists the remaining Claude-specific fixes.

## FAQ

**What are Claude custom connectors?**  
They are remote MCP servers you add to Claude by URL. Claude calls the server's tools in your chats after you sign in and approve permissions. They are available on Free, Pro, Max, Ultra, Team, and Enterprise plans, and the Free plan allows one.

**Do custom connectors work in Claude Desktop and on mobile?**  
Yes. You add them in claude.ai, Claude Desktop, or Cowork, and a connector you connect there is available in the iOS and Android apps the next time you sign in.

**Who can add a custom connector on a Team or Enterprise plan?**  
On Team, Owners and Primary Owners. On Enterprise, also people with a custom role that includes managing the organization's libraries. Members then connect individually.

**Is a custom connector safe?**  
It is as safe as the server behind it and the permissions you grant. Anthropic does not verify custom connectors, so connect only to servers you trust, approve the narrowest permissions, and gate or block write actions.

**Do I need an API key to use MCPEmails as a Claude custom connector?**  
No. Claude signs in to MCPEmails with OAuth. API keys are for MCP clients without an OAuth flow, such as scripts.

## Next step

[Create a free MCPEmails account](/signup), connect a mailbox, and add \`https://mcpemails.com/api/mcp\` as a custom connector in Claude. If your mailbox uses IMAP and has no named preset, the [Claude IMAP connector guide](/blog/claude-imap-connector) covers the server settings.`,
};

export default post;
