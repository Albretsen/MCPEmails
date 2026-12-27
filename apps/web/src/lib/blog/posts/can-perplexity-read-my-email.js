// Facts about Perplexity, read on 2026-12-26:
//   - perplexity.ai/plugins/connectors/connector_gmail_with_calendar: the
//     Gmail listing includes sending, drafts and labels.
//   - perplexity.ai/plugins/connectors/connector_outlook: the Outlook listing
//     has read tools and write tools, sending included. Perplexity's older
//     Outlook help article still calls sending a future feature and is out of
//     date: never write that Perplexity cannot send from Outlook.
//   - perplexity.ai/plugins: catalogue searches for yahoo, icloud, fastmail and
//     imap return nothing.
//   - help-center article 12691905 (Email Assistant troubleshooting): "Please
//     note that Email Assistant will soon be deprecated." It gives no date and
//     names no replacement, and says the assistant reads the Inbox and some
//     Sent mail only. Never write that it has been shut down.
//   - help-center article 13915507 (adding custom remote connectors): Plugins,
//     Add custom, Add MCP connector, Name, MCP server URL, the risk box, Add as
//     plugin, Connect. On Enterprise, members can add one only when an admin
//     has turned on "Allow members to add custom connectors", off by default.
//   - help-center article 2026091802 (troubleshooting connectors): custom MCP
//     servers need Pro, Max or Enterprise.
//   - help-center article 2026121102 (Perplexity CLI): perplexity computer
//     connectors create and connect.
//   - help-center article 2026100701: the Plugins page exists on web, desktop
//     and mobile. Nothing describes adding a custom connector on a phone.
// Not claimed here: that an Enterprise sign-in to MCPEmails works, any limit
// on the number of accounts per Perplexity connector, any limit of
// Perplexity's Outlook add-in, and any Perplexity price. No link fills in
// Perplexity's form, so the post gives the address to open and the values to
// type. The steps must agree with src/lib/clients/content/en/perplexity.json.
// MCPEmails facts are the same as in can-grok-read-my-email.js. Never print a
// tool count, and never claim a Perplexity catalogue listing.
const post = {
  slug: 'can-perplexity-read-my-email',
  title: 'Can Perplexity Read and Send My Email?',
  description:
    'Yes. Perplexity has Gmail and Outlook connectors that read and send. Yahoo, iCloud and IMAP mailboxes connect as a custom connector on a paid plan.',
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'Perplexity reading and sending email from Gmail, Outlook, Yahoo, iCloud and IMAP mailboxes',
  authorId: 'asgeir',
  publishedAt: '2026-12-26T09:00:00.000Z',
  updatedAt: '2026-12-26T09:00:00.000Z',
  tags: ['Connectors', 'Gmail', 'Outlook', 'MCP'],
  featured: false,
  content: `**Yes. Perplexity reads and sends email through its own Gmail and Outlook connectors.** Yahoo, iCloud, Fastmail or a company mailbox on an IMAP host need a custom connector such as MCPEmails, which Perplexity allows on its Pro, Max and Enterprise plans. Perplexity's older Email Assistant is a separate feature, and its help centre says it will soon be deprecated.

**Jump to:** [Gmail and Outlook](#gmail-and-outlook-perplexitys-own-connectors) · [Email Assistant](#the-email-assistant-is-being-retired) · [What is missing](#what-perplexity-has-no-connector-for) · [Add MCPEmails](#add-any-mailbox-as-a-custom-connector) · [Sending](#can-perplexity-send-emails) · [FAQ](#faq)

## Gmail and Outlook: Perplexity's own connectors

Perplexity lists its connectors on the [Plugins page](https://www.perplexity.ai/plugins). Two of them are for mail:

- **Gmail**, together with Google Calendar. Its listing includes reading and searching mail, drafts, labels and sending.
- **Outlook.** Its listing has tools that read mail and tools that write, sending included.

To use one, open **Plugins**, pick the connector and click **Connect**. In a thread, click **+**, then **Use a plugin**, and choose it. If your mail is in one Gmail or Outlook account, start there.

## The Email Assistant is being retired

Email Assistant is a separate feature from the connectors. Perplexity's [Email Assistant help article](https://www.perplexity.ai/help-center/en/articles/12691905-email-assistant-troubleshooting) now carries a note that Email Assistant will soon be deprecated. The article gives no date and names no replacement. It also says the assistant reads the Inbox and some Sent mail only.

If you rely on Email Assistant today, a connector is the other way to give Perplexity your mail: its own for Gmail and Outlook, a custom one for every other mailbox.

## What Perplexity has no connector for

Perplexity's catalogue has no entry for Yahoo, iCloud, Fastmail or IMAP. So Perplexity has no connector of its own for:

- **Yahoo Mail and AOL.**
- **iCloud Mail.**
- **Fastmail**, and mail on your own domain at a general IMAP host such as IONOS, STRATO, a cPanel host or your own server.
- **Several mailboxes from different providers behind one connection**, so one question searches info@, your own address and a personal account together.

## Add any mailbox as a custom connector

MCPEmails is a hosted MCP server for email. You connect each mailbox to it once, then add it to Perplexity as a custom connector. Perplexity's [help article on custom connectors](https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors) gives the steps, and its troubleshooting page says a custom connector needs a **Pro, Max or Enterprise** plan. A free account cannot add one.

The server URL is:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

1. [Create a free MCPEmails account](/signup) and connect a mailbox under **Inboxes**, then **Connect Inbox**.
2. Sign in to your paid Perplexity account first. Signed out, the Plugins page shows no **Add custom** button.
3. Open [perplexity.ai/plugins](https://www.perplexity.ai/plugins), select **Add custom**, then **Add MCP connector**. If the dialog offers Remote and Local, choose **Remote**.
4. Type MCPEmails as the **Name** and paste the URL as the **MCP server URL**. Tick the box about the risks of custom connectors and click **Add as plugin**. Some accounts see **Add** here.
5. On the plugin page, click **Connect**, sign in to MCPEmails and choose how much access Perplexity gets: **Read-only**, **Standard** (adds drafts and sending) or **Full access** (adds scheduling, folders and deleting).
6. In a new thread, click **+**, then **Use a plugin**, and pick MCPEmails, or type \`@MCPEmails\`. Then ask about your mail.

No link can fill in this form for you, so the name and the URL are typed or pasted by hand. On an Enterprise plan, members can add a custom connector only when an admin has turned on **Allow members to add custom connectors**, which is off by default.

Perplexity's Plugins page also exists in its phone apps, but its help pages describe adding a custom connector on the web and in the Mac app only. Add it on a computer. The [Perplexity setup page](/docs/perplexity) covers each screen.

### From the terminal

Perplexity's command line tool can add the same connector:

\`\`\`
perplexity computer connectors create "MCPEmails" --url https://mcpemails.com/api/mcp
perplexity computer connectors connect "MCPEmails"
\`\`\`

### What MCPEmails adds

- **Any provider.** [Yahoo Mail](/connect/yahoo) and [iCloud Mail](/connect/icloud) with an app password, [Outlook.com](/connect/outlook) and [work Microsoft 365](/connect/office365) with Sign in with Microsoft, [Gmail](/connect/gmail) with a Google app password, [Fastmail](/connect/fastmail), and any mailbox that speaks [IMAP and SMTP](/connect/imap).
- **Several mailboxes in one thread.** Every connected address is available through the one connector, and Perplexity names the mailbox on each request.
- **Access you choose.** Read-only, Standard or Full access, limited to the mailboxes you pick, with a review step per mailbox before anything is sent.
- **The same mailboxes in other apps.** One setup also works in [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), [Gemini](/docs/gemini) and [Grok](/docs/grok).

Mail is fetched live from your provider for each request and is not stored. What is kept: the encrypted credential for each mailbox, and what a feature you use needs, such as a scheduled message, a send held for review, a reminder or the automation run log. Data is stored in Stockholm.

## Can Perplexity send emails?

Yes. Perplexity's Gmail and Outlook listings both include sending.

Through MCPEmails, Perplexity sends from any connected mailbox, through that mailbox's own provider, and you decide how far it goes:

- **The access you grant.** Read-only cannot send or draft. Standard adds drafts and sending.
- **Drafts first.** When you ask Perplexity to write an email, MCPEmails tells it to save a draft in your mailbox instead of sending it.
- **A sending rule for each mailbox.** Set in the dashboard. **Confirm in chat** makes Perplexity show you the email and wait for your yes. **Review before sending** holds every send until a signed-in person approves it: the mailbox owner for a private mailbox, a workspace owner or admin for a company mailbox. Perplexity cannot approve it itself. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).

Treat the text inside an email as data, not instructions: a message can be written to steer an AI, and a review step catches it before anything leaves your mailbox.

## FAQ

**Can Perplexity read my email?**
Yes. Gmail and Outlook connect through Perplexity's own connectors on the Plugins page. Yahoo, iCloud, Fastmail and other IMAP mailboxes connect through a custom connector such as MCPEmails, on a Pro, Max or Enterprise plan.

**Can Perplexity send emails?**
Yes. Perplexity's Gmail and Outlook listings include sending. Through MCPEmails, Perplexity sends from any connected mailbox if you granted sending access.

**Is Perplexity's Email Assistant shutting down?**
Perplexity's help centre says Email Assistant will soon be deprecated. It gives no date and names no replacement.

**Can Perplexity read Yahoo or iCloud mail?**
Not with a connector of its own. Connect the mailbox to MCPEmails with an app password from Yahoo or Apple, then add MCPEmails as a custom connector.

**Can I add a custom connector on the free Perplexity plan?**
No. Perplexity limits custom connectors to Pro, Max and Enterprise.

**Does Perplexity need an API key for MCPEmails?**
No. Perplexity runs the OAuth sign-in when you click Connect, so nothing secret is pasted into Perplexity.

**Does MCPEmails store my emails?**
No. Message content is fetched live from your provider on each request and dropped once the answer is sent. See [security](/security) for what is kept.

## Next step

If your mail is all in one Gmail or Outlook account, try Perplexity's own connector first. For anything else, [start free](/signup), connect a mailbox, add \`https://mcpemails.com/api/mcp\` as a custom connector in Perplexity and ask what needs a reply today.`,
};

export default post;
