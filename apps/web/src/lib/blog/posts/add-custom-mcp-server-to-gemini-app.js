// English only for now, like can-gemini-read-my-email.js. Translations are a
// later step: the option also shows on accounts outside the US (see below).
//
// Facts about the Gemini app, read on 2026-12-26:
//   - support.google.com/gemini/answer/17209137 (custom apps, with its Android
//     and iPhone tabs): 18 or over, personal Google Account, History on; the
//     page names the US and English; on a phone you add a custom app at
//     gemini.google.com in the browser; documented path Settings, Connected
//     Apps, Custom apps, Add a custom app; Gemini asks for manual confirmation
//     before write actions; Advanced features (now Additional settings) are for
//     servers without Dynamic Client Registration.
//   - support.google.com/gemini/answer/13695044 (connected apps): Customize,
//     Connectors is the current path; More options, Disconnect removes an app.
//   - support.google.com/gemini/answer/17094507 (tasks): tasks can use custom
//     apps; tasks are not offered in the EEA, Nigeria, Switzerland or the UK.
//   - gemini.google.com/customize/connectors?mcp_url=<encoded URL>: opens the
//     "Connect to an MCP server" dialog with the URL field filled in. The app
//     writes the same parameter into its address bar when + Custom is clicked
//     by hand. Google does not document it, so the manual path stays next to
//     it everywhere. A signed-out visitor passes Google's sign-in and the
//     parameter is kept.
//   - Messages shown by the dialog: "This MCP server is already connected.",
//     "The MCP server could not be reached. Check the URL.", "Couldn't connect.
//     This MCP protocol version isn't supported yet.", "Account linking is
//     required to use this custom app. Try again.", "Session token is
//     expired", and with History off "Extensions are unavailable while your
//     Gemini History is off."
//   - docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server:
//     on Gemini Team and Gemini Enterprise an administrator adds MCP servers
//     under Library, Connectors, Add MCP Server, with a client ID and secret,
//     Streamable HTTP only. This post has no admin steps for MCPEmails.
// Where the option shows: Google's help page lists the US and English, and the
// option also shows for many accounts elsewhere. Never write "US only".
// Never claim a listing among Google's connected apps. The steps must agree
// with src/lib/clients/content/en/gemini.json and
// src/lib/connect/client-guides/en.json (clients.gemini).
const post = {
  slug: 'add-custom-mcp-server-to-gemini-app',
  title: 'How to Add a Custom MCP Server to the Gemini App',
  description:
    "Add an MCP server to Gemini on the web, then use it on mobile. Find both setup menus, the server URL field and fixes for sign-in and connection errors.",
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'The Gemini app with the Connect to an MCP server dialog and a server URL filled in',
  authorId: 'asgeir',
  publishedAt: '2026-12-26T09:00:00.000Z',
  updatedAt: '2027-01-02T09:00:00.000Z',
  tags: ['Gemini', 'MCP', 'Tutorial', 'OAuth'],
  featured: false,
  content: `**Open gemini.google.com, click Customize, then Connectors, then + Custom, and paste the server's URL.** Click Next, accept Google's notice, click Connect and finish the server's sign-in. A link of the form \`gemini.google.com/customize/connectors?mcp_url=\` followed by the encoded URL opens the same dialog with the URL already filled in, on a computer or in a phone's browser.

**Jump to:** [The link](#the-link-that-fills-in-the-url) · [By hand](#add-the-server-by-hand) · [Requirements](#who-can-add-a-custom-mcp-server) · [On a phone](#on-a-phone) · [Using it](#use-the-server-in-a-chat) · [Error messages](#error-messages-and-what-to-do) · [Work accounts](#work-and-school-accounts) · [FAQ](#faq)

## The link that fills in the URL

Gemini's add dialog can be opened from a link. Put the server's address, URL-encoded, after \`mcp_url=\`:

\`\`\`
https://gemini.google.com/customize/connectors?mcp_url=ENCODED_SERVER_URL
\`\`\`

For MCPEmails, a hosted MCP server for email, the link is:

\`\`\`
https://gemini.google.com/customize/connectors?mcp_url=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp
\`\`\`

Signed in to Google, the link opens the dialog **Connect to an MCP server** with the **MCP Server URL** field filled in. If you are signed out, Google asks you to sign in first and keeps the address. Gemini writes the same parameter into the address bar when you click **+ Custom** yourself.

### What the link does not do

- **It adds nothing by itself.** You still click **Next**, accept Google's notice, click **Connect** and sign in to the server.
- **It fills in the URL only.** A client ID or secret under **Additional settings** has to be typed by hand, for servers that need one.
- **It cannot get past Google's requirements.** With History off, or on an account without custom apps, no dialog opens.
- **Google does not document it.** The parameter can change or disappear, so keep the manual path below next to any link you publish.

## Add the server by hand

1. Open [gemini.google.com](https://gemini.google.com) and click **Customize** in the sidebar. If you do not see it, click **More** first.
2. Open the **Connectors** tab and click **+ Custom**.
3. Paste the server's URL into **MCP Server URL**. For MCPEmails that is \`https://mcpemails.com/api/mcp\`.
4. Leave **Additional settings** closed unless the server's maker gave you a client ID and secret. A server that supports Dynamic Client Registration needs neither.
5. Click **Next**. Tick the box that says you understand and accept the security and privacy risks of connecting this custom app, then click **Connect**.
6. Sign in to the server and approve the access it asks for.
7. Back in Gemini, on **Save your custom app**, click **Connect**.

If your sidebar shows **Settings**, follow [Google's custom app instructions](https://support.google.com/gemini/answer/17209137). Open **Connected Apps**, under **Personal Intelligence** if needed. Under **Custom apps**, paste the server URL in the field or click **Add a custom app**. Continue from step 4 above.

## Who can add a custom MCP server

Google's help page lists these requirements:

- **18 or over.**
- **A personal Google Account.** Work and school accounts cannot add a custom app in the Gemini app.
- **History turned on** (Keep Activity).
- The page names **the US** and **English**.

The option also shows for many accounts in other countries. If **+ Custom** is missing, [check the other menu, device and account settings](/blog/gemini-custom-apps-missing). Google's page names no paid plan.

## On a phone

A custom app is added in a browser, not inside the Gemini mobile app. Google's help for Android and iPhone gives the same route: open gemini.google.com in the phone's browser and add it there. The link above works in a phone's browser too. Once the server is added, it is available in the Gemini app on that account.

## Use the server in a chat

In a chat, type **@** and pick the server's name to make Gemini use it for that prompt. Gemini asks you to approve tool calls, and Google says every write action needs manual confirmation.

A custom app can also be used in Gemini tasks. Google does not offer tasks in the European Economic Area, Nigeria, Switzerland or the United Kingdom.

To remove a server, open **Customize**, **Connectors**, find it, click **More options** and then **Disconnect**.

## Error messages and what to do

- **"This MCP server is already connected."** The URL is already one of your custom apps. Open it under **Connectors** and do not add it again.
- **"The MCP server could not be reached. Check the URL."** Check the address for typing errors, that it starts with \`https://\` and that it is the server's MCP endpoint and not its website.
- **"Couldn't connect. This MCP protocol version isn't supported yet."** The server speaks a version of the protocol that Gemini does not accept. Only the server's maker can change that.
- **"Account linking is required to use this custom app. Try again."** The sign-in to the server was not finished. Start it again and complete it.
- **"Session token is expired"** The sign-in took too long. Start again from **+ Custom** and finish in one go.
- **"Extensions are unavailable while your Gemini History is off."** Turn History on. Custom apps do not work without it, and the add dialog does not open.

## Work and school accounts

The Gemini app does not let a work or school account add a custom app. Google's business plans have a separate route: on Gemini Team and Gemini Enterprise, an administrator adds MCP servers for the organization under **Library**, **Connectors**, **Add MCP Server**. Google's [admin guide](https://docs.cloud.google.com/gemini-enterprise/client/team/admin/custom-mcp-server) says that form needs a client ID and a client secret, and accepts Streamable HTTP servers only. That is an admin task and is outside this guide.

## Example: email in Gemini

Gemini can read connected Gmail. [Gemini on Mac also connects to Apple Mail](https://gemini.google/release-notes/) for eligible accounts, though Google does not list the mail providers it covers. To connect Outlook, Microsoft 365, Yahoo, iCloud or an IMAP mailbox directly, add MCPEmails as a custom MCP server.

1. [Create a free MCPEmails account](/signup?client=gemini) and connect a mailbox under **Inboxes**, then **Connect Inbox**.
2. Open the MCPEmails link above, or add \`https://mcpemails.com/api/mcp\` by hand.
3. On the MCPEmails sign-in page, choose **Read-only**, **Standard** (adds drafts and sending) or **Full access**, for all inboxes or specific ones.
4. In a chat, type **@**, pick MCPEmails and ask what needs a reply today.

There are guides per mailbox for [Outlook](/connect/outlook/gemini), [Yahoo Mail](/connect/yahoo/gemini), [iCloud Mail](/connect/icloud/gemini) and [any IMAP mailbox](/connect/imap/gemini), and the [Gemini setup page](/docs/gemini) covers each screen. If you need [multiple inboxes in one chat](/blog/connect-multiple-email-accounts-to-gemini), select them during authorization. For what Gemini reads in Gmail without any of this, see [Can Gemini read my email?](/blog/can-gemini-read-my-email)

## FAQ

**Does the Gemini app support MCP servers?**
Yes. A remote MCP server can be added as a custom app at gemini.google.com under Customize, Connectors, + Custom.

**Is there a link that adds an MCP server to Gemini?**
A link with \`?mcp_url=\` and the encoded server URL opens Gemini's add dialog with the URL filled in. You still confirm and sign in yourself, and Google does not document the parameter.

**Do I need a client ID or an API key?**
Not for a server that supports Dynamic Client Registration: Gemini registers itself and signs you in with OAuth. Other servers need the client ID and secret their maker gives you, under Additional settings.

**Can I add an MCP server in the Gemini mobile app?**
Not inside the app. Add it at gemini.google.com in the phone's browser. After that it is available in the app.

**Why is + Custom missing?**
Google's help page lists custom apps for people 18 or over on a personal Google Account with History on, and names the US and English. The option also shows for many accounts elsewhere. [Check both menus and your account settings](/blog/gemini-custom-apps-missing) if the option is missing.

**Is this the same as Gemini CLI?**
No. Gemini CLI and Antigravity have their own MCP settings. See the [Gemini CLI setup page](/docs/gemini-cli) and the [Antigravity setup page](/docs/antigravity).

## Next step

To try it with a real server, [start free](/signup?client=gemini) with MCPEmails, connect a mailbox and open the link in this guide.`,
};

export default post;
