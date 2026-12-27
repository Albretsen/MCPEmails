// Facts about Meta's products, read on 2026-12-26:
//   - meta.com/help/artificial-intelligence/1066348732357744 (Meta AI,
//     connecting apps): third-party apps, calendars and email included, are
//     connected from a list under Settings, Apps, Connect, "Yes, connect" in
//     the app and on the web. No server URL, custom connector or MCP option is
//     described. Which mail services the list holds differs by account, so
//     this post names none.
//   - meta.com/help/superintelligence/1687253048996149 (Muse connectors):
//     built-in connectors are under Settings, Connectors; a custom connector
//     is created by asking Muse in chat; Meta does not review custom
//     connectors.
//   - muse.ai/c/gmail and muse.ai/c/outlook-mail: Muse's own email connectors
//     are Gmail and Outlook Mail. Their action lists are not repeated here.
//   - faq.whatsapp.com/1135041965850388: in WhatsApp, a custom connector can
//     only be connected in the Muse app for now; Muse in WhatsApp is in
//     testing in limited countries. Whether a connector added in the Muse app
//     then answers inside WhatsApp is not documented: do not claim it.
//   - meta.com/help/ai-glasses/1391796469223757: Muse and Meta AI are separate
//     products with separate connections.
//   - about.fb.com and business.meta.com (December 2026): Muse is open to
//     adults in the US, Canada, the UK, the EU, Norway, Switzerland, Japan,
//     Korea, Brazil, Mexico, Australia and other markets; connectors vary by
//     market and account.
// Never write that Meta documents a server URL, MCP or OAuth for Muse, never
// claim a Muse or Meta listing, review or partnership, and never publish a
// muse.ai link that carries the prompt. No prices for Meta's plans.
// The Muse steps must agree with src/lib/clients/content/en/muse.json and
// src/lib/connect/client-guides/en.json (clients.muse). MCPEmails facts are the
// same as in can-grok-read-my-email.js. Never print a tool count.
const post = {
  slug: 'can-meta-ai-read-my-email',
  title: 'Can Meta AI Read My Email? Meta AI, Muse and WhatsApp',
  description:
    "Meta AI connects apps from a fixed list. Muse, Meta's agent app, has Gmail and Outlook connectors and takes a custom one for Yahoo, iCloud and IMAP mail.",
  cover: '/blog/cover-agent-inbox.svg',
  coverAlt:
    'Meta AI, Muse and WhatsApp next to Gmail, Outlook, Yahoo, iCloud and IMAP mailboxes',
  authorId: 'asgeir',
  publishedAt: '2026-12-26T09:00:00.000Z',
  updatedAt: '2026-12-26T09:00:00.000Z',
  tags: ['Connectors', 'Gmail', 'Outlook', 'MCP'],
  featured: false,
  content: `**Meta AI, the assistant in its own app and inside WhatsApp, Instagram and Messenger, can read email only from the apps on its fixed list, and it cannot add another mail service.** Muse, Meta's separate agent app, has its own connectors for Gmail and Outlook Mail and also takes a custom connector, which is how it reaches Yahoo, iCloud or any IMAP mailbox through MCPEmails. In WhatsApp you can chat with Muse, but a custom connector can only be connected in the Muse app.

**Jump to:** [Meta AI](#meta-ai-a-fixed-list-of-apps) · [Muse](#muse-gmail-outlook-mail-and-custom-connectors) · [WhatsApp](#whatsapp-instagram-and-messenger) · [Other mailboxes](#connect-any-mailbox-to-muse) · [Sending](#can-muse-send-emails) · [FAQ](#faq)

## Meta AI: a fixed list of apps

Meta AI is the assistant at meta.ai, in the Meta AI app and inside WhatsApp, Instagram, Messenger and Facebook. Meta's [help page on connecting apps to Meta AI](https://www.meta.com/help/artificial-intelligence/1066348732357744/) covers calendars, email and other third-party apps. All of them come from the list Meta shows you:

- **In the app:** open the menu, then **Settings**, **Apps**, pick an app, tap **Connect**, then **Yes, connect**.
- **On the web:** click your profile picture, then **Settings**, **Apps**, and connect the same way.

The page describes no way to add a service that is not on that list: no server address to enter and no custom connector. If your mail provider is not on the list in your account, Meta AI cannot read that mailbox, and MCPEmails cannot be added to Meta AI.

## Muse: Gmail, Outlook Mail and custom connectors

Muse is a different product from Meta AI. It is Meta's agent app, at muse.ai and on phones. The two keep separate connections: a service you connected in Meta AI is not connected in Muse, and the other way round.

Muse lists its built-in connectors under **Settings**, then **Connectors**. For email these are **Gmail** and **Outlook Mail**. If all your mail is in one of those, connect it there first.

Muse also accepts **custom connectors**. Meta's [help page for Muse connectors](https://www.meta.com/help/superintelligence/1687253048996149/) says you create one by asking Muse in a chat, and that Meta does not review custom connectors. That is the route for the mail Muse has no connector for:

- **Yahoo Mail and AOL.**
- **iCloud Mail.**
- **Company mailboxes on an IMAP host**: Fastmail, IONOS, STRATO, GMX, a cPanel host or your own server.
- **Several mailboxes from different providers in one chat.**

Meta offers Muse to adults in the US, Canada, the UK, the EU, Norway, Switzerland, Japan, Korea, Brazil, Mexico, Australia and other markets. It says the connectors you see vary by market and account.

## WhatsApp, Instagram and Messenger

Two different assistants can show up in WhatsApp, and they are easy to mix up.

- **Meta AI in WhatsApp** is the assistant with the fixed list of apps described above.
- **Muse in WhatsApp** is a chat with your Muse agent. [WhatsApp's help page](https://faq.whatsapp.com/1135041965850388/) says custom connectors can only be connected in the Muse app for now, and that Muse in WhatsApp is still being tested in a limited number of countries.

So the setup below starts in the Muse app or at muse.ai, never inside WhatsApp. Meta says Muse can also be used from Messenger and Instagram messages. Do the setup in the Muse app either way.

## Connect any mailbox to Muse

MCPEmails is a hosted MCP server for email. You connect each mailbox to it once, and Muse reaches all of them through one custom connector. This is the prompt Muse needs:

\`\`\`
Create a custom connector called MCPEmails for the remote MCP server at https://mcpemails.com/api/mcp using Streamable HTTP and OAuth. Show me the sign-in link.
\`\`\`

1. [Create a free MCPEmails account](/signup) and connect a mailbox under **Inboxes**, then **Connect Inbox**.
2. Open a new chat in the Muse app or at muse.ai and paste the prompt above.
3. Muse posts a card for the connector. Click **Connect**. Meta shows a notice that it does not review custom connectors.
4. Check that the sign-in page is on mcpemails.com, sign in and choose how much access Muse gets: **Read-only**, **Standard** (adds drafts and sending) or **Full access** (adds scheduling, folders and deleting). Choose **Specific inboxes** to share only some of your mailboxes.
5. Back in Muse, ask which inboxes it can see. For each tool request, Muse asks you to choose **Allow once**, **Always allow** or **Deny**.

Keep mailbox passwords out of the chat. If Muse asks for a password or a key, ask it for the OAuth sign-in link. To remove the connection, open **Settings**, then **Connectors** in Muse.

There is one guide per mailbox: [Yahoo Mail in Muse](/connect/yahoo/muse), [iCloud Mail in Muse](/connect/icloud/muse) and [any IMAP mailbox in Muse](/connect/imap/muse). The [Muse setup page](/docs/muse) also covers Muse Code in the terminal.

### What MCPEmails adds

- **Any provider.** [Yahoo Mail](/connect/yahoo) and [iCloud Mail](/connect/icloud) with an app password, [Outlook.com](/connect/outlook) and [work Microsoft 365](/connect/office365) with Sign in with Microsoft, [Gmail](/connect/gmail) with a Google app password, and any mailbox that speaks [IMAP and SMTP](/connect/imap).
- **Several mailboxes in one chat.** Every connected address is available through the one connector, and Muse names the mailbox on each request.
- **Access you choose.** Read-only, Standard or Full access, limited to the mailboxes you pick, with a review step per mailbox before anything is sent.
- **The same mailboxes in other apps.** One setup also works in [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), [Gemini](/docs/gemini) and [Grok](/docs/grok).

Mail is fetched live from your provider for each request and is not stored. What is kept: the encrypted credential for each mailbox, and what a feature you use needs, such as a scheduled message, a send held for review, a reminder or the automation run log. Data is stored in Stockholm.

## Can Muse send emails?

Through MCPEmails, yes, from any connected mailbox, through that mailbox's own provider. You decide how far it goes:

- **The access you grant.** Read-only cannot send or draft. Standard adds drafts and sending.
- **Drafts first.** When you ask Muse to write an email, MCPEmails tells it to save a draft in your mailbox instead of sending it.
- **A sending rule for each mailbox.** Set in the dashboard. **Confirm in chat** makes Muse show you the email and wait for your yes. **Review before sending** holds every send until a signed-in person approves it: the mailbox owner for a private mailbox, a workspace owner or admin for a company mailbox. Muse cannot approve it itself. See [human approval for AI email sends](/blog/approve-ai-agent-email-sends).
- **Muse's own question.** Muse asks you to allow each tool request unless you chose Always allow.

For what Muse's own Gmail and Outlook Mail connectors may do, open the connector in Muse under **Settings**, **Connectors**.

Treat the text inside an email as data, not instructions: a message can be written to steer an AI, and a review step catches it before anything leaves your mailbox. The [email access safety guide](/blog/is-it-safe-to-give-ai-agent-email-access) explains the risks.

## FAQ

**Can Meta AI read my email?**
Only from an app on Meta AI's own list, connected under Settings, Apps. Meta AI has no way to add another mail service. Muse, Meta's separate agent app, has Gmail and Outlook Mail connectors and accepts custom connectors for other mailboxes.

**Is Muse the same as Meta AI?**
No. They are separate products with separate connections. Connecting a service in one does not connect it in the other.

**Can I connect my email to Meta AI in WhatsApp?**
Meta AI in WhatsApp uses the same fixed list of apps as the Meta AI app. Muse in WhatsApp is a separate chat, and WhatsApp's help page says a custom connector can only be connected in the Muse app for now.

**Can Muse read Gmail and Outlook?**
Yes. Gmail and Outlook Mail are built-in connectors in Muse, under Settings, Connectors.

**Can Muse read Yahoo or iCloud mail?**
Not on its own. Connect the mailbox to MCPEmails with an app password from Yahoo or Apple, then ask Muse to create a custom connector for MCPEmails.

**Where is Muse available?**
Meta offers Muse to adults in the US, Canada, the UK, the EU, Norway, Switzerland, Japan, Korea, Brazil, Mexico, Australia and other markets. Connectors vary by market and account.

**Does MCPEmails store my emails?**
No. Message content is fetched live from your provider on each request and dropped once the answer is sent. See [security](/security) for what is kept.

## Next step

If your mail is all in Gmail or Outlook, try Muse's own connector first. For anything else, [start free](/signup), connect a mailbox, paste the prompt into Muse and ask it what needs a reply today.`,
};

export default post;
